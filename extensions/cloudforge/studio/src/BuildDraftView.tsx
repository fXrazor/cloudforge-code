/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef } from 'react';
import { getBezierPath, Panel, useReactFlow, ViewportPortal } from '@xyflow/react';
import { Check, LoaderCircle, X } from 'lucide-react';
import type { BuildDraft } from '../../src/canvas/studioAi.ts';
import { draftPlayers } from './agentPlayers.ts';
import { AgentPlayers } from './AgentPlayers.tsx';
import { draftDrawing, draftView } from './buildDraftLayout.ts';
import { floatingAnchors } from './connectionGeometry.ts';
import type { Architecture } from './model.ts';
import './buildDraft.css';

const label = (type: string) => type.replace(/^[a-z]+_/, '').replaceAll('_', ' ');

/**
 * A design while the AI writes it. Each block shows as soon as it is finished, where the canvas will put it. It is drawn
 * over the canvas and is never part of it, so nothing can be saved or undone by accident before the person applies it.
 */
export function BuildDraftView({ draft, architecture, onAction }: { draft: BuildDraft; architecture: Architecture; onAction: (action: 'changeApply' | 'changeDiscard') => void }) {
	const flow = useReactFlow();
	const bar = useRef<HTMLDivElement>(null);
	const { boxes, lines } = useMemo(() => draftDrawing(draft.nodes, architecture), [draft.nodes, architecture]);
	// The view follows the design until the person moves it themselves.
	const seen = useRef('');
	useEffect(() => {
		const { x, y, zoom } = flow.getViewport();
		const now = [x, y, zoom].map(value => value.toFixed(2)).join();
		if (!boxes.length || seen.current && seen.current !== now) { return; }
		const pane = bar.current?.closest('.react-flow')?.getBoundingClientRect();
		if (!pane) { return; }
		const chat = document.querySelector('.studio-assistant')?.getBoundingClientRect();
		void flow.setViewport(draftView(boxes, pane, chat)).then(() => {
			const at = flow.getViewport();
			seen.current = [at.x, at.y, at.zoom].map(value => value.toFixed(2)).join();
		});
	}, [boxes, flow]);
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
			{boxes.map(box => <div key={box.address} className={'build-block' + (box.container ? ' is-box' : '') + (box.isNew ? '' : ' is-changed') + (colours.get(box.address) === undefined ? '' : ' colour-' + colours.get(box.address))} role="note" aria-label={`${box.isNew ? 'New' : 'Changed'}: ${box.address}`}
				style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height, zIndex: box.container ? box.depth : 40 }}>
				<strong>{box.name}</strong><small>{label(box.type)}</small>
			</div>)}
		</ViewportPortal>
		{!!players.length && <AgentPlayers players={players} boxOf={address => places.get(address)}/>}
		<Panel ref={bar} position="top-center" className="build-bar nopan">
			{busy && <LoaderCircle size={16} className="build-spin" aria-hidden="true"/>}
			<span role="status"><strong>{draft.title || 'Building'}</strong> {status}</span>
			{draft.state === 'ready' && <>
				<button type="button" className="primary" onClick={() => onAction('changeApply')}><Check size={15}/> Apply</button>
				<button type="button" onClick={() => onAction('changeDiscard')}><X size={15}/> Discard</button>
			</>}
		</Panel>
	</>;
}
