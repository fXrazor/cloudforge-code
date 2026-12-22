/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * "Use an existing resource from the cloud account": the Studio lists resources of one type from the
 * linked Azure subscription (read-only, through the CloudForge service and Azure CLI) and writes the
 * chosen one as a Terraform data source that the field references. Shared by the extension host
 * (message validation) and the Studio webview (pickers).
 */

/** Terraform type → ARM resource type the service may list. Keep in step with AZURE_EXISTING_RESOURCE_TYPES in cloudforge-backend. */
export const AZURE_EXISTING_RESOURCE_KINDS: Readonly<Record<string, { readonly armType: string; readonly noun: string }>> = {
	azurerm_managed_disk: { armType: 'Microsoft.Compute/disks', noun: 'Managed disk' },
	azurerm_snapshot: { armType: 'Microsoft.Compute/snapshots', noun: 'Snapshot' },
	azurerm_image: { armType: 'Microsoft.Compute/images', noun: 'Image' },
	azurerm_disk_encryption_set: { armType: 'Microsoft.Compute/diskEncryptionSets', noun: 'Disk encryption set' },
	azurerm_storage_account: { armType: 'Microsoft.Storage/storageAccounts', noun: 'Storage account' },
	azurerm_key_vault: { armType: 'Microsoft.KeyVault/vaults', noun: 'Key vault' },
	azurerm_virtual_network: { armType: 'Microsoft.Network/virtualNetworks', noun: 'Virtual network' },
	azurerm_network_security_group: { armType: 'Microsoft.Network/networkSecurityGroups', noun: 'Network security group' },
	azurerm_public_ip: { armType: 'Microsoft.Network/publicIPAddresses', noun: 'Public IP' },
	azurerm_network_interface: { armType: 'Microsoft.Network/networkInterfaces', noun: 'Network interface' },
	azurerm_user_assigned_identity: { armType: 'Microsoft.ManagedIdentity/userAssignedIdentities', noun: 'Managed identity' },
	azurerm_log_analytics_workspace: { armType: 'Microsoft.OperationalInsights/workspaces', noun: 'Log Analytics workspace' },
	azurerm_container_registry: { armType: 'Microsoft.ContainerRegistry/registries', noun: 'Container registry' },
	azurerm_service_plan: { armType: 'Microsoft.Web/serverFarms', noun: 'App Service plan' },
};

export const AZURE_EXISTING_ARM_TYPES: readonly string[] = Object.values(AZURE_EXISTING_RESOURCE_KINDS).map(kind => kind.armType);

export type ExistingResourcesStatus = 'ok' | 'cliMissing' | 'notSignedIn' | 'timedOut' | 'failed' | 'disabled' | 'unavailable' | 'invalidLocation' | 'noSubscription';

export interface AzureExistingResourceInfo {
	readonly id: string;
	readonly name: string;
	readonly resourceGroup: string;
	readonly location: string;
	readonly sku?: string;
	readonly kind?: string;
	/** For disks: the VM the disk is attached to. */
	readonly managedBy?: string;
}

export interface AzureExistingResourcesPayload {
	readonly status: string;
	readonly detail?: string;
	readonly resourceType: string;
	readonly refreshedAt: string;
	readonly resources: readonly AzureExistingResourceInfo[];
	readonly truncated: boolean;
}

/** The allow-listed spelling of an ARM type, or undefined. */
export function knownArmType(value: unknown): string | undefined {
	return typeof value === 'string' ? AZURE_EXISTING_ARM_TYPES.find(type => type.toLowerCase() === value.trim().toLowerCase()) : undefined;
}

const text = (value: unknown, max: number): string | undefined => {
	if (typeof value !== 'string') { return undefined; }
	const trimmed = value.trim();
	return trimmed && trimmed.length <= max && !/[\u0000-\u001f\u007f]/.test(trimmed) ? trimmed : undefined;
};

const STATUSES = new Set(['ok', 'cliMissing', 'notSignedIn', 'timedOut', 'failed', 'disabled', 'unavailable', 'invalidLocation', 'noSubscription']);

/** Validates the service's answer; anything malformed is dropped. */
export function parseAzureExistingResourcesPayload(value: unknown, resourceType: string): AzureExistingResourcesPayload | undefined {
	if (!value || typeof value !== 'object') { return undefined; }
	const record = value as Record<string, unknown>;
	if (typeof record.status !== 'string' || !STATUSES.has(record.status) || !Array.isArray(record.resources)) { return undefined; }
	const resources: AzureExistingResourceInfo[] = [];
	for (const entry of record.resources) {
		if (resources.length >= 200) { break; }
		if (!entry || typeof entry !== 'object') { continue; }
		const row = entry as Record<string, unknown>;
		const id = text(row.id, 512), name = text(row.name, 128), resourceGroup = text(row.resourceGroup, 96), location = text(row.location, 48);
		if (!id || !id.toLowerCase().startsWith('/subscriptions/') || !name || !resourceGroup || !location) { continue; }
		const sku = text(row.sku, 64), kind = text(row.kind, 64), managedBy = text(row.managedBy, 512);
		resources.push({ id, name, resourceGroup, location: location.toLowerCase(), ...(sku ? { sku } : {}), ...(kind ? { kind } : {}), ...(managedBy ? { managedBy } : {}) });
	}
	const detail = text(record.detail, 256);
	return {
		status: record.status, ...(detail ? { detail } : {}), resourceType: knownArmType(record.resourceType) ?? resourceType,
		refreshedAt: text(record.refreshedAt, 64) ?? new Date().toISOString(), resources, truncated: record.truncated === true || record.resources.length > 200,
	};
}
