/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The WebGL side of the deployment globe (globe.gl + three). Loaded on demand by DeploymentGlobe,
 * so the Studio and Deployment Studio bundles only pay for three.js when the globe opens.
 *
 * Look: a dotted-land night globe in the spirit of GitHub's homepage globe, with CloudForge's own
 * colours: provider-coloured spikes for regions, pulsing rings where something is deploying or
 * selected, and gradient arcs for cross-region links. The light theme is a white page with a pale
 * porcelain globe and slate land dots.
 */

import Globe, { type GlobeInstance } from 'globe.gl';
import { feature } from 'topojson-client';
import countries from 'world-atlas/countries-110m.json';
import { AdditiveBlending, CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshPhongMaterial, NormalBlending, PlaneGeometry, SRGBColorSpace, Sprite, SpriteMaterial, type Object3D } from 'three';
import { PROVIDER_COLORS, type GlobeProvider } from './cloudRegions.ts';
import type { GlobeArc, GlobeArcKind, GlobeRegion, GlobeStatus, GlobeZone } from './globeModel.ts';

export type GlobeTheme = 'dark' | 'light';
export type ColorBy = 'provider' | 'status';

export const STATUS_COLORS: Readonly<Record<GlobeStatus, string>> = {
	configured: '#94A3B8', planned: '#A78BFA', queued: '#60A5FA', deploying: '#FBBF24', active: '#34D399', error: '#F87171', drift: '#FB923C',
};

export const ARC_COLORS: Readonly<Record<GlobeTheme, Readonly<Record<GlobeArcKind, string>>>> = {
	// Violet / teal / amber / fuchsia: none of them reads as a provider colour (AWS orange, Azure blue, Google red).
	dark: { reference: '#A78BFA', replication: '#2DD4BF', failover: '#FBBF24', peering: '#E879F9' },
	light: { reference: '#7C3AED', replication: '#0D9488', failover: '#D97706', peering: '#C026D3' },
};

const PALETTE = {
	dark: { globe: '#16195A', emissive: '#0A0C33', emissiveIntensity: 0.55, shininess: 0.7, land: 'rgba(129, 140, 248, 0.62)', atmosphere: '#6366F1', atmosphereAltitude: 0.2 },
	light: { globe: '#E8ECF8', emissive: '#F5F7FF', emissiveIntensity: 0.32, shininess: 0.5, land: 'rgba(67, 56, 202, 0.42)', atmosphere: '#818CF8', atmosphereAltitude: 0.14 },
} as const;

export interface SceneData {
	readonly regions: readonly GlobeRegion[];
	readonly arcs: readonly GlobeArc[];
	/** Regions shown faded (filtered out by the provider switch) still keep their place. */
	readonly dimmed: ReadonlySet<string>;
	readonly selected?: string;
	readonly selectedZone?: string;
	readonly hovered?: string;
	readonly colorBy: ColorBy;
	readonly live: boolean;
	/** Deployment target regions (per provider) with no resources yet: shown as hollow markers. */
	readonly targets: readonly { readonly key: string; readonly provider: GlobeProvider; readonly lat: number; readonly lng: number; readonly label: string }[];
}

export interface SceneEvents {
	onRegionClick(key: string): void;
	onRegionHover(key: string | undefined): void;
	onArcHover(id: string | undefined): void;
	onZoneClick(regionKey: string, zone: string): void;
	onBackgroundClick(): void;
	onUserInteract(): void;
}

export interface GlobeScene {
	update(data: SceneData): void;
	setTheme(theme: GlobeTheme): void;
	focus(lat: number, lng: number, altitude: number, ms?: number): void;
	setAutoRotate(on: boolean): void;
	/** Shifts the globe in the view (pixels), so it centres in the space a side panel leaves. */
	setOffset(x: number, y: number): void;
	resize(width: number, height: number): void;
	dispose(): void;
}

type PointDatum = { kind: 'region'; region: GlobeRegion } | { kind: 'target'; key: string; provider: GlobeProvider; lat: number; lng: number; label: string };
type RingDatum = { lat: number; lng: number; color: string; maxR: number; speed: number; period: number };
type BeaconDatum = { key: string; lat: number; lng: number; ping?: boolean };
/** One glow sprite per region: it breathes slowly, swells on hover and selection, and beats fast while deploying. */
type Beacon = { sprite: Sprite; base: number; phase: number; speed: number; boost: number; target: number; strength: number };
type HtmlDatum = { kind: 'zone'; region: GlobeRegion; zone: GlobeZone } | { kind: 'label'; region: GlobeRegion };

function rgba(hex: string, alpha: number): string {
	const c = new Color(hex);
	return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${alpha.toFixed(3)})`;
}

let landCache: object[] | undefined;
function land(): object[] {
	if (!landCache) {
		const collection = feature(countries as never, (countries.objects as Record<string, never>).countries) as unknown as { features: { type: string; properties?: { name?: string }; geometry: unknown }[] };
		// Antarctica's dots crowd the south pole and no region is there. North Korea's 1:110m outline
		// makes h3-js 4.5 polygonToCells throw, so it is drawn from a simplified outline instead.
		landCache = collection.features.filter(item => item.properties?.name !== 'Antarctica').map(item => item.properties?.name === 'North Korea'
			? { ...item, geometry: { type: 'Polygon', coordinates: [[[124.3, 39.9], [125.2, 37.7], [126.7, 37.8], [128.4, 38.6], [129.7, 40.9], [130.7, 42.3], [129.8, 43.0], [128.0, 42.0], [126.0, 41.0], [124.3, 39.9]]] } }
			: item);
	}
	return landCache;
}

export function createGlobeScene(element: HTMLElement, theme: GlobeTheme, events: SceneEvents, reducedMotion: boolean): GlobeScene {
	const globe: GlobeInstance = new Globe(element, { rendererConfig: { antialias: true, alpha: true, powerPreference: 'low-power' }, animateIn: !reducedMotion });
	const renderer = globe.renderer();
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	let current: GlobeTheme = theme;
	let data: SceneData | undefined;
	const material = new MeshPhongMaterial();

	// ---- Beacons ------------------------------------------------------------------------------
	const glow = (() => {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 128;
		const ctx = canvas.getContext('2d')!;
		const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
		g.addColorStop(0, 'rgba(255,255,255,1)');
		g.addColorStop(0.18, 'rgba(255,255,255,0.85)');
		g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
		g.addColorStop(1, 'rgba(255,255,255,0)');
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 128, 128);
		return new CanvasTexture(canvas);
	})();
	const beacons = new Map<string, Beacon>();
	let beaconSignature = '';
	function beaconFor(key: string): Sprite {
		let beacon = beacons.get(key);
		if (!beacon) {
			const material = new SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: current === 'dark' ? AdditiveBlending : NormalBlending });
			const sprite = new Sprite(material);
			sprite.renderOrder = 2;
			beacon = { sprite, base: 6, phase: Math.random() * Math.PI * 2, speed: 1, boost: 0, target: 0, strength: 0.7 };
			beacons.set(key, beacon);
		}
		return beacon.sprite;
	}
	// ---- Selection ping ------------------------------------------------------------------------
	// A flat disc on the surface (dot, two fixed rings, three ripples) drawn into a canvas texture
	// each frame. It lies under the spikes, arcs, glow and labels so it marks without shouting.
	const pingCanvas = document.createElement('canvas');
	pingCanvas.width = pingCanvas.height = 256;
	const pingCtx = pingCanvas.getContext('2d')!;
	const pingTexture = new CanvasTexture(pingCanvas);
	pingTexture.colorSpace = SRGBColorSpace;
	const pingMaterial = new MeshBasicMaterial({ map: pingTexture, transparent: true, depthWrite: false });
	const pingMesh = new Mesh(new PlaneGeometry(16, 16), pingMaterial);
	pingMesh.renderOrder = 1;
	let pingColor = '#ffffff';
	function drawPing(now: number) {
		const ctx = pingCtx;
		const c = 128;
		ctx.clearRect(0, 0, 256, 256);
		ctx.strokeStyle = ctx.fillStyle = pingColor;
		for (let i = 0; i < 3; i++) {
			const t = reducedMotion ? 0.55 + i * 0.15 : ((now / 2600 + i / 3) % 1);
			ctx.globalAlpha = (1 - t) * 0.55;
			ctx.lineWidth = 5 - 3.5 * t;
			ctx.beginPath(); ctx.arc(c, c, 22 + t * 100, 0, Math.PI * 2); ctx.stroke();
		}
		ctx.globalAlpha = 0.85; ctx.lineWidth = 6;
		ctx.beginPath(); ctx.arc(c, c, 38, 0, Math.PI * 2); ctx.stroke();
		ctx.globalAlpha = 0.5; ctx.lineWidth = 3.5;
		ctx.beginPath(); ctx.arc(c, c, 52, 0, Math.PI * 2); ctx.stroke();
		ctx.globalAlpha = 1;
		ctx.beginPath(); ctx.arc(c, c, 20, 0, Math.PI * 2); ctx.fill();
		ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff';
		ctx.beginPath(); ctx.arc(c, c, 20, 0, Math.PI * 2); ctx.stroke();
		pingTexture.needsUpdate = true;
	}
	let pingKey: string | undefined;

	let frame = 0;
	let last = performance.now();
	const animate = (now: number) => {
		const dt = Math.min(0.1, (now - last) / 1000);
		last = now;
		for (const beacon of beacons.values()) {
			// Ease towards the hover/selection target, then breathe around it.
			beacon.boost += (beacon.target - beacon.boost) * Math.min(1, dt * 9);
			const wave = reducedMotion ? 0 : Math.sin(now / 1000 * beacon.speed * Math.PI * 2 / 2.6 + beacon.phase);
			const scale = beacon.base * (1 + beacon.boost * 0.7 + wave * 0.12 * beacon.speed);
			beacon.sprite.scale.set(scale, scale, 1);
			beacon.sprite.material.opacity = Math.min(1, beacon.strength * (0.78 + wave * 0.14 + beacon.boost * 0.35));
		}
		if (pingKey) { drawPing(now); }
		frame = requestAnimationFrame(animate);
	};
	frame = requestAnimationFrame(animate);

	// Pointer everywhere over the globe; a closed hand only while it is being dragged.
	let engaged = false;
	const onDragStart = () => { engaged = true; };
	const onDragChange = () => { if (engaged) { element.classList.add('is-dragging'); } };
	const onDragEnd = () => { engaged = false; element.classList.remove('is-dragging'); };

	const applyTheme = () => {
		const p = PALETTE[current];
		material.color = new Color(p.globe);
		material.emissive = new Color(p.emissive);
		material.emissiveIntensity = p.emissiveIntensity;
		material.shininess = p.shininess;
		material.needsUpdate = true;
		globe.globeMaterial(material).atmosphereColor(p.atmosphere).atmosphereAltitude(p.atmosphereAltitude).hexPolygonColor(() => p.land);
		for (const beacon of beacons.values()) { beacon.sprite.material.blending = current === 'dark' ? AdditiveBlending : NormalBlending; beacon.sprite.material.needsUpdate = true; }
		if (data) { draw(data); }
	};

	globe
		.backgroundColor('rgba(0,0,0,0)')
		.showGraticules(false)
		.hexPolygonsData(land())
		.hexPolygonResolution(3)
		.hexPolygonMargin(0.42)
		.hexPolygonUseDots(true)
		.hexPolygonsTransitionDuration(0)
		.pointsMerge(false)
		.pointResolution(10)
		.pointLat(d => (d as PointDatum).kind === 'region' ? ((d as PointDatum & { kind: 'region' }).region.lat) : (d as { lat: number }).lat)
		.pointLng(d => (d as PointDatum).kind === 'region' ? ((d as PointDatum & { kind: 'region' }).region.lng) : (d as { lng: number }).lng)
		.pointsTransitionDuration(reducedMotion ? 0 : 600)
		.pointLabel(() => '')
		.onPointClick(d => { const p = d as PointDatum; events.onRegionClick(p.kind === 'region' ? p.region.key : p.key); })
		.onPointHover(d => { const p = d as PointDatum | null; events.onRegionHover(p ? (p.kind === 'region' ? p.region.key : p.key) : undefined); })
		.objectLat(d => (d as BeaconDatum).lat).objectLng(d => (d as BeaconDatum).lng).objectAltitude(d => (d as BeaconDatum).ping ? 0.002 : 0.004).objectFacesSurface(true)
		.objectThreeObject(d => ((d as BeaconDatum).ping ? pingMesh : beaconFor((d as BeaconDatum).key)) as Object3D)
		.objectLabel(() => '')
		// The glow is the region's larger hit target.
		.onObjectClick(d => events.onRegionClick((d as BeaconDatum).key))
		.onObjectHover(d => events.onRegionHover(d ? (d as BeaconDatum).key : undefined))
		.arcStartLat(d => (d as GlobeArc).startLat).arcStartLng(d => (d as GlobeArc).startLng)
		.arcEndLat(d => (d as GlobeArc).endLat).arcEndLng(d => (d as GlobeArc).endLng)
		.arcLabel(() => '')
		.arcsTransitionDuration(0)
		.onArcHover(d => events.onArcHover(d ? (d as GlobeArc).id : undefined))
		.ringLat(d => (d as RingDatum).lat).ringLng(d => (d as RingDatum).lng)
		.ringColor((d: object) => { const color = (d as RingDatum).color; return (t: number) => rgba(color, Math.max(0, 1 - t) * 0.9); })
		.ringMaxRadius(d => (d as RingDatum).maxR)
		.ringPropagationSpeed(d => (d as RingDatum).speed)
		.ringRepeatPeriod(d => (d as RingDatum).period)
		.htmlLat(d => (d as HtmlDatum).region.lat)
		.htmlLng(d => (d as HtmlDatum).region.lng)
		.htmlAltitude(0.02)
		.htmlTransitionDuration(0)
		.htmlElement(d => htmlFor(d as HtmlDatum))
		.onGlobeClick(() => events.onBackgroundClick());

	function htmlFor(d: HtmlDatum): HTMLElement {
		// globe.gl positions the returned element with its own transform, so the visible marker is a
		// child of a zero-size anchor and carries its own offset.
		const anchor = document.createElement('div');
		anchor.className = 'globe-html-anchor';
		const el = document.createElement('button');
		anchor.append(el);
		el.type = 'button';
		el.style.pointerEvents = 'auto';
		const tint = PROVIDER_COLORS[d.region.provider];
		el.style.setProperty('--tint', tint);
		if (d.kind === 'zone') {
			el.className = 'globe-zone-chip' + (data?.selectedZone === d.zone.key ? ' is-active' : '');
			// Chips sit in a row under the region in screen space, so they never overlap at any zoom.
			const index = d.region.zones.indexOf(d.zone);
			el.style.transform = `translate(calc(-50% + ${Math.round((index - (d.region.zones.length - 1) / 2) * 104)}px), 24px)`;
			el.style.setProperty('--status', STATUS_COLORS[d.zone.status]);
			el.innerHTML = '<i></i>';
			const text = document.createElement('span');
			text.textContent = d.zone.label + ' · ' + d.zone.resources.length;
			el.append(text);
			el.title = d.zone.label + ': ' + d.zone.resources.length + ' resource' + (d.zone.resources.length === 1 ? '' : 's');
			el.addEventListener('click', event => { event.stopPropagation(); events.onZoneClick(d.region.key, d.zone.key); });
		} else {
			el.className = 'globe-region-label';
			el.tabIndex = -1;
			el.textContent = d.region.region.name;
			el.addEventListener('click', event => { event.stopPropagation(); events.onRegionClick(d.region.key); });
		}
		return anchor;
	}

	function draw(next: SceneData): void {
		data = next;
		const maxCount = Math.max(1, ...next.regions.map(region => region.resources.length));
		const colorOf = (region: GlobeRegion) => next.colorBy === 'status' ? STATUS_COLORS[region.status] : PROVIDER_COLORS[region.provider];
		const points: PointDatum[] = [...next.regions.map(region => ({ kind: 'region' as const, region })), ...next.targets.map(target => ({ kind: 'target' as const, ...target }))];
		globe
			.pointsData(points)
			.pointColor(d => {
				const p = d as PointDatum;
				if (p.kind === 'target') { return rgba(PROVIDER_COLORS[p.provider], 0.55); }
				const dim = next.dimmed.has(p.region.key);
				return dim ? rgba(colorOf(p.region), current === 'dark' ? 0.18 : 0.22) : colorOf(p.region);
			})
			// Spikes: taller with more resources (log scale so one busy region does not dwarf the rest).
			.pointAltitude(d => {
				const p = d as PointDatum;
				if (p.kind === 'target') { return 0.01; }
				const base = 0.03 + 0.17 * Math.log1p(p.region.resources.length) / Math.log1p(maxCount);
				return p.region.key === next.selected || p.region.key === next.hovered ? base + 0.03 : base;
			})
			.pointRadius(d => {
				const p = d as PointDatum;
				if (p.kind === 'target') { return 0.55; }
				return (p.region.key === next.selected ? 0.42 : 0.3) + 0.12 * Math.min(1, p.region.resources.length / maxCount);
			});
		const arcPalette = ARC_COLORS[current];
		globe
			.arcsData(next.arcs as GlobeArc[])
			.arcColor((d: object) => {
				const arc = d as GlobeArc;
				const dim = next.dimmed.has(arc.from) && next.dimmed.has(arc.to);
				const focus = !next.selected || arc.from === next.selected || arc.to === next.selected;
				const alpha = dim ? 0.12 : focus ? 0.95 : 0.3;
				const kind = arcPalette[arc.kind];
				return [rgba(PROVIDER_COLORS[arc.providers[0]], alpha * 0.85), rgba(kind, alpha), rgba(PROVIDER_COLORS[arc.providers[1]], alpha * 0.85)];
			})
			.arcStroke(d => 0.35 + Math.min(0.6, (d as GlobeArc).count * 0.08))
			.arcDashLength(d => (d as GlobeArc).live ? 0.35 : 0.6)
			.arcDashGap(d => (d as GlobeArc).live ? 0.12 : 0.25)
			.arcDashInitialGap(() => Math.random())
			.arcDashAnimateTime(d => reducedMotion ? 0 : (d as GlobeArc).live ? 1100 : 3200)
			.arcAltitudeAutoScale(0.42);
		const rings: RingDatum[] = [];
		for (const region of next.regions) {
			if (next.dimmed.has(region.key)) { continue; }
			const deploying = region.status === 'deploying' || (next.live && region.status === 'queued');
			if (deploying) { rings.push({ lat: region.lat, lng: region.lng, color: STATUS_COLORS[region.status], maxR: region.status === 'deploying' ? 5 : 3, speed: 2.4, period: region.status === 'deploying' ? 700 : 1400 }); }
			else if (region.status === 'error') { rings.push({ lat: region.lat, lng: region.lng, color: STATUS_COLORS.error, maxR: 3.5, speed: 1.6, period: 1600 }); }
		}
		globe.ringsData(reducedMotion ? rings.map(ring => ({ ...ring, period: 0 })) : rings);
		const selected = next.regions.find(region => region.key === next.selected);
		const target = selected ? undefined : next.targets.find(item => item.key === next.selected);
		const pinged = selected ? { key: selected.key, lat: selected.lat, lng: selected.lng, color: PROVIDER_COLORS[selected.provider] }
			: target ? { key: target.key, lat: target.lat, lng: target.lng, color: PROVIDER_COLORS[target.provider] } : undefined;
		pingKey = pinged?.key;
		if (pinged) { pingColor = pinged.color; drawPing(performance.now()); }
		const signature = next.regions.map(region => region.key + '@' + region.lat.toFixed(2) + ',' + region.lng.toFixed(2)).join('|') + '#' + (pinged ? pinged.key + '@' + pinged.lat.toFixed(2) + ',' + pinged.lng.toFixed(2) : '');
		if (signature !== beaconSignature) {
			beaconSignature = signature;
			for (const key of [...beacons.keys()]) { if (!next.regions.some(region => region.key === key)) { beacons.get(key)!.sprite.material.dispose(); beacons.delete(key); } }
			const objects: BeaconDatum[] = next.regions.map(region => ({ key: region.key, lat: region.lat, lng: region.lng }));
			globe.objectsData(pinged ? [{ key: pinged.key, lat: pinged.lat, lng: pinged.lng, ping: true }, ...objects] : objects);
		}
		for (const region of next.regions) {
			beaconFor(region.key);
			const beacon = beacons.get(region.key)!;
			const dim = next.dimmed.has(region.key);
			beacon.sprite.material.color = new Color(colorOf(region));
			beacon.base = 5 + 7 * Math.sqrt(region.resources.length / maxCount);
			beacon.speed = region.status === 'deploying' ? 3.2 : region.status === 'error' ? 1.8 : 1;
			// The selected region's glow steps back so the ping underneath keeps its provider colour.
			beacon.strength = dim ? 0.12 : region.key === next.selected ? 0.25 : current === 'dark' ? 0.75 : 0.55;
			beacon.target = region.key === next.selected ? 0 : region.key === next.hovered ? 0.6 : 0;
		}
		const html: HtmlDatum[] = selected ? [{ kind: 'label', region: selected }, ...selected.zones.map(zone => ({ kind: 'zone' as const, region: selected, zone }))] : [];
		globe.htmlElementsData(html);
	}

	const controls = globe.controls();
	controls.autoRotate = !reducedMotion;
	controls.autoRotateSpeed = 0.35;
	controls.enableDamping = true;
	controls.minDistance = 130;
	controls.maxDistance = 520;
	const onStart = () => events.onUserInteract();
	controls.addEventListener('start', onStart);
	controls.addEventListener('start', onDragStart);
	controls.addEventListener('change', onDragChange);
	controls.addEventListener('end', onDragEnd);
	applyTheme();
	globe.pointOfView({ lat: 30, lng: 0, altitude: 2.3 });

	return {
		update: draw,
		setTheme(next) { if (next !== current) { current = next; applyTheme(); } },
		focus(lat, lng, altitude, ms = 1000) { globe.pointOfView({ lat, lng, altitude }, reducedMotion ? 0 : ms); },
		setAutoRotate(on) { controls.autoRotate = on && !reducedMotion; },
		setOffset(x, y) { globe.globeOffset([x, y]); },
		resize(width, height) { if (width > 0 && height > 0) { globe.width(width).height(height); } },
		dispose() {
			controls.removeEventListener('start', onStart);
			controls.removeEventListener('start', onDragStart);
			controls.removeEventListener('change', onDragChange);
			controls.removeEventListener('end', onDragEnd);
			cancelAnimationFrame(frame);
			for (const beacon of beacons.values()) { beacon.sprite.material.dispose(); }
			beacons.clear();
			glow.dispose();
			pingTexture.dispose();
			pingMaterial.dispose();
			pingMesh.geometry.dispose();
			globe.pauseAnimation();
			globe.pointsData([]).arcsData([]).ringsData([]).htmlElementsData([]).objectsData([]).hexPolygonsData([]);
			globe._destructor();
			material.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			renderer.domElement.remove();
			element.replaceChildren();
		},
	};
}
