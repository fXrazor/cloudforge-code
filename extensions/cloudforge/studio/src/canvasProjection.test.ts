/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasNodeCache, designCanvasNodes, keepMeasured } from './canvasProjection.ts';
import { legacyDesignCanvasNodes, legacyVisualAncestors, legacyVisualDescendants } from './canvasProjectionLegacy.test-support.ts';
import { estateArchitecture } from './estateFixture.ts';
import { largeEstateArchitecture } from './largeEstateFixture.ts';
import { hubSpokeArchitecture } from './graphFixtures.ts';
import { sampleArchitecture } from './fixture.ts';
import { readFileSync } from 'node:fs';
import { connectedCopyPosition, freeDrawingSpot } from './canvasOperations.ts';
import { fitResourceContainers, visualAncestors, visualDescendants } from './resourceHierarchy.ts';
import { fieldExpression } from './fieldBindings.ts';
import { infrastructureRelationships } from './infrastructureRelationships.ts';
import type { Architecture } from './model.ts';
import type { CanvasNode } from './ResourceNode.tsx';
import { catalogueEstimate, resourceIdentity } from './resourceIdentity.ts';

function shape(node: CanvasNode) {
	const base = { id: node.id, type: node.type, parentId: node.parentId, position: node.position, style: node.style, selected: node.selected, draggable: node.draggable, zIndex: node.zIndex, ariaLabel: node.ariaLabel };
	if (node.type === 'board') { return { ...base, item: node.data.item }; }
	return { ...base, resource: node.data.resource, origin: node.data.origin, childCount: node.data.childCount, dependencies: node.data.dependencies, findings: node.data.findings.map(item => item.id) };
}
function equivalent(architecture: Architecture, selected: string[]) {
	for (const mode of ['visual', 'technical'] as const) {
		assert.deepEqual(designCanvasNodes(architecture, mode, selected).map(shape), legacyDesignCanvasNodes(architecture, mode, selected).map(shape), mode);
	}
}
const samples: [string, () => Architecture][] = [
	['sample', sampleArchitecture], ['hub-spoke', hubSpokeArchitecture], ['estate', estateArchitecture],
	['nested estate', () => fitResourceContainers(largeEstateArchitecture(1))], ['two nested estates', () => fitResourceContainers(largeEstateArchitecture(2))],
];
test('a catalogue estimate matches only the resource with that address', () => {
	const architecture = sampleArchitecture();
	const resource = architecture.resources[0];
	const other = architecture.resources.find(item => item.id !== resource.id)!;
	const costs = new Map([[resourceIdentity(resource), '£3.65/mo'], ['other.missing', '£1.00/mo']]);
	assert.equal(catalogueEstimate(costs, resource), '£3.65/mo');
	assert.equal(catalogueEstimate(costs, other), undefined);
	assert.equal(catalogueEstimate(undefined, resource), undefined);
});

for (const [name, build] of samples) {
	test('the projection matches the previous canvas nodes: ' + name, () => {
		const architecture = build();
		equivalent(architecture, []);
		equivalent(architecture, architecture.resources.slice(0, 3).map(item => item.id));
	});
}

test('resource nodes carry precomputed counts and bound expressions instead of the whole model', () => {
	const architecture = estateArchitecture();
	const relationships = infrastructureRelationships(architecture);
	for (const node of designCanvasNodes(architecture, 'technical', [])) {
		if (node.type !== 'resource') { continue; }
		const id = node.data.resource.id;
		assert.equal(node.data.incomingCount, new Set(relationships.filter(link => link.target === id).map(link => link.source)).size);
		assert.equal(node.data.outgoingCount, new Set(relationships.filter(link => link.source === id).map(link => link.target)).size);
		assert.equal(node.data.boundRegion, fieldExpression(node.data.resource, { kind: 'region' }, architecture.variables, architecture));
		assert.ok(!('architecture' in node.data) && !('relationships' in node.data));
	}
});

test('an edit to one resource leaves the other node objects untouched', () => {
	const architecture = fitResourceContainers(largeEstateArchitecture(2));
	const cache = new CanvasNodeCache();
	const first = designCanvasNodes(architecture, 'visual', [], { cache }); cache.remember(first);
	const target = architecture.resources.find(item => item.kind !== 'group' && !item.parentId)!;
	const moved = { ...architecture, resources: architecture.resources.map(item => item === target ? { ...item, positions: { ...item.positions, visual: { x: item.positions.visual.x + 40, y: item.positions.visual.y } } } : item) };
	const second = designCanvasNodes(moved, 'visual', [], { cache });
	const changed = second.filter((node, index) => node !== first[index]).map(node => node.id);
	assert.deepEqual(changed, [target.id]);
	const reselected = designCanvasNodes(moved, 'visual', [target.id], { cache });
	assert.equal(reselected.filter((node, index) => node !== second[index]).length, 1);
});

test('the hierarchy index answers like a full scan', () => {
	for (const architecture of [largeEstateArchitecture(2), estateArchitecture(), hubSpokeArchitecture()]) {
		for (const resource of architecture.resources) {
			assert.deepEqual(visualAncestors(architecture, resource), legacyVisualAncestors(architecture, resource));
			assert.deepEqual(visualDescendants(architecture, resource.id), legacyVisualDescendants(architecture, resource.id));
		}
	}
});

test('an edited node keeps its measured size, so controls anchored to it stay mounted', () => {
	const [node] = designCanvasNodes(sampleArchitecture(), 'visual', []);
	const live = { ...node, measured: { width: 120, height: 80 } } as CanvasNode;
	assert.deepEqual(keepMeasured({ ...node, ariaLabel: 'edited' } as CanvasNode, live).measured, live.measured);
	assert.equal(keepMeasured(node, undefined), node);
	assert.deepEqual(keepMeasured({ ...node, style: { width: 999, height: 500 } } as CanvasNode, live).measured, { width: 999, height: 500 }, 'a resized node has its new size at once, so it does not flicker');
	assert.equal(keepMeasured({ ...node, style: undefined } as CanvasNode, { ...live, style: { width: 1, height: 1 } } as CanvasNode).measured, node.measured, 'without a size of its own it is measured again');
});

test('a + copy lands beside a copy that is already there, not on top of it', () => {
	const note = (id: string, x: number, y: number) => ({ id, kind: 'note' as const, text: id, positions: { visual: { x, y }, technical: { x, y } }, width: 200, height: 100, members: [] });
	const source = note('source', 0, 0);
	const first = connectedCopyPosition(source, 'right', 'visual', [source]);
	assert.deepEqual(first, { x: 272, y: 0 });
	const second = connectedCopyPosition(source, 'right', 'visual', [source, note('one', first.x, first.y)]);
	assert.deepEqual(second, { x: 272, y: 124 });
	assert.deepEqual(connectedCopyPosition(source, 'right', 'visual', [source, note('one', 272, 0), note('two', 272, 124)]), { x: 272, y: 248 });
	assert.deepEqual(connectedCopyPosition(source, 'down', 'visual', [source, note('one', 0, 172)]), { x: 224, y: 172 });
	assert.deepEqual(freeDrawingSpot([{ ...note('frame', -50, -50), kind: 'frame', width: 900, height: 900 }], { x: 0, y: 0 }, source, 'x', 'visual'), { x: 0, y: 0 }, 'a frame is not in the way');
});

test('controls that grow or shrink on hover are placed with translate, so scale does not move them', () => {
	const source = readFileSync(new URL('./SelectionResizeHandle.tsx', import.meta.url), 'utf8');
	assert.doesNotMatch(source, /style=\{\{ transform: `translate/);
});
