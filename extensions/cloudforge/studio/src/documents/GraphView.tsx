/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo, useState, type ReactNode } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { graphColours, graphDefaults, graphRanges, type GraphColours, type GraphKind, type GraphSettings } from '../../../src/documents/graphSettings.ts';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { typeOf } from '../../../src/documents/pageTypes.ts';
import { graphGroup, pageGraph, searchPages, type GraphNode } from '../../../src/documents/pageViews.ts';
import { GraphCheck, GraphSegments, GraphSlide, GraphTitles } from './graphControls.tsx';
import { changeGraph, post, useShown } from './host.ts';
import { PageGraph, type Look } from './PageGraph.tsx';

const kinds: Readonly<Record<string, Look>> = { resource: { label: 'Resource', colour: '#0078d4', square: true }, tag: { label: 'Tag', colour: '#e67700' }, missing: { label: 'Not written yet', colour: '#adb5bd' }, file: { label: 'Markdown file', colour: '#868e96' } };
const typeLook = (kind: string): Look => kinds[kind] ?? { label: typeOf(kind).label, colour: typeOf(kind).colour };
/** Colours for words that have none of their own, the most used word first. */
const palette = ['#7048e8', '#1c7ed6', '#2b8a3e', '#e67700', '#c2255c', '#0b7a75', '#9c36b5', '#d9480f', '#4263eb', '#5c940d'];
const none: Look = { label: 'None', colour: '#868e96' };
function looks(pages: readonly PageSummary[], by: GraphColours): (node: GraphNode) => Look {
	if (by === 'type') { return node => typeLook(node.kind); }
	const groups = new Map(pages.map(page => [page.path, graphGroup(page, by)])); const counts = new Map<string, number>(); for (const group of groups.values()) { if (group) { counts.set(group, (counts.get(group) ?? 0) + 1); } }
	const known = new Map([...counts].sort(([a, one], [b, two]) => two - one || a.localeCompare(b)).map(([label], at): [string, Look] => [label, { label: by === 'tag' ? '#' + label : label, colour: palette[at] ?? none.colour }])); const other: Look = by === 'folder' ? { ...none, label: 'Project folder' } : by === 'tag' ? { ...none, label: 'No tag' } : { ...none, label: 'No status' };
	return node => groups.has(node.id) ? known.get(groups.get(node.id)!) ?? other : typeLook(node.kind);
}

/** The graph beside a page. It follows the page in front, or shows the whole project. */
export function GraphPane({ dark }: { dark: boolean }) {
	const { pages, ready, around, byPath, graphs } = useShown(); const held = around !== undefined && byPath.has(around) ? around : undefined; if (!ready) { return <p className="documents-wait" role="status">Reading the links…</p>; }
	return pages.length ? <GraphView kind="page" pages={pages} around={graphs.page.whole ? undefined : held} open={held} dark={dark} label={held && !graphs.page.whole ? 'Links around ' + byPath.get(held)!.title : 'All documents of the project'}/> : <p className="documents-wait">Pages and the links between them show here.</p>;
}
export const ProjectGraph = ({ pages, dark }: { pages: readonly PageSummary[]; dark: boolean }) => <GraphView kind="all" pages={pages} dark={dark} label="All documents of the project"/>;

function GraphView({ kind, pages, around, open, dark, label }: { kind: GraphKind; pages: readonly PageSummary[]; /** Only this page and what is near it. */ around?: string; /** The page in front, which gets a ring. */ open?: string; dark: boolean; label: string }) {
	const { graphs, byPath } = useShown(); const settings = graphs[kind]; const [showing, setShowing] = useState(false); const { search, depth, incoming, outgoing, between, resources, tags, missing, alone, colours, distance, push, pull, middle } = settings;
	const found = useMemo(() => { if (kind === 'all' || !search.trim()) { return pages; } const kept = searchPages(pages, search); const centre = around === undefined ? undefined : byPath.get(around); return centre && !kept.includes(centre) ? [...kept, centre] : kept; }, [kind, pages, search, around, byPath]);
	const graph = useMemo(() => pageGraph(found, { resources, tags, missing, ...(around === undefined ? { alone } : { around, depth, incoming, outgoing, between }) }), [found, around, depth, incoming, outgoing, between, resources, tags, missing, alone]);
	const look = useMemo(() => looks(pages, colours), [pages, colours]); const forces = useMemo(() => ({ distance, push, pull, middle }), [distance, push, pull, middle]);
	return <div className="graph-view"><PageGraph graph={graph} around={around ?? open} look={look} forces={forces} settings={settings} dark={dark} label={label} onLooks={next => changeGraph(kind, next)} showing={showing} onSettings={() => setShowing(!showing)} onOpen={(node, beside) => {
		switch (node.kind) { case 'resource': post({ type: 'resource', address: node.title }); return; case 'missing': post({ type: 'open', name: node.title, beside }); return; case 'tag': post({ type: 'search', query: 'tag:' + node.title }); return; default: if (node.id !== open || beside) { post({ type: 'open', path: node.id, beside }); } }
	}}/>{!graph.nodes.length && <p className="graph-empty" role="status">Nothing matches the filter.</p>}{showing && <Settings kind={kind} settings={settings} near={around !== undefined} onClose={() => setShowing(false)}/>}</div>;
}

const colourNames: Record<GraphColours, string> = { type: 'Type of page', folder: 'Folder', tag: 'First tag', status: 'Status' };
function Settings({ kind, settings, near, onClose }: { kind: GraphKind; settings: GraphSettings; near: boolean; onClose: () => void }) {
	const change = (next: Partial<GraphSettings>) => changeGraph(kind, next);
	const check = (key: 'incoming' | 'outgoing' | 'between' | 'resources' | 'tags' | 'missing' | 'alone' | 'arrows' | 'turning' | 'flow', label: string): ReactNode => <GraphCheck label={label} checked={settings[key]} onChange={value => change({ [key]: value })}/>;
	const slide = (key: keyof typeof graphRanges, label: string, shown?: (value: number) => string): ReactNode => <GraphSlide label={label} range={graphRanges[key]} value={settings[key]} first={graphDefaults[kind][key]} shown={shown} onChange={value => change({ [key]: value })}/>;
	return <aside className="graph-settings" aria-label="Graph settings" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}><header><b>Graph settings</b><button type="button" className="tab-tool" aria-label="Start again" title="Back to how the graph starts" onClick={() => change({ ...graphDefaults[kind], whole: settings.whole })}><RotateCcw size={15}/></button><button type="button" className="tab-tool" aria-label="Close" title="Close" autoFocus onClick={onClose}><X size={16}/></button></header>
		<div>
			<section><GraphSegments label="View" options={[['2D', '2D'], ['3D', '3D']]} value={settings.deep ? '3D' : '2D'} onChange={value => change({ deep: value === '3D' })}/>{settings.deep && check('turning', 'Turn slowly')}{check('flow', 'Moving lights on links')}</section>
			<section><h2>Show</h2>{kind === 'page' && <><label className="graph-pick"><span>Pages</span><select value={near || !settings.whole ? 'near' : 'whole'} onChange={event => change({ whole: event.target.value === 'whole' })}><option value="near">Around the open page</option><option value="whole">Whole project</option></select></label>
				<input type="search" aria-label="Only pages that match" placeholder="Filter, or tag:network" title="Words, or a property: status:done, tag:network, type:runbook. Put - in front to leave out." value={settings.search} maxLength={300} onChange={event => change({ search: event.target.value })}/></>}
				{near && <>{slide('depth', 'Steps from the page', value => String(value))}{check('incoming', 'Links to the page')}{check('outgoing', 'Links from the page')}{check('between', 'Links between the others')}</>}
				{check('resources', 'Resources')}{check('tags', 'Tags')}{check('missing', 'Pages not written yet')}{!near && check('alone', 'Pages without links')}</section>
			<section><h2>Look</h2><label className="graph-pick"><span>Colours by</span><select value={settings.colours} onChange={event => change({ colours: event.target.value as GraphColours })}>{graphColours.map(id => <option key={id} value={id}>{colourNames[id]}</option>)}</select></label><GraphTitles names={settings.names} onChange={names => change({ names })}/>{slide('text', 'Size of titles')}{slide('dots', 'Dots')}{slide('lines', 'Lines')}{check('arrows', 'Arrows')}</section>
			<section><h2>Spacing</h2>{slide('distance', 'Length of links', value => Math.round(value / graphDefaults[kind].distance * 100) + '%')}{slide('push', 'Push apart')}{slide('pull', 'Pull of links')}{slide('middle', 'Pull to the middle')}</section>
		</div></aside>;
}
