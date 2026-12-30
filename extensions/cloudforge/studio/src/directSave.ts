import type { HostSaveAllPreview } from './webviewBridge.ts';

/** An ordinary Save may only commit the exact, fully merged set it asked Rust to check. */
export function canSaveDirectly(expected: readonly string[], preview: HostSaveAllPreview): boolean {
	const remaining = new Set(expected);
	return remaining.size === preview.files.length && !preview.moved?.length &&
		preview.files.some(file => file.changed) &&
		preview.files.every(file => remaining.delete(file.fileName) && !file.findings.length &&
			file.merge && !file.merge.removed.length && !file.merge.skipped.length && !file.merge.renamed?.length);
}
