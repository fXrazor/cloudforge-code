/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Whether the AI starts before anyone asks for it, and how far it is. Pure, tested with `node --test`.

import type { AgentsState } from './agentsModel.ts';
import type { EngineStatus } from './aiStudioView.ts';

/** The AI engine and CloudForge Agents together take about 0.8 GB. With less than this free they wait until they are opened. */
const FREE_MEMORY_NEEDED = 2 * 1024 ** 3;

/** macOS counts memory that it can give back at once as used, so its number says nothing here. */
export function enoughMemory(free: number, platform: NodeJS.Platform): boolean {
	return platform === 'darwin' || free >= FREE_MEMORY_NEEDED;
}

export type PartState = 'waiting' | 'starting' | 'ready' | 'failed' | 'missing';
export interface Readiness { readonly ai: PartState; readonly agents: PartState; readonly tone: 'busy' | 'problem' | 'quiet' }

/** `running` and `starting` are about the engine itself: its status says "starting" from the first moment, also when nothing starts it. */
export function readiness(engine: EngineStatus['state'], running: boolean, starting: boolean, agents: AgentsState): Readiness {
	const ai: PartState = engine === 'recovering' ? 'starting' : engine === 'failed' || engine === 'missing' ? engine
		: running && engine === 'ready' ? 'ready' : starting ? 'starting' : 'waiting';
	const other: PartState = agents === 'off' ? 'waiting' : agents;
	const both = [ai, other];
	return { ai, agents: other, tone: both.includes('starting') ? 'busy' : both.includes('failed') ? 'problem' : 'quiet' };
}
