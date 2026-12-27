/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Checks how a template lands on the canvas, and lays it out again with the Studio's own arrangement.
//
//   node scripts/template-layout.ts <template folder>...            report problems
//   node scripts/template-layout.ts --write <template folder>...    rewrite layout.json where there are any
//   node scripts/template-layout.ts --write --all <folder>...       rewrite every one (new templates)
//
// A template folder holds layout.json and its .tf files, or a terraform/ folder with them. Which box a
// resource sits in is kept when layout.json says so; otherwise its references decide.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { arrangeArchitecture } from '../src/autoLayout.ts';
import { boardProblems } from '../src/boardQuality.ts';
import { ensureTypes, getDef, setCatalogReader } from '../src/cloudlab-core/catalog/index.ts';
import { parseHcl } from '../src/cloudlab-core/hcl.ts';
import type { HclBlock } from '../src/cloudlab-core/hcl.ts';
import { containerRules } from '../src/containerRules.ts';
import { hclValue } from '../src/hclValue.ts';
import type { Architecture, Resource } from '../src/model.ts';
import { isResourceContainer } from '../src/resourceHierarchy.ts';
import { resourceIdentity } from '../src/resourceIdentity.ts';
import { projectGraphSnapshotToArchitecture } from '../src/serviceAdapter.ts';
import type { VariableDefinition } from '../src/variables.ts';
import { applyTemplateLayout, buildTemplateLayout, parseTemplateLayout, type TemplateLayout } from '../src/templateLayout.ts';

setCatalogReader(async file => JSON.parse(readFileSync(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));

/** The resources, data sources and modules of a template as the canvas shows them, with what each refers to. */
export async function templateArchitecture(folder: string): Promise<{ architecture: Architecture; bodies: ReadonlyMap<string, HclBlock> }> {
	const source = existsSync(path.join(folder, 'terraform')) ? path.join(folder, 'terraform') : folder;
	const bodies = new Map<string, HclBlock>();
	for (const file of readdirSync(source).filter(name => name.endsWith('.tf'))) {
		for (const block of parseHcl(readFileSync(path.join(source, file), 'utf8')).blocks) {
			if (block.type === 'resource' || block.type === 'data') { bodies.set((block.type === 'data' ? 'data.' : '') + block.labels.join('.'), block); }
			else if (block.type === 'module') { bodies.set('module.' + block.labels[0], block); }
		}
	}
	await ensureTypes([...new Set([...bodies.values()].filter(block => block.type !== 'module').map(block => block.labels[0]))]);
	const nodes = [...bodies].map(([address, block]) => ({ id: address, kind: block.type, resourceType: block.type === 'module' ? null : block.labels[0], name: block.labels.at(-1)!, label: address, hasSource: true, sourceFile: 'main.tf' }));
	const edges = [...bodies].flatMap(([address, block]) => { const text = JSON.stringify(block); return [...bodies.keys()].filter(other => other !== address && new RegExp('(?<![\\w.])' + other.replace(/\./g, '\\.') + '(?![\\w-])').test(text)).map(other => ({ fromId: address, toId: other, kind: 'reference' })); });
	const { architecture } = projectGraphSnapshotToArchitecture({ workspaceId: 'template', architectureId: 'template', architectureName: 'template', sourceRevision: '0'.repeat(64), status: 'complete', nodes, edges, diagnostics: [] }, {});
	// The edges say what a resource refers to, not through which field, so a peering could be drawn in either network.
	const byAddress = new Map(architecture.resources.map(resource => [resourceIdentity(resource), resource]));
	const resources = architecture.resources.map(resource => {
		const body = bodies.get(resourceIdentity(resource));
		if (!body || !resource.visualParentId || resource.blockKind === 'data' || !getDef(body.labels[0])) { return resource; }
		for (const rule of containerRules(resource).inherit) {
			const target = byAddress.get(text(at([body], rule.attr.split('.').slice(0, -1))[0]?.attrs[rule.attr.split('.').at(-1)!])?.split(/[.[]/).slice(0, 2).join('.') ?? '');
			const drawn = architecture.resources.find(item => item.id === resource.visualParentId);
			if (target && drawn && target !== drawn && resourceIdentity(drawn).startsWith(rule.fromType + '.')) { return { ...resource, visualParentId: target.id }; }
		}
		return resource;
	});
	return { architecture: { ...architecture, variables: defaults(source), resources: resources.map(resource => withCopies(resource, bodies.get(resourceIdentity(resource)))) }, bodies };
}

/** `count` and `for_each`, so that the check sees every icon the canvas draws. */
function withCopies(resource: Resource, body: HclBlock | undefined): Resource {
	const count = text(body?.attrs.count); const forEach = text(body?.attrs.for_each);
	return isResourceContainer(resource) || !count && !forEach ? resource : { ...resource, meta: { ...resource.meta, ...(count ? { count } : {}), ...(forEach ? { forEach } : {}) } };
}

/** The default of every variable: they say how many copies a new architecture starts with. */
function defaults(source: string): VariableDefinition[] {
	return readdirSync(source).filter(name => name.endsWith('.tf')).flatMap(name => parseHcl(readFileSync(path.join(source, name), 'utf8')).blocks).filter(block => block.type === 'variable' && block.attrs.default !== undefined).map(block => {
		const value = block.attrs.default; const read = typeof value === 'object' && value !== null && '$expr' in value ? hclValue(String(value.$expr), {}) : value;
		return { id: block.labels[0], name: block.labels[0], type: 'any', description: '', sensitive: false, defaultValue: read } as unknown as VariableDefinition;
	});
}

const at = (bodies: readonly HclBlock[], blocks: readonly string[]): readonly HclBlock[] => blocks.reduce((list, name) => list.flatMap(block => block.blocks.filter(child => child.type === name)), bodies);
const text = (value: unknown): string | undefined => value === undefined ? undefined : typeof value === 'object' && value !== null && '$expr' in value ? String(value.$expr) : JSON.stringify(value);

/** What would go wrong on the canvas: values that contradict the box, resources outside their box, and overlaps. */
export function templateProblems(architecture: Architecture, bodies: ReadonlyMap<string, HclBlock>, layout: TemplateLayout): string[] {
	const problems: string[] = []; const entries = layout.resources;
	const boxes = (address: string) => { const out: string[] = []; let parent = entries[address]?.visualParent; while (parent && !out.includes(parent)) { out.push(parent); parent = entries[parent]?.visualParent; } return out; };
	for (const resource of architecture.resources) {
		const address = resourceIdentity(resource); const entry = entries[address]; const body = bodies.get(address);
		if (resource.kind === 'module' || resource.blockKind === 'data') { continue; }
		if (!entry?.position) { problems.push(address + ' is not in layout.json'); continue; }
		for (const rule of getDef(address.split('.')[0]) ? containerRules(resource).inherit : []) {
			const parts = rule.attr.split('.'); if (rule.attr === 'location') { continue; }
			const box = boxes(address).find(item => item.startsWith(rule.fromType + '.'));
			for (const block of at([body!], parts.slice(0, -1))) {
				const value = text(block.attrs[parts.at(-1)!]);
				if (value?.startsWith('"')) { problems.push(address + '.' + rule.attr + ' is fixed text'); }
				else if (value === undefined && box && !rule.unless?.some(name => block.attrs[name] !== undefined)) { problems.push(address + '.' + rule.attr + ' is not set, but it is drawn in ' + box); }
				else if (value?.startsWith(rule.fromType + '.') && box && value.split(/[.[]/).slice(0, 2).join('.') !== box) { problems.push(address + '.' + rule.attr + ' is ' + value + ', but it is drawn in ' + box); }
			}
		}
	}
	const drawn = applyTemplateLayout(architecture, layout, { placement: 'asIs' }).architecture;
	const names = new Map(drawn.resources.map(resource => [resource.id, resourceIdentity(resource)]));
	const says = { overlap: 'overlaps', outside: 'is outside', title: 'covers the title of', crossed: 'is crossed by' };
	for (const { kind, id, with: other } of boardProblems(drawn)) { problems.push(`${names.get(id) ?? id} ${says[kind]} ${names.get(other) ?? other}`); }
	return problems;
}

/** The template arranged as "Arrange" would on the canvas, keeping the boxes, labels and groups layout.json gives. */
export function arrangeTemplate(architecture: Architecture, layout: TemplateLayout | undefined): TemplateLayout {
	const known = layout && Object.keys(layout.resources).length ? applyTemplateLayout(architecture, layout, { placement: 'asIs' }).architecture : architecture;
	const sizes = (resource: Resource): Resource => { const { containerSize, ...rest } = resource; return containerSize && !getDef(resource.catalogue?.type ?? '')?.container ? resource : rest as Resource; };
	const arranged = arrangeArchitecture({ ...known, resources: known.resources.map(sizes) }, { origin: { x: 0, y: 0 }, refineContainers: !layout });
	const built = buildTemplateLayout(arranged);
	const order = Object.fromEntries(Object.entries(built.resources).filter(([address]) => !address.startsWith('data.')).map(([address, { technicalPosition: _technical, label: _label, ...entry }]) => [address, { ...entry, visualParent: entry.visualParent ?? null, ...(layout?.resources[address]?.label ? { label: layout.resources[address].label } : {}) }]));
	return { schemaVersion: built.schemaVersion, resources: order, items: [], connections: [], ...(layout?.groups ? { groups: layout.groups } : {}) };
}

if (process.argv[1] === import.meta.filename) {
	const folders = process.argv.slice(2).filter(arg => !arg.startsWith('--')); const write = process.argv.includes('--write'); let left = 0;
	for (const folder of folders) {
		const file = path.join(folder, 'layout.json'); const layout = existsSync(file) ? parseTemplateLayout(JSON.parse(readFileSync(file, 'utf8'))) : undefined;
		const { architecture, bodies } = await templateArchitecture(folder); let problems = layout ? templateProblems(architecture, bodies, layout) : ['no layout.json'];
		if (write && (problems.length || process.argv.includes('--all'))) { const next = arrangeTemplate(architecture, layout); writeFileSync(file, JSON.stringify(next, null, 2) + '\n'); problems = templateProblems(architecture, bodies, next); }
		for (const problem of problems) { console.log(path.basename(folder) + ': ' + problem); } left += problems.length;
	}
	console.log(folders.length + ' templates, ' + left + ' problems'); process.exitCode = left ? 1 : 0;
}
