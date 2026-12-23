/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasCommand } from './canvasOperations.ts';
import { placeComponent } from './components.ts';
import { docCard, documentMarkdown, documentSections } from './elementDocs.ts';
import { sampleArchitecture } from './fixture.ts';
import { kanbanItem, newKanban } from './kanban.ts';
import type { Architecture, BoardItem } from './model.ts';
import { chosenSections, packedCards, packedPages, withoutPages, writtenSections } from './packedPages.ts';
import { pageFrom } from './pageFrom.ts';
import { pageBacklinks, pageRef } from './pageLinks.ts';
import { documentSecrets, pageSecrets, secretsText } from './pageSecrets.ts';

const at = (x: number, y: number) => ({ positions: { visual: { x, y }, technical: { x, y } } });
const note = (id: string, text: string, x: number, y: number, more: Partial<BoardItem> = {}): BoardItem => ({ id, kind: 'note', text, width: 160, height: 100, ...at(x, y), members: [], ...more });
const design = (...items: BoardItem[]): Architecture => ({ ...sampleArchitecture(), connections: [], groups: [], items });
const board = (about: string) => { let next = 0; const kanban = newKanban(['To do', 'Done'], () => 'c' + ++next); return kanbanItem('Rollout', { ...kanban, cards: [{ id: 'a', column: 'c1', title: 'Resize [it]', owner: 'Sam', about }, { id: 'b', column: 'c2', title: 'Plan' }] }, 'board', { x: 900, y: 900 }); };

test('a page shows which pages and boards mention it', () => {
	const vm = sampleArchitecture().resources[0]; const ref = pageRef(vm);
	const links = pageBacklinks(design(docCard('adr', 'why', { x: 0, y: 0 }, 'Why', `See [it](#${ref}) and [it again](#${ref}) and [me](#why)`), docCard('note', 'n', { x: 0, y: 300 }, 'Other', 'nothing'), board(ref)));
	assert.deepEqual(links.get(ref)?.map(page => page.title), ['Why', 'Rollout']); assert.equal(links.size, 1);
});

test('notes become one page in reading order, and what has no words becomes a link', () => {
	const vm = sampleArchitecture().resources[0]; const drawn = design(note('b', 'Second', 200, 0), note('a', 'First', 0, 10, { tags: [{ label: 'Risk', color: '#f03e3e' }] }), note('c', 'Third', 0, 400));
	assert.deepEqual(pageFrom(drawn, ['c', 'b', 'a']), { title: 'Notes', body: '- First `Risk`\n- Second\n- Third' });
	const page = pageFrom(drawn, ['a', vm.id])!; assert.ok(page.body.includes(`](#${pageRef(vm)})`)); assert.ok(page.body.includes('## About'));
	assert.equal(pageFrom(design(note('a', 'Head\nBody', 0, 0)), ['a'])!.body, '## Head\nBody'); assert.equal(pageFrom(design(note('a', ' ', 0, 0)), ['a']), undefined);
	assert.match(pageFrom(design(board('x')), ['board'])!.body, /## Rollout\n\*\*To do\*\* \(1\)/);
});

test('a board is part of the document, with its links', () => {
	const vm = sampleArchitecture().resources[0]; const whole = design(board(pageRef(vm))); const section = documentSections(whole).find(item => item.id === 'board')!;
	assert.equal(section.type, 'Kanban board'); assert.ok(section.drawn); assert.match(section.doc!.body, /- \[ \] \[Resize \\\[it\\\]\]\(#[^)]+\) \(Sam\)/); assert.match(section.doc!.body, /- \[x\] Plan/);
	assert.match(documentMarkdown(whole), /Rollout/);
});

test('copied pages link to the copies', () => {
	const part = design(docCard('note', 'one', { x: 0, y: 0 }, 'One', '[two](#two) [gone](#gone)'), docCard('note', 'two', { x: 400, y: 0 }, 'Two', '[one](#one)'), board('one'));
	let next = 0; const { command } = placeComponent({ ...part, resources: [] }, part, { x: 2000, y: 0 }, () => 'new-' + ++next); const done = applyCanvasCommand(part, command); const [one, two, copy] = done.items.slice(3);
	assert.equal(one.doc!.body, `[two](#${two.id}) [gone](#gone)`); assert.equal(two.doc!.body, `[one](#${one.id})`); assert.equal(copy.kanban!.cards[0].about, one.id); assert.equal(done.items[0].doc!.body, part.items[0].doc!.body);
});

test('passwords and keys on a page are noticed without being repeated', () => {
	for (const text of ['Password: hunter2hunter2', '**API key** = `abc123def456`', 'the client secret is S3cr3t!value', '| token | abc-123-def |', 'key AKIA' + 'ABCDEFGHIJKLMNOP']) { assert.equal(pageSecrets(text).length, 1, text); }
	for (const text of ['Rotate the password: monthly', 'password: ${var.password}', 'secret: var.db_1', 'The token is in key-vault-01', 'password = <your-password-1>', 'API key: https://example.com/1']) { assert.deepEqual(pageSecrets(text), [], text); }
	const found = documentSecrets(documentSections(design(docCard('note', 'n', { x: 0, y: 0 }, 'Access', 'password: hunter2hunter2')))); assert.equal(secretsText(found), 'a password in “Access”'); assert.ok(!JSON.stringify(found).includes('hunter2'));
});

test('what is left out of the pages is left out of the picture', () => {
	const link = { id: 'l', source: { kind: 'element' as const, elementId: 'a' }, target: { kind: 'element' as const, elementId: 'b' } };
	const whole = { ...design(note('a', 'Private', 0, 0), note('b', 'Open', 300, 0), docCard('note', 'c', { x: 600, y: 0 }, 'Card', 'text')), connections: [link] as unknown as Architecture['connections'] };
	const shown = withoutPages(whole, new Set(['a', 'c', whole.resources[0].id])); assert.deepEqual(shown.items.map(item => item.id), ['b']); assert.equal(shown.connections.length, 0); assert.equal(shown.resources.length, whole.resources.length);
	assert.equal(withoutPages(whole, new Set()), whole);
});

test('chosen pages go out with their containers and come back as linked cards', () => {
	const frame: BoardItem = { id: 'f', kind: 'frame', text: 'Payments', width: 900, height: 600, ...at(0, 0), members: [] };
	const whole = { ...design(frame, docCard('adr', 'why', { x: 20, y: 60 }, 'Why', 'See [run](#run)'), docCard('runbook', 'run', { x: 400, y: 60 }, 'Run')), resources: [] }; const sections = documentSections(whole);
	assert.deepEqual(writtenSections(sections).map(({ section, level }) => [section.id, level]), [['why', 1], ['run', 1]]);
	const sent = chosenSections(sections, new Set(['why'])); assert.deepEqual(sent.map(item => [item.id, item.children.map(child => child.id)]), [['f', ['why']]]);
	const pages = packedPages(sections, new Map()); let next = 0; const cards = packedCards({ title: 'Payments', made: '', pages }, () => 'id' + ++next);
	assert.equal(cards[0].kind, 'frame'); assert.deepEqual(cards[0].members, cards.slice(1).map(card => card.id)); assert.equal(cards[1].doc!.body, `See [run](#${cards[2].id})`); assert.equal(cards[2].doc!.kind, 'runbook');
	assert.equal(packedCards({ title: 'One', made: '', pages: pages.slice(0, 1) }, () => 'x').length, 1);
});
