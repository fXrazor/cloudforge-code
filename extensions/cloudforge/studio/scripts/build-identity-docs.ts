/**
 * Writes docs/cloudforge/identity-role-reference.md from the Studio role library, so the
 * reference always matches what the Access section offers.
 *   node scripts/build-identity-docs.ts
 */
import { writeFileSync } from 'node:fs';
import { azureBuiltInRoles } from '../src/azureBuiltInRoles.ts';
import { entraDirectoryRoles } from '../src/entraDirectoryRoles.ts';
import { grantType, roleDocsUrl, serviceRoles, terraformDocsUrl, type RoleProvider, type ServiceRole } from '../src/roleLibrary.ts';

const names: Record<RoleProvider, string> = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud' };
const link = (text: string, url?: string) => url ? '[' + text + '](' + url + ')' : text;
const code = (text: string) => '`' + text + '`';
const cell = (text: string) => text.replace(/\|/g, '\\|');
const targets = (role: ServiceRole) => role.grant === 'entra-directory' ? 'Whole tenant' : role.targets.length ? role.targets.map(type => link(code(type), terraformDocsUrl(type))).join(', ') : role.provider === 'azure' ? 'Resource group or any listed scope' : 'Whole identity';
const grants = (role: ServiceRole) => [...new Set((role.targets.length ? role.targets : [undefined]).map(target => grantType(role, target)))].map(type => link(code(type), terraformDocsUrl(type))).join(', ');
const value = (role: ServiceRole) => role.provider === 'aws' ? (role.actions ? role.actions.map(code).join(' ') : code(role.role.split('/').at(-1)!)) : code(role.role);

const lines = [
	'# Identity role reference',
	'',
	'Generated from `extensions/cloudforge/studio/src/roleLibrary.ts` by `node scripts/build-identity-docs.ts` (run from `extensions/cloudforge/studio`). Do not edit by hand. Read the [Identity & Access guide](identity-and-access.md) first.',
	'',
	'Each row is one choice in a resource\'s **Access** section. **Grants with** is the Terraform resource Studio adds. **Applies to** lists the target resource types. Levels: read, invoke, write, admin (broad). Provider pages are for the bundled versions AzureRM 5.16.0, AWS 6.75.0 and Google 8.12.0.',
	'',
	`The library has ${serviceRoles.length} curated roles, all ${azureBuiltInRoles.length} Azure built-in roles and all ${entraDirectoryRoles.length} Microsoft Entra directory roles (both searchable in Studio).`,
	'',
];
for (const provider of ['azure', 'entra', 'aws', 'gcp'] as const) {
	lines.push('## ' + (provider === 'entra' ? 'Microsoft Entra directory roles' : names[provider]), '');
	if (provider === 'entra') { lines.push('Tenant-wide roles for an identity, offered on the identity with no resource chosen. Studio adds an `azuread_directory_role` with the role\'s template id (once per role) and an `azuread_directory_role_assignment` with `principal_object_id` set to the identity. The identity running Terraform needs Privileged Role Administrator or `RoleManagement.ReadWrite.Directory`. Any of the other directory roles can be found with search.', ''); }
	if (provider === 'aws') { lines.push('Service grants are an inline `aws_iam_role_policy` limited to the target ARN. Rows without a target attach an AWS managed policy to the role with `aws_iam_role_policy_attachment`; those are not limited to one resource.', ''); }
	if (provider === 'gcp') { lines.push('Service grants use the service\'s additive `google_*_iam_member`. Project roles use `google_project_iam_member`.', ''); }
	if (provider === 'azure') { lines.push('Grants are an `azurerm_role_assignment` with `scope` set to the target and `principal_id` set to the identity. Role ids are fixed across tenants. Cosmos DB data roles are an `azurerm_cosmosdb_sql_role_assignment` instead, because Azure RBAC alone does not reach Cosmos DB data.', ''); }
	lines.push('| Access | Role or permission | Level | Applies to | Grants with | Notes |', '| --- | --- | --- | --- | --- | --- |');
	for (const role of serviceRoles.filter(entry => provider === 'entra' ? entry.grant === 'entra-directory' : entry.provider === provider && entry.grant !== 'entra-directory')) {
		lines.push('| ' + [role.title, link(value(role), roleDocsUrl(role)) + (role.roleId ? '<br>' + code(role.roleId) : ''), role.level, targets(role), grants(role), cell([role.detail, role.note ?? ''].filter(Boolean).join(' '))].join(' | ') + ' |');
	}
	lines.push('');
}
writeFileSync(new URL('../../../../docs/cloudforge/identity-role-reference.md', import.meta.url), lines.join('\n'));
console.log('Wrote identity-role-reference.md with', serviceRoles.length, 'roles');
