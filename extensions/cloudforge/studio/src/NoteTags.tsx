/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import type { Action, BoardItem } from './model.ts';
import { NOTE_TAG_FONT, NOTE_TAG_TEXT, boardTags, normaliseTagLabel, noteTagLayout, noteTagLimits, resolveTag, sameTag, type NoteTag } from './noteTags.ts';

/** The coloured labels along the bottom of a sticky note. */
export function NoteTagChips({ item }: { item: BoardItem }) {
	const { chips } = noteTagLayout(item);
	if (!chips.length) { return null; }
	return <div className="note-tags" role="group" aria-label={'Tags: ' + item.tags!.map(tag => tag.label).join(', ')}>
		{chips.map(chip => <span key={chip.label} title={chip.color ? chip.label : item.tags!.map(tag => tag.label).join(', ')} className={chip.color ? undefined : 'is-more'}
			style={{ left: chip.x, bottom: item.height - chip.y - chip.height, width: chip.width, height: chip.height, fontSize: NOTE_TAG_FONT, background: chip.color, color: chip.color ? NOTE_TAG_TEXT : undefined }}>{chip.label}</span>)}
	</div>;
}

/** Pick or create tags for the selected notes: type to filter, Enter adds. */
export function NoteTagPicker({ items, ids, dispatch }: { items: readonly BoardItem[]; ids: readonly string[]; dispatch: Dispatch<Action> }) {
	const [query, setQuery] = useState('');
	// Tags seen while the menu is open stay listed, so one taken off by mistake can be put straight back.
	const [seen, setSeen] = useState<readonly NoteTag[]>([]);
	const notes = items.filter(item => item.kind === 'note' && ids.includes(item.id) && !item.canvasLocked);
	const current = boardTags(items);
	const known = [...current, ...seen.filter(tag => !current.some(other => sameTag(other.label, tag.label)))];
	const label = normaliseTagLabel(query);
	const shown = known.filter(tag => tag.label.toLowerCase().includes(label.toLowerCase()));
	const exact = known.find(tag => sameTag(tag.label, label));
	const count = (tag: NoteTag) => notes.filter(item => item.tags?.some(other => sameTag(other.label, tag.label))).length;
	const full = notes.every(item => (item.tags?.length ?? 0) >= noteTagLimits.perNote);
	const set = (tag: NoteTag, on: boolean) => {
		setSeen([...known, ...(known.some(other => sameTag(other.label, tag.label)) ? [] : [tag])]);
		dispatch({ type: 'canvas', command: { kind: 'tag', ids: notes.map(item => item.id), tag, on } });
	};
	const submit = () => {
		if (!label) { return; }
		const tag = exact ?? resolveTag(items, label);
		if (count(tag) < notes.length) { set(tag, true); }
		setQuery('');
	};
	return <div className="tag-picker">
		<input autoFocus aria-label="Find or create a tag" placeholder="Find or create a tag" value={query} maxLength={noteTagLimits.label} onChange={event => setQuery(event.target.value)}
			onKeyDown={event => { if (event.key !== 'Escape') { event.stopPropagation(); } if (event.key === 'Enter') { event.preventDefault(); submit(); } }}/>
		{shown.length > 0 && <div className="tag-picker-list" role="group" aria-label="Tags on this board">{shown.map(tag => {
			const used = count(tag); const all = used > 0 && used === notes.length;
			return <button key={tag.label} type="button" role="checkbox" aria-checked={all ? true : used ? 'mixed' : false} disabled={full && !used} onClick={() => set(tag, !all)}>
				<span className="tag-picker-chip" style={{ background: tag.color, color: NOTE_TAG_TEXT }}>{tag.label}</span>
				{all ? <Check size={14} aria-hidden="true"/> : used > 0 && <Minus size={14} aria-hidden="true"/>}
			</button>;
		})}</div>}
		{label && !exact && <button type="button" className="strip-wide-button tag-picker-create" disabled={full} onClick={submit}><Plus size={14} aria-hidden="true"/><span>Create “{label}”</span></button>}
		{full ? <p>A note can hold {noteTagLimits.perNote} tags.</p> : !known.length && !label && <p>No tags on this board yet. Type a name and press Enter.</p>}
	</div>;
}
