/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Fragment, memo, type ReactNode } from 'react';

const inline = /(`[^`\n]+`)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\s][^*\n]*)\*|~~([^~\n]+)~~|\[([^\]\n]+)\]\((https:\/\/[^\s)]+|#[^\s)]*)\)/g;

/** Bold, italic, code and https links. The text itself is always rendered as text, never as HTML. */
function words(text: string): ReactNode {
	const out: ReactNode[] = []; let at = 0;
	for (const match of text.matchAll(inline)) {
		if (match.index > at) { out.push(text.slice(at, match.index)); } at = match.index + match[0].length; const key = match.index;
		if (match[1]) { out.push(<code key={key}>{match[1].slice(1, -1)}</code>); }
		else if (match[2] ?? match[3]) { out.push(<strong key={key}>{words(match[2] ?? match[3])}</strong>); }
		else if (match[4]) { out.push(<em key={key}>{words(match[4])}</em>); }
		else if (match[5]) { out.push(<del key={key}>{words(match[5])}</del>); }
		else { out.push(match[7].startsWith('#') ? match[6] : <a key={key} href={match[7]} target="_blank" rel="noreferrer noopener">{match[6]}</a>); }
	}
	if (at < text.length) { out.push(text.slice(at)); }
	return out;
}

interface Item { text: string; done?: boolean; ordered: boolean; line: number; below: Item[] }

/** Common Markdown as React elements: headings, lists, tasks, tables, quotes, code and rules. */
export const Markdown = memo(function Markdown({ text, onTask }: { text: string; /** Ticks the task on a line of the text. */ onTask?: (line: number, done: boolean) => void }) {
	const lines = text.replace(/\r\n?/g, '\n').split('\n'); const out: ReactNode[] = []; let at = 0;
	const isBlock = (line: string) => /^(?:#{1,6}\s|```|>|\s*(?:[-*+]|\d+[.)])\s|(?:-{3,}|\*{3,})\s*$)/.test(line);
	while (at < lines.length) {
		const line = lines[at]; const key = at;
		if (!line.trim()) { at++; continue; }
		if (/^```/.test(line)) { const code: string[] = []; at++; while (at < lines.length && !/^```/.test(lines[at])) { code.push(lines[at++]); } at++; out.push(<pre key={key}><code>{code.join('\n')}</code></pre>); continue; }
		const heading = /^(#{1,6})\s+(.*)$/.exec(line);
		if (heading) { const Tag = ('h' + Math.min(6, heading[1].length + 2)) as 'h3'; out.push(<Tag key={key} data-level={heading[1].length}>{words(heading[2])}</Tag>); at++; continue; }
		if (/^(?:-{3,}|\*{3,})\s*$/.test(line)) { out.push(<hr key={key}/>); at++; continue; }
		if (/^>/.test(line)) { const quote: string[] = []; while (at < lines.length && /^>/.test(lines[at])) { quote.push(lines[at++].replace(/^>\s?/, '')); } out.push(<blockquote key={key}><Markdown text={quote.join('\n')}/></blockquote>); continue; }
		if (line.includes('|') && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[at + 1] ?? '')) {
			const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()); const head = cells(line); at += 2; const rows: string[][] = [];
			while (at < lines.length && lines[at].includes('|')) { rows.push(cells(lines[at++])); }
			out.push(<div key={key} className="markdown-table"><table><thead><tr>{head.map((cell, index) => <th key={index}>{words(cell)}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{head.map((_, column) => <td key={column}>{words(row[column] ?? '')}</td>)}</tr>)}</tbody></table></div>); continue;
		}
		if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
			const root: Item[] = []; const open: { indent: number; list: Item[] }[] = [{ indent: -1, list: root }];
			for (; at < lines.length; at++) {
				const item = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(lines[at]);
				if (!item) { break; }
				const indent = item[1].replace(/\t/g, '    ').length; while (open.length > 1 && indent <= open.at(-1)!.indent) { open.pop(); }
				const next: Item = { text: item[4], ordered: /\d/.test(item[2]), line: at, below: [], ...(item[3] ? { done: item[3] !== ' ' } : {}) }; open.at(-1)!.list.push(next); open.push({ indent, list: next.below });
			}
			const list = (items: Item[], id: number): ReactNode => { const Tag = items[0].ordered ? 'ol' : 'ul'; return <Tag key={id}>{items.map(item => <li key={item.line} className={item.done === undefined ? undefined : 'is-task'}>
				{item.done === undefined ? words(item.text) : <label><input type="checkbox" checked={item.done} disabled={!onTask} onChange={event => onTask?.(item.line, event.target.checked)}/><span>{words(item.text)}</span></label>}{item.below.length > 0 && list(item.below, item.line)}</li>)}</Tag>; };
			out.push(list(root, key)); continue;
		}
		const paragraph = [line]; at++; while (at < lines.length && lines[at].trim() && !isBlock(lines[at])) { paragraph.push(lines[at++]); }
		out.push(<p key={key}>{paragraph.map((part, index) => <Fragment key={index}>{index > 0 && <br/>}{words(part)}</Fragment>)}</p>);
	}
	return <div className="markdown">{out}</div>;
});
