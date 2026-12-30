import { createHash } from 'node:crypto';

export function textDigest(text: string): string {
	return createHash('sha256').update(text).digest('hex');
}

/** Propose unambiguous single-line value replacements. Rust's digest of the entire merged file
 * must agree, so a comment, ambiguous match or unsupported syntax fails closed. */
export function verifiedEditorText(original: string, base: string, draft: string, after: string): string | undefined {
	if (textDigest(original) === after) { return original; }
	const before = base.split(/\r?\n/);
	const next = draft.split(/\r?\n/);
	if (before.length !== next.length) { return undefined; }
	const assignment = /^\s*([\w-]+)\s*=\s*(.+?)\s*$/;
	const replacements = new Map<string, string>();
	for (let i = 0; i < before.length; i++) {
		if (before[i] === next[i]) { continue; }
		const old = assignment.exec(before[i]);
		const value = assignment.exec(next[i]);
		if (!old || !value || old[1] !== value[1] || replacements.has(old[2])) { return undefined; }
		replacements.set(old[2], value[2]);
		if (replacements.size > 32) { return undefined; }
	}
	let candidate = original;
	for (const [from, to] of replacements) {
		const start = candidate.indexOf(from);
		if (start < 0 || candidate.indexOf(from, start + 1) >= 0) { return undefined; }
		candidate = candidate.slice(0, start) + to + candidate.slice(start + from.length);
	}
	return textDigest(candidate) === after ? candidate : undefined;
}

/** Replacing a dirty document is safe only if all its independently changed
 * lines survive byte for byte. Structural differences need explicit review. */
export function preservesEditorChanges(original: string, independent: string, candidate: string): boolean {
	if (original === independent) { return true; }
	const before = original.split('\n');
	const edited = independent.split('\n');
	const after = candidate.split('\n');
	return before.length === edited.length && edited.length === after.length &&
		edited.every((line, i) => line === before[i] || line === after[i]);
}
