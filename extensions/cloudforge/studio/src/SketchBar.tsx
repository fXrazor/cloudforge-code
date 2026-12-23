/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, FolderPlus, LoaderCircle, PenLine, Save } from 'lucide-react';
import { sketchSavedLabel } from './quickSketch.ts';

/**
 * One compact label over a quick sketch: its name (click to rename), the file it is saved in (click to
 * save it somewhere else) or that it goes when it is closed, and the way out: save it, make it a project, save it into the open project, or go back to start.
 */
export function SketchBar({ name, draft: unsaved, file, savedAt, saving, error, projectName, onRename, onKeep, onSaveAs, onMakeProject, onSaveToProject, onBack }: {
	name: string;
	/** Not saved yet: closing removes it. */
	draft: boolean;
	/** Its `.cfsketch` file, kept up to date with every change. */
	file?: string;
	savedAt?: number;
	saving: boolean;
	error: string;
	projectName?: string;
	onRename: (name: string) => void;
	onKeep: () => void;
	onSaveAs: () => void;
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
	const status = error ? error : saving && !unsaved ? 'Saving…' : sketchSavedLabel(savedAt, unsaved, file);
	return <div className={'sketch-bar' + (error ? ' has-error' : '')} role="region" aria-label="Quick sketch">
		<button type="button" className="sketch-bar-back" title={unsaved ? 'Back to start (removes this sketch, because it is not saved)' : 'Back to start (the sketch stays in Recent sketches)'} aria-label="Back to start" onClick={onBack}><ArrowLeft size={14} /></button>
		<PenLine size={14} aria-hidden="true" />
		{editing
			? <input ref={input} className="sketch-bar-name" aria-label="Sketch name" maxLength={80} value={draft} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { commit(); } else if (event.key === 'Escape') { setDraft(name); setEditing(false); } event.stopPropagation(); }} />
			: <button type="button" className="sketch-bar-name" title="Rename sketch" onClick={() => setEditing(true)}>{name}</button>}
		<span className="sketch-bar-status" role="status" aria-live="polite" title={unsaved && !error ? 'Closing this sketch removes it. Save it to keep it.' : undefined}>
			{error ? <AlertTriangle size={12} aria-hidden="true" /> : saving && !unsaved ? <LoaderCircle size={12} className="spin" aria-hidden="true" /> : savedAt !== undefined && !unsaved ? <Check size={12} aria-hidden="true" /> : null}
			{file && !error ? <button type="button" className="sketch-bar-file" title={`${file}\nClick to save it somewhere else`} onClick={onSaveAs}>{status}</button> : status}
		</span>
		{(unsaved || !file || error) && <button type="button" className="sketch-bar-action" onClick={onKeep} title="Save this sketch as a file, anywhere you like (Ctrl+S)"><Save size={14} />Save sketch</button>}
		{projectName
			? <button type="button" className="sketch-bar-action" onClick={onSaveToProject} title={`Save this sketch as a new architecture in ${projectName}`}><Save size={14} />Save to {projectName}</button>
			: <button type="button" className="sketch-bar-action" onClick={onMakeProject} title="Set up a project from this sketch"><FolderPlus size={14} />Make it a project</button>}
	</div>;
}
