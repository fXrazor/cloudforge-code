/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Fragment, createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { codeTokens } from './codeTokens.ts';
import { draw, drawFormula, drawn } from './pageEditor/preview.ts';
import { calloutKinds, readPage, type Block, type Run } from './markdownBlocks.ts';

/** Goes to the element a page links to. */
export const OpenElement = createContext<((ref: string) => void) | undefined>(undefined);

function ElementLink({ link, children }: { link: string; children: ReactNode }) { const open = useContext(OpenElement); return open ? <a className="page-ref" href={link} onClick={event => { event.preventDefault(); open(link.slice(1)); }}>{children}</a> : <span className="page-ref">{children}</span>; }

/** A diagram or a formula, or its text while it cannot be drawn. */
function Drawing({ language, text, children }: { language: string; text: string; children: ReactNode }) {
	const box = useRef<HTMLDivElement>(null); const [ready, setReady] = useState(false);
	useEffect(() => { let on = true; const next = document.createElement('div'); next.className = 'page-drawing-next'; box.current!.parentElement!.append(next); void draw(next, language, text).then(wrong => { if (on && !wrong) { box.current!.replaceChildren(...next.childNodes); } if (on) { setReady(!wrong); } next.remove(); }); return () => { on = false; next.remove(); }; }, [language, text]);
	return <div style={{ position: 'relative' }}><div ref={box} className="page-drawing" hidden={!ready}/>{!ready && children}</div>;
}
function Formula({ tex }: { tex: string }) { const box = useRef<HTMLSpanElement>(null); useEffect(() => { void drawFormula(box.current!, tex); }, [tex]); return <span className="page-math" ref={box}>{tex}</span>; }

/** The text itself is always rendered as text, never as HTML. */
const words = (runs: readonly Run[]): ReactNode => runs.map(({ text, marks }, key) => {
	let out: ReactNode = text.split('\n').map((line, index) => <Fragment key={index}>{index > 0 && <br/>}{line}</Fragment>);
	if (marks.math) { out = <Formula key={text} tex={text}/>; }
	if (marks.code) { out = <code>{out}</code>; } if (marks.highlight) { out = <mark className={marks.highlight}>{out}</mark>; } if (marks.colour) { out = <span className={'ink-' + marks.colour}>{out}</span>; } if (marks.strike) { out = <del>{out}</del>; } if (marks.underline) { out = <u>{out}</u>; } if (marks.italic) { out = <em>{out}</em>; } if (marks.bold) { out = <strong>{out}</strong>; }
	if (marks.link) { out = marks.link[0] === '#' ? <ElementLink link={marks.link}>{out}</ElementLink> : <a href={marks.link} target="_blank" rel="noreferrer noopener">{out}</a>; }
	return <Fragment key={key}>{out}</Fragment>;
});

function code(text: string, language: string): ReactNode { const out: ReactNode[] = []; let at = 0; for (const token of codeTokens(text, language)) { if (token.from > at) { out.push(text.slice(at, token.from)); } out.push(<span key={token.from} className={'code-' + token.type}>{text.slice(token.from, token.to)}</span>); at = token.to; } out.push(text.slice(at)); return out; }

const shown = (blocks: readonly Block[]): ReactNode => blocks.map((block, key) => {
	switch (block.type) {
		case 'paragraph': return <p key={key}>{words(block.runs)}</p>;
		case 'heading': { const Tag = ('h' + Math.min(6, block.level + 2)) as 'h3'; return <Tag key={key} data-level={block.level}>{words(block.runs)}</Tag>; }
		case 'rule': return <hr key={key}/>;
		case 'code': { const text = <pre key={key}><code>{code(block.text, block.language)}</code></pre>; return drawn(block.language) ? <Drawing key={key} language={block.language} text={block.text}>{text}</Drawing> : text; }
		case 'group': return <div key={key} className="page-group">{shown(block.blocks)}</div>;
		case 'columns': return <div key={key} className="page-columns">{block.columns.map((column, index) => <div key={index} className="page-column" style={{ flexGrow: block.widths?.[index] ?? 1 }}>{shown(column)}</div>)}</div>;
		case 'quote': return <blockquote key={key}>{shown(block.blocks)}</blockquote>;
		case 'callout': return <div key={key} className={'callout is-' + block.kind}><strong className="callout-title">{calloutKinds[block.kind]}</strong>{shown(block.blocks)}</div>;
		case 'toggle': return <details key={key} className="page-toggle" open={block.open}><summary>{words(block.runs)}</summary>{shown(block.blocks)}</details>;
		case 'list': { const Tag = block.ordered ? 'ol' : 'ul'; return <Tag key={key} {...(block.ordered && block.start !== 1 ? { start: block.start } : {})}>{block.items.map((item, index) => <li key={index} className={item.done === undefined ? undefined : 'is-task'}>{item.done === undefined ? words(item.runs) : <label><input type="checkbox" checked={item.done} disabled readOnly/><span>{words(item.runs)}</span></label>}{shown(item.below)}</li>)}</Tag>; }
		case 'table': return <div key={key} className="markdown-table"><table>{[block.rows.slice(0, 1), block.rows.slice(1)].map((rows, part) => { const Part = part ? 'tbody' : 'thead'; const Cell = part ? 'td' : 'th'; return <Part key={part}>{rows.map((row, y) => <tr key={y}>{row.map((cell, x) => <Cell key={x} data-colour={cell.colour} style={block.align[x] ? { textAlign: block.align[x]! } : undefined}>{words(cell.runs)}</Cell>)}</tr>)}</Part>; })}</table></div>;
	}
});

/** A page to read: on a card, or in the document. */
export const Markdown = memo(function Markdown({ text }: { text: string }) { return <div className="markdown">{shown(readPage(text))}</div>; });
