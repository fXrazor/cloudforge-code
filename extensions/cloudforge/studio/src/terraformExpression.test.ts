/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDraftSavePayload, projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { describeExpression, expressionFunctions, expressionParts, expressionPreview, expressionSummary, replaceReference, sameTypeResources } from './terraformExpression.ts';
import { withExtraFieldValue, withoutExtraFieldValue, extraFieldValue } from './additionalTerraform.ts';
import { createHistory, historyReducer, type Architecture } from './model.ts';
import { editableNameSuffix, parseStructuredExpression } from './structuredExpression.ts';
import type { VariableDefinition } from './variables.ts';

const node = (type: string, name: string) => ({ id: type + '.' + name, kind: 'resource', resourceType: type, name, label: name, hasSource: true });
const { architecture: base } = projectGraphSnapshotToArchitecture({ workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: '1'.repeat(64), status: 'complete', diagnostics: [], edges: [],
	nodes: [node('azurerm_network_security_group', 'spoke'), node('azurerm_network_security_group', 'edge'), node('azurerm_subnet', 'workload'), node('azurerm_subnet_network_security_group_association', 'workload')] });
const prefix: VariableDefinition = { id: 'v1', name: 'prefix', type: 'string', description: '', sensitive: false, defaultValue: 'cloudforge' };
const secret: VariableDefinition = { id: 'v2', name: 'token', type: 'string', description: '', sensitive: true, defaultValue: 'x' };
const architecture: Architecture = { ...base, variables: [prefix, secret] };

test('a Terraform-configured value is explained in form terms', () => {
	const parts = expressionParts('azurerm_network_security_group.spoke.id', architecture);
	assert.equal(parts.length, 1);
	assert.equal(parts[0].kind === 'resource' && parts[0].resource?.name, 'spoke');
	assert.equal(describeExpression('azurerm_network_security_group.spoke.id', parts), 'Uses the ID of spoke (Network security group).');
	const template = '"${var.prefix}-gateway"';
	assert.deepEqual(expressionParts(template, architecture).map(part => part.kind), ['variable']);
	assert.equal(describeExpression(template, expressionParts(template, architecture)), 'Text built from variable prefix.');
	assert.equal(expressionPreview(template, architecture.variables), 'cloudforge-gateway');
	assert.equal(expressionPreview('"${var.prefix}-%%{raw}-$${var.token}"', architecture.variables), 'cloudforge-%{raw}-${var.token}');
	assert.equal(expressionPreview('var.prefix', architecture.variables), 'cloudforge');
	// Sensitive, unknown and resource-dependent values have no preview.
	assert.equal(expressionPreview('"${var.token}-x"', architecture.variables), undefined);
	assert.equal(expressionPreview('"${azurerm_subnet.workload.name}-x"', architecture.variables), undefined);
	const calculated = 'cidrsubnet(one(azurerm_subnet.workload.address_prefixes), 4, 1)';
	assert.deepEqual(expressionFunctions(calculated), ['cidrsubnet', 'one']);
	assert.match(describeExpression(calculated, expressionParts(calculated, architecture)), /^Calculated with cidrsubnet\(\), one\(\) from workload/);
	// Data sources, indexes and locals are recognised; text inside quotes is not a reference.
	const mixed = 'merge(local.tags, { tenant = data.azurerm_client_config.current.tenant_id, nic = azurerm_network_interface.a[0].id })';
	assert.deepEqual(expressionParts(mixed, architecture).map(part => part.kind === 'resource' ? part.address : part.kind + ':' + part.name), ['local:tags', 'data.azurerm_client_config.current', 'azurerm_network_interface.a']);
});

test('the form suffix edit sent to live sync keeps the Terraform address and the shared prefix', () => {
	const expression = '"${var.prefix}-edge"';
	const resource = {
		...architecture.resources.find(item => item.name === 'edge')!,
		sourceFile: 'network.tf',
		terraformExtras: { attrs: { name: { $expr: expression } }, blocks: [] },
	};
	const baseline = { ...architecture, resources: [resource] };
	const edited = editableNameSuffix(expression, parseStructuredExpression(expression))!.replace('-ingress');
	const extras = withExtraFieldValue(resource, { kind: 'name' }, edited)!;
	const next = historyReducer(createHistory(baseline), { type: 'update', id: resource.id, patch: { terraformExtras: extras } }).present;
	const payload = buildDraftSavePayload(next, 'network.tf', undefined, null, baseline);
	assert.match(payload.contents, /resource "azurerm_network_security_group" "edge"/);
	assert.match(payload.baseContents!, /name\s*= "\$\{var\.prefix\}-edge"/);
	assert.match(payload.contents, /name\s*= "\$\{var\.prefix\}-ingress"/);
});

test('using another resource rewrites only that reference, and the field keeps its Terraform value', () => {
	assert.equal(replaceReference('azurerm_network_security_group.spoke.id', 'azurerm_network_security_group.spoke', 'azurerm_network_security_group.edge'), 'azurerm_network_security_group.edge.id');
	assert.equal(replaceReference('[azurerm_network_security_group.spoke.id, azurerm_network_security_group.spoke2.id]', 'azurerm_network_security_group.spoke', 'azurerm_network_security_group.edge'), '[azurerm_network_security_group.edge.id, azurerm_network_security_group.spoke2.id]');
	assert.equal(replaceReference('[azurerm_network_security_group.spoke.id, "azurerm_network_security_group.spoke.id"]', 'azurerm_network_security_group.spoke', 'azurerm_network_security_group.edge'), '[azurerm_network_security_group.edge.id, "azurerm_network_security_group.spoke.id"]');
	assert.equal(replaceReference('"${azurerm_network_security_group.spoke.id} azurerm_network_security_group.spoke.id"', 'azurerm_network_security_group.spoke', 'azurerm_network_security_group.edge'), '"${azurerm_network_security_group.edge.id} azurerm_network_security_group.spoke.id"');
	const complex = '"${lower(azurerm_network_security_group.spoke.name)}"';
	assert.equal(replaceReference(complex, 'azurerm_network_security_group.spoke', 'azurerm_network_security_group.edge'), complex);
	const nsg = architecture.resources.find(resource => resource.name === 'spoke')!;
	assert.deepEqual(sameTypeResources(architecture, nsg, nsg).map(resource => resource.name), ['edge']);
	const association = { ...architecture.resources.find(resource => resource.name === 'workload' && resource.id.includes('association'))!, terraformExtras: { attrs: { network_security_group_id: { $expr: 'azurerm_network_security_group.spoke.id' } }, blocks: [] } };
	const target = { kind: 'setting' as const, name: 'network_security_group_id' };
	const next = withExtraFieldValue(association, target, 'azurerm_network_security_group.edge.id')!;
	assert.deepEqual(extraFieldValue({ ...association, terraformExtras: next }, target), { $expr: 'azurerm_network_security_group.edge.id' });
	assert.equal(withExtraFieldValue({ ...association, terraformExtras: undefined }, target, 'x'), undefined);
});

test('setting a value in the form instead removes only that field from the preserved Terraform', () => {
	const association = { ...architecture.resources.find(resource => resource.name === 'workload' && resource.id.includes('association'))!, terraformExtras: { attrs: { network_security_group_id: { $expr: 'azurerm_network_security_group.spoke.id' }, subnet_id: { $expr: 'azurerm_subnet.workload.id' } }, blocks: [] } };
	const target = { kind: 'setting' as const, name: 'network_security_group_id' };
	const next = withoutExtraFieldValue(association, target)!;
	assert.equal(extraFieldValue({ ...association, terraformExtras: next }, target), undefined);
	assert.deepEqual(next.attrs, { subnet_id: { $expr: 'azurerm_subnet.workload.id' } });
	// The last preserved field leaves nothing behind; a field that was never in Terraform is untouched.
	assert.equal(withoutExtraFieldValue({ ...association, terraformExtras: { attrs: { network_security_group_id: { $expr: 'x' } }, blocks: [] } }, target), null);
	assert.equal(withoutExtraFieldValue({ ...association, terraformExtras: undefined }, target), undefined);
});

test('the form shows one line for a calculated value', () => {
	const spoke = expressionSummary('azurerm_network_security_group.spoke.id', architecture);
	assert.deepEqual([spoke.title, spoke.detail, spoke.resource?.name, spoke.code, spoke.missing], ['spoke', 'ID', 'spoke', false, undefined]);
	// Not drawn, and nothing is wrong with that: it is the account Terraform signs in with.
	assert.deepEqual(expressionSummary('data.azurerm_client_config.current.object_id', architecture), { title: 'The account running Terraform', detail: 'Object ID', code: false });
	assert.equal(describeExpression('data.azurerm_client_config.current.object_id', expressionParts('data.azurerm_client_config.current.object_id', architecture)), 'Uses the object id of the account running Terraform.');
	assert.equal(expressionSummary('data.azurerm_key_vault.shared.id', architecture).missing, undefined);
	assert.equal(expressionSummary('azurerm_key_vault.gone.id', architecture).missing, 'azurerm_key_vault.gone is not on the canvas');
	assert.equal(expressionSummary('var.nope', architecture).missing, 'var.nope is not declared');
	assert.deepEqual(expressionSummary('var.prefix', architecture, 'cloudforge'), { title: 'var.prefix', detail: 'cloudforge', code: true });
	assert.equal(expressionSummary('cidrsubnet(one(azurerm_subnet.workload.address_prefixes), 4, 1)', architecture).title, 'cidrsubnet(one(azurerm_subnet.workload.address_prefixes), 4, 1)');
});
