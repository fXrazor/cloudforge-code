/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Architecture, Resource } from './model.ts';
import { bindingKey } from './fieldBindings.ts';
import { inlineAwsSgRulesToConvert, inlineNsgRulesToConvert, inlineRoutesToConvert, nextNsgRulePriority, providerFormFindings } from './providerFormRules.ts';

const make = (id: string, type: string, provider: Resource['provider'], extra: Partial<Resource> = {}): Resource => ({
	id,
	kind: 'generic',
	provider,
	catalogue: { type, label: type, service: 'Core', category: 'Core', icon: '', fields: [] },
	name: id,
	region: provider === 'azure' ? 'uksouth' : provider === 'aws' ? 'us-east-1' : 'us-central1',
	settings: {},
	blocks: [],
	positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
	...extra,
});

test('providerFormFindings validates Azure Storage, Key Vault, ACR, and AKS autoscaler rules', () => {
	const arch: Architecture = {
		name: 'azure-rules',
		items: [],
		connections: [],
		resources: [
			make('st-bad', 'azurerm_storage_account', 'azure', { name: 'Bad-Storage_1', settings: { min_tls_version: 'TLS1_0' } }),
			make('kv-bad', 'azurerm_key_vault', 'azure', { name: '1-bad--kv', settings: { soft_delete_retention_days: '3' } }),
			make('acr-bad', 'azurerm_container_registry', 'azure', { name: 'my-acr' }),
			make('aks-bad', 'azurerm_kubernetes_cluster', 'azure', {
				blocks: [{ id: 'p1', type: 'default_node_pool', values: { auto_scaling_enabled: 'true', min_count: '5', max_count: '2' }, blocks: [] }],
			}),
		],
	};
	const findings = providerFormFindings(arch);
	assert.ok(findings.some(f => f.resourceId === 'st-bad' && f.severity === 'warning' && /3–24 lowercase/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'st-bad' && f.severity === 'warning' && /TLS1_2/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'kv-bad' && f.severity === 'warning' && /Key Vault names/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'kv-bad' && f.severity === 'error' && /7 to 90/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'acr-bad' && f.severity === 'warning' && /5–50 alphanumeric/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'aks-bad' && f.severity === 'error' && /min_count \(5\) cannot exceed max_count \(2\)/.test(f.message)));
});

test('providerFormFindings validates AWS S3, AWS SG port bounds & public exposure, and GCP GCS bucket names', () => {
	const arch: Architecture = {
		name: 'multi-cloud-rules',
		items: [],
		connections: [],
		resources: [
			make('s3-bad', 'aws_s3_bucket', 'aws', { settings: { bucket: '192.168.1.1' } }),
			make('sg-bad-ports', 'aws_vpc_security_group_ingress_rule', 'aws', { settings: { ip_protocol: 'tcp', from_port: '443', to_port: '80' } }),
			make('sg-pub-ssh', 'aws_vpc_security_group_ingress_rule', 'aws', { settings: { ip_protocol: 'tcp', from_port: '22', to_port: '22', cidr_ipv4: '0.0.0.0/0' } }),
			make('gcs-bad', 'google_storage_bucket', 'gcp', { name: 'google-prod-bucket' }),
		],
	};
	const findings = providerFormFindings(arch);
	assert.ok(findings.some(f => f.resourceId === 's3-bad' && f.severity === 'warning' && /S3 bucket names/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'sg-bad-ports' && f.severity === 'error' && /from_port <= to_port/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'sg-pub-ssh' && f.severity === 'warning' && /SSH\/RDP/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'gcs-bad' && f.severity === 'warning' && /cannot start with "goog"/.test(f.message)));
});

test('nextNsgRulePriority and inlineNsgRulesToConvert work across inline and separate NSG rules', () => {
	const nsg = make('nsg', 'azurerm_network_security_group', 'azure', {
		blocks: [
			{ id: 'r1', type: 'security_rule', values: { name: 'allow-https', priority: '100', direction: 'Inbound', access: 'Allow', protocol: 'Tcp', destination_port_range: '443' }, blocks: [] },
			{ id: 'r2', type: 'security_rule', values: { name: '', priority: '100', direction: 'Outbound', access: 'Allow', protocol: '*' }, blocks: [] },
		],
	});
	const sep = make('sep-rule', 'azurerm_network_security_rule', 'azure', {
		settings: { priority: '110', direction: 'Inbound' },
		resourceRefs: { [bindingKey({ kind: 'setting', name: 'network_security_group_name' })]: { refs: [{ resourceId: 'nsg', attribute: 'name' }] } },
	});
	const arch: Architecture = { name: 'nsg', resources: [nsg, sep], items: [], connections: [] };
	assert.equal(nextNsgRulePriority(arch, nsg, 'Inbound'), 120);
	assert.equal(nextNsgRulePriority(arch, nsg, 'Outbound'), 110);

	const converted = inlineNsgRulesToConvert(nsg);
	assert.equal(converted.length, 2);
	assert.equal(converted[0].name, 'allow-https');
	assert.equal(converted[0].settings.destination_port_range, '443');
	assert.equal(converted[1].name, 'rule_2');

	const rt = make('rt-1', 'azurerm_route_table', 'azure', {
		blocks: [{ id: 'rt-b1', type: 'route', values: { name: 'to-fw', address_prefix: '0.0.0.0/0', next_hop_type: 'VirtualAppliance' }, blocks: [] }],
	});
	const routes = inlineRoutesToConvert(rt);
	assert.equal(routes.length, 1);
	assert.equal(routes[0].targetType, 'azurerm_route');
	assert.equal(routes[0].name, 'to-fw');
	assert.equal(routes[0].settings.address_prefix, '0.0.0.0/0');
});

test('inlineAwsSgRulesToConvert extracts ingress/egress blocks and providerFormFindings checks SQL, RDS & GCP Firewall', () => {
	const sg = make('sg-web', 'aws_security_group', 'aws', {
		blocks: [
			{ id: 'in-1', type: 'ingress', values: { from_port: '443', to_port: '443', protocol: 'tcp', cidr_blocks: '["0.0.0.0/0"]', description: 'HTTPS' }, blocks: [] },
			{ id: 'eg-1', type: 'egress', values: { from_port: '0', to_port: '0', protocol: '-1', cidr_blocks: '["0.0.0.0/0"]' }, blocks: [] },
		],
	});
	const converted = inlineAwsSgRulesToConvert(sg);
	assert.equal(converted.length, 2);
	assert.equal(converted[0].targetType, 'aws_vpc_security_group_ingress_rule');
	assert.equal(converted[0].settings.ip_protocol, 'tcp');
	assert.equal(converted[0].settings.cidr_ipv4, '0.0.0.0/0');
	assert.equal(converted[1].targetType, 'aws_vpc_security_group_egress_rule');

	const arch: Architecture = {
		name: 'db-fw',
		items: [],
		connections: [],
		resources: [
			make('sql-bad', 'azurerm_mssql_server', 'azure', { name: 'Bad_SQL-' }),
			make('rds-bad', 'aws_db_instance', 'aws', { settings: { identifier: '1-bad--db', backup_retention_period: '45' } }),
			make('fw-bad', 'google_compute_firewall', 'gcp', {
				settings: { priority: '70000', direction: 'INGRESS', source_ranges: '["0.0.0.0/0"]' },
				blocks: [{ id: 'al-1', type: 'allow', values: { protocol: 'tcp', ports: '["22"]' }, blocks: [] }],
			}),
		],
	};
	const findings = providerFormFindings(arch);
	assert.ok(findings.some(f => f.resourceId === 'sql-bad' && f.severity === 'warning' && /lowercase/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'rds-bad' && f.severity === 'warning' && /RDS identifier/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'rds-bad' && f.severity === 'error' && /0 to 35/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'fw-bad' && f.severity === 'error' && /0 to 65535/.test(f.message)));
	assert.ok(findings.some(f => f.resourceId === 'fw-bad' && f.severity === 'warning' && /0\.0\.0\.0\/0/.test(f.message)));
});
