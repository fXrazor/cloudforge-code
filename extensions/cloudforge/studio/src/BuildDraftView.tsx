/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef } from 'react';
import { getBezierPath, Panel, useReactFlow, ViewportPortal } from '@xyflow/react';
import { Check, LoaderCircle, Scan, X } from 'lucide-react';
import type { BuildDraft } from '../../src/canvas/studioAi.ts';
import { draftPlayers } from './agentPlayers.ts';
import { AgentPlayers } from './AgentPlayers.tsx';
import { draftDrawing, draftView } from './buildDraftLayout.ts';
import { floatingAnchors } from './connectionGeometry.ts';
import { viewToShow } from './fitCanvas.ts';
import type { Architecture } from './model.ts';
import './buildDraft.css';

const label = (type: string) => type.replace(/^[a-z]+_/, '').replaceAll('_', ' ');

const around = (boxes: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[]) => {
	const x = Math.min(...boxes.map(box => box.x)); const y = Math.min(...boxes.map(box => box.y));
	return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
};

/**
 * A design while the AI writes it. Each block shows as soon as it is finished, where the canvas will put it. It is drawn
 * over the canvas and is never part of it, so nothing can be saved or undone by accident before the person applies it.
 */
export function BuildDraftView({ draft, architecture, onAction }: { draft: BuildDraft; architecture: Architecture; onAction: (action: 'changeApply' | 'changeDiscard') => void }) {
	const flow = useReactFlow();
	const bar = useRef<HTMLDivElement>(null);
	const { boxes, grown, lines } = useMemo(() => draftDrawing(draft.nodes, architecture), [draft.nodes, architecture]);
	const show = () => {
		const pane = bar.current?.closest('.react-flow')?.getBoundingClientRect();
		if (!pane || !boxes.length) { return undefined; }
		const to = draftView(boxes, pane, document.querySelector('.studio-assistant')?.getBoundingClientRect());
		void flow.setViewport(to, { duration: 240 });
		return to;
	};
	// On an empty canvas the view grows with the design until the person moves it. Where something is drawn already, they
	// are looking at that, so the view stays and the bar offers to go there.
	const empty = !architecture.resources.length && !architecture.items.length;
	const following = useRef<{ x: number; y: number; zoom: number; until: number }>(undefined);
	useEffect(() => {
		if (!empty || !boxes.length) { return; }
		const now = flow.getViewport(); const last = following.current;
		if (last && performance.now() > last.until && Math.abs(last.x - now.x) + Math.abs(last.y - now.y) + Math.abs(last.zoom - now.zoom) > 0.5) { return; }
		const pane = bar.current?.closest('.react-flow')?.getBoundingClientRect();
		// Another block that can be seen where it is needs no move. The chat may cover it, so with a chat the view follows.
		if (last && pane && !document.querySelector('.studio-assistant') && !viewToShow(around(boxes), last, pane)) { return; }
		const to = show();
		if (to) { following.current = { ...to, until: performance.now() + 300 }; }
	}, [boxes, flow, empty]);
	const players = useMemo(() => draftPlayers(draft), [draft]);
	const places = useMemo(() => new Map(boxes.map(box => [box.address, box])), [boxes]);
	const colours = useMemo(() => new Map(draft.nodes.map(node => [node.address, players.find(player => player.agent === node.by)?.colour])), [draft.nodes, players]);
	const count = draft.nodes.length;
	const busy = draft.state !== 'ready';
	const status = draft.state === 'writing' ? count ? `${count} ${count === 1 ? 'block' : 'blocks'} so far` : 'Starting…'
		: draft.state === 'checking' ? 'Checking it…' : draft.state === 'applying' ? 'Applying…' : `${count} ${count === 1 ? 'block' : 'blocks'}, not applied yet`;
	return <>
		<ViewportPortal>
			<svg className="build-lines" aria-hidden="true">{lines.map(({ source, target, from, to }) => <path key={source + '>' + target} d={getBezierPath(floatingAnchors(from, to))[0]}/>)}</svg>
			{grown.map(box => <div key={'grown ' + box.address} className="build-block is-box is-grown" aria-hidden="true" style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height, zIndex: box.depth }}/>)}
			{boxes.map(box => <div key={box.address} className={'build-block' + (box.container ? ' is-box' : '') + (box.isNew ? '' : ' is-changed') + (colours.get(box.address) === undefined ? '' : ' colour-' + colours.get(box.address))} role="note" aria-label={`${box.isNew ? 'New' : 'Changed'}: ${box.address}${box.copies ? `, ${box.copies} copies` : ''}`}
				style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height, zIndex: box.container ? box.depth : 40 }}>
				<strong>{box.name}</strong><small>{label(box.type)}</small>{box.copies && <span className="build-copies" aria-hidden="true">×{box.copies}</span>}
			</div>)}
		</ViewportPortal>
		{!!players.length && <AgentPlayers players={players} boxOf={address => places.get(address)}/>}
		<Panel ref={bar} position="top-center" className="build-bar nopan">
			{busy && <LoaderCircle size={16} className="build-spin" aria-hidden="true"/>}
			<span role="status"><strong>{draft.title || 'Building'}</strong> {status}</span>
			{!empty && boxes.length > 0 && <button type="button" onClick={show}><Scan size={15}/> Show</button>}
			{draft.state === 'ready' && <>
				<button type="button" className="primary" onClick={() => onAction('changeApply')}><Check size={15}/> Apply</button>
				<button type="button" onClick={() => onAction('changeDiscard')}><X size={15}/> Discard</button>
			</>}
		</Panel>
	</>;
}
