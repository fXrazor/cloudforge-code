/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import { Check, Copy, Download, FolderOpen, LayoutGrid, X } from 'lucide-react';
import type { Action, Architecture, Position } from './model.ts';
import { schemaOf, schemaSize } from './schemaDrawing.ts';
import { readSchema, sampleTables, schemaKind, schemaLanguages, schemaTextLimit, writeSchema, type SchemaLanguage } from './schemaText.ts';

const remembered = 'cloudforge.schemaLanguage';
const lastLanguage = (): SchemaLanguage => { try { return schemaLanguages.find(entry => entry.id === localStorage.getItem(remembered))?.id ?? 'dbml'; } catch { return 'dbml'; } };

/**
 * The database diagram as text beside the canvas, as DBML or SQL. What is typed is drawn at once, and what is drawn is
 * written here. Tables that are missing from the text only go when the text is left, because half a word is not a wish.
 */
export function SchemaPanel({ architecture, only, onAll, dispatch, middle, onSave, onClose }: {
	architecture: Architecture; /** Some tables; all of them when left out. */ only?: readonly string[]; onAll: () => void; dispatch: Dispatch<Action>;
	/** Where new tables go when there are none yet. */ middle: () => Position; onSave: (language: SchemaLanguage, text: string) => void; onClose: () => void;
}) {
	const [language, setLanguage] = useState(lastLanguage); const [draft, setDraft] = useState<string>(); const [copied, setCopied] = useState(false); const file = useRef<HTMLInputElement>(null);
	const ids = useMemo(() => architecture.items.filter(item => item.table && (!only || only.includes(item.id))).map(item => item.id), [architecture.items, only]);
	const schema = useMemo(() => schemaOf(architecture, ids), [architecture.items, architecture.connections, ids]); const written = useMemo(() => schema.tables.length ? writeSchema(schema, language) : '', [schema, language]);
	const reading = useMemo(() => draft === undefined ? undefined : readSchema(draft), [draft]); const text = draft ?? written;
	const missing = reading ? schema.tables.filter(table => !reading.schema.tables.some(entry => entry.name.toLowerCase() === table.name.toLowerCase())) : [];
	/** `all` also takes away what the text no longer has. */
	const latest = useRef({ ids, dispatch, middle }); latest.current = { ids, dispatch, middle };
	const apply = (value: string, all: boolean) => {
		const next = readSchema(value); if (!next && !(all && !value.trim())) { return; } const now = latest.current; const found = next?.schema ?? { tables: [], relations: [], groups: [] };
		if (!all && (next!.notes.length || now.ids.length > found.tables.length)) { return; }
		now.dispatch({ type: 'canvas', command: { kind: 'schema', schema: found, only: now.ids, seed: crypto.randomUUID(), at: now.middle(), ...(schemaKind(value) === 'dbml' ? {} : { loose: true }) } });
	};
	useEffect(() => { if (draft === undefined) { return; } const timer = setTimeout(() => apply(draft, false), 500); return () => clearTimeout(timer); }, [draft]);
	// A text with a mistake stays until it is right, or until someone draws it as it is.
	const leave = (anyway = false) => { if (draft === undefined || !anyway && (draft.trim() ? !reading || reading.notes.length > 0 : false)) { return; } apply(draft, true); setDraft(undefined); };
	const label = schemaLanguages.find(entry => entry.id === language)!.label;
	const state = draft === undefined ? schema.tables.length ? schemaSize(schema.tables.length, schema.relations.length) + ' · edit the text and the diagram follows' : 'No tables yet. Type or paste DBML, SQL or a Mermaid erDiagram.'
		: !draft.trim() ? schema.tables.length ? 'All tables here are deleted when you leave the text.' : 'Type or paste DBML, SQL or a Mermaid erDiagram.'
		: !reading ? 'No table can be read in this text yet.' : reading.notes.length ? reading.notes[0] + ' Nothing changes on the canvas until this is right.' : (missing.length ? `${missing.map(table => table.name).slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''} will be deleted when you leave the text.` : schemaSize(reading.schema.tables.length, reading.schema.relations.length) + ' · on the canvas');
	return <aside className="doc-panel schema-panel nodrag nopan nowheel" aria-label="Database diagram as text" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); leave(); onClose(); } }}>
		<header><div><strong>Database as text</strong><small>{only ? <>Only {schema.tables.map(table => table.name).join(', ') || 'these tables'} · <button type="button" className="schema-all" onClick={() => { leave(); onAll(); }}>show all</button></> : 'Every table on this canvas'}</small></div>
			<button type="button" aria-label="Close" title="Close (Esc)" onClick={() => { leave(); onClose(); }}><X size={16}/></button></header>
		<div className="schema-tools">
			<select aria-label="Language" value={language} onChange={event => { const next = event.target.value as SchemaLanguage; leave(); setLanguage(next); try { localStorage.setItem(remembered, next); } catch { /* private window */ } }}>{schemaLanguages.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select>
			<button type="button" aria-label="Open a file" title="Open a .sql, .dbml or .mmd file" onClick={() => file.current?.click()}><FolderOpen size={15}/></button>
			<button type="button" aria-label={'Copy ' + label} title={'Copy ' + label} disabled={!text} onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }}>{copied ? <Check size={15}/> : <Copy size={15}/>}</button>
			<button type="button" aria-label={'Save ' + label + ' as a file'} title="Save as a file" disabled={!text} onClick={() => { leave(); onSave(language, text); }}><Download size={15}/></button>
			<button type="button" className="schema-tidy" title="Lay the tables out by their relations" disabled={ids.length < 2} onClick={() => { leave(); dispatch({ type: 'canvas', command: { kind: 'tidyTables', ids } }); }}><LayoutGrid size={14} aria-hidden="true"/>Tidy</button>
		</div>
		<textarea className="schema-text" aria-label={label + ' text'} spellCheck={false} maxLength={schemaTextLimit} placeholder={sampleTables} value={text} onChange={event => setDraft(event.target.value)} onBlur={() => leave()}
			onKeyDown={event => { if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); document.execCommand('insertText', false, '  '); } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); if (draft !== undefined) { apply(draft, true); } } }}/>
		<p className="schema-state" role="status" data-warn={!!draft?.trim() && (!reading || reading.notes.length > 0 || missing.length > 0) || undefined}>{state}{!!reading?.notes.length && <button type="button" className="schema-all" onClick={() => leave(true)}>Draw it anyway</button>}{draft !== undefined && !!draft.trim() && (!reading || reading.notes.length > 0) && <button type="button" className="schema-all" onClick={() => setDraft(undefined)}>Forget my changes</button>}</p>
		<input ref={file} type="file" accept=".sql,.dbml,.mmd,.mermaid,.txt" hidden aria-hidden="true" tabIndex={-1} onChange={event => { const chosen = event.target.files?.[0]; event.target.value = ''; if (chosen) { void chosen.text().then(value => { const more = readSchema(value); setDraft(value); if (more) { apply(value, false); } }); } }}/>
	</aside>;
}
