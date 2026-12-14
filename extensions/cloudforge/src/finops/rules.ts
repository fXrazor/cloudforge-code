/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The prioritized coverage list (CF-FINOPS-GRAPH-001 §5 Estimates): which resource types CloudForge
 * prices and how each maps to a catalogue meter. Always-on resources use 730 hours a month, shown
 * as an assumption on the line. Usage-billed services (storage capacity, requests, data transfer,
 * logs) are listed as unpriced with the usage they need; they never contribute a guessed amount.
 */

import { bool, num, str, type CostInput } from './inputs.ts';
import { HOURS_PER_MONTH, type ComponentSpec, type CostCategory, type PriceRef } from './model.ts';

const H = `${HOURS_PER_MONTH} h/month (always on)`;

function hourly(label: string, category: CostCategory, service: string, sku: string, price: PriceRef | undefined, multiplier: number | undefined, assumptions: string[] = [], missing?: string): ComponentSpec {
	return {
		label, category, service, sku, unit: 'hour', quantity: HOURS_PER_MONTH, assumptions: [H, ...assumptions],
		...(price && !missing ? { price } : {}),
		...(multiplier !== undefined ? { multiplier } : {}),
		...(missing ? { unpricedReason: missing } : {}),
	};
}

function free(label: string, category: CostCategory, service: string, note = 'No charge in the provider price list'): ComponentSpec {
	return { label, category, service, sku: note, unit: 'month', quantity: 1, multiplier: 1, assumptions: [], free: true };
}

function usage(label: string, category: CostCategory, service: string, needs: string): ComponentSpec {
	return { label, category, service, sku: 'Usage-based', unit: 'month', assumptions: [], unpricedReason: `Billed by usage: needs ${needs}. Not estimated.` };
}

const TIER_NOTE = 'First paid tier list rate; free allowances and volume discounts are not applied.';

/**
 * A usage-billed part that can be priced from an amount entered in the FinOps dashboard
 * (`GB stored`, `GB ingested`). Without an amount it stays unpriced and asks for one; it is never
 * guessed. Only this metric is priced: operations, requests and egress stay out of the total.
 */
function metered(input: CostInput, label: string, category: CostCategory, service: string, sku: string, unit: 'GB-month' | 'GB', metric: { key: string; label: string }, price: PriceRef | undefined, others: string): ComponentSpec {
	const value = input.usage?.[metric.key];
	const entered = value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
	const base = { label, category, service, sku, unit, usage: { ...metric, ...(entered !== undefined ? { value: entered } : {}) } };
	if (entered === undefined) {
		return { ...base, assumptions: [], unpricedReason: `Billed by usage: enter ${metric.label} a month in the FinOps dashboard to estimate it.` };
	}
	const region = noRegion(input);
	return {
		...base, quantity: entered, multiplier: 1,
		assumptions: [`${entered} ${metric.label} a month (entered in FinOps)`, TIER_NOTE, `${others} are not estimated`],
		...(region || !price ? { unpricedReason: region ?? 'No list price reference for this option.' } : { price }),
	};
}

const AZURE_REPLICATION: Readonly<Record<string, string>> = { LRS: 'LRS', ZRS: 'ZRS', GRS: 'GRS', RAGRS: 'RA-GRS', GZRS: 'GZRS', RAGZRS: 'RA-GZRS' };

function azureBlobStorage(input: CostInput): ComponentSpec {
	const kind = (str(input, 'account_kind') ?? 'StorageV2').toLowerCase();
	const tierRaw = (str(input, 'access_tier') ?? 'Hot').toLowerCase();
	const tier = tierRaw === 'cool' ? 'Cool' : tierRaw === 'cold' ? 'Cold' : tierRaw === 'hot' ? 'Hot' : undefined;
	const replication = AZURE_REPLICATION[(str(input, 'account_replication_type') ?? '').toUpperCase()];
	const supported = kind === 'storagev2' && tier && replication && (str(input, 'account_tier') ?? 'Standard').toLowerCase() === 'standard';
	const sku = supported ? `${tier} ${replication} · Block blob` : 'Usage-based';
	const price: PriceRef | undefined = supported && input.region
		? { cloud: 'azure', serviceName: 'Storage', region: input.region, eq: { productName: 'General Block Blob v2', skuName: `${tier} ${replication}`, meterName: `${tier} ${replication} Data Stored` }, unitOfMeasure: '1 GB/Month' }
		: undefined;
	const spec = metered(input, 'Data stored', 'Storage', 'Storage Accounts', sku, 'GB-month', { key: 'storedGb', label: 'GB stored' }, price, 'Operations and egress');
	return supported || spec.quantity === undefined ? spec : { ...spec, price: undefined, unpricedReason: 'Only Standard StorageV2 accounts with a literal replication type are priced from usage.' } as ComponentSpec;
}

function noRegion(input: CostInput): string | undefined {
	return input.region ? undefined : 'No region: set a literal location/region (or a variable default) to price it.';
}

// ---- Azure ----------------------------------------------------------------------------------

/** Managed disk tier from size: the smallest tier that holds the disk (P10 = 128 GiB). */
const DISK_TIERS: readonly [number, string][] = [[4, '1'], [8, '2'], [16, '3'], [32, '4'], [64, '6'], [128, '10'], [256, '15'], [512, '20'], [1024, '30'], [2048, '40'], [4096, '50'], [8192, '60'], [16384, '70'], [32767, '80']];

export function azureDiskTier(storageAccountType: string, sizeGb: number): { product: string; sku: string } | undefined {
	const kind = storageAccountType.toLowerCase();
	const prefix = kind.startsWith('premium_') && !kind.startsWith('premiumv2') ? 'P' : kind.startsWith('standardssd_') ? 'E' : kind === 'standard_lrs' ? 'S' : undefined;
	if (!prefix || !(sizeGb > 0)) { return undefined; }
	const redundancy = kind.endsWith('_zrs') ? 'ZRS' : 'LRS';
	let tier = DISK_TIERS.find(([max]) => sizeGb <= max)?.[1];
	if (!tier) { return undefined; }
	if (prefix === 'S' && Number(tier) < 4) { tier = '4'; }
	const product = prefix === 'P' ? 'Premium SSD Managed Disks' : prefix === 'E' ? 'Standard SSD Managed Disks' : 'Standard HDD Managed Disks';
	return { product, sku: `${prefix}${tier} ${redundancy}` };
}

function azureDisk(label: string, input: CostInput, type: string | undefined, size: number | undefined, multiplier: number | undefined, assumptions: string[]): ComponentSpec {
	const kind = type ?? 'StandardSSD_LRS';
	const sized = size ?? 30;
	const tier = azureDiskTier(kind, sized);
	const notes = [...assumptions, ...(type ? [] : ['Disk type not set: assumed StandardSSD_LRS']), ...(size ? [] : ['Disk size not set: assumed 30 GiB (marketplace image default)'])];
	if (!tier) {
		return { label, category: 'Storage', service: 'Managed Disks', sku: kind, unit: 'month', assumptions: notes, unpricedReason: `${kind} is billed by capacity, IOPS and throughput; not estimated yet.` };
	}
	const region = noRegion(input);
	return {
		label, category: 'Storage', service: 'Managed Disks', sku: `${tier.sku} (${sized} GiB)`, unit: 'month', quantity: 1, assumptions: notes,
		...(multiplier !== undefined ? { multiplier } : {}),
		...(region ? { unpricedReason: region } : { price: { cloud: 'azure', serviceName: 'Storage', region: input.region!, eq: { productName: tier.product, skuName: tier.sku }, unitOfMeasure: '1/Month' } as PriceRef }),
	};
}

function azureVm(input: CostInput, size: string | undefined, os: 'linux' | 'windows', multiplier: number | undefined, label = 'Compute', category: CostCategory = 'Compute', service = 'Virtual Machines', assumptions: string[] = []): ComponentSpec {
	if (!size) {
		return { label, category, service, sku: 'Size not set', unit: 'hour', assumptions, unpricedReason: 'The VM size is not a literal; choose a size to price it.' };
	}
	return hourly(label, category, service, `${size} · ${os === 'windows' ? 'Windows' : 'Linux'}`,
		{ cloud: 'azure', serviceName: 'Virtual Machines', region: input.region ?? '', eq: { armSkuName: size }, unitOfMeasure: '1 Hour', os },
		multiplier, assumptions, noRegion(input));
}

/** `P1v3` → `P1 v3`; `B1` stays. */
export function appServiceSkuName(sku: string): string {
	return sku.replace(/^([A-Z]+\d+m?)(v\d)$/i, '$1 $2');
}

/** `GP_Standard_D2s_v3` → { tier: 'General Purpose', series: 'Dsv3', vcores: 2 }; `B_Standard_B1ms` → burstable meter. */
export function postgresFlexibleSku(sku: string): { tier: string; series?: string; vcores?: number; burstable?: string } | undefined {
	const match = /^(GP|MO|B)_Standard_([A-Z]+)(\d+)([a-z]*)(?:_v(\d))?$/.exec(sku);
	if (!match) { return undefined; }
	const [, tier, family, cores, suffix, version] = match;
	if (tier === 'B') {
		return { tier: 'Burstable', burstable: `${family}${cores}${suffix}`.toUpperCase() };
	}
	return { tier: tier === 'GP' ? 'General Purpose' : 'Memory Optimized', series: `${family}${suffix}${version ? `v${version}` : ''}`, vcores: Number(cores) };
}

function azureRules(input: CostInput): ComponentSpec[] | undefined {
	const count = input.count;
	switch (input.type) {
		case 'azurerm_resource_group': return [free('Resource group', 'Other', 'Resource Groups')];
		case 'azurerm_virtual_network': return [free('Virtual network', 'Networking', 'Virtual Network', 'No charge (peering and data transfer are billed by use)')];
		case 'azurerm_subnet':
		case 'azurerm_network_security_group':
		case 'azurerm_network_security_rule':
		case 'azurerm_route_table':
		case 'azurerm_route':
		case 'azurerm_network_interface':
		case 'azurerm_subnet_network_security_group_association':
		case 'azurerm_subnet_route_table_association':
		case 'azurerm_network_interface_security_group_association':
		case 'azurerm_subnet_nat_gateway_association':
		case 'azurerm_nat_gateway_public_ip_association':
			return [free(input.type.replace(/^azurerm_/, '').replace(/_/g, ' '), 'Networking', 'Virtual Network')];
		case 'azurerm_user_assigned_identity':
		case 'azurerm_role_assignment':
		case 'azurerm_management_lock':
			return [free(input.type.replace(/^azurerm_/, '').replace(/_/g, ' '), 'Security', 'Identity and access')];
		case 'azurerm_linux_virtual_machine':
		case 'azurerm_windows_virtual_machine': {
			const os = input.type.includes('windows') ? 'windows' : 'linux';
			return [
				azureVm(input, str(input, 'size'), os, count),
				azureDisk('OS disk', input, str(input, 'os_disk.storage_account_type'), num(input, 'os_disk.disk_size_gb'), count, []),
			];
		}
		case 'azurerm_linux_virtual_machine_scale_set':
		case 'azurerm_windows_virtual_machine_scale_set': {
			const os = input.type.includes('windows') ? 'windows' : 'linux';
			const instances = num(input, 'instances');
			const mult = count !== undefined && instances !== undefined ? count * instances : undefined;
			return [
				azureVm(input, str(input, 'sku'), os, mult, 'Instances', 'Compute', 'Virtual Machine Scale Sets', instances !== undefined ? [`${instances} instances`] : ['Instance count is not a literal']),
				azureDisk('OS disks', input, str(input, 'os_disk.storage_account_type'), num(input, 'os_disk.disk_size_gb'), mult, []),
			];
		}
		case 'azurerm_managed_disk':
			return [azureDisk('Disk', input, str(input, 'storage_account_type'), num(input, 'disk_size_gb'), count, [])];
		case 'azurerm_kubernetes_cluster': {
			const nodes = num(input, 'default_node_pool.node_count') ?? num(input, 'default_node_pool.min_count');
			const autoscale = bool(input, 'default_node_pool.enable_auto_scaling') ?? bool(input, 'default_node_pool.auto_scaling_enabled');
			const mult = count !== undefined && nodes !== undefined ? count * nodes : undefined;
			const tier = str(input, 'sku_tier') ?? 'Free';
			const control: ComponentSpec = tier === 'Free'
				? free('Control plane', 'Containers', 'Azure Kubernetes Service', 'Free tier')
				: hourly('Control plane', 'Containers', 'Azure Kubernetes Service', `${tier} tier`, { cloud: 'azure', serviceName: 'Azure Kubernetes Service', region: input.region ?? '', eq: { skuName: tier === 'Premium' ? 'Premium' : 'Standard' }, unitOfMeasure: '1 Hour' }, count, [], noRegion(input));
			return [
				control,
				azureVm(input, str(input, 'default_node_pool.vm_size'), 'linux', mult, 'Default node pool', 'Containers', 'Azure Kubernetes Service',
					nodes !== undefined ? [`${nodes} nodes${autoscale ? ' (autoscale minimum)' : ''}`] : ['Node count is not a literal']),
				azureDisk('Node OS disks', input, undefined, num(input, 'default_node_pool.os_disk_size_gb') ?? 128, mult, ['AKS managed OS disk']),
			];
		}
		case 'azurerm_kubernetes_cluster_node_pool': {
			const nodes = num(input, 'node_count') ?? num(input, 'min_count');
			const mult = count !== undefined && nodes !== undefined ? count * nodes : undefined;
			return [azureVm(input, str(input, 'vm_size'), str(input, 'os_type') === 'Windows' ? 'windows' : 'linux', mult, 'Node pool', 'Containers', 'Azure Kubernetes Service', nodes !== undefined ? [`${nodes} nodes`] : ['Node count is not a literal'])];
		}
		case 'azurerm_public_ip':
			return [hourly('Public IP', 'Networking', 'IP Addresses', `${str(input, 'sku') ?? 'Standard'} static IPv4`, { cloud: 'azure', serviceName: 'Virtual Network', region: input.region ?? '', eq: { productName: 'IP Addresses', meterName: 'Standard IPv4 Static Public IP' }, unitOfMeasure: '1 Hour' }, count, [], noRegion(input))];
		case 'azurerm_nat_gateway':
			return [hourly('Gateway', 'Networking', 'NAT Gateway', 'Standard (data processed not included)', { cloud: 'azure', serviceName: 'NAT Gateway', region: input.region ?? '', eq: { meterName: 'Standard Gateway' }, unitOfMeasure: '1 Hour' }, count, ['Data processed is billed per GB and not included'], noRegion(input))];
		case 'azurerm_firewall': {
			const tier = str(input, 'sku_tier') ?? 'Standard';
			return [hourly('Deployment', 'Security', 'Azure Firewall', `${tier} (data processed not included)`, { cloud: 'azure', serviceName: 'Azure Firewall', region: input.region ?? '', eq: { meterName: `${tier} Deployment` }, unitOfMeasure: '1 Hour' }, count, ['Data processed is billed per GB and not included'], noRegion(input))];
		}
		case 'azurerm_lb': {
			const sku = str(input, 'sku') ?? 'Basic';
			return sku === 'Basic'
				? [free('Load balancer', 'Networking', 'Load Balancer', 'Basic SKU (no charge; retiring)')]
				: [hourly('Load balancer', 'Networking', 'Load Balancer', 'Standard, first 5 rules (data processed not included)', { cloud: 'azure', serviceName: 'Load Balancer', region: input.region ?? '', eq: { meterName: 'Standard Included LB Rules and Outbound Rules' }, unitOfMeasure: '1 Hour' }, count, ['Rules beyond 5 and data processed are not included'], noRegion(input))];
		}
		case 'azurerm_service_plan': {
			const sku = str(input, 'sku_name');
			const workers = num(input, 'worker_count') ?? 1;
			const linux = (str(input, 'os_type') ?? 'Linux') !== 'Windows';
			if (!sku) { return [{ label: 'Plan', category: 'Compute', service: 'App Service', sku: 'SKU not set', unit: 'hour', assumptions: [], unpricedReason: 'The plan SKU is not a literal.' }]; }
			if (/^(F1|D1|Free|Shared)$/i.test(sku)) { return [free('Plan', 'Compute', 'App Service', `${sku} (free tier)`)]; }
			return [hourly('Plan', 'Compute', 'App Service', `${sku} · ${linux ? 'Linux' : 'Windows'} × ${workers} worker${workers === 1 ? '' : 's'}`,
				{ cloud: 'azure', serviceName: 'Azure App Service', region: input.region ?? '', eq: { skuName: appServiceSkuName(sku) }, unitOfMeasure: '1 Hour', os: linux ? 'linux' : 'windows' },
				count !== undefined ? count * workers : undefined, [`${workers} worker${workers === 1 ? '' : 's'}`], noRegion(input))];
		}
		case 'azurerm_postgresql_flexible_server': {
			const sku = str(input, 'sku_name');
			const parsed = sku ? postgresFlexibleSku(sku) : undefined;
			const storageGb = (num(input, 'storage_mb') ?? 32768) / 1024;
			const compute: ComponentSpec = !parsed
				? { label: 'Compute', category: 'Database', service: 'Azure Database for PostgreSQL', sku: sku ?? 'SKU not set', unit: 'hour', assumptions: [], unpricedReason: 'The server SKU is not a recognised literal.' }
				: parsed.burstable
					? hourly('Compute', 'Database', 'Azure Database for PostgreSQL', `${sku} (Burstable)`, { cloud: 'azure', serviceName: 'Azure Database for PostgreSQL', region: input.region ?? '', eq: { meterName: parsed.burstable }, unitOfMeasure: '1 Hour' }, count, [], noRegion(input))
					: hourly('Compute', 'Database', 'Azure Database for PostgreSQL', `${sku} (${parsed.vcores} vCores)`, { cloud: 'azure', serviceName: 'Azure Database for PostgreSQL', region: input.region ?? '', eq: { productName: `Azure Database for PostgreSQL Flexible Server ${parsed.tier} ${parsed.series} Series Compute`, meterName: 'vCore' }, unitOfMeasure: '1 Hour' }, count !== undefined ? count * parsed.vcores! : undefined, [`${parsed.vcores} vCores`], noRegion(input));
			const storage: ComponentSpec = {
				label: 'Storage', category: 'Database', service: 'Azure Database for PostgreSQL', sku: `${storageGb} GiB provisioned`, unit: 'GB-month', quantity: storageGb,
				assumptions: num(input, 'storage_mb') === undefined ? ['storage_mb not set: assumed 32 GiB'] : [],
				...(count !== undefined ? { multiplier: count } : {}),
				...(noRegion(input) ? { unpricedReason: noRegion(input)! } : { price: { cloud: 'azure', serviceName: 'Azure Database for PostgreSQL', region: input.region!, eq: { productName: 'Azure Database for PostgreSQL Flexible Server Storage', meterName: 'Storage Data Stored' }, unitOfMeasure: '1 GB/Month' } as PriceRef }),
			};
			return [compute, storage];
		}
		case 'azurerm_storage_account': return [azureBlobStorage(input)];
		case 'azurerm_key_vault': return [usage('Operations', 'Security', 'Key Vault', 'operations per month')];
		case 'azurerm_log_analytics_workspace': return [metered(input, 'Ingestion', 'Monitoring', 'Log Analytics', 'Analytics Logs · pay-as-you-go', 'GB', { key: 'ingestedGb', label: 'GB ingested' },
			input.region ? { cloud: 'azure', serviceName: 'Log Analytics', region: input.region, eq: { meterName: 'Analytics Logs Data Ingestion' }, unitOfMeasure: '1 GB' } : undefined, 'Retention beyond the included period and queries')];
		case 'azurerm_application_insights': return [usage('Ingestion', 'Monitoring', 'Application Insights', 'GB ingested per month')];
		case 'azurerm_monitor_diagnostic_setting': return [usage('Logs', 'Monitoring', 'Azure Monitor', 'GB of logs routed')];
		default: return undefined;
	}
}

// ---- AWS ------------------------------------------------------------------------------------

const RDS_ENGINES: Readonly<Record<string, string>> = { postgres: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB', 'aurora-postgresql': 'Aurora PostgreSQL', 'aurora-mysql': 'Aurora MySQL' };

function awsEbs(label: string, input: CostInput, type: string | undefined, size: number | undefined, multiplier: number | undefined): ComponentSpec {
	const volume = type ?? 'gp3';
	const gb = size ?? 8;
	return {
		label, category: 'Storage', service: 'EBS', sku: `${volume} · ${gb} GB`, unit: 'GB-month', quantity: gb,
		assumptions: [...(type ? [] : ['Volume type not set: assumed gp3']), ...(size ? [] : ['Size not set: assumed 8 GB (AMI default)']), ...(volume === 'gp3' ? ['Baseline 3,000 IOPS / 125 MB/s included'] : [])],
		...(multiplier !== undefined ? { multiplier } : {}),
		price: { cloud: 'aws', serviceCode: 'AmazonEC2', region: input.region ?? '', filters: { productFamily: 'Storage', volumeApiName: volume }, unit: 'GB-Mo' },
	};
}

function awsRules(input: CostInput): ComponentSpec[] | undefined {
	const count = input.count;
	const region = input.region ?? '';
	switch (input.type) {
		case 'aws_vpc': case 'aws_subnet': case 'aws_security_group': case 'aws_security_group_rule': case 'aws_route_table': case 'aws_route_table_association': case 'aws_route': case 'aws_internet_gateway':
		case 'aws_vpc_security_group_ingress_rule': case 'aws_vpc_security_group_egress_rule':
			return [free(input.type.replace(/^aws_/, '').replace(/_/g, ' '), 'Networking', 'VPC')];
		case 'aws_iam_role': case 'aws_iam_policy': case 'aws_iam_role_policy_attachment': case 'aws_iam_instance_profile':
			return [free(input.type.replace(/^aws_/, '').replace(/_/g, ' '), 'Security', 'IAM')];
		case 'aws_instance': {
			const type = str(input, 'instance_type');
			return [
				type
					? hourly('Compute', 'Compute', 'EC2', `${type} · Linux · On-Demand`, { cloud: 'aws', serviceCode: 'AmazonEC2', region, filters: { instanceType: type, operatingSystem: 'Linux', tenancy: 'Shared', preInstalledSw: 'NA', capacitystatus: 'Used', licenseModel: 'No License required' }, unit: 'Hrs' }, count, ['Linux AMI assumed'])
					: { label: 'Compute', category: 'Compute', service: 'EC2', sku: 'Type not set', unit: 'hour', assumptions: [], unpricedReason: 'instance_type is not a literal.' },
				awsEbs('Root volume', input, str(input, 'root_block_device.volume_type'), num(input, 'root_block_device.volume_size'), count),
			];
		}
		case 'aws_ebs_volume':
			return [awsEbs('Volume', input, str(input, 'type'), num(input, 'size'), count)];
		case 'aws_nat_gateway':
			return [hourly('Gateway', 'Networking', 'NAT Gateway', 'Hourly (data processed not included)', { cloud: 'aws', serviceCode: 'AmazonEC2', region, filters: { productFamily: 'NAT Gateway' }, unit: 'Hrs' }, count, ['Data processed is billed per GB and not included'])];
		case 'aws_lb': case 'aws_alb': {
			const kind = str(input, 'load_balancer_type') ?? 'application';
			const family = kind === 'network' ? 'Load Balancer-Network' : kind === 'gateway' ? 'Load Balancer-Gateway' : 'Load Balancer-Application';
			return [hourly('Load balancer', 'Networking', 'Elastic Load Balancing', `${kind} (LCU not included)`, { cloud: 'aws', serviceCode: 'AmazonEC2', region, filters: { productFamily: family }, unit: 'Hrs' }, count, ['Capacity units (LCU/NLCU) are billed by use and not included'])];
		}
		case 'aws_eip':
			return [hourly('Public IPv4', 'Networking', 'VPC', 'In-use public IPv4 address', { cloud: 'aws', serviceCode: 'AmazonVPC', region, filters: { productFamily: 'VpcPublicIPv4Address' }, unit: 'Hrs' }, count)];
		case 'aws_db_instance': {
			const cls = str(input, 'instance_class');
			const engine = RDS_ENGINES[str(input, 'engine') ?? ''];
			const multiAz = bool(input, 'multi_az') === true;
			const gb = num(input, 'allocated_storage');
			return [
				cls && engine
					? hourly('Instance', 'Database', 'RDS', `${cls} · ${engine} · ${multiAz ? 'Multi-AZ' : 'Single-AZ'}`, { cloud: 'aws', serviceCode: 'AmazonRDS', region, filters: { instanceType: cls, databaseEngine: engine, deploymentOption: multiAz ? 'Multi-AZ' : 'Single-AZ' }, unit: 'Hrs' }, count)
					: { label: 'Instance', category: 'Database', service: 'RDS', sku: cls ?? 'Class not set', unit: 'hour', assumptions: [], unpricedReason: 'instance_class or engine is not a literal CloudForge recognises.' },
				{
					label: 'Storage', category: 'Database', service: 'RDS', sku: `${str(input, 'storage_type') ?? 'gp2'} · ${gb ?? '?'} GB`, unit: 'GB-month',
					...(gb !== undefined ? { quantity: gb } : {}), ...(count !== undefined ? { multiplier: count * (multiAz ? 2 : 1) } : {}),
					assumptions: multiAz ? ['Multi-AZ doubles storage'] : [],
					...(gb === undefined ? { unpricedReason: 'allocated_storage is not a literal.' } : { price: { cloud: 'aws', serviceCode: 'AmazonRDS', region, filters: { productFamily: 'Database Storage', volumeType: 'General Purpose', deploymentOption: 'Single-AZ', databaseEngine: engine ?? 'PostgreSQL' }, unit: 'GB-Mo' } as PriceRef }),
				},
			];
		}
		case 'aws_eks_cluster':
			return [hourly('Control plane', 'Containers', 'EKS', 'Standard support', { cloud: 'aws', serviceCode: 'AmazonEKS', region, filters: {}, unit: 'Hrs', descriptionIncludes: 'per cluster' }, count)];
		case 'aws_eks_node_group': {
			const type = str(input, 'instance_types[0]') ?? 't3.medium';
			const nodes = num(input, 'scaling_config.desired_size');
			const mult = count !== undefined && nodes !== undefined ? count * nodes : undefined;
			return [hourly('Nodes', 'Containers', 'EKS', `${type} · Linux`, { cloud: 'aws', serviceCode: 'AmazonEC2', region, filters: { instanceType: type, operatingSystem: 'Linux', tenancy: 'Shared', preInstalledSw: 'NA', capacitystatus: 'Used', licenseModel: 'No License required' }, unit: 'Hrs' }, mult,
				[...(str(input, 'instance_types[0]') ? [] : ['instance_types not set: assumed t3.medium (EKS default)']), nodes !== undefined ? `${nodes} nodes (desired)` : 'Desired size is not a literal'])];
		}
		case 'aws_s3_bucket': return [metered(input, 'Data stored', 'Storage', 'S3', 'S3 Standard', 'GB-month', { key: 'storedGb', label: 'GB stored' },
			input.region ? { cloud: 'aws', serviceCode: 'AmazonS3', region: input.region, filters: { productFamily: 'Storage', storageClass: 'General Purpose', volumeType: 'Standard' }, unit: 'GB-Mo' } : undefined, 'Requests and egress')];
		case 'aws_lambda_function': return [usage('Invocations', 'Compute', 'Lambda', 'requests and GB-seconds per month')];
		case 'aws_cloudwatch_log_group': return [metered(input, 'Ingestion', 'Monitoring', 'CloudWatch Logs', 'Standard log class', 'GB', { key: 'ingestedGb', label: 'GB ingested' },
			input.region ? { cloud: 'aws', serviceCode: 'AmazonCloudWatch', region: input.region, filters: { productFamily: 'Data Payload', group: 'Ingested Logs' }, unit: 'GB', descriptionIncludes: 'Standard log class' } : undefined, 'Storage and queries')];
		case 'aws_dynamodb_table': return [usage('Table', 'Database', 'DynamoDB', 'read/write units or requests and stored GB')];
		default: return undefined;
	}
}

// ---- Google Cloud ---------------------------------------------------------------------------

export const GCP_COMPUTE_SERVICE = '6F81-5844-456A';
export const GCP_GKE_SERVICE = 'CCD8-9BF1-090E';

const GCP_FAMILIES: Readonly<Record<string, { core: string; ram: string; memPerCpu: Readonly<Record<string, number>> }>> = {
	e2: { core: 'E2 Instance Core', ram: 'E2 Instance Ram', memPerCpu: { standard: 4, highmem: 8, highcpu: 1 } },
	n2: { core: 'N2 Instance Core', ram: 'N2 Instance Ram', memPerCpu: { standard: 4, highmem: 8, highcpu: 1 } },
	n2d: { core: 'N2D AMD Instance Core', ram: 'N2D AMD Instance Ram', memPerCpu: { standard: 4, highmem: 8, highcpu: 1 } },
	n1: { core: 'N1 Predefined Instance Core', ram: 'N1 Predefined Instance Ram', memPerCpu: { standard: 3.75, highmem: 6.5, highcpu: 0.9 } },
};

const E2_SHARED: Readonly<Record<string, { cpu: number; ram: number }>> = { 'e2-micro': { cpu: 0.25, ram: 1 }, 'e2-small': { cpu: 0.5, ram: 2 }, 'e2-medium': { cpu: 1, ram: 4 } };

/** `n2-standard-4` → { family, cpu 4, ram 16 }; custom and unknown families are undefined. */
export function gcpMachineShape(machineType: string): { core: string; ram: string; cpu: number; ramGb: number } | undefined {
	const shared = E2_SHARED[machineType];
	if (shared) { return { core: GCP_FAMILIES.e2.core, ram: GCP_FAMILIES.e2.ram, cpu: shared.cpu, ramGb: shared.ram }; }
	const match = /^([a-z0-9]+)-(standard|highmem|highcpu)-(\d+)$/.exec(machineType);
	const family = match ? GCP_FAMILIES[match[1]] : undefined;
	if (!match || !family) { return undefined; }
	const cpu = Number(match[3]);
	return { core: family.core, ram: family.ram, cpu, ramGb: cpu * family.memPerCpu[match[2]] };
}

const GCP_DISKS: Readonly<Record<string, string>> = { 'pd-standard': 'Storage PD Capacity', 'pd-balanced': 'Balanced PD Capacity', 'pd-ssd': 'SSD backed PD Capacity' };

function gcpDisk(label: string, input: CostInput, type: string | undefined, size: number | undefined, multiplier: number | undefined): ComponentSpec {
	const kind = type ?? 'pd-standard';
	const gb = size ?? 10;
	const description = GCP_DISKS[kind];
	const assumptions = [...(type ? [] : ['Disk type not set: assumed pd-standard']), ...(size ? [] : ['Size not set: assumed 10 GB (image default)'])];
	if (!description) { return { label, category: 'Storage', service: 'Persistent Disk', sku: kind, unit: 'GB-month', assumptions, unpricedReason: `${kind} is not priced yet.` }; }
	const region = noRegion(input);
	return {
		label, category: 'Storage', service: 'Persistent Disk', sku: `${kind} · ${gb} GB`, unit: 'GB-month', quantity: gb, assumptions,
		...(multiplier !== undefined ? { multiplier } : {}),
		...(region ? { unpricedReason: region } : { price: { cloud: 'google', serviceId: GCP_COMPUTE_SERVICE, region: input.region!, descriptionPrefix: description, usageUnit: 'GiBy.mo' } as PriceRef }),
	};
}

function gcpMachine(input: CostInput, machineType: string | undefined, multiplier: number | undefined, category: CostCategory, service: string, assumptions: string[]): ComponentSpec[] {
	const shape = machineType ? gcpMachineShape(machineType) : undefined;
	if (!shape) {
		return [{ label: 'vCPU and memory', category, service, sku: machineType ?? 'Machine type not set', unit: 'hour', assumptions, unpricedReason: machineType ? `${machineType} is not priced yet (E2, N2, N2D and N1 predefined types are).` : 'machine_type is not a literal.' }];
	}
	const region = noRegion(input);
	const scaled = (per: number) => multiplier !== undefined ? multiplier * per : undefined;
	return [
		hourly('vCPU', category, service, `${machineType} · ${shape.cpu} vCPU`, { cloud: 'google', serviceId: GCP_COMPUTE_SERVICE, region: input.region ?? '', descriptionPrefix: shape.core, usageUnit: 'h' }, scaled(shape.cpu), assumptions, region),
		hourly('Memory', category, service, `${machineType} · ${shape.ramGb} GB`, { cloud: 'google', serviceId: GCP_COMPUTE_SERVICE, region: input.region ?? '', descriptionPrefix: shape.ram, usageUnit: 'GiBy.h' }, scaled(shape.ramGb), assumptions, region),
	];
}

function googleRules(input: CostInput): ComponentSpec[] | undefined {
	const count = input.count;
	switch (input.type) {
		case 'google_compute_network': case 'google_compute_subnetwork': case 'google_compute_firewall': case 'google_compute_route':
			return [free(input.type.replace(/^google_/, '').replace(/_/g, ' '), 'Networking', 'VPC')];
		case 'google_service_account': case 'google_project_iam_member': case 'google_project_iam_binding': case 'google_project_service':
			return [free(input.type.replace(/^google_/, '').replace(/_/g, ' '), 'Security', 'IAM')];
		case 'google_compute_instance':
			return [
				...gcpMachine(input, str(input, 'machine_type'), count, 'Compute', 'Compute Engine', ['On-demand, no sustained-use discount']),
				gcpDisk('Boot disk', input, str(input, 'boot_disk.initialize_params.type'), num(input, 'boot_disk.initialize_params.size'), count),
			];
		case 'google_compute_disk':
			return [gcpDisk('Disk', input, str(input, 'type'), num(input, 'size'), count)];
		case 'google_container_cluster': {
			const regional = !!input.values.get('location') && !/-[a-z]$/.test(String(input.values.get('location')));
			return [hourly('Cluster management', 'Containers', 'Kubernetes Engine', regional ? 'Regional cluster' : 'Zonal cluster', { cloud: 'google', serviceId: GCP_GKE_SERVICE, region: input.region ?? 'global', descriptionPrefix: regional ? 'Regional Kubernetes Clusters' : 'Zonal Kubernetes Clusters', usageUnit: 'h' }, count, ['One zonal cluster per billing account is free (credit not applied)'])];
		}
		case 'google_container_node_pool': {
			const nodes = num(input, 'node_count') ?? num(input, 'initial_node_count') ?? num(input, 'autoscaling.min_node_count');
			const mult = count !== undefined && nodes !== undefined ? count * nodes : undefined;
			return [
				...gcpMachine(input, str(input, 'node_config.machine_type') ?? 'e2-medium', mult, 'Containers', 'Kubernetes Engine', [
					...(str(input, 'node_config.machine_type') ? [] : ['machine_type not set: assumed e2-medium (GKE default)']),
					nodes !== undefined ? `${nodes} nodes per zone (one zone assumed)` : 'Node count is not a literal',
				]),
				gcpDisk('Node boot disks', input, str(input, 'node_config.disk_type') ?? 'pd-balanced', num(input, 'node_config.disk_size_gb') ?? 100, mult),
			];
		}
		case 'google_storage_bucket': return [usage('Storage', 'Storage', 'Cloud Storage', 'stored GB, operations and egress')];
		case 'google_sql_database_instance': return [{ label: 'Instance', category: 'Database', service: 'Cloud SQL', sku: str(input, 'settings.tier') ?? 'Tier not set', unit: 'hour', assumptions: [], unpricedReason: 'Cloud SQL is not priced yet.' }];
		case 'google_cloudfunctions2_function': case 'google_cloud_run_v2_service': return [usage('Requests', 'Compute', input.type.includes('run') ? 'Cloud Run' : 'Cloud Functions', 'requests, vCPU-seconds and GB-seconds')];
		default: return undefined;
	}
}

export function componentsFor(input: CostInput): ComponentSpec[] {
	const specs = input.cloud === 'azure' ? azureRules(input) : input.cloud === 'aws' ? awsRules(input) : input.cloud === 'google' ? googleRules(input) : undefined;
	if (specs) { return specs; }
	if (input.cloud === 'other') {
		return [{ label: 'Resource', category: 'Other', service: input.type.split('_')[0] || 'Other', sku: input.type, unit: 'month', assumptions: [], free: true }];
	}
	return [{ label: 'Resource', category: 'Other', service: input.type, sku: input.type, unit: 'month', assumptions: [], unpricedReason: 'CloudForge does not price this resource type yet.' }];
}

/** Resource types the estimate has rules for, for the coverage note. */
export const COVERED_TYPES_NOTE = 'Priced: Azure VMs, scale sets, managed disks, AKS, public IPs, NAT gateways, firewalls, load balancers, App Service plans, PostgreSQL flexible servers; AWS EC2, EBS, NAT gateways, load balancers, Elastic IPs, RDS, EKS; Google Compute Engine (E2/N2/N2D/N1), persistent disks, GKE.';
