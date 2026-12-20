import test from 'node:test';
import assert from 'node:assert/strict';
import { azureBuiltInRoles } from './azureBuiltInRoles.ts';
import { azureRoleId, grantAccess, grantProblem, grantSummaries, rolesForPrincipal, rolesForService, searchDirectoryRoles, searchRoles, serviceRole, serviceRoles } from './roleLibrary.ts';
import { terraformCode } from './terraformProjection.ts';
import { acceptsResourceRefs, bindingKey, eligibleReferenceTargets, fieldDefinition, bindingTarget } from './fieldBindings.ts';
import { identityIssues } from './identityReview.ts';
import { createHistory, historyReducer, type Architecture, type Resource } from './model.ts';
import { policyFindings, readPolicy, policyKind } from './policyDocuments.ts';
import { patterns, patternResources } from './identityPatterns.ts';

function item(type: string, id: string, settings: Record<string, string> = {}): Resource {
	return { id, name: id, terraformName: id, kind: 'generic', provider: type.startsWith('aws_') ? 'aws' : type.startsWith('google_') ? 'gcp' : 'azure',
		catalogue: { type, label: type, category: 'Identity', icon: '', service: '', fields: [] }, region: '', settings, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } } };
}
const graph = (...resources: Resource[]): Architecture => ({ name: 'Example', resources, items: [], connections: [] });
const lookup = (type: string) => item(type, 'entry').catalogue;
function granted(a: Architecture, request: Parameters<typeof grantAccess>[1]) {
	const result = grantAccess(a, request, lookup);
	assert.notEqual(typeof result, 'string', String(result));
	return result as Exclude<typeof result, string>;
}
/** Every typed reference the grant holds is one Studio itself would accept from the field picker. */
function assertTypedRefs(a: Architecture, grant: Resource) {
	for (const [key, binding] of Object.entries(grant.resourceRefs ?? {})) {
		const target = bindingTarget(key);
		assert.ok(target && target.kind === 'setting');
		const definition = fieldDefinition(grant, target);
		assert.ok(acceptsResourceRefs(a, grant, binding.refs, definition), 'rejected ' + key + ' ← ' + JSON.stringify(binding.refs));
	}
}

test('every curated Azure role exists in the Microsoft built-in list with its fixed id', () => {
	assert.ok(azureBuiltInRoles.length > 400);
	assert.equal(azureRoleId('Storage Blob Data Reader'), '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1');
	assert.equal(azureRoleId('AcrPull'), '7f951dda-4ed3-4680-a7ca-43fe172d538d');
	assert.equal(azureRoleId('Key Vault Secrets User'), '4633458b-17de-408a-b874-0445c86b69e6');
	for (const role of serviceRoles.filter(entry => entry.provider === 'azure')) { assert.match(role.roleId ?? '', /^[0-9a-f-]{36}$/, role.role); }
	assert.equal(new Set(serviceRoles.map(role => role.id)).size, serviceRoles.length, 'role ids are unique');
	for (const role of serviceRoles.filter(entry => entry.provider === 'gcp')) { assert.match(role.role, /^roles\/[a-z]+\.[A-Za-z]+$/); }
	for (const role of serviceRoles.filter(entry => entry.provider === 'aws' && !entry.actions)) { assert.match(role.role, /^arn:aws:iam::aws:policy\/(service-role\/)?[A-Za-z0-9_]+$/); }
});

test('services offer least-privilege roles first and search finds any built-in role', () => {
	assert.equal(rolesForService('azurerm_storage_account')[0].level, 'read');
	assert.equal(rolesForService('aws_s3_bucket')[0].title, 'Read objects');
	assert.ok(rolesForService('google_secret_manager_secret').some(role => role.role === 'roles/secretmanager.secretAccessor'));
	assert.ok(rolesForPrincipal('aws_iam_role').some(role => /AWSLambdaBasicExecutionRole/.test(role.role)));
	assert.ok(rolesForPrincipal('google_service_account').every(role => role.projectLevel));
	const found = searchRoles('monitoring contributor', 'azure');
	assert.ok(found.some(role => role.role === 'Monitoring Contributor' && role.roleId));
	assert.equal(serviceRole(found.find(role => role.role === 'Monitoring Contributor')!.id)?.title, 'Monitoring Contributor');
	assert.deepEqual(searchRoles('zzzz-no-role'), []);
});

test('Azure: a web app gets Key Vault Secrets User with its system identity, in one undoable edit', () => {
	const app = item('azurerm_linux_web_app', 'app');
	const vault = item('azurerm_key_vault', 'vault');
	const before = graph(app, vault);
	const { architecture, grant } = granted(before, { principalId: 'app', targetId: 'vault', roleId: 'azure.key-vault-secrets-user' });
	const code = terraformCode(architecture);
	assert.match(code, /scope\s*=\s*azurerm_key_vault\.vault\.id/);
	assert.match(code, /principal_id\s*=\s*azurerm_linux_web_app\.app\.identity\[0\]\.principal_id/);
	assert.match(code, /role_definition_name\s*=\s*"Key Vault Secrets User"/);
	assert.match(code, /identity\s*\{\s*type\s*=\s*"SystemAssigned"/);
	assertTypedRefs(architecture, grant);
	assert.ok(identityIssues(architecture).some(issue => /rbac_authorization_enabled/.test(issue.message)), 'vault without RBAC is flagged');
	const fixed = { ...architecture, resources: architecture.resources.map(r => r.id === 'vault' ? { ...r, settings: { rbac_authorization_enabled: 'true' } } : r) };
	assert.ok(!identityIssues(fixed).some(issue => /rbac_authorization_enabled/.test(issue.message)));
	let history = createHistory(before);
	history = historyReducer(history, { type: 'applyContent', architecture, label: 'grant' });
	const undone = historyReducer(history, { type: 'undo' }).present;
	assert.equal(undone.resources.length, 2);
	assert.equal(undone.resources[0].blocks.length, 0, 'undo also removes the added identity block');
});

test('Azure: a user-assigned identity, a service principal and the AKS kubelet are the right principal IDs', () => {
	const uai = item('azurerm_user_assigned_identity', 'uai');
	const sp = item('azuread_service_principal', 'sp');
	const aks = item('azurerm_kubernetes_cluster', 'aks');
	const acr = item('azurerm_container_registry', 'acr');
	const container = item('azurerm_storage_container', 'data');
	let a = graph(uai, sp, aks, acr, container);
	for (const [principalId, targetId, roleId, expected] of [
		['uai', 'data', 'azure.storage-blob-data-reader', /azurerm_user_assigned_identity\.uai\.principal_id/],
		['sp', 'data', 'azure.storage-blob-data-contributor', /azuread_service_principal\.sp\.object_id/],
		['aks', 'acr', 'azure.acrpull', /azurerm_kubernetes_cluster\.aks\.kubelet_identity\[0\]\.object_id/],
	] as const) {
		const result = granted(a, { principalId, targetId, roleId });
		assert.match(terraformCode(result.architecture), expected);
		assertTypedRefs(result.architecture, result.grant);
		a = result.architecture;
	}
	assert.equal(grantSummaries(a).length, 3);
	assert.equal(a.resources.find(r => r.id === 'aks')!.blocks.length, 0, 'AKS keeps its own identity configuration');
	// A later grant with the same principal and role gets a fresh Terraform name.
	const again = granted(a, { principalId: 'uai', targetId: 'data', roleId: 'azure.storage-blob-data-reader' });
	assert.notEqual(again.grant.terraformName, a.resources.find(r => r.terraformName?.startsWith('uai_storage_blob_data_reader'))!.terraformName);
});

test('grants refuse a role on the wrong service, the wrong cloud or a missing scope', () => {
	const a = graph(item('azurerm_user_assigned_identity', 'uai'), item('azurerm_key_vault', 'vault'), item('aws_iam_role', 'role'), item('aws_s3_bucket', 'bucket'));
	assert.match(grantProblem(a, { principalId: 'uai', targetId: 'vault', roleId: 'azure.acrpull' })!, /does not apply/);
	assert.match(grantProblem(a, { principalId: 'role', targetId: 'bucket', roleId: 'azure.acrpull' })!, /different cloud/);
	assert.match(grantProblem(a, { principalId: 'uai', roleId: 'azure.key-vault-secrets-user' })!, /resource this role/);
	assert.match(grantProblem(a, { principalId: 'uai', targetId: 'bucket', roleId: 'azure.key-vault-secrets-user' })!, /does not apply|same cloud/);
	assert.match(grantProblem(a, { principalId: 'bucket', targetId: 'bucket', roleId: 'aws.s3_bucket.read-objects' })!, /identity/);
	assert.equal(grantProblem(a, { principalId: 'role', targetId: 'bucket', roleId: 'aws.s3_bucket.read-objects' }), undefined);
});

test('AWS: a bucket grant is an inline policy limited to that bucket; managed policies attach to the role', () => {
	const a = graph(item('aws_iam_role', 'worker'), item('aws_s3_bucket', 'uploads'), item('aws_ecr_repository', 'images'));
	const s3 = granted(a, { principalId: 'worker', targetId: 'uploads', roleId: 'aws.s3_bucket.read-objects' });
	const code = terraformCode(s3.architecture);
	assert.match(code, /resource "aws_iam_role_policy"/);
	assert.match(code, /role\s*=\s*aws_iam_role\.worker\.name/);
	assert.match(code, /Resource\s*=\s*\[aws_s3_bucket\.uploads\.arn, "\$\{aws_s3_bucket\.uploads\.arn\}\/\*"\]/);
	const policy = readPolicy(s3.grant, 'policy');
	assert.equal(policy.state, 'json');
	if (policy.state === 'json') { assert.deepEqual(policyFindings(policyKind('aws_iam_role_policy', 'policy')!, policy.value).filter(f => f.level === 'error'), []); }
	assert.equal(grantSummaries(s3.architecture)[0].targetId, 'uploads');
	assertTypedRefs(s3.architecture, s3.grant);
	const ecr = granted(a, { principalId: 'worker', targetId: 'images', roleId: 'aws.ecr_repository.pull-images' });
	assert.match(terraformCode(ecr.architecture), /ecr:GetAuthorizationToken[\s\S]*Resource\s*=\s*"\*"/);
	const managed = granted(a, { principalId: 'worker', roleId: 'aws.managed.awslambdabasicexecutionrole' });
	assert.match(terraformCode(managed.architecture), /policy_arn\s*=\s*"arn:aws:iam::aws:policy\/service-role\/AWSLambdaBasicExecutionRole"/);
	assertTypedRefs(managed.architecture, managed.grant);
});

test('Google: resource-level members reference the target; project roles take the project', () => {
	const sa = item('google_service_account', 'runner', { project: 'var.project_id' });
	const a = graph(sa, item('google_secret_manager_secret', 'token'), item('google_artifact_registry_repository', 'images'), item('google_cloud_run_v2_service', 'api'));
	const secret = granted(a, { principalId: 'runner', targetId: 'token', roleId: 'gcp.roles-secretmanager-secretaccessor' });
	const code = terraformCode(secret.architecture);
	assert.match(code, /resource "google_secret_manager_secret_iam_member"/);
	assert.match(code, /secret_id\s*=\s*google_secret_manager_secret\.token\.id/);
	assert.match(code, /member\s*=\s*google_service_account\.runner\.member/);
	assertTypedRefs(secret.architecture, secret.grant);
	const repo = granted(a, { principalId: 'runner', targetId: 'images', roleId: 'gcp.roles-artifactregistry-reader' });
	assert.match(terraformCode(repo.architecture), /repository\s*=\s*google_artifact_registry_repository\.images\.name[\s\S]*location\s*=\s*google_artifact_registry_repository\.images\.location/);
	assertTypedRefs(repo.architecture, repo.grant);
	const logs = granted(a, { principalId: 'runner', roleId: 'gcp.roles-logging-logwriter' });
	assert.match(terraformCode(logs.architecture), /resource "google_project_iam_member"[\s\S]*project\s*=\s*var\.project_id/);
	const bare = granted(graph(item('google_service_account', 'sa')), { principalId: 'sa', roleId: 'gcp.roles-monitoring-metricwriter' });
	assert.equal(bare.architecture.variables?.length, 1, 'an unknown project becomes an input');
});

test('workload patterns cover Key Vault, ACR, Lambda and ECS without broad roles', () => {
	for (const id of ['keyvault', 'acr', 'lambda', 'ecs'] as const) {
		const pattern = patterns.find(p => p.id === id)!;
		const a = patternResources(pattern, pattern.types.map(type => item(type, 'x').catalogue!), graph());
		const code = terraformCode(a);
		assert.doesNotMatch(code, /AdministratorAccess|"Owner"|"Contributor"/);
		assert.match(code, id === 'keyvault' ? /Key Vault Secrets User/ : id === 'acr' ? /AcrPull/ : id === 'lambda' ? /lambda\.amazonaws\.com[\s\S]*AWSLambdaBasicExecutionRole/ : /ecs-tasks\.amazonaws\.com[\s\S]*AmazonECSTaskExecutionRolePolicy/);
	}
});

test('identity ports now accept any library scope and workload principal', () => {
	const grant = item('azurerm_role_assignment', 'grant');
	const a = graph(grant, item('azurerm_servicebus_namespace', 'bus'), item('azurerm_linux_function_app', 'fn'), item('azurerm_resource_group', 'rg'));
	const scopes = eligibleReferenceTargets(a, grant, fieldDefinition(grant, { kind: 'setting', name: 'scope' })).map(c => c.resource.id).sort();
	assert.deepEqual(scopes, ['bus', 'fn', 'rg']);
	const principals = eligibleReferenceTargets(a, grant, fieldDefinition(grant, { kind: 'setting', name: 'principal_id' }));
	assert.deepEqual(principals.map(c => c.expression).sort(), ['azurerm_linux_function_app.fn.identity[0].principal_id', 'azurerm_servicebus_namespace.bus.identity[0].principal_id'], 'any resource with an identity block can be the principal');
	assert.ok(identityIssues(a).some(issue => /Choose the scope/.test(issue.message)));
});

import { readFileSync } from 'node:fs';
import { grantType, terraformDocsUrl, roleDocsUrl, azureScopeTargets, azurePrincipalSources, gcpMemberTargets } from './roleLibrary.ts';
type FormAttr = { name: string; type: string; children?: FormAttr[] };
type Form = { type: string; exported: string[]; attributes: FormAttr[] };
function forms(provider: string): Map<string, Form> {
	const data = JSON.parse(readFileSync(new URL('../assets/provider-forms/' + provider + '/resources.json', import.meta.url), 'utf8')) as { resources: Form[] };
	return new Map(data.resources.map(form => [form.type, form]));
}
// AzureAD is optional and not bundled as forms: arguments of the two types grants use, from
// `terraform providers schema -json` for hashicorp/azuread 3.10.0.
const azuread: Record<string, string[]> = {
	azuread_directory_role: ['description', 'display_name', 'id', 'object_id', 'template_id'],
	azuread_directory_role_assignment: ['app_scope_id', 'directory_scope_id', 'id', 'principal_object_id', 'role_id'],
};
test('audit: every role, grant field and reference exists in the bundled AzureRM 5.16, AWS 6.75 and Google 8.12 schemas', () => {
	const schema = new Map([...forms('azurerm'), ...forms('aws'), ...forms('google')]);
	const problems: string[] = [];
	const has = (type: string, field: string) => { const form = schema.get(type); return !!form && (form.attributes.some(attr => attr.name === field) || form.exported.includes(field)); };
	const exports = (type: string, attribute: string) => { const root = attribute.split(/[.[]/)[0]; const form = schema.get(type); return !!form && (form.exported.includes(root) || form.attributes.some(attr => attr.name === root)); };
	for (const role of serviceRoles) {
		const types = role.targets.length ? role.targets : [undefined];
		for (const target of types) {
			const grant = grantType(role, target);
			if (!schema.has(grant) && !Object.hasOwn(azuread, grant)) { problems.push(role.id + ': grant type ' + grant + ' missing'); continue; }
			if (target && !schema.has(target)) { problems.push(role.id + ': target ' + target + ' missing'); continue; }
			if (role.grant === 'entra-directory') { for (const field of ['role_id', 'principal_object_id']) { if (!azuread[grant]?.includes(field)) { problems.push(grant + '.' + field); } } if (!azuread.azuread_directory_role.includes('template_id')) { problems.push('azuread_directory_role.template_id'); } continue; }
			if (role.grant === 'cosmos-sql') { for (const field of ['scope', 'principal_id', 'account_name', 'resource_group_name', 'role_definition_id']) { if (!has(grant, field)) { problems.push(grant + '.' + field); } } for (const attribute of ['id', 'name', 'resource_group_name']) { if (!exports(target!, attribute)) { problems.push(target + '.' + attribute); } } continue; }
			if (role.provider === 'azure') { for (const field of ['scope', 'principal_id', 'principal_type', 'role_definition_name']) { if (!has(grant, field)) { problems.push(grant + '.' + field); } } if (target && !exports(target, 'id')) { problems.push(target + '.id'); } }
			if (role.provider === 'aws') { for (const field of role.actions ? ['role', 'name', 'policy'] : ['role', 'policy_arn']) { if (!has(grant, field)) { problems.push(grant + '.' + field); } } if (target && !exports(target, 'arn')) { problems.push(target + '.arn'); } }
			if (role.provider === 'gcp') { for (const field of ['role', 'member']) { if (!has(grant, field)) { problems.push(grant + '.' + field); } } }
		}
	}
	for (const [member, fields] of Object.entries(gcpMemberTargets())) {
		for (const [field, target] of Object.entries(fields)) {
			if (!has(member, field)) { problems.push(member + '.' + field); }
			if (!exports(target.type, target.attribute)) { problems.push(target.type + '.' + target.attribute); }
		}
	}
	for (const [type, attribute] of Object.entries(azurePrincipalSources())) {
		if (type.startsWith('azuread_')) { continue; } // AzureAD is optional and not bundled
		if (!exports(type, attribute)) { problems.push('principal ' + type + '.' + attribute); }
	}
	for (const type of Object.keys(azureScopeTargets())) { if (!exports(type, 'id')) { problems.push('scope ' + type + '.id'); } }
	if (!exports('google_service_account', 'member') || !exports('aws_iam_role', 'name')) { problems.push('principal outputs'); }
	assert.deepEqual(problems, []);
});
test('every role links to its Terraform resource and its cloud reference page', () => {
	for (const role of serviceRoles) {
		assert.match(terraformDocsUrl(grantType(role, role.targets[0]))!, /^https:\/\/registry\.terraform\.io\/providers\/hashicorp\/(azurerm|azuread|aws|google)\/([\d.]+|latest)\/docs\/resources\/[a-z0-9_]+$/);
		assert.match(roleDocsUrl(role)!, /^https:\/\/(learn\.microsoft\.com|docs\.aws\.amazon\.com|cloud\.google\.com)\//, role.id);
	}
	assert.equal(roleDocsUrl(serviceRole('azure.acrpull')!), 'https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/containers#acrpull');
	assert.equal(roleDocsUrl(serviceRole('entra.88d8e3e3-8f55-4a1e-953a-9b9898b8876b')!), 'https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/permissions-reference#directory-readers');
});

test('Cosmos DB: a function app gets the built-in data reader through a SQL role assignment', () => {
	const app = item('azurerm_linux_function_app', 'fn');
	const group = item('azurerm_resource_group', 'rg');
	const account = { ...item('azurerm_cosmosdb_account', 'docs'), resourceRefs: { [bindingKey({ kind: 'setting', name: 'resource_group_name' })]: { refs: [{ resourceId: 'rg', attribute: 'name' }] } } };
	const offered = rolesForService('azurerm_cosmosdb_account');
	assert.ok(offered.some(role => role.id === 'azure.cosmos.cosmos-db-built-in-data-reader' && role.level === 'read'));
	assert.ok(offered.some(role => role.grant === 'cosmos-sql' && role.level === 'write'));
	const { architecture, grant } = granted(graph(group, app, account), { principalId: 'fn', targetId: 'docs', roleId: 'azure.cosmos.cosmos-db-built-in-data-reader' });
	assert.equal(grantType(serviceRole('azure.cosmos.cosmos-db-built-in-data-reader')!, 'azurerm_cosmosdb_account'), 'azurerm_cosmosdb_sql_role_assignment');
	const code = terraformCode(architecture);
	assert.match(code, /resource "azurerm_cosmosdb_sql_role_assignment"/);
	assert.match(code, /account_name\s*=\s*azurerm_cosmosdb_account\.docs\.name/);
	assert.match(code, /resource_group_name\s*=\s*azurerm_resource_group\.rg\.name/);
	assert.match(code, /scope\s*=\s*azurerm_cosmosdb_account\.docs\.id/);
	assert.match(code, /principal_id\s*=\s*azurerm_linux_function_app\.fn\.identity\[0\]\.principal_id/);
	assert.match(code, /role_definition_id\s*=\s*"\$\{azurerm_cosmosdb_account\.docs\.id\}\/sqlRoleDefinitions\/00000000-0000-0000-0000-000000000001"/);
	assertTypedRefs(architecture, grant);
	const [summary] = grantSummaries(architecture);
	assert.equal(summary.role, 'Cosmos DB Built-in Data Reader');
	assert.equal(summary.principalId, 'fn');
	assert.equal(summary.targetId, 'docs');
	assert.deepEqual(identityIssues(architecture).filter(issue => issue.id === grant.id), []);
});

test('Entra: a managed identity gets a directory role on the tenant, activating the role once', () => {
	const uai = item('azurerm_user_assigned_identity', 'uai');
	assert.ok(rolesForPrincipal('azurerm_user_assigned_identity').some(role => role.role === 'Directory Readers' && role.grant === 'entra-directory'));
	assert.ok(searchDirectoryRoles('security administrator').some(role => role.roleId === '194ae4cb-b126-40b2-bd5b-6091b380977d'));
	assert.ok(!searchRoles('directory readers', 'azure').some(role => role.grant === 'entra-directory'), 'directory roles are not offered as Azure RBAC roles');
	const readers = 'entra.88d8e3e3-8f55-4a1e-953a-9b9898b8876b';
	assert.match(grantProblem(graph(uai, item('azurerm_resource_group', 'rg')), { principalId: 'uai', roleId: readers, targetId: 'rg' }) ?? '', /whole tenant/);
	const first = granted(graph(uai), { principalId: 'uai', roleId: readers });
	assert.equal(grantType(serviceRole(readers)!), 'azuread_directory_role_assignment');
	const code = terraformCode(first.architecture);
	assert.match(code, /resource "azuread_directory_role" "directory_role_directory_readers"/);
	assert.match(code, /template_id\s*=\s*"88d8e3e3-8f55-4a1e-953a-9b9898b8876b"/);
	assert.match(code, /role_id\s*=\s*azuread_directory_role\.directory_role_directory_readers\.template_id/);
	assert.match(code, /principal_object_id\s*=\s*azurerm_user_assigned_identity\.uai\.principal_id/);
	assertTypedRefs(first.architecture, first.grant);
	const sp = item('azuread_service_principal', 'sp');
	const second = granted({ ...first.architecture, resources: [...first.architecture.resources, sp] }, { principalId: 'sp', roleId: readers });
	assert.equal(second.architecture.resources.filter(resource => resource.catalogue?.type === 'azuread_directory_role').length, 1, 'one activation per role');
	const summaries = grantSummaries(second.architecture);
	assert.deepEqual(summaries.map(summary => [summary.role, summary.principalId]), [['Directory Readers', 'uai'], ['Directory Readers', 'sp']]);
	const admin = granted(graph(uai), { principalId: 'uai', roleId: 'entra.62e90394-69f5-4237-9190-012177145e10' });
	assert.ok(identityIssues(admin.architecture).some(issue => /highly privileged/.test(issue.message)));
});
