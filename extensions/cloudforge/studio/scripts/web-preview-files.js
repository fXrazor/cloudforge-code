/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Runs before the Studio on a published web preview. Thousands of small assets are kept in a
// few JSON packs (see pack-web-preview.ts); this hands them back to fetch() and to images.
const base = new URL('./', document.baseURI).href;
const { packs, files } = await (await fetch('./packs/index.json')).json();
const loaded = new Map();
const urls = new Map();

function load(pack) {
	if (!loaded.has(pack)) {
		loaded.set(pack, realFetch(base + packs[pack]).then(response => {
			if (!response.ok) { throw new Error('Could not load ' + packs[pack]); }
			return response.json();
		}).catch(error => { loaded.delete(pack); throw error; }));
	}
	return loaded.get(pack);
}

/** The packed path a URL names, or undefined when it is an ordinary file. */
function packed(url) {
	const full = new URL(url, base).href;
	const path = full.startsWith(base) ? decodeURIComponent(full.slice(base.length).split(/[?#]/)[0]) : '';
	return Object.hasOwn(files, path) ? path : undefined;
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
	const path = packed(typeof input === 'string' ? input : input.url ?? String(input));
	if (!path) { return realFetch(input, init); }
	const text = (await Promise.all([files[path]].flat().map(load))).map(pack => pack[path]).join('');
	return new Response(text, { headers: { 'content-type': path.endsWith('.svg') ? 'image/svg+xml' : 'application/json' } });
};

const blobUrl = (path, pack) => {
	if (!urls.has(path)) { urls.set(path, URL.createObjectURL(new Blob([pack[path]], { type: 'image/svg+xml' }))); }
	return urls.get(path);
};
const setAttribute = Element.prototype.setAttribute;
const wanted = new WeakMap();
function show(element, name, value) {
	const path = typeof value === 'string' && value.includes('assets/') ? packed(value) : undefined;
	wanted.set(element, path);
	if (!path) { setAttribute.call(element, name, value); return; }
	if (urls.has(path)) { setAttribute.call(element, name, urls.get(path)); return; }
	void load(files[path]).then(pack => { if (wanted.get(element) === path) { setAttribute.call(element, name, blobUrl(path, pack)); } }, () => element.dispatchEvent(new Event('error')));
}
Element.prototype.setAttribute = function (name, value) {
	if ((name === 'src' && this instanceof HTMLImageElement) || (name === 'href' && this instanceof SVGImageElement)) { show(this, name, value); } else { setAttribute.call(this, name, value); }
};
const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', { ...source, set(value) { show(this, 'src', value); } });

// A sandboxed page cannot start a download itself, so exports go through the viewer.
const downloads = window.claude?.use?.('downloads').catch(() => null);
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
	if (!downloads || !this.download || !this.href.startsWith('blob:')) { click.call(this); return; }
	const filename = this.download; const data = realFetch(this.href).then(response => response.blob());
	void Promise.all([downloads, data]).then(([api, blob]) => api?.save({ filename, data: blob })).catch(() => undefined);
};

await import('./studio.js');
