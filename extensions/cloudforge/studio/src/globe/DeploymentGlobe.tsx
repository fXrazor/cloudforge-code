/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment globe: where an architecture's resources deploy, per cloud region and zone. Shared by
 * the Technical Graph ("Globe" layout) and the Deployment Studio (live view while a plan applies).
 *
 * Presentation only. It receives a GlobeModel and reports selections; the one action that changes
 * the project (setting a provider's default region) is a callback the host decides to offer.
 * The WebGL scene is loaded on first open and disposed (renderer, context, observers) on unmount.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PROVIDER_COLORS, PROVIDER_NAMES, regionsFor, type GlobeProvider } from './cloudRegions.ts';
import { providerFocus, regionTitle, shortTypeLabel, STATUS_LABELS, UNPLACED_LABELS, type GlobeModel, type GlobeRegion, type GlobeResourceInput, type GlobeStatus } from './globeModel.ts';
import type { ColorBy, GlobeScene, GlobeTheme, SceneData } from './globeScene.ts';
import './globe.css';

export type ProviderFilter = 'all' | GlobeProvider;

const STATUS_DOT: Readonly<Record<GlobeStatus, string>> = { configured: '#94A3B8', planned: '#A78BFA', queued: '#60A5FA', deploying: '#FBBF24', active: '#34D399', error: '#F87171', drift: '#FB923C' };
const ARC_LEGEND = [['reference', 'Reference'], ['replication', 'Replication'], ['failover', 'Failover'], ['peering', 'Peering']] as const;

export interface DeploymentGlobeProps {
	readonly model: GlobeModel;
	readonly theme: GlobeTheme;
	/** `status` in the Deployment Studio, so pins read planned → deploying → deployed. */
	readonly colorBy?: ColorBy;
	/** Live apply: faster arcs, a feed of what is deploying now. */
	readonly live?: boolean;
	readonly provider: ProviderFilter;
	readonly onProvider: (provider: ProviderFilter) => void;
	readonly selectedRegion?: string;
	readonly onSelectRegion: (key: string | undefined) => void;
	readonly selectedResource?: string;
	readonly onSelectResource?: (id: string) => void;
	readonly onOpenResource?: (id: string) => void;
	/** Each provider's deployment target region (the project default), shown even with no resources. */
	readonly targets?: Readonly<Partial<Record<GlobeProvider, string>>>;
	/** Extra actions for the selected region, e.g. "Use as default region". */
	readonly regionActions?: (region: { readonly key: string; readonly provider: GlobeProvider; readonly code: string; readonly name: string }) => ReactNode;
	readonly emptyTitle?: string;
	readonly emptyText?: string;
	/** Pixels to shift the globe left while the side panel is open (default half the panel). */
	readonly panelInset?: number;
	/** Header line in the panel (e.g. the run state). */
	readonly caption?: ReactNode;
}

type Placeholder = { key: string; provider: GlobeProvider; code: string; name: string; city: string; lat: number; lng: number };

function parseKey(key: string): Placeholder | undefined {
	const [provider, code] = key.split(':') as [GlobeProvider, string];
	const region = PROVIDER_COLORS[provider] ? regionsFor(provider).find(item => item.code === code) : undefined;
	return region ? { key, provider, code, name: region.name, city: region.city, lat: region.lat, lng: region.lng } : undefined;
}

function plural(count: number, word: string): string { return count + ' ' + word + (count === 1 ? '' : 's'); }

export const DeploymentGlobe = memo(function DeploymentGlobe(props: DeploymentGlobeProps) {
	const { model, theme, colorBy = 'provider', live = false, provider, onProvider, selectedRegion, onSelectRegion, selectedResource, onSelectResource, onOpenResource, targets, regionActions } = props;
	const host = useRef<HTMLDivElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const scene = useRef<GlobeScene>(undefined);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState<string>();
	const [hovered, setHovered] = useState<string>();
	const [hoverArc, setHoverArc] = useState<string>();
	const [pointer, setPointer] = useState<{ x: number; y: number }>();
	const [zone, setZone] = useState<string>();
	const [panelOpen, setPanelOpen] = useState(true);
	const [showUnplaced, setShowUnplaced] = useState(false);
	const reducedMotion = useMemo(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, []);
	const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
	const callbacks = useRef({ onSelectRegion, selectedRegion });
	callbacks.current = { onSelectRegion, selectedRegion };

	const pauseRotation = useCallback(() => {
		scene.current?.setAutoRotate(false);
		if (idle.current) { clearTimeout(idle.current); }
		// Resume after a quiet spell, unless something is selected (then the view should stay put).
		idle.current = setTimeout(() => { if (!callbacks.current.selectedRegion) { scene.current?.setAutoRotate(true); } }, 8000);
	}, []);

	// Create the scene once; the module is loaded on demand.
	useEffect(() => {
		let disposed = false;
		const element = stage.current;
		if (!element) { return; }
		let observer: ResizeObserver | undefined;
		void import('./globeScene.ts').then(({ createGlobeScene }) => {
			if (disposed) { return; }
			try {
				const created = createGlobeScene(element, theme, {
					onRegionClick: key => { pauseRotation(); setZone(undefined); callbacks.current.onSelectRegion(key); },
					onRegionHover: key => setHovered(key),
					onArcHover: id => setHoverArc(id),
					onZoneClick: (_region, key) => { pauseRotation(); setZone(current => current === key ? undefined : key); },
					onBackgroundClick: () => { setZone(undefined); },
					onUserInteract: pauseRotation,
				}, reducedMotion);
				scene.current = created;
				const rect = element.getBoundingClientRect();
				created.resize(rect.width, rect.height);
				observer = new ResizeObserver(entries => { const box = entries[0]?.contentRect; if (box) { created.resize(box.width, box.height); } });
				observer.observe(element);
				setReady(true);
			} catch (error) {
				setFailed(error instanceof Error ? error.message : String(error));
			}
		}, error => { if (!disposed) { setFailed(String(error)); } });
		return () => {
			disposed = true;
			observer?.disconnect();
			if (idle.current) { clearTimeout(idle.current); }
			scene.current?.dispose();
			scene.current = undefined;
		};
		// The scene is created once; theme changes go through setTheme below.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => { scene.current?.setTheme(theme); }, [theme, ready]);
	// Centre the globe in the space the side panel leaves (wide views only).
	const [wide, setWide] = useState(true);
	useEffect(() => {
		const element = host.current;
		if (!element) { return; }
		const observer = new ResizeObserver(entries => setWide((entries[0]?.contentRect.width ?? 0) > 900));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	useEffect(() => { scene.current?.setOffset(panelOpen && wide ? -(props.panelInset ?? 182) : 0, 0); }, [ready, panelOpen, wide, props.panelInset]);

	const dimmed = useMemo(() => new Set(provider === 'all' ? [] : model.regions.filter(region => region.provider !== provider).map(region => region.key)), [model.regions, provider]);
	const selected = model.regions.find(region => region.key === selectedRegion);
	const placeholder = !selected && selectedRegion ? parseKey(selectedRegion) : undefined;
	const targetMarkers = useMemo(() => Object.entries(targets ?? {}).flatMap(([p, value]) => {
		const key = p + ':' + value;
		if (!value || model.regions.some(region => region.key === key) || (provider !== 'all' && provider !== p)) { return []; }
		const region = parseKey(key);
		return region ? [{ key, provider: region.provider, lat: region.lat, lng: region.lng, label: region.name }] : [];
	}).concat(placeholder && !Object.values(targets ?? {}).some(v => placeholder.key.endsWith(':' + v)) ? [{ key: placeholder.key, provider: placeholder.provider, lat: placeholder.lat, lng: placeholder.lng, label: placeholder.name }] : []), [targets, model.regions, provider, placeholder]);

	useEffect(() => {
		if (!ready || !scene.current) { return; }
		const data: SceneData = { regions: model.regions, arcs: model.arcs, dimmed, selected: selectedRegion, selectedZone: zone, hovered, colorBy, live, targets: targetMarkers };
		scene.current.update(data);
	}, [ready, model, dimmed, selectedRegion, zone, hovered, colorBy, live, targetMarkers]);

	// Camera: follow the selected region, else the provider's busiest region, else the whole estate.
	const focusKey = selectedRegion ?? 'provider:' + provider;
	useEffect(() => {
		if (!ready || !scene.current) { return; }
		const region = selected ?? placeholder;
		if (region) { scene.current.setAutoRotate(false); scene.current.focus(region.lat - (selected?.zones.length ? 1.6 : 0), region.lng, 1.6); return; }
		const point = providerFocus(model, provider);
		if (point) { scene.current.focus(point.lat, point.lng, provider === 'all' ? 2.3 : 1.6); }
		// Only when the focus target changes, not on every live update.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [ready, focusKey]);

	const shown = provider === 'all' ? model.regions : model.regions.filter(region => region.provider === provider);
	const counts = useMemo(() => {
		const out: Record<string, number> = { all: 0 };
		for (const region of model.regions) { out[region.provider] = (out[region.provider] ?? 0) + region.resources.length; out.all += region.resources.length; }
		return out;
	}, [model.regions]);
	const hoverRegion = model.regions.find(region => region.key === hovered);
	const hoverTarget = !hoverRegion && hovered ? parseKey(hovered) : undefined;
	const arc = model.arcs.find(item => item.id === hoverArc);
	const zoneItem = selected?.zones.find(item => item.key === zone);
	const listed: readonly GlobeResourceInput[] = zoneItem ? zoneItem.resources : selected?.resources ?? [];
	const deployingNow = live ? model.regions.flatMap(region => region.resources.filter(item => item.status === 'deploying' || item.status === 'error').map(item => ({ item, region }))).slice(0, 6) : [];
	const jumpProviders: readonly GlobeProvider[] = provider === 'all' ? (model.providers.length ? model.providers : ['aws', 'azure', 'gcp']) : [provider];

	const unplacedFiltered = model.unplaced.filter(entry => provider === 'all' || entry.resource.provider === provider || (provider === 'gcp' && entry.resource.provider === 'google'));

	return <div ref={host} className={'deploy-globe globe-theme-' + theme + (live ? ' is-live' : '')}
		onPointerMove={event => { const box = host.current?.getBoundingClientRect(); if (box) { setPointer({ x: event.clientX - box.left, y: event.clientY - box.top }); } }}
		onPointerLeave={() => { setPointer(undefined); setHovered(undefined); setHoverArc(undefined); }}>
		<div className="globe-backdrop" aria-hidden="true" />
		<div ref={stage} className="globe-stage" role="img" aria-label={'Globe of ' + plural(counts.all, 'resource') + ' in ' + plural(model.regions.length, 'region')} />
		{!ready && !failed ? <div className="globe-loading" aria-busy="true"><span className="globe-loading-orb" />Loading globe…</div> : null}
		{failed ? <div className="globe-empty"><b>The globe could not start</b><span>WebGL is not available in this window ({failed}). The resource lists still work.</span></div> : null}
		{ready && model.total === 0 ? <div className="globe-empty"><b>{props.emptyTitle ?? 'Nothing to place yet'}</b><span>{props.emptyText ?? 'Add resources with a region to see where they deploy.'}</span></div> : null}

		<div className="globe-bar" role="toolbar" aria-label="Globe filters">
			<div className="globe-segment" role="radiogroup" aria-label="Cloud provider">
				{(['all', 'aws', 'azure', 'gcp'] as const).map(item => <button key={item} type="button" role="radio" aria-checked={provider === item} disabled={item !== 'all' && !counts[item] && !targets?.[item]}
					onClick={() => { pauseRotation(); setZone(undefined); onProvider(item); if (selected && item !== 'all' && selected.provider !== item) { onSelectRegion(undefined); } }}>
					{item !== 'all' ? <i style={{ background: PROVIDER_COLORS[item] }} /> : null}
					{item === 'all' ? 'All providers' : PROVIDER_NAMES[item]}
					<small>{counts[item] ?? 0}</small>
				</button>)}
			</div>
			<label className="globe-jump"><span className="sr-only">Go to region</span>
				<select aria-label="Go to region" value={selectedRegion ?? ''} onChange={event => { pauseRotation(); setZone(undefined); onSelectRegion(event.target.value || undefined); }}>
					<option value="">{shown.length ? 'Go to region…' : 'Choose a region…'}</option>
					{shown.length ? <optgroup label="Regions in this architecture">{shown.map(region => <option key={region.key} value={region.key}>{regionTitle(region)} · {region.region.code} ({region.resources.length})</option>)}</optgroup> : null}
					{jumpProviders.map(p => <optgroup key={p} label={'All ' + PROVIDER_NAMES[p] + ' regions'}>
						{regionsFor(p).filter(region => !model.regions.some(item => item.key === p + ':' + region.code)).map(region => <option key={region.code} value={p + ':' + region.code}>{region.name} · {region.code}</option>)}
					</optgroup>)}
				</select>
			</label>
		</div>

		{(hoverRegion || hoverTarget) && pointer ? <div className="globe-hover" style={{ left: pointer.x + 16, top: pointer.y + 12 }} role="tooltip">
			{hoverRegion ? <>
				<div className="globe-hover-head"><i style={{ background: PROVIDER_COLORS[hoverRegion.provider] }} /><b>{hoverRegion.region.name}</b><code>{hoverRegion.region.code}</code></div>
				<div className="globe-hover-sub">{PROVIDER_NAMES[hoverRegion.provider]} · {hoverRegion.region.city} · <span style={{ color: STATUS_DOT[hoverRegion.status] }}>{STATUS_LABELS[hoverRegion.status]}</span></div>
				<div className="globe-hover-mix">{hoverRegion.breakdown.slice(0, 4).map(item => <span key={item.label}>{item.count}× {item.label}</span>)}{hoverRegion.breakdown.length > 4 ? <span>+{hoverRegion.breakdown.length - 4} more</span> : null}</div>
				<div className="globe-hover-foot">{plural(hoverRegion.resources.length, 'resource')}{hoverRegion.zones.length ? ' · ' + plural(hoverRegion.zones.length, 'zone') : ''}</div>
			</> : hoverTarget ? <>
				<div className="globe-hover-head"><i style={{ background: PROVIDER_COLORS[hoverTarget.provider] }} /><b>{hoverTarget.name}</b><code>{hoverTarget.code}</code></div>
				<div className="globe-hover-sub">{Object.values(targets ?? {}).includes(hoverTarget.code) ? 'Default region for new ' + PROVIDER_NAMES[hoverTarget.provider] + ' resources' : 'No resources here yet'}</div>
			</> : null}
		</div> : arc && pointer ? <div className="globe-hover" style={{ left: pointer.x + 16, top: pointer.y + 12 }} role="tooltip">
			<div className="globe-hover-head"><b>{arc.kind === 'reference' ? 'Cross-region link' : arc.kind.charAt(0).toUpperCase() + arc.kind.slice(1)}</b><small>{plural(arc.count, 'link')}</small></div>
			{arc.examples.map(example => <div key={example} className="globe-hover-mono">{example}</div>)}
		</div> : null}

		{live && deployingNow.length ? <div className="globe-feed" role="status" aria-live="polite">
			<b>Deploying now</b>
			{deployingNow.map(({ item, region }) => <button key={item.id} type="button" onClick={() => { onSelectRegion(region.key); onSelectResource?.(item.id); }}>
				<i className={'globe-dot' + (item.status === 'deploying' ? ' is-pulse' : '')} style={{ background: STATUS_DOT[item.status ?? 'configured'] }} />
				<span className="globe-mono">{item.address}</span><small>{region.region.code}</small>
			</button>)}
		</div> : null}

		<div className="globe-legend" aria-label="Legend">
			{colorBy === 'status'
				? (['planned', 'queued', 'deploying', 'active', 'error'] as const).map(status => <span key={status}><i style={{ background: STATUS_DOT[status] }} />{STATUS_LABELS[status]}</span>)
				: model.providers.map(p => <span key={p}><i style={{ background: PROVIDER_COLORS[p] }} />{PROVIDER_NAMES[p]}</span>)}
			{model.arcs.length ? <span className="globe-legend-sep" /> : null}
			{ARC_LEGEND.filter(([kind]) => model.arcs.some(item => item.kind === kind)).map(([kind, label]) => <span key={kind}><b className={'globe-arc-swatch kind-' + kind} />{label}</span>)}
		</div>

		<button type="button" className="globe-panel-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen(open => !open)} title={panelOpen ? 'Hide the region panel' : 'Show the region panel'}>{panelOpen ? 'Hide panel' : 'Regions'}</button>
		{panelOpen ? <aside className="globe-panel" aria-label="Regions and resources">
			{props.caption ? <div className="globe-caption">{props.caption}</div> : null}
			{selected || placeholder ? <>
				<header className="globe-panel-head">
					<button type="button" className="globe-back" onClick={() => { setZone(undefined); onSelectRegion(undefined); }} aria-label="Back to all regions">‹ All regions</button>
					<div className="globe-region-title">
						<span className="globe-badge" style={{ background: PROVIDER_COLORS[(selected ?? placeholder)!.provider] }}>{PROVIDER_NAMES[(selected ?? placeholder)!.provider]}</span>
						<h3>{selected ? selected.region.name : placeholder!.name}</h3>
						<p><code>{selected ? selected.region.code : placeholder!.code}</code> · {selected ? selected.region.city : placeholder!.city}{selected?.region.zones ? ' · ' + selected.region.zones + ' availability zones' : ''}</p>
					</div>
				</header>
				{regionActions ? <div className="globe-actions">{regionActions(selected ? { key: selected.key, provider: selected.provider, code: selected.region.code, name: selected.region.name } : placeholder!)}</div> : null}
				{selected ? <>
					<div className="globe-stats">
						<div><b>{selected.resources.length}</b><span>resources</span></div>
						{(Object.entries(selected.counts) as [GlobeStatus, number][]).map(([status, count]) => <div key={status}><b style={{ color: STATUS_DOT[status] }}>{count}</b><span>{STATUS_LABELS[status].toLowerCase()}</span></div>)}
					</div>
					<div className="globe-mix">{selected.breakdown.map(item => <span key={item.label}>{item.count}× {item.label}</span>)}</div>
					{selected.zones.length ? <div className="globe-zones" role="group" aria-label="Availability zones">
						<button type="button" aria-pressed={!zone} onClick={() => setZone(undefined)}>All<small>{selected.resources.length}</small></button>
						{selected.zones.map(item => <button key={item.key} type="button" aria-pressed={zone === item.key} onClick={() => setZone(zone === item.key ? undefined : item.key)}>
							<i style={{ background: STATUS_DOT[item.status] }} />{item.label}<small>{item.resources.length}</small>
						</button>)}
						{selected.regional ? <span className="globe-muted">{selected.regional} regional (no zone)</span> : null}
					</div> : <p className="globe-muted globe-note">No resource pins a zone here{selected.region.zones ? '' : ', and this region has no availability zones'}.</p>}
					<ul className="globe-resources">
						{listed.map(item => <li key={item.id}>
							<button type="button" className={item.id === selectedResource ? 'is-selected' : ''} onClick={() => onSelectResource?.(item.id)} onDoubleClick={() => onOpenResource?.(item.id)} title={onOpenResource ? 'Double-click to open' : undefined}>
								<i className={'globe-dot' + (item.status === 'deploying' ? ' is-pulse' : '')} style={{ background: STATUS_DOT[item.status ?? 'configured'] }} />
								<span className="globe-res-main"><span className="globe-mono">{item.address}</span><small>{item.typeLabel ?? shortTypeLabel(item.type)}{item.zone ? ' · zone ' + item.zone.replace(/^.*-/, '') : ''}{item.action ? ' · ' + item.action : ''}</small></span>
								<em>{STATUS_LABELS[item.status ?? 'configured']}</em>
							</button>
						</li>)}
					</ul>
				</> : <p className="globe-muted globe-note">No resources in this region. {regionActions ? 'You can make it the default for new resources.' : ''}</p>}
			</> : <>
				<header className="globe-panel-head"><h3>{provider === 'all' ? 'All regions' : PROVIDER_NAMES[provider] + ' regions'}</h3><p className="globe-muted">{plural(shown.reduce((n, r) => n + r.resources.length, 0), 'resource')} in {plural(shown.length, 'region')}{model.arcs.length ? ' · ' + plural(model.arcs.length, 'cross-region link') : ''}</p></header>
				<ul className="globe-regions">
					{shown.map(region => <li key={region.key}><GlobeRegionRow region={region} onSelect={() => { pauseRotation(); onSelectRegion(region.key); }} /></li>)}
				</ul>
				{!shown.length && model.total ? <p className="globe-muted globe-note">No {provider === 'all' ? '' : PROVIDER_NAMES[provider as GlobeProvider] + ' '}resources have a known region.</p> : null}
			</>}
			{unplacedFiltered.length ? <section className="globe-unplaced">
				<button type="button" aria-expanded={showUnplaced} onClick={() => setShowUnplaced(open => !open)}>{showUnplaced ? '▾' : '▸'} Not on the globe <small>{unplacedFiltered.length}</small></button>
				{showUnplaced ? <ul>{unplacedFiltered.map(entry => <li key={entry.resource.id}><button type="button" onClick={() => onSelectResource?.(entry.resource.id)}><span className="globe-mono">{entry.resource.address}</span><small>{UNPLACED_LABELS[entry.reason]}{entry.resource.region && entry.reason === 'unknown-region' ? ': ' + entry.resource.region : ''}</small></button></li>)}</ul> : null}
			</section> : null}
		</aside> : null}
	</div>;
});

function GlobeRegionRow({ region, onSelect }: { region: GlobeRegion; onSelect(): void }) {
	return <button type="button" className="globe-region-row" onClick={onSelect}>
		<i style={{ background: PROVIDER_COLORS[region.provider] }} />
		<span className="globe-res-main"><b>{region.region.name}</b><small><code>{region.region.code}</code> · {region.region.city}{region.zones.length ? ' · ' + region.zones.length + ' AZ' : ''}</small></span>
		<span className="globe-region-count"><b>{region.resources.length}</b><i className={'globe-dot' + (region.status === 'deploying' ? ' is-pulse' : '')} style={{ background: STATUS_DOT[region.status] }} title={STATUS_LABELS[region.status]} /></span>
	</button>;
}
