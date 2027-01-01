import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Fills canvas resources with the values written in the Terraform files (Rust
// `readResourceValues`), so the canvas shows what the files say instead of catalogue defaults.
// Pure: no React or DOM. Only plain literals are copied; expressions, references and redacted
// secrets keep the canvas value, and the three-way save keeps the file's text for those.

import { providerRegions, resourceDefinition } from './fixture.ts';
import { withInferredReferenceTypes } from './referenceInference.ts';
import type { Architecture, Resource, ResourceBlock } from './model.ts';
import { projectTerraform } from './terraformProjection.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';
import { bindingKey, fieldExpression, fieldPath, parseMixedListHclValue, type FieldTarget } from './fieldBindings.ts';
import { getDataDef, getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { hasNameArgument } from './resourceNaming.ts';
import { attributeValueAsBlocks } from './cloudlab-core/catalog/attributeBlocks.ts';
import { parseHcl } from './cloudlab-core/hcl.ts';
import { hasTerraformExtras, pruneTerraformExtras, PROVIDER_REFERENCE, type TerraformExtraBody } from './additionalTerraform.ts';
import { isPlainSecret, isSensitiveExpression, variableTypes, type VariableDefinition, type VariableValue } from './variables.ts';
import { parseFileOutputs, reconcileFileOutputs, type FileOutput } from './outputs.ts';
import { layoutNewResources } from './serviceAdapter.ts';
import { fitResourceContainers, inheritedReferences, resourceById } from './resourceHierarchy.ts';
import { containerRules } from './containerRules.ts';
import { liveSchemaDefinitionTree, type LiveSchemaMap } from './liveSchema.ts';

import { literalInput, matchesLiteral } from './localInputs.ts';
import { inputKey, moduleFor } from './readyModules.ts';

export type FileValue =
	| { readonly kind: 'literal'; readonly value: unknown }
	| { readonly kind: 'expression'; readonly text: string }
	| { readonly kind: 'redacted' };

export interface FileBlockValues {
	readonly name: string;
	/** `dynamic "rule"` has the name `dynamic` and the label `rule`. */
	readonly labels?: readonly string[];
	readonly attributes: Readonly<Record<string, FileValue>>;
	readonly blocks: readonly FileBlockValues[];
}

export interface FileVariable {
	readonly name: string;
	readonly file: string;
	readonly type?: string;
	readonly description?: string;
	readonly sensitive: boolean;
	readonly nullable?: boolean;
	readonly ephemeral?: boolean;
	readonly default?: FileValue;
}

export type VariableFileKind =
	| 'terraform-tfvars'
	| 'terraform-tfvars-json'
	| 'auto-tfvars'
	| 'auto-tfvars-json'
	| 'tfvars'
	| 'tfvars-json';

export interface FileVariableSource {
	readonly file: string;
	readonly kind: VariableFileKind;
	readonly autoLoaded: boolean;
	readonly redacted: true;
}

export interface FileResourceValues {
	readonly address: string;
	readonly file: string;
	readonly attributes: Readonly<Record<string, FileValue>>;
	readonly blocks: readonly FileBlockValues[];
}

/** Matches the service, which returns values for up to 2,048 blocks (the graph shows up to 2,000). */
const MAX_RESOURCES = 2048;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseAttributes(value: unknown): Record<string, FileValue> {
	const out: Record<string, FileValue> = {};
	if (!isRecord(value)) {
		return out;
	}
	for (const [name, entry] of Object.entries(value).slice(0, 256)) {
		if (!isRecord(entry)) {
			continue;
		}
		if (entry.kind === 'literal' && Object.hasOwn(entry, 'value')) {
			out[name] = { kind: 'literal', value: entry.value };
		} else if (entry.kind === 'expression' && typeof entry.text === 'string') {
			out[name] = { kind: 'expression', text: entry.text };
		} else if (entry.kind === 'redacted') {
			out[name] = { kind: 'redacted' };
		}
	}
	return out;
}

function parseBlocks(value: unknown, depth: number): FileBlockValues[] {
	if (!Array.isArray(value) || depth > 8) {
		return [];
	}
	return value.slice(0, 256).filter(isRecord).filter(block => typeof block.name === 'string').map(block => ({
		name: block.name as string,
		attributes: parseAttributes(block.attributes),
		blocks: parseBlocks(block.blocks, depth + 1),
	}));
}

const VARIABLE_FILE_KINDS: ReadonlySet<string> = new Set([
	'terraform-tfvars',
	'terraform-tfvars-json',
	'auto-tfvars',
	'auto-tfvars-json',
	'tfvars',
	'tfvars-json',
]);

function parseVariableFiles(value: unknown): FileVariableSource[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	return value.slice(0, 64)
		.filter(isRecord)
		.filter(item =>
			typeof item.file === 'string'
			&& item.file.length > 0
			&& item.file.length <= 255
			&& typeof item.kind === 'string'
			&& VARIABLE_FILE_KINDS.has(item.kind)
			&& item.redacted === true
		)
		.map(item => ({
			file: item.file as string,
			kind: item.kind as VariableFileKind,
			autoLoaded: item.autoLoaded === true,
			redacted: true as const,
		}));
}

/** Validates a `readResourceValues` result; anything malformed is dropped. */
export function parseResourceValues(value: unknown): { readonly sourceRevision: string; readonly resources: readonly FileResourceValues[]; readonly variables: readonly FileVariable[]; readonly outputs?: readonly FileOutput[]; readonly variableFiles?: readonly FileVariableSource[]; readonly truncated?: true } | undefined {
	if (!isRecord(value) || typeof value.sourceRevision !== 'string' || !Array.isArray(value.resources)) {
		return undefined;
	}
	const resources = value.resources.slice(0, MAX_RESOURCES).filter(isRecord)
		.filter(item => typeof item.address === 'string' && typeof item.file === 'string')
		.map(item => ({
			address: item.address as string,
			file: item.file as string,
			attributes: parseAttributes(item.attributes),
			blocks: parseBlocks(item.blocks, 0),
		}));
	const variables: FileVariable[] = (Array.isArray(value.variables) ? value.variables : []).slice(0, MAX_RESOURCES).filter(isRecord)
		.filter(item => typeof item.name === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(item.name) && typeof item.file === 'string')
		.map(item => {
			const parsedDefault = parseAttributes({ default: item.default }).default;
			return {
				name: item.name as string,
				file: item.file as string,
				sensitive: item.sensitive === true,
				...(typeof item.nullable === 'boolean' ? { nullable: item.nullable } : {}),
				...(typeof item.ephemeral === 'boolean' ? { ephemeral: item.ephemeral } : {}),
				...(typeof item.type === 'string' ? { type: item.type } : {}),
				...(typeof item.description === 'string' ? { description: item.description } : {}),
				...(parsedDefault ? { default: parsedDefault } : {}),
			};
		});
	// A service without output support sends none: the canvas then leaves outputs alone.
	const outputs = Array.isArray(value.outputs) ? parseFileOutputs(value.outputs) : undefined;
	const variableFiles = parseVariableFiles(value.variableFiles);
	return { sourceRevision: value.sourceRevision, resources, variables, ...(outputs ? { outputs } : {}), ...(variableFiles ? { variableFiles } : {}), ...(value.truncated === true ? { truncated: true as const } : {}) };
}

/** `var.NAME` or `var.NAME.a.b` (plain attribute access only; indexes and functions stay Terraform expressions). */
function variableReference(text: string): { name: string; path: string[] } | undefined {
	const match = /^var\.([A-Za-z_][A-Za-z0-9_-]*)((?:\.[A-Za-z_][A-Za-z0-9_-]*)*)$/.exec(text.trim());
	return match ? { name: match[1], path: match[2] ? match[2].slice(1).split('.') : [] } : undefined;
}

const variableTypeOf = (text: string | undefined): VariableDefinition['type'] => {
	const compact = (text ?? '').replace(/\s+/g, '');
	if (/^object\(/.test(compact)) { return 'object'; }
	return (variableTypes as readonly string[]).includes(compact) ? compact as VariableDefinition['type'] : text === undefined ? 'string' : 'any';
};

function isVariableValue(value: unknown): value is VariableValue {
	if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
		return true;
	}
	if (Array.isArray(value)) {
		return value.every(isVariableValue);
	}
	return isRecord(value) && Object.values(value).every(isVariableValue);
}

/** Canvas variables for the file's `variable` blocks that the canvas does not have yet. */
export function variablesFromFiles(existing: readonly VariableDefinition[] | undefined, variables: readonly FileVariable[]): VariableDefinition[] {
	const names = new Set((existing ?? []).map(item => item.name));
	const added: VariableDefinition[] = [];
	for (const variable of variables) {
		if (names.has(variable.name)) {
			continue;
		}
		names.add(variable.name);
		const fallback = variable.default?.kind === 'literal' && isVariableValue(variable.default.value) ? variable.default.value : undefined;
		added.push({
			id: 'file-variable:' + variable.name,
			name: variable.name,
			type: variableTypeOf(variable.type),
			description: variable.description ?? '',
			sensitive: variable.sensitive,
			...(fallback !== undefined ? { defaultValue: fallback } : {}),
		});
	}
	return added;
}

/**
 * Canvas variables the files already declare take the files' description, sensitivity, default and
 * (when it maps to a Studio type) type. A variable the previous read listed but this one does not was
 * deleted in the files, so it leaves the baseline too. Variables only the canvas has are kept.
 */
export function reconcileFileVariables(existing: readonly VariableDefinition[] | undefined, variables: readonly FileVariable[], previous: readonly FileVariable[] | undefined): VariableDefinition[] | undefined {
	if (!existing?.length) {
		return undefined;
	}
	const byName = new Map(variables.map(item => [item.name, item]));
	const removed = new Set((previous ?? []).map(item => item.name).filter(name => !byName.has(name)));
	let changed = false;
	const next: VariableDefinition[] = [];
	for (const variable of existing) {
		if (removed.has(variable.name)) {
			changed = true;
			continue;
		}
		const file = byName.get(variable.name);
		if (!file) {
			next.push(variable);
			continue;
		}
		const updated: VariableDefinition = { ...variable, description: file.description ?? '', sensitive: file.sensitive };
		const type = variableTypeOf(file.type);
		if (type !== 'any' && type !== variable.type && !(type === 'object' && variable.typeConstraint)) {
			updated.type = type;
		}
		if (file.default === undefined) {
			delete updated.defaultValue;
		} else if (file.default.kind === 'literal' && isVariableValue(file.default.value)) {
			updated.defaultValue = file.default.value;
		}
		if (JSON.stringify(updated) !== JSON.stringify(variable)) {
			changed = true;
			next.push(updated);
		} else {
			next.push(variable);
		}
	}
	return changed ? next : undefined;
}

/** The file value at a projection path such as `['ip_configuration', '0', 'name']`. */
function valueAt(values: { attributes: Readonly<Record<string, FileValue>>; blocks: readonly FileBlockValues[] }, path: readonly string[]): FileValue | undefined {
	let cursor = values;
	for (let index = 0; index < path.length; index++) {
		const segment = path[index];
		if (index === path.length - 1) {
			return cursor.attributes[segment];
		}
		const matching = cursor.blocks.filter(block => block.name === segment);
		let position = 0;
		if (/^\d+$/.test(path[index + 1] ?? '')) {
			position = Number(path[index + 1]);
			index++;
			if (index === path.length - 1) {
				return undefined;
			}
		}
		const next = matching[position];
		if (!next) {
			return undefined;
		}
		cursor = next;
	}
	return undefined;
}

/** Canvas text for a file literal, keeping `original` when it already means the same value. */
/**
 * Text of the file as a form holds it. In a form `${` starts an expression, and `$${` is the plain text. The service
 * gives the plain text without its second "$", and saving it like that would turn it into an expression.
 */
function formLiteral(value: unknown): unknown {
	if (typeof value === 'string') { return value.replace(/(?<!\$)\$\{/g, () => '$${'); }
	if (Array.isArray(value)) { return value.map(formLiteral); }
	return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, formLiteral(item)])) : value;
}

function textFor(value: unknown, original: string): string | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}
	const meaning = (text: string): unknown => {
		if (text === 'Enabled' || text === 'true') {
			return true;
		}
		if (text === 'Disabled' || text === 'false') {
			return false;
		}
		if (text.trim() && Number.isFinite(Number(text))) {
			return Number(text);
		}
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	};
	if (JSON.stringify(meaning(original)) === JSON.stringify(value) || original === value) {
		return original;
	}
	if (typeof value === 'string') {
		return value;
	}
	if (typeof value === 'boolean' && (original === 'Enabled' || original === 'Disabled')) {
		return value ? 'Enabled' : 'Disabled';
	}
	return typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value);
}

/** HCL text of a file value: expression text as written, literals as JSON (valid HCL). */
function valueText(value: FileValue | undefined): string | undefined {
	if (value?.kind === 'expression') { return value.text.trim(); }
	if (value?.kind === 'literal') { return typeof value.value === 'string' ? JSON.stringify(value.value) : value.value === null ? undefined : JSON.stringify(value.value); }
	return undefined;
}

/** `[tags, site_config[0].x]` or `["tags"]` as a list of entries; undefined when it is anything else. */
function listEntries(value: FileValue | undefined): string[] | undefined {
	if (value?.kind === 'literal') { return Array.isArray(value.value) && value.value.every(item => typeof item === 'string') ? value.value as string[] : undefined; }
	if (value?.kind !== 'expression') { return undefined; }
	const match = /^\[([\s\S]*)\]$/.exec(value.text.trim());
	if (!match) { return undefined; }
	const entries = match[1].split(',').map(item => item.trim()).filter(Boolean);
	return entries.every(item => /^[A-Za-z_][\w.\-\[\]"]*$/.test(item)) ? entries : undefined;
}

/**
 * The meta-arguments a file block sets: count, for_each, depends_on (on canvas resources) and the
 * lifecycle settings the form edits. Anything else stays in the file untouched.
 */
export function metaFromFile(file: Pick<FileResourceValues, 'attributes' | 'blocks'>, idByAddress: ReadonlyMap<string, string>): Resource['meta'] {
	const meta: NonNullable<Resource['meta']> = {};
	const count = valueText(file.attributes.count);
	const forEach = valueText(file.attributes.for_each);
	if (count) { meta.count = /^"\d+"$/.test(count) ? count.slice(1, -1) : count; }
	else if (forEach) { meta.forEach = forEach; }
	const provider = valueText(file.attributes.provider);
	if (provider && PROVIDER_REFERENCE.test(provider)) { meta.provider = provider; }
	const depends = listEntries(file.attributes.depends_on)?.map(address => idByAddress.get(address));
	if (depends?.length && depends.every(Boolean)) { meta.dependsOn = depends as string[]; }
	const lifecycle = file.blocks.find(block => block.name === 'lifecycle');
	if (lifecycle) {
		const flag = (name: string) => { const value = lifecycle.attributes[name]; return value?.kind === 'literal' && value.value === true; };
		const ignore = listEntries(lifecycle.attributes.ignore_changes);
		const settings = { ...(flag('prevent_destroy') ? { preventDestroy: true } : {}), ...(flag('create_before_destroy') ? { createBeforeDestroy: true } : {}), ...(ignore?.length ? { ignoreChanges: ignore.map(item => item.replace(/^"(.*)"$/, '$1')) } : {}) };
		if (Object.keys(settings).length) { meta.lifecycle = settings; }
	}
	return Object.keys(meta).length ? meta : undefined;
}

function nodeAddress(node: HostGraphSnapshot['nodes'][number]): string | undefined {
	if (node.kind === 'resource' && node.resourceType) {
		return `${node.resourceType}.${node.name}`;
	}
	if (node.kind === 'data' && node.resourceType) {
		return `data.${node.resourceType}.${node.name}`;
	}
	return node.kind === 'module' ? `module.${node.name}` : undefined;
}

const regionCode = (name: string) => name.toLowerCase().replace(/\s/g, '');

/**
 * `architecture` with each resource's name, region, settings and block values taken from the
 * files. Returns the same object when nothing changes.
 */
/**
 * `previous` is the last read of the same architecture's files. With it, an attribute or variable
 * that the files no longer contain is removed from the baseline (the files are the baseline), so a
 * deletion made in a code editor reaches the canvas, forms and Code view instead of lingering.
 */
export function hydrateResourceValues(architecture: Architecture, snapshot: HostGraphSnapshot, values: readonly FileResourceValues[], fileVariables: readonly FileVariable[] = [], previous?: { readonly resources: readonly FileResourceValues[]; readonly variables: readonly FileVariable[]; readonly outputs?: readonly FileOutput[] }, fileOutputs?: readonly FileOutput[], liveSchemas?: LiveSchemaMap, draftVariables?: readonly VariableDefinition[]): Architecture {
	const reconciled = reconcileFileVariables(architecture.variables, fileVariables, previous?.variables);
	const outputs = fileOutputs ? reconcileFileOutputs(architecture.outputs, fileOutputs, previous?.outputs) : undefined;
	const newVariables = variablesFromFiles(reconciled ?? architecture.variables, fileVariables);
	// A focused save echoes the declaration by name, without the Studio binding id.
	// Adopt only the id. Values and metadata must still come from the file.
	if (draftVariables && newVariables.length) {
		const ids = new Map(draftVariables.map(variable => [variable.name, variable.id]));
		for (const variable of newVariables) {
			variable.id = ids.get(variable.name) ?? variable.id;
		}
	}
	const variables = [...(reconciled ?? architecture.variables ?? []), ...newVariables];
	const previousByAddress = new Map((previous?.resources ?? []).map(item => [item.address, item]));
	const variableIdByName = new Map(variables.map(item => [item.name, item.id]));
	const byAddress = new Map(values.map(item => [item.address, item]));
	const addressById = new Map<string, string>();
	for (const node of snapshot.nodes) {
		const address = nodeAddress(node);
		if (address) {
			addressById.set(node.id, address);
		}
	}
	const { bindings } = projectTerraform(architecture, undefined, liveSchemas);
	const idByAddress = new Map([...addressById].map(([id, address]) => [address, id]));
	let changed = false;
	const resources = architecture.resources.map(resource => {
		const address = addressById.get(resource.id);
		const file = address ? byAddress.get(address) : undefined;
		if (!file) {
			return resource;
		}
		const next: Resource = { ...resource, settings: { ...resource.settings }, blocks: structuredClone(resource.blocks) };
		let touched = false;
		// Attributes the files set last time and no longer set were deleted in code: forget them.
		const before = address ? previousByAddress.get(address) : undefined;
		if (before && resource.kind !== 'module') {
			// A name that is gone from the file, or is an expression now, leaves the Terraform name.
			if (before.attributes.name?.kind === 'literal' && file.attributes.name?.kind !== 'literal' && next.terraformName && next.name !== next.terraformName) { next.name = next.terraformName; touched = true; }
			for (const attribute of Object.keys(before.attributes)) {
				if (Object.hasOwn(file.attributes, attribute) || attribute === 'name' || attribute === 'location' || attribute === 'region') {
					continue;
				}
				const key = (bindings.get(resource.id) ?? []).find(binding => binding.target === 'setting' && binding.path.length === 1 && binding.path[0] === attribute)?.key ?? attribute;
				const id = bindingKey({ kind: 'setting', name: key });
				// A field that was emptied on the canvas stays in the form, ready for its next value.
				if (next.settings[key] === '' && !next.fieldBindings?.[id] && !next.resourceRefs?.[id]) { continue; }
				if (next.settings[key] !== undefined) { delete next.settings[key]; touched = true; }
				if (next.fieldBindings?.[id]) { next.fieldBindings = { ...next.fieldBindings }; delete next.fieldBindings[id]; touched = true; }
				if (next.resourceRefs?.[id]) { next.resourceRefs = { ...next.resourceRefs }; delete next.resourceRefs[id]; touched = true; }
				if (next.terraformExtras && Object.hasOwn(next.terraformExtras.attrs, attribute)) {
					const attrs = { ...next.terraformExtras.attrs };
					delete attrs[attribute];
					next.terraformExtras = { ...next.terraformExtras, attrs };
					if (!hasTerraformExtras(next.terraformExtras)) { delete next.terraformExtras; }
					touched = true;
				}
			}
		}
		const literal = (path: readonly string[]) => {
			const found = valueAt(file, path);
			return found?.kind === 'literal' ? found.value : undefined;
		};
		// A field written as exactly `var.NAME` becomes a canvas variable binding.
		const bindVariable = (path: readonly string[], target: FieldTarget) => {
			const found = valueAt(file, path);
			const parsed = found?.kind === 'expression' ? variableReference(found.text) : undefined;
			const variableId = parsed ? variableIdByName.get(parsed.name) : undefined;
			const key = bindingKey(target);
			if (variableId && (next.fieldBindings?.[key]?.variableId !== variableId || (next.fieldBindings?.[key]?.path ?? []).join('.') !== parsed!.path.join('.'))) {
				next.fieldBindings = { ...next.fieldBindings, [key]: parsed!.path.length ? { variableId, path: parsed!.path } : { variableId } };
				touched = true;
			}
		};
		if (resource.kind === 'module') {
			if (!file.attributes.version && next.settings.Version) { next.settings.Version = ''; touched = true; }
			for (const [setting, attribute] of [['Source', 'source'], ['Version', 'version']] as const) {
				const value = literal([attribute]);
				if (typeof value === 'string' && value !== next.settings[setting]) {
					next.settings[setting] = value;
					touched = true;
				}
			}
			// A graph refresh carries forward only inspected caller fields. Reconcile them
			// against the actual file before treating the refresh as a save acknowledgement.
			const tracked = next.localModuleEdits;
			if (tracked) {
				const values = { ...tracked.values };
				for (const [name, prior] of Object.entries(tracked.values)) {
					const attr = file.attributes[name];
					if (tracked.source !== next.settings.Source || !attr || attr.kind === 'redacted') {
						delete values[name];
					} else if (attr.kind === 'literal') {
						if (matchesLiteral(prior, attr.value)) { continue; }
						values[name] = literalInput(attr.value);
					} else if (prior === null && attr.text.trim() === fieldExpression(next, { kind: 'setting', name: inputKey(name) }, variables, architecture)) {
						continue;
					} else {
						delete values[name];
					}
					if (prior === null) {
						const key = bindingKey({ kind: 'setting', name: inputKey(name) });
						const bindings = { ...next.fieldBindings }, refs = { ...next.resourceRefs };
						delete bindings[key];
						delete refs[key];
						next.fieldBindings = Object.keys(bindings).length ? bindings : undefined;
						next.resourceRefs = Object.keys(refs).length ? refs : undefined;
					}
					touched = true;
				}
				next.localModuleEdits = Object.keys(values).length ? { source: tracked.source, values } : undefined;
			}
			const item = moduleFor(next);
			if (item) {
				next.provider = item.provider;
				next.settings['Source type'] = 'Registry';
				const refs = { ...next.resourceRefs };
				const hidden: string[] = [];
				for (const name of Object.keys(item.inputs)) {
					const key = inputKey(name);
					const id = bindingKey({ kind: 'setting', name: key });
					delete refs[id];
					delete next.settings[key];
					const field = file.attributes[name];
					if (!field) { continue; }
					if (field.kind === 'redacted') { hidden.push(id); continue; }
					if (field.kind === 'literal') { next.settings[key] = JSON.stringify(field.value); continue; }
					const parts = field.text.trim().split('.');
					const attribute = parts.pop()!;
					const resourceId = idByAddress.get(parts.join('.'));
					if (resourceId && /^[\w-]+$/.test(attribute)) {
						refs[id] = { refs: [{ resourceId, attribute }] };
					} else { next.settings[key] = '=' + field.text; }
				}
				next.resourceRefs = Object.keys(refs).length ? refs : undefined;
				next.setInFile = hidden.length ? hidden : undefined;
				touched ||= next.provider !== resource.provider || JSON.stringify(next.settings) !== JSON.stringify(resource.settings)
					|| JSON.stringify(next.resourceRefs) !== JSON.stringify(resource.resourceRefs) || JSON.stringify(next.setInFile) !== JSON.stringify(resource.setInFile);
			}
		} else {
			const findBlock = (blocks: ResourceBlock[], id: string): ResourceBlock | undefined => {
				for (const block of blocks) {
					if (block.id === id) {
						return block;
					}
					const child = findBlock(block.blocks, id);
					if (child) {
						return child;
					}
				}
				return undefined;
			};
			for (const binding of bindings.get(resource.id) ?? []) {
				const target: FieldTarget = binding.target === 'name' ? { kind: 'name' } : binding.target === 'region' ? { kind: 'region' }
					: binding.target === 'setting' ? { kind: 'setting', name: binding.key } : { kind: 'block', blockId: binding.blockId!, name: binding.key };
				bindVariable(binding.path, target);
				const value = literal(binding.path);
				if (value === undefined) {
					continue;
				}
				if (binding.target === 'name') {
					if (typeof value === 'string' && value !== next.name) {
						next.name = value;
						touched = true;
					}
				} else if (binding.target === 'region') {
					const region = typeof value === 'string' ? providerRegions[resource.provider].find(item => regionCode(item) === regionCode(value)) ?? value : undefined;
					if (region && region !== next.region) {
						next.region = region;
						touched = true;
					}
				} else if (binding.target === 'setting') {
					const text = textFor(value, binding.original);
					if (text !== undefined && text !== next.settings[binding.key]) {
						next.settings[binding.key] = text;
						touched = true;
					}
				} else if (binding.blockId) {
					const block = findBlock(next.blocks, binding.blockId);
					const text = textFor(value, binding.original);
					if (block && text !== undefined && text !== block.values[binding.key]) {
						block.values[binding.key] = text;
						touched = true;
					}
				}
			}
			// A new block starts with example values, such as an address space. One from a file that leaves the argument out has none.
			for (const [key, example] of Object.entries(resourceDefinition(resource).defaults)) {
				const path = fieldPath(key);
				if ((path.length === 1 || resource.kind !== 'cluster') && next.settings[key] === example && !valueAt(file, path)) {
					delete next.settings[key];
					touched = true;
				}
			}
			// Catalogue resources use attribute names as setting keys: add literal fields the file sets.
			for (const field of resource.catalogue?.fields ?? []) {
				if (field.name === 'name' && hasNameArgument(resource)) {
					// The name has one place. A copy among the settings would win over a later rename.
					const value = literal(['name']);
					if (typeof value === 'string' && (value !== next.name || next.settings.name !== undefined)) {
						next.name = value;
						delete next.settings.name;
						touched = true;
					}
					continue;
				}
				if (next.settings[field.name] !== undefined) {
					continue;
				}
				const value = literal([field.name]);
				if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
					next.settings[field.name] = String(value);
					touched = true;
				}
			}
		}
		// Definitions can arrive after source values. Reconcile the actual source paths once known.
		// Bodies with a label (`dynamic`) stay in the file only; `setInFile` says that they are there.
		if (resource.kind !== 'module') {
			const resourceType = resourceDefinition(resource).type;
			const liveSchema = resourceType ? liveSchemas?.[schemaKey(resourceType, resource.blockKind)] : undefined;
			const definitions = liveSchema ? liveSchemaDefinitionTree(liveSchema) : (resource.blockKind === 'data' ? getDataDef(resourceType) : getDef(resourceType))?.attributes;
			if (definitions) {
				const existingBindings = bindings.get(resource.id) ?? [];
				const inherited = inheritedReferences(architecture, resource);
				const setInFile: string[] = [];
				const transfer = (source: Pick<FileResourceValues, 'attributes' | 'blocks'>, fields: readonly AttrDef[], previous: readonly ResourceBlock[], oldExtras: TerraformExtraBody | undefined, blockId?: string): { values: Record<string, string>; blocks: ResourceBlock[]; extras: TerraformExtraBody } => {
					const result: { values: Record<string, string>; blocks: ResourceBlock[]; extras: TerraformExtraBody } = { values: {}, blocks: [], extras: structuredClone(oldExtras ?? { attrs: {}, blocks: [] }) };
					const hidden = [...Object.entries(source.attributes).filter(([, value]) => value.kind === 'redacted').map(([name]) => name), ...source.blocks.filter(block => block.name === 'dynamic' && block.labels?.[0]).map(block => block.labels![0])];
					setInFile.push(...hidden.map(name => bindingKey(blockId ? { kind: 'block', blockId, name } : { kind: 'setting', name })));
					for (const definition of fields.filter(field => field.type !== 'block' && !field.readOnly).map(field => withInferredReferenceTypes(resourceDefinition(resource).type, field)!)) {
						const field = source.attributes[definition.name];
						if (!field) { continue; }
						const key = !blockId ? existingBindings.find(binding => binding.path.length === 1 && binding.path[0] === definition.name && binding.target === 'setting')?.key ?? definition.name : definition.name;
						const target: FieldTarget = blockId ? { kind: 'block', blockId, name: definition.name } : definition.name === 'name' ? { kind: 'name' } : ['location', 'region'].includes(definition.name) ? { kind: 'region' } : { kind: 'setting', name: key };
						if (field.kind === 'redacted') {
							// The file holds the secret now. Studio lets go of the typed text, so that a later save
							// never writes it over a secret that was changed in the file.
							const id = bindingKey(target);
							const held = target.kind === 'block' ? previous.find(block => block.id === blockId)?.values[key] : target.kind === 'setting' ? next.settings[key] : undefined;
							if (held && isPlainSecret(resource, id, held) && !isSensitiveExpression(held)) { result.values[key] = ''; }
							if (!setInFile.includes(id)) { setInFile.push(id); }
							continue;
						}
						const clearBinding = () => { const id = bindingKey(target); if (next.fieldBindings?.[id]) { next.fieldBindings = { ...next.fieldBindings }; delete next.fieldBindings[id]; } if (next.resourceRefs?.[id]) { next.resourceRefs = { ...next.resourceRefs }; delete next.resourceRefs[id]; } };
						// The file sets this field with an expression, so a value the canvas held for it (a palette
						// default such as 10.20.1.0/24) is not what Terraform uses. Blank it, or the canvas shows,
						// checks and overlaps a range the code never writes. A blank field is not written.
						const forgetCanvasValue = () => {
							const held = target.kind === 'block' ? previous.find(block => block.id === blockId)?.values[key] : target.kind === 'setting' ? next.settings[key] : undefined;
							if (held) { result.values[key] = ''; }
						};
						// The generator writes only fields the resource holds, so a field bound to a resource or
						// variable keeps a blank entry. Without it, a block rebuilt from the canvas (undo of a
						// delete, a restored step) is written without the reference.
						const keepBoundField = () => {
							if (target.kind === 'setting' || target.kind === 'block') { result.values[key] = ''; }
						};
						if (field.kind === 'expression' && typeof field.text === 'string' && field.text.length < 128 * 1024) {
							// A saved scalar reference chosen in the form is already typed.
							// Converting its echo to a second raw expression would add it
							// to every snapshot, including the one before the choice.
							if (!blockId && inherited.some(link => link.path.length === 1 &&
								link.path[0] === definition.name && link.expression === field.text.trim())) {
								delete result.extras.attrs[definition.name];
								continue;
							}
							const picked = next.resourceRefs?.[bindingKey(target)];
							const ref = picked?.refs.length === 1 && !picked.items ? picked.refs[0] : undefined;
							const address = ref && addressById.get(ref.resourceId);
							if (address && ref && field.text.trim() === address + '.' + ref.attribute) {
								keepBoundField();
								delete result.extras.attrs[definition.name];
								continue;
							}
							const moduleRef = /^module\.([\w-]+)\.([\w-]+)$/.exec(field.text.trim());
							const moduleId = moduleRef && idByAddress.get('module.' + moduleRef[1]);
							if (moduleRef && moduleId && architecture.resources.some(r => r.id === moduleId && r.kind === 'module')) {
								clearBinding();
								keepBoundField();
								next.resourceRefs = { ...next.resourceRefs, [bindingKey(target)]: { refs: [{ resourceId: moduleId, attribute: moduleRef[2] }] } };
								delete result.extras.attrs[definition.name];
								continue;
							}
							const reference = variableReference(field.text);
							if (reference && variableIdByName.has(reference.name)) { clearBinding(); keepBoundField(); next.fieldBindings = { ...next.fieldBindings, [bindingKey(target)]: reference.path.length ? { variableId: variableIdByName.get(reference.name)!, path: reference.path } : { variableId: variableIdByName.get(reference.name)! } }; delete result.extras.attrs[definition.name]; continue; }
							try {
								const parsed = parseHcl('value = ' + field.text);
								if (!parsed.blocks.length && Object.keys(parsed.attrs).length === 1 && Object.hasOwn(parsed.attrs, 'value')) {
									const mixed = parseMixedListHclValue(parsed.attrs.value, architecture, resource, definition, variables);
									clearBinding();
									if (mixed) {
										next.resourceRefs = { ...next.resourceRefs, [bindingKey(target)]: mixed };
										delete result.extras.attrs[definition.name];
										keepBoundField();
									} else {
										result.extras.attrs[definition.name] = parsed.attrs.value;
										forgetCanvasValue();
									}
								}
							} catch { /* Preserve the source file; do not claim an unparsed expression is configured in the model. */ }
						} else if (field.kind === 'literal') {
							clearBinding();
							delete result.extras.attrs[definition.name];
							const text = textFor(formLiteral(field.value), blockId ? previous.find(block => block.id === blockId)?.values[key] ?? '' : next.settings[key] ?? '');
							if (text !== undefined) {
								if (!blockId && definition.name === 'name') { next.name = text; }
								else if (!blockId && ['location', 'region'].includes(definition.name)) { if (!next.region || regionCode(next.region) !== regionCode(text)) { next.region = providerRegions[resource.provider].find(item => regionCode(item) === regionCode(text)) ?? text; } }
								else { result.values[key] = text; }
							}
						}
					}
					// A rule list written as `security_rule = [{...}]` reads into the same blocks; the next
					// save writes it in block syntax (see attributeBlocks.ts).
					const literalBlocks = (name: string, value: unknown, definitions: readonly AttrDef[]): FileBlockValues[] => (attributeValueAsBlocks(value) ?? []).map(entry => {
						const children = definitions.find(field => field.type === 'block' && field.name === name)?.children ?? [];
						const nested = Object.entries(entry).filter(([key]) => children.some(child => child.type === 'block' && child.name === key));
						return { name, attributes: Object.fromEntries(Object.entries(entry).filter(([key]) => !nested.some(([n]) => n === key)).map(([key, member]) => [key, { kind: 'literal', value: member } as FileValue])), blocks: nested.flatMap(([key, member]) => literalBlocks(key, member, children)) };
					});
					const sourceBlocks = [...source.blocks];
					for (const definition of fields.filter(field => field.type === 'block')) {
						const written = source.attributes[definition.name];
						if (written?.kind === 'literal' && !source.blocks.some(block => block.name === definition.name)) {
							sourceBlocks.push(...literalBlocks(definition.name, written.value, fields));
							if (!blockId) { delete next.settings[definition.name]; }
						}
					}
					const occurrences = new Map<string, number>();
					for (const block of sourceBlocks) {
						const definition = fields.find(field => field.type === 'block' && field.name === block.name);
						if (!definition) { continue; }
						const index = occurrences.get(block.name) ?? 0; occurrences.set(block.name, index + 1);
						const existing = previous.filter(item => item.type === block.name)[index];
						const id = existing?.id ?? crypto.randomUUID();
						const old = result.extras.blocks.find(item => item.resourceBlockId === id)?.body;
						const converted = transfer(block, definition.children ?? [], existing?.blocks ?? [], old, id);
						result.blocks.push({ id, type: block.name, values: { ...existing?.values, ...converted.values }, blocks: converted.blocks });
						result.extras.blocks = result.extras.blocks.filter(item => item.resourceBlockId !== id);
						if (hasTerraformExtras(converted.extras)) { result.extras.blocks.push({ type: block.name, labels: [], resourceBlockId: id, body: converted.extras }); }
					}
					return result;
				};
				const transferred = transfer(file, definitions, next.blocks, next.terraformExtras);
				next.settings = { ...next.settings, ...transferred.values }; next.blocks = transferred.blocks;
				// A new cluster starts with the size and count of its node pool as fields of their own. Once the file has
				// the pool as a block, those fields would show beside it, and an edit in them would never be written.
				for (const key of Object.keys(next.settings)) {
					const path = fieldPath(key);
					if (path.length === 1 || !next.blocks.some(block => block.type === path[0])) { continue; }
					const id = bindingKey({ kind: 'setting', name: key });
					delete next.settings[key];
					if (next.fieldBindings?.[id]) { next.fieldBindings = { ...next.fieldBindings }; delete next.fieldBindings[id]; }
					if (next.resourceRefs?.[id]) { next.resourceRefs = { ...next.resourceRefs }; delete next.resourceRefs[id]; }
				}
				next.terraformExtras = pruneTerraformExtras({ ...next, terraformExtras: transferred.extras }, next.blocks);
				if (!hasTerraformExtras(next.terraformExtras)) { delete next.terraformExtras; }
				if (setInFile.length) { next.setInFile = setInFile; } else { delete next.setInFile; }
				touched ||= JSON.stringify(next) !== JSON.stringify(resource);
			}
		}
		// The region is always filled in, so record whether the file chose it: a literal is this resource's own
		// and no container replaces it; an expression (usually the group's location) is not.
		const location = resource.kind === 'module' ? undefined : file.attributes.location;
		if (location && location.kind !== 'redacted' && containerRules(next).inherit.some(rule => rule.attr === 'location')) {
			const own = location.kind === 'literal';
			if (own !== !!next.inheritanceOverrides?.includes('location')) {
				next.inheritanceOverrides = own ? [...next.inheritanceOverrides ?? [], 'location'] : next.inheritanceOverrides!.filter(item => item !== 'location');
				touched = true;
			}
		}
		// Meta-arguments follow the attribute rule: the files set what they write, and what the
		// previous read had but the files no longer write was deleted in code.
		const written = metaFromFile(file, idByAddress) ?? {};
		const earlier = before ? metaFromFile(before, idByAddress) ?? {} : {};
		const merged: NonNullable<Resource['meta']> = { ...resource.meta };
		for (const keys of [['count', 'forEach'], ['dependsOn'], ['lifecycle'], ['provider']] as const) {
			if (keys.some(key => written[key] !== undefined)) { for (const key of keys) { if (written[key] !== undefined) { (merged as Record<string, unknown>)[key] = written[key]; } else { delete merged[key]; } } }
			else if (keys.some(key => earlier[key] !== undefined)) { for (const key of keys) { delete merged[key]; } }
		}
		const meta = Object.keys(merged).length ? merged : undefined;
		if (JSON.stringify(meta) !== JSON.stringify(resource.meta)) {
			if (meta) { next.meta = meta; } else { delete next.meta; }
			touched = true;
		}
		if (!touched) {
			return resource;
		}
		changed = true;
		return next;
	});
	const namespaces = placeKubernetesNamespaces({ ...architecture, resources: changed ? resources : architecture.resources }, snapshot, byAddress, previousByAddress);
	if (!changed && namespaces.resources === architecture.resources && newVariables.length === 0 && !reconciled && !outputs) {
		return architecture;
	}
	return { ...namespaces, ...(newVariables.length || reconciled ? { variables } : {}), ...(outputs ? { outputs } : {}) };
}

const namespacedKubernetesTypes = new Set([
	'kubernetes_config_map', 'kubernetes_cron_job', 'kubernetes_deployment', 'kubernetes_horizontal_pod_autoscaler', 'kubernetes_ingress',
	'kubernetes_job', 'kubernetes_limit_range', 'kubernetes_network_policy', 'kubernetes_pod', 'kubernetes_pod_disruption_budget',
	'kubernetes_resource_quota', 'kubernetes_role', 'kubernetes_role_binding', 'kubernetes_secret', 'kubernetes_service', 'kubernetes_service_account', 'kubernetes_stateful_set',
]);

/** Namespace membership is a metadata field, not a generic Terraform dependency. */
function placeKubernetesNamespaces(architecture: Architecture, snapshot: HostGraphSnapshot, current: ReadonlyMap<string, FileResourceValues>, previous: ReadonlyMap<string, FileResourceValues>): Architecture {
	const kind = (type: string) => type.replace(/_v\d+(?:alpha\d+|beta\d+)?$/, '');
	const config = (file: FileResourceValues) => {
		const provider = file.attributes.provider;
		if (!provider) { return 'kubernetes'; }
		return provider.kind === 'expression' && /^kubernetes(?:\.[A-Za-z_][\w-]*)?$/.test(provider.text.trim()) ? provider.text.trim() : undefined;
	};
	const namespaces = snapshot.nodes.filter(node => node.kind === 'resource' && kind(node.resourceType ?? '') === 'kubernetes_namespace');
	if (!namespaces.length) { return architecture; }
	const byAddress = new Map(namespaces.map(node => [nodeAddress(node)!, node.id]));

	function resolver(files: ReadonlyMap<string, FileResourceValues>) {
		const byName = new Map<string, string | null>();
		for (const [address, id] of byAddress) {
			const file = files.get(address);
			if (!file) { continue; }
			const name = valueAt(file, ['metadata', '0', 'name']);
			const provider = config(file);
			if (name?.kind === 'literal' && typeof name.value === 'string' && provider) {
				const key = provider + ':' + name.value;
				byName.set(key, byName.has(key) ? null : id);
			}
		}
		return (address: string) => {
			const file = files.get(address);
			if (!file) { return undefined; }
			const provider = config(file);
			const namespace = valueAt(file, ['metadata', '0', 'namespace']);
			if (!provider || !namespace) { return undefined; }
			if (namespace.kind === 'literal' && typeof namespace.value === 'string') { return byName.get(provider + ':' + namespace.value) ?? undefined; }
			if (namespace.kind !== 'expression') { return undefined; }
			const target = /^(kubernetes_namespace(?:_v1)?\.[A-Za-z_][\w-]*)\.metadata(?:\[0\]|\.0)\.name$/.exec(namespace.text.trim())?.[1];
			const parent = target ? files.get(target) : undefined;
			return target && parent && config(parent) === provider ? byAddress.get(target) : undefined;
		};
	}

	const currentParent = resolver(current);
	const previousParent = resolver(previous);
	const changes = new Map<string, string | undefined>();
	for (const node of snapshot.nodes) {
		if (node.kind !== 'resource' || !namespacedKubernetesTypes.has(kind(node.resourceType ?? ''))) { continue; }
		const resource = resourceById(architecture, node.id);
		const address = nodeAddress(node);
		if (!resource || !address || resource.canvasLocked || !current.has(address)) { continue; }
		const former = previousParent(address);
		const parent = currentParent(address);
		if (resource.visualParentId === null || resource.visualParentId === parent || (resource.visualParentId !== undefined && resource.visualParentId !== former)) { continue; }
		changes.set(resource.id, parent);
	}
	if (!changes.size) { return architecture; }
	const next = { ...architecture, resources: architecture.resources.map(resource => changes.has(resource.id) ? { ...resource, visualParentId: changes.get(resource.id) } : resource) };
	layoutNewResources(next, new Set(next.resources.filter(resource => !changes.has(resource.id)).map(resource => resource.id)));
	return fitResourceContainers(next);
}
