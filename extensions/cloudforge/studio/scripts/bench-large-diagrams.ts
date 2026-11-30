/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Times the per-render work of the Studio on large diagrams, without a browser.
 * Run: node scripts/bench-large-diagrams.ts [copies...]   (default 1 4 8 16; one copy = 126 resources)
 */
import { largeEstateArchitecture } from '../src/largeEstateFixture.ts';
import { sceneOrder } from '../src/canvasOperations.ts';
import { architectureDiagnostics } from '../src/diagnostics.ts';
import { inheritedDependencies, fitResourceContainers } from '../src/resourceHierarchy.ts';
import { infrastructureRelationships } from '../src/infrastructureRelationships.ts';
import { projectTechnicalGraph } from '../src/technicalGraph.ts';
import { checkDraft } from '../src/model.ts';
import { designCanvasNodes } from '../src/canvasProjection.ts';

function time(label: string, run: () => unknown, budgetMs = 1500): number {
	run();
	let runs = 0; const start = performance.now();
	while (runs < 3 || (performance.now() - start < budgetMs && runs < 50)) { run(); runs++; }
	const each = (performance.now() - start) / runs;
	console.log('  ' + label.padEnd(34) + each.toFixed(2).padStart(10) + ' ms');
	return each;
}

const counts = process.argv.slice(2).map(Number).filter(Boolean);
for (const copies of counts.length ? counts : [1, 4, 8, 16]) {
	const architecture = fitResourceContainers(largeEstateArchitecture(copies));
	console.log(`\n${architecture.resources.length} resources (${copies} copies)`);
	let total = 0;
	total += time('sceneOrder', () => sceneOrder(architecture));
	total += time('checkDraft', () => checkDraft(architecture));
	total += time('architectureDiagnostics', () => architectureDiagnostics(architecture));
	total += time('inheritedDependencies', () => inheritedDependencies(architecture));
	total += time('infrastructureRelationships', () => infrastructureRelationships(architecture));
	const inputs = { dependencies: inheritedDependencies(architecture), diagnostics: architectureDiagnostics(architecture), relationships: infrastructureRelationships(architecture) };
	total += time('design canvas nodes', () => designCanvasNodes(architecture, 'visual', [], inputs));
	time('technical graph snapshot', () => projectTechnicalGraph(architecture));
	console.log('  ' + 'design canvas edit total'.padEnd(34) + total.toFixed(2).padStart(10) + ' ms');
}
