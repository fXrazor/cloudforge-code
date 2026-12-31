import { literalIssue, type LiteralMember, type LiteralShape } from '../../src/canvas/literalSchema.ts';
import { isSensitiveProperty } from '../../src/canvas/sensitiveNames.ts';

const safeKey = (key: string) => !['__proto__', 'constructor', 'prototype'].includes(key) && !isSensitiveProperty(key);

/** Only the structural subset that the existing literal controls can round-trip.
 * No evaluation of Terraform defaults, expressions or coercions. */
export function moduleShape(type: string | undefined): LiteralShape | undefined {
	if (!type || type.length >= 256) { return; }
	const tokens = type.match(/[A-Za-z_][\w-]*|[^\s]/g) ?? [];
	let index = 0;
	function take(token: string) {
		if (tokens[index] !== token) { return false; }
		index++;
		return true;
	}
	function read(depth: number): LiteralShape | undefined {
		if (depth > 8) { return; }
		const kind = tokens[index++];
		if (kind === 'string' || kind === 'bool' || kind === 'number') { return { kind }; }
		if (!take('(')) { return; }
		if (kind === 'list' || kind === 'set' || kind === 'map') {
			const element = read(depth + 1);
			return element && take(')') ? { kind, element } : undefined;
		}
		if (kind !== 'object' || !take('{')) { return; }
		const members: Record<string, LiteralMember> = Object.create(null);
		while (!take('}')) {
			const key = tokens[index++];
			if (!key || !/^[A-Za-z_][\w-]*$/.test(key) || !safeKey(key) || members[key] || !(take('=') || take(':'))) { return; }
			const optional = take('optional');
			if (optional && !take('(')) { return; }
			const shape = read(depth + 1);
			if (!shape || (optional && !take(')'))) { return; }
			members[key] = { shape, access: optional ? 'optional' : 'required' };
			take(',');
		}
		return take(')') ? { kind, members } : undefined;
	}
	const shape = read(0);
	return index === tokens.length ? shape : undefined;
}

export function memberShape(shape: LiteralShape, path: readonly (string | number)[] = []) {
	let current: LiteralShape | undefined = shape;
	for (const key of path) {
		current = typeof key === 'number'
			? current?.kind === 'list' && Number.isInteger(key) && key >= 0 && key <= 65535 ? current.element : undefined
			: current?.kind === 'map' && safeKey(key) ? current.element : current?.members?.[key]?.shape;
	}
	return current;
}

export function nestedIssue(text: string, shape: LiteralShape, paths: readonly (readonly (string | number)[])[] = []): string | undefined {
	if (text.length > 65536) { return 'Edit this large value in Terraform.'; }
	let value: unknown;
	try { value = JSON.parse(text); } catch { return 'Finish the JSON before applying.'; }
	function safe(item: unknown, depth: number): boolean {
		if (depth > 10 || item === null) { return false; }
		if (typeof item === 'number') { return Number.isFinite(item) && (!Number.isInteger(item) || Number.isSafeInteger(item)); }
		if (Array.isArray(item)) { return item.every(entry => safe(entry, depth + 1)); }
		if (typeof item === 'object') { return Object.entries(item).every(([key, entry]) => safeKey(key) && safe(entry, depth + 1)); }
		return true;
	}
	if (!safe(value, 0)) { return 'Use Terraform for protected keys, nulls or values outside the supported range.'; }
	const error = literalIssue(value, shape);
	if (error) { return error; }
	for (const path of paths) {
		let current = value;
		for (const part of path) {
			if (typeof part === 'number' && (!Array.isArray(current) || part >= current.length)) {
				return 'This module uses list entry ' + (part + 1) + '. Keep that entry before applying.';
			}
			current = current && typeof current === 'object' && Object.hasOwn(current, part)
				? (current as Record<string, unknown>)[part] : undefined;
		}
	}
	return undefined;
}
