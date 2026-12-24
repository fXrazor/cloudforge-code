/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import test from 'node:test';
import { graphDefaults, graphSettings } from '../src/documents/graphSettings.ts';
import { headingIndex, headingTree, linksTo, mentionsOf, pageAround, partOf, withMention, type PageLine } from '../src/documents/pageAround.ts';
import { pageLibrary, readFile } from '../src/documents/pageLibrary.ts';
import { readPageText } from '../src/documents/pageModel.ts';
import { fromPage } from '../src/documents/pageProtocol.ts';
import { graphGroup, pageGraph, tagsBelow } from '../src/documents/pageViews.ts';

const file = (path: string, text: string) => readFile({ path, text, created: 1, updated: 2 });
const files = [
	file('docs/hub.md', '---\ntitle: Hub network\naliases: [The hub]\n---\n# Hub network\nSee [[Firewall]].'),
	file('docs/firewall.md', '---\ntitle: Firewall\npart of: "[[Hub network]]"\n---\nTraffic leaves through the [[Hub network|hub]], and\nagain: [here](hub.md#hub-network).\n\n- [ ] Tell **everyone** about [[Hub network]] first'),
	file('docs/peering.md', '---\ntitle: Peering\nabout: Hub network\n---\nThe **hub network** depends on it.\n\n```\nHub network in code\n```\nRead https://example.com/Hub network and [the Hub network](https://example.com).\n\n| Name | Why |\n|---|---|\n| The hub | shared |\n<!-- Hub network -->'),
	file('docs/hubs.md', 'Hub networks and SuperHub network are other words.'),
	file('docs/long.md', 'word '.repeat(60) + 'then a Hub network comes ' + 'after '.repeat(60)),
];
const byPath = new Map(files.map(item => [item.path, item])); const { pages, names } = pageLibrary(files, 'docs'); const page = (path: string) => pages.find(item => item.path === path)!;
const marked = ({ text, mark }: PageLine) => text.slice(...mark);

test('a link is shown with the sentence around it, and with the property that holds it', () => {
	const { lines, properties } = linksTo(byPath.get('docs/firewall.md')!, 'docs/hub.md', names); assert.deepEqual(properties, ['part of']);
	assert.deepEqual(lines.map(line => [line.line, line.text, marked(line)]), [[4, 'Traffic leaves through the hub, and', 'hub'], [5, 'again: here.', 'here'], [7, 'Tell everyone about Hub network first', 'Hub network']]);
});
test('a name counts as a mention only in text that is read', () => {
	const found = mentionsOf(page('docs/hub.md'), files, pages); assert.deepEqual(found.map(item => item.page.path).sort(), ['docs/long.md', 'docs/peering.md']);
	const peering = found.find(item => item.page.path === 'docs/peering.md')!; assert.deepEqual(peering.lines.map(line => [line.line, line.words]), [[4, 'hub network'], [13, 'The hub']]); assert.equal(marked(peering.lines[0]), 'hub network');
	const [long] = found.find(item => item.page.path === 'docs/long.md')!.lines; assert.ok(long.text.length < 160); assert.match(long.text, /^….*Hub network.*…$/); assert.equal(marked(long), 'Hub network');
});
test('everything around a page', () => {
	const around = pageAround(page('docs/hub.md'), byPath, pages, names); assert.deepEqual(around.from.map(item => item.page.title), ['Firewall']); assert.deepEqual(around.to.map(item => item.title), ['Firewall']); assert.equal(around.mentions.length, 2); assert.deepEqual(around.missing, []);
});
test('a name becomes a link that points to the same page', () => {
	const text = byPath.get('docs/peering.md')!.text; const [first, table] = mentionsOf(page('docs/hub.md'), files, pages).find(item => item.page.path === 'docs/peering.md')!.lines;
	const linked = withMention(text, 'docs/peering.md', first, 'docs/hub.md', names); assert.equal(linked.split('\n')[4], 'The **[[hub|hub network]]** depends on it.');
	const both = withMention(linked, 'docs/peering.md', table, 'docs/hub.md', names); assert.equal(both.split('\n')[13], '| [The hub](hub.md) | shared |');
	const again = [file('docs/peering.md', both), ...files.filter(item => item.path !== 'docs/peering.md')]; const after = pageLibrary(again, 'docs').pages; assert.ok(after.find(item => item.path === 'docs/peering.md')!.links.includes('docs/hub.md')); assert.ok(!mentionsOf(after.find(item => item.path === 'docs/hub.md')!, again, after).some(item => item.page.path === 'docs/peering.md'));
	assert.equal(withMention(text, 'docs/peering.md', { ...first, column: 1 }, 'docs/hub.md', names), text); assert.equal(withMention(text, 'docs/peering.md', { ...first, line: 99 }, 'docs/hub.md', names), text);
});
test('headings are a tree, also when a level is skipped', () => {
	const headings = readPageText('# One\ntext\n### Deep\n## Two\n# Roll back\n```\n# not a heading\n```\n## Roll back').headings; assert.deepEqual(headings.map(heading => [heading.level, heading.text, heading.line]), [[1, 'One', 0], [3, 'Deep', 2], [2, 'Two', 3], [1, 'Roll back', 4], [2, 'Roll back', 8]]);
	const { top, all } = headingTree(headings); assert.deepEqual(top.map(node => [node.text, node.children.map(child => child.text)]), [['One', ['Deep', 'Two']], ['Roll back', ['Roll back']]]); assert.equal(all[4].parent, all[3]); assert.equal(all[2].index, 2);
	assert.deepEqual([headingIndex(headings, 'Roll back'), headingIndex(headings, '#roll-back'), headingIndex(headings, 'One#Two'), headingIndex(headings, 'Gone'), headingIndex(headings, '')], [3, 3, 2, -1, -1]);
});
test('a preview shows the part below the heading of the link', () => {
	const text = 'Intro\n# One\na\n## Inside\nb\n# Two\nc'; assert.equal(partOf(text, 'one'), '# One\na\n## Inside\nb'); assert.equal(partOf(text, 'Inside'), '## Inside\nb'); assert.equal(partOf(text, 'Two'), '# Two\nc'); assert.equal(partOf(text, ''), text); assert.equal(partOf(text, 'Gone'), text);
});
test('pages by tag, with the tags that belong to a tag below it', () => {
	const tagged = pageLibrary([file('a.md', '#azure/network #Shop'), file('b.md', '#azure'), file('c.md', '#azure/network/dns #shop'), file('d.md', 'none'), file('e.md', '#azurerm')], 'docs').pages; const below = (tag?: string) => { const { tags, here } = tagsBelow(tagged, tag); return [tags, here.map(item => item.path)]; };
	assert.deepEqual(below(), [['azure', 'azurerm', 'shop', ''], []]); assert.deepEqual(below('azure'), [['azure/network'], ['b.md']]); assert.deepEqual(below('azure/network'), [['azure/network/dns'], ['a.md']]); assert.deepEqual(below('shop'), [[], ['a.md', 'c.md']]); assert.deepEqual(below(''), [[], ['d.md']]);
});
test('the graph follows links one way, both ways or not between neighbours', () => {
	const titles = (options: Parameters<typeof pageGraph>[1]) => pageGraph(pages, { around: 'docs/firewall.md', ...options }).nodes.map(node => node.id).sort();
	assert.deepEqual(titles({ outgoing: false }), ['docs/firewall.md', 'docs/hub.md']); assert.deepEqual(titles({ incoming: false, outgoing: false }), ['docs/firewall.md']); assert.deepEqual(pageGraph(pages, { around: 'docs/firewall.md' }).edges.map(edge => edge[2]), [true]);
	const three = pageLibrary([file('a.md', '[[b]] [[c]]'), file('b.md', '[[c]]'), file('c.md', ''), file('d.md', '')], 'docs').pages; assert.equal(pageGraph(three, { around: 'a.md' }).edges.length, 3); assert.equal(pageGraph(three, { around: 'a.md', between: false }).edges.length, 2);
	assert.deepEqual(pageGraph(three, { around: 'c.md', incoming: false }).nodes.map(node => node.id), ['c.md']); assert.equal(pageGraph(three, {}).nodes.length, 4); assert.equal(pageGraph(three, { alone: false }).nodes.length, 3);
	assert.deepEqual([graphGroup(page('docs/hub.md'), 'folder'), graphGroup(three[0], 'folder'), graphGroup(three[0], 'tag'), graphGroup(three[0], 'status')], ['docs', '', '', '']);
});
test('graph settings keep to what a graph can show', () => {
	assert.deepEqual(graphSettings(undefined, 'page'), graphDefaults.page); assert.deepEqual(graphSettings([], 'all'), graphDefaults.all);
	const read = graphSettings({ depth: 99, dots: 'big', lines: NaN, search: 'x'.repeat(900), colours: 'constructor', arrows: true, extra: 1, names: -4 }, 'page');
	assert.deepEqual([read.depth, read.dots, read.lines, read.search.length, read.colours, read.arrows, read.names], [5, 1, 1, 300, 'type', true, 0]); assert.ok(!('extra' in read)); assert.deepEqual(graphSettings({ ...graphDefaults.page, depth: 3, colours: 'tag' }, 'page'), { ...graphDefaults.page, depth: 3, colours: 'tag' });
});
test('messages for the panes are checked', () => {
	assert.equal(fromPage({ type: 'pane', pane: 'constructor' }), undefined); assert.ok(fromPage({ type: 'pane', pane: 'graph' })); assert.equal(fromPage({ type: 'at', heading: 'x' }), undefined);
	assert.deepEqual(fromPage({ type: 'peek', path: 'docs/a.md', more: 1 }), { type: 'peek', path: 'docs/a.md' }); assert.equal(fromPage({ type: 'peek', path: '../a.md' }), undefined);
	const open = fromPage({ type: 'open', path: 'docs/a.md', heading: 'Roll back' }); assert.ok(open && 'heading' in open && open.heading === 'Roll back');
});
