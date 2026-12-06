/*---------------------------------------------------------------------------------------------
 *  Canvas view state (layout, selection, drawings) is stored per architecture. The Rust service
 *  gives an architecture a new id each time the project reconnects, so the id alone loses the
 *  layout after a save or a template import. The architecture name within this project is stable,
 *  so each layout is also kept under that name and found from there when the id has changed.
 *--------------------------------------------------------------------------------------------*/

export interface ViewStateGraphKeys {
	readonly architectureId: string;
	readonly architectureName: string;
}

const NAME_PREFIX = 'name:';

/** The keys a layout is stored under: the current id first, then the stable name. */
export function viewStateKeys(graph: ViewStateGraphKeys): readonly string[] {
	const name = graph.architectureName.trim();
	return name ? [graph.architectureId, NAME_PREFIX + name] : [graph.architectureId];
}

/** The stored layout for this architecture: its id if present, otherwise the one saved under its name. */
export function findViewState<T>(stored: Readonly<Record<string, T>>, graph: ViewStateGraphKeys): T | undefined {
	for (const key of viewStateKeys(graph)) {
		if (stored[key] !== undefined) {
			return stored[key];
		}
	}
	return undefined;
}

/** Stores a layout under every key for this architecture, replacing any older entry for each key. */
export function storeViewState<T>(stored: Readonly<Record<string, T>>, graph: ViewStateGraphKeys, state: T): Record<string, T> {
	const next: Record<string, T> = { ...stored };
	for (const key of viewStateKeys(graph)) {
		delete next[key];
		next[key] = state;
	}
	return next;
}
