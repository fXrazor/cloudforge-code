/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Which pages of a design go into an encrypted document, and how the pages of one become cards again.

import { docCard, type DocSection } from './elementDocs.ts';
import { endpointElementId, type DesignEndpoint } from './connectionEndpoints.ts';
import { MindIndex } from './mindMap.ts';
import type { Architecture, BoardItem } from './model.ts';
import { relinked } from './pageLinks.ts';
import { fitPage, type PackedDocument, type PackedPage } from './securePackage.ts';

/** The chosen pages with the containers around them. */
export const chosenSections = (sections: readonly DocSection[], chosen: ReadonlySet<string>): DocSection[] => sections.flatMap(section => {
	const children = chosenSections(section.children, chosen); if (chosen.has(section.id)) { return [{ ...section, children }]; }
	const { doc: _doc, ...bare } = section; return children.length ? [{ ...bare, children }] : [];
});
export const writtenSections = (sections: readonly DocSection[], level = 0): { section: DocSection; level: number }[] => sections.flatMap(section => [...(section.doc?.body.trim() ? [{ section, level }] : []), ...writtenSections(section.children, level + 1)]);

export const packedPages = (sections: readonly DocSection[], refs: ReadonlyMap<string, string>): PackedPage[] => writtenSections(sections).map(({ section }) => ({ ref: refs.get(section.id) ?? section.id, title: section.title, type: section.type, kind: section.doc!.kind, body: section.doc!.body.trim() }));

/** The design as it may be shown to somebody who gets only these pages: notes, cards, maps and boards that were left out are not in it. */
export function withoutPages(architecture: Architecture, left: ReadonlySet<string>): Architecture {
	const mind = new MindIndex(architecture.items); const gone = new Set<string>(); const drop = (id: string) => { if (!gone.has(id)) { gone.add(id); mind.children(id).forEach(child => drop(child.id)); } };
	for (const item of architecture.items) { if (left.has(item.id) && item.kind !== 'frame') { drop(item.id); } }
	const kept = (end: DesignEndpoint) => { const id = endpointElementId(end); return !id || !gone.has(id); };
	return gone.size ? { ...architecture, items: architecture.items.filter(item => !gone.has(item.id)), connections: architecture.connections.filter(link => kept(link.source) && kept(link.target)) } : architecture;
}

/** Documentation cards in a frame, side by side, with their links to each other kept. */
export function packedCards({ title, pages }: PackedDocument, makeId: () => string): BoardItem[] {
	const ids = new Map(pages.map(page => [page.ref, makeId()])); const across = Math.min(4, Math.ceil(Math.sqrt(pages.length))); const [width, height, gap, top] = [320, 240, 24, 56];
	const cards = pages.map((page, index) => { const at = { x: gap + index % across * (width + gap), y: top + Math.floor(index / across) * (height + gap) }; return { ...docCard(page.kind, ids.get(page.ref)!, at, page.title, fitPage(relinked(page.body, ids))), width, height }; });
	if (cards.length === 1) { return cards; }
	const at = { x: 0, y: 0 }; return [{ id: makeId(), kind: 'frame', text: title, width: gap + across * (width + gap), height: top + Math.ceil(cards.length / across) * (height + gap), positions: { visual: at, technical: at }, members: cards.map(card => card.id) }, ...cards];
}
