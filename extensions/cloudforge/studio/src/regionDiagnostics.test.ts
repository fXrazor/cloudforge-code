/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureDiagnostics, effectiveLocation, regionMismatchFindings, securityPostureFindings } from './diagnostics.ts';
import { sampleArchitecture } from './fixture.ts';
import type { Architecture, Resource } from './model.ts';
import { bindingKey } from './fieldBindings.ts';

test('Azure child location differing from its container warns; matching or inherited does not', () => {
	const architecture = sampleArchitecture();
	const network = architecture.resources.find(resource => resource.id === 'network')!;
	const subnet = architecture.resources.find(resource => resource.id === 'subnet')!;
	network.settings = { ...network.settings, location: 'uksouth' };

	subnet.settings = { ...subnet.settings, location: 'westeurope' };
	const mismatched = regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet' && finding.path === 'location');
	assert.equal(mismatched.length, 1);
	assert.match(mismatched[0].message, /westeurope/);
	assert.match(mismatched[0].message, /uksouth/);
	assert.ok(architectureDiagnostics(architecture).some(finding => finding.resourceId === 'subnet' && finding.path === 'location' && finding.severity === 'warning'));

	subnet.settings = { ...subnet.settings, location: 'UK South' };
	assert.deepEqual(regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet'), [], 'display label and code name the same region');

	const inherited = { ...subnet.settings };
	delete inherited.location;
	subnet.settings = inherited;
	assert.deepEqual(regionMismatchFindings(architecture).filter(finding => finding.resourceId === 'subnet'), [], 'inherited location cannot mismatch');
	assert.equal(effectiveLocation(architecture, subnet), 'uksouth');
});

test('GCP instance zone outside its subnetwork region warns; inside does not', () => {
	const base = sampleArchitecture();
	const subnetTemplate = base.resources.find(resource => resource.id === 'subnet')!;
	const vmTemplate = base.resources.find(resource => resource.id === 'vm')!;
	const gcpResource = (template: Resource, id: string, type: string, settings: Record<string, string>, parentId?: string): Resource => ({
		...structuredClone(template), id, parentId, kind: 'generic', provider: 'gcp',
		catalogue: { type, label: type, service: 'Test', category: 'Test', icon: '', fields: [] },
		settings, blocks: [], region: 'europe-west1',
	});
	const network: Resource = { ...gcpResource(subnetTemplate, 'gcp-network', 'google_compute_network', {}, undefined), parentId: undefined };
	const subnet = gcpResource(subnetTemplate, 'gcp-subnet', 'google_compute_subnetwork', { region: 'europe-west1', ip_cidr_range: '10.10.0.0/24' }, 'gcp-network');
	const instance = gcpResource(vmTemplate, 'gcp-instance', 'google_compute_instance', { zone: 'us-central1-a' }, 'gcp-subnet');
	const architecture: Architecture = { ...base, resources: [network, subnet, instance] };

	const mismatched = regionMismatchFindings(architecture);
	assert.equal(mismatched.length, 1);
	assert.equal(mismatched[0].resourceId, 'gcp-instance');
	assert.equal(mismatched[0].path, 'zone');
	assert.match(mismatched[0].message, /us-central1-a/);
	assert.match(mismatched[0].message, /europe-west1/);

	instance.settings = { zone: 'europe-west1-b' };
	assert.deepEqual(regionMismatchFindings(architecture), [], 'zone inside the subnetwork region is fine');
});

function makeResource(id: string, provider: Resource['provider'], type: string, settings: Record<string, string> = {}, blocks: Resource['blocks'] = []): Resource {
	return {
		id,
		kind: 'generic',
		provider,
		name: id,
		region: provider === 'azure' ? 'uksouth' : provider === 'aws' ? 'eu-west-2' : 'europe-west2',
		catalogue: { type, label: type, service: 'Test', category: 'Test', icon: '', fields: [] },
		settings,
		blocks,
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
	};
}

function makeArchitecture(resources: Resource[], variables?: Architecture['variables']): Architecture {
	return {
		name: 'security-test',
		resources,
		variables,
		items: [],
		connections: [],
	};
}

test('CF-SEC-001 flags sensitive variables with non-empty literal defaults and allows empty/unset or non-sensitive defaults', () => {
	const arch = makeArchitecture([], [
		{ id: 'v1', name: 'db_password', type: 'string', description: '', sensitive: true, defaultValue: 'hunter2' },
		{ id: 'v2', name: 'api_secret', type: 'string', description: '', sensitive: false, defaultValue: 'sk-live-123' },
		{ id: 'v3', name: 'empty_secret', type: 'string', description: '', sensitive: true, defaultValue: '' },
		{ id: 'v4', name: 'unset_secret', type: 'string', description: '', sensitive: true },
		{ id: 'v5', name: 'environment', type: 'string', description: '', sensitive: false, defaultValue: 'prod' },
	]);
	const before = JSON.stringify(arch);
	const findings = architectureDiagnostics(arch).filter(item => item.code === 'CF-SEC-001');
	assert.equal(findings.length, 2);
	assert.ok(findings.every(item => item.severity === 'error' && item.source === 'local'));
	assert.deepEqual(findings.map(item => item.path).sort(), ['variables.api_secret', 'variables.db_password']);
	assert.ok(findings.every(item => item.remediation?.includes('TF_VAR_')));
	assert.equal(JSON.stringify(arch), before, 'diagnostics must never mutate architecture');
});

test('CF-SEC-002 flags literal secrets on resource settings and ignores expressions, bindings, empty values, and non-sensitive fields', () => {
	const vmBad = makeResource('vm-bad', 'azure', 'azurerm_linux_virtual_machine', {
		admin_password: 'PlaintextPassword123!',
		admin_username: 'azureuser',
	});
	const vmExpr = makeResource('vm-expr', 'azure', 'azurerm_linux_virtual_machine', {
		admin_password: 'var.vm_admin_password',
	});
	const vmDataRef = makeResource('vm-data', 'azure', 'azurerm_linux_virtual_machine', {
		admin_password: 'data.azurerm_key_vault_secret.vm.value',
	});
	const vmEphemeral = makeResource('vm-ephemeral', 'azure', 'azurerm_linux_virtual_machine', {
		admin_password: 'ephemeral.azurerm_key_vault_secret.vm.value',
	});
	const vmBound: Resource = {
		...makeResource('vm-bound', 'azure', 'azurerm_linux_virtual_machine', { admin_password: 'ignored-when-bound' }),
		fieldBindings: { [bindingKey({ kind: 'setting', name: 'admin_password' })]: { variableId: 'v1' } },
	};
	const pgWriteOnly = makeResource('pg-wo', 'azure', 'azurerm_postgresql_flexible_server', {
		administrator_password: '',
		administrator_password_wo_version: '1',
	});
	const arch = makeArchitecture([vmBad, vmExpr, vmDataRef, vmEphemeral, vmBound, pgWriteOnly]);
	const findings = architectureDiagnostics(arch).filter(item => item.code === 'CF-SEC-002');
	assert.equal(findings.length, 1);
	assert.equal(findings[0].resourceId, 'vm-bad');
	assert.equal(findings[0].severity, 'error');
	assert.equal(findings[0].path, 'admin_password');
	assert.match(findings[0].remediation ?? '', /var\.<name>/);
});

test('CF-SEC-003..005 check Azure Storage public access, HTTPS-only transport, and deprecated TLS versions', () => {
	const badStorage = makeResource('st-bad', 'azure', 'azurerm_storage_account', {
		allow_nested_items_to_be_public: 'true',
		https_traffic_only_enabled: 'false',
		min_tls_version: 'TLS1_0',
	});
	const legacyHttps = makeResource('st-legacy', 'azure', 'azurerm_storage_account', {
		enable_https_traffic_only: 'false',
		min_tls_version: 'TLS1_1',
	});
	const safeStorage = makeResource('st-safe', 'azure', 'azurerm_storage_account', {
		allow_nested_items_to_be_public: 'false',
		https_traffic_only_enabled: 'true',
		min_tls_version: 'TLS1_2',
	});
	const unsetStorage = makeResource('st-unset', 'azure', 'azurerm_storage_account', {});

	const findings = securityPostureFindings(makeArchitecture([badStorage, legacyHttps, safeStorage, unsetStorage]));
	assert.deepEqual(
		findings.filter(item => item.resourceId === 'st-bad').map(item => [item.code, item.severity]),
		[['CF-SEC-003', 'warning'], ['CF-SEC-004', 'warning'], ['CF-SEC-005', 'warning']],
	);
	assert.deepEqual(
		findings.filter(item => item.resourceId === 'st-legacy').map(item => [item.code, item.path]),
		[['CF-SEC-004', 'enable_https_traffic_only'], ['CF-SEC-005', 'min_tls_version']],
	);
	assert.deepEqual(findings.filter(item => item.resourceId === 'st-safe' || item.resourceId === 'st-unset'), []);
});

test('CF-SEC-006 checks Azure Linux VM and VMSS password SSH authentication', () => {
	const badVm = makeResource('vm-pwd', 'azure', 'azurerm_linux_virtual_machine', { disable_password_authentication: 'false' });
	const badVmss = makeResource('vmss-pwd', 'azure', 'azurerm_linux_virtual_machine_scale_set', { disable_password_authentication: 'false' });
	const safeVm = makeResource('vm-ssh', 'azure', 'azurerm_linux_virtual_machine', { disable_password_authentication: 'true' });
	const unsetVm = makeResource('vm-unset', 'azure', 'azurerm_linux_virtual_machine', {});

	const findings = securityPostureFindings(makeArchitecture([badVm, badVmss, safeVm, unsetVm]));
	assert.deepEqual(findings.map(item => [item.resourceId, item.code, item.severity]), [
		['vm-pwd', 'CF-SEC-006', 'warning'],
		['vmss-pwd', 'CF-SEC-006', 'warning'],
	]);
});

test('CF-SEC-007..009 check Azure PostgreSQL, AWS RDS, and AWS EBS security posture', () => {
	const badPg = makeResource('pg-pub', 'azure', 'azurerm_postgresql_flexible_server', { public_network_access_enabled: 'true' });
	const safePg = makeResource('pg-priv', 'azure', 'azurerm_postgresql_flexible_server', { public_network_access_enabled: 'false' });
	const badRds = makeResource('rds-bad', 'aws', 'aws_db_instance', { publicly_accessible: 'true', storage_encrypted: 'false' });
	const safeRds = makeResource('rds-safe', 'aws', 'aws_db_instance', { publicly_accessible: 'false', storage_encrypted: 'true' });
	const unsetRds = makeResource('rds-unset', 'aws', 'aws_db_instance', {});
	const badEbs = makeResource('ebs-bad', 'aws', 'aws_ebs_volume', { encrypted: 'false' });
	const safeEbs = makeResource('ebs-safe', 'aws', 'aws_ebs_volume', { encrypted: 'true' });
	const unsetEbs = makeResource('ebs-unset', 'aws', 'aws_ebs_volume', {});

	const findings = securityPostureFindings(makeArchitecture([badPg, safePg, badRds, safeRds, unsetRds, badEbs, safeEbs, unsetEbs]));
	assert.deepEqual(findings.map(item => [item.resourceId, item.code, item.severity]), [
		['pg-pub', 'CF-SEC-007', 'warning'],
		['rds-bad', 'CF-SEC-007', 'warning'],
		['rds-bad', 'CF-SEC-008', 'warning'],
		['ebs-bad', 'CF-SEC-009', 'warning'],
	]);
});

test('CF-SEC-010 flags GCP Cloud SQL instances with public IPv4 and 0.0.0.0/0 authorized networks', () => {
	const openSql = makeResource('sql-open', 'gcp', 'google_sql_database_instance', {}, [{
		id: 'b-settings',
		type: 'settings',
		values: {},
		blocks: [{
			id: 'b-ip',
			type: 'ip_configuration',
			values: { ipv4_enabled: 'true' },
			blocks: [{
				id: 'b-net',
				type: 'authorized_networks',
				values: { name: 'world', value: '0.0.0.0/0' },
				blocks: [],
			}],
		}],
	}]);
	const restrictedSql = makeResource('sql-corp', 'gcp', 'google_sql_database_instance', {}, [{
		id: 'b-settings-2',
		type: 'settings',
		values: {},
		blocks: [{
			id: 'b-ip-2',
			type: 'ip_configuration',
			values: { ipv4_enabled: 'true' },
			blocks: [{
				id: 'b-net-2',
				type: 'authorized_networks',
				values: { name: 'office', value: '203.0.113.0/24' },
				blocks: [],
			}],
		}],
	}]);
	const privateSql = makeResource('sql-priv', 'gcp', 'google_sql_database_instance', {}, [{
		id: 'b-settings-3',
		type: 'settings',
		values: {},
		blocks: [{
			id: 'b-ip-3',
			type: 'ip_configuration',
			values: { ipv4_enabled: 'false' },
			blocks: [{
				id: 'b-net-3',
				type: 'authorized_networks',
				values: { name: 'world', value: '0.0.0.0/0' },
				blocks: [],
			}],
		}],
	}]);
	const unsetSql = makeResource('sql-unset', 'gcp', 'google_sql_database_instance', {}, []);

	const findings = architectureDiagnostics(makeArchitecture([openSql, restrictedSql, privateSql, unsetSql])).filter(item => item.code === 'CF-SEC-010');
	assert.equal(findings.length, 1);
	assert.equal(findings[0].resourceId, 'sql-open');
	assert.equal(findings[0].severity, 'error');
	assert.equal(findings[0].path, 'settings.ip_configuration.authorized_networks');
});
