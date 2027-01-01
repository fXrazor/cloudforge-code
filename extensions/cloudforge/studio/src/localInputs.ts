import { memberShape, moduleShape, nestedIssue } from './moduleShape.ts';
import { bindingKey, type VariableBinding, type ResourceRefEntry } from './fieldBindings.ts';
import { inputKey } from './readyModules.ts';
import type { Architecture, Resource } from './model.ts';
import type { HostModuleInspection, HostModuleVariable } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';
import { isSensitiveProperty } from '../../src/canvas/sensitiveNames.ts';

export type LocalValue = string | boolean | { json: string } | VariableBinding | ResourceRefEntry;

export const localKey = (name: string) => bindingKey({ kind: 'setting', name: inputKey(name) });

export function validInput(name: string) {
	return /^[A-Za-z_][\w-]{0,127}$/.test(name) && !['source', 'version', 'providers', 'depends_on', 'count', 'for_each', 'lifecycle', 'locals', 'provider', '__proto__', 'constructor', 'prototype'].includes(name) && !isSensitiveProperty(name);
}

export function inputAccess(resource: Resource, inspection: HostModuleInspection, revision: string | undefined, caller: FileResourceValues | undefined, field: HostModuleVariable) {
	const label = resource.terraformName ?? resource.name;
	if (resource.meta?.count || resource.meta?.forEach) { return 'Repeated calls need an instance selection. Edit in Terraform.'; }
	if (!inspection.directBindings) { return 'This inspection has no field mappings. Inputs are read-only.'; }
	if (resource.kind !== 'module' || inspection.status !== 'local' || inspection.sourceKind !== 'local' ||
		!inspection.moduleRevision || inspection.graph?.sourceRevision !== inspection.moduleRevision ||
		inspection.graph.status !== 'complete' || !revision || inspection.callerRevision !== revision ||
		inspection.modulePath.length !== 1 || inspection.modulePath[0] !== label ||
		resource.settings.Source !== inspection.source || caller?.address !== 'module.' + label ||
		caller.attributes.source?.kind !== 'literal' || caller.attributes.source.value !== inspection.source) {
		return 'Refresh the inspection after saving the module call.';
	}

	if (!inspection.variables.includes(field) || !validInput(field.name) || field.sensitive) { return 'Protected input. Edit in Terraform.'; }
	if (inspection.unresolvedInstances?.includes(field.name)) {
		return 'Cannot verify every instance. Check the collection, filters and unique keys in Terraform before editing this shared input.';
	}
	const shape = moduleShape(field.typeExpr);
	if (!shape) { return 'Edit this type in Terraform.'; }
	const uses = inspection.directBindings.filter(item => item.input === field.name);
	if (!uses.length || uses.some(use => /^module\.[^.]+$/.test(use.address))) { return 'No verified field mapping. Nested or repeated calls need a complete, unambiguous inspection.'; }
	if (!uses.some(reversible)) { return 'The child computes this value. Edit the caller in Terraform.'; }
	if (uses.some(use => use.path.split('.').some(part => isSensitiveProperty(part)))) { return 'Protected child field.'; }
	if (uses.some(use => !memberShape(shape, use.inputPath))) { return 'Unknown input member. Edit in Terraform.'; }
	const existing = caller.attributes[field.name];
	if (existing || inspection.passedInputs.includes(field.name)) {
		if (existing?.kind !== 'literal' || nestedIssue(JSON.stringify(existing.value), shape)) {
			return 'Existing expression or protected value. Edit in Terraform.';
		}
	}
	return undefined;
}

export function literalInput(value: unknown) {
	return typeof value === 'string' || typeof value === 'boolean' ? value : { literal: value };
}

export function matchesLiteral(value: unknown, literal: unknown) {
	return JSON.stringify(value) === JSON.stringify(literalInput(literal));
}

/** Give Undo the caller's original arguments only after inspection has verified the editable inputs. */
export function inspectedBaseline(base: Architecture, cache: InspectionCache, revision: string, files: readonly FileResourceValues[]): Architecture {
	let changed = false;
	const resources = base.resources.map(resource => {
		if (resource.kind !== 'module') { return resource; }
		const label = resource.terraformName ?? resource.name;
		if (!cache[label]?.inspection || cache[label].loading || cache[label].error) { return resource; }
		const caller = files.find(file => file.address === 'module.' + label);
		const inspection = caller && resolveCalls(cache, label, caller, resource);
		if (!caller || !inspection) { return resource; }
		if (resource.localModuleEdits && resource.localModuleEdits.source !== resource.settings.Source) { return resource; }
		const values = { ...resource.localModuleEdits?.values };
		let added = false;
		for (const field of inspection.variables) {
			const attr = caller.attributes[field.name];
			if (attr?.kind !== 'literal' || Object.hasOwn(values, field.name) || inputAccess(resource, inspection, revision, caller, field)) { continue; }
			values[field.name] = literalInput(attr.value);
			added = true;
		}
		if (!added) { return resource; }
		changed = true;
		return { ...resource, localModuleEdits: { source: resource.settings.Source, values } };
	});
	return changed ? { ...base, resources } : base;
}

export function inputPatch(resource: Resource, name: string, value: LocalValue | undefined) {
	const source = resource.settings.Source;
	const values = { ...(resource.localModuleEdits?.source === source ? resource.localModuleEdits?.values : {}) };
	const key = localKey(name);
	const resourceRefs = { ...resource.resourceRefs };
	const fieldBindings = { ...resource.fieldBindings };
	delete resourceRefs[key];
	delete fieldBindings[key];
	if (value === undefined) {
		delete values[name];
	} else if (typeof value === 'object' && 'json' in value) {
		values[name] = literalInput(JSON.parse(value.json));
	} else if (typeof value === 'object') {
		// The normal field bindings own IDs, dependency checks and variable renames.
		values[name] = null;
		if ('resourceId' in value) { resourceRefs[key] = { refs: [value] }; }
		else { fieldBindings[key] = value; }
	} else {
		values[name] = value;
	}
	return {
		localModuleEdits: Object.keys(values).length ? { source, values } : undefined,
		resourceRefs: Object.keys(resourceRefs).length ? resourceRefs : undefined,
		fieldBindings: Object.keys(fieldBindings).length ? fieldBindings : undefined,
	};
}

type Binding = NonNullable<HostModuleInspection['directBindings']>[number];
export type InputUse = Omit<Binding, 'mode'> & { mode?: Binding['mode'] | 'downstream' };
type Uses = readonly InputUse[];

export function reversible(use: InputUse) {
	return !/^module\.[^.]+$/.test(use.address) && (use.mode === undefined || use.mode === 'alias');
}

export function formatUse(use: InputUse) {
	if (use.mode === 'downstream') { return 'Depends on an affected resource'; }
	if (use.mode === 'lookup') { return use.path + ' (calculated lookup, read-only)'; }
	if (use.mode === 'expression') { return use.path + ' (derived expression, read-only)'; }
	const suffix = use.inputPath?.map(part => typeof part === 'number' ? '[' + part + ']' : '.' + part).join('') ?? '';
	return use.input + suffix + (use.mode === 'alias' ? ' via local' : '') + ' → ' + use.path;
}

/** The host normalises child edges into provider-to-consumer order. Follow
 * references through intermediate nodes, without treating them as writable. */
export function reviewUses(inspection: HostModuleInspection, input: string): InputUse[] {
	const uses: InputUse[] = inspection.directBindings?.filter(item => item.input === input) ?? [];
	const graph = inspection.graph;
	if (!graph || !uses.length) { return uses; }
	const addresses = new Set(uses.map(use => use.address));
	const edges = new Map<string, string[]>();
	for (const edge of graph.edges) {
		if (!['reference', 'explicit'].includes(edge.kind.toLowerCase())) { continue; }
		const list = edges.get(edge.fromId) ?? [];
		list.push(edge.toId);
		edges.set(edge.fromId, list);
	}
	const visited = new Set(graph.nodes.filter(node => addresses.has((node.kind === 'module' ? 'module' : node.resourceType) + '.' + node.name)).map(node => node.id));
	for (const id of visited) {
		for (const target of edges.get(id) ?? []) { visited.add(target); }
	}
	for (const node of graph.nodes) {
		if (node.kind !== 'resource' || !visited.has(node.id)) { continue; }
		const address = node.resourceType + '.' + node.name;
		if (!addresses.has(address)) {
			uses.push({ input, address, mode: 'downstream', path: '' });
			addresses.add(address);
		}
	}
	return uses;
}

export function affectedResources(uses: Uses) {
	return [...new Set(uses.map(use => use.address))].sort();
}

/** A staged edit is deliberately outside the architecture, autosave and Undo history. */
export function inputDecision(field: HostModuleVariable, uses: Uses, next: LocalValue | undefined, approved = false) {
	const shape = moduleShape(field.typeExpr);
	if (!shape || field.sensitive || !validInput(field.name) || !uses.some(reversible) || uses.some(use => use.input !== field.name || !memberShape(shape, use.inputPath))) { return { error: 'Refresh the inspection.', commit: false }; }
	const issue = next && typeof next === 'object' && 'json' in next ? nestedIssue(next.json, shape, uses.map(use => use.inputPath ?? [])) : undefined;
	return { error: issue, commit: !issue && (approved || affectedResources(uses).length === 1) };
}

type InspectionCache = Record<string, { inspection: HostModuleInspection | null; loading: boolean; error?: string }>;

// Only consume explicit, type-checked literals. Terraform map comprehensions reject
// duplicate keys, whereas distinct() and toset() deliberately collapse strings.
function calculatedInstances(use: InputUse, type: string | undefined, value: unknown): string[] | undefined {
	const shape = moduleShape(type);
	if (!shape || (shape.kind !== 'list' && shape.kind !== 'map') || !shape.element ||
		!value || typeof value !== 'object' || Array.isArray(value) !== (shape.kind === 'list')) { return undefined; }
	const entries = Object.entries(value);
	if (!entries.length || entries.length > 512 || nestedIssue(JSON.stringify(value), shape)) { return undefined; }
	const numeric = (size: number) => size > 0 && size <= 32 ? Array.from({ length: size }, (_, i) => '[' + i + ']') : undefined;
	if (use.mode === 'mapLength') { return shape.kind === 'map' ? numeric(entries.length) : undefined; }
	if (use.mode === 'uniqueLength') {
		return shape.kind === 'list' && shape.element.kind === 'string' && Array.isArray(value) &&
			value.every(v => typeof v === 'string' && /^[\x20-\x7e]*$/.test(v)) ? numeric(new Set(value).size) : undefined;
	}
	const spec = use.projection;
	if (!spec) { return undefined; }
	const fields = shape.element.members;
	if (spec.filter && fields?.[spec.filter]?.shape.kind !== 'bool') { return undefined; }
	if (spec.key === 'field' && (!spec.member || fields?.[spec.member]?.shape.kind !== 'string')) { return undefined; }
	if (spec.key === 'value' && shape.element.kind !== 'string') { return undefined; }
	const keys = new Set<string>();
	for (const [index, entry] of entries) {
		const read = (name: string) => entry && typeof entry === 'object' && Object.hasOwn(entry, name) ? entry[name] : undefined;
		if (spec.filter) {
			const enabled = read(spec.filter);
			if (typeof enabled !== 'boolean') { return undefined; }
			if (!enabled) { continue; }
		}
		if (spec.conditions) {
			const stack: boolean[] = [];
			for (const token of spec.conditions) {
				if (token === '!' && stack.length) { stack.push(!stack.pop()); }
				else if ((token === '&&' || token === '||') && stack.length >= 2) {
					const right = stack.pop()!, left = stack.pop()!;
					stack.push(token === '&&' ? left && right : left || right);
				} else {
					const flag = read(token);
					if (fields?.[token]?.shape.kind !== 'bool' || typeof flag !== 'boolean') { return undefined; }
					stack.push(flag);
				}
			}
			if (stack.length !== 1) { return undefined; }
			if (!stack[0]) { continue; }
		}
		let key = spec.key === 'field' ? read(spec.member!) : spec.key === 'value' ? entry : index;
		if (spec.transform) {
			if (typeof key !== 'string' || !/^[\x20-\x7e]+$/.test(key)) { return undefined; }
			key = spec.transform === 'lower' ? key.toLowerCase() : spec.transform === 'upper' ? key.toUpperCase() : key.trim();
		}
		if (spec.suffix) {
			const suffix = read(spec.suffix);
			if (fields?.[spec.suffix]?.shape.kind !== 'string' || typeof key !== 'string' ||
				typeof suffix !== 'string' || !spec.separator) { return undefined; }
			key += spec.separator + suffix;
		}
		if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(key) || keys.has(key)) { return undefined; }
		keys.add(key);
		if (keys.size > 32) { return undefined; }
	}
	if (spec.key === 'count') { return numeric(keys.size); }
	return keys.size ? [...keys].sort().map(k => '[' + JSON.stringify(k) + ']') : undefined;
}

/** Join only calls explicitly inspected in this project. Never infer an instance from its source. */
export function resolveCalls(cache: InspectionCache, label: string, caller?: FileResourceValues, resource?: Resource) {
	const root = cache[label]?.inspection;
	if (!root?.directBindings?.some(use => use.address.startsWith('module.'))) { return root ?? null; }
	const pending = new Map<string, string[]>();
	const unresolvedInstances = new Set<string>();
	let remaining = 512;
	function instances(parent: HostModuleInspection, use: InputUse): string[] | undefined {
		if (use.mode === 'counted') {
			const count = use.count;
			return count && Number.isInteger(count) && count > 0 && count <= 32
				? Array.from({ length: count }, (_, i) => '[' + i + ']') : undefined;
		}
		if (!use.mode || use.mode === 'alias') { return ['']; }
		let name = use.driver;
		if (!name || name === use.input || caller?.address !== 'module.' + label) { return undefined; }
		const type = parent.variables.find(v => v.name === name)?.typeExpr?.trim();
		// Walk a driver back through direct pass-through arguments only. Each ancestor
		// was checked during expansion. A conversion, alias or computed key is ambiguous.
		let current = parent;
		while (true) {
			if (!validInput(name) || !current.passedInputs.includes(name) ||
				!current.variables.some(v => v.name === name && !v.sensitive && v.typeExpr?.trim() === type)) { return undefined; }
			if (current === root) { break; }
			if (current.modulePath.length < 2) { return undefined; }
			const ancestor = cache[current.modulePath.slice(0, -1).join('.')]?.inspection;
			const address = 'module.' + current.modulePath.at(-1);
			const sources = ancestor?.directBindings?.filter(b => b.address === address && b.path === name);
			if (!ancestor || sources?.length !== 1 || sources[0].inputPath || sources[0].mode) { return undefined; }
			name = sources[0].input;
			current = ancestor;
		}
		const edit = resource?.localModuleEdits?.values[name];
		const literal = caller.attributes[name];
		if (literal?.kind !== 'literal') { return undefined; }
		const value = literal.value;
		if (edit !== undefined && !matchesLiteral(edit, value)) { return undefined; }
		if (use.mode === 'projected' || use.mode === 'mapLength' || use.mode === 'uniqueLength') {
			return calculatedInstances(use, type, value);
		}
		if (use.mode === 'enabledInput') { return type === 'bool' && value === true ? ['[0]'] : undefined; }
		const list = Array.isArray(value) && type?.startsWith('list(') ? value : undefined;
		const map = value && typeof value === 'object' && !Array.isArray(value) && type?.startsWith('map(') ? Object.keys(value) : undefined;
		const count = use.mode === 'lengthInput' ? list?.length ?? map?.length : use.mode === 'countInput' && type === 'number' ? value : undefined;
		if (typeof count === 'number' && Number.isInteger(count) && count > 0 && count <= 32) {
			return Array.from({ length: count }, (_, i) => '[' + i + ']');
		}
		const set = use.mode === 'eachInput' && type === 'set(string)' || use.mode === 'setInput' && type === 'list(string)';
		const keys = set && Array.isArray(value) && value.length <= 512 ? [...new Set(value)] : (use.mode === 'eachInput' || use.mode === 'mapInput') ? map ?? [] : [];
		if (!keys.length || keys.length > 32 || keys.some(key => typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(key))) { return undefined; }
		return keys.sort().map(key => '[' + JSON.stringify(key) + ']');
	}
	function expand(parent: HostModuleInspection, input: string, original = input): Binding[] | undefined {
		const result: Binding[] = [];
		for (const use of reviewUses(parent, input)) {
			if (--remaining < 0) { return undefined; }
			if (!use.address.startsWith('module.')) {
				result.push({ ...use, mode: use.mode === 'downstream' ? 'expression' : use.mode });
				continue;
			}
			const name = use.address.slice(7);
			const ref = parent.childModules.find(c => c.name === name);
			const path = [...parent.modulePath, name];
			const key = path.join('.');
			const entry = cache[key];
			const child = entry?.inspection;
			const suffixes = instances(parent, use);
			if (!suffixes && use.driver) { unresolvedInstances.add(original); }
			if (!ref?.isLocal || path.length > 8 || !suffixes || !validInput(use.path)) { return undefined; }
			if (!child || entry.loading || entry.error || child.modulePath.join('.') !== key ||
				child.status !== 'local' || child.sourceKind !== 'local' || child.source !== ref.source ||
				!parent.moduleRevision || child.parentRevision !== parent.moduleRevision ||
				child.callerRevision !== parent.callerRevision || !child.moduleRevision ||
				child.graph?.sourceRevision !== child.moduleRevision || child.graph.status !== 'complete' ||
				child.graph.workspaceId !== parent.graph?.workspaceId || child.graph.architectureId !== parent.graph?.architectureId) {
				if (!entry?.loading) { pending.set(key, path); }
				return undefined;
			}
			if (!child.variables.some(v => v.name === use.path && !v.sensitive) || !child.passedInputs.includes(use.path)) { return undefined; }
			const leaves = expand(child, use.path, original);
			if (!leaves?.length) { return undefined; }
			for (const leaf of leaves) {
				const parts = [...use.inputPath ?? [], ...leaf.inputPath ?? []];
				if (parts.length > 8) { return undefined; }
				remaining -= suffixes.length - 1;
				if (remaining < 0) { return undefined; }
				for (const instance of suffixes) {
					const address = use.address + instance + '.' + leaf.address;
					const mode = leaf.mode ?? (use.mode === 'alias' ? 'alias' : undefined);
					result.push({ ...leaf, address, input, mode, ...(parts.length ? { inputPath: parts } : {}) });
				}
			}
		}
		return result;
	}
	const forwarded = new Set(root.directBindings.filter(use => use.address.startsWith('module.')).map(use => use.input));
	const directBindings = root.directBindings.filter(use => !forwarded.has(use.input));
	for (const input of forwarded) {
		const resolved = expand(root, input);
		if (resolved) { directBindings.push(...resolved); }
	}
	return { ...root, directBindings, pendingCalls: [...pending.values()], unresolvedInstances: [...unresolvedInstances] };
}
