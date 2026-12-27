/*---------------------------------------------------------------------------------------------
 *  Form Build Terraform: build the Terraform each catalogue resource form writes and check it.
 *  Local half (this file, no network): blank values never written, required arguments flagged
 *  while empty and written once filled. Provider half: scripts/form-build-terraform.mjs writes the
 *  filled configurations so `tofu validate` can check them against the real provider.
 *--------------------------------------------------------------------------------------------*/
import type { Architecture, CatalogueEntry, CatalogueField, Provider, Resource, ResourceBlock } from './model.ts';
import { providerRegions } from './fixture.ts';
import { architectureDiagnostics } from './diagnostics.ts';
import { terraformCode } from './terraformProjection.ts';
import { getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { limits, type Limits } from './cloudlab-core/catalog/types.ts';
import { oneOfIssues, oneOfRules, unmetOneOf, unmetTogether } from './providerRules.ts';
import { additionalBlocks, requiredBlockInstances, type BlockDefinition } from './formDefinition.ts';
import { isSensitiveProperty } from './variables.ts';

export type FormBuildFinding = { type: string; kind: 'blank-written' | 'required-not-flagged' | 'required-not-written' | 'curated-not-required' | 'filled-has-errors' | 'needs-required-block'; field?: string; detail: string };

/** The resource a palette click creates (App.addCatalogueResource), optionally with every required field filled. */
export function formResource(entry: CatalogueEntry, provider: Provider, fill = false): Resource {
	const id = 'fbt-' + entry.type;
	placeholderProvider = provider;
	const curated = getDef(entry.type)?.attributes ?? [];
	const skip = ['name', 'location', 'region'];
	const required = entry.fields.filter(field => field.required && !skip.includes(field.name));
	const withRules = (field: CatalogueField) => { const attribute = curated.find(item => item.name === field.name); return (attribute ? { ...field, ...(attribute.options ? { options: attribute.options } : {}), ...limits(attribute), itemOptions: attribute.itemOptions, format: attribute.format, example: attribute.example, type: attribute.type === 'list' ? 'list' : field.type } : field) as CatalogueField; };
	const settings: Record<string, string> = Object.fromEntries(required.map(field => [field.name, fill ? placeholder(withRules(field)) : field.default === undefined ? '' : String(field.default)]));
	if (fill) {
		// What the user must also fill: fields the curated form marks required, and one-of groups the provider enforces in code.
		const extra = [...curated.filter(attribute => attribute.required && attribute.type !== 'block' && !skip.includes(attribute.name)).map(attribute => attribute.name)];
		for (const name of extra) {
			const attribute = curated.find(item => item.name === name);
			const field = entry.fields.find(item => item.name === name) ?? (attribute ? { name, type: attribute.type, element: elementKind(attribute), format: attribute.format, example: attribute.example, options: attribute.options, ...limits(attribute), itemOptions: attribute.itemOptions, description: '' } as unknown as CatalogueField : undefined);
			if (field && !settings[name]) { settings[name] = placeholder(field); }
		}
		// A sample trust must be a concrete issuer, audience and subject, not generic placeholders.
		if (entry.type === 'azurerm_federated_identity_credential') {
			settings.issuer = 'https://issuer.example.invalid/cluster';
			settings.subject = 'system:serviceaccount:sample:worker';
			settings.audience = JSON.stringify(['api://AzureADTokenExchange']);
		}
		// Identity policies (attached to a user, role or group) carry no Principal.
		if (/^aws_(iam_(group_|role_|user_)?policy|iot_policy|ssoadmin_permission_set_inline_policy)$/.test(entry.type)) { const key = settings.policy !== undefined ? 'policy' : 'inline_policy'; if (settings[key] !== undefined) settings[key] = JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'example:Read', Resource: '*' }] }); }
		// A listed value must come from the curated list when there is one.
		for (const name of Object.keys(settings)) { const options = curated.find(item => item.name === name)?.options; if (options?.length && !options.includes(settings[name])) { settings[name] = options[0]; } }
	}
	const resource = { id, kind: 'generic', catalogue: entry, provider, name: entry.type.replace(/^(azurerm|aws|google)_/, '') + '_fbt', region: providerRegions[provider][0], settings, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } } as Resource;
	// A palette click starts the resource with its required blocks (App.addCatalogueResource does the same).
	let next = 0;
	const definitions = additionalBlocks(resource);
	resource.blocks = requiredBlockInstances(definitions, () => id + '-block-' + next++);
	if (fill) {
		fillBlocks(resource.blocks, definitions);
		// A user picks one member of each pick-one group (at the root or inside a block): the first simple one, as the form lists it.
		for (let pass = 0; pass < 3; pass++) for (const rule of oneOfRules(entry.type)) {
			for (const scope of [...unmetOneOf(resource, rule), ...unmetTogether(resource, rule).flatMap(item => item.missing.map(member => ({ ...item, members: [member] })))]) {
				let level: readonly BlockDefinition[] = definitions;
				let attributes: readonly AttrDef[] = getDef(entry.type)?.attributes ?? [];
				for (const type of scope.prefix) { const definition = level.find(item => item.type === type); level = definition?.children ?? []; attributes = definition?.attributes ?? []; }
				const simple = scope.members.filter(member => !member.includes('.'));
				// Skip a member that would clash with a value the form already starts with (a VM's OS disk type rules out os_managed_disk_id).
				const conflicts = () => oneOfIssues(resource, entry.type).filter(issue => /Set only one/.test(issue)).length;
				const clashes = (member: string) => { const before = conflicts(); const had = Object.hasOwn(scope.values, member); scope.values[member] = 'x'; const after = conflicts(); if (!had) { delete scope.values[member]; } return after > before; };
				const settable = simple.filter(member => attributes.some(attribute => attribute.name === member && !attribute.readOnly && attribute.type !== 'block'));
				const choice = settable.find(member => !clashes(member)) ?? simple.find(member => level.some(item => item.type === member)) ?? settable[0];
				if (!choice) { continue; }
				const block = level.find(item => item.type === choice);
				if (block) { const added = requiredBlockInstances([{ ...block, min: 1 }], () => id + '-block-' + next++); fillBlocks(added, level); scope.blocks.push(...added); continue; }
				const attribute = attributes.find(item => item.name === choice);
				scope.values[choice] = attribute?.options?.length && attribute.type !== 'list' ? attribute.options[0] : placeholder({ name: choice, type: attribute?.type ?? 'string', element: attribute ? elementKind(attribute) : undefined, format: attribute?.format, example: attribute?.example, options: attribute?.options, ...limits(attribute), itemOptions: attribute?.itemOptions, description: '' } as unknown as CatalogueField);
			}
		}
	}
	return resource;
}

const elementKind = (attribute: AttrDef): string | undefined => { const shape = attribute.literalShape as { kind?: string; element?: { kind?: string } } | undefined; return shape?.kind === 'map' ? shape.element?.kind : undefined; };

/** Fill the required fields of each block the way a user would. */
function fillBlocks(blocks: ResourceBlock[], definitions: readonly BlockDefinition[]): void {
	for (const block of blocks) {
		const definition = definitions.find(item => item.type === block.type);
		if (!definition) { continue; }
		for (const attribute of definition.attributes ?? []) {
			if (!attribute.required || block.values[attribute.name]) { continue; }
			block.values[attribute.name] = attribute.options?.length && attribute.type !== 'list' ? attribute.options[0] : placeholder({ name: attribute.name, type: attribute.type, element: elementKind(attribute), format: attribute.format, example: attribute.example, ...limits(attribute), itemOptions: attribute.itemOptions, options: attribute.options, description: '', ...(attribute.default !== undefined ? { default: attribute.default } : {}) } as unknown as CatalogueField);
		}
		fillBlocks(block.blocks, definition.children);
	}
}


/** Which provider's id style placeholders use (set per form by formResource). */
let placeholderProvider: Provider = 'azure';

/** A syntactically valid stand-in for a required value; provider validation decides if it is acceptable. */
export function placeholder(field: CatalogueField): string {
	const rule = field as CatalogueField & { format?: string; example?: string };
	const listed = (field.type as string) === 'list';
	const ruled = rule.example ?? (rule.format === 'arn' ? 'arn:aws:iam::111122223333:role/fbt-' + field.name.replaceAll('_', '-') : rule.format === 'iam-member' ? 'user:fbt@example.com' : undefined);
	if (ruled && field.default === undefined && !field.options?.length) { return listed ? JSON.stringify([ruled]) : ruled; }
	if (field.default !== undefined) { return typeof field.default === 'object' ? JSON.stringify(field.default) : String(field.default); }
	const items = (field as { itemOptions?: string[] }).itemOptions;
	if (items?.length) { return JSON.stringify([items[0]]); }
	if (field.options?.length) { return (field.type as string) === 'list' ? JSON.stringify([field.options[0]]) : field.options[0]; }
	const { min, max, length } = field as Limits;
	if (field.type === 'number') { return String(Math.min(Math.max(field.name === 'priority' ? 100 : 1, min ?? -Infinity), max ?? Infinity)); }
	if (field.type === 'bool') { return 'false'; }
	if ((field.type as string) === 'map') { const element = (field as { element?: string }).element; return JSON.stringify({ fbt: element === 'bool' ? true : element === 'object' ? { source_bot_version: '1' } : 'fbt' }); }
	if (/^policy_data$/.test(field.name)) { return '{"bindings":[]}'; }
	if ((field.type as string) === 'list' && /policy|secret/.test(field.name)) { return JSON.stringify(['fbt-' + field.name.replaceAll('_', '-')]); }
	if ((field.type as string) === 'json' || /policy|document|_json$/.test(field.name) && !(length && (length[0] > 100 || length[1] < 200))) { return JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: 'example:Read', Resource: '*' }] }); }
	if (isSensitiveProperty(field.name)) { return 'var.fbt_' + field.name; }
	const text = /^(tenant|subscription|client|object|principal|application)_id$/.test(field.name) ? '00000000-0000-0000-0000-000000000000' : /^account_id$/.test(field.name) && placeholderProvider === 'aws' ? '111122223333' : /_ids?$/.test(field.name) ? (placeholderProvider === 'azure' ? '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-fbt/providers/Example/items/fbt' : 'fbt-' + field.name.replaceAll('_', '-')) : /prefix|cidr|address_space/.test(field.name) ? '10.0.1.0/24' : 'fbt-' + field.name.replaceAll('_', '-');
	return (field.type as string) === 'list' || /_ids$|prefixes$|address_space$/.test(field.name) ? JSON.stringify([text]) : length ? text.slice(0, length[1]).padEnd(length[0], 'x') : text;
}

const architectureOf = (resource: Resource): Architecture => ({ id: 'fbt', name: 'fbt', resources: [resource], connections: [], variables: [] } as unknown as Architecture);

export function auditEntry(entry: CatalogueEntry, provider: Provider): FormBuildFinding[] {
	const out: FormBuildFinding[] = [];
	const blank = formResource(entry, provider);
	const blankCode = terraformCode(architectureOf(blank), blank.id);
	if (/=\s*""|\[\s*""\s*\]/.test(blankCode)) { out.push({ type: entry.type, kind: 'blank-written', detail: 'Blank form values are written as "" in the Terraform.' }); }
	const flagged = new Set(architectureDiagnostics(architectureOf(blank)).filter(item => item.resourceId === blank.id).map(item => item.path ?? item.message.split(':')[0]));
	for (const field of entry.fields.filter(item => item.required && !['name', 'location', 'region'].includes(item.name))) {
		if (!blank.settings[field.name] && !flagged.has(field.name)) { out.push({ type: entry.type, kind: 'required-not-flagged', field: field.name, detail: field.name + ' is required but an empty form shows no issue.' }); }
	}
	// The hand-curated form must not mark a provider-required argument optional.
	for (const attribute of getDef(entry.type)?.attributes ?? []) {
		if (!attribute.required && entry.fields.some(field => field.name === attribute.name && field.required) && !['name', 'location', 'region'].includes(attribute.name)) { out.push({ type: entry.type, kind: 'curated-not-required', field: attribute.name, detail: attribute.name + ' is required by the provider but optional in the curated form.' }); }
	}
	const filled = formResource(entry, provider, true);
	const filledCode = terraformCode(architectureOf(filled), filled.id);
	for (const item of architectureDiagnostics(architectureOf(filled)).filter(item => item.resourceId === filled.id && item.severity === 'error')) {
		out.push({ type: entry.type, kind: /Required block count/.test(item.message) ? 'needs-required-block' : 'filled-has-errors', field: item.path, detail: item.message });
	}
	for (const field of entry.fields.filter(item => item.required && !['location', 'region'].includes(item.name))) {
		if (!new RegExp('^\\s*' + field.name + '\\s*=', 'm').test(filledCode)) { out.push({ type: entry.type, kind: 'required-not-written', field: field.name, detail: field.name + ' is required but the filled form does not write it.' }); }
	}
	return out;
}

/** Filled configurations for the provider half: one resource per type, for `tofu validate`. */
export function filledTerraform(entries: readonly CatalogueEntry[], provider: Provider): string {
	const code = entries.map(entry => { const resource = formResource(entry, provider, true); return terraformCode(architectureOf(resource), resource.id); }).join('\n');
	// Sensitive fields are written as var.<resource>_<field>; Save declares them in variables.tf, so declare them here too.
	const inputs = [...new Set([...code.matchAll(/\bvar\.([A-Za-z_][A-Za-z0-9_-]*)/g)].map(match => match[1]))].sort();
	return code + inputs.map(name => '\nvariable "' + name + '" {\n  type      = string\n  sensitive = true\n}\n').join('');
}
