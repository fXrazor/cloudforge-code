/** The reviewed draft can be applied only while the editor text and the canvas source are still the ones that were reviewed. A new architecture object with the same source does not block it. */
export function reviewedCodeIsCurrent(
	review: { readonly base: string; readonly text: string },
	source: string,
	text: string,
): boolean {
	return review.base === source && review.text === text;
}
