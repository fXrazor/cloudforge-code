/*---------------------------------------------------------------------------------------------
 *  Restore Center data model (protocol Stage 17). Pure: no `vscode`, no DOM.
 *  The service owns history; this file only parses its replies and lays out the graph.
 *--------------------------------------------------------------------------------------------*/

export type RevisionOrigin = 'user' | 'ai' | 'system' | 'import' | 'restore' | 'external';
export type RevisionKind = 'revision' | 'checkpoint' | 'snapshot' | 'restore';
export type Subsystem = 'canvas' | 'resource' | 'code' | 'files';
export type RestoreScope = 'full' | 'code' | 'files' | 'canvas';

export interface RevisionFileChange {
	readonly path: string;
	readonly change: 'added' | 'modified' | 'deleted' | 'renamed';
	readonly from?: string;
	readonly addedLines: number;
	readonly removedLines: number;
}

export interface AttributeChange {
	readonly path: string;
	readonly before?: string;
	readonly after?: string;
}

export interface RevisionResourceChange {
	readonly address: string;
	readonly change: 'added' | 'removed' | 'modified' | 'renamed' | 'moved';
	readonly from?: string;
	readonly file?: string;
	readonly attributes: readonly AttributeChange[];
}

export interface RevisionSummary {
	readonly id: string;
	readonly sequence: number;
	readonly parentId?: string;
	readonly txId?: string;
	readonly createdMs: number;
	readonly label: string;
	readonly description?: string;
	readonly origin: RevisionOrigin;
	readonly operation: string;
	readonly kind: RevisionKind;
	readonly name?: string;
	readonly subsystems: readonly Subsystem[];
	readonly authoring: 'generated' | 'manual' | 'unknown';
	readonly layoutOnly: boolean;
	readonly restoredFrom?: string;
	readonly restoreScope?: RestoreScope;
	readonly agent?: { readonly source: string; readonly task?: string; readonly outcome?: string };
	readonly resourceCount: number;
	readonly fileCount: number;
	readonly hasCanvas: boolean;
	readonly changes: readonly RevisionFileChange[];
	readonly resources: readonly RevisionResourceChange[];
}

export interface RevisionDetail extends RevisionSummary {
	readonly files: readonly { readonly name: string; readonly sha256: string; readonly bytes: number }[];
	readonly unparsedFiles: readonly string[];
}

export interface RecoveryStatus {
	readonly checkpointRevisionId: string;
	readonly targetRevisionId: string;
	readonly scope: RestoreScope;
	readonly startedMs: number;
	readonly files: readonly string[];
}

export interface ArchitectureHistory {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly historyId: string;
	readonly architectureName: string;
	readonly selected: boolean;
	readonly headRevisionId?: string;
	readonly total: number;
	/** Newest first. */
	readonly revisions: readonly RevisionSummary[];
	readonly truncated: boolean;
	readonly pendingChanges: readonly RevisionFileChange[];
	readonly corruptRecords: number;
	readonly storageBytes: number;
	readonly recovery?: RecoveryStatus;
}

export interface RestoreFinding {
	readonly severity: 'blocking' | 'warning';
	readonly code: string;
	readonly message: string;
	readonly file?: string;
	readonly address?: string;
}

export interface RestorePlan {
	readonly planToken: string;
	readonly targetRevisionId: string;
	readonly targetLabel: string;
	readonly headRevisionId?: string;
	readonly scope: RestoreScope;
	readonly fileOperations: readonly { readonly name: string; readonly op: 'create' | 'replace' | 'delete'; readonly addedLines: number; readonly removedLines: number }[];
	readonly restoresCanvas: boolean;
	readonly resourceChanges: readonly RevisionResourceChange[];
	readonly pendingChanges: readonly RevisionFileChange[];
	readonly findings: readonly RestoreFinding[];
	readonly blocked: boolean;
}

export interface RevisionComparison {
	readonly from: string;
	readonly to: string;
	readonly fromLabel?: string;
	readonly toLabel?: string;
	readonly fileChanges: readonly RevisionFileChange[];
	readonly resourceChanges: readonly RevisionResourceChange[];
	readonly canvas: { readonly fromSha256?: string; readonly toSha256?: string; readonly changed: boolean };
}

// ----- parsing ----------------------------------------------------------------------------

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 600): string | undefined => typeof value === 'string' ? value.slice(0, max) : undefined;
const count = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
const ID = /^[0-9a-f]{32}$/;
const id = (value: unknown): string | undefined => typeof value === 'string' && ID.test(value) ? value : undefined;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback;
const list = (value: unknown, max: number): unknown[] => Array.isArray(value) ? value.slice(0, max) : [];

const ORIGINS: readonly RevisionOrigin[] = ['user', 'ai', 'system', 'import', 'restore', 'external'];
const KINDS: readonly RevisionKind[] = ['revision', 'checkpoint', 'snapshot', 'restore'];
const SUBSYSTEMS: readonly Subsystem[] = ['canvas', 'resource', 'code', 'files'];
const SCOPES: readonly RestoreScope[] = ['full', 'code', 'files', 'canvas'];

function parseFileChange(value: unknown): RevisionFileChange | undefined {
	if (!isRecord(value) || typeof value.path !== 'string') {
		return undefined;
	}
	return {
		path: value.path.slice(0, 260),
		change: oneOf(value.change, ['added', 'modified', 'deleted', 'renamed'] as const, 'modified'),
		...(typeof value.from === 'string' ? { from: value.from.slice(0, 260) } : {}),
		addedLines: count(value.addedLines),
		removedLines: count(value.removedLines),
	};
}

function parseResourceChange(value: unknown): RevisionResourceChange | undefined {
	if (!isRecord(value) || typeof value.address !== 'string') {
		return undefined;
	}
	return {
		address: value.address.slice(0, 260),
		change: oneOf(value.change, ['added', 'removed', 'modified', 'renamed', 'moved'] as const, 'modified'),
		...(typeof value.from === 'string' ? { from: value.from.slice(0, 260) } : {}),
		...(typeof value.file === 'string' ? { file: value.file.slice(0, 260) } : {}),
		attributes: list(value.attributes, 64).flatMap(item => isRecord(item) && typeof item.path === 'string'
			? [{ path: item.path.slice(0, 200), ...(typeof item.before === 'string' ? { before: item.before.slice(0, 400) } : {}), ...(typeof item.after === 'string' ? { after: item.after.slice(0, 400) } : {}) }]
			: []),
	};
}

export function parseRevisionSummary(value: unknown): RevisionSummary | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const revisionId = id(value.id);
	if (!revisionId) {
		return undefined;
	}
	const agent = isRecord(value.agent) && typeof value.agent.source === 'string'
		? { source: value.agent.source.slice(0, 80), ...(typeof value.agent.task === 'string' ? { task: value.agent.task.slice(0, 160) } : {}), ...(typeof value.agent.outcome === 'string' ? { outcome: value.agent.outcome.slice(0, 40) } : {}) }
		: undefined;
	return {
		id: revisionId,
		sequence: count(value.sequence),
		...(id(value.parentId) ? { parentId: id(value.parentId) } : {}),
		...(text(value.txId, 64) ? { txId: text(value.txId, 64) } : {}),
		createdMs: count(value.createdMs),
		label: text(value.label, 160) ?? '',
		...(text(value.description) ? { description: text(value.description) } : {}),
		origin: oneOf(value.origin, ORIGINS, 'user'),
		operation: text(value.operation, 40) ?? 'save',
		kind: oneOf(value.kind, KINDS, 'revision'),
		...(text(value.name, 80) ? { name: text(value.name, 80) } : {}),
		subsystems: list(value.subsystems, 4).filter((item): item is Subsystem => SUBSYSTEMS.includes(item as Subsystem)),
		authoring: oneOf(value.authoring, ['generated', 'manual', 'unknown'] as const, 'unknown'),
		layoutOnly: value.layoutOnly === true,
		...(id(value.restoredFrom) ? { restoredFrom: id(value.restoredFrom) } : {}),
		...(SCOPES.includes(value.restoreScope as RestoreScope) ? { restoreScope: value.restoreScope as RestoreScope } : {}),
		...(agent ? { agent } : {}),
		resourceCount: count(value.resourceCount),
		fileCount: count(value.fileCount ?? (Array.isArray(value.files) ? value.files.length : 0)),
		hasCanvas: value.hasCanvas === true || isRecord(value.canvas),
		changes: list(value.changes, 256).map(parseFileChange).filter((item): item is RevisionFileChange => !!item),
		resources: list(value.resources, 512).map(parseResourceChange).filter((item): item is RevisionResourceChange => !!item),
	};
}

export function parseRevisionDetail(value: unknown): RevisionDetail | undefined {
	const summary = parseRevisionSummary(value);
	if (!summary || !isRecord(value)) {
		return undefined;
	}
	return {
		...summary,
		files: list(value.files, 256).flatMap(item => isRecord(item) && typeof item.name === 'string' && typeof item.sha256 === 'string'
			? [{ name: item.name.slice(0, 260), sha256: item.sha256.slice(0, 64), bytes: count(item.bytes) }]
			: []),
		unparsedFiles: list(value.unparsedFiles, 64).filter((item): item is string => typeof item === 'string'),
	};
}

export function parseArchitectureHistory(value: unknown): ArchitectureHistory | undefined {
	if (!isRecord(value) || typeof value.workspaceId !== 'string' || typeof value.architectureId !== 'string' || !id(value.historyId)) {
		return undefined;
	}
	const recovery = isRecord(value.recovery) && id(value.recovery.checkpointRevisionId) && id(value.recovery.targetRevisionId)
		? {
			checkpointRevisionId: value.recovery.checkpointRevisionId as string,
			targetRevisionId: value.recovery.targetRevisionId as string,
			scope: oneOf(value.recovery.scope, SCOPES, 'full'),
			startedMs: count(value.recovery.startedMs),
			files: list(value.recovery.files, 256).filter((item): item is string => typeof item === 'string'),
		}
		: undefined;
	return {
		workspaceId: value.workspaceId,
		architectureId: value.architectureId,
		historyId: value.historyId as string,
		architectureName: text(value.architectureName, 120) ?? '',
		selected: value.selected === true,
		...(id(value.headRevisionId) ? { headRevisionId: id(value.headRevisionId) } : {}),
		total: count(value.total),
		revisions: list(value.revisions, 1000).map(parseRevisionSummary).filter((item): item is RevisionSummary => !!item),
		truncated: value.truncated === true,
		pendingChanges: list(value.pendingChanges, 256).map(parseFileChange).filter((item): item is RevisionFileChange => !!item),
		corruptRecords: count(value.corruptRecords),
		storageBytes: count(value.storageBytes),
		...(recovery ? { recovery } : {}),
	};
}

export function parseRestorePlan(value: unknown): RestorePlan | undefined {
	if (!isRecord(value) || typeof value.planToken !== 'string' || !/^hist-[0-9a-f]{32}$/.test(value.planToken) || !id(value.targetRevisionId)) {
		return undefined;
	}
	return {
		planToken: value.planToken,
		targetRevisionId: value.targetRevisionId as string,
		targetLabel: text(value.targetLabel, 160) ?? '',
		...(id(value.headRevisionId) ? { headRevisionId: id(value.headRevisionId) } : {}),
		scope: oneOf(value.scope, SCOPES, 'full'),
		fileOperations: list(value.fileOperations, 256).flatMap(item => isRecord(item) && typeof item.name === 'string'
			? [{ name: item.name.slice(0, 260), op: oneOf(item.op, ['create', 'replace', 'delete'] as const, 'replace'), addedLines: count(item.addedLines), removedLines: count(item.removedLines) }]
			: []),
		restoresCanvas: value.restoresCanvas === true,
		resourceChanges: list(value.resourceChanges, 512).map(parseResourceChange).filter((item): item is RevisionResourceChange => !!item),
		pendingChanges: list(value.pendingChanges, 256).map(parseFileChange).filter((item): item is RevisionFileChange => !!item),
		findings: list(value.findings, 128).flatMap(item => isRecord(item) && typeof item.message === 'string'
			? [{
				severity: item.severity === 'blocking' ? 'blocking' as const : 'warning' as const,
				code: text(item.code, 40) ?? '',
				message: item.message.slice(0, 400),
				...(typeof item.file === 'string' ? { file: item.file.slice(0, 260) } : {}),
				...(typeof item.address === 'string' ? { address: item.address.slice(0, 260) } : {}),
			}]
			: []),
		blocked: value.blocked === true,
	};
}

export function parseRevisionComparison(value: unknown): RevisionComparison | undefined {
	if (!isRecord(value) || typeof value.from !== 'string' || typeof value.to !== 'string') {
		return undefined;
	}
	const canvas = isRecord(value.canvas) ? value.canvas : {};
	return {
		from: value.from,
		to: value.to,
		...(text(value.fromLabel, 160) ? { fromLabel: text(value.fromLabel, 160) } : {}),
		...(text(value.toLabel, 160) ? { toLabel: text(value.toLabel, 160) } : {}),
		fileChanges: list(value.fileChanges, 256).map(parseFileChange).filter((item): item is RevisionFileChange => !!item),
		resourceChanges: list(value.resourceChanges, 512).map(parseResourceChange).filter((item): item is RevisionResourceChange => !!item),
		canvas: {
			...(typeof canvas.fromSha256 === 'string' ? { fromSha256: canvas.fromSha256 } : {}),
			...(typeof canvas.toSha256 === 'string' ? { toSha256: canvas.toSha256 } : {}),
			changed: canvas.changed === true,
		},
	};
}

// ----- graph ------------------------------------------------------------------------------

export interface GraphRow {
	readonly revision: RevisionSummary;
	readonly index: number;
	/** 0 is the revision chain. Lane 1 carries restore links back to the revision they restored. */
	readonly lane: number;
	readonly current: boolean;
	/** Row index of the revision this one restored, when that revision is in the list. */
	readonly restoreLinkTo?: number;
	/** The parent is not in the list (older history paged out or pruned). */
	readonly parentMissing: boolean;
	/** Restored by a later revision; shown with a ring so people see it was revisited. */
	readonly restoredBy: readonly string[];
}

/**
 * Lays out revisions (newest first) as GitLens-style rows. History is linear: a restore adds a
 * new revision on top, it never rewrites or branches, so there is one chain. Restore links are
 * drawn on their own lane from the restore row down to the revision it brought back. No branch
 * is invented.
 */
export function buildGraphRows(revisions: readonly RevisionSummary[], headId: string | undefined): readonly GraphRow[] {
	const index = new Map(revisions.map((revision, position) => [revision.id, position]));
	const restoredBy = new Map<string, string[]>();
	for (const revision of revisions) {
		if (revision.restoredFrom) {
			const list = restoredBy.get(revision.restoredFrom) ?? [];
			list.push(revision.id);
			restoredBy.set(revision.restoredFrom, list);
		}
	}
	return revisions.map((revision, position) => {
		const link = revision.restoredFrom ? index.get(revision.restoredFrom) : undefined;
		return {
			revision,
			index: position,
			lane: 0,
			current: revision.id === headId,
			...(link !== undefined ? { restoreLinkTo: link } : {}),
			parentMissing: !!revision.parentId && !index.has(revision.parentId),
			restoredBy: restoredBy.get(revision.id) ?? [],
		};
	});
}

export interface RevisionFilter {
	readonly query?: string;
	readonly subsystems?: readonly Subsystem[];
	readonly origins?: readonly RevisionOrigin[];
	readonly kinds?: readonly RevisionKind[];
	readonly hideLayoutOnly?: boolean;
}

/** Search matches the label, name, description, operation, file paths and resource addresses. */
export function filterRevisions(revisions: readonly RevisionSummary[], filter: RevisionFilter): readonly RevisionSummary[] {
	const query = filter.query?.trim().toLowerCase() ?? '';
	return revisions.filter(revision => {
		if (filter.hideLayoutOnly && revision.layoutOnly) {
			return false;
		}
		if (filter.subsystems?.length && !revision.subsystems.some(item => filter.subsystems!.includes(item))) {
			return false;
		}
		if (filter.origins?.length && !filter.origins.includes(revision.origin)) {
			return false;
		}
		if (filter.kinds?.length && !filter.kinds.includes(revision.kind)) {
			return false;
		}
		if (!query) {
			return true;
		}
		const haystack = [
			revision.label, revision.name ?? '', revision.description ?? '', revision.operation, revision.agent?.source ?? '', revision.agent?.task ?? '',
			...revision.changes.map(change => change.path),
			...revision.resources.map(change => change.address),
		].join('\n').toLowerCase();
		return haystack.includes(query);
	});
}

/** Resources touched by the latest revisions, newest first, without repeats. */
export function recentlyModifiedResources(revisions: readonly RevisionSummary[], limit = 12): readonly { readonly address: string; readonly change: string; readonly revisionId: string; readonly at: number }[] {
	const seen = new Set<string>();
	const out: { address: string; change: string; revisionId: string; at: number }[] = [];
	for (const revision of revisions) {
		for (const change of revision.resources) {
			if (seen.has(change.address)) {
				continue;
			}
			seen.add(change.address);
			out.push({ address: change.address, change: change.change, revisionId: revision.id, at: revision.createdMs });
			if (out.length >= limit) {
				return out;
			}
		}
	}
	return out;
}

const ORIGIN_WORDS: Record<RevisionOrigin, string> = {
	user: 'You',
	ai: 'AI agent',
	system: 'CloudForge',
	import: 'Import',
	restore: 'Restore',
	external: 'Outside CloudForge',
};

/** GitLens-style day sections (Today, Yesterday, Last 7 days, Older) for a newest-first list, in local time. */
export function groupRevisionsByDay(revisions: readonly RevisionSummary[], now: number): readonly { readonly label: string; readonly revisions: readonly RevisionSummary[] }[] {
	const midnight = new Date(now);
	midnight.setHours(0, 0, 0, 0);
	const today = midnight.getTime();
	const day = 86_400_000;
	const label = (ms: number) => ms >= today ? 'Today' : ms >= today - day ? 'Yesterday' : ms >= today - 6 * day ? 'Last 7 days' : 'Older';
	const groups: { label: string; revisions: RevisionSummary[] }[] = [];
	for (const revision of revisions) {
		const name = label(revision.createdMs);
		const last = groups[groups.length - 1];
		if (last?.label === name) {
			last.revisions.push(revision);
		} else {
			groups.push({ label: name, revisions: [revision] });
		}
	}
	return groups;
}

export function describeOrigin(revision: RevisionSummary): string {
	if (revision.origin === 'ai' && revision.agent) {
		return `AI agent · ${revision.agent.source}`;
	}
	if (revision.origin === 'user' && revision.authoring === 'manual') {
		return 'You · code editor';
	}
	if (revision.origin === 'user' && revision.authoring === 'generated') {
		return 'You · canvas';
	}
	return ORIGIN_WORDS[revision.origin];
}

function countOf(count: number, one: string): string {
	return `${count} ${one}${count === 1 ? '' : 's'}`;
}

/**
 * What a revision did, for people: "Deleted 2 resources: azurerm_a.x, azurerm_b.y" instead of the name of the
 * file that was saved. Names people or agents gave, and imports, keep their own words.
 */
export function revisionTitle(revision: RevisionSummary, all?: readonly RevisionSummary[]): string {
	if (revision.kind === 'restore') {
		const target = revision.restoredFrom ? all?.find(item => item.id === revision.restoredFrom) : undefined;
		return target ? `Went back to just after #${target.sequence} (${target.name || revisionTitle(target, all).replace(/^((?:Deleted|Added|Edited|Renamed) \d+ \w+): .*$/, '$1')})` : revision.label;
	}
	if (revision.kind === 'checkpoint' && revision.label.startsWith('Before restoring ')) {
		return 'Safety copy, taken before going back';
	}
	if (revision.kind !== 'revision' || revision.agent || !/^(Saved|Edited|Changed) .*/.test(revision.label)) {
		return revision.label;
	}
	const blocks = revision.resources.filter(item => !/^(locals@|terraform)/.test(item.address));
	const groups = ([['Deleted', 'removed'], ['Added', 'added'], ['Edited', 'modified'], ['Renamed', 'renamed']] as const)
		.map(([word, change]) => ({ word, items: blocks.filter(item => item.change === change) })).filter(group => group.items.length);
	if (!groups.length) {
		return revision.label;
	}
	const noun = blocks.every(item => !/^(var|output|provider|data|module)\./.test(item.address)) ? 'resource' : 'block';
	if (groups.length === 1) {
		const names = groups[0].items.slice(0, 2).map(item => item.address).join(', ');
		const rest = groups[0].items.length - 2;
		return `${groups[0].word} ${countOf(groups[0].items.length, noun)}: ${names}${rest > 0 ? ` and ${rest} more` : ''}`;
	}
	return groups.map((group, index) => `${index ? group.word.toLowerCase() : group.word} ${index ? group.items.length : countOf(group.items.length, noun)}`).join(', ');
}

/** What the restore will do, in one sentence, before anyone presses Restore. */
export function describePlan(plan: RestorePlan): string {
	const creates = plan.fileOperations.filter(item => item.op === 'create').length;
	const replaces = plan.fileOperations.filter(item => item.op === 'replace').length;
	const deletes = plan.fileOperations.filter(item => item.op === 'delete').length;
	const parts: string[] = [];
	if (replaces) {
		parts.push(`rewrites ${replaces} ${replaces === 1 ? 'file' : 'files'}`);
	}
	if (creates) {
		parts.push(`brings back ${creates} ${creates === 1 ? 'file' : 'files'}`);
	}
	if (deletes) {
		parts.push(`removes ${deletes} ${deletes === 1 ? 'file' : 'files'}`);
	}
	if (plan.restoresCanvas) {
		parts.push('puts the canvas layout back');
	}
	const body = parts.length === 2 ? parts.join(' and ') : parts.length ? parts.join(', ') : 'changes nothing';
	const noLayout = !plan.restoresCanvas && (plan.scope === 'full' || plan.scope === 'canvas')
		? ' This revision has no saved canvas layout, so resources stay where they are on the canvas.'
		: '';
	return `This ${body}.${noLayout} Your current state is saved as a checkpoint first, so you can undo this. Nothing is deployed.`;
}

/** A stable canvas document from the view state: layout and drawings, not selection or zoom. */
export function canvasHistoryDocument(viewState: Record<string, unknown> | undefined): string | undefined {
	if (!viewState) {
		return undefined;
	}
	const keep = ['nodePositions', 'frames', 'annotations', 'appearance', 'addresses', 'collapsedGroups', 'hiddenLayers', 'board', 'graph', 'layoutOrigin'];
	const picked: Record<string, unknown> = {};
	for (const key of keep) {
		if (viewState[key] !== undefined) {
			picked[key] = viewState[key];
		}
	}
	if (Object.keys(picked).length === 0) {
		return undefined;
	}
	const text = stableStringify(picked);
	return text.length <= 1536 * 1024 ? text : undefined;
}

export function stableStringify(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(stableStringify).join(',')}]`;
	}
	if (isRecord(value)) {
		return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
	}
	return JSON.stringify(value) ?? 'null';
}

export interface CanvasDifference {
	readonly moved: readonly string[];
	readonly added: readonly string[];
	readonly removed: readonly string[];
	readonly drawingsChanged: boolean;
}

/** Layout difference between two canvas documents (architecture view positions only). */
export function compareCanvasDocuments(before: string | undefined, after: string | undefined): CanvasDifference {
	const positions = (doc: string | undefined): Record<string, { x?: number; y?: number } | number[]> => {
		try {
			const parsed = doc ? JSON.parse(doc) as Json : {};
			const all = isRecord(parsed.nodePositions) ? parsed.nodePositions : {};
			const merged: Record<string, { x?: number; y?: number } | number[]> = {};
			for (const view of Object.values(all)) {
				if (isRecord(view)) {
					Object.assign(merged, view);
				}
			}
			return merged;
		} catch {
			return {};
		}
	};
	const drawings = (doc: string | undefined): string => {
		try {
			const parsed = doc ? JSON.parse(doc) as Json : {};
			return stableStringify([parsed.frames, parsed.annotations, parsed.board]);
		} catch {
			return '';
		}
	};
	const left = positions(before);
	const right = positions(after);
	const moved: string[] = [];
	const added: string[] = [];
	const removed: string[] = [];
	for (const key of Object.keys(right)) {
		if (!(key in left)) {
			added.push(key);
		} else if (stableStringify(left[key]) !== stableStringify(right[key])) {
			moved.push(key);
		}
	}
	for (const key of Object.keys(left)) {
		if (!(key in right)) {
			removed.push(key);
		}
	}
	return { moved, added, removed, drawingsChanged: drawings(before) !== drawings(after) };
}

export interface StudioHistoryStep {
	readonly id: string;
	readonly at: number;
	readonly label: string;
	readonly detail: string;
	readonly added?: readonly string[];
	readonly changed?: readonly string[];
	readonly tag?: string;
}

function studioTag(revision: RevisionSummary): string | undefined {
	if (revision.kind === 'snapshot' || revision.name) {
		return 'Snapshot';
	}
	if (revision.kind === 'restore') {
		return 'Restore';
	}
	if (revision.kind === 'checkpoint') {
		return 'Checkpoint';
	}
	if (revision.origin === 'ai') {
		return 'AI';
	}
	if (revision.origin === 'import') {
		return 'Import';
	}
	return revision.layoutOnly ? 'Layout' : undefined;
}

/**
 * The Studio History tab from Restore Center revisions, newest first, without the current
 * revision (the tab shows "You are here" for it). With a file, only revisions that touched
 * that file. The detail keeps the Studio's `+N ~M` badge convention.
 */
export function studioHistorySteps(history: ArchitectureHistory, fileName?: string, limit = 120): readonly StudioHistoryStep[] {
	const wanted = fileName?.toLowerCase();
	const steps: StudioHistoryStep[] = [];
	for (const revision of history.revisions) {
		if (revision.id === history.headRevisionId) {
			continue;
		}
		if (wanted && !revision.changes.some(change => change.path.toLowerCase() === wanted || change.from?.toLowerCase() === wanted)) {
			continue;
		}
		const added = revision.changes.filter(change => change.change === 'added').map(change => change.path);
		const changed = revision.changes.filter(change => change.change !== 'added' && change.change !== 'deleted').map(change => change.path);
		const counts = [added.length ? `+${added.length}` : '', changed.length ? `~${changed.length}` : ''].filter(Boolean).join(' ');
		const who = describeOrigin(revision);
		const what = revision.layoutOnly ? 'canvas layout' : revision.resources.length ? `${revision.resources.length} ${revision.resources.length === 1 ? 'resource' : 'resources'}` : '';
		const tag = studioTag(revision);
		steps.push({
			id: revision.id,
			at: revision.createdMs,
			label: revision.name && revision.name !== revision.label ? `${revision.name} · ${revision.label}` : revisionTitle(revision, history.revisions),
			detail: counts ? `${counts} · ${who}` : [who, what].filter(Boolean).join(' · '),
			...(added.length ? { added } : {}),
			...(changed.length ? { changed } : {}),
			...(tag ? { tag } : {}),
		});
		if (steps.length >= limit) {
			break;
		}
	}
	return steps;
}

/** What is saved, unsaved and in history for one architecture, from the workbench and the recorder. */
export interface WorkingState {
	/** Terraform editors of this architecture with unsaved text (VS Code dirty state). */
	readonly unsavedFiles: readonly string[];
	/** Studio edits not yet saved to Terraform. */
	readonly canvasUnsaved: boolean;
	/** Saved changes waiting a moment to be grouped into one revision. */
	readonly recording: boolean;
}

export type WorkingTone = 'unsaved' | 'recording' | 'behind' | 'clean';

export interface WorkingSummary {
	readonly tone: WorkingTone;
	/** Short status, such as "Unsaved changes" or "All changes saved". */
	readonly title: string;
	readonly detail: string;
	/** Files on the graph's working row, unsaved first. */
	readonly files: readonly { readonly path: string; readonly state: 'unsaved' | 'saved' }[];
	/** Offer "Add to history" (saved changes that no revision holds and none is on the way). */
	readonly canRecord: boolean;
	/** The Studio canvas has edits not saved to Terraform. */
	readonly canvasUnsaved: boolean;
}

/**
 * One status, never two conflicting ones:
 * - Unsaved text is "Unsaved". History never records it; Save (VS Code or Studio) does that.
 * - Saved changes on their way into a revision are "Saved", with "adding to history" as detail.
 * - Saved changes no revision holds (a record failed, or the service was away) are still "Saved".
 * A saved file never shows as unsaved because history has not caught up, and a revision never
 * implies an unsaved editor was saved.
 */
export function summarizeWorkingState(working: WorkingState, pendingChanges: readonly RevisionFileChange[]): WorkingSummary {
	const unsaved = working.unsavedFiles.map(path => ({ path, state: 'unsaved' as const }));
	const saved = pendingChanges
		.filter(change => !working.unsavedFiles.some(name => name.toLowerCase() === change.path.toLowerCase()))
		.map(change => ({ path: change.path, state: 'saved' as const }));
	const files = [...unsaved, ...saved];
	if (unsaved.length || working.canvasUnsaved) {
		const parts = [
			...(working.canvasUnsaved ? ['canvas'] : []),
			...unsaved.slice(0, 3).map(item => item.path),
		];
		const more = unsaved.length > 3 ? ` and ${unsaved.length - 3} more` : '';
		return {
			tone: 'unsaved',
			title: 'Unsaved changes',
			detail: `${parts.join(', ')}${more}. Save to keep them; history adds them after saving.`,
			files,
			canRecord: false,
			canvasUnsaved: working.canvasUnsaved,
		};
	}
	if (working.recording) {
		return { tone: 'recording', title: 'All changes saved', detail: 'Adding the latest save to history…', files, canRecord: false, canvasUnsaved: false };
	}
	if (saved.length) {
		return {
			tone: 'behind',
			title: 'All changes saved',
			detail: `${saved.length === 1 ? '1 saved file is' : `${saved.length} saved files are`} not in a revision yet.`,
			files,
			canRecord: true,
			canvasUnsaved: false,
		};
	}
	return { tone: 'clean', title: 'All changes saved', detail: 'Everything is in history.', files, canRecord: false, canvasUnsaved: false };
}

/**
 * The history status bar entry (GitLens shows the current line's last change there; CloudForge
 * shows whether the open architecture's work is in history). Text only, no service call.
 */
export function historyStatusBar(working: WorkingState, architectureName: string): { readonly text: string; readonly tooltip: string } {
	if (working.canvasUnsaved || working.unsavedFiles.length) {
		const count = working.unsavedFiles.length + (working.canvasUnsaved ? 1 : 0);
		const what = working.canvasUnsaved && !working.unsavedFiles.length ? 'Canvas edits are' : `${count} unsaved ${count === 1 ? 'change is' : 'changes are'}`;
		return { text: '$(history) Unsaved', tooltip: `${architectureName}: ${what} not saved yet, so not in history. Save to keep them. Click to open the Restore Center.` };
	}
	if (working.recording) {
		return { text: '$(sync~spin) Adding to history', tooltip: `${architectureName}: saved. History is grouping your latest save into a revision in a moment. Click to open the Restore Center.` };
	}
	return { text: '$(history) In history', tooltip: `${architectureName}: everything saved is in history. Click to open the Restore Center.` };
}

/** What a history check found (`verifyArchitectureHistory`). */
export interface HistoryHealth {
	readonly revisions: number;
	readonly objects: number;
	readonly repaired: number;
	readonly corruptRecords: number;
	readonly storageBytes: number;
	readonly damaged: readonly { readonly revisionId: string; readonly sequence: number; readonly name: string }[];
}

export function parseHistoryHealth(value: unknown): HistoryHealth | undefined {
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const record = value as Record<string, unknown>;
	const n = (key: string) => typeof record[key] === 'number' && Number.isFinite(record[key]) && (record[key] as number) >= 0 ? record[key] as number : 0;
	const damaged = Array.isArray(record.damaged) ? record.damaged.flatMap(item => {
		const entry = item as Record<string, unknown>;
		return typeof entry?.revisionId === 'string' && /^[0-9a-f]{32}$/.test(entry.revisionId) && typeof entry.sequence === 'number' && typeof entry.name === 'string'
			? [{ revisionId: entry.revisionId, sequence: entry.sequence, name: entry.name.slice(0, 260) }]
			: [];
	}).slice(0, 200) : [];
	return { revisions: n('revisions'), objects: n('objects'), repaired: n('repaired'), corruptRecords: n('corruptRecords'), storageBytes: n('storageBytes'), damaged };
}

/** One plain sentence for a history check. */
export function describeHistoryHealth(health: HistoryHealth): { readonly ok: boolean; readonly text: string } {
	const size = health.storageBytes >= 1024 * 1024 ? `${(health.storageBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(health.storageBytes / 1024)} KB`;
	const repaired = health.repaired ? ` Repaired ${health.repaired} damaged ${health.repaired === 1 ? 'copy' : 'copies'} from the current files.` : '';
	if (!health.damaged.length && !health.corruptRecords) {
		return { ok: true, text: `History is healthy: ${health.revisions} revisions, ${health.objects} stored files, ${size}.${repaired}` };
	}
	const revisions = [...new Set(health.damaged.map(item => item.sequence))].sort((a, b) => b - a);
	const lost = revisions.length ? ` ${revisions.length === 1 ? 'Revision' : 'Revisions'} ${revisions.slice(0, 8).map(seq => '#' + seq).join(', ')}${revisions.length > 8 ? '…' : ''} cannot be fully restored (damaged stored copies).` : '';
	const corrupt = health.corruptRecords ? ` ${health.corruptRecords} damaged history ${health.corruptRecords === 1 ? 'record was' : 'records were'} skipped.` : '';
	return { ok: false, text: `History check found problems.${lost}${corrupt}${repaired} Other revisions are fine.` };
}
