/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { elementEndpoint } from './connectionEndpoints.ts';
import type { Architecture, Resource } from './model.ts';

export interface GraphPerformanceFixtureOptions {
	resourceCount: number;
	edgesPerResource: number;
	scopeCount?: number;
	topology?: 'acyclic' | 'cyclic';
}

const maximumResources = 2_000;
const maximumEdges = 10_000;

/** Reproducible synthetic resources for graph-scale and high-cardinality scope measurements. */
export function graphPerformanceArchitecture(options: GraphPerformanceFixtureOptions): Architecture {
	const scopeCount = options.scopeCount ?? 0;
	const topology = options.topology ?? 'acyclic';
	if (!Number.isInteger(options.resourceCount) || options.resourceCount < 1 || options.resourceCount > maximumResources) {
		throw new RangeError(`resourceCount must be between 1 and ${maximumResources}.`);
	}
	if (!Number.isInteger(scopeCount) || scopeCount < 0 || scopeCount >= options.resourceCount) {
		throw new RangeError('scopeCount must be non-negative and less than resourceCount.');
	}
	const workloadCount = options.resourceCount - scopeCount;
	if (!Number.isInteger(options.edgesPerResource) || options.edgesPerResource < 0 || options.edgesPerResource >= workloadCount) {
		throw new RangeError('edgesPerResource must be non-negative and less than the number of workload resources.');
	}
	if (topology !== 'acyclic' && topology !== 'cyclic') {
		throw new RangeError('topology must be acyclic or cyclic.');
	}
	const edgeCount = topology === 'cyclic'
		? workloadCount * options.edgesPerResource
		: workloadCount * options.edgesPerResource - (options.edgesPerResource * (options.edgesPerResource + 1)) / 2;
	if (edgeCount > maximumEdges) {
		throw new RangeError(`The fixture would exceed the ${maximumEdges}-edge limit.`);
	}

	const scopes: Resource[] = Array.from({ length: scopeCount }, (_, index) => {
		const id = `scope-${String(index).padStart(4, '0')}`;
		const position = { x: index * 640, y: 0 };
		return {
			id, kind: 'group', provider: 'azure', name: id, region: 'UK South',
			settings: {}, blocks: [], positions: { visual: position, technical: position },
		};
	});
	const workloads: Resource[] = Array.from({ length: workloadCount }, (_, index) => {
		const id = `resource-${String(index).padStart(4, '0')}`;
		const position = { x: (index % 20) * 280, y: Math.floor(index / 20) * 200 + 100 };
		return {
			id, kind: 'generic', provider: 'azure', name: id, region: 'UK South',
			catalogue: {
				type: 'cloudforge_performance_fixture_resource', label: 'Synthetic resource', service: 'Synthetic',
				category: 'Synthetic', icon: 'azure-virtual-machine.svg', fields: [],
			},
			parentId: scopeCount ? scopes[index % scopeCount].id : undefined,
			settings: {}, blocks: [], positions: { visual: position, technical: { ...position } },
		};
	});

	const connections: Architecture['connections'] = [];
	for (let consumer = 0; consumer < workloadCount; consumer++) {
		const count = Math.min(options.edgesPerResource, topology === 'acyclic' ? consumer : workloadCount - 1);
		for (let offset = 1; offset <= count; offset++) {
			const prerequisite = topology === 'acyclic'
				? consumer - offset
				: (consumer + offset) % workloadCount;
			const source = workloads[prerequisite].id;
			const target = workloads[consumer].id;
			connections.push({
				id: `dependency-${String(prerequisite).padStart(4, '0')}-${String(consumer).padStart(4, '0')}`,
				source: elementEndpoint(source),
				target: elementEndpoint(target),
				origin: { kind: 'service', edgeKind: 'reference' },
			});
		}
	}

	return {
		name: `Synthetic graph (${options.resourceCount} resources, ${connections.length} edges)`,
		resources: [...scopes, ...workloads],
		connections,
		items: [],
	};
}
