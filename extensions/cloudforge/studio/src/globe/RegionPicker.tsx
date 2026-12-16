/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Region picker for the globe: a button that opens a searchable list in the same glass panel style
 * as the globe's side panel, with provider logos. Regions the architecture uses come first (with
 * their resource counts), then every region of the providers in view. Keyboard: type to filter,
 * arrows to move, Enter to pick, Escape to close (focus returns to the button).
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { PROVIDER_LOGOS, PROVIDER_NAMES, regionsFor, type GlobeProvider } from './cloudRegions.ts';
import type { GlobeRegion } from './globeModel.ts';

interface Option {
	readonly key: string;
	readonly provider: GlobeProvider;
	readonly name: string;
	readonly code: string;
	readonly city: string;
	readonly count?: number;
	readonly group: string;
}

export function ProviderLogo({ provider, size = 16 }: { provider: GlobeProvider; size?: number }) {
	return <span className="globe-logo" style={{ width: size + 6, height: size + 6 }} aria-hidden="true"><img src={PROVIDER_LOGOS[provider]} alt="" width={size} height={size} draggable={false} /></span>;
}

export function RegionPicker({ value, regions, providers, onPick }: { value?: string; regions: readonly GlobeRegion[]; providers: readonly GlobeProvider[]; onPick: (key: string | undefined) => void }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(0);
	const button = useRef<HTMLButtonElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const root = useRef<HTMLDivElement>(null);

	const options = useMemo(() => {
		// The full catalogue for each provider, in catalogue order. Regions this architecture uses carry
		// their resource count; the side panel already lists only the used ones.
		const counts = new Map(regions.map(region => [region.key, region.resources.length]));
		const all: Option[] = providers.flatMap(provider => {
			const catalogue = regionsFor(provider);
			return catalogue.map(region => ({ key: provider + ':' + region.code, provider, name: region.name, code: region.code, city: region.city, count: counts.get(provider + ':' + region.code), group: PROVIDER_NAMES[provider] + ' · ' + catalogue.length + ' regions' }));
		});
		const q = query.trim().toLowerCase();
		return q ? all.filter(option => (option.name + ' ' + option.code + ' ' + option.city + ' ' + PROVIDER_NAMES[option.provider]).toLowerCase().includes(q)) : all;
	}, [regions, providers, query]);

	const current = useMemo(() => {
		if (!value) { return undefined; }
		const [provider, code] = value.split(':') as [GlobeProvider, string];
		const region = PROVIDER_NAMES[provider] ? regionsFor(provider).find(item => item.code === code) : undefined;
		return region ? { provider, name: region.name, code } : undefined;
	}, [value]);

	useEffect(() => { if (open) { setActive(0); input.current?.focus(); } else { setQuery(''); } }, [open]);
	useEffect(() => { setActive(0); }, [query]);
	useEffect(() => {
		if (!open) { return; }
		const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); } };
		window.addEventListener('pointerdown', onDown, true);
		return () => window.removeEventListener('pointerdown', onDown, true);
	}, [open]);
	useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, open]);

	const pick = (key: string | undefined) => { onPick(key); setOpen(false); button.current?.focus(); };
	const onKey = (event: ReactKeyboardEvent) => {
		if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(options.length - 1, index + 1)); }
		else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(0, index - 1)); }
		else if (event.key === 'Enter' && options[active]) { event.preventDefault(); pick(options[active].key); }
		else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); }
	};

	let lastGroup = '';
	return <div ref={root} className="globe-picker">
		<button ref={button} type="button" className={'globe-picker-button' + (open ? ' is-open' : '')} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(state => !state)}>
			{current ? <ProviderLogo provider={current.provider} size={14} /> : <span className="globe-picker-pin" aria-hidden="true" />}
			<span className="globe-picker-text">{current ? <><b>{current.name}</b><code>{current.code}</code></> : <span className="globe-picker-placeholder">Go to region…</span>}</span>
			<svg className="globe-picker-caret" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
		</button>
		{open ? <div className="globe-picker-pop" role="dialog" aria-label="Choose a region" onKeyDown={onKey}>
			<div className="globe-picker-search">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm9 3-4.5-4.5" /></svg>
				<input ref={input} value={query} onChange={event => setQuery(event.target.value)} placeholder="Search regions, codes or cities" aria-label="Search regions" aria-controls="globe-region-list" aria-activedescendant={options[active] ? 'globe-opt-' + options[active].key.replace(':', '-') : undefined} />
				{value ? <button type="button" className="globe-picker-clear" onClick={() => pick(undefined)}>Clear</button> : null}
			</div>
			<div ref={list} id="globe-region-list" className="globe-picker-list" role="listbox" aria-label="Regions">
				{options.length ? options.map((option, index) => {
					const header = option.group !== lastGroup ? option.group : '';
					lastGroup = option.group;
					return <div key={option.key} role="presentation">
						{header ? <div className="globe-picker-group" role="presentation">{header}</div> : null}
						<button type="button" id={'globe-opt-' + option.key.replace(':', '-')} role="option" aria-selected={option.key === value} data-active={index === active} className="globe-picker-option"
							onMouseEnter={() => setActive(index)} onClick={() => pick(option.key)}>
							<ProviderLogo provider={option.provider} />
							<span className="globe-picker-main"><b>{option.name}</b><small><code>{option.code}</code><span>·</span>{option.city}</small></span>
							{option.count !== undefined ? <span className="globe-picker-count">{option.count}</span> : null}
						</button>
					</div>;
				}) : <p className="globe-picker-empty">No region matches “{query}”.</p>}
			</div>
		</div> : null}
	</div>;
}
