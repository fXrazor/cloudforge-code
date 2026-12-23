import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleArchitecture } from './fixture.ts';
import { createHistory, historyReducer, type Architecture, type Resource } from './model.ts';
import { inheritedReference, resourceDimensions } from './resourceHierarchy.ts';

function withSecondGroup(): Architecture {
	const architecture = sampleArchitecture();
	const group = architecture.resources.find(item => item.id === 'resource-group')!;
	const second: Resource = { ...structuredClone(group), id: 'rg-b', name: 'rg-shared', settings: { ...group.settings, name: 'rg-shared' }, positions: { visual: { x: 1400, y: 30 }, technical: { x: 1400, y: 30 } }, containerSize: { width: 600, height: 400 } };
	return { ...architecture, resources: [...architecture.resources, second] };
}
const inside = (architecture: Architecture, childId: string, containerId: string) => {
	const child = architecture.resources.find(item => item.id === childId)!; const box = architecture.resources.find(item => item.id === containerId)!;
	const size = resourceDimensions(architecture, box, 'visual');
	const at = child.positions.visual;
	return at.x >= box.positions.visual.x && at.y >= box.positions.visual.y && at.x <= box.positions.visual.x + size.width && at.y <= box.positions.visual.y + size.height;
};

test('picking another resource group moves the resource into it and inherits the reference', () => {
	let history = createHistory(withSecondGroup());
	history = historyReducer(history, { type: 'bindResourceRef', id: 'storage', target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'rg-b', attribute: 'name' }] });
	const storage = history.present.resources.find(item => item.id === 'storage')!;
	assert.equal(storage.parentId, 'rg-b');
	assert.equal(storage.resourceRefs?.['["setting","resource_group_name"]'], undefined);
	assert.ok(!storage.inheritanceOverrides?.includes('resource_group_name'));
	assert.ok(inside(history.present, 'storage', 'rg-b'));
	// One undo step puts it back where it was.
	history = historyReducer(history, { type: 'undo' });
	const back = history.present.resources.find(item => item.id === 'storage')!;
	assert.equal(back.parentId, 'resource-group');
	assert.deepEqual(back.positions.visual, { x: 845, y: 510 });
});

test('a container moves with everything inside it', () => {
	let history = createHistory(withSecondGroup());
	const before = history.present.resources.find(item => item.id === 'vm')!.positions.visual;
	const vnetBefore = history.present.resources.find(item => item.id === 'network')!.positions.visual;
	history = historyReducer(history, { type: 'bindResourceRef', id: 'network', target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'rg-b', attribute: 'name' }] });
	const vnet = history.present.resources.find(item => item.id === 'network')!; const vm = history.present.resources.find(item => item.id === 'vm')!;
	assert.equal(vnet.parentId, 'rg-b');
	assert.equal(vm.parentId, 'subnet');
	assert.deepEqual({ x: vm.positions.visual.x - before.x, y: vm.positions.visual.y - before.y }, { x: vnet.positions.visual.x - vnetBefore.x, y: vnet.positions.visual.y - vnetBefore.y });
	assert.ok(inside(history.present, 'vm', 'rg-b'));
});

test('typing the name of a resource group on the canvas moves the drawing there', () => {
	let history = createHistory(withSecondGroup());
	history = historyReducer(history, { type: 'useInheritance', id: 'storage', target: { kind: 'setting', name: 'resource_group_name' }, enabled: false });
	const storage = history.present.resources.find(item => item.id === 'storage')!;
	history = historyReducer(history, { type: 'update', id: 'storage', patch: { settings: { ...storage.settings, resource_group_name: 'rg-shared' } } });
	const moved = history.present.resources.find(item => item.id === 'storage')!;
	assert.equal(moved.visualParentId, 'rg-b');
	assert.equal(moved.settings.resource_group_name, 'rg-shared');
	assert.ok(inside(history.present, 'storage', 'rg-b'));
});

test('two resources moved into the same group do not overlap', () => {
	let history = createHistory(withSecondGroup());
	for (const id of ['storage', 'monitor']) { history = historyReducer(history, { type: 'bindResourceRef', id, target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'rg-b', attribute: 'name' }] }); }
	const [a, b] = ['storage', 'monitor'].map(id => history.present.resources.find(item => item.id === id)!.positions.visual);
	assert.ok(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 100);
});

test('a reference to something that is not a container changes nothing on the canvas', () => {
	let history = createHistory(withSecondGroup());
	const before = history.present.resources.find(item => item.id === 'storage')!.positions.visual;
	history = historyReducer(history, { type: 'bindResourceRef', id: 'storage', target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'cluster', attribute: 'name' }] });
	const after = history.present.resources.find(item => item.id === 'storage')!;
	assert.deepEqual(after.positions.visual, before);
});

test('catalogue resources that hold their resource group as a reference move too, and take the new group from it', () => {
	const base = withSecondGroup();
	const vault: Resource = { id: 'kv', kind: 'generic', provider: 'azure', name: 'kv-platform', region: 'uksouth', catalogue: { type: 'azurerm_redis_cache', label: 'Redis cache', service: 'Redis', category: 'Security', icon: 'catalog-icons/azure/azure-key-vaults.svg', fields: [{ name: 'resource_group_name', type: 'string', required: true }] }, settings: { resource_group_name: '' }, resourceRefs: { '["setting","resource_group_name"]': { refs: [{ resourceId: 'resource-group', attribute: 'name' }] } }, blocks: [], parentId: 'resource-group', positions: { visual: { x: 600, y: 900 }, technical: { x: 600, y: 900 } } };
	let history = createHistory({ ...base, resources: [...base.resources, vault] });
	history = historyReducer(history, { type: 'bindResourceRef', id: 'kv', target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'rg-b', attribute: 'name' }] });
	const moved = history.present.resources.find(item => item.id === 'kv')!;
	assert.equal(moved.parentId, 'rg-b');
	assert.equal(moved.resourceRefs?.['["setting","resource_group_name"]'], undefined);
	assert.equal(inheritedReference(history.present, moved, ['resource_group_name'])?.source.id, 'rg-b');
	assert.ok(inside(history.present, 'kv', 'rg-b'));
});

test('a resource drawn outside every container stays where it was put', () => {
	let history = createHistory(withSecondGroup());
	history = historyReducer(history, { type: 'placeResource', id: 'storage', parentId: undefined, mode: 'visual', positions: { storage: { x: 2400, y: 900 } } });
	history = historyReducer(history, { type: 'bindResourceRef', id: 'storage', target: { kind: 'setting', name: 'resource_group_name' }, refs: [{ resourceId: 'rg-b', attribute: 'name' }] });
	const storage = history.present.resources.find(item => item.id === 'storage')!;
	assert.deepEqual([storage.parentId, storage.visualParentId, storage.positions.visual], ['rg-b', null, { x: 2400, y: 900 }]);
});
