/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, FolderPlus, LoaderCircle, PenLine, Save } from 'lucide-react';
import { sketchSavedLabel } from './quickSketch.ts';

/**
 * One compact label over a quick sketch: its name (click to rename), whether it is kept on this
 * computer, and the way out: make it a project, save it into the open project, or go back to start.
 */
export function SketchBar({ name, savedAt, saving, error, projectName, onRename, onMakeProject, onSaveToProject, onBack }: {
	name: string;
	savedAt?: number;
	saving: boolean;
	error: string;
	projectName?: string;
	onRename: (name: string) => void;
	onMakeProject: () => void;
	onSaveToProject: () => void;
	onBack: () => void;
}) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(name);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => { if (!editing) { setDraft(name); } }, [name, editing]);
	useEffect(() => { if (editing) { input.current?.select(); } }, [editing]);
	const commit = () => {
		const next = draft.replace(/\s+/g, ' ').trim();
		setEditing(false);
		if (next && next !== name) { onRename(next); }
	};
	const status = error ? error : saving ? 'Saving on this computer…' : sketchSavedLabel(savedAt);
	return <div className={'sketch-bar' + (error ? ' has-error' : '')} role="region" aria-label="Quick sketch">
		<button type="button" className="sketch-bar-back" title="Back to start (the sketch stays in Recent sketches)" aria-label="Back to start" onClick={onBack}><ArrowLeft size={14} /></button>
		<PenLine size={14} aria-hidden="true" />
		{editing
			? <input ref={input} className="sketch-bar-name" aria-label="Sketch name" maxLength={80} value={draft} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { commit(); } else if (event.key === 'Escape') { setDraft(name); setEditing(false); } event.stopPropagation(); }} />
			: <button type="button" className="sketch-bar-name" title="Rename sketch" onClick={() => setEditing(true)}>{name}</button>}
		<span className="sketch-bar-status" role="status" aria-live="polite">
			{error ? <AlertTriangle size={12} aria-hidden="true" /> : saving ? <LoaderCircle size={12} className="spin" aria-hidden="true" /> : savedAt !== undefined ? <Check size={12} aria-hidden="true" /> : null}
			{status}
		</span>
		{projectName
			? <button type="button" className="sketch-bar-action" onClick={onSaveToProject} title={`Save this sketch as a new architecture in ${projectName}`}><Save size={14} />Save to {projectName}</button>
			: <button type="button" className="sketch-bar-action" onClick={onMakeProject} title="Set up a project from this sketch"><FolderPlus size={14} />Make it a project</button>}
	</div>;
}
