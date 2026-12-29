/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Dropdown from '@radix-ui/react-dropdown-menu';
import type { ChatFill } from '../../src/canvas/studioAi.ts';

/** How full the chat is, what fills it, and the two ways to make room. */
export function ChatMeter({ fill, busy, show, compact, fresh }: { fill: ChatFill; busy: boolean; show: () => void; compact: () => void; fresh: () => void }) {
	const label = fill.working ? 'Summing up…' : fill.percent + '%';
	return <Dropdown.Root modal={false}>
		<Dropdown.Trigger className={'sa-meter' + (fill.near ? ' is-near' : '')} title={fill.text} aria-label={`The chat is ${fill.percent}% full`}>
			<svg viewBox="0 0 16 16" width={14} height={14} aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="6" pathLength={100} strokeDasharray={`${fill.percent} 100`} transform="rotate(-90 8 8)"/></svg>{label}
		</Dropdown.Trigger>
		<Dropdown.Content className="sa-meter-menu" side="top" align="end" sideOffset={6} onKeyDown={event => event.stopPropagation()}>
			<p>{fill.text}</p>
			<Dropdown.Item onSelect={show}>See what fills it</Dropdown.Item>
			<Dropdown.Item disabled={busy || fill.working} onSelect={compact}>Sum up now</Dropdown.Item>
			<Dropdown.Item disabled={busy} onSelect={fresh}>Start a new chat</Dropdown.Item>
		</Dropdown.Content>
	</Dropdown.Root>;
}
