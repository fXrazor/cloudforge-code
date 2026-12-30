/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Turns text into a direction that stands for its meaning, so that "spend" is found by a question about "cost".
//
// The model is potion-base-8M by MinishLab: one fixed row of numbers for each piece of a word, and a text is the mean
// of its rows. That takes no runtime and no graphics card, only a lookup, and nothing leaves the computer.
// The file holds the number of words, the numbers in a row, the length of the word list, the list, a scale for each
// column and for each word, and the rows with four bits a number. `search/README.md` says how it was made.

const LONGEST_WORD = 100;
const alone = /[\p{P}\p{S}\p{Script=Han}]/gu;

export class Meaning {
	private readonly ids: ReadonlyMap<string, number>; private readonly columns: Float32Array; private readonly scales: Float32Array; private readonly rows: Uint8Array; readonly size: number;
	constructor(file: Uint8Array) {
		const head = new DataView(file.buffer, file.byteOffset, file.byteLength); const count = head.getUint32(0, true); this.size = head.getUint32(4, true); const list = head.getUint32(8, true); const own = 12 + list + this.size * 4; const rows = own + count * 4;
		// A Buffer gives a view from `slice`, so the bytes are copied by hand.
		const cut = (from: number, to: number) => new Uint8Array(file.subarray(from, to)).buffer;
		if (this.size % 2 || file.byteLength !== rows + count * this.size / 2) { throw new Error('The search model is damaged.'); }
		this.ids = new Map(new TextDecoder().decode(file.subarray(12, 12 + list)).split('\n').slice(0, count).map((word, id) => [word, id]));
		this.columns = new Float32Array(cut(12 + list, own)); this.scales = new Float32Array(cut(own, rows)); this.rows = file.subarray(rows);
	}
	/** The pieces of a text the model knows, as BERT cuts them. */
	pieces(text: string): number[] {
		const out: number[] = [];
		for (const word of text.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(alone, ' $& ').split(/\s+/)) {
			if (!word || word.length > LONGEST_WORD) { continue; } const found: number[] = []; let from = 0;
			while (from < word.length) { let to = word.length; let id: number | undefined; for (; to > from; to--) { id = this.ids.get((from ? '##' : '') + word.slice(from, to)); if (id !== undefined) { break; } } if (id === undefined) { break; } found.push(id); from = to; }
			if (from === word.length) { out.push(...found); }
		}
		return out;
	}
	/** The direction of a text, of length 1. A text without a known word has none. */
	of(text: string): Float32Array | undefined {
		const { size } = this; const sum = new Float32Array(size); const ids = this.pieces(text); if (!ids.length) { return undefined; }
		for (const id of ids) { const scale = this.scales[id]; const from = id * size / 2; for (let at = 0; at < size; at += 2) { const two = this.rows[from + at / 2]; sum[at] += ((two & 15) - 8) * scale; sum[at + 1] += ((two >> 4) - 8) * scale; } }
		for (let at = 0; at < size; at++) { sum[at] *= this.columns[at]; } let length = 0; for (const value of sum) { length += value * value; } length = Math.sqrt(length); return length ? sum.map(value => value / length) : undefined;
	}
}
/** How near two directions are: 1 is the same, 0 has nothing in common. */
export function nearness(a: Float32Array | undefined, b: Float32Array | undefined): number { let sum = 0; if (a && b) { for (let at = 0; at < a.length; at++) { sum += a[at] * b[at]; } } return sum; }
