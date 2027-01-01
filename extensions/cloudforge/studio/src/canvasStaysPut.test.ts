/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// An update of the design moves nothing that was already on the canvas, and not the view either.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewToShow } from './fitCanvas.ts';
import { planGlide, shownUnderNewIds } from './glide.ts';
import { rebaseSnapshot } from './historyRebase.ts';
import type { Architecture } from './model.ts';
import { createRekeyer, snapshotIdMap } from './resourceIdentity.ts';
import { placeOnCanvas, projectGraphSnapshotToArchitecture, refreshPrevious } from './serviceAdapter.ts';
import type { HostGraphSnapshot } from './webviewBridge.ts';

const at = (id: string, x: number, parentId?: string) => ({ id, position: { x, y: 0 }, ...(parentId ? { parentId } : {}) });

test('a resource that is added or removed makes no other element slide', () => {
	const shown = [at('node-1', 0), at('node-2', 100, 'node-1'), at('node-3', 700)];
	const before = new Map([['node-1', 'rg'], ['node-2', 'net'], ['node-3', 'store']]);
	const added = new Map([['node-1', 'kv'], ['node-2', 'rg'], ['node-3', 'net'], ['node-4', 'store']]);
	const next = [at('node-1', 1000), at('node-2', 0), at('node-3', 100, 'node-2'), at('node-4', 700)];
	assert.ok(planGlide(shown, next), 'by id alone everything would slide');
	assert.equal(planGlide(shownUnderNewIds(shown, before, added), next), undefined);
	const removed = new Map([['node-1', 'net'], ['node-2', 'store']]);
	assert.equal(planGlide(shownUnderNewIds(shown, before, removed), [at('node-1', 100), at('node-2', 700)]), undefined);
});

test('an element that really moved still slides, also with a new id or a new name', () => {
	const shown = [at('node-1', 0), at('note', 50)];
	const glide = planGlide(shownUnderNewIds(shown, new Map([['node-1', 'rg']]), new Map([['node-2', 'rg']])), [at('node-2', 300), at('note', 50)]);
	assert.deepEqual([glide?.from.get('node-2'), glide?.to.get('node-2'), glide?.from.has('note')], [{ x: 0, y: 0 }, { x: 300, y: 0 }, false]);
	assert.equal(shownUnderNewIds(shown, new Map([['node-1', 'rg']]), new Map([['node-1', 'renamed']]))[0].id, 'node-1');
});

const node = (id: string, resourceType: string, name: string) => ({ id, kind: 'resource', resourceType, name, label: name, hasSource: true });
const edge = (fromId: string, toId: string) => ({ fromId, toId, kind: 'reference' });
const snapshot = (revision: string, nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[]) => ({ workspaceId: 'w', architectureId: 'a', architectureName: 'A', sourceRevision: revision.repeat(64), status: 'complete', nodes, edges, diagnostics: [] }) as unknown as HostGraphSnapshot;
const named = (architecture: Architecture, name: string) => architecture.resources.find(resource => resource.name === name)!;

function refresh(baseline: Architecture, present: Architecture, next: HostGraphSnapshot) {
	const map = snapshotIdMap(next.nodes, [present, baseline]); const rekey = createRekeyer(map);
	const projected = projectGraphSnapshotToArchitecture(next, { previousArchitecture: refreshPrevious(rekey(baseline), rekey(present)) });
	const placed = placeOnCanvas(projected.architecture, baseline, present, projected.unplaced, rekey);
	return { placed, canvas: rebaseSnapshot(rekey(present), rekey(placed.base), placed.architecture, { preserveConflicts: true }) };
}
const places = (architecture: Architecture, names: readonly string[]) => names.map(name => [name, named(architecture, name).positions.visual, named(architecture, name).containerSize]);
const first = snapshot('a', [node('node-1', 'azurerm_resource_group', 'rg'), node('node-2', 'azurerm_storage_account', 'store'), node('node-3', 'azurerm_subnet', 'app'), node('node-4', 'azurerm_virtual_network', 'net')], [edge('node-1', 'node-2'), edge('node-1', 'node-4'), edge('node-4', 'node-3')]);
const all = ['rg', 'store', 'app', 'net'];

test('a resource added in the files goes where its container is now, not where it was at the last save', () => {
	const baseline = projectGraphSnapshotToArchitecture(first).architecture;
	const present = { ...baseline, resources: baseline.resources.map(resource => ({ ...resource, positions: { visual: { x: resource.positions.visual.x + 900, y: resource.positions.visual.y + 400 }, technical: resource.positions.technical } })) };
	const next = snapshot('b', [node('node-1', 'azurerm_network_interface', 'nic'), node('node-2', 'azurerm_resource_group', 'rg'), node('node-3', 'azurerm_storage_account', 'store'), node('node-4', 'azurerm_subnet', 'app'), node('node-5', 'azurerm_virtual_network', 'net')], [edge('node-2', 'node-3'), edge('node-2', 'node-5'), edge('node-5', 'node-4'), edge('node-4', 'node-1')]);
	const { canvas } = refresh(baseline, present, next);
	// A container may grow for what is added to it, but it stays where it is.
	assert.deepEqual(places(canvas, all).map(place => place.slice(0, 2)), places(present, all).map(place => place.slice(0, 2)));
	const nic = named(canvas, 'nic').positions.visual; const subnet = named(canvas, 'app');
	assert.ok(nic.x > subnet.positions.visual.x && nic.x < subnet.positions.visual.x + subnet.containerSize!.width && nic.y > subnet.positions.visual.y, JSON.stringify([nic, subnet.positions.visual]));
});

test('a refresh changes no place, also when an unsaved edit took a resource out of its container', () => {
	const baseline = projectGraphSnapshotToArchitecture(first).architecture;
	const present = { ...baseline, resources: baseline.resources.map(resource => resource.name === 'store' ? { ...resource, visualParentId: null, positions: { visual: { x: 4000, y: 3000 }, technical: { x: 4000, y: 3000 } } } : resource) };
	const { canvas } = refresh(baseline, present, { ...first, sourceRevision: 'c'.repeat(64) });
	assert.deepEqual(places(canvas, all), places(present, all));
	assert.equal(named(canvas, 'store').visualParentId, null);
});

test('saving what was typed keeps the places it had while it was unsaved', () => {
	const baseline = projectGraphSnapshotToArchitecture(first).architecture;
	const typed = { ...baseline, resources: baseline.resources.map(resource => ({ ...resource, positions: { visual: { x: resource.positions.visual.x + 500, y: resource.positions.visual.y }, technical: resource.positions.technical }, ...(resource.containerSize ? { containerSize: { width: resource.containerSize.width + 200, height: resource.containerSize.height } } : {}) })) };
	const next = { ...first, sourceRevision: 'e'.repeat(64) };
	const projected = projectGraphSnapshotToArchitecture(next, { previousArchitecture: refreshPrevious(baseline, typed) });
	const placed = placeOnCanvas(projected.architecture, typed, typed, projected.unplaced);
	assert.deepEqual(places(placed.architecture, all), places(typed, all));
});

test('undo after a refresh still takes a move back', () => {
	const baseline = projectGraphSnapshotToArchitecture(first).architecture;
	const present = { ...baseline, resources: baseline.resources.map(resource => resource.name === 'store' ? { ...resource, positions: { visual: { x: resource.positions.visual.x + 40, y: resource.positions.visual.y }, technical: resource.positions.technical } } : resource) };
	const { placed } = refresh(baseline, present, { ...first, sourceRevision: 'd'.repeat(64) });
	assert.deepEqual(places(rebaseSnapshot(baseline, placed.base, placed.architecture, { preserveConflicts: true }), all), places(baseline, all));
});

test('the view stays when what was added can be seen, pans when it fits and zooms out only when it must', () => {
	const pane = { width: 1200, height: 900 }; const view = { x: 0, y: 0, zoom: 1 };
	assert.equal(viewToShow({ x: 200, y: 200, width: 300, height: 200 }, view, pane), undefined);
	const pan = viewToShow({ x: 1500, y: 200, width: 300, height: 200 }, view, pane)!;
	assert.deepEqual([pan.zoom, pan.y, pan.x], [1, 0, 1200 - 28 - 1800]);
	const out = viewToShow({ x: 0, y: 0, width: 4000, height: 500 }, view, pane)!;
	assert.ok(out.zoom < 1 && out.x >= 0 && 4000 * out.zoom + out.x <= 1200);
});

test('clicking a resource on the canvas selects it without zooming, while side-panel navigation focuses it', () => {
	const appSource = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');
	const openMatch = appSource.match(/const openResource = useCallback\([\s\S]*?\}, \[[^\]]*\]\);/);
	assert.ok(openMatch, 'expected openResource callback in App.tsx');
	assert.doesNotMatch(openMatch[0], /setPendingFocusId|fitView|fitBounds|setCenter|setViewport/, 'openResource must not move or zoom the canvas when clicking an element on the canvas');
	assert.match(appSource, /onOpen=\{openResource\}/, 'DesignCanvas clicks must use openResource');
	assert.match(appSource, /const revealResource = useCallback\([\s\S]*?setPendingFocusId\(id\)/, 'revealResource must focus the target on explicit side-panel navigation');
	assert.match(appSource, /<ArchitectureOverview[^>]*onSelect=\{revealResource\}/);
	assert.match(appSource, /onRevealResource=\{revealResource\}/);
	assert.match(appSource, /<VariablePanel[^>]*onNavigate=\{revealResource\}/);
});
