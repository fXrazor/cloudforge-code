/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';

/**
 * A name on the canvas that is changed where it stands: click it once its element is selected, double-click
 * it at any time, or use the pencil. Enter and clicking away keep the new name, Escape forgets it.
 */
export function InlineName({ name, fallback, label, max, editable, selected, token = 0, pencil, onRename }: {
	name: string; /** Shown while there is no name. */ fallback: string; /** What is named, for the field and the pencil. */ label: string; max: number;
	editable: boolean; /** Whether the element it belongs to is selected. */ selected: boolean; /** Goes up when renaming is asked for from elsewhere: a key or a menu. */ token?: number;
	/** Shows a pencil beside the name. */ pencil?: boolean; onRename: (name: string) => void;
}) {
	const [naming, setNaming] = useState(false); const cancelled = useRef(false); const wasSelected = useRef(false);
	useEffect(() => { if (token && editable) { setNaming(true); } }, [token, editable]);
	if (naming && editable) {
		const finish = (value: string) => { setNaming(false); const next = value.trim().slice(0, max); if (!cancelled.current && next && next !== name) { onRename(next); } cancelled.current = false; };
		return <input className="inline-name nodrag nopan" aria-label={label} autoFocus defaultValue={name} maxLength={max} onFocus={event => event.target.select()} onBlur={event => finish(event.target.value)}
			onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
			onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.currentTarget.blur(); } else if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur(); } }}/>;
	}
	return <>
		<strong className={editable ? 'inline-name' : undefined} title={editable ? name + ' · click to rename' : name}
			onPointerDown={() => { wasSelected.current = selected; }}
			// The click that selects the element does not also rename it.
			onClick={event => { if (editable && wasSelected.current && !event.shiftKey && !event.ctrlKey && !event.metaKey) { setNaming(true); } }}
			onDoubleClick={event => { event.stopPropagation(); if (editable) { setNaming(true); } }}>{name || fallback}</strong>
		{pencil && editable && <button type="button" className="inline-name-pencil nodrag nopan" aria-label={'Rename: ' + label} title="Rename" onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setNaming(true); }}><Pencil size={13} aria-hidden="true"/></button>}
	</>;
}
