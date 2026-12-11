/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * The bundled Icons & Logos library: theSVG (https://github.com/GLINCKER/thesvg), vendored by
 * `scripts/vendor-thesvg.mjs` into `assets/icon-library/`. The index loads on first use so the
 * ~6,000 entries never reach startup JavaScript.
 */

export interface LibraryIcon {
	readonly slug: string;
	readonly title: string;
	readonly aliases?: readonly string[];
	readonly collection: string;
	readonly categories: readonly string[];
	readonly hex?: string;
	readonly license: string;
	readonly url?: string;
	/** AWS/Azure/GCP icons: `service`, `resource`, `category`… */
	readonly kind?: string;
}
export interface IconLibraryIndex {
	readonly source: string;
	readonly revision: string;
	readonly collections: readonly { id: string; label: string; count: number }[];
	readonly categories: readonly { id: string; count: number }[];
	readonly icons: readonly LibraryIcon[];
}

/** Asset path (relative to `./assets/`) of a library icon. */
export function libraryIconPath(slug: string): string { return 'icon-library/thesvg/' + slug + '.svg'; }

const libraryPathPattern = /^icon-library\/thesvg\/[a-z0-9][a-z0-9-]*\.svg$/;
/** True for a path inside the bundled library; anything else is refused (paths are persisted and rendered as `<img src>`). */
export function isLibraryIconPath(path: unknown): path is string { return typeof path === 'string' && libraryPathPattern.test(path); }

let index: Promise<IconLibraryIndex> | undefined;
let readyIndex: IconLibraryIndex | undefined;
export function loadIconLibrary(): Promise<IconLibraryIndex> {
	index ??= fetch('./assets/icon-library/index.json').then(async response => {
		if (!response.ok) { throw new Error('The icon library could not be loaded.'); }
		const value = await response.json() as IconLibraryIndex;
		readyIndex = value;
		return value;
	}).catch(error => { index = undefined; throw error; });
	return index;
}

/** The icon library index, once it has been read. */
export function iconLibraryReady(): IconLibraryIndex | undefined { return readyIndex; }

/** Read the local icon index after the first paint. The canvas does not wait. */
export function warmIconLibrary(): void {
	const run = () => { void loadIconLibrary().catch(() => undefined); };
	if (typeof requestIdleCallback === 'function') { requestIdleCallback(run); return; }
	setTimeout(run, 0);
}

export interface IconFilter { readonly query?: string; readonly collection?: string; readonly category?: string }

/**
 * Ranked search: exact title, then title prefix, then word prefix, then substring of title,
 * aliases, slug or categories. Every word of the query must match somewhere.
 */
/** A short, ranked strip of icons to offer beside the resource search results. */
export function searchIconStrip(icons: readonly LibraryIcon[], query: string, limit = 8): LibraryIcon[] {
	const trimmed = query.trim();
	return trimmed && limit > 0 ? searchIcons(icons, { query: trimmed }).slice(0, limit) : [];
}

export function searchIcons(icons: readonly LibraryIcon[], filter: IconFilter): LibraryIcon[] {
	const words = (filter.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
	const scoped = icons.filter(icon => (!filter.collection || icon.collection === filter.collection) && (!filter.category || icon.categories.includes(filter.category)));
	if (!words.length) { return scoped; }
	const phrase = words.join(' ');
	const ranked: { icon: LibraryIcon; score: number }[] = [];
	for (const icon of scoped) {
		const title = icon.title.toLowerCase();
		const haystack = [title, icon.slug.replace(/-/g, ' '), ...(icon.aliases ?? []), ...icon.categories, icon.collection].join(' ').toLowerCase();
		if (!words.every(word => haystack.includes(word))) { continue; }
		const score = title === phrase ? 0
			: title.startsWith(phrase) ? 1
				: (' ' + title).includes(' ' + phrase) ? 2
					: title.includes(phrase) ? 3
						: (icon.aliases ?? []).some(alias => alias.toLowerCase().includes(phrase)) ? 4
							: 5;
		ranked.push({ icon, score });
	}
	return ranked.sort((a, b) => a.score - b.score || a.icon.title.length - b.icon.title.length || a.icon.title.localeCompare(b.icon.title)).map(entry => entry.icon);
}
