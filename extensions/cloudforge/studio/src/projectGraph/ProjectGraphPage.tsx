/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Bot, Check as Tick, ChevronDown, ChevronLeft, FileCode2, FileText, Frame, Maximize2, RefreshCw, RotateCcw, Route, Search, SquareArrowOutUpRight, X } from 'lucide-react';
import '../styles.css';
import '../controls.css';
import '../documents/documents.css';
import './projectGraph.css';
import { around, busiest, choiceRanges, colourings, findItems, firstChoice, isForAgents, isInCode, isOnCanvas, openPoints, pointTitles, sectionOf, shortName, shownGraph, sizings, wayBetween, type Colouring, type GraphChoice, type GraphItem, type OpenPoint, type ProjectGraph, type Section, type SectionSummary, type Sizing } from '../../../src/projectGraph/projectGraphModel.ts';
import { countOf, inWords, levels, placeChecks, type Checks, type Level, type PlacedCheck } from '../../../src/projectGraph/checks.ts';
import { typeAt } from '../../../src/documents/pageTypes.ts';
import { ControlTips } from '../ControlTips.tsx';
import { GraphCheck, GraphSegments, GraphSlide, GraphTitles, inPercent } from '../documents/graphControls.tsx';
import { markOf, PageGraph, type Look } from '../documents/PageGraph.tsx';
import { choose, post, useShown } from './host.ts';
import { itemLooks } from './itemLooks.ts';

const isDark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast') && !document.body.classList.contains('vscode-high-contrast-light');
const watchTheme = (changed: () => void) => { const watch = new MutationObserver(changed); watch.observe(document.body, { attributes: true, attributeFilter: ['class'] }); return () => watch.disconnect(); };
const colourNames: Record<Colouring, string> = { service: 'Kind of service', kind: 'What it is', architecture: 'Architecture', part: 'Part of the design', agent: 'Who changed it last', open: 'What is open', checks: 'Errors and warnings' };
/** What a second click has time for. Two go close to an item, and do not open its code. */ const TWICE_MS = 260; const FOUND = 40; const ROWS = 60;

export function ProjectGraphPage() {
	const dark = useSyncExternalStore(watchTheme, isDark); const { state, graph } = useShown();
	return <div className={'studio documents project-graph' + (dark ? ' theme-dark' : '')}>{state === 'graph' && graph ? graph.items.length ? <Explorer graph={graph} dark={dark}/> : <Wait>Nothing to show yet. Build something on a canvas or write a page, and it appears here.</Wait>
		: state === 'none' ? <Wait>Open a CloudForge project to see how its architectures, pages and agents’ work fit together.</Wait>
			: state === 'failed' ? <Wait>The project could not be read.<button type="button" onClick={() => post({ type: 'refresh' })}>Try again</button></Wait> : <Wait>Reading the project…</Wait>}<ControlTips/></div>;
}
const Wait = ({ children }: { children: ReactNode }) => <div className="graph-wait" role="status">{children}</div>;

type Tab = 'item' | 'checks' | 'open' | 'work';
const levelNames: Record<Level, string> = { error: 'Errors', warning: 'Warnings' };
/** The sign of an error or a warning, the same as in the picture: a disc with a cross, or a triangle. */
const Sign = ({ level, size = 13 }: { level: Level; size?: number }) => <svg className={`graph-sign is-${level}`} width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={level === 'error' ? 'Error' : 'Warning'}>{level === 'error' ? <><circle cx="8" cy="8" r="7.5"/><path d="M5.3 5.3l5.4 5.4M10.7 5.3l-5.4 5.4"/></> : <><path className="is-ground" d="M8 1.4 15.2 14H.8z"/><path d="M8 6v3.7M8 12v.1"/></>}</svg>;
/** How many errors and warnings, each with its sign. */
const Signs = ({ checks }: { checks: readonly PlacedCheck[] }) => checks.length > 0 && <span className="graph-signs" title={inWords(checks)}>{levels.map(level => { const count = countOf(checks, level); return count > 0 && <span key={level}><Sign level={level} size={12}/>{count.toLocaleString('en-GB')}</span>; })}</span>;
function Explorer({ graph, dark }: { graph: ProjectGraph; dark: boolean }) {
	const { choice, open, checks: live } = useShown(); const [query, setQuery] = useState(''); const [chosenId, setChosenId] = useState<string>(); const [tab, setTab] = useState<Tab>('item'); const [folded, setFolded] = useState(false); const [showing, setShowing] = useState(false); const [centre, setCentre] = useState<{ id: string }>();
	/** The architecture or part of one that somebody is in, by names that stay the same in a new graph. */ const [sectionKey, setSectionKey] = useState<{ readonly id: string; readonly part?: string }>();
	/** The item a way starts from, while the person chooses where it ends, and the way that was found. */ const [wayFrom, setWayFrom] = useState<string>(); const [way, setWay] = useState<{ readonly items: readonly string[]; readonly none?: string }>();
	// A new graph has other places. What was chosen stays chosen as long as it exists.
	const chosen = useMemo(() => { const at = chosenId === undefined ? -1 : graph.items.findIndex(item => item.id === chosenId); return at < 0 ? undefined : at; }, [graph, chosenId]);
	const known = graph.architectures.some(item => item.architectureId === choice.architecture) ? choice.architecture : ''; const { colours, pages, values, notes, shared, near, sizes, distance, push } = choice;
	// What is in the picture. The rest of the choice is only how it looks, and must not make the picture again.
	const settings = useMemo((): GraphChoice => ({ ...firstChoice, architecture: known, pages, values, notes, shared, near, sizes }), [known, pages, values, notes, shared, near, sizes]); const forces = useMemo(() => ({ distance, push, pull: 1, middle: 1 }), [distance, push]);
	const checks = useMemo(() => placeChecks(graph, live, open), [graph, live, open]); /** Only these stand out. */ const [only, setOnly] = useState<Readonly<Record<Level, boolean>>>({ error: false, warning: false });
	const wayShown = useMemo(() => { const all = way?.items.map(id => graph.items.findIndex(item => item.id === id)); return all?.length && all.every(at => at >= 0) ? all : undefined; }, [way, graph]); const wayIds = useMemo(() => wayShown?.map(String), [wayShown]);
	// Without a limit the dots do not depend on what is chosen, and a large graph is not made again at each click.
	const whole = useMemo(() => { const picture = shownGraph(graph, { ...settings, near: 0 }); return { picture, ids: new Set(picture.nodes.map(node => node.id)) }; }, [graph, settings]);
	const chosenGraph = useMemo(() => wayShown ? wayShown.every(at => whole.ids.has(String(at))) ? whole.picture : shownGraph(graph, { ...settings, near: 0 }, chosen, wayShown) : chosen === undefined || !settings.near && whole.ids.has(String(chosen)) ? whole.picture : shownGraph(graph, settings, chosen), [graph, settings, chosen, wayShown, whole]); const looks = useMemo(() => itemLooks(graph, { ...settings, colours }, checks), [graph, settings, colours, checks]); const looked = useMemo(() => (node: { id: string }) => looks(Number(node.id)), [looks]);
	const section = useMemo((): Section | undefined => { const architecture = sectionKey ? graph.architectures.findIndex(item => item.architectureId === sectionKey.id) : -1; if (architecture < 0) { return undefined; } if (sectionKey!.part === undefined) { return { architecture }; } const group = graph.architectures[architecture].groups.indexOf(sectionKey!.part); return group < 0 ? { architecture } : { architecture, group }; }, [graph, sectionKey]);
	const summary = useMemo(() => section && sectionOf(graph, section), [graph, section]); 
	/** What is wrong in what somebody looks at: the project, one architecture or a part of one. */
	const here = useMemo(() => { const inside = section?.group === undefined ? undefined : new Set(summary?.items); return checks.all.filter(check => (section ? check.architecture === section.architecture : !known || graph.architectures[check.architecture].architectureId === known) && (!inside || check.at !== undefined && inside.has(check.at))); }, [checks, section, summary, known, graph]);
	// A level that has nothing left does not hide everything.
	const filter = levels.filter(level => only[level] && countOf(here, level)); const filterKey = filter.join(); const listed = useMemo(() => filterKey ? here.filter(check => filterKey.split(',').includes(check.level)) : here, [here, filterKey]);
	const picked = useMemo(() => filterKey ? [...new Set(listed.flatMap(check => check.at ?? []))] : [], [listed, filterKey]); const pickedKey = picked.join();
	/** Also what is otherwise left out, such as a variable. */ const extra = useMemo(() => picked.filter(at => !whole.ids.has(String(at))), [pickedKey, whole]); const shown = useMemo(() => extra.length ? shownGraph(graph, { ...settings, near: 0 }, chosen, extra) : chosenGraph, [graph, settings, chosen, extra, chosenGraph]);
	const mark = useMemo(() => (node: { id: string }) => checks.worst.get(Number(node.id)), [checks]);
	const within = useMemo(() => { const area = section && shown.areas?.indexOf(graph.architectures[section.architecture].name); return picked.length ? { ids: picked.map(String), area, picked: `${filterKey} ${sectionKey?.id ?? ''} ${sectionKey?.part ?? ''}` } : summary && section ? { ids: summary.items.map(String), area } : undefined; }, [summary, pickedKey]);
	const toggle = (level: Level) => { const next = { ...only, [level]: !filter.includes(level) }; setOnly(next); setWay(undefined); setWayFrom(undefined); if (choice.near) { choose({ near: 0 }); } if (next[level]) { setChosenId(undefined); setTab('checks'); setFolded(false); } };
	/** Goes into a section, or out of it again. */
	const enter = (next: Section | undefined) => { setWay(undefined); setWayFrom(undefined); setChosenId(undefined); setQuery(''); setTab('item'); if (choice.near) { choose({ near: 0 }); } if (!next) { setSectionKey(undefined); return; } const own = graph.architectures[next.architecture]; if (known && known !== own.architectureId) { choose({ architecture: '' }); } setSectionKey({ id: own.architectureId, ...(next.group === undefined ? {} : { part: own.groups[next.group] }) }); setFolded(false); };
	/** From a part to its architecture, and from there to everything. */
	const leave = () => enter(section?.group !== undefined ? { architecture: section.architecture } : undefined);
	const asked = useDeferredValue(query); const found = useMemo(() => findItems(graph, asked), [graph, asked]); const gaps = useMemo(() => openPoints(graph, known).filter(({ kind }) => kind !== 'missing'), [graph, known]); const count = gaps.reduce((sum, { points }) => sum + points.length, 0);
	const goTo = (from: string, at: number) => {
		const start = graph.items.findIndex(item => item.id === from); setWayFrom(undefined); setQuery(''); if (start < 0 || start === at) { return; } const found = wayBetween(graph, start, at); setTab('item'); setFolded(false);
		setWay(found ? { items: found.map(step => graph.items[step].id) } : { items: [], none: `Nothing connects ${shortName(graph.items[start])} and ${shortName(graph.items[at])}.` });
	};
	const pick = (at: number, tabToo = true) => { if (wayFrom !== undefined) { goTo(wayFrom, at); return; } setWay(undefined); setChosenId(graph.items[at].id); setQuery(''); if (tabToo) { setTab('item'); setFolded(false); } };
	/** From a list, where the person cannot see where the item is in the picture. */
	const find = (at: number, tabToo = true) => { pick(at, tabToo); if (wayFrom === undefined) { setCentre(choice.near ? undefined : { id: String(at) }); } };
	const about = (node: { id: string }) => <Brief graph={graph} at={Number(node.id)} checks={checks}/>;
	/** Shows a block in the code after one click, but not after two. */
	const waiting = useRef<{ readonly id: string; readonly timer: ReturnType<typeof setTimeout> }>(undefined); useEffect(() => () => clearTimeout(waiting.current?.timer), []);
	const follow = (at: number) => { const { id } = graph.items[at]; const again = waiting.current?.id === id; clearTimeout(waiting.current?.timer); waiting.current = undefined; if (!again && choice.follow && wayFrom === undefined && isInCode(graph.items[at])) { waiting.current = { id, timer: setTimeout(() => { waiting.current = undefined; post({ type: 'follow', id }); }, TWICE_MS) }; } };
	const nothing = () => { if (wayFrom !== undefined) { setWayFrom(undefined); } else if (way) { setWay(undefined); } else if (chosenId !== undefined) { setChosenId(undefined); if (choice.near) { choose({ near: 0 }); } } else if (filter.length) { setOnly({ error: false, warning: false }); } else if (section) { leave(); } };
	useEffect(() => { if (chosenId !== undefined && chosen === undefined) { setChosenId(undefined); } }, [chosenId, chosen]);
	return <>
		<header className="graph-bar">
			<label className="graph-search"><Search size={14}/><input type="search" value={query} placeholder="Search the project" aria-label="Find in the project" maxLength={200} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && found.length) { find(found[0]); } if (event.key === 'Escape') { setQuery(''); } }}/></label>
			<button type="button" className="tab-tool" aria-label="Read again" title="Read again" onClick={() => post({ type: 'refresh' })}><RefreshCw size={15}/></button><button type="button" className="tab-tool is-wide" aria-label="Open in a tab" title="Open in a tab" onClick={() => post({ type: 'wide' })}><Maximize2 size={15}/></button>
			<select aria-label="Architecture" value={known} onChange={event => { setSectionKey(undefined); choose({ architecture: event.target.value }); }}><option value="">Whole project</option>{graph.architectures.map(item => <option key={item.architectureId} value={item.architectureId}>{item.name}{item.unavailable ? ' (not available)' : item.architectureId === open ? ' (open)' : ''}{wrongIn(checks, item.architectureId)}</option>)}</select>
			<select aria-label="Colours by" title="Colours by" value={choice.colours} onChange={event => choose({ colours: event.target.value as Colouring })}>{colourings.map(id => <option key={id} value={id}>{colourNames[id]}</option>)}</select>
		</header>
		{query.trim() && <ul className="graph-found" aria-label="Found">{found.length ? found.slice(0, FOUND).map(at => <li key={at}><Row graph={graph} at={at} look={looks(at)} level={checks.worst.get(at)} onPick={find}/></li>) : <li className="graph-none">Nothing in this project has all of these words.</li>}{found.length > FOUND && <li className="graph-none">And {found.length - FOUND} more. Add a word to narrow it down.</li>}</ul>}
		<div className="graph-stage graph-view"><PageGraph graph={shown} around={chosen === undefined ? undefined : String(chosen)} centre={centre} way={wayIds} within={within} mark={mark} onArea={area => { const architecture = graph.architectures.findIndex(item => item.name === shown.areas?.[area]); if (architecture >= 0) { enter({ architecture }); } }} look={looked} forces={forces} settings={choice} onLooks={choose} about={about} actions={node => <GoTo item={graph.items[Number(node.id)]}/>} dark={dark} label="The project" showing={showing} onSettings={() => setShowing(!showing)} onOpen={(node, beside) => { const at = Number(node.id); if (beside) { post({ type: 'show', id: graph.items[at].id }); } else { follow(at); pick(at); } }} onWay={node => { if (chosenId === undefined) { pick(Number(node.id)); } else { goTo(chosenId, Number(node.id)); } }} onNothing={nothing}/>
			<div className="graph-filter" role="group" aria-label="Show only">{levels.map(level => { const count = countOf(here, level); return count > 0 && <button type="button" key={level} aria-pressed={filter.includes(level)} title={filter.includes(level) ? 'Show everything again' : `Show only what has ${level === 'error' ? 'an error' : 'a warning'}`} onClick={() => toggle(level)}><Sign level={level}/>{count.toLocaleString('en-GB')}<span> {count === 1 ? level : levelNames[level].toLowerCase()}</span></button>; })}{!here.length && !checks.unchecked.length && <span className="graph-fine"><Tick size={13}/>No errors</span>}</div>
			{wayFrom !== undefined && <p className="graph-ask" role="status">Click where the way has to end, or search for it.<button type="button" onClick={() => setWayFrom(undefined)}>Stop</button></p>}
			{!shown.nodes.length && <p className="graph-empty" role="status">Nothing to show with these settings.</p>}{showing && <Settings choice={choice} onClose={() => setShowing(false)}/>}</div>
		{graph.leftOut > 0 && <p className="graph-note">This project is very large. {graph.leftOut} items are left out of the picture. Agents still find them.</p>}
		<section className={'graph-details' + (folded ? ' is-folded' : '')}>
			<nav role="tablist" aria-label="Details">{([['item', 'Details'], ['checks', `Issues${here.length ? ` (${here.length.toLocaleString('en-GB')})` : ''}`], ['open', `To improve${count ? ` (${count})` : ''}`], ['work', 'Work']] as const).map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id && !folded} onClick={() => { setFolded(tab === id && !folded); setTab(id); }}>{label}</button>)}<button type="button" className="tab-tool" aria-label={folded ? 'Show the details' : 'Hide the details'} title={folded ? 'Show the details' : 'Hide the details'} aria-expanded={!folded} onClick={() => setFolded(!folded)}><ChevronDown size={15}/></button></nav>
			{!folded && <div role="tabpanel">{tab === 'item' ? way ? <Way graph={graph} way={wayShown} none={way.none} looks={looks} onPick={find} onClose={() => setWay(undefined)}/> : chosen === undefined ? summary && section ? <InSection graph={graph} section={section} summary={summary} looks={looks} onPick={find} onEnter={enter} onLeave={leave} onPoints={() => setTab('open')} checks={checks}/> : <Overview graph={graph} architecture={known} looks={looks} checks={checks} onPick={find} onEnter={enter}/> : <Details graph={graph} at={chosen} looks={looks} checks={checks} choice={choice} onPick={find} onWay={() => setWayFrom(graph.items[chosen].id)} onClose={() => { setChosenId(undefined); choose({ near: 0 }); }}/> : tab === 'checks' ? <Issues graph={graph} checks={checks} here={here} listed={listed} filter={filter} architecture={section ? graph.architectures[section.architecture].architectureId : known} onAll={() => setOnly({ error: false, warning: false })} onPick={at => find(at, false)}/> : tab === 'open' ? <Gaps graph={graph} gaps={gaps} onPick={at => find(at, false)} several={!known && graph.architectures.length > 1}/> : <Work graph={graph} architecture={known}/>}</div>}
		</section>
	</>;
}

function Row({ graph, at, look, note, level, onPick }: { graph: ProjectGraph; at: number; look: Look; /** What is wrong with it. */ level?: Level; /** In place of where it is. */ note?: string; onPick: (at: number) => void }) {
	const item = graph.items[at]; const place = item.architecture === undefined ? item.path : graph.architectures[item.architecture].name;
	return <button type="button" className="graph-row" title={`${item.address ?? item.title}\n${item.path}`} onClick={() => onPick(at)}><i style={{ color: look.colour }} className={markOf(look)}/><span>{shortName(item)}</span>{level && <Sign level={level} size={12}/>}<small>{note ?? place}</small></button>;
}
const wrongIn = ({ all }: Checks, architectureId: string) => { const words = inWords(all.filter(check => check.architectureId === architectureId)); return words && `: ${words}`; };

/** What to know about an item at a glance, for the card beside it. */
function Brief({ graph, at, checks }: { graph: ProjectGraph; at: number; checks: Checks }) {
	const item = graph.items[at]; const tied = useMemo(() => item && around(graph, at), [graph, at]); if (!item || !tied) { return null; } const place = item.architecture === undefined ? [typeAt(item.path)?.label, item.path].filter(Boolean).join(': ') : graph.architectures[item.architecture].name; const written = isWrittenKind(item.kind); const open = graph.architectures.flatMap(own => own.points.filter(point => point.about.includes(at) && point.kind !== 'turnedDown' && point.kind !== 'missing')); const wrong = checks.all.filter(check => check.at === at);
	const count = (number: number, text: string) => number > 0 && <span key={text}>{text} <b>{number}</b></span>; const counts = written ? [count(tied.uses.length, 'Names'), count(tied.pages.length, 'Links to')] : [count(tied.uses.length, 'Refers to'), count(tied.usedBy.length, 'Used by'), count(tied.writtenIn.length, 'Written about in')];
	return <><span>{item.address && item.address !== shortName(item) ? `${item.address} in ${place}` : place}</span><p>{counts}</p>{wrong.slice(0, 3).map(check => <span className={`graph-wrong is-${check.level}`} key={check.id}><Sign level={check.level} size={12}/>{check.text}</span>)}{wrong.length > 3 && <span>And {wrong.length - 3} more.</span>}{open.slice(0, 2).map(point => <em key={point.kind + point.text}>{point.text}</em>)}{item.changed && <span>{item.changed.who}: {item.changed.what}</span>}</>;
}
/** The places an item can be shown in. */
function GoTo({ item }: { item: GraphItem | undefined }) {
	return item && <>{isInCode(item) && <button type="button" onClick={() => post({ type: 'file', id: item.id })}><FileCode2 size={14}/>Go to code</button>}{isOnCanvas(item) && <button type="button" onClick={() => post({ type: 'show', id: item.id })}><Frame size={14}/>{item.kind === 'note' ? 'Open the canvas' : 'Go to canvas'}</button>}{!isInCode(item) && !isOnCanvas(item) && <button type="button" onClick={() => post({ type: 'show', id: item.id })}><FileText size={14}/>{item.kind === 'text' ? 'Open file' : 'Open page'}</button>}</>;
}
const isWrittenKind = (kind: GraphItem['kind']) => kind === 'page' || kind === 'section' || kind === 'note';

/** Sections to go into, each with how large it is. */
function Sections({ label, all, wrong, onEnter }: { label: string; all: readonly { readonly section: Section; readonly name: string; readonly count: number }[]; /** What is wrong in one of them. */ wrong?: (section: Section) => readonly PlacedCheck[]; onEnter: (section: Section) => void }) {
	const most = Math.max(1, ...all.map(({ count }) => count)); return all.length > 0 && <><h3>{label}</h3><ul>{all.slice(0, 14).map(({ section, name, count }) => <li key={`${section.architecture}/${section.group}`}><button type="button" className="graph-row graph-section" title={`Go into ${name}`} onClick={() => onEnter(section)}><span>{name}</span>{wrong && <Signs checks={wrong(section)}/>}<b className="graph-share"><i style={{ width: `${count / most * 100}%` }}/></b><small>{count.toLocaleString('en-GB')}</small></button></li>)}</ul></>;
}
const wrongWithin = (graph: ProjectGraph, checks: Checks) => ({ architecture, group }: Section) => checks.all.filter(check => check.architecture === architecture && (group === undefined || check.at !== undefined && graph.items[check.at].group === group));
const inSections = (graph: ProjectGraph) => { const counts = graph.architectures.map(() => 0); for (const { architecture } of graph.items) { if (architecture !== undefined) { counts[architecture]++; } } return counts.map((count, architecture) => ({ section: { architecture }, name: graph.architectures[architecture].name, count })).filter(({ count }) => count).sort((a, b) => b.count - a.count); };

/** One architecture or part, taken apart: what is in it, what it hangs on, and what is open. */
function InSection({ graph, section, summary, looks, checks, onPick, onEnter, onLeave, onPoints }: { graph: ProjectGraph; section: Section; summary: SectionSummary; looks: (at: number) => Look; checks: Checks; onPick: (at: number) => void; onEnter: (section: Section) => void; onLeave: () => void; onPoints: () => void }) {
	const kinds = useMemo(() => { const out = new Map<string, { look: Look; count: number }>(); for (const at of summary.items) { const look = looks(at); const held = out.get(look.label); if (held) { held.count++; } else { out.set(look.label, { look, count: 1 }); } } return [...out.values()].sort((a, b) => b.count - a.count); }, [summary, looks]); const up = section.group === undefined ? 'the whole project' : graph.architectures[section.architecture].name;
	return <article><header><button type="button" className="tab-tool" aria-label={`Back to ${up}`} title={`Back to ${up}`} onClick={onLeave}><ChevronLeft size={16}/></button><div><h2>{summary.name}</h2><p>{section.group === undefined ? 'Architecture' : `Part of ${up}`}: {summary.items.length.toLocaleString('en-GB')} items, {summary.links.toLocaleString('en-GB')} links inside, {summary.out.toLocaleString('en-GB')} to elsewhere</p></div></header>
		<div className="graph-bar-kinds" role="img" aria-label={kinds.map(({ look, count }) => `${look.label}: ${count}`).join(', ')}>{kinds.map(({ look, count }) => <i key={look.label} title={`${look.label}: ${count}`} style={{ flexGrow: count, background: look.colour }}/>)}</div>
		<ul className="graph-kinds">{kinds.map(({ look, count }) => <li key={look.label}><i style={{ background: look.colour }} className={markOf(look)}/>{look.label}<small>{count}</small></li>)}</ul>
		{summary.points.length > 0 && <button type="button" className="graph-open" onClick={onPoints}>{summary.points.length === 1 ? '1 thing to improve here' : `${summary.points.length} things to improve here`}</button>}
		<Sections label="Parts" all={summary.parts} wrong={wrongWithin(graph, checks)} onEnter={onEnter}/>
		{summary.busy.length > 0 && <><h3>Most connected</h3><ul>{summary.busy.map(({ at, links }) => <li key={at}><Row graph={graph} at={at} look={looks(at)} note={`${links} links`} level={checks.worst.get(at)} onPick={onPick}/></li>)}</ul></>}
		<Sections label="Linked to" all={summary.beside.map(({ section, name, links }) => ({ section, name, count: links }))} onEnter={onEnter}/>
		{summary.written.length > 0 && <><h3>Written about in<small>{summary.written.length}</small></h3><ul>{summary.written.slice(0, ROWS).map(at => <li key={at}><Row graph={graph} at={at} look={looks(at)} onPick={onPick}/></li>)}</ul></>}</article>;
}

/** What there is to see before anything is chosen. */
function Overview({ graph, architecture, looks, checks, onPick, onEnter }: { graph: ProjectGraph; architecture: string; looks: (at: number) => Look; checks: Checks; onPick: (at: number) => void; onEnter: (section: Section) => void }) {
	const busy = useMemo(() => busiest(graph, architecture), [graph, architecture]); const only = graph.architectures.findIndex(item => item.architectureId === architecture); const inside = graph.items.filter(item => only < 0 || item.architecture === only); const blocks = inside.filter(item => item.kind === 'block').length; const pages = graph.items.filter(item => item.kind === 'page').length;
	return <article><p className="graph-changed">{[only < 0 && graph.architectures.length > 1 ? `${graph.architectures.length} architectures` : '', `${blocks.toLocaleString('en-GB')} ${blocks === 1 ? 'resource' : 'resources'}`, only < 0 ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : ''].filter(Boolean).join(', ')}</p>
		<Sections label={only < 0 && graph.architectures.length > 1 ? 'Go into' : 'Parts'} all={only < 0 && graph.architectures.length > 1 ? inSections(graph) : sectionOf(graph, { architecture: Math.max(0, only) })?.parts ?? []} wrong={wrongWithin(graph, checks)} onEnter={onEnter}/>
		{busy.length > 0 && <><h3>Most connected</h3><ul>{busy.map(({ at, links }) => <li key={at}><Row graph={graph} at={at} look={looks(at)} level={checks.worst.get(at)} note={only < 0 && graph.architectures.length > 1 ? `${graph.architectures[graph.items[at].architecture!].name} · ${links}` : `${links} links`} onPick={onPick}/></li>)}</ul></>}
		<p className="graph-none">Click a resource to see its links and its code. Double-click goes close to it. Shift and click a second one for the way between them. Ctrl and click goes to the canvas.</p></article>;
}

function Way({ graph, way, none, looks, onPick, onClose }: { graph: ProjectGraph; way?: readonly number[]; none?: string; looks: (at: number) => Look; onPick: (at: number) => void; onClose: () => void }) {
	const refers = useMemo(() => new Set(graph.edges.map(([from, to]) => `${from},${to}`)), [graph]);
	const said = (from: number, to: number) => { const refersTo = refers.has(`${from},${to}`); const writes = graph.items[refersTo ? from : to].kind; return writes === 'block' || writes === 'value' ? refersTo ? 'refers to' : 'is used by' : refersTo ? 'names' : 'is named in'; };
	return <article><header><div><h2>{way ? `The way from ${shortName(graph.items[way[0]])} to ${shortName(graph.items[way.at(-1)!])}` : 'No way'}</h2>{way && <p>{way.length - 1} {way.length === 2 ? 'step' : 'steps'}</p>}</div><button type="button" className="tab-tool" aria-label="Close the way" title="Close the way" onClick={onClose}><X size={15}/></button></header>
		{way ? <ol className="graph-way">{way.map((at, step) => <li key={at}>{step > 0 && <small>{said(way[step - 1], at)}</small>}<Row graph={graph} at={at} look={looks(at)} onPick={onPick}/></li>)}</ol> : <p className="graph-none">{none ?? 'It is not there any more.'}</p>}</article>;
}

const kindNames: Record<GraphItem['kind'], string> = { block: 'Terraform', value: 'Variable or output', page: 'Page', section: 'Page', note: 'Note on the canvas', text: 'File' };
const when = (at: string) => { const time = new Date(at); return Number.isNaN(time.getTime()) ? at : time.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); };
function Details({ graph, at, looks, checks, choice, onPick, onWay, onClose }: { graph: ProjectGraph; at: number; looks: (at: number) => Look; checks: Checks; choice: GraphChoice; onPick: (at: number) => void; onWay: () => void; onClose: () => void }) {
	const item = graph.items[at]; const own = item.architecture === undefined ? undefined : graph.architectures[item.architecture]; const tied = useMemo(() => around(graph, at), [graph, at]); const part = item.group === undefined ? undefined : own?.groups[item.group];
	const points = graph.architectures.flatMap(({ points }, architecture) => points.filter(point => point.about.includes(at) && point.kind !== 'missing').map(point => ({ ...point, architecture }))); const terraform = isInCode(item); const wrong = checks.all.filter(check => check.at === at);
	const list = (label: string, all: readonly number[]) => all.length > 0 && <><h3>{label}<small>{all.length}</small></h3><ul>{all.slice(0, ROWS).map(other => <li key={other}><Row graph={graph} at={other} look={looks(other)} level={checks.worst.get(other)} onPick={onPick}/></li>)}{all.length > ROWS && <li className="graph-none">And {all.length - ROWS} more.</li>}</ul></>;
	return <article>
		<header><div><h2>{item.address ?? item.title}</h2><p>{kindNames[item.kind]}{own && ` in ${own.name}`}{' · '}{item.path}{terraform && `:${item.line}`}</p></div><button type="button" className="tab-tool" aria-label="Choose nothing" title="Choose nothing" onClick={onClose}><X size={15}/></button></header>
		<div className="graph-actions"><GoTo item={item}/><button type="button" onClick={() => post({ type: 'ask', id: item.id })}><Bot size={14}/>Ask the AI</button><button type="button" title="How this is connected to something else" onClick={onWay}><Route size={14}/>Find the way to…</button>
			<label><span>Show</span><select aria-label="How much of the graph is shown" value={choice.near} onChange={event => choose({ near: Number(event.target.value) })}><option value={0}>everything</option>{[1, 2, 3, 4].map(step => <option key={step} value={step}>{step === 1 ? '1 step around it' : `${step} steps around it`}</option>)}</select></label></div>
		{item.changed && <p className="graph-changed"><b>{item.changed.who}</b> changed it last, {when(item.changed.at)}: {item.changed.what}</p>}{part && part !== item.address && <p className="graph-changed">Part of the design around <b>{part}</b></p>}
		{wrong.length > 0 && <><h3>Errors and warnings<small>{wrong.length}</small></h3><ul className="graph-points">{wrong.map(check => <CheckRow key={check.id} graph={graph} check={check} bare/>)}</ul></>}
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

/** One error or warning, with where it is and what can be done with it. */
function CheckRow({ graph, check, named, bare, onPick }: { graph: ProjectGraph; check: PlacedCheck; /** Says which architecture it is about. */ named?: boolean; /** Beside its own item, which needs no name. */ bare?: boolean; onPick?: (at: number) => void }) {
	const { at, text, path, line, field, source } = check; const item = at === undefined ? undefined : graph.items[at]; const place = [named && graph.architectures[check.architecture].name, path && path + (line ? `:${line}` : ''), field && `field ${field}`, source].filter(Boolean).join(' · '); const code = () => post({ type: 'check', id: check.id, form: false });
	const said = <><Sign level={check.level}/><span>{!bare && item && <b>{shortName(item)}</b>}{text}<small>{place}</small></span></>;
	return <li>{bare ? <p className="graph-point graph-check-row">{said}</p> : <button type="button" className="graph-point graph-check-row" title={at === undefined ? 'It is about a part of the file that is not in the graph. Click for the code.' : 'Show it in the graph'} onClick={() => { if (at === undefined) { code(); } else { onPick?.(at); } }}>{said}</button>}
		{check.resourceId && <button type="button" className="tab-tool" aria-label="Go to the form" title={field ? 'Go to this field in the form' : 'Go to the form'} onClick={() => post({ type: 'check', id: check.id, form: true })}><Frame size={14}/></button>}{path && <button type="button" className="tab-tool" aria-label="Go to code" title="Go to code" onClick={code}><FileCode2 size={14}/></button>}<button type="button" className="tab-tool" aria-label="Let an agent fix this" title="Let an agent fix this" onClick={() => post({ type: 'fix', architectureId: check.architectureId, id: check.id })}><Bot size={15}/></button></li>;
}

/** All errors and warnings of what somebody looks at. */
function Issues({ graph, checks, here, listed, filter, architecture, onAll, onPick }: { graph: ProjectGraph; checks: Checks; here: readonly PlacedCheck[]; listed: readonly PlacedCheck[]; filter: readonly Level[]; architecture: string; onAll: () => void; onPick: (at: number) => void }) {
	const several = !architecture && graph.architectures.length > 1; const owners = [...new Set(listed.map(check => check.architecture))]; const unchecked = checks.unchecked.filter(at => !architecture || graph.architectures[at].architectureId === architecture).map(at => graph.architectures[at].name);
	const note = unchecked.length > 0 && <p className="graph-none">Not checked: {unchecked.slice(0, 6).join(', ')}{unchecked.length > 6 && ` and ${unchecked.length - 6} more`}. {unchecked.length === 1 ? 'Open it to check it.' : 'Open one to check it.'}</p>;
	if (!here.length) { return <>{!note && <p className="graph-none">No errors and no warnings. The files were checked without a cloud account, so a deployment can still find something.</p>}{note}</>; }
	return <div className="graph-gaps">{filter.length > 0 && <p className="graph-only">Only {filter.map(level => levelNames[level].toLowerCase()).join(' and ')} are shown.<button type="button" onClick={onAll}>Show all</button></p>}
		<div className="graph-give">{owners.slice(0, 4).map(at => <button type="button" key={at} onClick={() => post({ type: 'fix', architectureId: graph.architectures[at].architectureId, ...(filter.length === 1 ? { level: filter[0] } : {}) })}><Bot size={14}/>{several ? `Let an agent fix ${graph.architectures[at].name}` : 'Let an agent fix these'}</button>)}</div>
		{levels.map(level => { const own = listed.filter(check => check.level === level); return own.length > 0 && <section key={level}><h3><Sign level={level}/>{levelNames[level]}<small>{own.length}</small></h3><ul className="graph-points">{own.slice(0, ROWS).map(check => <CheckRow key={check.id} graph={graph} check={check} named={several} onPick={onPick}/>)}{own.length > ROWS && <li className="graph-none">And {own.length - ROWS} more.</li>}</ul></section>; })}{note}</div>;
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

const sizeNames: Record<Sizing, string> = { links: 'Its links', reach: 'What a change reaches', same: 'All the same' };
const looksOnly = ['follow', 'deep', 'turning', 'flow', 'arrows', 'sizes', 'names', 'text', 'dots', 'lines', 'distance', 'push'] as const; const looksFirst = Object.fromEntries(looksOnly.map(key => [key, firstChoice[key]]));
function Settings({ choice, onClose }: { choice: GraphChoice; onClose: () => void }) {
	const check = (key: 'pages' | 'values' | 'notes' | 'shared' | 'arrows' | 'turning' | 'flow' | 'follow', label: string) => <GraphCheck label={label} checked={choice[key]} onChange={value => choose({ [key]: value })}/>;
	const slide = (key: keyof typeof choiceRanges, label: string, shown?: (value: number) => string) => <GraphSlide label={label} range={choiceRanges[key]} value={choice[key]} first={firstChoice[key]} shown={shown} onChange={value => choose({ [key]: value })}/>;
	return <aside className="graph-settings" aria-label="Graph settings" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}><header><b>Graph settings</b><button type="button" className="tab-tool" aria-label="Start again" title="Back to how the graph starts" onClick={() => choose(looksFirst)}><RotateCcw size={15}/></button><button type="button" className="tab-tool" aria-label="Close" title="Close" autoFocus onClick={onClose}><X size={16}/></button></header>
		<div>
			<section><GraphSegments label="View" options={[['2D', '2D'], ['3D', '3D']]} value={choice.deep ? '3D' : '2D'} onChange={value => choose({ deep: value === '3D' })}/>{choice.deep && check('turning', 'Turn slowly')}{check('flow', 'Moving lights on links')}</section>
			<section><GraphTitles names={choice.names} onChange={names => choose({ names })}/>{slide('text', 'Size of titles')}</section>
			<section><h2>Dots and lines</h2><label className="graph-pick"><span>Size by</span><select value={choice.sizes} onChange={event => choose({ sizes: event.target.value as Sizing })}>{sizings.map(id => <option key={id} value={id}>{sizeNames[id]}</option>)}</select></label>{slide('dots', 'Dots')}{slide('lines', 'Lines')}{check('arrows', 'Arrows')}</section>
			<section><h2>Spacing</h2>{slide('distance', 'Length of links', value => inPercent(value / firstChoice.distance))}{slide('push', 'Push apart')}</section>
			<section><h2>Show</h2>{check('pages', 'Pages')}{check('notes', 'Notes on the canvas and files')}{check('values', 'Variables and outputs')}{check('shared', 'Blocks that nearly everything uses')}</section>
			<section><h2>Clicks</h2>{check('follow', 'A click shows the code')}</section>
		</div></aside>;
}
