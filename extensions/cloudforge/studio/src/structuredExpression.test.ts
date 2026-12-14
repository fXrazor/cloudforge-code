/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	editableNameSuffix,
	formatStructuredExpression,
	isValidTerraformIdentifier,
	parseStructuredExpression,
	validateStructuredExpression,
	type StructuredExpression,
} from './structuredExpression.ts';
import { expressionPreview } from './terraformExpression.ts';
import type { VariableDefinition } from './variables.ts';

test('parses and round-trips direct variable and resource attribute references', () => {
	const varAst = parseStructuredExpression('var.prefix');
	assert.deepEqual(varAst, { kind: 'varRef', name: 'prefix' });
	assert.equal(formatStructuredExpression(varAst), 'var.prefix');
	assert.equal(validateStructuredExpression(varAst), undefined);

	const attrAst = parseStructuredExpression('azurerm_resource_group.main.name');
	assert.deepEqual(attrAst, {
		kind: 'resourceAttrRef',
		resourceType: 'azurerm_resource_group',
		resourceName: 'main',
		attribute: 'name',
	});
	assert.equal(formatStructuredExpression(attrAst), 'azurerm_resource_group.main.name');
	assert.equal(validateStructuredExpression(attrAst), undefined);
});

test('edits a name suffix while preserving the original Terraform prefix and spacing', () => {
	const source = ' "${ var.prefix }-${local.team}-old"  ';
	const suffix = editableNameSuffix(source, parseStructuredExpression(source));
	assert.equal(suffix?.prefix, '${ var.prefix }-${local.team}');
	assert.equal(suffix?.value, '-old');
	const edited = suffix?.replace('-new%{text}-${text}');
	assert.equal(edited, ' "${ var.prefix }-${local.team}-new%%{text}-$${text}"  ');
	assert.equal(editableNameSuffix(edited!, parseStructuredExpression(edited!))?.value, '-new%{text}-${text}');
	const withoutSuffix = suffix!.replace('');
	assert.equal(editableNameSuffix(withoutSuffix, parseStructuredExpression(withoutSuffix))?.replace('-new'), ' "${ var.prefix }-${local.team}-new"  ');
	const complex = '"${lower(var.prefix)}-app"';
	assert.equal(editableNameSuffix(complex, parseStructuredExpression(complex)), undefined);
});

test('parses and round-trips string interpolation templates with escaping and literal $${', () => {
	const template = '"${var.prefix}-${azurerm_resource_group.main.name}-logs"';
	const ast = parseStructuredExpression(template);
	assert.deepEqual(ast, {
		kind: 'stringTemplate',
		segments: [
			{ kind: 'var', name: 'prefix' },
			{ kind: 'text', value: '-' },
			{ kind: 'resourceAttr', resourceType: 'azurerm_resource_group', resourceName: 'main', attribute: 'name' },
			{ kind: 'text', value: '-logs' },
		],
	});
	assert.equal(formatStructuredExpression(ast), template);
	assert.equal(validateStructuredExpression(ast), undefined);

	// Literal quotes, backslashes, and literal ${ are escaped to \" \\ $${ cleanly.
	const withEscapes: StructuredExpression = {
		kind: 'stringTemplate',
		segments: [
			{ kind: 'text', value: 'say "hi" \\ ${not_eval} ' },
			{ kind: 'var', name: 'env' },
		],
	};
	const formatted = formatStructuredExpression(withEscapes);
	assert.equal(formatted, '"say \\"hi\\" \\\\ $${not_eval} ${var.env}"');
	assert.deepEqual(parseStructuredExpression(formatted), withEscapes);
});

test('preserves unsupported HCL expressions verbatim without rewriting', () => {
	const unsupportedCases = [
		'cidrsubnet(azurerm_virtual_network.hub.address_space[0], 4, 1)',
		'merge(local.tags, { env = var.env })',
		'local.naming_prefix',
		'data.azurerm_client_config.current.tenant_id',
		'azurerm_subnet.workload[0].id',
		'var.prod ? "Standard" : "Basic"',
		'[for s in var.subnets : s.name]',
		'"${lower(var.prefix)}-app"',
		'"unclosed template ${var.prefix}',
		'42',
		'true',
		'["a", "b"]',
		'"plain literal without interpolation"',
	];
	for (const raw of unsupportedCases) {
		const parsed = parseStructuredExpression(raw);
		assert.deepEqual(parsed, { kind: 'unsupported', raw }, `expected unsupported for: ${raw}`);
		assert.equal(formatStructuredExpression(parsed), raw);
	}
});

test('validator rejects invalid identifiers, empty attributes, and empty templates', () => {
	assert.equal(isValidTerraformIdentifier('env_name-1'), true);
	assert.equal(isValidTerraformIdentifier('1bad'), false);
	assert.equal(isValidTerraformIdentifier('a b'), false);
	assert.equal(isValidTerraformIdentifier(''), false);

	assert.ok(validateStructuredExpression({ kind: 'varRef', name: '' }));
	assert.ok(validateStructuredExpression({ kind: 'varRef', name: '1invalid' }));
	assert.ok(validateStructuredExpression({ kind: 'resourceAttrRef', resourceType: 'azurerm_subnet', resourceName: 'app', attribute: '' }));
	assert.ok(validateStructuredExpression({ kind: 'resourceAttrRef', resourceType: 'badtype', resourceName: 'app', attribute: 'id' }));
	assert.ok(validateStructuredExpression({ kind: 'stringTemplate', segments: [] }));
	assert.ok(validateStructuredExpression({ kind: 'stringTemplate', segments: [{ kind: 'var', name: 'bad name' }] }));
});

test('formatted templates keep sensitive variables out of live previews', () => {
	const vars: VariableDefinition[] = [
		{ id: 'v1', name: 'prefix', type: 'string', description: '', sensitive: false, defaultValue: 'cf' },
		{ id: 'v2', name: 'api_token', type: 'string', description: '', sensitive: true, defaultValue: 'super-secret' },
	];
	const publicExpr = formatStructuredExpression({
		kind: 'stringTemplate',
		segments: [{ kind: 'var', name: 'prefix' }, { kind: 'text', value: '-gateway' }],
	});
	const secretExpr = formatStructuredExpression({
		kind: 'stringTemplate',
		segments: [{ kind: 'var', name: 'api_token' }, { kind: 'text', value: '-suffix' }],
	});
	assert.equal(expressionPreview(publicExpr, vars), 'cf-gateway');
	assert.equal(expressionPreview(secretExpr, vars), undefined);
});
