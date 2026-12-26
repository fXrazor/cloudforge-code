/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AiStudioHost } from './aiStudio.ts';

/** Something in CloudForge's library that a model can put in by its reference, without writing it. */
export interface Piece {
	readonly ref: string;
	readonly name: string;
	readonly hcl: string;
	readonly about: string;
	readonly resources: number;
	/** It already is what was asked for. */
	readonly fits: boolean;
}

const MAX_DESIGNS = 2;
const MAX_BLOCKS = 4;
/** The library is in the service's memory and answers in milliseconds. A service that is busy never holds up a message. */
const WAIT_MS = 800;

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
const records = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];

const read = (item: Record<string, unknown>, name: unknown, about: string, resources: number): Piece[] =>
	typeof item.ref === 'string' && /^(design|block):\S+$/.test(item.ref) && typeof item.hcl === 'string'
		? [{ ref: item.ref, name: typeof name === 'string' ? name : item.ref, hcl: item.hcl, about, resources, fits: item.fits === true }] : [];

const readDesign = (item: Record<string, unknown>): Piece[] => {
	const asks = strings(item.variablesToFill);
	return read(item, item.name, `${item.name}. ${item.summary} Has: ${strings(item.resources).join(', ')}.${asks.length ? ` The user fills in: ${asks.join(', ')}.` : ''}`, strings(item.resources).length);
};

/** Reads from `recallLibrary` the design a large request can start from. */
export function parseBase(value: unknown): Piece | undefined {
	return records([(value as { base?: unknown } | undefined)?.base]).flatMap(readDesign)[0];
}

/** Reads `recallLibrary`. */
export function parsePieces(value: unknown): Piece[] {
	const found = value && typeof value === 'object' ? value as Record<string, unknown> : {};
	return [
		...records(found.designs).slice(0, MAX_DESIGNS).flatMap(readDesign),
		...records(found.blocks).slice(0, MAX_BLOCKS).flatMap(item => {
			const brings = strings(item.brings);
			return read(item, item.from, brings.length ? `brings ${brings.join(', ')}` : 'one block', brings.length + 1);
		})
	];
}

export async function recall(host: Pick<AiStudioHost, 'callService'>, question: string, wait = WAIT_MS): Promise<Piece[]> {
	const asked = host.callService<unknown>('recallLibrary', { query: question.slice(0, 6000) }).then(found => found.ok ? parsePieces(found.value) : [], () => []);
	return Promise.race([asked, new Promise<Piece[]>(resolve => setTimeout(() => resolve([]), wait))]);
}

/** What the model is told. References only: the text itself would cost it more time than writing it saves. */
export function piecesText(pieces: readonly Piece[]): string | undefined {
	return pieces.length ? `Ready in CloudForge's library. To build with one, put its reference in "use" of cloudforge_build and write only what differs. Ignore these when the message asks for something else:\n${pieces.map(piece => `- ${piece.ref} (${piece.about})`).join('\n')}` : undefined;
}
