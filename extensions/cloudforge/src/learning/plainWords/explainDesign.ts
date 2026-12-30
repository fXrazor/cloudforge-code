/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The page that explains a design block by block: what each block is, why it is there and whether you need it. It is written
// from the Terraform, the dictionary in plainWords.ts and the notes on the blocks, so no model is asked and it cannot
// invent anything. Pure; tested with `node --test`.

import { readAttributes, scanTerraformBlocks } from '../../templates/hclScan.ts';
import type { TemplateLearning } from '../templateLearning.ts';
import { LOOKED_UP, nameOfType, officialPage, PARTS, plainWords, terraformPage, type Part } from './plainWords.ts';

export interface ExplainedFile { readonly fileName: string; readonly contents: string }
export interface ExplainOptions {
	/** Why a block is there, by Terraform address: the notes of a template, or what somebody wrote on the block. */
	readonly notes?: Readonly<Record<string, string>>;
	/** Makes each address a link to its block. Only on a page of a project. */
	readonly links?: boolean;
}
export type DesignStory = Pick<TemplateLearning, 'scenario' | 'plain' | 'decisions'>;

const BLOCKS = 'The blocks'; const OWN = 'My notes'; const NOTE = 260;
/** Text from a file goes in one table cell, and cannot start a link or cell of its own. */
const cell = (value: string) => value.replace(/\s+/g, ' ').replace(/\[\[/g, '[ [').replace(/\|/g, '\\|').trim();
const code = (value: string) => '`' + value.replace(/[`\r\n]/g, '') + '`';
const short = (value: string) => { const first = value.trim().split(/\n\s*\n/)[0].replace(/^#+\s+/, ''); return first.length > NOTE ? first.slice(0, NOTE - 1).replace(/\s+\S*$/, '') + '…' : first; };

/** Why there is more than one of a block, or perhaps none. */
export function copiesInWords(attributes: ReadonlyMap<string, string>): string | undefined {
	const count = attributes.get('count'); const each = attributes.get('for_each');
	const setting = (text: string) => { const names = [...new Set([...text.matchAll(/\bvar\.([A-Za-z_][\w-]*)/g)].map(match => match[1]))]; return names.length === 1 ? names[0] : undefined; };
	if (count !== undefined) {
		if (/^\d+$/.test(count)) { return count === '1' ? undefined : count === '0' ? 'Switched off: none are made.' : `${count} copies of the same block.`; }
		const name = setting(count);
		if (/\?\s*(?:1\s*:\s*0|0\s*:\s*1)\s*\)?$/.test(count)) { return name ? `Only made when the setting ${code(name)} asks for it.` : 'Only made when a setting asks for it.'; }
		return name ? `The setting ${code(name)} says how many copies there are.` : 'Several copies of the same block. The code works out how many.';
	}
	if (each === undefined) { return undefined; }
	const list = /^(?:toset\(\s*)?\[([^\]]*)\]\s*\)?$/.exec(each); const keys = list && [...list[1].matchAll(/"([^"$]*)"/g)].map(match => match[1]);
	if (keys?.length && keys.length === list![1].split(',').filter(item => item.trim()).length) { return keys.length > 6 ? `${keys.length} copies, one for each item in a list.` : `One copy for each of: ${keys.map(code).join(', ')}.`; }
	const name = setting(each);
	return name ? `One copy for each entry in the setting ${code(name)}.` : 'One copy for each item in a list.';
}

interface Block { readonly type: string; readonly address: string; readonly name: string; readonly looked: boolean; readonly copies?: string }

function blocksOf(files: readonly ExplainedFile[]): { readonly blocks: Block[]; readonly modules: string[] } {
	const blocks: Block[] = []; const modules: string[] = [];
	for (const file of files.filter(item => item.fileName.toLowerCase().endsWith('.tf'))) {
		for (const block of scanTerraformBlocks(file.contents, file.fileName)) {
			const [first, name] = block.labels;
			if (block.kind === 'module' && first) { modules.push(first); }
			if (!name || block.kind !== 'resource' && block.kind !== 'data') { continue; }
			const looked = block.kind === 'data'; const copies = copiesInWords(readAttributes(block.body));
			blocks.push({ type: first, address: `${looked ? 'data.' : ''}${first}.${name}`, name, looked, ...(copies ? { copies } : {}) });
		}
	}
	return { blocks, modules };
}

/** Everything below "The blocks": one table for each part that blocks play. */
export function blocksInWords(files: readonly ExplainedFile[], { notes = {}, links = false }: ExplainOptions = {}): string {
	const { blocks, modules } = blocksOf(files); const parts = new Map<Part | 'unknown', Map<string, Block[]>>();
	for (const block of blocks) {
		const part = block.looked ? 'lookup' : plainWords(block.type)?.part ?? 'unknown'; const types = parts.get(part) ?? new Map<string, Block[]>(); parts.set(part, types);
		types.set(block.type, [...types.get(block.type) ?? [], block]);
	}
	const here = (block: Block) => { const note = notes[block.address]; return `${links && !block.looked ? `[${block.name}](#${block.address})` : code(block.name)}${note || block.copies ? ': ' + [note && short(note), block.copies].filter(Boolean).join(' ') : ''}`; };
	const official = (type: string, data: boolean) => {
		const page = officialPage(type); const terraform = terraformPage(type, { data });
		return [page && `${page.quote ? `“${cell(page.quote)}” ` : ''}[${cell(page.title)}](${page.url}), ${page.source}`, terraform && `[Terraform settings](${terraform})`].filter(Boolean).join(' · ');
	};
	const row = ([type, own]: readonly [string, Block[]]) => {
		const words = plainWords(type); const explained = own.filter(block => notes[block.address] || block.copies); const plain = own.filter(block => !explained.includes(block));
		const inDesign = [...explained.map(here), ...(plain.length ? [plain.map(here).join(', ')] : [])].join(' · ');
		return `| **${cell(words?.name ?? nameOfType(type))}** ${code(type)} | ${cell(words?.what ?? (own[0].looked ? LOOKED_UP : 'Nobody has explained this kind of block yet. Select it on the canvas and choose Ask AI.'))} | ${official(type, own[0].looked)} | ${cell(inDesign)} |`;
	};
	const table = (title: string, about: string, types: ReadonlyMap<string, Block[]>) => `### ${title}\n${about}\n\n| Block | In short | Official documentation | In this design |\n| --- | --- | --- | --- |\n${[...types].map(row).join('\n')}`;
	const sections = [...Object.keys(PARTS) as Part[]].flatMap(part => { const types = parts.get(part); return types ? [table(PARTS[part].title, PARTS[part].about, types)] : []; });
	const unknown = parts.get('unknown'); if (unknown) { sections.push(table('Not explained yet', 'CloudForge has no plain words for these yet.', unknown)); }
	if (modules.length) { sections.push(`### Ready-made packages\nA module is a package of blocks that somebody else wrote. What is inside is not listed here: ${modules.map(code).join(', ')}.`); }
	const repeated = blocks.some(block => /\bcop(?:y|ies)\b/.test(block.copies ?? '')); const kinds = new Set(blocks.map(block => block.type)).size;
	const intro = blocks.length ? [`This design has ${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'} of ${kinds} ${kinds === 1 ? 'kind' : 'kinds'}.`, ...(repeated ? ['A block that shows **×2** on the canvas is one block in the code that makes two copies. Delete it and both go. The name in brackets, such as `["api"]`, says which copy it is.'] : [])].join(' ') : 'There are no blocks in this design yet.';
	return [`## ${BLOCKS}\n${intro}`, ...sections].join('\n\n');
}

/** The part above the blocks: what the design is for, in a picture from daily life and in steps. */
function storyInWords(summary: string, story: DesignStory | undefined): string {
	const line = (value: string) => value.replace(/\s+/g, ' ').replace(/\[\[/g, '[ [').trim(); const plain = story?.plain;
	return [
		line(summary),
		plain?.like ? `**Think of it like this.** ${line(plain.like)}` : '',
		plain?.steps.length ? `## What happens\n${plain.steps.map((step, at) => `${at + 1}. ${line(step)}`).join('\n')}` : '',
		story?.decisions.length ? `## Why it is built this way\n${story.decisions.map(item => `- **${line(item.title)}.** ${line(item.detail)}`).join('\n')}` : '',
	].filter(Boolean).join('\n\n');
}

/** What the Explained tab of the library shows. */
export const explainTemplate = (summary: string, files: readonly ExplainedFile[], learning?: TemplateLearning): string => `${storyInWords(summary, learning)}\n\n${blocksInWords(files, { notes: learning?.notes })}\n`;

export const explanationTitle = (architecture: string) => `What is in ${architecture}`;

/** A new page about an architecture of the project. */
export function explanationPage(architecture: string, files: readonly ExplainedFile[], notes: Readonly<Record<string, string>>, summary?: string, story?: DesignStory): string {
	return [
		storyInWords(summary ?? `This page explains ${architecture} in plain words: what each block is, why it is there and whether you need it.`, story),
		blocksInWords(files, { notes, links: true }),
		`## ${OWN}\nWrite what you want to remember here. When CloudForge updates this page it only rewrites “${BLOCKS}”.`,
	].join('\n\n') + '\n';
}

/** The page with its blocks written again. Everything outside that part stays; without the part there is nothing to update. */
export function withNewBlocks(page: string, files: readonly ExplainedFile[], notes: Readonly<Record<string, string>>): string | undefined {
	const lines = page.split(/\r?\n/); const start = lines.findIndex(line => line.trim() === `## ${BLOCKS}`); if (start < 0) { return undefined; }
	const after = lines.findIndex((line, at) => at > start && /^#{1,2} /.test(line));
	const rest = after < 0 ? '' : '\n\n' + lines.slice(after).join('\n');
	return [...lines.slice(0, start), blocksInWords(files, { notes, links: true })].join('\n') + rest;
}
