/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { graphPerformanceArchitecture } from './graphPerformanceFixtures.ts';
import { createForceSimulation } from './technicalGraphForce.ts';
import { downstreamCounts, indexGraphEdges, projectTechnicalGraph, traceNodeFromIndex, type GraphEdge } from './technicalGraph.ts';

function referenceTraceNode(edges: readonly GraphEdge[], id: string) {
	const walk = (forward: boolean) => {
		const seen = new Set<string>(); const used = new Set<string>(); const pending = [id];
		while (pending.length) {
			const current = pending.pop()!;
			for (const edge of edges) {
				const from = forward ? edge.source : edge.target; const to = forward ? edge.target : edge.source;
				if (from === current && to !== id) { used.add(edge.id); if (!seen.has(to)) { seen.add(to); pending.push(to); } }
				else if (from === current) { used.add(edge.id); }
			}
		}
		return { seen, used };
	};
	const down = walk(true); const up = walk(false);
	return { upstream: up.seen, downstream: down.seen, edges: new Set([...up.used, ...down.used]) };
}

function graphEdge(id: string, source: string, target: string, patch: Partial<GraphEdge> = {}): GraphEdge {
	return {
		id, source, target, category: 'reference', ordering: true, confidence: 'configured',
		membership: false, targetPort: '', evidence: [], ...patch,
	};
}

test('performance fixtures are deterministic and cover scoped sparse acyclic graphs', () => {
	const options = { resourceCount: 40, edgesPerResource: 2, scopeCount: 4, topology: 'acyclic' as const };
	const architecture = graphPerformanceArchitecture(options);
	assert.deepEqual(graphPerformanceArchitecture(options), architecture);
	assert.equal(architecture.resources.length, 40);
	assert.equal(architecture.connections.length, 69);
	const snapshot = projectTechnicalGraph(architecture);
	assert.equal(snapshot.nodes.length, 40);
	assert.equal(snapshot.cycles.length, 0);
	assert.ok(snapshot.nodes.filter(node => !node.isScope).every(node => node.scopePath.length === 1));
});

test('performance fixtures can produce cyclic and high-density topologies within graph limits', () => {
	const cyclic = graphPerformanceArchitecture({ resourceCount: 25, edgesPerResource: 1, topology: 'cyclic' });
	const cyclicSnapshot = projectTechnicalGraph(cyclic);
	assert.ok(cyclicSnapshot.cycles.some(cycle => cycle.length > 1));

	const dense = graphPerformanceArchitecture({ resourceCount: 200, edgesPerResource: 50, topology: 'acyclic' });
	assert.equal(dense.connections.length, 8_725);
	assert.ok(dense.connections.length <= 10_000);
	assert.throws(
		() => graphPerformanceArchitecture({ resourceCount: 2_000, edgesPerResource: 6 }),
		{ name: 'RangeError' },
	);
});

test('the supported maximum fixture stays within the 2,000-resource and 10,000-edge limits', () => {
	const architecture = graphPerformanceArchitecture({ resourceCount: 2_000, edgesPerResource: 5, scopeCount: 9 });
	const snapshot = projectTechnicalGraph(architecture);
	assert.equal(snapshot.nodes.length, 2_000);
	assert.equal(snapshot.edges.length, 9_940);
});

test('unscoped performance fixtures expose the high-cardinality force groups', () => {
	const snapshot = projectTechnicalGraph(graphPerformanceArchitecture({ resourceCount: 900, edgesPerResource: 1 }));
	assert.ok(snapshot.nodes.every(node => node.scopePath.length === 0));
	const simulation = createForceSimulation(snapshot.nodes, snapshot.edges);
	assert.equal(new Set(simulation.nodes.map(node => node.group)).size, 900);
});

test('indexed traces and downstream counts match the reference across graph shapes', () => {
	const sparse = projectTechnicalGraph(graphPerformanceArchitecture({ resourceCount: 200, edgesPerResource: 5, scopeCount: 9 }));
	const dense = projectTechnicalGraph(graphPerformanceArchitecture({ resourceCount: 200, edgesPerResource: 50 }));
	const cyclic = projectTechnicalGraph(graphPerformanceArchitecture({ resourceCount: 25, edgesPerResource: 1, topology: 'cyclic' }));
	const maximum = projectTechnicalGraph(graphPerformanceArchitecture({ resourceCount: 2_000, edgesPerResource: 5, scopeCount: 9 }));
	const explicitCycle = [
		graphEdge('a-b', 'a', 'b'),
		graphEdge('a-b-parallel', 'a', 'b'),
		graphEdge('b-c', 'b', 'c'),
		graphEdge('c-a', 'c', 'a'),
		graphEdge('b-self', 'b', 'b'),
		graphEdge('scope-a', 'scope', 'a', { category: 'ownership', ordering: false, membership: true }),
	];
	const reachabilityGraph = [
		graphEdge('a-b', 'a', 'b'),
		graphEdge('b-a', 'b', 'a'),
		graphEdge('a-c', 'a', 'c'),
		graphEdge('b-c', 'b', 'c'),
		graphEdge('c-d', 'c', 'd'),
		graphEdge('d-c', 'd', 'c'),
		graphEdge('d-e', 'd', 'e'),
		graphEdge('b-self', 'b', 'b'),
	];
	assert.deepEqual(
		downstreamCounts(reachabilityGraph, ['a', 'b', 'c', 'd', 'e', 'missing']),
		Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'missing'].map(id => [
			id, referenceTraceNode(reachabilityGraph, id).downstream.size,
		])),
		'strongly connected components and converging paths count each reachable node once',
	);
	const fixtures = [
		{ name: 'sparse', edges: sparse.edges, ids: sparse.nodes.filter(node => !node.isScope).slice(0, 3).map(node => node.id) },
		{ name: 'dense', edges: dense.edges, ids: dense.nodes.slice(0, 3).map(node => node.id) },
		{ name: 'cyclic', edges: cyclic.edges, ids: cyclic.nodes.slice(0, 3).map(node => node.id) },
		{ name: 'maximum', edges: maximum.edges, ids: maximum.nodes.filter(node => !node.isScope).filter((_, index) => index === 0 || index === 995 || index === 1_990).map(node => node.id) },
		{ name: 'self and parallel edges', edges: explicitCycle, ids: ['a', 'b', 'c', 'missing'] },
	];

	for (const fixture of fixtures) {
		const index = indexGraphEdges(fixture.edges);
		for (const id of fixture.ids) {
			assert.deepEqual(traceNodeFromIndex(index, id), referenceTraceNode(fixture.edges, id), `${fixture.name}: ${id}`);
		}
		assert.deepEqual(
			downstreamCounts(fixture.edges, fixture.ids),
			Object.fromEntries(fixture.ids.map(id => [id, referenceTraceNode(fixture.edges, id).downstream.size])),
			`${fixture.name}: downstream counts`,
		);
	}
});
