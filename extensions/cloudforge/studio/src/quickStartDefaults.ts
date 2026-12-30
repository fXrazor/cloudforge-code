/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Quick-start values: arguments the provider needs before a resource deploys that have one obvious,
 * cheap choice for a test (a VM's OS disk type and caching, a NIC's IP allocation...). New resources
 * and new blocks start with them, the field becomes a dropdown where the provider takes a fixed list,
 * and an empty field offers "Use <value>". Dale, 21 Dec: deploying a test VM should need minimal input.
 *
 * Paths are argument paths from the resource root without indexes (`os_disk.storage_account_type`).
 * Values and option lists are from the provider documentation (azurerm 4.x/5.x, aws 6.x, google 6.x).
 */
import type { AttrDef } from './cloudlab-core/catalog/index.ts';

export interface QuickStartValue {
	/** The value a new resource or block starts with. */
	readonly value: string;
	/** The provider's allowed values, when the schema does not list them. */
	readonly options?: readonly string[];
	/** Shown under the field: what the argument really is, or when it can be left out. */
	readonly note?: string;
}

const azureDiskTypes = ['Standard_LRS', 'StandardSSD_LRS', 'Premium_LRS', 'StandardSSD_ZRS', 'Premium_ZRS'];
const caching = ['None', 'ReadOnly', 'ReadWrite'];
const osDiskType: QuickStartValue = { value: 'StandardSSD_LRS', options: azureDiskTypes, note: 'The disk type (SKU), not a storage account: no storage account is needed. StandardSSD_LRS suits a test VM; Premium_LRS for production. Leave it out only when os_managed_disk_id uses an existing OS disk.' };
const osDiskCaching: QuickStartValue = { value: 'ReadWrite', options: caching };
const ubuntu = { 'source_image_reference.publisher': { value: 'Canonical' }, 'source_image_reference.offer': { value: 'ubuntu-24_04-lts' }, 'source_image_reference.sku': { value: 'server' }, 'source_image_reference.version': { value: 'latest' } };
const windowsServer = { 'source_image_reference.publisher': { value: 'MicrosoftWindowsServer' }, 'source_image_reference.offer': { value: 'WindowsServer' }, 'source_image_reference.sku': { value: '2022-datacenter-azure-edition' }, 'source_image_reference.version': { value: 'latest' } };
// Not Standard_B2s: new subscriptions cannot create the first B series since July 2026.
// https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/lifecycle/retirements-and-capacity-restrictions
const linuxVm = { size: { value: 'Standard_B2s_v2' }, admin_username: { value: 'azureuser' }, 'admin_ssh_key.username': { value: 'azureuser' }, 'os_disk.caching': osDiskCaching, 'os_disk.storage_account_type': osDiskType, ...ubuntu };
const windowsVm = { size: { value: 'Standard_B2s_v2' }, admin_username: { value: 'azureadmin' }, 'os_disk.caching': osDiskCaching, 'os_disk.storage_account_type': osDiskType, ...windowsServer };
const scaleSetDisk = { ...osDiskType, note: 'The disk type (SKU), not a storage account. StandardSSD_LRS suits a test; Premium_LRS for production.' };

export const quickStartDefaults: Readonly<Record<string, Readonly<Record<string, QuickStartValue>>>> = {
	azurerm_linux_virtual_machine: linuxVm,
	azurerm_windows_virtual_machine: windowsVm,
	azurerm_linux_virtual_machine_scale_set: { sku: { value: 'Standard_B2s_v2' }, instances: { value: '1' }, admin_username: { value: 'azureuser' }, 'admin_ssh_key.username': { value: 'azureuser' }, 'os_disk.caching': osDiskCaching, 'os_disk.storage_account_type': scaleSetDisk, ...ubuntu },
	azurerm_windows_virtual_machine_scale_set: { sku: { value: 'Standard_B2s_v2' }, instances: { value: '1' }, admin_username: { value: 'azureadmin' }, 'os_disk.caching': osDiskCaching, 'os_disk.storage_account_type': scaleSetDisk, ...windowsServer },
	azurerm_managed_disk: { storage_account_type: { value: 'StandardSSD_LRS', options: [...azureDiskTypes, 'PremiumV2_LRS', 'UltraSSD_LRS'], note: 'The disk type (SKU), not a storage account.' }, create_option: { value: 'Empty' }, disk_size_gb: { value: '32' } },
	azurerm_network_interface: { 'ip_configuration.name': { value: 'internal' }, 'ip_configuration.private_ip_address_allocation': { value: 'Dynamic', options: ['Dynamic', 'Static'] } },
	azurerm_public_ip: { allocation_method: { value: 'Static', options: ['Static', 'Dynamic'] }, sku: { value: 'Standard', options: ['Basic', 'Standard', 'StandardV2'] } },
	azurerm_storage_account: { account_tier: { value: 'Standard', options: ['Standard', 'Premium'] }, account_replication_type: { value: 'LRS', options: ['LRS', 'GRS', 'RAGRS', 'ZRS', 'GZRS', 'RAGZRS'] } },
	azurerm_kubernetes_cluster: { 'default_node_pool.name': { value: 'default' }, 'default_node_pool.vm_size': { value: 'Standard_D2s_v5' }, 'default_node_pool.node_count': { value: '1' }, 'identity.type': { value: 'SystemAssigned' } },
	azurerm_service_plan: { os_type: { value: 'Linux', options: ['Linux', 'Windows', 'WindowsContainer'] }, sku_name: { value: 'B1' } },
	azurerm_key_vault: { sku_name: { value: 'standard', options: ['standard', 'premium'] } },
	azurerm_log_analytics_workspace: { sku: { value: 'PerGB2018' }, retention_in_days: { value: '30' } },
	azurerm_container_registry: { sku: { value: 'Basic', options: ['Basic', 'Standard', 'Premium'] } },
	aws_instance: { instance_type: { value: 't3.micro' } },
	google_compute_instance: { machine_type: { value: 'e2-micro' }, 'boot_disk.initialize_params.image': { value: 'debian-cloud/debian-12' }, 'network_interface.network': { value: 'default' } },
};

export const quickStartValue = (type: string, path: string): QuickStartValue | undefined => quickStartDefaults[type]?.[path.replace(/\[\d*\]/g, '')];

/** Top-level quick-start values for a new resource. */
export function quickStartSettings(type: string): Record<string, string> {
	return Object.fromEntries(Object.entries(quickStartDefaults[type] ?? {}).filter(([path]) => !path.includes('.')).map(([path, item]) => [path, item.value]));
}

/** One field with its quick-start value as default, the provider's list as options and the note in its description. */
export function withQuickStart(attribute: AttrDef, quick: QuickStartValue | undefined): AttrDef {
	if (!quick || attribute.readOnly || attribute.type === 'block') { return attribute; }
	return {
		...attribute,
		...(attribute.default === undefined ? { default: quick.value } : {}),
		...(!attribute.options?.length && quick.options?.length && attribute.type === 'string' ? { options: [...quick.options] } : {}),
		...(quick.note && !attribute.riskGuidance ? { riskGuidance: quick.note } : {}),
	};
}

/** Folds quick-start values into a definition tree (prefix: the path of `attributes`' parent, with a trailing dot). */
export function applyQuickStart(type: string, attributes: AttrDef[], prefix = ''): AttrDef[] {
	if (!quickStartDefaults[type]) { return attributes; }
	return attributes.map(attribute => {
		const next = withQuickStart(attribute, quickStartValue(type, prefix + attribute.name));
		return next.children ? { ...next, children: applyQuickStart(type, next.children, prefix + attribute.name + '.') } : next;
	});
}
