/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Link2 } from 'lucide-react';
import type { PageElement } from './pageLinks.ts';

/** Which pages and boards mention this element. */
export function PageBacklinks({ pages, onOpen }: { pages: readonly PageElement[]; onOpen: (ref: string) => void }) {
	return pages.length ? <p className="page-backlinks"><Link2 size={13} aria-hidden="true"/><span>Linked from</span>{pages.map(page => <button key={page.ref} type="button" title={page.type} onClick={() => onOpen(page.ref)}>{page.title}</button>)}</p> : null;
}
