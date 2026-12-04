/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import os from 'node:os';
import { architectureDiagnostics } from './diagnostics.ts';
import { largeEstateArchitecture } from './largeEstateFixture.ts';
import { infrastructureRelationships } from './infrastructureRelationships.ts';
import { graphPerformanceArchitecture } from './graphPerformanceFixtures.ts';
import { layoutTechnicalGraph } from './technicalGraphLayout.ts';
import { downstreamCounts, indexGraphEdges, projectTechnicalGraph, traceNode, traceNodeFromIndex } from './technicalGraph.ts';
import { createForceSimulation, settleForce } from './technicalGraphForce.ts';

const repetitions = 30;
const warmups = 3;
const percentile = (values: number[], fraction: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
function measure(name: string, fixture: Record<string, number>, action: () => unknown) {
	action();
	const samplesMs = Array.from({ length: repetitions }, () => {
		const started = performance.now();
		action();
		return Number((performance.now() - started).toFixed(2));
	});
	console.log(JSON.stringify({
		name, fixture, repetitions, samplesMs,
		p50Ms: percentile(samplesMs, 0.5), p95Ms: percentile(samplesMs, 0.95),
	}));
}

console.log(JSON.stringify({
	event: 'graph-performance-baseline',
	runtime: process.version,
	platform: `${os.platform()} ${os.release()} ${os.arch()}`,
	cpu: os.cpus()[0]?.model,
	cpuCount: os.cpus().length,
	totalMemoryBytes: os.totalmem(),
}));

for (const resourceCount of [200, 1_000, 2_000]) {
	const options = { resourceCount, edgesPerResource: 5, scopeCount: 9, topology: 'acyclic' as const };
	const architecture = graphPerformanceArchitecture(options);
	const snapshot = projectTechnicalGraph(architecture);
	const adjacency = indexGraphEdges(snapshot.edges);
	const orderingEdges = snapshot.edges.filter(edge => edge.ordering);
	const center = `resource-${String(Math.floor((resourceCount - options.scopeCount) / 2)).padStart(4, '0')}`;
	const fixture = { resources: snapshot.nodes.length, edges: snapshot.edges.length, scopes: options.scopeCount };

	measure('architecture-construction', fixture, () => graphPerformanceArchitecture(options));
	measure('relationship-construction', fixture, () => infrastructureRelationships(architecture));
	measure('graph-projection', fixture, () => projectTechnicalGraph(architecture));
	measure('single-node-trace', fixture, () => traceNode(snapshot.edges, center));
	measure('single-node-trace-reused-index', fixture, () => traceNodeFromIndex(adjacency, center));
	measure('all-node-impact-counts', fixture, () => downstreamCounts(orderingEdges, snapshot.nodes.map(node => node.id)));
	measure('layer-layout', fixture, () => layoutTechnicalGraph(snapshot, {
		layout: 'layers', expanded: new Set(), compact: false, pins: {}, edges: snapshot.edges,
	}));
}

const unscopedArchitecture = graphPerformanceArchitecture({ resourceCount: 900, edgesPerResource: 1 });
const unscopedSnapshot = projectTechnicalGraph(unscopedArchitecture);
const forceFixture = { resources: unscopedSnapshot.nodes.length, edges: unscopedSnapshot.edges.length, scopes: 0, ticks: 12 };
measure('unscoped-force-12-ticks', forceFixture, () => settleForce(
	createForceSimulation(unscopedSnapshot.nodes, unscopedSnapshot.edges),
	forceFixture.ticks,
));

const diagnosticsArchitecture = largeEstateArchitecture(15);
measure('architecture-diagnostics', {
	resources: diagnosticsArchitecture.resources.length,
	edges: diagnosticsArchitecture.connections.length,
	scopes: diagnosticsArchitecture.resources.filter(resource => resource.kind === 'group').length,
}, () => architectureDiagnostics(diagnosticsArchitecture));
