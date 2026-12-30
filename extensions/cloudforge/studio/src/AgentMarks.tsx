/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo } from 'react';
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';
import { Bot } from 'lucide-react';
import type { Architecture } from './model.ts';
import { agentRef } from './agentCanvas.ts';
import type { HostCanvasAgentMark, HostCanvasAgentPlayer } from './webviewBridge.ts';

/** Below this width on screen the name does not fit, and the outline alone is left. */
const NAME_WIDTH = 48;

/** An outline with the agent's name around every block or drawing an agent holds or has just changed. Never part of the design. */
export function AgentMarks({ architecture, marks, players = [] }: { architecture: Architecture; marks: readonly HostCanvasAgentMark[]; players?: readonly HostCanvasAgentPlayer[] }) {
	const { zoom } = useViewport();
	const byId = useMemo(() => {
		const byAddress = new Map(marks.map(mark => [mark.address, mark]));
		return new Map([...architecture.resources, ...architecture.items].flatMap(({ id }) => { const mark = byAddress.get(agentRef(architecture, id)); return mark ? [[id, mark] as const] : []; }));
	}, [architecture, marks]);
	const nodes = useInternalNodes(useMemo(() => [...byId.keys()], [byId]));
	// The arrow of an agent has its name already.
	const named = new Set(players.filter(player => player.at.length).map(player => player.agent));
	return <ViewportPortal>{nodes.map(node => {
		const mark = node && byId.get(node.id); const width = node?.measured.width; const height = node?.measured.height;
		if (!node || !mark || !width || !height) { return null; }
		const { x, y } = node.internals.positionAbsolute; const gap = 6 / zoom;
		return <div key={node.id} className={'agent-mark is-' + mark.state + ' colour-' + mark.colour} role="note" aria-label={mark.state === 'working' ? mark.agent + ' is working on this' : 'Changed by ' + mark.agent}
			style={{ transform: `translate(${x - gap}px, ${y - gap}px)`, width: width + 2 * gap, height: height + 2 * gap, borderWidth: 2 / zoom, borderRadius: 8 / zoom }}>
			{width * zoom >= NAME_WIDTH && !named.has(mark.agent) && <span style={{ transform: `scale(${1 / zoom}) translateY(-100%)` }}><Bot size={11} aria-hidden="true"/>{mark.agent}{mark.state === 'changed' && ' changed this'}</span>}
		</div>;
	})}</ViewportPortal>;
}
