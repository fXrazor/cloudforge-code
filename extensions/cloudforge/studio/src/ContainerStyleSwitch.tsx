/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Dispatch } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { Action } from './model.ts';

/** Sits on every resource group, network and frame: switches that one between a box and just its icon. */
export function ContainerStyleSwitch({ id, name, icon, dispatch }: { id: string; name: string; icon: boolean; dispatch: Dispatch<Action> }) {
	const action = icon ? 'Show the box' : 'Show just the icon';
	return <button type="button" className="container-style-switch nodrag nopan" aria-label={action + ' for ' + (name || 'frame')} title={action}
		onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
		onClick={event => { event.stopPropagation(); dispatch({ type: 'canvas', command: { kind: 'containerStyle', ids: [id], icon: !icon } }); }}>
		{icon ? <Maximize2 size={14} aria-hidden="true"/> : <Minimize2 size={14} aria-hidden="true"/>}
	</button>;
}
