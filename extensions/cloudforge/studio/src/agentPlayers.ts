/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BuildDraft } from '../../src/canvas/studioAi.ts';
import { componentBoxes } from './components.ts';
import type { Architecture } from './model.ts';
import { visualAncestors } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import type { HostCanvasAgentPlayer } from './webviewBridge.ts';

export interface PlayerBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** A block or drawing on the canvas, by the name agents use for it. `depth` counts the containers around it. */
export interface PlayerPlace extends PlayerBox { readonly id: string; readonly depth: number }

/** The colours in styles.css. */
const COLOURS = 12;

export function playerPlaces(architecture: Architecture): Map<string, PlayerPlace> {
	const resources = new Map(architecture.resources.map(resource => [resource.id, resource]));
	return new Map(componentBoxes(architecture).map(box => {
		const resource = resources.get(box.id);
		return [resource ? resourceIdentity(resource) : box.id, { ...box, depth: resource ? visualAncestors(architecture, resource).length : 0 }];
	}));
}

/** What an agent changed in one go, in the order a person would draw it: containers first, then from left to right. */
export function inDrawingOrder(at: readonly string[], places: ReadonlyMap<string, PlayerPlace>): string[] {
	return at.filter(address => places.has(address)).sort((one, other) => {
		const a = places.get(one)!, b = places.get(other)!;
		return a.depth - b.depth || a.x - b.x || a.y - b.y;
	});
}

/** Position-independent identity for one agent walk round so moving blocks on the canvas never replays the cursor animation. */
export function walkRoundKey(at: readonly string[]): string {
	return [...new Set(at)].sort().join('\0');
}

/** Milliseconds an idle agent cursor stays visible after its walk finishes before gently fading out. */
export const CURSOR_IDLE_FADE_MS = 15_000;

/** The helpers of a team build. Each stands at the block it finished last. */
export function draftPlayers({ nodes, team = [], state }: Pick<BuildDraft, 'nodes' | 'team' | 'state'>): HostCanvasAgentPlayer[] {
	if (state !== 'writing') { return []; }
	const last = new Map(nodes.map(node => [node.by, node.address]));
	return team.map((agent, index) => ({ agent, colour: index % COLOURS, doing: '', at: [last.get(agent) ?? []].flat() }));
}
