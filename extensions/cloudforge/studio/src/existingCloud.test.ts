import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Architecture, Resource } from './model.ts';
import { existingCloudKinds, existingCloudNotice, existingOsDiskPatch, existingCloudRows, existingDataLabel, existingDataResource, existingDataSettings, findExistingDataSource } from './existingCloud.ts';
import { identityField } from './identityPorts.ts';
import { withInferredReferenceTypes } from './referenceInference.ts';

const existingCloudKind = (...args: Parameters<typeof existingCloudKinds>) => existingCloudKinds(...args)[0];
const vm = { id: 'vm', kind: 'generic', provider: 'azure', name: 'vm', region: 'UK South', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, catalogue: { type: 'azurerm_linux_virtual_machine', label: 'VM', service: 'Compute', category: 'Compute', icon: '', fields: [] } } as unknown as Resource;
const disk = (overrides: Partial<Resource>) => ({ ...vm, id: 'd', blockKind: 'data', settings: { name: 'osdisk1', resource_group_name: 'rg-test' }, catalogue: { ...vm.catalogue!, type: 'azurerm_managed_disk' }, ...overrides }) as Resource;

test('fields that hold an Azure resource ID offer existing resources, written as a data source reference', () => {
	const os = withInferredReferenceTypes('azurerm_linux_virtual_machine', { name: 'os_managed_disk_id', type: 'string', description: '' });
	assert.deepEqual(os?.refTypes, ['azurerm_managed_disk']);
	const kind = existingCloudKind(vm, os);
	assert.equal(kind?.armType, 'Microsoft.Compute/disks');
	assert.equal(kind?.attribute, 'id');
	const account = withInferredReferenceTypes('azurerm_storage_container', { name: 'storage_account_name', type: 'string', description: '' });
	assert.equal(existingCloudKind({ ...vm, catalogue: { ...vm.catalogue!, type: 'azurerm_storage_container' } } as Resource, account)?.attribute, 'name');
	assert.equal(existingCloudKind(vm, { name: 'size', type: 'string', description: '' }), undefined);
	assert.equal(existingCloudKind(disk({}), os), undefined, 'not on data sources themselves');
	assert.equal(existingCloudKind({ ...vm, catalogue: { ...vm.catalogue!, type: 'aws_instance' } } as Resource, os), undefined);
});

test('attached disks and other regions are marked; picking twice reuses one data source', () => {
	const kind = existingCloudKind(vm, withInferredReferenceTypes('azurerm_linux_virtual_machine', { name: 'os_managed_disk_id', type: 'string', description: '' }))!;
	const rows = existingCloudRows([
		{ id: '/subscriptions/1/resourceGroups/rg-test/providers/Microsoft.Compute/disks/osdisk1', name: 'osdisk1', resourceGroup: 'rg-test', location: 'uksouth' },
		{ id: '/x/disks/used', name: 'used', resourceGroup: 'rg-test', location: 'uksouth', managedBy: '/subscriptions/1/resourceGroups/rg-test/providers/Microsoft.Compute/virtualMachines/vm-old' },
		{ id: '/x/disks/far', name: 'far', resourceGroup: 'rg-test', location: 'eastus' },
	], kind, 'UK South');
	assert.equal(rows[0].restricted, false);
	assert.deepEqual(rows[0].badges, ['Unattached']);
	assert.match(rows[1].title ?? '', /Attached to vm-old/);
	assert.match(rows[2].title ?? '', /eastus/);
	assert.match(existingCloudNotice(undefined, kind, 'os_managed_disk_id'), /must already hold an operating system/);
	const existing = disk({});
	const architecture = { resources: [vm, existing] } as unknown as Architecture;
	assert.equal(findExistingDataSource(architecture, 'azurerm_managed_disk', { name: 'osdisk1', resourceGroup: 'RG-TEST' })?.id, 'd');
	assert.equal(findExistingDataSource(architecture, 'azurerm_managed_disk', { name: 'other', resourceGroup: 'rg-test' }), undefined);
	assert.equal(existingDataResource(architecture, { refs: [{ resourceId: 'd', attribute: 'id' }] }, 'azurerm_managed_disk')?.id, 'd');
	assert.deepEqual(existingDataSettings({ name: 'osdisk1', resourceGroup: 'rg-test' }), { name: 'osdisk1', resource_group_name: 'rg-test' });
	assert.equal(existingDataLabel('OS-Disk.1'), 'os_disk_1');
	assert.equal(existingDataLabel('1disk'), 'existing_1disk');
});

test('booting from an existing OS disk takes out the image, OS profile and disk type the form started with', () => {
	const withImage = { ...vm, settings: { size: 'Standard_B2s', admin_username: 'azureuser' }, blocks: [
		{ id: 'o', type: 'os_disk', values: { caching: 'ReadWrite', storage_account_type: 'StandardSSD_LRS' }, blocks: [] },
		{ id: 'i', type: 'source_image_reference', values: { publisher: 'Canonical' }, blocks: [] },
		{ id: 'k', type: 'admin_ssh_key', values: { username: 'azureuser' }, blocks: [] },
	] } as Resource;
	const patch = existingOsDiskPatch(withImage);
	assert.deepEqual(patch?.settings, { size: 'Standard_B2s' });
	assert.deepEqual(patch?.blocks.map(block => [block.type, block.values]), [['os_disk', { caching: 'ReadWrite' }]]);
	assert.equal(existingOsDiskPatch({ ...withImage, ...patch } as Resource), undefined);
	assert.equal(existingOsDiskPatch({ ...withImage, catalogue: { ...vm.catalogue!, type: 'azurerm_managed_disk' } } as Resource), undefined);
});

test('a Google project argument references only a project id, including on resources the catalogue did not curate', () => {
	const project = withInferredReferenceTypes('google_database_migration_service_connection_profile', { name: 'project', type: 'string', description: '' });
	assert.deepEqual(project?.refTypes, ['google_project']);
	assert.equal(project?.refAttr, 'project_id');
	assert.equal(project?.refInferred, true);
	const projectId = withInferredReferenceTypes('google_project_iam_member', { name: 'project_id', type: 'string', description: '' });
	assert.deepEqual(projectId?.refTypes, ['google_project']);
	assert.equal(projectId?.refAttr, 'project_id');
	const own = withInferredReferenceTypes('google_project', { name: 'project_id', type: 'string', description: '' });
	assert.equal(own?.refTypes, undefined, 'the project id being created is not a reference to another project');
	const azure = withInferredReferenceTypes('azurerm_linux_virtual_machine', { name: 'project', type: 'string', description: '' });
	assert.equal(azure?.refTypes, undefined);
	const kept = withInferredReferenceTypes('google_compute_network', { name: 'project', type: 'string', description: '', refTypes: ['google_folder'] });
	assert.deepEqual(kept?.refTypes, ['google_folder']);
});

test('provider-form name fields reference the target name, not its id', () => {
	const group = withInferredReferenceTypes('azurerm_subnet', { name: 'resource_group_name', type: 'string', description: '', refTypes: ['azurerm_resource_group'] });
	assert.equal(group?.refAttr, 'name');
	const network = withInferredReferenceTypes('azurerm_subnet', { name: 'virtual_network_name', type: 'string', description: '', refTypes: ['azurerm_virtual_network'] });
	assert.equal(network?.refAttr, 'name');
	const subnet = withInferredReferenceTypes('azurerm_network_interface', { name: 'subnet_id', type: 'string', description: '', refTypes: ['azurerm_subnet'] });
	assert.equal(subnet?.refAttr, undefined);
});

test('a role assignment offers identities as the principal and asks which resource the scope is', () => {
	const role = { ...vm, catalogue: { ...vm.catalogue!, type: 'azurerm_role_assignment' } } as Resource;
	const field = (name: string) => identityField('azurerm_role_assignment', name, { name, type: 'string', description: '' });
	assert.deepEqual(existingCloudKinds(role, field('principal_id')).map(kind => [kind.terraformType, kind.attribute]), [['azurerm_user_assigned_identity', 'principal_id']]);
	const scopes = existingCloudKinds(role, field('scope'));
	assert.ok(scopes.length > 1);
	assert.ok(scopes.some(kind => kind.terraformType === 'azurerm_key_vault') && scopes.every(kind => kind.attribute === 'id'));
});
