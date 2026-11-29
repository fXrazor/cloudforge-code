/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, X } from 'lucide-react';
import { architectureNameProblem } from './architectureName.ts';

/**
 * The architecture title in the top bar. Typing only edits a draft; the tick (or Enter) renames the
 * architecture in the project, the cross (or Escape) puts the current name back.
 */
export function ArchitectureNameField({ name, onCommit }: { name: string; onCommit: (name: string) => Promise<string | undefined> }) {
	const [draft, setDraft] = useState(name);
	const [editing, setEditing] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState('');
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => { if (!editing) { setDraft(name); } }, [name, editing]);
	const problem = editing ? architectureNameProblem(draft) : undefined;
	const changed = draft.trim() !== name;
	const cancel = () => { setDraft(name); setEditing(false); setError(''); input.current?.blur(); };
	const commit = async () => {
		if (pending) { return; }
		if (!changed) { cancel(); return; }
		if (problem) { setError(problem); return; }
		setPending(true);
		const failure = await onCommit(draft.trim());
		setPending(false);
		if (failure) { setError(failure); input.current?.focus(); return; }
		setEditing(false); setError(''); input.current?.blur();
	};
	const message = error || problem || '';
	return <span className={'architecture-name' + (editing ? ' is-editing' : '') + (message ? ' is-invalid' : '')}>
		<input ref={input} aria-label="Architecture name" aria-invalid={!!message} title={message || 'Rename this architecture across the project'} value={draft} disabled={pending}
			onFocus={() => setEditing(true)}
			onChange={event => { setDraft(event.target.value); setError(''); setEditing(true); }}
			onBlur={() => { if (!changed && !pending) { setEditing(false); setError(''); } }}
			onKeyDown={event => {
				if (event.key === 'Enter') { event.preventDefault(); void commit(); }
				else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
			}} />
		{editing && (changed || pending) && <span className="architecture-name-actions">
			<button type="button" className="is-confirm" aria-label="Confirm rename" title={problem ?? 'Rename (Enter)'} disabled={!!problem || pending}
				onMouseDown={event => event.preventDefault()} onClick={() => void commit()}>{pending ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}</button>
			<button type="button" className="is-cancel" aria-label="Cancel rename" title="Cancel (Esc)" disabled={pending}
				onMouseDown={event => event.preventDefault()} onClick={cancel}><X size={14} /></button>
		</span>}
		{message && editing && <span className="architecture-name-error" role="alert">{message}</span>}
	</span>;
}
