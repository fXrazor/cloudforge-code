/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Panel, useReactFlow, useViewport, ViewportPortal } from '@xyflow/react';
import { MousePointer2 } from 'lucide-react';
import { CURSOR_IDLE_FADE_MS, inDrawingOrder, playerPlaces, walkRoundKey, type PlayerBox } from './agentPlayers.ts';
import type { Architecture } from './model.ts';
import type { HostCanvasAgentPlayer } from './webviewBridge.ts';

type BoxOf = (address: string) => PlayerBox | undefined;

/** The time between two blocks of one change, so that a large one is shown within a few seconds. */
const stepMs = (blocks: number) => Math.min(180, 2400 / blocks);
/** Where the arrow points in a block. In a large container it stays near the name. */
const tip = (box: PlayerBox) => ({ x: box.x + Math.min(box.width * 0.7, 160), y: box.y + Math.min(box.height * 0.7, 70) });

/** The arrow of one agent. It goes past every block the agent changed, waits at the last, then gently fades once idle. */
function AgentCursor({ player: { agent, colour, doing, at }, boxOf, zoom, followed }: { player: HostCanvasAgentPlayer; boxOf: BoxOf; zoom: number; followed: boolean }) {
	// Key on the set of addresses (not their current spatial order) and freeze the walk path for this
	// round so dragging a block on the canvas later never re-sorts `at` and replays the agent's walk.
	const round = walkRoundKey(at);
	const frozen = useRef<{ round: string; path: readonly string[] }>({ round: '', path: [] });
	if (frozen.current.round !== round) { frozen.current = { round, path: at }; }
	const path = frozen.current.path;
	const [walk, setWalk] = useState({ round, stop: 0 });
	const stop = walk.round === round ? walk.stop : 0;
	const [idle, setIdle] = useState(false);
	useEffect(() => {
		if (stop >= path.length - 1) { return; }
		const timer = setTimeout(() => setWalk({ round, stop: stop + 1 }), stepMs(path.length));
		return () => clearTimeout(timer);
	}, [round, stop, path.length]);
	useEffect(() => {
		setIdle(false);
		if (followed || stop < path.length - 1 || !path.length) { return; }
		const timer = setTimeout(() => setIdle(true), CURSOR_IDLE_FADE_MS);
		return () => clearTimeout(timer);
	}, [round, doing, followed, stop, path.length]);
	const box = path.length ? boxOf(path[stop]) : undefined;
	if (!box) { return null; }
	const { x, y } = tip(box);
	return <div className={'agent-cursor colour-' + colour + (idle ? ' is-idle' : '')} style={{ transform: `translate(${x}px, ${y}px)` }} aria-hidden="true">
		<div style={{ transform: `scale(${1 / zoom})` }}><MousePointer2 size={20}/><span>{agent}</span></div>
	</div>;
}

/** The agents on the canvas, as on a shared board: an arrow for each, and a list to follow one of them. */
export function AgentPlayers({ players, boxOf }: { players: readonly HostCanvasAgentPlayer[]; boxOf: BoxOf }) {
	const flow = useReactFlow();
	const { zoom } = useViewport();
	const list = useRef<HTMLDivElement>(null);
	const [followed, setFollowed] = useState('');
	const address = players.find(player => player.agent === followed)?.at.at(-1);
	const box = address === undefined ? undefined : boxOf(address);
	const target = box && tip(box);
	useEffect(() => {
		if (target) { void flow.setCenter(target.x, target.y, { zoom: Math.min(1.2, Math.max(0.6, flow.getZoom())), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500 }); }
	}, [flow, followed, target?.x, target?.y]);
	// Whoever moves the canvas wants to look elsewhere.
	useEffect(() => {
		const canvas = list.current?.closest('.react-flow');
		if (!followed || !canvas) { return; }
		const stop = (event: Event) => { if (!list.current?.contains(event.target as Node)) { setFollowed(''); } };
		canvas.addEventListener('wheel', stop, true);
		canvas.addEventListener('pointerdown', stop, true);
		return () => { canvas.removeEventListener('wheel', stop, true); canvas.removeEventListener('pointerdown', stop, true); };
	}, [followed]);
	return <>
		<ViewportPortal>{players.map(player => <AgentCursor key={player.agent} player={player} boxOf={boxOf} zoom={zoom} followed={followed === player.agent}/>)}</ViewportPortal>
		<Panel ref={list} position="top-right" className="agent-players nopan nowheel" role="group" aria-label="Agents on this canvas">
			{players.map(({ agent, colour, doing, at }) => {
				const follows = followed === agent; const somewhere = at.some(address => boxOf(address));
				return <button key={agent} type="button" className={'colour-' + colour} aria-pressed={follows} disabled={!somewhere} onClick={() => setFollowed(follows ? '' : agent)}
					title={[!somewhere ? agent + ' has not worked on a block yet' : follows ? 'Stop following ' + agent : 'Follow ' + agent, doing].filter(Boolean).join('\n')}>
					<MousePointer2 size={13} aria-hidden="true"/>{agent}{doing && <small>{doing}</small>}
				</button>;
			})}
		</Panel>
	</>;
}

/** Agents that change the saved design. While they work, new blocks show up one after another. */
export function LiveAgentPlayers({ architecture, players }: { architecture: Architecture; players: readonly HostCanvasAgentPlayer[] }) {
	const places = useMemo(() => playerPlaces(architecture), [architecture]);
	const ordered = useMemo(() => players.map(player => ({ ...player, at: inDrawingOrder(player.at, places) })), [players, places]);
	const before = useRef({ places, name: architecture.name });
	useLayoutEffect(() => {
		const known = before.current; before.current = { places, name: architecture.name };
		if (known.name !== architecture.name || matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
		// The design can arrive before the news of who changed it, so this does not look at the agents.
		const waiting = new Map(inDrawingOrder([...places.keys()].filter(address => !known.places.has(address)), places).map((address, index, all) => [places.get(address)!.id, index * stepMs(all.length)] as const));
		// React Flow adds the elements a moment later, and hides them until it has measured them. One outside the view is never added.
		let tries = 0;
		const reveal = () => {
			for (const [id, delay] of waiting) {
				const element = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
				if (element) { element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay, fill: 'backwards' }); waiting.delete(id); }
			}
			if (waiting.size && ++tries < 30) { requestAnimationFrame(reveal); }
		};
		reveal();
	}, [places, architecture.name]);
	return <AgentPlayers players={ordered} boxOf={address => places.get(address)}/>;
}
