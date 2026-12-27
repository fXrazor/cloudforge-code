/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The files of a revision made ready to be an architecture of their own. The one thing that must not
// come along is where Terraform keeps its state: two architectures on one state would change, and
// destroy, each other's resources. Zero vscode imports.

import { readAttributes, scanTerraformBlocks } from '../templates/hclScan.ts';

export interface NewArchitectureFiles {
	readonly files: readonly { readonly relativePath: string; readonly contents: string }[];
	/** Files a `backend` or `cloud` setting was left out of. */
	readonly stateSettingsRemoved: readonly string[];
	/** Folders of local modules, which history does not keep. */
	readonly localModules: readonly string[];
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const LOCAL = /^\.{1,2}[\\/]/;

/** The text without `backend` and `cloud` blocks inside `terraform`, whole lines where they had their own. */
function withoutState(text: string, name: string): string {
	const cuts: { from: number; to: number }[] = [];
	for (const block of scanTerraformBlocks(text, name)) {
		if (block.kind !== 'terraform') {
			continue;
		}
		const offset = block.end - 1 - block.body.length;
		for (const inner of scanTerraformBlocks(block.body, name)) {
			if (inner.kind !== 'backend' && inner.kind !== 'cloud') {
				continue;
			}
			let from = offset + inner.start, to = offset + inner.end;
			const line = text.lastIndexOf('\n', from - 1) + 1;
			const rest = /^[ \t]*\r?\n/.exec(text.slice(to));
			if (rest && !text.slice(line, from).trim()) {
				from = line;
				to += rest[0].length;
			}
			cuts.push({ from, to });
		}
	}
	return cuts.reverse().reduce((result, cut) => result.slice(0, cut.from) + result.slice(cut.to), text);
}

function withoutJsonState(text: string): string {
	let document: unknown;
	try {
		document = JSON.parse(text);
	} catch {
		return text;
	}
	const settings = isRecord(document) ? [document.terraform].flat().filter(isRecord) : [];
	if (!settings.some(item => 'backend' in item || 'cloud' in item)) {
		return text;
	}
	for (const item of settings) {
		delete item.backend;
		delete item.cloud;
	}
	return `${JSON.stringify(document, undefined, 2)}\n`;
}

export function newArchitectureFiles(stored: ReadonlyMap<string, string>): NewArchitectureFiles {
	const stateSettingsRemoved: string[] = [];
	const localModules = new Set<string>();
	const files = [...stored].map(([name, text]) => {
		const contents = /\.json$/i.test(name) ? withoutJsonState(text) : withoutState(text, name);
		if (contents !== text) {
			stateSettingsRemoved.push(name);
		}
		if (!/\.json$/i.test(name)) {
			for (const block of scanTerraformBlocks(text, name)) {
				const source = block.kind === 'module' ? /^"([^"$]+)"$/.exec(readAttributes(block.body).get('source')?.trim() ?? '')?.[1] : undefined;
				if (source && LOCAL.test(source)) {
					localModules.add(source);
				}
			}
		}
		return { relativePath: name, contents };
	});
	return { files, stateSettingsRemoved, localModules: [...localModules] };
}
