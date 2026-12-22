/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A quick sketch on its way out of the start canvas: into a file that can go anywhere, or into a project
// where every resource, and all Terraform pasted into the sketch, becomes real .tf files. Pure; no React.

import { scanTerraformBlocks } from '../../src/templates/hclScan.ts';
import { planPastedTerraform, readPastedTerraform } from '../../src/templates/pastedTerraform.ts';
import { readTerraform } from './canvasCommand.ts';
import { serializeBoard } from './boardState.ts';
import type { Architecture, BoardItem, Resource, ResourceBlock } from './model.ts';
import { missingProjectFiles } from './projectFiles.ts';
import { parseBundledArchitecture } from './projectBundle.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { newArchitectureFiles } from './serviceAdapter.ts';
import { buildTemplateLayout, type TemplateLayout } from './templateLayout.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { projectSourceFiles } from './terraformProjection.ts';
import { exportableArchitecture } from './variables.ts';

const OMITTED = '<sensitive value omitted>';
/** The service creates an architecture from at most this many files. */
const MAX_FILES = 16;
const CLOUDS = [{ provider: 'azure', prefix: 'azurerm_' }, { provider: 'aws', prefix: 'aws_' }, { provider: 'gcp', prefix: 'google_' }] as const;
/** Just under what the host accepts for one layout. */
const MAX_LAYOUT_CHARS = 3.9 * 1024 * 1024;

/** The sketch without its literal secrets, for a file that may be shared. References to variables stay. */
export function portableSketch(architecture: Architecture): { readonly architecture: Architecture; readonly secrets: number } {
	let secrets = 0;
	const clean = <T>(values: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(values).filter(([, value]) => { const secret = value === OMITTED; if (secret) { secrets++; } return !secret; }));
	const blocks = (list: ResourceBlock[]): ResourceBlock[] => list.map(block => ({ ...block, values: clean(block.values), blocks: blocks(block.blocks) }));
	const safe = exportableArchitecture(architecture);
	secrets += (architecture.variables ?? []).filter(variable => variable.sensitive && (variable.value || variable.defaultValue)).length;
	return { architecture: { ...safe, resources: safe.resources.map(resource => ({ ...resource, settings: clean(resource.settings), blocks: blocks(resource.blocks) })) }, secrets };
}

/** A sketch as it came from this computer or from someone's file: malformed parts are dropped. Null when it is not a canvas. */
export function readSketch(value: unknown): Architecture | null {
	try {
		const { architecture } = parseBundledArchitecture(value);
		const raw = value as Partial<Architecture>;
		const record = (entry: unknown) => !!entry && typeof entry === 'object' && !Array.isArray(entry);
		return {
			...architecture,
			name: typeof raw.name === 'string' ? raw.name : architecture.name,
			...(raw.layoutOrigin === 'template' || raw.layoutOrigin === 'user' ? { layoutOrigin: raw.layoutOrigin } : {}),
			...(record(raw.defaultRegions) ? { defaultRegions: raw.defaultRegions } : {}),
			...(Array.isArray(raw.outputs) ? { outputs: raw.outputs.filter(record) } : {}),
			...(record(raw.dependencyStyles) ? { dependencyStyles: raw.dependencyStyles } : {}),
			...(Array.isArray(raw.views) ? { views: raw.views.filter(view => record(view) && typeof view.id === 'string' && typeof view.name === 'string' && Array.isArray(view.shown)) } : {}),
			...(Array.isArray(raw.terraform) ? { terraform: raw.terraform.filter((text): text is string => typeof text === 'string') } : {}),
		};
	} catch {
		return null;
	}
}

/** Terraform pasted into a sketch, ready to be kept in it: literal secrets become sensitive variables without a value. */
export function terraformForSketch(text: string): { readonly text: string; readonly resources: number; readonly secrets: number } | { readonly problem: string } {
	const planned = planPastedTerraform({ architectureName: 'sketch', existing: [], text });
	return 'problem' in planned ? planned : { text: planned.plan.files.map(file => file.contents.trim()).join('\n\n') + '\n', resources: planned.addresses.length, secrets: planned.secrets.length };
}

interface Kept { readonly text: string; readonly drawn: ReadonlyMap<string, BoardItem> }

/** The pasted Terraform that still counts. A block whose drawing was deleted from the sketch goes with it. */
function keptTerraform(architecture: Architecture): Kept[] {
	const claimed = new Set<string>();
	return (architecture.terraform ?? []).flatMap(source => {
		const read = readPastedTerraform(source); if (!read || 'problem' in read) { return []; }
		const shown = new Set((readTerraform(source)?.resources ?? []).map(resource => resource.address)); const drawn = new Map<string, BoardItem>();
		for (const item of architecture.items) { if (item.terraform && shown.has(item.terraform) && !drawn.has(item.terraform) && !claimed.has(item.id)) { drawn.set(item.terraform, item); claimed.add(item.id); } }
		if (shown.size && !drawn.size) { return []; }
		const gone = read.blocks.filter(block => { const address = block.kind === 'data' ? 'data.' + block.labels.join('.') : [...block.kind === 'module' ? ['module'] : [], ...block.labels].join('.'); return ['resource', 'data', 'module'].includes(block.kind) && shown.has(address) && !drawn.has(address); });
		let text = read.text; for (const block of [...gone].sort((a, b) => b.start - a.start)) { text = text.slice(0, block.start) + text.slice(block.end); }
		// An input that only a deleted block used would still be asked for on every plan.
		const goneText = gone.map(block => read.text.slice(block.start, block.end)).join('\n'); const uses = (code: string, name: string) => new RegExp(`\\bvar\\.${name}(?![\\w-])`).test(code);
		for (const name of read.blocks.filter(block => block.kind === 'variable').map(block => block.labels[0])) {
			if (!uses(goneText, name) || uses(text, name)) { continue; }
			const left = readPastedTerraform(text); const block = left && !('problem' in left) ? left.blocks.find(block => block.kind === 'variable' && block.labels[0] === name) : undefined;
			if (block) { text = text.slice(0, block.start) + text.slice(block.end); }
		}
		return [{ text, drawn }];
	});
}

/** How many real resources a project made from this sketch starts with. */
export function sketchResourceCount(architecture: Architecture): number {
	return architecture.resources.length + keptTerraform(architecture).reduce((sum, { text }) => { const read = readPastedTerraform(text); return sum + (read && !('problem' in read) ? read.resources : 0); }, 0);
}

export interface SketchProject {
	readonly files: { fileName: string; contents: string }[];
	readonly layout: TemplateLayout;
	/** Pasted Terraform that could not be written, one reason each. */
	readonly problems: readonly string[];
}

/** Everything a project needs to carry on from a sketch: the Terraform files, and the canvas as it was drawn. */
export function sketchProject(input: Architecture): SketchProject {
	// A value typed for a variable has no .tfvars file yet, so it becomes the default. Secrets are never written.
	let architecture: Architecture = { ...input, variables: input.variables?.map(variable => !variable.sensitive && variable.value !== undefined ? { ...variable, defaultValue: variable.value } : variable) };
	if (projectSourceFiles(architecture).length > MAX_FILES - 4) { architecture = { ...architecture, resources: architecture.resources.map(({ sourceFile: _file, ...resource }) => resource) }; }
	let files = newArchitectureFiles(architecture);
	const add = (from: Architecture) => {
		const declared = files.flatMap(file => scanTerraformBlocks(file.contents, file.fileName));
		for (const addition of missingProjectFiles(from, { files: files.map(file => file.fileName), blocks: declared.map(block => [block.kind, ...block.labels].join('.')), requiredProviders: [], hasBackend: false, unparsed: [] })) {
			if (addition.fileName === 'outputs.tf') { continue; }
			const same = files.find(file => file.fileName.toLowerCase() === addition.fileName);
			files = same ? files.map(file => file === same ? { ...file, contents: file.contents.trimEnd() + '\n\n' + addition.contents } : file) : [...files, { fileName: addition.fileName, contents: addition.contents }];
		}
	};
	// The sketch's own variables first, so that pasted ones never take their names.
	add({ ...architecture, resources: [] });

	const problems: string[] = []; const addressOfItem = new Map<string, string>();
	for (const { text, drawn } of keptTerraform(architecture)) {
		const planned = planPastedTerraform({ architectureName: architecture.name, existing: files, text });
		if ('problem' in planned) { problems.push(planned.problem); continue; }
		for (const { fileName, contents } of planned.plan.files) { files = files.some(file => file.fileName.toLowerCase() === fileName.toLowerCase()) ? files.map(file => file.fileName.toLowerCase() === fileName.toLowerCase() ? { ...file, contents } : file) : [...files, { fileName, contents }]; }
		const renamed = new Map(planned.plan.addressRemaps.map(remap => [remap.from, remap.to]));
		for (const [address, item] of drawn) { addressOfItem.set(item.id, renamed.get(address) ?? address); }
	}

	// Then the versions and provider settings for everything, where the pasted Terraform does not bring its own.
	const types = files.flatMap(file => scanTerraformBlocks(file.contents, file.fileName)).filter(block => block.kind === 'resource' || block.kind === 'data').map(block => block.labels[0]);
	const pastedClouds = CLOUDS.filter(cloud => types.some(type => type.startsWith(cloud.prefix)) && !architecture.resources.some(resource => resource.provider === cloud.provider));
	add({ ...architecture, resources: [...architecture.resources, ...pastedClouds.map(({ provider, prefix }): Resource => ({ id: prefix, kind: 'network', provider, name: prefix, region: '', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } }))] });

	const layout: TemplateLayout = { schemaVersion: buildTemplateLayout({ ...architecture, resources: [], items: [], connections: [] }).schemaVersion, resources: {} };
	const addressOf = new Map(architecture.resources.map(resource => [resource.id, resourceIdentity(resource)]));
	for (const resource of architecture.resources) {
		const { positions, containerSize, label, iconOverride, iconSize, doc, containerStyle, containerFill, containerBorder } = resource; const parent = resource.visualParentId === undefined ? resource.parentId : resource.visualParentId;
		layout.resources[addressOf.get(resource.id)!] ??= {
			position: positions.visual, technicalPosition: positions.technical,
			...(containerSize ? { containerSize } : {}), ...(label ? { label } : {}), ...(iconOverride ? { icon: iconOverride.icon } : {}),
			...(parent === null ? { visualParent: null } : parent && addressOf.has(parent) ? { visualParent: addressOf.get(parent)! } : {}),
			look: { ...(iconSize ? { iconSize } : {}), ...(doc ? { doc } : {}), ...(containerStyle ? { containerStyle } : {}), ...(containerFill ? { containerFill } : {}), ...(containerBorder ? { containerBorder } : {}) },
		};
	}
	// Resources from pasted Terraform keep the arrangement the graph gives them, at the place of their drawing.
	const real = architecture.items.filter(item => addressOfItem.has(item.id));
	if (real.length) {
		layout.loose = { at: { x: Math.min(...real.map(item => item.positions.visual.x)), y: Math.min(...real.map(item => item.positions.visual.y)) }, addresses: real.map(item => addressOfItem.get(item.id)!) };
		for (const address of layout.loose.addresses) { layout.resources[address] ??= {}; }
	}
	const isReal = (id: string | undefined) => id !== undefined && addressOfItem.has(id);
	// Lines between two of them were read from the code; the graph draws those itself.
	const board = serializeBoard({ ...architecture, items: architecture.items.filter(item => !isReal(item.id)), connections: architecture.connections.filter(line => line.origin?.kind !== 'service' && !(isReal(endpointElementId(line.source)) && isReal(endpointElementId(line.target)))) });
	if (board) { layout.board = board; layout.boardIds = Object.fromEntries([...addressOf, ...addressOfItem]); }
	if (layout.board && JSON.stringify(layout).length > MAX_LAYOUT_CHARS) {
		// The Terraform always goes across; the drawings stay in the sketch.
		delete layout.board; delete layout.boardIds; problems.push('The drawings are too large to come along; they stay in the sketch.');
	}
	return { files: files.slice(0, MAX_FILES), layout, problems: files.length > MAX_FILES ? [...problems, `Only ${MAX_FILES} of ${files.length} files fit in a new project.`] : problems };
}
