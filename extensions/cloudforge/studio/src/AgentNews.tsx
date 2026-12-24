/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Bot, Code } from 'lucide-react';
import { agentNews } from './liveChanges.ts';
import type { Architecture } from './model.ts';
import type { HostCanvasAgentMark } from './webviewBridge.ts';

/** What agents in the CloudForge Agents window are changing right now. A click shows the code, the variable or the output. */
export function AgentNews({ architecture, marks, onShow }: { architecture: Architecture; marks: readonly HostCanvasAgentMark[]; onShow: (address: string) => void }) {
	const news = agentNews(architecture, marks);
	if (!news.length) { return null; }
	return <div className="agent-news nopan" role="status" aria-label="Live changes by agents">
		{news.map(({ agent, colour, state, items, more }) => <div key={agent + state} className={'colour-' + colour}>
			<Bot size={15} aria-hidden="true"/><strong>{agent}</strong><span>{state === 'changed' ? 'changed' : 'works on'}</span>
			{items.map(item => item.shown
				? <button key={item.address} type="button" title={'Show ' + item.address} onClick={() => onShow(item.address)}><Code size={12} aria-hidden="true"/>{item.label}</button>
				: <code key={item.address} title={item.address}>{item.label}</code>)}
			{more > 0 && <span>and {more} more</span>}
		</div>)}
	</div>;
}
