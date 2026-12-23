/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardProblems, pathPoints } from './boardQuality.ts';
import { boundsToFit } from './fitCanvas.ts';
import { elementEndpoint } from './connectionEndpoints.ts';
import type { Architecture, BoardItem, DesignConnection } from './model.ts';
import { projectGraphSnapshotToArchitecture } from './serviceAdapter.ts';

const node = (type: string, name: string) => ({ id: `${type}.${name}`, kind: 'resource' as const, resourceType: type, name, label: name, hasSource: true, sourceFile: 'main.tf' });
const uses = (from: string, ...to: string[]) => to.map(target => ({ fromId: from, toId: target, kind: 'reference' as const }));
const RG = 'azurerm_resource_group.'; const NSG = 'azurerm_network_security_group.'; const VNET = 'azurerm_virtual_network.';
const snapshot = (nodes: ReturnType<typeof node>[], edges: ReturnType<typeof uses>) => ({ workspaceId: 'w', architectureId: 'a', architectureName: 'A', sourceRevision: '1'.repeat(64), status: 'complete' as const, nodes, edges, diagnostics: [] });
const point = (x: number, y: number) => ({ visual: { x, y }, technical: { x, y } });

/** Two resource groups side by side, the left one full to the right edge and with room below. */
function twoGroups(): Architecture {
	const { architecture } = projectGraphSnapshotToArchitecture(snapshot([node('azurerm_resource_group', 'left'), node('azurerm_resource_group', 'right'), node('azurerm_network_security_group', 'a'), node('azurerm_network_security_group', 'b')], [...uses(NSG + 'a', RG + 'left'), ...uses(NSG + 'b', RG + 'right')]));
	const at: Record<string, [number, number]> = { [RG + 'left']: [0, 0], [RG + 'right']: [360, 0], [NSG + 'a']: [230, 90], [NSG + 'b']: [500, 90] };
	return { ...architecture, layoutOrigin: 'user', resources: architecture.resources.map(resource => ({ ...resource, positions: point(...at[resource.id]), ...(resource.id.startsWith(RG) ? { containerSize: { width: 330, height: 420 } } : {}) })) };
}
const line = (id: string, source: string, target: string, look: Partial<DesignConnection> = {}): DesignConnection => ({ id, source: elementEndpoint(source), target: elementEndpoint(target), ...look } as DesignConnection);
const note = (id: string, x: number, y: number): BoardItem => ({ id, kind: 'note', text: id, width: 120, height: 80, positions: point(x, y), members: [] });

test('a tidy board has no problems, and each kind of problem is found', () => {
	const board = twoGroups();
	assert.deepEqual(boardProblems(board), []);
	const moved = (id: string, x: number, y: number): Architecture => ({ ...board, resources: board.resources.map(resource => resource.id === id ? { ...resource, positions: point(x, y) } : resource) });
	assert.deepEqual(boardProblems(moved(RG + 'right', 300, 0)).filter(problem => problem.kind === 'overlap'), [{ kind: 'overlap', id: RG + 'left', with: RG + 'right' }]);
	assert.deepEqual(boardProblems(moved(NSG + 'a', -120, 90)).map(problem => problem.kind), ['outside']);
	assert.deepEqual(boardProblems(moved(NSG + 'a', 130, 10)).map(problem => problem.kind), ['title']);
});

test('a note may lie in a box, but not across its border or on an icon', () => {
	const board = twoGroups();
	assert.deepEqual(boardProblems({ ...board, items: [note('n', 40, 250)] }), []);
	assert.deepEqual(boardProblems({ ...board, items: [note('n', 230, 250)] }).map(problem => problem.with), [RG + 'left']);
	assert.deepEqual(boardProblems({ ...board, items: [note('n', 200, 100)] }).map(problem => problem.with), [NSG + 'a']);
	assert.deepEqual(boardProblems({ ...board, items: [note('n', 20, 250), note('m', 60, 280)] }).map(problem => problem.with), ['m']);
});

test('a drawn line that runs through something else is found; lines from the code are left alone', () => {
	const board = twoGroups();
	const third = { ...board.resources.find(resource => resource.id === NSG + 'b')!, id: 'far', name: 'far', parentId: undefined, visualParentId: null, positions: point(900, 90) };
	const wide: Architecture = { ...board, resources: [...board.resources, third] };
	const crossed = boardProblems({ ...wide, connections: [line('l', NSG + 'a', 'far')] });
	assert.deepEqual(crossed.map(problem => [problem.kind, problem.id]).sort(), [['crossed', NSG + 'b'], ['crossed', RG + 'right']]);
	assert.deepEqual(boardProblems({ ...wide, connections: [line('l', NSG + 'a', 'far', { origin: { kind: 'service', edgeKind: 'reference' } })] }), []);
	assert.deepEqual(boardProblems({ ...board, connections: [line('l', NSG + 'a', NSG + 'b')] }), []);
});

test('points along a path follow its lines and curves', () => {
	assert.deepEqual(pathPoints('M0,0 L24,0', 12), [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 24, y: 0 }]);
	const curve = pathPoints('M0,0 C50,0 50,100 100,100');
	assert.deepEqual(curve.at(-1), { x: 100, y: 100 });
	assert.ok(curve.some(({ x, y }) => Math.abs(x - 50) < 5 && Math.abs(y - 50) < 5));
});

test('what an agent or the code adds takes a free place in its box, and nothing already there moves', () => {
	const board = twoGroups();
	const nodes = [node('azurerm_resource_group', 'left'), node('azurerm_resource_group', 'right'), node('azurerm_network_security_group', 'a'), node('azurerm_network_security_group', 'b')];
	const edges = [...uses(NSG + 'a', RG + 'left'), ...uses(NSG + 'b', RG + 'right')];
	const add = (more: ReturnType<typeof node>[], links: ReturnType<typeof uses>) => projectGraphSnapshotToArchitecture({ ...snapshot([...nodes, ...more], [...edges, ...links]), sourceRevision: '2'.repeat(64) }, { previousArchitecture: board }).architecture;

	const one = add([node('azurerm_network_security_group', 'new')], uses(NSG + 'new', RG + 'left'));
	assert.deepEqual(boardProblems(one), []);
	for (const before of board.resources) {
		const after = one.resources.find(resource => resource.id === before.id)!;
		assert.deepEqual([after.positions.visual, after.containerSize], [before.positions.visual, before.containerSize], before.id);
	}
	// A whole network does not fit: the group grows down, over empty canvas, and not over the group beside it.
	const net = add([node('azurerm_virtual_network', 'new'), node('azurerm_subnet', 'new')], [...uses(VNET + 'new', RG + 'left'), ...uses('azurerm_subnet.new', VNET + 'new', RG + 'left')]);
	const left = net.resources.find(resource => resource.id === RG + 'left')!;
	assert.ok(left.containerSize!.height > 420);
	assert.deepEqual(net.resources.find(resource => resource.id === RG + 'right')!.positions.visual, { x: 360, y: 0 });
});

test('the view for a new drawing holds all of it, and a small one is not blown up', () => {
	const board = twoGroups();
	const area = boundsToFit({ ...board, items: [note('far', 3000, 40)] })!;
	assert.ok(area.x <= 0 && area.x + area.width >= 3120 && area.y <= 0 && area.y + area.height >= 420);
	assert.ok(boundsToFit({ ...board, resources: board.resources.slice(2, 3) })!.width >= 1000);
	assert.equal(boundsToFit({ ...board, resources: [], items: [] }), undefined);
});
