/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure rules for protected project packages (`Shop.cfpackage`): the password, and what the service
// says is inside. No runtime `vscode` import, so `node --test` can load it directly.

export const PACKAGE_EXTENSION = '.cfpackage';
export const MIN_PASSWORD = 12;
const MAX_PASSWORD = 1024;

/** The same password typed on another keyboard, or pasted with a space, still fits. */
export const cleanPassword = (text: string): string => text.trim().normalize('NFKC');

export type PasswordProblem = 'short' | 'simple' | 'long';

export function passwordProblem(text: string): PasswordProblem | undefined {
	const letters = [...cleanPassword(text)];
	return letters.length < MIN_PASSWORD ? 'short' : letters.length > MAX_PASSWORD ? 'long' : new Set(letters).size < 6 ? 'simple' : undefined;
}

/** Six groups of four from an alphabet without look-alikes: about 118 bits, and easy to read out. */
export function newPassword(): string {
	const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
	const fair = 256 - 256 % alphabet.length;
	let out = '';
	while (out.length < 24) {
		for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
			if (byte < fair && out.length < 24) {
				out += alphabet[byte % alphabet.length];
			}
		}
	}
	return out.match(/.{4}/g)!.join('-');
}

export interface Names {
	readonly count: number;
	/** The first ones; `count` can be higher. */
	readonly names: readonly string[];
}

export interface PackagePreview {
	readonly displayName: string;
	readonly fileCount: number;
	readonly secrets: Names;
	readonly values: Names;
	readonly state: Names;
	readonly skipped: Names;
	readonly externalRepositories: Names;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function names(value: unknown): Names | undefined {
	return isRecord(value) && isCount(value.count) && Array.isArray(value.names) && value.names.every(name => typeof name === 'string') ? { count: value.count, names: value.names } : undefined;
}

export function parsePreview(value: unknown): PackagePreview | undefined {
	if (!isRecord(value) || typeof value.displayName !== 'string' || !isCount(value.fileCount)) {
		return undefined;
	}
	const [secrets, values, state, skipped, externalRepositories] = [value.secrets, value.values, value.state, value.skipped, value.externalRepositories].map(names);
	return secrets && values && state && skipped && externalRepositories ? { displayName: value.displayName, fileCount: value.fileCount, secrets, values, state, skipped, externalRepositories } : undefined;
}

export interface SavedPackage {
	readonly file: string;
	readonly fileName: string;
	readonly sizeBytes: number;
	readonly skipped: Names;
}

export function parseSaved(value: unknown): SavedPackage | undefined {
	const skipped = isRecord(value) ? names(value.skipped) : undefined;
	return isRecord(value) && skipped && typeof value.file === 'string' && value.file.startsWith('file:///') && typeof value.fileName === 'string' && isCount(value.sizeBytes)
		? { file: value.file, fileName: value.fileName, sizeBytes: value.sizeBytes, skipped } : undefined;
}

export interface OpenedPackage {
	readonly displayName: string;
	readonly folderName: string;
	readonly workspaceFile: string;
	/** Variables whose secret could not be put into this computer's store. */
	readonly secretsNotSaved: readonly string[];
}

export function parseOpened(value: unknown): OpenedPackage | undefined {
	return isRecord(value) && typeof value.displayName === 'string' && typeof value.folderName === 'string' && typeof value.workspaceFile === 'string' && value.workspaceFile.startsWith('file:///')
		&& Array.isArray(value.secretsNotSaved) && value.secretsNotSaved.every(name => typeof name === 'string')
		? { displayName: value.displayName, folderName: value.folderName, workspaceFile: value.workspaceFile, secretsNotSaved: value.secretsNotSaved } : undefined;
}

/** "db_password, api_key and 3 more" without the words, so the caller can translate them. */
export function firstNames(list: Names, most = 3): { readonly shown: string; readonly more: number } {
	const shown = list.names.slice(0, most);
	return { shown: shown.join(', '), more: list.count - shown.length };
}

export function sizeText(bytes: number): string {
	return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
