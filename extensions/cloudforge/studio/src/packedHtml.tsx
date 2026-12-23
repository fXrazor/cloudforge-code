/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { DocSection } from './elementDocs.ts';
import { Markdown, OpenElement } from './Markdown.tsx';

/** The document as HTML, for the browser page around an encrypted file. */
export function packedHtml(title: string, made: string, sections: readonly DocSection[], refs: ReadonlyMap<string, string>, picture: boolean): string {
	const places = new Map<string, string>(); const number = (list: readonly DocSection[]) => list.forEach(item => { places.set(refs.get(item.id) ?? item.id, 'part-' + (places.size + 1)); number(item.children); }); number(sections);
	const place = (item: DocSection) => places.get(refs.get(item.id) ?? item.id)!;
	const contents = (list: readonly DocSection[]) => <ul>{list.map(item => <li key={item.id}><a href={'#' + place(item)}>{item.title}</a>{item.children.length > 0 && contents(item.children)}</li>)}</ul>;
	const pages = (list: readonly DocSection[]) => list.map(item => <section key={item.id} id={place(item)}><header><h2>{item.title}</h2><small>{item.type}</small></header>{item.doc?.body.trim() && <Markdown text={item.doc.body}/>}{pages(item.children)}</section>);
	const holder = document.createElement('div'); const root = createRoot(holder);
	flushSync(() => root.render(<OpenElement.Provider value={() => undefined}><nav aria-label="Contents"><h2>Contents</h2>{contents(sections)}</nav><article><h1>{title}</h1>{picture && <img className="picture" alt="Picture of the design"/>}{pages(sections)}<p><small>Made with CloudForge, {made}</small></p></article></OpenElement.Provider>));
	// A link to something that was not sent along keeps its words.
	for (const link of holder.querySelectorAll('a.page-ref')) { const to = places.get(link.getAttribute('href')!.slice(1)); if (to) { link.setAttribute('href', '#' + to); } else { const words = document.createElement('span'); words.append(...link.childNodes); link.replaceWith(words); } }
	const html = holder.innerHTML; root.unmount(); return html;
}
