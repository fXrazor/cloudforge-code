/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A document as one encrypted file. Anyone with the password can read it in an ordinary browser, and CloudForge
// can add its pages to a design. The file is a web page that holds the encrypted document and a small script to
// open it (secureViewer.ts); nothing about the document itself, not even its title, is readable without the password.
//
// PBKDF2-SHA256 makes the key from the password, AES-256-GCM encrypts, and the header is authenticated with it,
// so a changed file does not open. Everything is WebCrypto. The password is never stored or sent.

import { docKinds, docLimit, parseDoc, type DocKind } from './elementDocs.ts';
import { viewerPage } from './secureViewer.ts';

export const minPassword = 12;
const FORMAT = 'cloudforge-document'; const VERSION = 1; const ITERATIONS = 600_000;
/** What CloudForge accepts when it opens a file somebody else made. */
const limits = { file: 24 * 1024 * 1024, pages: 200, title: 300, iterations: [600_000, 5_000_000] } as const;

export interface PackedPage {
	/** What links in the other pages call it. */
	readonly ref: string; readonly title: string; readonly type: string; readonly kind: DocKind; readonly body: string;
}
export interface PackedDocument { readonly title: string; readonly made: string; readonly pages: readonly PackedPage[] }
/** What only the browser page needs: the pages as HTML, and the design as an SVG. CloudForge itself never uses these. */
export interface PackedView { readonly html: string; readonly picture?: string }

interface Header { readonly format: string; readonly version: number; readonly kdf: { readonly name: string; readonly hash: string; readonly iterations: number; readonly salt: string }; readonly cipher: { readonly name: string; readonly iv: string } }

const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => { let out = ''; for (let at = 0; at < bytes.length; at += 0x8000) { out += String.fromCharCode(...bytes.subarray(at, at + 0x8000)); } return btoa(out); };
const fromBase64 = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0));
/** The browser page does the same, so a password typed on another keyboard, or pasted with a space, still fits. */
const passwordBytes = (password: string) => encoder.encode(password.trim().normalize('NFKC'));
const headerBytes = ({ format, version, kdf, cipher }: Header) => encoder.encode([format, version, kdf.name, kdf.hash, kdf.iterations, kdf.salt, cipher.name, cipher.iv].join('|'));

async function keyFrom(password: string, salt: Uint8Array, iterations: number, use: 'encrypt' | 'decrypt') {
	const secret = await crypto.subtle.importKey('raw', passwordBytes(password), 'PBKDF2', false, ['deriveKey']);
	return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, secret, { name: 'AES-GCM', length: 256 }, false, [use]);
}

/** Six groups of four from an alphabet without look-alikes: about 118 bits, and easy to read out. */
export function newPassword(): string {
	const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'; const fair = 256 - 256 % alphabet.length; let out = '';
	while (out.length < 24) { for (const byte of crypto.getRandomValues(new Uint8Array(32))) { if (byte < fair && out.length < 24) { out += alphabet[byte % alphabet.length]; } } }
	return out.match(/.{4}/g)!.join('-');
}

export function passwordProblem(password: string): string | undefined {
	const text = password.trim().normalize('NFKC'); if (text.length < minPassword) { return `Use at least ${minPassword} characters.`; }
	return new Set(text).size < 6 ? 'Use more different characters.' : undefined;
}

export async function packDocument(document: PackedDocument, view: PackedView, password: string): Promise<string> {
	const problem = passwordProblem(password); if (problem) { throw new Error(problem); }
	const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
	const header: Header = { format: FORMAT, version: VERSION, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toBase64(salt) }, cipher: { name: 'AES-GCM', iv: toBase64(iv) } };
	const key = await keyFrom(password, salt, ITERATIONS, 'encrypt');
	const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: headerBytes(header) }, key, encoder.encode(JSON.stringify({ ...document, view })));
	return viewerPage(JSON.stringify({ ...header, data: toBase64(new Uint8Array(data)) }));
}

const HOLDER = /<script type="application\/json" id="cloudforge-document">([^<]+)<\/script>/;
export const isPackedDocument = (text: string) => HOLDER.test(text);

function readHeader(text: string): Header & { data: string } | undefined {
	const held = text.length <= limits.file ? HOLDER.exec(text)?.[1] : undefined; if (!held) { return undefined; }
	try {
		const raw = JSON.parse(held) as Header & { data: string }; const [least, most] = limits.iterations;
		return raw.format === FORMAT && raw.version === VERSION && raw.kdf.name === 'PBKDF2' && raw.kdf.hash === 'SHA-256' && Number.isInteger(raw.kdf.iterations) && raw.kdf.iterations >= least && raw.kdf.iterations <= most
			&& raw.cipher.name === 'AES-GCM' && fromBase64(raw.kdf.salt).length === 16 && fromBase64(raw.cipher.iv).length === 12 && typeof raw.data === 'string' ? raw : undefined;
	} catch { return undefined; }
}

const title = (value: unknown) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, limits.title) : '';

/** The pages in an encrypted file, or what is wrong. Its ready-made HTML and picture are left out on purpose. */
export async function openPackedDocument(text: string, password: string): Promise<PackedDocument | { readonly problem: string }> {
	const header = readHeader(text); if (!header) { return { problem: 'This is not an encrypted CloudForge document, or it was made by a newer version.' }; }
	let raw: { title?: unknown; made?: unknown; pages?: unknown };
	try {
		const key = await keyFrom(password, fromBase64(header.kdf.salt), header.kdf.iterations, 'decrypt');
		const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(header.cipher.iv) as BufferSource, additionalData: headerBytes(header) }, key, fromBase64(header.data) as BufferSource);
		raw = JSON.parse(new TextDecoder().decode(plain)) as typeof raw;
	} catch { return { problem: 'That password does not open this document, or the file was changed.' }; }
	const pages = (Array.isArray(raw.pages) ? raw.pages : []).slice(0, limits.pages).flatMap((value: unknown): PackedPage[] => {
		const page = value as { ref?: unknown; title?: unknown; type?: unknown; kind?: unknown; body?: unknown } | null; const doc = parseDoc(page && { kind: page.kind, body: page.body });
		return page && doc && typeof page.ref === 'string' && page.ref.length <= 300 && !/[\s()<>"]/.test(page.ref) ? [{ ref: page.ref, title: title(page.title) || docKinds[doc.kind].card, type: title(page.type), ...doc }] : [];
	});
	if (!pages.length) { return { problem: 'There are no pages in this document.' }; }
	return { title: title(raw.title) || 'Document', made: typeof raw.made === 'string' && /^\d{4}-\d\d-\d\d$/.test(raw.made) ? raw.made : '', pages };
}

/** Pages that are too long for one element are cut, with a line that says so. */
export const fitPage = (body: string) => body.length <= docLimit ? body : body.slice(0, docLimit - 60).replace(/\n[^\n]*$/, '') + '\n\n*The rest did not fit on this page.*';
