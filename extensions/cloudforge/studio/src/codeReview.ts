import type { Resource } from './model.ts';
import { same } from './historyRebase.ts';

/** Existing preserved expressions do not make an unrelated literal edit risky. */
export function changesPreservedCode(before: readonly Resource[], edited: readonly Resource[]): boolean {
	return edited.some(item => !same(before.find(old => old.id === item.id)?.terraformExtras, item.terraformExtras));
}

/** The reviewed draft can be applied only while the editor text and the canvas source are still the ones that were reviewed. A new architecture object with the same source does not block it. */
export function reviewedCodeIsCurrent(
	review: { readonly base: string; readonly text: string },
	source: string,
	text: string,
): boolean {
	return review.base === source && review.text === text;
}
