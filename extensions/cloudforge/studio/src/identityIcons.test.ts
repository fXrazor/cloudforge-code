import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { entraIcon, identityIcon } from './identityIcons.ts';
import { coreIcon } from './coreIcons.ts';
import { directoryEntries } from './identityCatalogue.ts';
import { registerServiceTypes } from './catalogue.ts';

const asset = (path: string) => new URL('../assets/' + path, import.meta.url);
const types = (provider: string) => (JSON.parse(readFileSync(asset('catalogue/' + provider + '.json'), 'utf8')).entries as { type: string }[]).map(entry => entry.type);

test('every identity icon is a real file from the provider icon sets', () => {
	const all = [...types('azure'), ...types('aws'), ...types('gcp'), 'azuread_application', 'azuread_service_principal', 'azuread_group', 'azuread_user', 'azuread_client_config', 'azuread_application_federated_identity_credential'];
	for (const type of all) { const icon = identityIcon(type); if (icon) { assert.ok(existsSync(asset(icon)), type + ' → ' + icon); } }
	assert.ok(existsSync(asset(entraIcon)) && existsSync(asset('provider-azuread.svg')) && existsSync(asset('provider-identity.svg')));
});

test('identity types get their own icons instead of shared or unrelated ones', () => {
	assert.match(coreIcon('aws_iam_role', 'azure-resource-groups.svg'), /identity-access-management-role/);
	assert.match(coreIcon('aws_iam_policy', 'catalog-icons/aws/aws-iam-identity-center.svg'), /permissions/);
	assert.match(coreIcon('aws_iam_openid_connect_provider', 'x'), /aws-sts/);
	assert.match(coreIcon('azurerm_user_assigned_identity', 'catalog-icons/azure/azure-entra-identity-risky-users.svg'), /managed-identities/);
	assert.match(coreIcon('google_service_account', 'catalog-icons/gcp/gcp-cloud-generic.svg'), /gcp-identity-and-access-management/);
	assert.equal(coreIcon('google_storage_bucket_iam_member', 'catalog-icons/gcp/gcp-cloud-storage.svg'), 'catalog-icons/gcp/gcp-cloud-storage.svg', 'resource-level grants keep their service icon');
	registerServiceTypes([{ provider: 'azuread', version: '3.10.0', resources: ['azuread_application', 'azuread_service_principal', 'azuread_group'], dataSources: ['azuread_client_config'] }]);
	const icons = new Map(directoryEntries().map(entry => [entry.type, entry.icon]));
	assert.equal(new Set(icons.values()).size, icons.size, 'each Entra type has a distinct icon');
	registerServiceTypes([]);
});
