/*---------------------------------------------------------------------------------------------
 *  One column of history for the open architecture.
 *  Saved steps are the line. Live editor text is a single open dot above it.
 *--------------------------------------------------------------------------------------------*/

import type { RecoveryHistoryStep } from './webviewBridge.ts';
import { formatLiveProjectionPillSuffix, type LiveProjectionState } from './liveProjectionState.ts';

export type HistoryGraphRole = 'live' | 'head' | 'step';

export interface HistoryGraphNode {
	readonly id: string;
	readonly role: HistoryGraphRole;
	/** Set only on the live dot. Saved steps and the head are commits. */
	readonly tone?: 'work' | 'warning';
	readonly label: string;
	readonly detail: string;
	readonly absoluteTime: string;
	readonly relativeTime: string;
	/** Epoch milliseconds when this node has a clock. The live dot has none. */
	readonly at?: number;
	/** Present only for a saved step. The live dot and the head are not undoable. */
	readonly undoId?: string;
	readonly added?: readonly string[];
	readonly changed?: readonly string[];
	/** Git-style count such as `+2` or `~3`, beside the plain-language detail. */
	readonly badge?: string;
	/** Restore Center kind or origin, such as Snapshot or AI. */
	readonly tag?: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

/** Local clock with the weekday, date, and seconds. Stable across locales. */
export function formatHistoryClock(at: number): string {
	const date = new Date(at);
	return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Short age next to the clock. `now` is injected so tests do not depend on the wall clock. */
export function formatHistoryAge(at: number, now: number): string {
	const delta = now - at;
	if (!Number.isFinite(delta)) {
		return '';
	}
	if (delta < 45_000) {
		return 'just now';
	}
	const phrase = (count: number, unit: string) => `${count} ${unit} ago`;
	if (delta < 3_600_000) {
		const count = Math.max(1, Math.round(delta / 60_000));
		return phrase(count, count === 1 ? 'minute' : 'minutes');
	}
	if (delta < 86_400_000) {
		const count = Math.max(1, Math.round(delta / 3_600_000));
		return phrase(count, count === 1 ? 'hour' : 'hours');
	}
	const count = Math.max(1, Math.round(delta / 86_400_000));
	return phrase(count, count === 1 ? 'day' : 'days');
}

/** `+2` and `~3` stay as the badge. The line under the label says what they mean. */
export function explainHistoryDetail(detail: string): string {
	const split = detail.indexOf(' · ');
	if (split > 0 && /^[+~]/.test(detail)) {
		// Restore Center steps: `+1 ~2 · You · canvas` keeps who made the change after the counts.
		return `${explainHistoryDetail(detail.slice(0, split))} · ${detail.slice(split + 3)}`;
	}
	const created = /^\+(\d+)/.exec(detail);
	const changed = /~(\d+)/.exec(detail);
	if (!created && !changed) {
		return detail === '1 file' ? '1 file changed' : detail;
	}
	const parts: string[] = [];
	if (created) {
		const count = Number(created[1]);
		parts.push(`${count} ${count === 1 ? 'file' : 'files'} added`);
	}
	if (changed) {
		const count = Number(changed[1]);
		parts.push(`${count} ${count === 1 ? 'file' : 'files'} changed`);
	}
	return parts.join(', ');
}

function liveFiles(state: LiveProjectionState): readonly string[] {
	if (state.status === 'live' || state.status === 'partial') {
		return state.dirtyFiles.filter(name => name.length > 0);
	}
	if (state.status === 'invalid-stale') {
		return state.invalidFiles.map(item => item.relativePath).filter(name => name.length > 0);
	}
	return state.dirtyFiles.filter(name => name.length > 0);
}

function liveCopy(state: LiveProjectionState): { readonly label: string; readonly detail: string; readonly tone: 'work' | 'warning'; readonly files: readonly string[] } {
	const suffix = formatLiveProjectionPillSuffix(state) ?? 'Live sync';
	const files = liveFiles(state);
	if (state.status === 'live' || state.status === 'partial') {
		return { label: 'Working copy', detail: suffix, tone: 'work', files };
	}
	return { label: 'Working copy', detail: suffix, tone: 'warning', files };
}

/**
 * A file graph shows the live dot only when that file is unsaved or the syntax error is in that file.
 * Another file's unsaved text stays on the architecture graph.
 */
export function liveForHistoryFile(live: LiveProjectionState | null | undefined, fileName: string | undefined): LiveProjectionState | null | undefined {
	if (!live || !fileName) {
		return live;
	}
	const wanted = fileName.toLowerCase();
	if (live.status === 'live' || live.status === 'partial') {
		const dirtyFiles = live.dirtyFiles.filter(name => name.toLowerCase() === wanted);
		return dirtyFiles.length > 0 ? { ...live, dirtyFiles } : { ...live, status: 'saved', dirtyFiles: [] };
	}
	if (live.status === 'invalid-stale') {
		const invalidFiles = live.invalidFiles.filter(item => item.relativePath.toLowerCase() === wanted);
		return invalidFiles.length > 0 ? { ...live, invalidFiles } : { ...live, status: 'saved', invalidFiles: [] };
	}
	return live;
}

/**
 * Newest at the top. At most one live node, taken from the current projection.
 * A keystroke does not add a node. Status `saved` removes the open dot.
 */
export function historyGraph(
	steps: readonly RecoveryHistoryStep[],
	live: LiveProjectionState | null | undefined,
	now = Date.now(),
): readonly HistoryGraphNode[] {
	const tip = live && live.status !== 'saved' ? liveCopy(live) : undefined;
	if (!tip && steps.length === 0) {
		return [];
	}
	const nodes: HistoryGraphNode[] = [];
	if (tip) {
		nodes.push({
			id: 'live-tip',
			role: 'live',
			tone: tip.tone,
			label: tip.label,
			detail: tip.detail,
			absoluteTime: 'Not saved',
			relativeTime: 'now',
			badge: tip.files.length > 0 ? `~${tip.files.length}` : undefined,
			changed: tip.files,
		});
	}
	nodes.push({
		id: 'you-are-here',
		role: 'head',
		label: 'You are here',
		detail: 'Current saved files',
		absoluteTime: '',
		relativeTime: 'now',
	});
	for (const step of steps) {
		nodes.push({
			id: step.id,
			role: 'step',
			label: step.label,
			detail: explainHistoryDetail(step.detail),
			badge: step.detail === '1 file' ? undefined : step.detail,
			absoluteTime: formatHistoryClock(step.at),
			relativeTime: formatHistoryAge(step.at, now),
			at: step.at,
			undoId: step.id,
			added: step.added,
			changed: step.changed,
			...(step.tag ? { tag: step.tag } : {}),
		});
	}
	return nodes;
}
