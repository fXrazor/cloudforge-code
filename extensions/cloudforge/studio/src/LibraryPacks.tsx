/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Loading } from './Loading.tsx';
import { useContext, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileSymlink } from 'lucide-react';
import { BlockTiles, matchingBlocks } from './BlockTools.tsx';
import { loadCatalogue, paletteEntries } from './catalogue.ts';
import { docIcons } from './DocCard.tsx';
import { docKindIds, docKinds } from './elementDocs.ts';
import { libraryIconPath, loadIconLibrary, searchIcons, type LibraryIcon } from './iconLibrary.ts';
import { PickProjectPage } from './projectPages.ts';
import type { CatalogueEntry, Provider } from './model.ts';

const clouds: readonly { id: Provider; label: string }[] = [{ id: 'azure', label: 'Azure' }, { id: 'aws', label: 'AWS' }, { id: 'gcp', label: 'Google Cloud' }];
const shown = 12;

function Pack({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
	return <div className="shape-group"><h3><button type="button" aria-expanded={open} onClick={onToggle}>{title}{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></h3>{open && children}</div>;
}

/** Documentation cards, for the top of the drawer. */
export function DocPack({ needle, onReady }: { needle: string; onReady: (id: string) => void }) {
	const onProjectPage = useContext(PickProjectPage); const [open, setOpen] = useState(true); const page = !!onProjectPage && 'project page document existing'.includes(needle); const kinds = docKindIds.filter(id => ('documentation document ' + docKinds[id].card).toLowerCase().includes(needle)); if (!kinds.length && !page) { return null; }
	return <Pack title="Documentation" open={open || !!needle} onToggle={() => setOpen(value => !value)}><div className="doc-grid">{kinds.map(id => { const Icon = docIcons[id]; return <button key={id} type="button" aria-label={'Add ' + docKinds[id].card} title={docKinds[id].card + ' · click to add, or drag'} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-ready', 'card:' + id)} onClick={() => onReady('card:' + id)} style={{ '--doc': docKinds[id].colour } as React.CSSProperties}><Icon size={16}/>{docKinds[id].label}</button>; })}{page && <button type="button" aria-label="Show a project page" title="Put a page of the project documents on the canvas" onClick={onProjectPage}><FileSymlink size={16}/>Project page…</button>}</div></Pack>;
}

/** Cloud-neutral blocks, for a design whose cloud is not chosen yet. */
export function BlockPack({ needle, onReady }: { needle: string; onReady: (id: string) => void }) {
	const [open, setOpen] = useState(true); if (!matchingBlocks(needle).length) { return null; }
	return <Pack title="Any cloud" open={open || !!needle} onToggle={() => setOpen(value => !value)}><p className="pack-note">Plan first, choose a cloud later: select a block and press Make real.</p><BlockTiles needle={needle} onReady={onReady}/></Pack>;
}

/** Resources of each cloud and Kubernetes icons, a dozen at a time; the rest is one click away. */
export function CloudPacks({ needle, first, onResource, onIcon, onProvider, onIcons }: {
	needle: string; first: Provider; onResource: (entry: CatalogueEntry, provider: Provider) => void; onIcon: (slug: string) => void; onProvider: (provider: Provider) => void; onIcons: () => void;
}) {
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set([first, 'k8s'])); const [entries, setEntries] = useState<Partial<Record<Provider, readonly CatalogueEntry[]>>>({}); const [kubernetes, setKubernetes] = useState<readonly LibraryIcon[]>([]);
	const toggle = (id: string) => setOpen(now => { const next = new Set(now); if (!next.delete(id)) { next.add(id); } return next; });
	const wanted = clouds.filter(cloud => needle || open.has(cloud.id)).map(cloud => cloud.id).join();
	useEffect(() => { let live = true; for (const id of wanted.split(',').filter(Boolean) as Provider[]) { void loadCatalogue(id).then(snapshot => { if (live) { setEntries(now => now[id] ? now : { ...now, [id]: paletteEntries(id, snapshot.entries) }); } }, () => undefined); } return () => { live = false; }; }, [wanted]);
	useEffect(() => { let live = true; void loadIconLibrary().then(index => { if (live) { setKubernetes(searchIcons(index.icons, { collection: 'k8s' })); } }, () => undefined); return () => { live = false; }; }, []);
	const order = [...clouds].sort((a, b) => Number(b.id === first) - Number(a.id === first)); const pods = ['k8s-pod', 'k8s-deployment', 'k8s-service', 'k8s-ingress', 'k8s-namespace', 'k8s-configmap', 'k8s-secret', 'k8s-statefulset', 'k8s-daemonset', 'k8s-job', 'k8s-cronjob', 'k8s-persistentvolumeclaim'];
	const icons = kubernetes.filter(icon => ('kubernetes k8s ' + icon.title).toLowerCase().includes(needle)); const common = needle ? icons.slice(0, shown) : pods.flatMap(slug => icons.find(icon => icon.slug === slug) ?? []);
	return <>
		{order.map(cloud => {
			const all = entries[cloud.id]; const found = all?.filter(entry => (cloud.label + ' ' + entry.label + ' ' + entry.type).toLowerCase().includes(needle)) ?? []; if (needle && !found.length) { return null; }
			// Well-known services first, one tile for each picture.
			const seen = new Set<string>(); const tiles = [...found].sort((a, b) => Number(!!b.curated) - Number(!!a.curated) || a.label.length - b.label.length).filter(entry => !seen.has(entry.icon) && !!seen.add(entry.icon)).slice(0, shown);
			return <Pack key={cloud.id} title={cloud.label} open={!!needle || open.has(cloud.id)} onToggle={() => toggle(cloud.id)}>
				{all ? <div className="pack-grid">{tiles.map(entry => <button key={entry.type} type="button" aria-label={'Add ' + entry.label} title={entry.label + ' · a real ' + entry.type + ' resource'} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-catalogue', JSON.stringify({ provider: cloud.id, type: entry.type }))} onClick={() => onResource(entry, cloud.id)}><img src={'./assets/' + entry.icon} alt="" draggable={false}/></button>)}</div> : <Loading>Loading…</Loading>}
				{found.length > tiles.length && <button type="button" className="pack-more" onClick={() => onProvider(cloud.id)}>+{(found.length - tiles.length).toLocaleString()} resources</button>}
			</Pack>;
		})}
		{common.length > 0 && <Pack title="Kubernetes" open={!!needle || open.has('k8s')} onToggle={() => toggle('k8s')}>
			<div className="pack-grid">{common.map(icon => <button key={icon.slug} type="button" aria-label={'Add ' + icon.title} title={icon.title + ' · icon'} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-icon', JSON.stringify({ slug: icon.slug, title: icon.title }))} onClick={() => onIcon(icon.slug)}><img src={'./assets/' + libraryIconPath(icon.slug)} alt="" draggable={false}/></button>)}</div>
			{icons.length > common.length && <button type="button" className="pack-more" onClick={onIcons}>+{icons.length - common.length} icons</button>}
		</Pack>}
	</>;
}
