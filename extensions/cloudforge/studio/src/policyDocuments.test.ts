/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHcl } from './cloudlab-core/hcl.ts';
import { applyPolicy, hclToJson, jsonHcl, policyDiagnostics, policyFindings, policyKind, policyPatch, readPolicy, type Json } from './policyDocuments.ts';
import { azurePolicyTemplates, awsPolicyTemplates, policyTemplates, templatesFor } from './policyTemplates.ts';
import { terraformCode } from './terraformProjection.ts';
import { bindingKey } from './fieldBindings.ts';
import { frameScope, scopeForCaption } from './frameScope.ts';
import type { Architecture, BoardItem, Resource } from './model.ts';

const make = (id: string, type: string, extra: Partial<Resource> = {}): Resource => ({ id, kind: 'generic', provider: type.startsWith('aws_') ? 'aws' : type.startsWith('google_') ? 'gcp' : 'azure', catalogue: { type, label: type, service: 'Security', category: 'Security', icon: '', fields: [] }, name: id, region: 'uksouth', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, ...extra });

test('policy arguments are recognised by provider language and job', () => {
	assert.equal(policyKind('azurerm_policy_definition', 'policy_rule')?.dialect, 'azure-policy-rule');
	assert.equal(policyKind('azurerm_policy_definition', 'parameters')?.dialect, 'azure-policy-parameters');
	assert.equal(policyKind('azurerm_resource_group_policy_assignment', 'parameters')?.dialect, 'azure-assignment-parameters');
	assert.equal(policyKind('aws_iam_role', 'assume_role_policy')?.role, 'trust');
	assert.equal(policyKind('aws_iam_policy', 'policy')?.role, 'identity');
	assert.equal(policyKind('aws_s3_bucket_policy', 'policy')?.role, 'resource');
	assert.equal(policyKind('aws_sqs_queue', 'redrive_policy')?.dialect, 'json');
	assert.equal(policyKind('aws_ecr_lifecycle_policy', 'policy')?.dialect, 'json');
	assert.equal(policyKind('google_storage_bucket_iam_policy', 'policy_data')?.dialect, 'gcp-iam');
	assert.equal(policyKind('aws_lb_listener', 'ssl_policy'), undefined);
	assert.equal(policyKind('azurerm_kubernetes_cluster', 'parameters'), undefined);
});

test('jsonencode with references and IAM variables reads as JSON and writes back the same', () => {
	const source = `jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["s3:GetObject"]
      Resource = ["\${aws_s3_bucket.logs.arn}/home/$\${aws:username}/*", aws_s3_bucket.logs.arn]
      Condition = { Bool = { "aws:SecureTransport" = "true" } }
    }]
  })`;
	const resource = make('p', 'aws_iam_policy', { terraformExtras: { attrs: { policy: { $expr: source } }, blocks: [] } });
	const read = readPolicy(resource, 'policy');
	assert.equal(read.state, 'json');
	const value = (read as { value: Json }).value as { Statement: { Resource: string[]; Condition: Json }[] };
	assert.deepEqual(value.Statement[0].Resource, ['${aws_s3_bucket.logs.arn}/home/${aws:username}/*', '${aws_s3_bucket.logs.arn}']);
	assert.deepEqual(value.Statement[0].Condition, { Bool: { 'aws:SecureTransport': 'true' } });
	const written = jsonHcl(value as Json);
	assert.match(written, /Resource\s+= \["\$\{aws_s3_bucket\.logs\.arn\}\/home\/\$\$\{aws:username\}\/\*", aws_s3_bucket\.logs\.arn\]/);
	assert.match(written, /"aws:SecureTransport" = "true"/);
	// What the editor writes reads back to the same JSON.
	assert.deepEqual(hclToJson(parseHcl('value = ' + written).attrs.value), value);
	// An untouched policy is never rewritten: the file's text stays in the extras.
	assert.equal(terraformCode({ name: 'a', resources: [resource], items: [], connections: [] }, 'p').includes(source.split('\n')[1].trim()), true);
});

test('literal JSON, data source references and broken JSON are told apart', () => {
	assert.equal(readPolicy(make('a', 'aws_iam_policy', { settings: { policy: '{"Version":"2012-10-17","Statement":[]}' } }), 'policy').state, 'json');
	assert.equal(readPolicy(make('b', 'aws_iam_policy', { terraformExtras: { attrs: { policy: { $expr: 'data.aws_iam_policy_document.app.json' } }, blocks: [] } }), 'policy').state, 'expression');
	assert.equal(readPolicy(make('c', 'aws_iam_policy', { settings: { policy: '{ "Version": ' } }), 'policy').state, 'invalid');
	assert.equal(readPolicy(make('d', 'aws_iam_policy'), 'policy').state, 'empty');
});

test('an edit writes jsonencode, clears the form value and reaches the generated Terraform', () => {
	const resource = make('p', 'aws_iam_policy', { settings: { policy: '{"Version":"2012-10-17"}', name: 'x' } });
	const patch = policyPatch(resource, 'policy', { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'logs:PutLogEvents', Resource: '*' }] });
	assert.equal(patch.settings.policy, undefined);
	const next = { ...resource, ...patch };
	const code = terraformCode({ name: 'a', resources: [next], items: [], connections: [] }, 'p');
	assert.match(code, /policy = jsonencode\(\{\n\s+Version\s+= "2012-10-17"\n\s+Statement = \[\n\s+\{\n\s+Effect\s+= "Allow"/);
	assert.equal(policyPatch(next, 'policy', undefined).terraformExtras?.attrs.policy, undefined);
});

test('IAM checks catch admin grants, public resources and wrong elements', () => {
	const identity = policyKind('aws_iam_policy', 'policy')!;
	const admin = policyFindings(identity, { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }] });
	assert.ok(admin.some(finding => finding.level === 'warning' && /administrator/.test(finding.message)));
	assert.ok(policyFindings(identity, { Statement: [{ Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: '*' }] }).some(finding => /Version/.test(finding.message)));
	assert.ok(policyFindings(identity, { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: '*' }] }).some(finding => finding.level === 'error' && /no Principal/.test(finding.message)));
	const bucket = policyKind('aws_s3_bucket_policy', 'policy')!;
	assert.ok(policyFindings(bucket, { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' }] }).some(finding => /public/.test(finding.message)));
	assert.ok(policyFindings(bucket, { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 's3:GetObject', Resource: '*' }] }).some(finding => /needs a Principal/.test(finding.message)));
	const trust = policyKind('aws_iam_role', 'assume_role_policy')!;
	assert.ok(policyFindings(trust, { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Federated: 'arn:aws:iam::1:oidc-provider/token.actions.githubusercontent.com' }, Action: 'sts:AssumeRoleWithWebIdentity' }] }).some(finding => /every identity/.test(finding.message)));
	assert.ok(policyFindings(identity, { Version: '2012-10-17', Statement: [{ Effect: 'Permit', Action: 's3:*', Resorce: '*' }] }).filter(finding => finding.level === 'error').length >= 2);
});

test('every library template passes its own checks', () => {
	assert.ok(azurePolicyTemplates.length >= 15 && awsPolicyTemplates.length >= 18);
	for (const template of policyTemplates) {
		const kind = { dialect: template.dialect, role: template.role, label: template.title };
		const problems = policyFindings(kind, template.value).filter(finding => finding.level === 'error');
		assert.deepEqual(problems, [], template.id);
		if (template.azure) { assert.deepEqual(policyFindings({ dialect: 'azure-policy-parameters', label: '' }, template.azure.parameters ?? {}), [], template.id + ' parameters'); }
	}
	assert.ok(templatesFor('aws-iam', 'trust').every(template => template.creates === 'aws_iam_role'));
	assert.equal(new Set(policyTemplates.map(template => template.id)).size, policyTemplates.length);
});

test('a library Azure rule brings its parameters, mode and category, and assignments are checked', () => {
	const template = azurePolicyTemplates.find(item => item.id === 'azure.allowed-locations')!;
	const definition = make('def', 'azurerm_policy_definition', { settings: { name: 'allowed' } });
	const patch = applyPolicy(definition, 'policy_rule', template.value, template);
	assert.equal(patch.settings.mode, 'Indexed');
	assert.equal(patch.settings.policy_type, 'Custom');
	assert.equal(patch.settings.display_name, 'Allowed locations');
	const withRule = { ...definition, ...patch };
	const parameters = readPolicy(withRule, 'parameters');
	assert.equal(parameters.state, 'json');
	assert.deepEqual(readPolicy(withRule, 'metadata').state === 'json' && (readPolicy(withRule, 'metadata') as unknown as { value: { category: string } }).value.category, 'General');
	const assignment = make('assign', 'azurerm_resource_group_policy_assignment', { resourceRefs: { [bindingKey({ kind: 'setting', name: 'policy_definition_id' })]: { refs: [{ resourceId: 'def', attribute: 'id' }] } } });
	const architecture: Architecture = { name: 'a', resources: [withRule, assignment], items: [], connections: [] };
	assert.ok(policyDiagnostics(architecture).some(item => item.resourceId === 'assign' && /listOfAllowedLocations/.test(item.message)));
	const assigned = { ...assignment, ...policyPatch(assignment, 'parameters', { listOfAllowedLocations: { value: ['uksouth'] }, extra: { value: 1 } }) };
	const findings = policyDiagnostics({ ...architecture, resources: [withRule, assigned] }).filter(item => item.resourceId === 'assign');
	assert.deepEqual(findings.map(item => item.message), ['Parameter extra is not declared by the assigned definition; Azure rejects the assignment.']);
	// A rule that uses an undeclared parameter is an error on the definition.
	const broken = { ...withRule, ...policyPatch(withRule, 'parameters', {}) };
	assert.ok(policyDiagnostics({ ...architecture, resources: [broken] }).some(item => /does not declare it/.test(item.message)));
});

test('subscription frames carry the gold key, including frames made before scopes were stored', () => {
	const frame = (text: string, scope?: BoardItem['scope']): BoardItem => ({ id: text, kind: 'frame', text, ...(scope ? { scope } : {}), positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, width: 600, height: 380, members: [] });
	assert.equal(scopeForCaption('Subscription'), 'subscription');
	assert.equal(frameScope(frame('Production', 'subscription')), 'subscription');
	assert.equal(frameScope(frame('Subscription')), 'subscription');
	assert.equal(frameScope(frame('Region')), undefined);
});

test('a catalogue default written as an interpolation reads as the policy it encodes', () => {
	const role = make('r', 'aws_iam_role', { settings: { assume_role_policy: '${jsonencode({ Version = "2012-10-17", Statement = [{ Action = "sts:AssumeRole", Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" } }] })}' } });
	const read = readPolicy(role, 'assume_role_policy');
	assert.equal(read.state, 'json');
	assert.deepEqual((read as unknown as { value: { Statement: { Principal: Json }[] } }).value.Statement[0].Principal, { Service: 'lambda.amazonaws.com' });
});

test('a policy that a form holds as plain text keeps its own variables', () => {
	const read = readPolicy(make('b', 'aws_s3_bucket_policy', { settings: { policy: '{"Resource":"arn:aws:s3:::home/$${aws:username}/*"}' } }), 'policy');
	assert.ok(read.state === 'json');
	assert.match(jsonHcl(read.value), /home\/\$\$\{aws:username\}\/\*/);
	assert.doesNotMatch(jsonHcl(read.value), /\$\$\$/);
});

test('a ready value with an expression is written as an expression, not as text', () => {
	const role = make('r', 'aws_iam_role', { settings: { assume_role_policy: '${jsonencode({ Version = "2012-10-17" })}' } });
	const code = terraformCode({ name: 'T', resources: [role], items: [], connections: [] } as unknown as Architecture, 'r');
	assert.match(code, /assume_role_policy\s*=\s*(?:"\$\{)?jsonencode\(/);
	assert.doesNotMatch(code, /\$\$\{/);
});
