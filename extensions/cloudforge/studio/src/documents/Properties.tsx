/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { architectureState } from '../../../src/documents/canvasPages.ts';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlignLeft, ArrowUpRight, Boxes, Calendar, ChevronRight, CircleDot, Hash, Link2, ListOrdered, Plus, SquareCheck, X } from 'lucide-react';
import type { PageSummary } from '../../../src/documents/pageLibrary.ts';
import { listOf, propertyOf, type PageProperty, type PropertyValue } from '../../../src/documents/pageModel.ts';
import { definitionOf, propertyDefinitions, typeOf, type PropertyKind } from '../../../src/documents/pageTypes.ts';
import { linkedName, valueText } from '../../../src/documents/pageViews.ts';
import { DatePicker, parseYmd } from '../pageEditor/DatePicker.tsx';
import { isoDate } from '../pageEditor/pagePlugins.ts';
import { changeLook, post, useShown } from './host.ts';

const icons: Record<PropertyKind, ReactNode> = { text: <AlignLeft/>, number: <Hash/>, check: <SquareCheck/>, date: <Calendar/>, choice: <CircleDot/>, list: <ListOrdered/>, page: <Link2/>, pages: <Link2/>, resource: <Boxes/> };
type Save = (value: PropertyValue | undefined) => void;

/** One value, edited the way its kind asks for. Text is saved on Enter or on leaving the field. */
export function PropertyField({ name, value, type, path, save, compact, locked }: { name: string; value: PropertyValue | undefined; type: string; path: string; save: Save; /** In a table: no links beside the field. */ compact?: boolean; locked?: boolean }) {
	const { kind, choices, label } = definitionOf(name, value, type); const { pages, resources, architectures } = useShown(); const id = useId(); const text = valueText(value);
	const onText = (next: string) => { if (next !== text) { save(next.trim() || undefined); } };
	const keys = (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === 'Escape') { event.currentTarget.value = event.currentTarget.defaultValue; event.currentTarget.blur(); event.stopPropagation(); } };
	switch (kind) {
		case 'check': return <input type="checkbox" aria-label={label} checked={value === true} disabled={locked} onChange={event => save(event.target.checked)}/>;
		case 'date': return compact
			? <input key={text} type="date" aria-label={label} defaultValue={text.slice(0, 10)} disabled={locked} className={text ? undefined : 'is-empty'} onKeyDown={keys} onBlur={event => { const next = event.target.value; if (next !== text.slice(0, 10)) { save(next || undefined); } }}/>
			: <PropertyDate label={label} value={text.slice(0, 10)} locked={locked} save={next => save(next || undefined)}/>;
		case 'choice': { const held = choices?.find(choice => choice.toLowerCase() === text.toLowerCase()) ?? text; return <select aria-label={label} value={held} disabled={locked} data-value={held.toLowerCase()} onChange={event => save(event.target.value || undefined)}><option value=""></option>{!!held && !choices?.includes(held) && <option value={held}>{held}</option>}{choices?.map(choice => <option key={choice} value={choice}>{choice}</option>)}</select>; }
		case 'number': return <input key={text} type="number" step="any" aria-label={label} defaultValue={text} disabled={locked} onKeyDown={keys} onBlur={event => { const next = event.target.value; if (next !== text) { save(next === '' ? undefined : Number(next)); } }}/>;
		case 'list': case 'pages': case 'page': return <Chips kind={kind} label={label} items={listOf(value).map(item => kind === 'list' ? item : linkedName(item))} mark={name.toLowerCase() === 'architecture' ? item => ({ deleted: 'architecture deleted', gone: 'not in this project' } as Partial<Record<string, string>>)[architectureState(item, architectures)] : undefined} suggestions={name.toLowerCase() === 'architecture' ? architectures.here : kind === 'list' ? known(pages, name) : pages.map(page => page.title)} path={path} compact={compact} locked={locked} save={items => save(!items.length ? undefined : kind === 'page' ? `[[${items.at(-1)}]]` : kind === 'pages' ? items.map(item => `[[${item}]]`) : items)}/>;
		case 'resource': return <span className="property-resource"><input key={text} list={id} aria-label={label} defaultValue={text} placeholder={compact ? undefined : 'azurerm_…'} disabled={locked} spellCheck={false} onKeyDown={keys} onBlur={event => onText(event.target.value)}/><datalist id={id}>{resources.map(resource => <option key={resource.address} value={resource.address}>{resource.label}</option>)}</datalist>{!!text && !compact && <button type="button" className="property-open" aria-label="Show on the canvas" title="Show on the canvas" onClick={() => post({ type: 'resource', address: text })}><ArrowUpRight size={13}/></button>}</span>;
		default: return <><input key={text} list={id} aria-label={label} defaultValue={text} disabled={locked} maxLength={2000} onKeyDown={keys} onBlur={event => onText(event.target.value)}/><datalist id={id}>{known(pages, name).map(item => <option key={item} value={item}/>)}</datalist></>;
	}
}
/** Values other pages have for the same property, to pick from. */
const known = (pages: readonly PageSummary[], name: string): string[] => name.toLowerCase() === 'tags' ? [...new Set(pages.flatMap(page => page.tags))].sort().slice(0, 200) : [...new Set(pages.flatMap(page => listOf(propertyOf(page, name.toLowerCase()))))].sort().slice(0, 200);

function PropertyDate({ label, value, locked, save }: { label: string; value: string; locked?: boolean; save: (ymd: string) => void }) {
	const [open, setOpen] = useState<{ left: number; top: number } | null>(null);
	const button = useRef<HTMLButtonElement>(null);
	const parsed = parseYmd(value);
	const shown = parsed ? isoDate(parsed.year, parsed.month, parsed.day) : '';

	useEffect(() => {
		if (!open) { return undefined; }
		const row = button.current?.closest<HTMLElement>('.property-row-date');
		const outside = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (!target || target.closest('.page-date') || button.current?.contains(target) || row?.contains(target)) { return; }
			setOpen(null);
		};
		document.addEventListener('pointerdown', outside);
		return () => document.removeEventListener('pointerdown', outside);
	}, [open]);

	const toggle = () => {
		if (locked) { return; }
		if (open) { setOpen(null); return; }
		const btnRect = button.current!.getBoundingClientRect();
		const rowRect = button.current?.closest<HTMLElement>('.property-row-date')?.getBoundingClientRect();
		const width = 478; const height = 340;
		const anchorLeft = rowRect ? rowRect.left : btnRect.left;
		const left = Math.max(12, Math.min(anchorLeft, window.innerWidth - width - 12));
		const top = btnRect.bottom + height + 12 < window.innerHeight ? btnRect.bottom + 6 : Math.max(12, btnRect.top - height - 6);
		setOpen({ left, top });
	};

	const portalHost = button.current?.closest('.studio') ?? document.body;

	return <>
		<button ref={button} type="button" className={'property-date-btn' + (shown ? '' : ' is-empty')} aria-label={label} aria-haspopup="dialog" aria-expanded={!!open} disabled={locked} onClick={toggle}>
			{shown || 'Empty'}
		</button>
		{open && createPortal(<DatePicker
			initial={parsed}
			allowRange={false}
			allowTime={false}
			allowClear={!!shown}
			style={{ position: 'fixed', left: open.left, top: open.top, zIndex: 1000 }}
			onConfirm={result => { setOpen(null); save(result.ymd); }}
			onClear={() => { setOpen(null); save(''); }}
			onCancel={() => setOpen(null)}
		/>, portalHost)}
	</>;
}

function Chips({ mark, kind, label, items, suggestions, save, path, compact, locked }: { /** What is wrong with an item. */ mark?: (item: string) => string | undefined; kind: 'list' | 'page' | 'pages'; label: string; items: readonly string[]; suggestions: readonly string[]; save: (items: string[]) => void; path: string; compact?: boolean; locked?: boolean }) {
	const id = useId(); const [text, setText] = useState(''); const { find } = useShown(); const linked = kind !== 'list';
	const add = (value: string) => { const next = value.trim().replace(/^\[\[|\]\]$/g, '').replace(/[[\]|]/g, ''); setText(''); if (next && !items.some(item => item.toLowerCase() === next.toLowerCase())) { save(kind === 'page' ? [next] : [...items, next]); } };
	return <span className="property-chips">{items.map(item => <span key={item} className={'property-chip' + (linked ? find(item, path) ? ' is-page' : ' is-page is-missing' : '')}>{linked ? <button type="button" title={find(item, path) ? 'Open this page' : 'This page does not exist yet. Click to make it.'} onClick={event => post({ type: 'open', name: item, beside: event.ctrlKey || event.metaKey })}>{item}</button> : item}{mark?.(item) && <small>{mark(item)}</small>}{!locked && <button type="button" aria-label={'Remove ' + item} title="Remove" onClick={() => save(items.filter(other => other !== item))}><X size={11}/></button>}</span>)}
		{!locked && (kind !== 'page' || !items.length) && <input list={id} aria-label={'Add to ' + label} placeholder={items.length || compact ? '' : 'Add…'} value={text} maxLength={300} onChange={event => { const { value } = event.target; if (suggestions.includes(value) && !(event.nativeEvent as InputEvent).inputType) { add(value); } else if (value.endsWith(',')) { add(value.slice(0, -1)); } else { setText(value); } }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add(text); } else if (event.key === 'Backspace' && !text && items.length) { save(items.slice(0, -1)); } }} onBlur={() => add(text)}/>}<datalist id={id}>{suggestions.map(item => <option key={item} value={item}/>)}</datalist></span>;
}

/** The properties of a page: those of its type, and any others the file has. */
export function PageProperties({ type, path, properties, save, locked }: { type: string; path: string; properties: readonly PageProperty[]; save: (key: string, value: PropertyValue | undefined) => void; locked: boolean }) {
	const [added, setAdded] = useState<readonly string[]>([]); const [naming, setNaming] = useState(false); const held = properties.filter(item => !['type', 'title'].includes(item.key.toLowerCase())); const has = (key: string) => held.some(item => item.key.toLowerCase() === key);
	const expected = [...typeOf(type).properties, ...added].filter((key, at, all) => all.indexOf(key) === at); const rows = [...expected.map(key => held.find(item => item.key.toLowerCase() === key) ?? { key }), ...held.filter(item => !expected.includes(item.key.toLowerCase()))];
	const { look } = useShown(); const numbered = useRef(valueText(propertyOf({ properties }, 'id')) !== ''); const filled = (row: { key: string; value?: PropertyValue }) => has(row.key.toLowerCase()) && (row.value === undefined || valueText(row.value) !== '');
	// A property that was cleared a moment ago, or added, stays where it is.
	const seen = useRef(new Set<string>()); for (const row of rows) { if (filled(row) || added.includes(row.key.toLowerCase())) { seen.current.add(row.key.toLowerCase()); } } const without = rows.filter(row => !seen.current.has(row.key.toLowerCase())).length; // The number of a note stands above its title and does not change.
	const listed = type === 'permanent' && numbered.current ? rows.filter(row => row.key.toLowerCase() !== 'id') : rows; const shown = look.empty ? listed : listed.filter(row => seen.current.has(row.key.toLowerCase()));
	const others = propertyDefinitions.filter(item => !has(item.key) && !expected.includes(item.key)); const name = (raw: string) => { setNaming(false); const key = raw.trim().replace(/[^\p{L}\p{N}_ .-]/gu, '').replace(/^[ .-]+/, '').slice(0, 60); if (key) { setAdded([...added, key.toLowerCase()]); } };
	return <dl className="page-properties">{shown.map(row => {
		const { value } = row as PageProperty;
		const definition = definitionOf(row.key, value, type);
		const rich = has(row.key.toLowerCase()) && value === undefined;
		const isDateRow = definition.kind === 'date' && !rich && !locked;
		return <div
			key={row.key.toLowerCase()}
			className={isDateRow ? 'property-row-date' : undefined}
			onClick={isDateRow ? event => {
				if ((event.target as HTMLElement).closest('.page-date, .property-date-btn')) { return; }
				event.currentTarget.querySelector<HTMLButtonElement>('.property-date-btn')?.click();
			} : undefined}
		>
			<dt>{icons[definition.kind]}<span title={definition.label}>{definition.label}</span></dt><dd>{rich ? <small title="This value is richer than one line. Change it in the text.">Kept as written</small> : <PropertyField name={row.key} value={value} type={type} path={path} locked={locked} save={next => save(row.key, next)}/>}</dd>
		</div>;
	})}
		{(!locked || without > 0) && <div className="property-add">{without > 0 && <button type="button" className="property-more" aria-expanded={look.empty} onClick={() => changeLook({ empty: !look.empty })}><ChevronRight size={13}/>{look.empty ? 'Hide empty' : without + ' empty'}</button>}{locked ? null : naming ? <input autoFocus aria-label="Name of the property" placeholder="Name of the property" maxLength={60} onKeyDown={event => { if (event.key === 'Enter') { name(event.currentTarget.value); } else if (event.key === 'Escape') { setNaming(false); event.stopPropagation(); } }} onBlur={event => name(event.target.value)}/> : <><Plus size={13} aria-hidden="true"/><select aria-label="Add a property" value="" onChange={event => { if (event.target.value === '+') { setNaming(true); } else { setAdded([...added, event.target.value]); } }}><option value="" disabled>Add a property</option>{others.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}<option value="+">Another name…</option></select></>}</div>}
	</dl>;
}
