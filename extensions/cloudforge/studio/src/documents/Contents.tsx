/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { headingTree, type HeadingNode } from '../../../src/documents/pageAround.ts';
import type { PageHeading } from '../../../src/documents/pageModel.ts';
import { changeLook, useShown } from './host.ts';

/** The table of contents of a page, made from its headings: beside the text on a wide page, above it on a narrow one. */
export function Contents({ headings, reading, go }: { headings: readonly PageHeading[]; reading: number; go: (index: number) => void }) {
	const { look } = useShown(); const list = useRef<HTMLOListElement>(null); const tree = useMemo(() => headingTree(headings), [headings]);
	// Long contents scroll along with the reader, inside their own box.
	useEffect(() => { const box = list.current; const now = box?.querySelector<HTMLElement>('[aria-current]'); if (!box || !now || box.scrollHeight <= box.clientHeight) { return; } const at = now.getBoundingClientRect(); const around = box.getBoundingClientRect(); if (at.top < around.top || at.bottom > around.bottom) { box.scrollTop += at.top - around.top - box.clientHeight / 2; } }, [reading]);
	if (headings.length < 2) { return null; }
	const row = (node: HeadingNode) => <li key={node.index}><button type="button" aria-current={node.index === reading ? 'location' : undefined} title={node.text} onClick={() => go(node.index)}>{node.text || 'Untitled'}</button>{node.children.length > 0 && <ol>{node.children.map(row)}</ol>}</li>;
	return <nav className="page-contents" aria-label="Contents"><button type="button" className="contents-head" aria-expanded={look.contents} onClick={() => changeLook({ contents: !look.contents })}><ChevronRight size={13}/>Contents</button>{look.contents && <ol ref={list}>{tree.top.map(row)}</ol>}</nav>;
}
