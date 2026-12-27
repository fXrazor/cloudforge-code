/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Bot, ChevronDown, FileCode2, Maximize2, RefreshCw, Search, SquareArrowOutUpRight, X } from 'lucide-react';
import '../styles.css';
import '../controls.css';
import '../documents/documents.css';
import './projectGraph.css';
import { around, colourings, findItems, isForAgents, itemLooks, openPoints, pointTitles, shortName, shownGraph, type Colouring, type GraphChoice, type GraphItem, type ItemLook, type OpenPoint, type ProjectGraph } from '../../../src/projectGraph/projectGraphModel.ts';
import { ControlTips } from '../ControlTips.tsx';
import { PageGraph } from '../documents/PageGraph.tsx';
import { choose, post, useShown } from './host.ts';

const isDark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast') && !document.body.classList.contains('vscode-high-contrast-light');
const watchTheme = (changed: () => void) => { const watch = new MutationObserver(changed); watch.observe(document.body, { attributes: true, attributeFilter: ['class'] }); return () => watch.disconnect(); };
const colourNames: Record<Colouring, string> = { kind: 'What it is', architecture: 'Architecture', part: 'Part of the design', agent: 'Who changed it last', open: 'What is open' };
const forces = { distance: 70, push: 1.1, pull: 1, middle: 1 }; const look = { arrows: true, names: 1, dots: 1, lines: 1 };
const FOUND = 40; const ROWS = 60;

export function ProjectGraphPage() {
	const dark = useSyncExternalStore(watchTheme, isDark); const { state, graph } = useShown();
	return <div className={'studio documents project-graph' + (dark ? ' theme-dark' : '')}>{state === 'graph' && graph ? graph.items.length ? <Explorer graph={graph} dark={dark}/> : <Wait>Nothing to show yet. Build something on a canvas or write a page, and it appears here.</Wait>
		: state === 'none' ? <Wait>Open a CloudForge project to see how its architectures, pages and agents’ work fit together.</Wait>
			: state === 'failed' ? <Wait>The project could not be read.<button type="button" onClick={() => post({ type: 'refresh' })}>Try again</button></Wait> : <Wait>Reading the project…</Wait>}<ControlTips/></div>;
}
const Wait = ({ children }: { children: ReactNode }) => <div className="graph-wait" role="status">{children}</div>;

type Tab = 'item' | 'open' | 'work';
function Explorer({ graph, dark }: { graph: ProjectGraph; dark: boolean }) {
	const { choice, open } = useShown(); const [query, setQuery] = useState(''); const [chosenId, setChosenId] = useState<string>(); const [tab, setTab] = useState<Tab>('open'); const [folded, setFolded] = useState(false); const [showing, setShowing] = useState(false); const [centre, setCentre] = useState<{ id: string }>();
	// A new graph has other places. What was chosen stays chosen as long as it exists.
	const chosen = useMemo(() => { const at = chosenId === undefined ? -1 : graph.items.findIndex(item => item.id === chosenId); return at < 0 ? undefined : at; }, [graph, chosenId]);
	const known = graph.architectures.some(item => item.architectureId === choice.architecture) ? choice.architecture : ''; const settings = useMemo((): GraphChoice => ({ ...choice, architecture: known }), [choice, known]);
	const shown = useMemo(() => shownGraph(graph, settings, chosen), [graph, settings, chosen]); const looks = useMemo(() => itemLooks(graph, settings), [graph, settings]); const looked = useMemo(() => (node: { id: string }) => looks(Number(node.id)), [looks]);
	const asked = useDeferredValue(query); const found = useMemo(() => findItems(graph, asked), [graph, asked]); const gaps = useMemo(() => openPoints(graph, known), [graph, known]); const count = gaps.reduce((sum, { points }) => sum + points.length, 0);
	const pick = (at: number, tabToo = true) => { setChosenId(graph.items[at].id); setQuery(''); if (tabToo) { setTab('item'); setFolded(false); } };
	/** From a list, where the person cannot see where the item is in the picture. */
	const find = (at: number, tabToo = true) => { pick(at, tabToo); setCentre(choice.near ? undefined : { id: String(at) }); };
	useEffect(() => { if (chosenId !== undefined && chosen === undefined) { setChosenId(undefined); } }, [chosenId, chosen]);
	return <>
		<header className="graph-bar">
			<label className="graph-search"><Search size={14}/><input type="search" value={query} placeholder="Search the project" aria-label="Find in the project" maxLength={200} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && found.length) { find(found[0]); } if (event.key === 'Escape') { setQuery(''); } }}/></label>
			<button type="button" className="tab-tool" aria-label="Read again" title="Read again" onClick={() => post({ type: 'refresh' })}><RefreshCw size={15}/></button><button type="button" className="tab-tool is-wide" aria-label="Open in a tab" title="Open in a tab" onClick={() => post({ type: 'wide' })}><Maximize2 size={15}/></button>
			<select aria-label="Architecture" value={known} onChange={event => choose({ architecture: event.target.value })}><option value="">Whole project</option>{graph.architectures.map(item => <option key={item.architectureId} value={item.architectureId}>{item.name}{item.unavailable ? ' (not available)' : item.architectureId === open ? ' (open)' : ''}</option>)}</select>
			<select aria-label="Colours by" title="Colours by" value={choice.colours} onChange={event => choose({ colours: event.target.value as Colouring })}>{colourings.map(id => <option key={id} value={id}>{colourNames[id]}</option>)}</select>
		</header>
		{query.trim() && <ul className="graph-found" aria-label="Found">{found.length ? found.slice(0, FOUND).map(at => <li key={at}><Row graph={graph} at={at} look={looks(at)} onPick={find}/></li>) : <li className="graph-none">Nothing in this project has all of these words.</li>}{found.length > FOUND && <li className="graph-none">And {found.length - FOUND} more. Add a word to narrow it down.</li>}</ul>}
		<div className="graph-stage graph-view"><PageGraph graph={shown} around={chosen === undefined ? undefined : String(chosen)} centre={centre} look={looked} forces={forces} settings={look} dark={dark} label="The project" showing={showing} onSettings={() => setShowing(!showing)} onOpen={(node, beside) => { const at = Number(node.id); if (beside) { post({ type: 'show', id: graph.items[at].id }); } else { pick(at); } }}/>
			{!shown.nodes.length && <p className="graph-empty" role="status">Nothing to show with these settings.</p>}{showing && <Settings choice={choice} hasItem={chosen !== undefined} onClose={() => setShowing(false)}/>}</div>
		{graph.leftOut > 0 && <p className="graph-note">This project is very large. {graph.leftOut} items are left out of the picture. Agents still find them.</p>}
		<section className={'graph-details' + (folded ? ' is-folded' : '')}>
			<nav role="tablist" aria-label="Details">{([['item', 'Details'], ['open', `To improve${count ? ` (${count})` : ''}`], ['work', 'Work']] as const).map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id && !folded} onClick={() => { setFolded(tab === id && !folded); setTab(id); }}>{label}</button>)}<button type="button" className="tab-tool" aria-label={folded ? 'Show the details' : 'Hide the details'} title={folded ? 'Show the details' : 'Hide the details'} aria-expanded={!folded} onClick={() => setFolded(!folded)}><ChevronDown size={15}/></button></nav>
			{!folded && <div role="tabpanel">{tab === 'item' ? chosen === undefined ? <p className="graph-none">Click a dot to see what it is connected to. Hold Ctrl and click to open it.</p> : <Details graph={graph} at={chosen} looks={looks} choice={choice} onPick={find} onClose={() => { setChosenId(undefined); choose({ near: 0 }); }}/> : tab === 'open' ? <Gaps graph={graph} gaps={gaps} onPick={at => find(at, false)} several={!known && graph.architectures.length > 1}/> : <Work graph={graph} architecture={known}/>}</div>}
		</section>
	</>;
}

function Row({ graph, at, look, onPick }: { graph: ProjectGraph; at: number; look: ItemLook; onPick: (at: number) => void }) {
	const item = graph.items[at]; const place = item.architecture === undefined ? item.path : graph.architectures[item.architecture].name;
	return <button type="button" className="graph-row" title={`${item.address ?? item.title}\n${item.path}`} onClick={() => onPick(at)}><i style={{ background: look.colour }} className={look.square ? 'is-square' : undefined}/><span>{shortName(item)}</span><small>{place}</small></button>;
}

const kindNames: Record<GraphItem['kind'], string> = { block: 'Terraform', value: 'Variable or output', page: 'Page', section: 'Page', note: 'Note on the canvas', text: 'File' };
const when = (at: string) => { const time = new Date(at); return Number.isNaN(time.getTime()) ? at : time.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
function Details({ graph, at, looks, choice, onPick, onClose }: { graph: ProjectGraph; at: number; looks: (at: number) => ItemLook; choice: GraphChoice; onPick: (at: number) => void; onClose: () => void }) {
	const item = graph.items[at]; const own = item.architecture === undefined ? undefined : graph.architectures[item.architecture]; const tied = useMemo(() => around(graph, at), [graph, at]); const part = item.group === undefined ? undefined : own?.groups[item.group];
	const points = graph.architectures.flatMap(({ points }, architecture) => points.filter(point => point.about.includes(at)).map(point => ({ ...point, architecture }))); const terraform = item.kind === 'block' || item.kind === 'value';
	const list = (label: string, all: readonly number[]) => all.length > 0 && <><h3>{label}<small>{all.length}</small></h3><ul>{all.slice(0, ROWS).map(other => <li key={other}><Row graph={graph} at={other} look={looks(other)} onPick={onPick}/></li>)}{all.length > ROWS && <li className="graph-none">And {all.length - ROWS} more.</li>}</ul></>;
	return <article>
		<header><div><h2>{item.address ?? item.title}</h2><p>{kindNames[item.kind]}{own && ` in ${own.name}`}{' · '}{item.path}{terraform && `:${item.line}`}</p></div><button type="button" className="tab-tool" aria-label="Choose nothing" title="Choose nothing" onClick={onClose}><X size={15}/></button></header>
		<div className="graph-actions"><button type="button" onClick={() => post({ type: 'show', id: item.id })}><SquareArrowOutUpRight size={14}/>{item.kind === 'block' && !item.address?.includes('::') ? 'Show on the canvas' : 'Open'}</button>{terraform && <button type="button" onClick={() => post({ type: 'file', id: item.id })}><FileCode2 size={14}/>Open the file</button>}<button type="button" onClick={() => post({ type: 'ask', id: item.id })}><Bot size={14}/>Ask the AI</button>
			<label><span>Show</span><select aria-label="How much of the graph is shown" value={choice.near} onChange={event => choose({ near: Number(event.target.value) })}><option value={0}>everything</option>{[1, 2, 3, 4].map(step => <option key={step} value={step}>{step === 1 ? '1 step around it' : `${step} steps around it`}</option>)}</select></label></div>
		{item.changed && <p className="graph-changed"><b>{item.changed.who}</b> changed it last, {when(item.changed.at)}: {item.changed.what}</p>}{part && part !== item.address && <p className="graph-changed">Part of the design around <b>{part}</b></p>}
		{points.length > 0 && <><h3>To improve<small>{points.length}</small></h3><ul className="graph-points">{points.map(point => <PointRow key={point.kind + point.text} graph={graph} point={point}/>)}</ul></>}
		{list('Refers to', tied.uses)}{list(terraform ? 'A change reaches' : 'Used by', tied.usedBy)}{list('Links to', tied.pages)}{list('Written about in', tied.writtenIn)}
		{!tied.uses.length && !tied.usedBy.length && !tied.pages.length && !tied.writtenIn.length && <p className="graph-none">Nothing in the project is connected to it.</p>}
	</article>;
}

function PointRow({ graph, point, named, onPick }: { graph: ProjectGraph; point: OpenPoint; /** Says which architecture it is about. */ named?: boolean; onPick?: (at: number) => void }) {
	const own = graph.architectures[point.architecture]; const [first] = point.about; const text = <>{named && <b>{own.name}: </b>}{point.text}</>;
	return <li>{onPick && first !== undefined ? <button type="button" className="graph-point" title="Show it in the graph" onClick={() => onPick(first)}>{text}</button> : <p className="graph-point">{text}</p>}
		{isForAgents(point.kind) ? <button type="button" className="tab-tool" aria-label="Give this to an agent" title="Give this to an agent" onClick={() => post({ type: 'give', architectureId: own.architectureId, kind: point.kind, text: point.text })}><Bot size={15}/></button> : <button type="button" className="tab-tool" aria-label={`Open ${own.name}`} title={`Open ${own.name}`} onClick={() => post({ type: 'architecture', architectureId: own.architectureId })}><SquareArrowOutUpRight size={14}/></button>}</li>;
}

function Gaps({ graph, gaps, several, onPick }: { graph: ProjectGraph; gaps: ReturnType<typeof openPoints>; several: boolean; onPick: (at: number) => void }) {
	if (!gaps.length) { return <p className="graph-none">Nothing is open. Every name exists, every page is up to date and no change waits for you.</p>; }
	const owners = [...new Set(gaps.flatMap(({ kind, points }) => isForAgents(kind) ? points.map(point => point.architecture) : []))].sort((a, b) => a - b);
	return <div className="graph-gaps"><div className="graph-give">{owners.map(at => <button type="button" key={at} onClick={() => post({ type: 'give', architectureId: graph.architectures[at].architectureId })}><Bot size={14}/>{several ? `Let an agent improve ${graph.architectures[at].name}` : 'Let an agent improve this'}</button>)}</div>
		{gaps.map(({ kind, points }) => <section key={kind}><h3>{pointTitles[kind]}<small>{points.length}</small></h3><ul className="graph-points">{points.slice(0, ROWS).map(point => <PointRow key={point.architecture + point.text} graph={graph} point={point} named={several} onPick={onPick}/>)}{points.length > ROWS && <li className="graph-none">And {points.length - ROWS} more.</li>}</ul></section>)}</div>;
}

function Work({ graph, architecture }: { graph: ProjectGraph; architecture: string }) {
	const all = graph.architectures.filter(item => !architecture || item.architectureId === architecture).map(item => ({ ...item, down: item.points.filter(point => point.kind === 'turnedDown') })).filter(item => item.done.length || item.atWork.length || item.down.length);
	if (!all.length) { return <p className="graph-none">No agent has worked here yet. What agents build, change and write is listed here, also after the project moves to another computer.</p>; }
	return <div className="graph-gaps">{all.map(item => <section key={item.architectureId}><h3>{item.name}</h3>{item.atWork.length > 0 && <><h4>At work now</h4><ul className="graph-lines">{item.atWork.map(line => <li key={line}>{line}</li>)}</ul></>}{item.done.length > 0 && <><h4>Done, newest first</h4><ul className="graph-lines">{item.done.map((line, at) => <li key={at}>{line}</li>)}</ul></>}{item.down.length > 0 && <><h4>{pointTitles.turnedDown}</h4><ul className="graph-lines">{item.down.map((point, at) => <li key={at}>{point.text}</li>)}</ul></>}</section>)}</div>;
}

function Settings({ choice, hasItem, onClose }: { choice: GraphChoice; hasItem: boolean; onClose: () => void }) {
	const check = (key: 'pages' | 'values' | 'notes' | 'shared', label: string) => <label className="graph-check"><input type="checkbox" checked={choice[key]} onChange={event => choose({ [key]: event.target.checked })}/>{label}</label>;
	return <aside className="graph-settings" aria-label="What the graph shows" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}><header><b>Show</b><button type="button" className="tab-tool" aria-label="Close" title="Close" autoFocus onClick={onClose}><X size={16}/></button></header><div><section>{check('pages', 'Pages')}{check('notes', 'Notes on the canvas and files')}{check('values', 'Variables and outputs')}{check('shared', 'Blocks that nearly everything uses')}</section>{!hasItem && <p className="graph-none">Click a dot to see only what is around it.</p>}</div></aside>;
}
