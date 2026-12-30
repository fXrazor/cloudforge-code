import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveSchemaAttributes, liveSchemaBlocks, type HostFormSchema } from './liveSchema.ts';
import { requiredBlockInstances } from './formDefinition.ts';
import { applyQuickStart, quickStartSettings, quickStartValue } from './quickStartDefaults.ts';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';

const VM = 'azurerm_linux_virtual_machine';
const vmSchema: HostFormSchema = {
	kind: 'resource', typeName: VM, providerSource: 'hashicorp/azurerm', providerVersion: '5.16.0', description: '', docsUrl: '', exampleHcl: '', outputs: [],
	attributes: [
		{ name: 'name', path: 'name', access: 'required', valueType: 'string', description: '' },
		{ name: 'size', path: 'size', access: 'required', valueType: 'string', description: '' },
	],
	blocks: [{ name: 'os_disk', path: 'os_disk', description: '', minItems: 1, maxItems: 1, attributes: [
		{ name: 'caching', path: 'os_disk.caching', access: 'required', valueType: 'string', description: 'The Type of Caching which should be used for the Internal OS Disk.' },
		{ name: 'storage_account_type', path: 'os_disk.storage_account_type', access: 'optional', valueType: 'string', description: 'The Type of Storage Account which should back the Internal OS Disk.' },
		{ name: 'name', path: 'os_disk.name', access: 'optional', valueType: 'string', description: '' },
	] }],
};

test('a new VM OS disk starts with a disk type and caching, shown as dropdowns with a note', () => {
	const [osDisk] = liveSchemaBlocks(vmSchema, []);
	assert.equal(osDisk.fields.caching, 'ReadWrite');
	assert.equal(osDisk.fields.storage_account_type, 'StandardSSD_LRS');
	assert.equal(osDisk.fields.name, undefined, 'no value for arguments without a quick-start value');
	const type = osDisk.attributes?.find(field => field.name === 'storage_account_type');
	assert.deepEqual(type?.options?.slice().sort(), ['Premium_LRS', 'Premium_ZRS', 'StandardSSD_LRS', 'StandardSSD_ZRS', 'Standard_LRS']);
	assert.match(type?.riskGuidance ?? '', /not a storage account/);
	assert.match(type?.riskGuidance ?? '', /os_managed_disk_id/);
	const [block] = requiredBlockInstances([osDisk], () => 'id');
	assert.deepEqual(block.values, { caching: 'ReadWrite', storage_account_type: 'StandardSSD_LRS' });
	assert.equal(liveSchemaAttributes(vmSchema, []).find(field => field.name === 'size')?.default, 'Standard_B2s_v2');
});

test('quick-start values never replace provider options or values that are already set', () => {
	const [field] = applyQuickStart(VM, [{ name: 'size', type: 'string', description: '', default: 'Standard_D2s_v5' }] as AttrDef[]);
	assert.equal(field.default, 'Standard_D2s_v5');
	const [disk] = applyQuickStart('azurerm_managed_disk', [{ name: 'storage_account_type', type: 'string', description: '', options: ['Standard_LRS'] }] as AttrDef[]);
	assert.deepEqual(disk.options, ['Standard_LRS']);
	assert.equal(disk.default, 'StandardSSD_LRS');
	assert.equal(quickStartValue(VM, 'os_disk[0].caching')?.value, 'ReadWrite');
	assert.deepEqual(quickStartSettings('azurerm_storage_account'), { account_tier: 'Standard', account_replication_type: 'LRS' });
	assert.equal(quickStartSettings('azurerm_unknown_thing').constructor, Object);
	assert.deepEqual(Object.keys(quickStartSettings(VM)).sort(), ['admin_username', 'size'], 'nested paths are block values, not settings');
});
