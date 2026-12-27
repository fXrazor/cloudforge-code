/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Which fields can point at an existing cloud resource, how the listed resources are shown, and the
 * data source a chosen one becomes. A chosen resource is written as
 * `data "azurerm_managed_disk" "x" { name = "...", resource_group_name = "..." }` and the field
 * references `data.azurerm_managed_disk.x.id`, so Terraform reads it at plan time and never manages it.
 */
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import type { Architecture, Resource } from './model.ts';
import type { ResourceRefBinding } from './fieldBindings.ts';
import type { OfferingRow } from './liveOfferings.ts';
import { resourceDefinition } from './fixture.ts';
import { identityPort } from './identityPorts.ts';
import { normalizeAzureLocation } from './azureVmOfferings.ts';
import { AZURE_EXISTING_RESOURCE_KINDS, type AzureExistingResourceInfo, type AzureExistingResourcesPayload } from '../../src/canvas/existingCloudResources.ts';

export interface ExistingCloudKind { readonly terraformType: string; readonly armType: string; readonly noun: string; readonly attribute: string }

/**
 * The kinds of existing resource a field can take, from its reference types (`os_managed_disk_id` → managed disk).
 * A field that accepts several types, such as a role assignment's scope, returns each one that can be listed.
 */
export function existingCloudKinds(resource: Resource, definition: AttrDef | undefined): readonly ExistingCloudKind[] {
	if (!definition || definition.type !== 'string' || definition.readOnly || definition.sensitive || resource.blockKind === 'data') { return []; }
	const owner = resourceDefinition(resource).type;
	if (!owner.startsWith('azurerm_')) { return []; }
	const attributes = identityPort(owner, definition.name)?.attributes;
	return (definition.refTypes ?? []).filter(type => AZURE_EXISTING_RESOURCE_KINDS[type]).flatMap(terraformType => {
		const attribute = attributes?.[terraformType] ?? definition.refAttr ?? (/_name$/.test(definition.name) ? 'name' : 'id');
		// `identity[0].principal_id` is the identity inside another resource. "Use an existing container registry"
		// under Principal ID made no sense, so only a resource that is the value itself is offered.
		return attribute.includes('[') ? [] : [{ terraformType, ...AZURE_EXISTING_RESOURCE_KINDS[terraformType], attribute }];
	});
}

/** Rows for the picker: attached disks and resources in another region are shown but marked. */
export function existingCloudRows(resources: readonly AzureExistingResourceInfo[], kind: ExistingCloudKind, ownerRegion: string): OfferingRow[] {
	const region = normalizeAzureLocation(ownerRegion);
	const disk = kind.terraformType === 'azurerm_managed_disk';
	return resources.map(row => {
		const attachedTo = disk && row.managedBy ? row.managedBy.split('/').pop() : undefined;
		const elsewhere = region && row.location !== region ? row.location : undefined;
		const title = attachedTo ? 'Attached to ' + attachedTo + '. Detach it first, or choose an unattached disk.' : elsewhere ? 'In ' + elsewhere + '; this resource deploys to ' + region + '. Azure only attaches resources in the same region.' : undefined;
		return { value: row.id, restricted: !!title, ...(title ? { title } : {}), badges: disk && !attachedTo ? ['Unattached'] : [], cells: { name: row.name, group: row.resourceGroup, location: row.location, sku: row.sku, state: disk ? attachedTo ? 'Attached to ' + attachedTo : 'Unattached' : row.kind } };
	});
}

export function existingCloudNotice(payload: AzureExistingResourcesPayload | undefined, kind: ExistingCloudKind, field?: string): string {
	const count = payload?.status === 'ok' ? payload.resources.length + ' found' + (payload.truncated ? ' (first 200)' : '') + '. ' : '';
	const how = 'The one you pick is read with a Terraform data source and referenced here; Terraform never changes or deletes it.';
	if (field === 'os_managed_disk_id') {
		return count + how + ' Booting from an existing OS disk: it must already hold an operating system (for example a copy of another VM\'s OS disk). Leave the image, admin username and the OS disk type empty, because the disk brings its own. To add an existing data disk instead, use a Data Disk Attachment resource.';
	}
	return count + how + (kind.terraformType === 'azurerm_managed_disk' ? ' Only unattached disks in the same region can be used.' : '');
}

/** The data source the field's reference points at, when it reads one of `type`. */
export function existingDataResource(architecture: Architecture, binding: ResourceRefBinding | undefined, type: string): Resource | undefined {
	const target = architecture.resources.find(item => item.id === binding?.refs[0]?.resourceId);
	return target?.blockKind === 'data' && resourceDefinition(target).type === type ? target : undefined;
}

/** A data source already on the board for this cloud resource, so picking it twice adds it once. */
export function findExistingDataSource(architecture: Architecture, type: string, row: Pick<AzureExistingResourceInfo, 'name' | 'resourceGroup'>): Resource | undefined {
	return architecture.resources.find(item => item.blockKind === 'data' && resourceDefinition(item).type === type
		&& item.settings.name === row.name && item.settings.resource_group_name?.toLowerCase() === row.resourceGroup.toLowerCase());
}

/** Settings of the new data source. */
export const existingDataSettings = (row: Pick<AzureExistingResourceInfo, 'name' | 'resourceGroup'>): Record<string, string> => ({ name: row.name, resource_group_name: row.resourceGroup });

/** A Terraform label for the data source, from the cloud name. */
export const existingDataLabel = (name: string): string => { const label = name.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, ''); return /^[a-z_]/.test(label) ? label : 'existing_' + label; };

const imageSettings = ['admin_username', 'admin_password', 'source_image_id', 'computer_name', 'custom_data', 'provision_vm_agent', 'patch_mode', 'patch_assessment_mode', 'reboot_setting'];

/**
 * Booting a VM from an existing OS disk (os_managed_disk_id): the provider refuses an image, the OS
 * profile and the OS disk type next to it, so the values the form started with are taken out.
 * Returns undefined when nothing needs to change.
 */
export function existingOsDiskPatch(resource: Resource): Pick<Resource, 'settings' | 'blocks'> | undefined {
	if (!/^azurerm_(linux|windows)_virtual_machine$/.test(resourceDefinition(resource).type)) { return undefined; }
	const settings = Object.fromEntries(Object.entries(resource.settings).filter(([name]) => !imageSettings.includes(name)));
	const blocks = resource.blocks.filter(block => !['source_image_reference', 'admin_ssh_key', 'plan'].includes(block.type)).map(block => block.type === 'os_disk'
		? { ...block, values: Object.fromEntries(Object.entries(block.values).filter(([name]) => !['storage_account_type', 'name', 'disk_size_gb'].includes(name))), blocks: block.blocks.filter(child => child.type !== 'diff_disk_settings') }
		: block);
	const changed = Object.keys(settings).length !== Object.keys(resource.settings).length || blocks.length !== resource.blocks.length || blocks.some((block, index) => block !== resource.blocks[index] && JSON.stringify(block) !== JSON.stringify(resource.blocks[index]));
	return changed ? { settings, blocks } : undefined;
}
