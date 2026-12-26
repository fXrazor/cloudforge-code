/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState, type Dispatch } from 'react';
import type { DocKind } from './elementDocs.ts';
import type { Action, BoardItem, Resource } from './model.ts';

/** The page of one element while somebody writes on it: saved after a pause, on leaving, and when the editor closes. */
export function usePageDraft(element: Resource | BoardItem, dispatch: Dispatch<Action>) {
	const saved = element.doc?.body ?? ''; const kind = element.doc?.kind ?? 'note'; const card = 'card' in element && !!element.card; const [draft, setDraft] = useState(saved);
	const now = useRef({ draft, saved, kind }); now.current = { draft, saved, kind };
	const save = (body: string, as: DocKind = kind) => { dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id, doc: body.trim() || card || element.doc?.file ? { kind: as, body } : undefined } }); };
	// An undo, or a change made elsewhere, shows here too.
	const last = useRef(saved); useEffect(() => { if (saved !== last.current) { last.current = saved; setDraft(saved); } }, [saved]);
	useEffect(() => { if (draft === saved) { return undefined; } const timer = setTimeout(() => { last.current = draft; save(draft); }, 1200); return () => clearTimeout(timer); }, [draft, saved]);
	useEffect(() => () => { const { draft: body, saved: before } = now.current; if (body !== before) { save(body, now.current.kind); } }, []);
	return {
		draft, setDraft, saved, kind, card,
		flush: () => { if (draft !== saved) { last.current = draft; save(draft); } },
		/** Writes at once, for a template or another type of page. */
		/** Takes the page off its element. A project page stays among the documents. */
		remove: () => { last.current = ''; setDraft(''); dispatch({ type: 'canvas', command: { kind: 'doc', id: element.id } }); },
		write: (body: string, as: DocKind = kind) => { last.current = body; setDraft(body); save(body, as); },
	};
}
