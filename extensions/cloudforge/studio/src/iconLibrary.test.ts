/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isLibraryIconPath, libraryIconPath, searchIconStrip, searchIcons, type IconLibraryIndex, type LibraryIcon } from './iconLibrary.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { resourceTypes } from './fixture.ts';
import { presentationSvg } from './exportPresentation.ts';
import type { Architecture, Resource } from './model.ts';

const icon = (slug: string, title: string, collection = 'brands', categories: string[] = [], aliases?: string[]): LibraryIcon => ({ slug, title, collection, categories, license: 'MIT', ...(aliases ? { aliases } : {}) });
const icons = [
	icon('kubernetes', 'Kubernetes', 'brands', ['DevOps', 'Kubernetes']),
	icon('k8s-pod', 'Pod', 'k8s', ['Kubernetes']),
	icon('azure-kubernetes-services', 'Kubernetes Services', 'azure', ['Containers', 'Kubernetes'], ['AKS']),
	icon('terraform', 'Terraform', 'brands', ['DevOps']),
	icon('hashicorp-terraform-cloud', 'HCP Terraform', 'brands', ['DevOps']),
];

test('library paths are the only icon paths accepted', () => {
	assert.equal(libraryIconPath('k8s-pod'), 'icon-library/thesvg/k8s-pod.svg');
	assert.ok(isLibraryIconPath('icon-library/thesvg/k8s-pod.svg'));
	for (const bad of ['icon-library/thesvg/../x.svg', 'icon-library/thesvg/X.svg', 'https://x/icon.svg', 'icon-library/thesvg/a.svg?x', undefined, 3]) { assert.equal(isLibraryIconPath(bad), false, String(bad)); }
});

test('search ranks title matches first and requires every word', () => {
	assert.deepEqual(searchIcons(icons, { query: 'terraform' }).map(entry => entry.slug), ['terraform', 'hashicorp-terraform-cloud']);
	assert.deepEqual(searchIcons(icons, { query: 'kubernetes' }).map(entry => entry.slug).slice(0, 2), ['kubernetes', 'azure-kubernetes-services']);
	assert.deepEqual(searchIcons(icons, { query: 'aks' }).map(entry => entry.slug), ['azure-kubernetes-services']);
	assert.deepEqual(searchIcons(icons, { query: 'pod kubernetes' }).map(entry => entry.slug), ['k8s-pod']);
	assert.equal(searchIcons(icons, { query: 'nothing here' }).length, 0);
});

test('the resource search offers a short ranked icon strip only while searching', () => {
	assert.deepEqual(searchIconStrip(icons, 'kubernetes').map(entry => entry.slug).slice(0, 2), ['kubernetes', 'azure-kubernetes-services']);
	assert.deepEqual(searchIconStrip(icons, 'kubernetes', 1).map(entry => entry.slug), ['kubernetes']);
	assert.deepEqual(searchIconStrip(icons, 'aks').map(entry => entry.slug), ['azure-kubernetes-services']);
	assert.equal(searchIconStrip(icons, '   ').length, 0);
	assert.equal(searchIconStrip(icons, 'nothing here').length, 0);
	assert.equal(searchIconStrip(icons, 'kubernetes', 0).length, 0);
});

test('collection and category filters narrow the results', () => {
	assert.deepEqual(searchIcons(icons, { collection: 'k8s' }).map(entry => entry.slug), ['k8s-pod']);
	assert.equal(searchIcons(icons, { category: 'Kubernetes' }).length, 3);
	assert.deepEqual(searchIcons(icons, { category: 'Kubernetes', collection: 'azure' }).map(entry => entry.slug), ['azure-kubernetes-services']);
});

test('a resource can use a library icon as its Replace icon choice', () => {
	const resource = { id: 'r', kind: 'vm', provider: 'azure', name: 'vm', region: 'UK South', settings: {}, blocks: [], positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } }, iconOverride: { provider: 'azure', icon: 'icon-library/thesvg/kubernetes.svg', label: 'Kubernetes' } } as unknown as Resource;
	assert.equal(resourceGraphic(resource).icon, 'icon-library/thesvg/kubernetes.svg');
	const unsafe = { ...resource, kind: Object.keys(resourceTypes)[0], iconOverride: { provider: 'azure', icon: 'icon-library/thesvg/../../x.svg', label: 'x' } } as Resource;
	assert.notEqual(resourceGraphic(unsafe).icon, unsafe.iconOverride!.icon);
});

test('icon drawings export as an embedded image with a caption', async () => {
	const realFetch = globalThis.fetch;
	const scope = globalThis as unknown as { FileReader?: unknown };
	const realReader = scope.FileReader;
	scope.FileReader ??= class { result = ''; onload?: () => void; onerror?: () => void; readAsDataURL(blob: Blob) { void blob.arrayBuffer().then(bytes => { this.result = 'data:' + blob.type + ';base64,' + Buffer.from(bytes).toString('base64'); this.onload?.(); }); } };
	globalThis.fetch = (async () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { headers: { 'content-type': 'image/svg+xml' } })) as typeof fetch;
	try {
		const architecture = { name: 'Icons', resources: [], connections: [], variables: [], items: [{ id: 'i', kind: 'icon', icon: 'icon-library/thesvg/kubernetes.svg', text: 'Cluster <1>', width: 72, height: 72, positions: { visual: { x: 10, y: 20 }, technical: { x: 10, y: 20 } }, members: [] }] } as unknown as Architecture;
		const svg = await presentationSvg(architecture);
		assert.match(svg, /<image href="data:image\/svg\+xml[^"]*" width="72" height="72"/);
		assert.match(svg, /Cluster &lt;1&gt;/);
	} finally { globalThis.fetch = realFetch; scope.FileReader = realReader; }
});

test('the vendored index matches the files on disk and keeps every licence', () => {
	const root = new URL('../assets/icon-library/', import.meta.url);
	const index = JSON.parse(readFileSync(new URL('index.json', root), 'utf8')) as IconLibraryIndex;
	assert.ok(index.icons.length > 5000);
	assert.ok(index.collections.some(collection => collection.id === 'k8s' && collection.count >= 30));
	for (const entry of index.icons) {
		assert.ok(entry.license, entry.slug);
		assert.ok(isLibraryIconPath(libraryIconPath(entry.slug)), entry.slug);
	}
	for (const slug of ['kubernetes', 'helm', 'k8s-pod', 'k8s-deployment', 'k8s-service', 'k8s-ingress', 'terraform']) {
		assert.ok(index.icons.some(entry => entry.slug === slug), slug);
		assert.ok(existsSync(new URL('thesvg/' + slug + '.svg', root)), slug);
	}
});
