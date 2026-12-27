/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagramOf, papersEdits, papersIn, papersWanted, withoutPapers, type FiledPaper } from '../src/aiStudio/designPapers.ts';

test('a design comes with papers, a question or a small change does not, and a no counts', () => {
	const wanted = (texts: readonly string[]) => texts.map(papersWanted);
	assert.deepEqual(wanted(['Build a private web shop', 'build an app with Azure Document Intelligence', 'create a Cosmos DB for documents']), ['fits', 'fits', 'fits']);
	assert.deepEqual(wanted(['build a hub and spoke network with a diagram and docs', 'Document this architecture', 'write a runbook for restoring the database', 'add a subnet and update the docs', 'build me a landing zone and document it', 'build 5 projects and document them']), Array(6).fill('asked'));
	assert.deepEqual(wanted(['what is a runbook?', 'how do I document this?', 'add a storage account', 'Build a web shop without docs', 'build an app but don\'t write any documentation', 'no diagrams please, build a network']), Array(6).fill(undefined));
});

test('pages are read out of an answer and are not shown in it', () => {
	const answer = 'Done.\n\n<page type="note" title="How it works">\n# How it works\nHi\n```mermaid\nflowchart LR\n A --> B\n```\n</page>\n<page title=\'Why one region\' type="adr">Because.</page>\n<page type="runbook" title="Half *way*">\n1. Go';
	const papers = papersIn(answer);
	assert.deepEqual(papers.map(({ type, title }) => [type, title]), [['note', 'How it works'], ['decision', 'Why one region']]);
	assert.ok(papers[0].body.startsWith('Hi\n'), 'the title is not written twice');
	assert.equal(diagramOf(papers), 'flowchart LR\n A --> B');
	assert.equal(withoutPapers(answer), 'Done.\n\n*Writing the page “Half way”…*');
	assert.equal(withoutPapers('Done.\n<page title="One">x</page>', false), 'Done.\n*Page “One”*');
	assert.equal(withoutPapers('Done.\n<page type="no'), 'Done.');
	assert.equal(withoutPapers('A landing <pages> tag'), 'A landing <pages> tag');
});

test('only new pages get a card, and a diagram never comes without one', () => {
	const filed = (title: string, state: FiledPaper['state']): FiledPaper => ({ title, body: 'x', path: `p/docs/${title}.md`, file: `docs/${title}.md`, kind: 'note', state });
	assert.deepEqual(papersEdits([filed('Old', 'kept')], 'flowchart LR'), []);
	assert.deepEqual(papersEdits([filed('Old', 'kept'), filed('A', 'new'), filed('B', 'new')], undefined), [
		{ do: 'add_card', as: 'page 1', kind: 'note', title: 'A', file: 'docs/A.md' },
		{ do: 'add_card', as: 'page 2', kind: 'note', title: 'B', file: 'docs/B.md', near: 'page 1', side: 'below' }
	]);
});
