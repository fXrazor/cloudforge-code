/*---------------------------------------------------------------------------------------------
 *  Problems rows name the resource and field they are about, and link to the Studio form.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftIssueFile, issueCodeLabel, issueCommandLink, nodeForAddress, nodeForLocation, parseIssueTarget, SHOW_ISSUE_COMMAND } from '../src/canvas/issueLinks.ts';
import { parseWebviewMessage } from '../src/canvas/protocol.ts';

const nodes = [
	{ id: 'n-vnet', resourceType: 'azurerm_virtual_network', name: 'core', sourceFile: 'network.tf', sourceLine: 1 },
	{ id: 'n-subnet', resourceType: 'azurerm_subnet', name: 'app', sourceFile: 'network.tf', sourceLine: 12 },
	{ id: 'n-vm', resourceType: 'azurerm_linux_virtual_machine', name: 'web', sourceFile: 'compute.tf', sourceLine: 5 },
	{ id: 'n-var', resourceType: null, name: 'location', sourceFile: 'variables.tf', sourceLine: 1 },
];

test('the code names the resource and field', () => {
	assert.equal(issueCodeLabel(nodes[1], 'address_prefixes'), 'azurerm_subnet.app › address_prefixes');
	assert.equal(issueCodeLabel(nodes[3]), 'location');
});

test('the command link round-trips and refuses malformed arguments', () => {
	const link = issueCommandLink({ architectureId: 'arch-1', resourceId: 'n-subnet', fieldPath: 'security_rule.priority' });
	assert.ok(link.startsWith(`command:${SHOW_ISSUE_COMMAND}?`));
	const args = JSON.parse(decodeURIComponent(link.slice(link.indexOf('?') + 1)));
	assert.deepEqual(parseIssueTarget(args), { architectureId: 'arch-1', resourceId: 'n-subnet', fieldPath: 'security_rule.priority' });
	assert.deepEqual(parseIssueTarget(['arch-1', 'n-subnet']), { architectureId: 'arch-1', resourceId: 'n-subnet' });
	assert.equal(parseIssueTarget(['arch-1']), undefined);
	assert.equal(parseIssueTarget(['arch-1', 'n', 7]), undefined);
	assert.equal(parseIssueTarget(['arch-1', 'n', '']), undefined);
	assert.equal(parseIssueTarget(['arch-1', 'n', 'x'.repeat(257)]), undefined);
});

test('engine diagnostics find their resource by address or by file and line', () => {
	assert.equal(nodeForAddress(nodes, 'azurerm_subnet.app')?.id, 'n-subnet');
	assert.equal(nodeForAddress(nodes, 'azurerm_subnet.app[0]')?.id, 'n-subnet');
	assert.equal(nodeForAddress(nodes, 'location'), undefined);
	assert.equal(nodeForAddress(nodes, undefined), undefined);
	assert.equal(nodeForLocation(nodes, 'network.tf', 14)?.id, 'n-subnet');
	assert.equal(nodeForLocation(nodes, './network.tf', 3)?.id, 'n-vnet');
	assert.equal(nodeForLocation(nodes, 'compute.tf', 2), undefined);
	assert.equal(nodeForLocation(nodes, 'missing.tf', 2), undefined);
	assert.equal(nodeForLocation(nodes, 'network.tf', undefined), undefined);
});

test('canvas checks carry the field path to the host', () => {
	const finding = { resourceId: 'n-subnet', severity: 'error', message: 'Enter a range.', path: 'address_prefixes' };
	assert.deepEqual(parseWebviewMessage({ type: 'canvasChecks', findings: [finding] }), { type: 'canvasChecks', findings: [finding] });
	assert.equal(parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, path: 3 }] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, path: '' }] }), undefined);
});

test('a resource that is not saved yet still gets a row, in a file that is there', () => {
	const files = nodes.map(node => node.sourceFile);
	assert.equal(draftIssueFile('Compute.tf', files), 'compute.tf');
	assert.equal(draftIssueFile('storage.tf', [...files, 'main.tf']), 'main.tf');
	assert.equal(draftIssueFile('storage.tf', files), 'compute.tf');
	assert.equal(draftIssueFile(undefined, []), 'main.tf');
	const finding = { resourceId: 'new-1', severity: 'error', message: 'Enter a name.', draft: { type: 'azurerm_storage_account', name: 'data', file: 'storage.tf' } };
	assert.deepEqual(parseWebviewMessage({ type: 'canvasChecks', findings: [finding] }), { type: 'canvasChecks', findings: [finding] });
	assert.equal(parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, draft: { type: '../x', name: 'a' } }] }), undefined);
	assert.equal(parseWebviewMessage({ type: 'canvasChecks', findings: [{ ...finding, draft: { ...finding.draft, file: '../main.tf' } }] }), undefined);
});
