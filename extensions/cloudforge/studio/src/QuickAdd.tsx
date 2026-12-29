import { Loading } from './Loading.tsx';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Search, StickyNote, Type, Frame, Square, Circle, Diamond } from 'lucide-react';
import type { CatalogueEntry, Provider } from './model.ts';
import { loadCatalogue, paletteEntries, serviceTypesSnapshot, subscribeServiceTypes } from './catalogue.ts';
import { quickAddMatches, readQuickAddRecent, type QuickAddChoice } from './quickAdd.ts';

const providerLabels: Record<Provider, string> = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud' };
const allProviders: readonly Provider[] = ['azure', 'aws', 'gcp'];
const drawingIcons = { note: StickyNote, text: Type, frame: Frame, rectangle: Square, ellipse: Circle, diamond: Diamond } as const;

/**
 * Keyboard-first add: type a few letters, arrows to pick, Enter to place at the spot where the
 * box was opened ("/" uses the pointer, double-click the clicked point). Tab switches provider.
 */
import { useModuleMatches, type ModuleRequest } from './ModuleImport.tsx';
export function QuickAdd({ onModule, at, containerName, defaultProvider, onPick, onClose }: {
	/** Box position inside the canvas, in screen pixels from the canvas's top-left corner. */
	at: { left: number; top: number };
	/** Container the new resource will go into, when the point is inside one. */
	containerName?: string;
	defaultProvider?: Provider;
	onModule?: (request: ModuleRequest) => void;
	onPick: (choice: QuickAddChoice) => void;
	onClose: () => void;
}) {
	const [query, setQuery] = useState('');
	const [provider, setProvider] = useState<Provider | undefined>(defaultProvider);
	const [active, setActive] = useState(0);
	const [catalogues, setCatalogues] = useState<Partial<Record<Provider, readonly CatalogueEntry[]>>>({});
	const [failed, setFailed] = useState(false);
	const schemaVersion = useSyncExternalStore(subscribeServiceTypes, serviceTypesSnapshot);
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLUListElement>(null);
	const listId = useId();
	const recent = useMemo(() => readQuickAddRecent(), []);

	useEffect(() => {
		let live = true;
		for (const key of allProviders) {
			loadCatalogue(key).then(snapshot => { if (live) { setCatalogues(previous => ({ ...previous, [key]: paletteEntries(key, snapshot.entries) })); } }).catch(() => { if (live) { setFailed(true); } });
		}
		return () => { live = false; };
	}, [schemaVersion]);
	useEffect(() => { input.current?.focus(); }, []);

	const modules = useModuleMatches(query, provider);
	const choices = useMemo(() => quickAddMatches(query, catalogues, { provider, recent, limit: 50 }), [query, catalogues, provider, recent]);
	const current = Math.min(active, Math.max(0, choices.length - 1));
	useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current, choices]);

	const providers: (Provider | undefined)[] = [undefined, ...allProviders];
	function cycle(step: number) {
		const index = providers.indexOf(provider);
		setProvider(providers[(index + step + providers.length) % providers.length]);
		setActive(0);
	}

	return <div className="quick-add nodrag nopan" role="dialog" aria-label="Quick add" style={{ left: at.left, top: at.top }}
		onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
		onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { onClose(); } }}>
		<label className="quick-add-search"><Search size={14} aria-hidden="true" />
			<input ref={input} role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-label="Search resources and drawings"
				aria-activedescendant={choices[current] ? listId + '-' + current : undefined}
				placeholder="Add a resource or drawing… (vm, vnet, s3, note)" value={query} spellCheck={false}
				onChange={event => { setQuery(event.target.value); setActive(0); }}
				onKeyDown={event => {
					event.stopPropagation();
					if (event.key === 'Escape') { event.preventDefault(); onClose(); }
					else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(Math.min(choices.length - 1, current + 1)); }
					else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(Math.max(0, current - 1)); }
					else if (event.key === 'PageDown') { event.preventDefault(); setActive(Math.min(choices.length - 1, current + 8)); }
					else if (event.key === 'PageUp') { event.preventDefault(); setActive(Math.max(0, current - 8)); }
					else if (event.key === 'Tab' && event.ctrlKey) { event.preventDefault(); cycle(event.shiftKey ? -1 : 1); }
					else if (event.key === 'Enter' && modules[0] && onModule && (event.altKey || !choices.length)) { event.preventDefault(); onModule({ provider: modules[0].provider, item: modules[0] }); }
					else if (event.key === 'Enter' && choices[current]) { event.preventDefault(); onPick(choices[current]); }
				}} />
		</label>
		{onModule && <div className="quick-modules">
			<button type="button" onClick={() => onModule({ provider: provider ?? 'azure', query })}>Browse ready-made modules…</button>
			{query && modules.slice(0, 3).map(item => <button key={item.typeName} type="button" title={item.summary + ' · ' + item.publisher + ' · ' + item.license} onClick={() => onModule({ provider: item.provider, item })}>{item.name} · {item.version}</button>)}
		</div>}
		<div className="quick-add-providers" role="group" aria-label="Provider">
			{providers.map(key => <button key={key ?? 'all'} type="button" tabIndex={-1} aria-pressed={provider === key} onClick={() => { setProvider(key); setActive(0); input.current?.focus(); }}>{key ? providerLabels[key] : 'All'}</button>)}
		</div>
		<ul ref={list} id={listId} role="listbox" aria-label="Matches" className="quick-add-list">
			{choices.map((choice, index) => {
				const Icon = choice.kind === 'drawing' ? drawingIcons[(choice.shape ?? choice.item) as keyof typeof drawingIcons] ?? Square : undefined;
				return <li key={choice.key} id={listId + '-' + index} role="option" aria-selected={index === current}
					onPointerMove={() => { if (index !== current) { setActive(index); } }}
					onMouseDown={event => event.preventDefault()} onClick={() => onPick(choice)}>
					{choice.kind === 'resource' ? <img src={'./assets/' + choice.icon} alt="" draggable={false} /> : Icon && <Icon size={18} aria-hidden="true" />}
					<span className="quick-add-text"><span className="quick-add-label">{choice.label}</span><span className="quick-add-detail">{choice.detail}</span></span>
					{choice.kind === 'resource' && !provider && <span className="quick-add-provider">{providerLabels[choice.provider]}</span>}
					{choice.kind === 'resource' && recent.includes(choice.key) && !query && <span className="quick-add-provider">Recent</span>}
				</li>;
			})}
			{!choices.length && !modules.length && <li className="quick-add-empty" role="presentation">{failed && !Object.keys(catalogues).length ? 'The provider catalogue could not be loaded.' : Object.keys(catalogues).length ? 'Nothing matches “' + query + '”.' : <Loading>Loading the provider catalogue…</Loading>}</li>}
		</ul>
		<footer className="quick-add-hint">{containerName ? 'Goes into ' + containerName + ' · ' : ''}↑↓ choose · Enter add · Alt+Enter module · Ctrl+Tab provider · Esc close</footer>
	</div>;
}
