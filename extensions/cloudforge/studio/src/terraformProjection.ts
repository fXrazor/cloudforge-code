import { validInput } from './localInputs.ts';
import { inputKey, moduleFor, moduleInputs } from './readyModules.ts';
import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isPlainSecret, isSensitiveExpression, isSensitiveProperty } from './variables.ts';
import type { Architecture, Resource, ResourceBlock } from './model.ts';
import { resourceDefinition, providerRegions } from './fixture.ts';
import { getDataDef, getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { collectRefs, emptyProject, isExpr, isRef, type ArchNode, type Project, type Value } from './cloudlab-core/model.ts';
import { generate, nodeBlock } from './cloudlab-core/terraform.ts';
import { blockToConfig, parseHcl, quote, type HclBlock } from './cloudlab-core/hcl.ts';
import { bindingKey, boundVariable, variableBindingExpression, regionAttribute, fieldAliases as aliases, type FieldTarget, listEntryExpression } from './fieldBindings.ts';
import { inheritedReferences, resourceAncestors, resourceById } from './resourceHierarchy.ts';
import { attributeSyntaxAsBlocks, includeAdditionalTerraform, resourceFromTerraform } from './additionalTerraform.ts';
import { liveSchemaDefinitionTree, type HostFormSchema, type LiveSchemaMap } from './liveSchema.ts';
import { outputFiles, outputsText } from './outputs.ts';
import { hasNameArgument } from './resourceNaming.ts';

type Binding = { path: string[]; target: 'name' | 'region' | 'setting' | 'block'; key: string; blockId?: string; original: string };
type Projected = { project: Project; bindings: Map<string, Binding[]> };
const TF_FILE_PATTERN = /^[A-Za-z0-9._-]+\.tf$/i;

export function resourceSourceFile(resource: Pick<Resource, 'sourceFile'>): string {
	return resource.sourceFile && !resource.sourceFile.startsWith('.') && TF_FILE_PATTERN.test(resource.sourceFile)
		? resource.sourceFile
		: 'main.tf';
}

export function projectResourceFiles(architecture: Architecture): string[] {
	const files = new Set<string>();
	for (const resource of architecture.resources) {
		files.add(resourceSourceFile(resource));
	}
	return [...files].sort((a, b) => a === 'main.tf' ? -1 : b === 'main.tf' ? 1 : a.localeCompare(b));
}

/** Files the canvas writes: those holding its resources, then those holding its outputs. */
export function projectSourceFiles(architecture: Architecture): string[] {
	const files = projectResourceFiles(architecture);
	return [...files, ...outputFiles(architecture).filter(file => !files.includes(file))];
}
const identifier = (name: string) => /^[A-Za-z_]/.test(name) ? name.replace(/[^A-Za-z0-9_-]/g, '_') : '_' + name.replace(/[^A-Za-z0-9_-]/g, '_');
const regionCode = (name: string) => name.toLowerCase().replace(/\s/g, '');
function set(config: Record<string, Value>, path: string[], value: Value) {
	let cursor: Record<string, Value> = config;
	for (const key of path.slice(0, -1)) { cursor = (cursor[key] ??= {}) as Record<string, Value>; }
	cursor[path.at(-1)!] = value;
}
function get(config: Value, path: string[]): Value | undefined {
	let cursor: Value | undefined = config;
	for (const key of path) { if (!cursor || typeof cursor !== 'object') { return undefined; } cursor = (cursor as Record<string, Value>)[key]; }
	return cursor;
}
function attribute(attrs: AttrDef[] | undefined, path: string[]): AttrDef | undefined {
	let found: AttrDef | undefined;
	for (const key of path) { if (/^\d+$/.test(key)) { continue; } found = attrs?.find(attr => attr.name === key); attrs = found?.children; }
	return found;
}
function valueFor(text: string, attr?: Pick<AttrDef, 'type'>): Value {
	if (/^var\.[A-Za-z_][A-Za-z0-9_-]*$/.test(text)) { return { $expr: text }; }
	if (attr?.type === 'number') { const number = Number(text); if (text.trim() && Number.isFinite(number)) { return number; } }
	if (attr?.type === 'bool') { if (['true', 'Enabled'].includes(text)) { return true; } if (['false', 'Disabled'].includes(text)) { return false; } }
	// A rule list kept from before its attribute became a block still writes as blocks.
	if (attr?.type === 'block') { try { const parsed = JSON.parse(text) as Value; if (parsed && typeof parsed === 'object') { return parsed; } } catch { /* not JSON: written as text */ } }
	if (attr?.type === 'list') {
		// An empty form entry ("Entry 1" left blank) is not a value: Terraform rejects "" in address and ID lists.
		try { const parsed = JSON.parse(text) as Value; if (Array.isArray(parsed)) { const kept = parsed.filter(item => item !== ''); return kept.length || !parsed.length ? kept : ''; } return parsed; } catch { return [text]; }
	}
	if (attr?.type === 'map' || attr?.type === 'json') { try { return JSON.parse(text) as Value; } catch { return text; } }
	return text;
}

/**
 * A secret is written as a reference. Typed text is only written when the person chose that for the field, and
 * then as text: `${` in a password is not the start of an expression. Any other text becomes the variable `input`.
 */
function secretFor(resource: Resource, target: FieldTarget, text: string, input: string): Value {
	if (!text.trim()) { return ''; }
	if (isSensitiveExpression(text)) { return { $expr: text.trim() }; }
	return isPlainSecret(resource, bindingKey(target), text) ? { $expr: quote(text.replace(/\$\{/g, () => '$${')) } : { $expr: 'var.' + input };
}

/** `prevent_destroy = false` and `create_before_destroy = false` are Terraform's defaults: the form writes nothing. */
function withoutDefaultLifecycle(block: HclBlock): HclBlock {
	const blocks = block.blocks.flatMap(child => {
		if (child.type !== 'lifecycle') { return [child]; }
		const attrs = Object.fromEntries(Object.entries(child.attrs).filter(([name, value]) => !(['prevent_destroy', 'create_before_destroy'].includes(name) && value === false)));
		return Object.keys(attrs).length || child.blocks.length ? [{ ...child, attrs }] : [];
	});
	return { ...block, blocks };
}

/** Resource meta-arguments in the generator's shape. `count` wins over `for_each`, as in the form. */
function metaExtra(meta: Resource['meta']): ArchNode['extra'] {
	const lifecycle = meta?.lifecycle;
	return {
		...(meta?.count?.trim() ? { count: meta.count.trim() } : meta?.forEach?.trim() ? { for_each: meta.forEach.trim() } : {}),
		...(meta?.provider?.trim() ? { provider: meta.provider.trim() } : {}),
		depends_on: [...meta?.dependsOn ?? []],
		lifecycle: {
			...(lifecycle?.preventDestroy ? { prevent_destroy: true } : {}),
			...(lifecycle?.createBeforeDestroy ? { create_before_destroy: true } : {}),
			...(lifecycle?.ignoreChanges?.length ? { ignore_changes: [...lifecycle.ignoreChanges] } : {}),
		},
	};
}

function projectionNode(resource: Resource): ArchNode {
	return {
		id: resource.id, kind: resource.kind === 'module' ? 'module' : resource.blockKind === 'data' ? 'data' : 'resource', type: resourceDefinition(resource).type,
		parentId: resource.parentId,
		name: resource.terraformName ?? identifier(resource.name), label: resource.name, x: resource.positions.visual.x, y: resource.positions.visual.y,
		w: 112, h: 92, config: {}, optional: [], file: resourceSourceFile(resource), extra: metaExtra(resource.meta), outputs: [], hiddenRefs: [],
	};
}

/** Whether a file of the design holds a secret that the person chose to write there. */
export function acceptsSecrets(architecture: Architecture, fileName: string): boolean {
	return architecture.resources.some(resource => {
		if (!resource.plainSecrets?.length || resourceSourceFile(resource) !== fileName) { return false; }
		const typed = (values: Record<string, string>, target: (name: string) => FieldTarget) => Object.entries(values).some(([name, text]) => isPlainSecret(resource, bindingKey(target(name)), text) && !isSensitiveExpression(text));
		const inBlocks = (blocks: ResourceBlock[]): boolean => blocks.some(block => typed(block.values, name => ({ kind: 'block', blockId: block.id, name })) || inBlocks(block.blocks));
		return typed(resource.settings, name => ({ kind: 'setting', name })) || inBlocks(resource.blocks);
	});
}

/** Compute the legacy generator's input; never keep a second editable Project store. */
export function projectTerraform(architecture: Architecture, selected?: Resource, liveSchemas?: LiveSchemaMap): Projected {
	const project = emptyProject(architecture.name); project.id = 'studio-projection';
	// Pin only explicit, selected directory definitions. A downloaded package alone is irrelevant.
	const releases = new Set(architecture.resources.flatMap(({catalogue}) =>
		catalogue?.type.startsWith('azuread_') && catalogue.providerSource === 'hashicorp/azuread'
			&& catalogue.providerVersion && /^\d+\.\d+\.\d+$/.test(catalogue.providerVersion) ? [catalogue.providerVersion] : []));
	if (releases.size === 1) { project.providerVersions.azuread = '= ' + [...releases][0]; }
	const bindings = new Map<string, Binding[]>();
	for (const resource of selected ? [selected] : architecture.resources) {
		const node = projectionNode(resource); const def = resource.blockKind === 'data' ? getDataDef(node.type) ?? getDef(node.type) : getDef(node.type); const list: Binding[] = [];
		const liveSchema = node.type ? liveSchemas?.[schemaKey(node.type, resource.blockKind)] : undefined;
		const liveAttrs = liveSchema ? liveSchemaDefinitionTree(liveSchema, def?.attributes) : undefined;
		const resolve = (target: FieldTarget, fallback: Value, attr?: Pick<AttrDef, 'type'>): Value => {
			const key = bindingKey(target);
			const refBind = resource.resourceRefs?.[key];
			if (refBind?.items?.length) {
				return refBind.items.map((entry): Value => entry.kind === 'ref' ? { $ref: entry.resourceId, attr: entry.attribute }
					: entry.kind === 'variable' ? { $expr: listEntryExpression(entry, architecture) }
					: entry.value);
			}
			if (refBind?.refs.length) {
				return attr?.type === 'list' || (target.kind === 'block' && target.name === 'identity_ids')
					? refBind.refs.map(entry => ({ $ref: entry.resourceId, attr: entry.attribute }))
					: { $ref: refBind.refs[0].resourceId, attr: refBind.refs[0].attribute };
			}
			const binding = resource.fieldBindings?.[key]; const variable = binding && boundVariable(architecture, resource, target);
			return binding ? { $expr: variable ? variableBindingExpression(variable, binding) : 'var.unresolved_input' } : fallback;
		};
		if (resource.kind === 'module') {
			node.moduleId = 'custom';
			const version = resource.settings.Version;
			const inputs: Record<string, Value> = moduleInputs(resource);
			const edits = resource.localModuleEdits;
			if (edits && edits.source === resource.settings.Source && /^\.\.?\//.test(edits.source)) {
				for (const [name, value] of Object.entries(edits.values)) {
					if (!validInput(name)) { continue; }
					if (value === null) {
						const target = { kind: 'setting' as const, name: inputKey(name) };
						const key = bindingKey(target);
						if (resource.resourceRefs?.[key] || resource.fieldBindings?.[key]) {
							inputs[name] = resolve(target, { $expr: 'var.unresolved_input' });
						}
					} else {
						const literal = typeof value === 'object' ? value.literal : value;
						inputs[name] = { $expr: JSON.stringify(literal).replace(/[$%]\{/g, match => match[0] + match) };
					}
				}
			}
			for (const name of Object.keys(moduleFor(resource)?.inputs ?? {})) {
				const key = inputKey(name);
				const ref = resource.resourceRefs?.[bindingKey({ kind: 'setting', name: key })]?.refs[0];
				if (ref) { inputs[name] = { $ref: ref.resourceId, attr: ref.attribute }; }
			}
			node.module = { source: resource.settings.Source ?? '', version: version === 'Unpinned' || version === 'Workspace' ? '' : version ?? '', inputs };
		}
		else {
			if (hasNameArgument(resource)) { node.config.name = resolve({ kind: 'name' }, resource.name); list.push({ path: ['name'], target: 'name', key: 'name', original: resource.name }); }
			const regionField = regionAttribute(resource);
			if (regionField && (resource.region.trim() || resource.fieldBindings?.[bindingKey({ kind: 'region' })])) { const fixed = def?.attributes.find(attr => attr.name === regionField)?.options; node.config[regionField] = resolve({ kind: 'region' }, fixed?.length === 1 ? fixed[0] : regionCode(resource.region)); list.push({ path: [regionField], target: 'region', key: regionField, original: resource.region }); }
			for (const [key, text] of Object.entries(resource.settings)) {
				const mapped = resource.catalogue && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)
					? key
					: (aliases[key] ?? key.toLowerCase().replace(/\s+/g, '_'));
				if (mapped === regionField && resource.fieldBindings?.[bindingKey({ kind: 'region' })]) { continue; }
				const path = mapped.split('.');
				const liveAttr = liveAttrs ? attribute(liveAttrs, path) : undefined;
				const attr = liveAttr ?? attribute(def?.attributes, path) ?? resource.catalogue?.fields.find(field => field.name === key);
				const sensitive = isSensitiveProperty(key, attr?.sensitive || liveAttr?.sensitive);
				const resolved = resolve({ kind: 'setting', name: key }, sensitive ? secretFor(resource, { kind: 'setting', name: key }, text, node.name + '_' + path.join('_')) : valueFor(text, attr && { type: attr.type }), attr && { type: attr.type });
				// A blank field is unset, not "": Terraform rejects empty names, IDs and SKUs (Form Build Terraform).
				if (resolved === '') { continue; }
				set(node.config, path, resolved);
				list.push({ path, target: 'setting', key, original: text });
			}
			const blocks = (items: ResourceBlock[], config: Record<string, Value>, prefix: string[]) => {
				for (const type of new Set(items.map(block => block.type))) {
					const entries = items.filter(block => block.type === type); const repeat = attribute(def?.attributes, [...prefix, type])?.repeat ?? entries.length > 1;
					const values = entries.map((block, index) => {
						const path = [...prefix, type, ...(repeat ? [String(index)] : [])]; const value: Record<string, Value> = {};
						for (const [key, text] of Object.entries(block.values)) { const field = aliases[key] ?? key.toLowerCase().replace(/\s+/g, '_'); const liveAttr = liveAttrs ? attribute(liveAttrs, [...path, field]) : undefined; const attr = liveAttr ?? attribute(def?.attributes, [...path, field]); const sensitive = isSensitiveProperty(key, attr?.sensitive || liveAttr?.sensitive); value[field] = resolve({ kind: 'block', blockId: block.id, name: key }, sensitive ? secretFor(resource, { kind: 'block', blockId: block.id, name: key }, text, node.name + '_' + [...path, field].join('_')) : valueFor(text, attr), attr); if (value[field] === '') { delete value[field]; continue; } list.push({ path: [...path, field], target: 'block', blockId: block.id, key, original: text }); }
						blocks(block.blocks, value, path); return value;
					}); config[type] = repeat ? values : values[0];
				}
			}; blocks(resource.blocks, node.config, []); node.optional = Object.keys(node.config);
		}
		// Inherited references are typed generator values, not editable copies of parent values.
		// In repeated blocks, an entry that sets its own value keeps it.
		const inherit = (config: Record<string,Value>, path: string[], value: Value, unless?: readonly string[], nested = false) => {
			if (path.length===1) { if (!nested || config[path[0]] === undefined && !unless?.some(name => config[name] !== undefined)) { config[path[0]]=value; } return; }
			const parent = config[path[0]];
			if (Array.isArray(parent)) { for (const entry of parent) { if (entry&&typeof entry==='object'&&!isExpr(entry)&&!isRef(entry)) { inherit(entry as Record<string,Value>,path.slice(1),value,unless,true); } } }
			else if (parent&&typeof parent==='object'&&!isExpr(parent)&&!isRef(parent)) { inherit(parent as Record<string,Value>,path.slice(1),value,unless,true); }
		};
		for (const reference of inheritedReferences(architecture,resource)) { inherit(node.config,reference.path,{$ref:reference.source.id,attr:reference.attribute,inherited:true},reference.unless); }
		// Written even when the provider calls the argument optional: a security group without its VPC lands in the default one.
		if (resource.kind !== 'module') { node.optional = Object.keys(node.config); }
		project.nodes.push(node); bindings.set(resource.id, list);
	}
	if (selected) {
		// HCL only needs the addresses of linked resources and the selected node's ancestry.
		const node = project.nodes[0];
		const linked = new Set([...collectRefs(node).map(({ ref }) => ref.$ref), ...node.extra.depends_on, ...resourceAncestors(architecture, selected).map(resource => resource.id)]);
		linked.delete(selected.id);
		for (const id of linked) {
			const resource = resourceById(architecture, id);
			if (resource) { project.nodes.push(projectionNode(resource)); }
		}
	}
	return { project, bindings };
}

export function terraformCode(architecture: Architecture, resourceId?: string, fileName?: string, liveSchemas?: LiveSchemaMap): string {
	const selected = resourceById(architecture, resourceId);
	const { project } = projectTerraform(architecture, selected, liveSchemas);
	if (selected) {
		return includeAdditionalTerraform(nodeBlock(project, project.nodes[0]), [selected]);
	}
	const files = generate(project).files;
	if (fileName) {
		// Output blocks the file holds follow its resources, so Save writes both.
		const outputs = outputsText(architecture, fileName);
		const holdsResources = projectResourceFiles(architecture).includes(fileName);
		if (outputs && !holdsResources) { return outputs + '\n'; }
		const resources = files[fileName]
			? includeAdditionalTerraform(files[fileName], architecture.resources)
			: includeAdditionalTerraform(files['main.tf'] ?? '# No resources in ' + fileName + '.\n', architecture.resources);
		return outputs ? resources.trimEnd() + '\n\n' + outputs + '\n' : resources;
	}
	const resourceFiles = projectResourceFiles(architecture);
	if (resourceFiles.length <= 1) {
		return includeAdditionalTerraform(files[resourceFiles[0] ?? 'main.tf'] ?? '# No resources in this architecture.\n', architecture.resources);
	}
	return resourceFiles
		.map(file => files[file] ? `# --- ${file} ---\n${includeAdditionalTerraform(files[file], architecture.resources).trimEnd()}` : '')
		.filter(Boolean)
		.join('\n\n') + '\n';
}

function leafPaths(value: Value, path: string[] = []): string[][] {
	if (value !== null && typeof value === 'object' && !isExpr(value) && !isRef(value)) { return Object.entries(value).flatMap(([key, item]) => leafPaths(item as Value, [...path, key])); }
	return [path];
}

/** Reject edits we cannot represent rather than silently losing unsupported HCL. */
export function applyTerraformDraft(architecture: Architecture, code: string, resourceId?: string, options?: { allowAdditional?: boolean; schema?: HostFormSchema }): Resource[] {
	const liveSchemas = options?.schema ? { [schemaKey(options.schema.typeName, options.schema.kind)]: options.schema } : undefined;
	const { project, bindings } = projectTerraform(architecture, undefined, liveSchemas); const before = terraformCode(architecture, resourceId, undefined, liveSchemas);
	const originalComments = new Set(before.split('\n').filter(line => line.trim().startsWith('#')).map(line => line.trim()));
	if (code.includes('/*') || code.split('\n').some(line => /^\s*(#|\/\/)/.test(line) && !originalComments.has(line.trim())) || /\S\s+(#|\/\/)/.test(code)) { throw new Error('Keep new comments in native source files. This preview cannot preserve custom source comments; your draft is retained.'); }
	const file = parseHcl(code); const expected = resourceId ? project.nodes.filter(node => node.id === resourceId) : project.nodes;
	const needsAdditional = (block: HclBlock): boolean => block.blocks.some(child => child.labels.length > 0 || ['dynamic', 'lifecycle'].includes(child.type) || needsAdditional(child));
	if (!options?.allowAdditional && file.blocks.some(needsAdditional)) { throw new Error('Use the resource-scoped Terraform editor to review additional configuration. Your draft is retained.'); }
	if (new Set(expected.map(node => node.kind + '.' + node.type + '.' + node.name)).size !== expected.length || new Set(file.blocks.map(block => block.type + '.' + block.labels.join('.'))).size !== file.blocks.length) { throw new Error('Resolve duplicate Terraform identifiers before applying code.'); }
	if (file.blocks.length !== expected.length || Object.keys(file.attrs).length) { throw new Error('Adding or removing resource blocks in code is not supported yet. Your draft is retained.'); }
	return expected.map(node => {
		if (node.kind === 'module') { throw new Error('Module code apply requires the typed module contract. Your draft is retained.'); }
		const block = file.blocks.find(block => block.type === (node.kind === 'data' ? 'data' : 'resource') && block.labels[0] === node.type && block.labels[1] === node.name);
		if (!block) { throw new Error('Resource type and Terraform identifier must stay unchanged in this editor.'); }
		if (options?.allowAdditional && resourceId) {
			const resource = architecture.resources.find(resource => resource.id === node.id)!;
			const next = resourceFromTerraform(resource, block, parseHcl(before).blocks[0], options.schema, architecture);
			const projected = parseHcl(terraformCode({ ...architecture, resources: architecture.resources.map(resource => resource.id === next.id ? next : resource) }, next.id, undefined, liveSchemas)).blocks[0];
			const normalize = (value: unknown): unknown => Array.isArray(value) ? value.map(normalize) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => [key, normalize(child)])) : value;
			const semanticBlock = (value: HclBlock): unknown => ({ type: value.type, labels: value.labels, attrs: normalize(value.attrs), blocks: [...value.blocks].sort((left, right) => left.type.localeCompare(right.type)).map(semanticBlock) });
			if (JSON.stringify(semanticBlock(projected)) !== JSON.stringify(semanticBlock(withoutDefaultLifecycle(attributeSyntaxAsBlocks(block, options.schema ? liveSchemaDefinitionTree(options.schema, getDef(node.type)?.attributes) : getDef(node.type)?.attributes ?? []))))) { throw new Error('This Terraform cannot be preserved exactly in the resource model. The unapplied draft is retained.'); }
			return next;
		}
		const repeats = new Set<string>(); const collect = (attrs: AttrDef[]) => attrs.forEach(attr => { if (attr.repeat) { repeats.add(attr.name); } collect(attr.children ?? []); }); collect(getDef(node.type)?.attributes ?? []);
		const config = blockToConfig(block, repeats); const fields = bindings.get(node.id)!;
		const baseline = blockToConfig(parseHcl(nodeBlock(project,node)).blocks[0],repeats);
		const inherited = inheritedReferences(architecture,architecture.resources.find(resource=>resource.id===node.id)!);
		const covered = (path: string[]) => fields.some(field => field.path.every((key, index) => path[index] === key)) || inherited.some(reference=>reference.path.join('.')===path.filter(key=>!/^\d+$/.test(key)).join('.')) || get(baseline,path)!==undefined;
		if (leafPaths(config).some(path => !covered(path))) { throw new Error('This edit adds an unmodelled attribute or block. Use the block form; the code draft is retained.'); }
		const resource = architecture.resources.find(resource => resource.id === node.id)!;
		const next = { ...resource, terraformName: node.name, settings: { ...resource.settings }, blocks: structuredClone(resource.blocks) };
		const findBlock = (blocks: ResourceBlock[], id: string): ResourceBlock | undefined => { for (const block of blocks) { if (block.id === id) { return block; } const child = findBlock(block.blocks, id); if (child) { return child; } } return undefined; };
		for (const field of fields) {
			const value = get(config, field.path); const previous = get(baseline, field.path);
			if (JSON.stringify(value) === JSON.stringify(previous)) { continue; }
			if (value === undefined || value === null || isExpr(value) || isRef(value)) { throw new Error('Removing fields or changing expressions requires the typed configuration contract. Your draft is retained.'); }
			const text = typeof value === 'string' ? value : JSON.stringify(value);
			if (field.target === 'name') { if (typeof value !== 'string') { throw new Error('Resource name must be text.'); } next.name = value; }
			else if (field.target === 'region') {
				if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,126}$/.test(value)) { throw new Error('Enter a region code such as swedencentral.'); }
				next.region = providerRegions[resource.provider].find(region => regionCode(region) === value) ?? value;
				if (Object.hasOwn(next.settings, field.key)) { next.settings[field.key] = value; }
			}
			else if (field.target === 'setting') { next.settings[field.key] = text; }
			else { findBlock(next.blocks, field.blockId!)!.values[field.key] = text; }
		}
		const projected = blockToConfig(parseHcl(terraformCode({ ...architecture, resources: architecture.resources.map(item => item.id === next.id ? next : item) },next.id)).blocks[0],repeats);
		const normalize = (value: Value): unknown => Array.isArray(value) ? value.map(normalize) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child as Value)])) : value;
		if (JSON.stringify(normalize(projected)) !== JSON.stringify(normalize(config))) { throw new Error('The edit changes a value type not represented by the current form. Your draft is retained.'); }
		return next;
	});
}
