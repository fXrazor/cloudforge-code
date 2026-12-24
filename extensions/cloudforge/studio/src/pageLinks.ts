/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Links from a page to elements of the design. A resource is known by its Terraform address, because its
// canvas id is given out anew when a project is opened; a drawing keeps the id it was made with.

import type { Architecture, BoardItem, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';

export interface PageElement { readonly ref: string; readonly id: string; readonly title: string; readonly type: string; readonly icon?: string; /** The heading it is listed under when something is linked. */ readonly group?: string }

export function pageElements(architecture: Architecture): PageElement[] {
	return [
		...architecture.resources.map(resource => ({ ref: resourceIdentity(resource), id: resource.id, title: resourceTitle(resource, architecture), type: resourceDefinition(resource).label, icon: './assets/' + resourceGraphic(resource).icon })),
		...architecture.items.filter(item => item.kind !== 'ink' && item.text.trim()).map(item => ({ ref: item.id, id: item.id, title: item.text.trim().split('\n')[0].slice(0, 80), type: item.kind === 'frame' ? 'Frame' : item.doc ? 'Page' : item.kind === 'note' ? 'Sticky note' : 'Drawing' }))
	].filter(element => !/[\s()<>"]/.test(element.ref));
}
export const findElement = (architecture: Architecture, ref: string) => architecture.resources.find(resource => resourceIdentity(resource) === ref)?.id ?? architecture.items.find(item => item.id === ref)?.id;

const PAGE_LINK = /\]\(#([^\s()]+)\)/g;
/** Points the links of a copied page at the copies of what it links to. */
export const relinked = (body: string, copies: ReadonlyMap<string, string>) => body.replace(PAGE_LINK, (link, ref: string) => copies.has(ref) ? `](#${copies.get(ref)})` : link);
export const pageRef = (element: Resource | BoardItem) => 'provider' in element ? resourceIdentity(element) : element.id;

/** For each element, by its reference, the pages and boards that mention it. */
export function pageBacklinks(architecture: Architecture): Map<string, PageElement[]> {
	const found = new Map<string, PageElement[]>(); let elements: Map<string, PageElement> | undefined;
	for (const element of [...architecture.resources, ...architecture.items]) {
		const board = 'kanban' in element ? element.kanban : undefined; if (!element.doc && !board) { continue; }
		const own = pageRef(element); const refs = new Set([...[...(element.doc?.body ?? '').matchAll(PAGE_LINK)].map(match => match[1]), ...(board?.cards ?? []).flatMap(card => card.about ?? [])]); refs.delete(own);
		if (!refs.size) { continue; }
		elements ??= new Map(pageElements(architecture).map(item => [item.ref, item]));
		const from = elements.get(own) ?? { ref: own, id: element.id, title: 'Untitled page', type: 'Page' };
		for (const ref of refs) { found.set(ref, [...found.get(ref) ?? [], from]); }
	}
	return found;
}

/** A page of the canvas as a file of the project. Resources keep their links; a file cannot point at a drawing, so those links become words. */
export interface ProjectPage { readonly pageType: string; readonly title: string; readonly body: string; readonly about?: string }
export function projectPage(kind: string, title: string, body: string, about?: string): ProjectPage {
	return { pageType: kind === 'adr' ? 'decision' : kind, title, body: body.replace(/\[((?:\\.|[^\]\\])+)\]\(#([^\s()]+)\)/g, (link, words: string, ref: string) => /^[a-z][a-z0-9_]*\.[\w-]+$/i.test(ref) ? link : words), ...(about ? { about } : {}) };
}
