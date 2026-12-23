/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Times the desktop's own part of the Template Library over real templates, as p50/p95/p99.
//   node scripts/template-timings.ts <folder>
// The folder holds what the service returned: run its `template_timings` test with CLOUDFORGE_TIMINGS_DIR set to it.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { withLearningNotes } from '../src/learning/templateLearning.ts';
import { planTemplateImport } from '../src/templates/importPlan.ts';
import { parseTemplateDetails, parseTemplateList, type TemplateDetails } from '../src/templates/model.ts';
import { buildTemplateDiagram } from '../src/templates/preview.ts';

const folder = process.argv[2];
if (!folder) { throw new Error('Give the folder with the service answers.'); }
const read = (name: string) => readFileSync(join(folder, name), 'utf8');

function report(name: string, target: string, runs: number[]): void {
	runs.sort((a, b) => a - b);
	const at = (share: number) => runs[Math.round((runs.length - 1) * share)].toFixed(2).padStart(8);
	console.log(`${name.padEnd(34)} n=${String(runs.length).padEnd(5)} p50=${at(0.5)} p95=${at(0.95)} p99=${at(0.99)} ms   ${target}`);
}
function time(runs: number[], work: () => unknown): void {
	const start = performance.now();
	work();
	runs.push(performance.now() - start);
}

const listText = read('_list.json');
const texts = readdirSync(folder).filter(name => name.endsWith('.json') && !name.startsWith('_')).map(read);
const details = texts.map(text => parseTemplateDetails(JSON.parse(text))).filter((item): item is TemplateDetails => !!item);
console.log(`${details.length} of ${texts.length} templates parsed`);

const list: number[] = [], parse: number[] = [], diagram: number[] = [], plan: number[] = [], notes: number[] = [];
for (let i = 0; i < 100; i++) { time(list, () => parseTemplateList(JSON.parse(listText))); }
for (let round = 0; round < 5; round++) {
	for (const text of texts) { time(parse, () => parseTemplateDetails(JSON.parse(text))); }
	for (const item of details) {
		time(diagram, () => buildTemplateDiagram(item.terraformFiles, undefined, item.layout));
		time(notes, () => withLearningNotes(item.layout, item.learning, { title: item.summary.name }));
		// The worst everyday case: the architecture already holds the same template, so every name clashes.
		time(plan, () => planTemplateImport({ existing: item.terraformFiles, template: item.terraformFiles, architectureName: 'timings', templateId: item.summary.id, templateName: item.summary.name, templateVersion: item.summary.version }));
	}
}
report('parse the list', 'metadata target 50 ms', list);
report('parse one template', 'parse target 100 ms', parse);
report('draw one preview', '', diagram);
report('add notes and guide', '', notes);
report('plan adding to an architecture', 'insertion target 500 ms (with the write)', plan);
