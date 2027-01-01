/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Bot, Code, History, X } from 'lucide-react';
import { agentNews, type AgentEdit } from './liveChanges.ts';
import type { Architecture } from './model.ts';

/** What agents in the CloudForge Agents window are changing, and what they changed since the person last closed the list. */
export function AgentNews({ architecture, edits, onShow, onHistory, onClose }: { architecture: Architecture; edits: readonly AgentEdit[]; onShow: (address: string) => void; onHistory?: () => void; onClose: () => void }) {
	const news = agentNews(architecture, edits);
	if (!news.length) { return null; }
	return <div className="agent-news nopan" role="status" aria-label="Live changes by agents">
		{news.map(({ agent, colour, state, items, more }, index) => <div key={agent + state} className={'colour-' + colour}>
			<Bot size={15} aria-hidden="true"/><strong>{agent}</strong><span>{state === 'changed' ? 'changed' : 'works on'}</span>
			{items.map(item => item.shown
				? <button key={item.address} type="button" title={'Show ' + item.address} onClick={() => onShow(item.address)}><Code size={12} aria-hidden="true"/>{item.label}</button>
				: <code key={item.address} title={item.address}>{item.label}</code>)}
			{more > 0 && <span>and {more} more</span>}
			{state === 'changed' && index === 0 && <span className="agent-news-end">
				{onHistory && <button type="button" title="See every saved change in the Restore Center, and undo one" aria-label="Open this architecture in the Restore Center" onClick={onHistory}><History size={12} aria-hidden="true"/>Restore Center</button>}
				<button type="button" title="I have seen these changes" aria-label="Close the list of changes" onClick={onClose}><X size={12} aria-hidden="true"/></button>
			</span>}
		</div>)}
	</div>;
}
