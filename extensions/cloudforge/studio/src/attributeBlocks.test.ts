/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ensureTypes, getDef, setCatalogReader, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { promoteAttributeBlocks } from './cloudlab-core/catalog/attributeBlocks.ts';
import { additionalBlocks, editableFields } from './formDefinition.ts';
import { liveSchemaAttributes, liveSchemaBlocks, type HostFormSchema } from './liveSchema.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { applyTerraformDraft, terraformCode } from './terraformProjection.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import type { Resource } from './model.ts';

const json = async (relative: string) => JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'));
const NSG = 'azurerm_network_security_group';
const ruleShape = { kind: 'set', element: { kind: 'object', members: {
	access: { shape: { kind: 'string' } }, description: { shape: { kind: 'string' } }, destination_port_ranges: { shape: { kind: 'set', element: { kind: 'string' } } },
	direction: { shape: { kind: 'string' } }, name: { shape: { kind: 'string' } }, priority: { shape: { kind: 'number' } }, protocol: { shape: { kind: 'string' } },
} } } as const;

test('SDKv2 list-of-object attributes become repeatable blocks with curated rules; framework nested attributes do not', () => {
	const curated = [{ name: 'security_rule', type: 'block', repeat: true, description: 'Rule.', children: [
		{ name: 'name', type: 'string', required: true, description: 'Rule name.' },
		{ name: 'priority', type: 'number', required: true, description: '100-4096.', default: 100 },
		{ name: 'access', type: 'string', required: true, options: ['Allow', 'Deny'], description: 'Allow or deny.', default: 'Allow' },
	] }] as AttrDef[];
	const [rule] = promoteAttributeBlocks(NSG, [{ name: 'security_rule', type: 'list', description: '', literalShape: ruleShape }], curated);
	assert.equal(rule.type, 'block');
	assert.equal(rule.repeat, true);
	assert.deepEqual(rule.children?.map(child => child.name).slice(0, 3), ['name', 'priority', 'access'], 'curated order first');
	assert.deepEqual(rule.children?.find(child => child.name === 'access')?.options, ['Allow', 'Deny']);
	assert.equal(rule.children?.find(child => child.name === 'priority')?.default, 100);
	assert.equal(rule.children?.find(child => child.name === 'destination_port_ranges')?.type, 'list');

	const framework = { kind: 'list', element: { kind: 'object', members: { name: { shape: { kind: 'string' }, access: 'required' } } } } as const;
	assert.equal(promoteAttributeBlocks(NSG, [{ name: 'nested', type: 'list', description: '', literalShape: framework }])[0].type, 'list', 'plugin-framework nested attributes only accept name = [...]');
	assert.equal(promoteAttributeBlocks('aws_bedrockagent_agent', [{ name: 'memory_configuration', type: 'list', description: '', literalShape: ruleShape }])[0].type, 'list', 'AWS: only known SDKv2 attributes');
	assert.equal(promoteAttributeBlocks('aws_security_group', [{ name: 'ingress', type: 'list', description: '', literalShape: ruleShape }])[0].type, 'block');
});

test('a live provider schema shows security rules as an "Add block" list with defaults', () => {
	const schema: HostFormSchema = {
		kind: 'resource', typeName: NSG, providerSource: 'hashicorp/azurerm', providerVersion: '4.0.0', description: '', docsUrl: '', exampleHcl: '', outputs: [], blocks: [],
		attributes: [
			{ name: 'name', path: 'name', access: 'required', valueType: 'string', description: '' },
			{ name: 'security_rule', path: 'security_rule', access: 'optional', valueType: 'json', description: 'Rules.', literalShape: ruleShape },
		],
	};
	const curated = getDef(NSG)?.attributes ?? [];
	assert.ok(!liveSchemaAttributes(schema, curated).some(attribute => attribute.name === 'security_rule'), 'not a JSON field any more');
	const [block] = liveSchemaBlocks(schema, curated);
	assert.equal(block.type, 'security_rule');
	assert.equal(block.max, Infinity);
	assert.equal(block.fields.priority, '100');
	assert.equal(block.fields.direction, 'Inbound');
	assert.equal(block.attributes?.[0].name, 'name');
	assert.ok(block.attributes?.find(attribute => attribute.name === 'name')?.required);
});

test('NSG rules are written as blocks, read back from block or attribute syntax, and applied from code', async () => {
	setCatalogReader(async file => json('../assets/provider-forms/' + file));
	await ensureTypes([NSG, 'aws_security_group']);
	const rule = getDef(NSG)?.attributes.find(attribute => attribute.name === 'security_rule');
	assert.equal(rule?.type, 'block', 'the bundled provider form promotes security_rule');
	assert.ok((rule?.children?.length ?? 0) > 10, 'every provider member is offered');
	assert.equal(getDef('aws_security_group')?.attributes.find(attribute => attribute.name === 'ingress')?.type, 'block');

	const snapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'a'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [{ id: 'nsg', kind: 'resource', resourceType: NSG, name: 'web', label: 'web', hasSource: true, sourceFile: 'main.tf' }] };
	const architecture = projectGraphSnapshotToArchitecture(snapshot, {}).architecture;
	const literal = (value: unknown) => ({ kind: 'literal', value });
	const read = (attributes: Record<string, unknown>, blocks: unknown[]) => parseResourceValues({ sourceRevision: 'a'.repeat(64), variables: [], resources: [{ address: NSG + '.web', file: 'main.tf', attributes: { name: literal('nsg-web'), ...attributes }, blocks }] })!;

	const fromBlocks = hydrateResourceValues(architecture, snapshot, read({}, [
		{ name: 'security_rule', attributes: { name: literal('https'), priority: literal(100), access: literal('Allow'), destination_port_range: literal('443') }, blocks: [] },
		{ name: 'security_rule', attributes: { name: literal('ssh'), priority: literal(200), access: literal('Deny') }, blocks: [] },
	]).resources);
	const resource = fromBlocks.resources[0];
	assert.deepEqual(resource.blocks.map(block => block.values.name), ['https', 'ssh']);
	assert.ok(additionalBlocks(resource).some(block => block.type === 'security_rule' && block.max === Infinity));
	assert.ok(!editableFields(resource).some(field => field.name === 'security_rule'));
	const code = terraformCode(fromBlocks, resource.id);
	assert.equal(code.match(/^\s*security_rule \{/gm)?.length, 2, code);
	assert.doesNotMatch(code, /security_rule\s*=/);

	const fromAttribute = hydrateResourceValues(architecture, snapshot, read({ security_rule: literal([{ name: 'https', priority: 100, access: 'Allow', description: null, destination_port_ranges: [] }]) }, []).resources);
	const converted = fromAttribute.resources[0];
	assert.deepEqual(converted.blocks.map(block => block.values), [{ name: 'https', priority: '100', access: 'Allow' }], 'nulls and empty lists are dropped');
	assert.ok(!Object.hasOwn(converted.settings, 'security_rule'));
	assert.match(terraformCode(fromAttribute, converted.id), /security_rule \{\n\s+name\s+= "https"/);

	const draft = terraformCode(fromBlocks, resource.id).replace(/\n\s*security_rule \{[\s\S]*\}\s*\}\s*$/, '\n  security_rule = [{ name = "https", priority = 100, access = "Allow", destination_port_range = "8443" }, { name = "rdp", priority = 300, access = "Deny" }]\n}\n');
	const [applied] = applyTerraformDraft(fromBlocks, draft, resource.id, { allowAdditional: true }) as Resource[];
	assert.deepEqual(applied.blocks.map(block => [block.values.name, block.values.destination_port_range]), [['https', '8443'], ['rdp', undefined]], 'attribute syntax in the code editor applies as blocks');
});

test('meta-arguments: written from the form, read from files and the code editor, pruned on delete', async () => {
	const { metaFromFile } = await import('./resourceValues.ts');
	const { tidyMeta, metaExpressionIssue, ignoreChangesIssue } = await import('./metaArguments.ts');
	const { createHistory, historyReducer } = await import('./model.ts');
	const snapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'a', sourceRevision: 'b'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [],
		nodes: [
			{ id: 'rg', kind: 'resource', resourceType: 'azurerm_resource_group', name: 'main', label: 'main', hasSource: true, sourceFile: 'main.tf' },
			{ id: 'sa', kind: 'resource', resourceType: 'azurerm_storage_account', name: 'logs', label: 'logs', hasSource: true, sourceFile: 'main.tf' },
		] };
	const architecture = projectGraphSnapshotToArchitecture(snapshot, {}).architecture;
	const storage = architecture.resources.find(item => item.id === 'sa')!;
	const meta = tidyMeta({ count: ' 2 ', dependsOn: ['rg'], lifecycle: { preventDestroy: true, createBeforeDestroy: false, ignoreChanges: ['tags'] } });
	assert.deepEqual(meta, { count: '2', dependsOn: ['rg'], lifecycle: { preventDestroy: true, ignoreChanges: ['tags'] } });
	assert.equal(tidyMeta({ count: '', lifecycle: {} }), undefined);
	const withMeta = { ...architecture, resources: architecture.resources.map(item => item.id === 'sa' ? { ...item, meta } : item) };
	const code = terraformCode(withMeta, 'sa');
	assert.match(code, /^\s*count = 2$/m);
	assert.match(code, /depends_on = \[azurerm_resource_group\.main\]/);
	assert.match(code, /lifecycle \{\n\s+prevent_destroy = true\n\s+ignore_changes\s+= \[tags\]\n\s+\}/);

	assert.equal(metaExpressionIssue('var.zones'), undefined);
	assert.ok(metaExpressionIssue('2\nresource "x" "y" {}'));
	assert.equal(ignoreChangesIssue(['tags', 'site_config[0].app_command_line', 'tags["env"]']), undefined);
	assert.ok(ignoreChangesIssue(['tags]; x = 1']));

	const ids = new Map([['azurerm_resource_group.main', 'rg']]);
	assert.deepEqual(metaFromFile({ attributes: { for_each: { kind: 'expression', text: 'var.zones' }, depends_on: { kind: 'expression', text: '[azurerm_resource_group.main]' } }, blocks: [
		{ name: 'lifecycle', attributes: { create_before_destroy: { kind: 'literal', value: true }, ignore_changes: { kind: 'expression', text: '[tags, sku_name]' } }, blocks: [] },
	] }, ids), { forEach: 'var.zones', dependsOn: ['rg'], lifecycle: { createBeforeDestroy: true, ignoreChanges: ['tags', 'sku_name'] } });
	assert.equal(metaFromFile({ attributes: { depends_on: { kind: 'expression', text: '[module.elsewhere]' } }, blocks: [] }, ids), undefined, 'unknown addresses stay in the file');

	const read = (attributes: Record<string, unknown>, blocks: unknown[]) => parseResourceValues({ sourceRevision: 'b'.repeat(64), variables: [], resources: [{ address: 'azurerm_storage_account.logs', file: 'main.tf', attributes: { name: { kind: 'literal', value: 'logs' }, ...attributes }, blocks }] })!;
	const first = read({ count: { kind: 'literal', value: 3 } }, [{ name: 'lifecycle', attributes: { prevent_destroy: { kind: 'literal', value: true } }, blocks: [] }]);
	const hydrated = hydrateResourceValues(architecture, snapshot, first.resources);
	assert.deepEqual(hydrated.resources.find(item => item.id === 'sa')?.meta, { count: '3', lifecycle: { preventDestroy: true } });
	const unsaved = { ...architecture, resources: architecture.resources.map(item => item.id === 'sa' ? { ...item, meta: { dependsOn: ['rg'] } } : item) };
	assert.deepEqual(hydrateResourceValues(unsaved, snapshot, read({}, []).resources).resources.find(item => item.id === 'sa')?.meta, { dependsOn: ['rg'] }, 'a first read never deletes canvas meta');
	const second = read({}, []);
	assert.equal(hydrateResourceValues(hydrated, snapshot, second.resources, [], first).resources.find(item => item.id === 'sa')?.meta, undefined, 'deleted in code: gone');

	const draft = terraformCode(withMeta, 'sa').replace('prevent_destroy = true', 'prevent_destroy = false').replace('count = 2', 'count = var.copies');
	const [applied] = applyTerraformDraft(withMeta, draft, 'sa', { allowAdditional: true }) as Resource[];
	assert.deepEqual(applied.meta, { count: 'var.copies', dependsOn: ['rg'], lifecycle: { ignoreChanges: ['tags'] } });
	assert.equal(applied.terraformExtras, undefined, 'meta-arguments are form values, not additional Terraform');

	const deleted = historyReducer(createHistory(withMeta), { type: 'delete', id: 'rg' }).present;
	assert.deepEqual(deleted.resources.find(item => item.id === 'sa')?.meta, { count: '2', lifecycle: { preventDestroy: true, ignoreChanges: ['tags'] } });
	void storage;
});

test('NSG checks: unique priority per direction, and inline rules are not mixed with rule resources', async () => {
	const { securityRuleFindings } = await import('./diagnostics.ts');
	const { bindingKey } = await import('./fieldBindings.ts');
	const base = (id: string, type: string): Resource => ({ id, kind: 'generic', provider: 'azure', catalogue: { type, label: type, service: 'Network', category: 'Security', icon: '', fields: [] }, name: id, region: 'uksouth', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } });
	const rule = (name: string, priority: string, direction = 'Inbound') => ({ id: name, type: 'security_rule', values: { name, priority, direction }, blocks: [] });
	const nsg = { ...base('nsg', NSG), blocks: [rule('a', '100'), rule('b', '100'), rule('c', '100', 'Outbound'), rule('d', '50')] };
	const separate = { ...base('extra', 'azurerm_network_security_rule'), resourceRefs: { [bindingKey({ kind: 'setting', name: 'network_security_group_name' })]: { refs: [{ resourceId: 'nsg', attribute: 'name' }] } } };
	const findings = securityRuleFindings({ name: 'a', resources: [nsg, separate], items: [], connections: [] });
	assert.ok(findings.some(item => item.severity === 'error' && /Priority 100 is used by 2 inbound/.test(item.message)));
	assert.ok(!findings.some(item => /outbound/.test(item.message)), 'outbound 100 does not clash with inbound 100');
	assert.ok(findings.some(item => /d: priority must be a whole number from 100 to 4096/.test(item.message)));
	assert.ok(findings.some(item => item.severity === 'warning' && /separate rule resource \(extra\)/.test(item.message)));
});

test('NSG checks: separate rule resources, port/address exclusivity, public admin exposure, and association rules', async () => {
	const { securityRuleFindings } = await import('./diagnostics.ts');
	const { bindingKey } = await import('./fieldBindings.ts');
	const base = (id: string, type: string, extra: Partial<Resource> = {}): Resource => ({
		id,
		kind: 'generic',
		provider: 'azure',
		catalogue: { type, label: type, service: 'Network', category: 'Security', icon: '', fields: [] },
		name: id,
		region: 'uksouth',
		settings: {},
		blocks: [],
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
		...extra,
	});
	const nsg = base('nsg-app', NSG);
	const ruleA = base('rule-ssh', 'azurerm_network_security_rule', {
		settings: {
			name: 'allow-ssh',
			priority: '110',
			direction: 'Inbound',
			access: 'Allow',
			protocol: 'Tcp',
			source_address_prefix: '*',
			destination_port_range: '22',
			destination_port_ranges: '["22","2222"]',
		},
		resourceRefs: { [bindingKey({ kind: 'setting', name: 'network_security_group_name' })]: { refs: [{ resourceId: 'nsg-app', attribute: 'name' }] } },
	});
	const ruleB = base('rule-dup', 'azurerm_network_security_rule', {
		settings: {
			name: 'allow-ssh',
			priority: '110',
			direction: 'Inbound',
			access: 'Allow',
			protocol: 'Tcp',
			source_address_prefix: '10.0.0.0/8',
			destination_port_range: '443',
		},
		resourceRefs: { [bindingKey({ kind: 'setting', name: 'network_security_group_name' })]: { refs: [{ resourceId: 'nsg-app', attribute: 'name' }] } },
	});
	const subnet = base('snet-app', 'azurerm_subnet', { kind: 'subnet', name: 'snet-app' });
	const fwSubnet = base('snet-fw', 'azurerm_subnet', { kind: 'subnet', name: 'AzureFirewallSubnet' });
	const assoc1 = base('assoc-1', 'azurerm_subnet_network_security_group_association', {
		resourceRefs: {
			[bindingKey({ kind: 'setting', name: 'subnet_id' })]: { refs: [{ resourceId: 'snet-app', attribute: 'id' }] },
			[bindingKey({ kind: 'setting', name: 'network_security_group_id' })]: { refs: [{ resourceId: 'nsg-app', attribute: 'id' }] },
		},
	});
	const assoc2 = base('assoc-2', 'azurerm_subnet_network_security_group_association', {
		resourceRefs: {
			[bindingKey({ kind: 'setting', name: 'subnet_id' })]: { refs: [{ resourceId: 'snet-app', attribute: 'id' }] },
			[bindingKey({ kind: 'setting', name: 'network_security_group_id' })]: { refs: [{ resourceId: 'nsg-app', attribute: 'id' }] },
		},
	});
	const fwAssoc = base('assoc-fw', 'azurerm_subnet_network_security_group_association', {
		resourceRefs: {
			[bindingKey({ kind: 'setting', name: 'subnet_id' })]: { refs: [{ resourceId: 'snet-fw', attribute: 'id' }] },
			[bindingKey({ kind: 'setting', name: 'network_security_group_id' })]: { refs: [{ resourceId: 'nsg-app', attribute: 'id' }] },
		},
	});
	const orphanNsg = base('nsg-orphan', NSG, {
		blocks: [{ id: 'r1', type: 'security_rule', values: { name: 'allow-https', priority: '200', direction: 'Inbound', access: 'Allow', destination_port_range: '443', source_address_prefix: '10.0.0.0/8' }, blocks: [] }],
	});

	const findings = securityRuleFindings({ name: 'a', resources: [nsg, ruleA, ruleB, subnet, fwSubnet, assoc1, assoc2, fwAssoc, orphanNsg], items: [], connections: [] });
	// Separate rule duplicate priority & duplicate rule name.
	assert.ok(findings.some(item => item.severity === 'error' && /Priority 110/.test(item.message)));
	assert.ok(findings.some(item => item.severity === 'error' && /Duplicate rule name "allow-ssh"/.test(item.message)));
	// Pick-one exclusivity on destination_port_range vs destination_port_ranges.
	assert.ok(findings.some(item => item.resourceId === 'rule-ssh' && item.severity === 'error' && /destination_port_range.*destination_port_ranges/.test(item.message)));
	// Public exposure warning for Inbound Allow port 22 from *.
	assert.ok(findings.some(item => item.resourceId === 'rule-ssh' && item.severity === 'warning' && /22/.test(item.message)));
	// Duplicate subnet NSG association error.
	assert.ok(findings.some(item => item.severity === 'error' && /only one.*NSG.*per subnet/i.test(item.message)));
	// Forbidden NSG association on AzureFirewallSubnet.
	assert.ok(findings.some(item => item.resourceId === 'assoc-fw' && item.severity === 'error' && /AzureFirewallSubnet/.test(item.message)));
	// Orphan NSG with rules warns that it is unassociated.
	assert.ok(findings.some(item => item.resourceId === 'nsg-orphan' && item.severity === 'warning' && /not associated/i.test(item.message)));
	// An association read from the files keeps its references as written.
	const written = base('assoc-3', 'azurerm_subnet_network_security_group_association', { terraformExtras: { attrs: { network_security_group_id: { $expr: NSG + '.nsg-orphan.id' } }, blocks: [] } });
	assert.ok(!securityRuleFindings({ name: 'a', resources: [orphanNsg, written], items: [], connections: [] }).some(item => /not associated/i.test(item.message)));
});
