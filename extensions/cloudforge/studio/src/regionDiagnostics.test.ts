/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { before, test } from 'node:test';
import { pickedValuePatch } from './additionalTerraform.ts';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';
import { resourceFormIssues } from './formDefinition.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { architectureDiagnostics, effectiveLocation, regionMismatchFindings, securityPostureFindings } from './diagnostics.ts';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Architecture, type Resource } from './model.ts';
import { bindingKey } from './fieldBindings.ts';
import { regionOwner, regionSource, resourceRegion, suggestedRegion } from './resourceRegion.ts';
import { hydrateResourceValues, parseResourceValues } from './resourceValues.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';
import { summaryValue } from './summaryValue.ts';
import { projectTechnicalGraph } from './technicalGraph.ts';
import { terraformCode } from './terraformProjection.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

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

const revision = 'a'.repeat(64);
const code = (text: string) => ({ kind: 'expression', text });
const text = (value: string) => ({ kind: 'literal', value });
type Values = Record<string, ReturnType<typeof code> | ReturnType<typeof text>>;

before(async () => {
	setCatalogReader(async file => JSON.parse(await readFile(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
	await ensureTypes(['azurerm_resource_group', 'azurerm_linux_virtual_machine', 'azurerm_virtual_network', 'azurerm_subnet', 'azurerm_storage_account']);
});

/** A design read from Terraform files, as the app opens it. `parent` is the box a resource stands in. */
function openFiles(resources: Record<string, { attributes: Values; parent?: string }>, variables: Record<string, string | undefined> = {}): Architecture {
	const nodes = Object.keys(resources).map(address => {
		const [resourceType, name] = address.split('.').slice(-2);
		return { id: address, kind: address.startsWith('data.') ? 'data' as const : 'resource' as const, resourceType, name, label: name, hasSource: true, sourceFile: 'main.tf' };
	});
	const graph: HostGraphSnapshot = { workspaceId: 'w', architectureId: 'a', architectureName: 'x', sourceRevision: revision, status: 'complete', edges: [], diagnostics: [], nodes };
	const values = parseResourceValues({
		sourceRevision: revision,
		variables: Object.entries(variables).map(([name, value]) => ({ name, file: 'variables.tf', type: 'string', sensitive: false, ...(value === undefined ? {} : { default: text(value) }) })),
		resources: Object.entries(resources).map(([address, item]) => ({ address, file: 'main.tf', blocks: [], attributes: item.attributes })),
	})!;
	const architecture = hydrateResourceValues(projectGraphSnapshotToArchitecture(graph).architecture, graph, values.resources, values.variables);
	return { ...architecture, resources: architecture.resources.map(item => ({ ...item, parentId: resources[item.id].parent ?? item.parentId })) };
}
const find = (architecture: Architecture, id: string) => architecture.resources.find(item => item.id === id)!;
const group = 'azurerm_resource_group.main';
const vm = 'azurerm_linux_virtual_machine.vm';
const fromGroup = { location: code('azurerm_resource_group.main.location'), resource_group_name: code('azurerm_resource_group.main.name') };

test('a VM that takes its location from its resource group has the region of the group', () => {
	const architecture = openFiles({ [group]: { attributes: { name: text('new-group-1'), location: text('australiaeast') } }, [vm]: { attributes: fromGroup } });
	assert.equal(find(architecture, vm).region, '', 'the VM itself holds no region: the case that hid every live list');
	assert.equal(resourceRegion(architecture, find(architecture, vm)).replace(/\s/g, '').toLowerCase(), 'australiaeast');
	assert.equal(regionSource(architecture, find(architecture, vm))?.id, group);
	assert.equal(summaryValue(find(architecture, vm), { kind: 'region' }, architecture)?.resolved?.replace(/\s/g, '').toLowerCase(), 'australiaeast');
	assert.ok(projectTechnicalGraph(architecture).nodes.find(node => node.id === vm)!.region.known, 'the globe and the graph place it too');
});

test('the region is followed through a variable, and stays unknown when the variable has no value', () => {
	const resources = { [group]: { attributes: { name: text('g'), location: code('var.location') } }, [vm]: { attributes: fromGroup } };
	const known = openFiles(resources, { location: 'swedencentral' });
	assert.equal(resourceRegion(known, find(known, vm)), 'swedencentral');
	const unknown = openFiles(resources, { location: undefined });
	assert.equal(resourceRegion(unknown, find(unknown, vm)), '');
	assert.equal(regionSource(unknown, find(unknown, vm))?.id, group, 'the form can say where to set it');
});

test('a resource inherits the region of the box it stands in, unless it sets its own', () => {
	const boxed = openFiles({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: {}, parent: group } });
	assert.match(resourceRegion(boxed, find(boxed, vm)), /^uk ?south$/i);
	const own = openFiles({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: { location: text('westeurope') } } });
	assert.match(resourceRegion(own, find(own, vm)), /^west ?europe$/i);
	const subnet = openFiles({ 'azurerm_virtual_network.net': { attributes: { location: text('uksouth') } }, 'azurerm_subnet.app': { attributes: {}, parent: 'azurerm_virtual_network.net' } });
	assert.match(resourceRegion(subnet, find(subnet, 'azurerm_subnet.app')), /^uk ?south$/i, 'a subnet is where its network is');
});

test('an existing resource group read from Azure gives its region once the account list knows it', () => {
	const architecture = openFiles({ 'data.azurerm_resource_group.main': { attributes: { name: text('rg-live') } }, [vm]: { attributes: { location: code('data.azurerm_resource_group.main.location') } } });
	assert.equal(resourceRegion(architecture, find(architecture, vm)), '');
	assert.equal(resourceRegion(architecture, find(architecture, vm), item => item.settings.name === 'rg-live' ? 'northeurope' : undefined), 'northeurope');
});

test('references that go round in a circle do not hang', () => {
	const architecture = openFiles({ 'azurerm_resource_group.a': { attributes: { location: code('azurerm_resource_group.b.location') } }, 'azurerm_resource_group.b': { attributes: { location: code('azurerm_resource_group.a.location') } } });
	assert.equal(resourceRegion(architecture, find(architecture, 'azurerm_resource_group.a')), '');
});

test('a value picked from a live list replaces the variable or expression, in one undo step', () => {
	const architecture = openFiles({ [group]: { attributes: { name: text('g'), location: text('uksouth') } }, [vm]: { attributes: { ...fromGroup, size: code('var.vm_size') } } }, { vm_size: 'Standard_D4s_v5' });
	assert.match(terraformCode(architecture, vm), /size\s+= var\.vm_size/);
	const setting = Object.keys(find(architecture, vm).settings).find(name => name.toLowerCase() === 'size')!;
	let history = createHistory(architecture);
	history = historyReducer(history, { type: 'update', id: vm, patch: pickedValuePatch(find(architecture, vm), setting, 'Standard_B2s_v2') });
	assert.match(terraformCode(history.present, vm), /size\s+= "Standard_B2s_v2"/);
	history = historyReducer(history, { type: 'update', id: vm, patch: pickedValuePatch(find(history.present, vm), 'resource_group_name', 'rg-live') });
	assert.match(terraformCode(history.present, vm), /resource_group_name\s+= "rg-live"/);
	assert.match(terraformCode(history.present, vm), /location\s+= azurerm_resource_group\.main\.location/, 'other expressions stay');
	history = historyReducer(historyReducer(history, { type: 'undo' }), { type: 'undo' });
	assert.match(terraformCode(history.present, vm), /size\s+= var\.vm_size/);
});

test('without a region, the form knows where to look and which resource should get one', () => {
	const bare = openFiles({ [group]: { attributes: { name: text('rg') } }, [vm]: { attributes: fromGroup } });
	assert.equal(resourceRegion(bare, find(bare, vm)), '');
	assert.equal(suggestedRegion(bare, 'azure'), '', 'nothing in the design says where');
	assert.equal(regionOwner(bare, find(bare, vm))?.id, group, 'set it on the group, not on the VM');
	assert.equal(suggestedRegion({ ...bare, defaultRegions: { azure: 'UK South' } }, 'azure'), 'UK South');
	const alone = openFiles({ [vm]: { attributes: { name: text('vm') } }, 'azurerm_resource_group.other': { attributes: { name: text('o'), location: text('westeurope') } } });
	assert.equal(regionOwner(alone, find(alone, vm))?.id, vm);
	assert.match(suggestedRegion(alone, 'azure'), /^west ?europe$/i, 'the region the rest of the design shares');
	const variable = openFiles({ [group]: { attributes: { name: text('rg'), location: code('var.location') } }, [vm]: { attributes: fromGroup } }, { location: undefined });
	assert.equal(regionOwner(variable, find(variable, vm)), undefined, 'a variable decides, so nothing is overwritten');
});

test('live provider schemas recognize aliased form settings like Size, Tier, Replication, and Address space', () => {
	const reqAttr = (name: string, valueType: 'string' | 'listString' = 'string') => ({ name, path: name, access: 'required' as const, valueType, description: '' });
	const schema = (typeName: string, attributes: ReturnType<typeof reqAttr>[]) => ({
		providerSource: 'registry.terraform.io/hashicorp/azurerm',
		providerVersion: '5.16.0',
		kind: 'resource' as const,
		typeName,
		description: '',
		docsUrl: '',
		exampleHcl: '',
		attributes,
		blocks: [],
		outputs: [],
	});
	const liveSchemas: LiveSchemaMap = {
		azurerm_linux_virtual_machine: schema('azurerm_linux_virtual_machine', [reqAttr('name'), reqAttr('size')]),
		azurerm_storage_account: schema('azurerm_storage_account', [reqAttr('account_tier'), reqAttr('account_replication_type')]),
		azurerm_virtual_network: schema('azurerm_virtual_network', [reqAttr('address_space', 'listString')]),
	};

	// 1. VM with Size filled via curated alias 'Size' -> zero false 'size: Required value' errors.
	const withLiteralSize = openFiles({
		[group]: { attributes: { name: text('az104rg4'), location: text('australiaeast') } },
		[vm]: { attributes: { ...fromGroup, name: text('az104-vm4-1'), size: text('Standard_B2s_v2') } },
	});
	const vmLiteral = find(withLiteralSize, vm);
	assert.equal(vmLiteral.settings.Size, 'Standard_B2s_v2');
	assert.ok(!resourceFormIssues(vmLiteral, withLiteralSize.variables, withLiteralSize, liveSchemas).some(issue => issue.startsWith('size:')));
	assert.ok(!architectureDiagnostics(withLiteralSize, liveSchemas).some(d => d.resourceId === vmLiteral.id && d.path === 'size'));

	// 2. VM with Size bound to var.vm_size on alias key 'Size' (even with empty string setting) -> zero false errors.
	const withVarSize = openFiles({
		[group]: { attributes: { name: text('az104rg4'), location: text('australiaeast') } },
		[vm]: { attributes: { ...fromGroup, name: text('az104-vm4-7'), size: code('var.vm_size') } },
	}, { vm_size: 'Standard_B2s_v2' });
	const vmVar = find(withVarSize, vm);
	assert.ok(!resourceFormIssues(vmVar, withVarSize.variables, withVarSize, liveSchemas).some(issue => issue.startsWith('size:')));
	assert.ok(!architectureDiagnostics(withVarSize, liveSchemas).some(d => d.resourceId === vmVar.id && d.path === 'size'));

	// 3. VM with Size genuinely empty -> still flags 'size: Required value'.
	const withEmptySize: Architecture = {
		...withLiteralSize,
		resources: withLiteralSize.resources.map(r => r.id === vmLiteral.id ? { ...r, settings: { ...r.settings, Size: '' } } : r),
	};
	assert.ok(resourceFormIssues(find(withEmptySize, vm), withEmptySize.variables, withEmptySize, liveSchemas).includes('size: Required value'));

	// 4. Storage Account (Tier / Replication) and VNet (Address space) with live schemas -> zero false errors.
	const storageAndVnet = openFiles({
		[group]: { attributes: { name: text('az104rg4'), location: text('australiaeast') } },
		'azurerm_storage_account.st': { attributes: { ...fromGroup, name: text('az104storage4'), account_tier: text('Standard'), account_replication_type: text('LRS') } },
		'azurerm_virtual_network.vnet': { attributes: { ...fromGroup, name: text('az104-vnet4'), address_space: code('["10.40.0.0/16"]') } },
	});
	const st = find(storageAndVnet, 'azurerm_storage_account.st');
	const vnet = find(storageAndVnet, 'azurerm_virtual_network.vnet');
	const vnetWithAliasedCidr: Architecture = {
		...storageAndVnet,
		resources: storageAndVnet.resources.map(r => r.id === vnet.id ? { ...r, settings: { ...r.settings, 'Address space': '10.40.0.0/16' }, terraformExtras: undefined } : r),
	};
	assert.ok(!resourceFormIssues(st, storageAndVnet.variables, storageAndVnet, liveSchemas).some(i => i.startsWith('account_tier:') || i.startsWith('account_replication_type:')));
	assert.ok(!resourceFormIssues(find(vnetWithAliasedCidr, 'azurerm_virtual_network.vnet'), vnetWithAliasedCidr.variables, vnetWithAliasedCidr, liveSchemas).some(i => i.startsWith('address_space:')));
});
