/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Plain names for canvas undo steps, for the session step list (a Photoshop-style History).

import type { Architecture, Edit, History, HistoryStepMeta } from './model.ts';
import { resourceTitle } from './resourceNaming.ts';

const ITEM_NAMES: Record<string, string> = { frame: 'frame', note: 'sticky note', text: 'text', shape: 'shape', ink: 'drawing', icon: 'icon' };

function nameOf(architecture: Architecture, id: string): string {
	const resource = architecture.resources.find(item => item.id === id);
	if (resource) {
		return resourceTitle(resource, architecture);
	}
	const item = architecture.items.find(entry => entry.id === id);
	if (item) {
		const text = item.text?.trim().split(/\s+/).slice(0, 4).join(' ');
		return text ? `${ITEM_NAMES[item.kind] ?? 'item'} “${text.length > 28 ? text.slice(0, 27) + '…' : text}”` : ITEM_NAMES[item.kind] ?? 'item';
	}
	return 'item';
}

function many(architecture: Architecture, ids: readonly string[], verb: string): string {
	return ids.length === 1 ? `${verb} ${nameOf(architecture, ids[0])}` : `${verb} ${ids.length} items`;
}

/** What one edit did, in a few words. `before` is the canvas just before the edit. */
export function describeEdit(action: Edit, before: Architecture): string {
	switch (action.type) {
		case 'move': case 'moveItem': return `Moved ${nameOf(before, action.id)}`;
		case 'placeResource': return `Placed ${nameOf(before, action.id)}`;
		case 'resizeContainer': case 'resizeResource': case 'resizeItem': return `Resized ${nameOf(before, action.id)}`;
		case 'add': return `Added ${resourceTitle(action.resource, before)}`;
		case 'insert': case 'mergeArchitecture': return `Added ${action.architecture.resources.length + action.architecture.items.length} items`;
		case 'applyContent': return action.label ?? 'Applied a layout';
		case 'delete': case 'deleteItem': return `Deleted ${nameOf(before, action.id)}`;
		case 'addItem': case 'addConnectedItem': return `Added ${ITEM_NAMES[action.item.kind] ?? 'item'}`;
		case 'updateItem': return action.patch.text !== undefined ? `Edited text of ${nameOf(before, action.id)}` : `Styled ${nameOf(before, action.id)}`;
		case 'update': return action.patch.name !== undefined || action.patch.label !== undefined ? `Renamed ${nameOf(before, action.id)}` : `Changed settings of ${nameOf(before, action.id)}`;
		case 'applyResourceCode': return action.resources.length === 1 ? `Edited code of ${nameOf(before, action.resources[0].id)}` : `Edited code of ${action.resources.length} resources`;
		case 'connect': case 'connectEndpoints': return 'Connected two items';
		case 'updateConnection': case 'styleDependency': return 'Styled a connector';
		case 'makeReal': return action.resources.length === 1 ? 'Made a block a real resource' : `Made ${action.resources.length} blocks real resources`;
		case 'setViews': return 'Changed saved views';
		case 'reverseConnection': return 'Reversed a connector';
		case 'reconnectConnection': return 'Reconnected a connector';
		case 'deleteConnection': return 'Deleted a connector';
		case 'useInheritance': case 'bindVariable': case 'setListEntries': case 'bindResourceRef': return `Changed a field of ${nameOf(before, action.id)}`;
		case 'importVariables': case 'addVariables': case 'saveVariable': case 'deleteVariable': return 'Changed variables';
		case 'saveOutput': case 'deleteOutput': return 'Changed outputs';
		case 'renameArchitecture': return `Renamed architecture to ${action.name}`;
		case 'resolveSourceConflicts': return 'Resolved conflicts';
		case 'canvas': {
			const command = action.command;
			switch (command.kind) {
				case 'move': return many(before, Object.keys(command.positions), 'Moved');
				case 'style': return many(before, command.ids, 'Styled');
				case 'tag': return many(before, command.ids, command.on ? 'Tagged' : 'Removed a tag from');
				case 'lanes': return { add: 'Added a lane', remove: 'Removed a lane', move: 'Moved a lane', title: 'Renamed a lane', size: 'Resized a lane' }[command.edit.op];
				case 'kanban': return { add: 'Added a card', addMany: 'Added cards', card: 'Changed a card', move: 'Moved a card', remove: 'Deleted a card', addColumn: 'Added a column', column: 'Changed a column', moveColumn: 'Moved a column', removeColumn: 'Deleted a column' }[command.edit.op];
				case 'kanbanTake': return 'Put sticky notes on a board';
				case 'kanbanOut': return 'Took a card off a board';
				case 'table': return { add: 'Added a column', column: 'Changed a column', move: 'Moved a column', remove: 'Deleted a column', table: 'Changed a table', index: 'Added an index', removeIndex: 'Deleted an index' }[command.edit.op];
				case 'relate': return 'Related two tables';
				case 'relation': return 'Changed a relation';
				case 'schema': return 'Changed the database diagram';
				case 'tidyTables': return 'Tidied the tables';
				case 'layOut': return many(before, command.ids, 'Laid out');
				case 'makeRoom': return 'Made room for copies';
				case 'doc': return command.title !== undefined ? 'Renamed a page' : command.doc ? 'Wrote documentation' : 'Removed documentation';
				case 'insertOnLine': return 'Put a shape on a connector';
				case 'mind': return { add: 'Added a mind-map node', reparent: 'Moved a mind-map branch', detach: 'Split a mind map', collapse: 'Folded a mind-map branch', foldAll: 'Folded a mind map', step: 'Moved a mind-map node', map: 'Changed a mind map', weight: 'Changed the thickness of mind-map lines', tidy: 'Tidied a mind map', shape: 'Changed mind-map nodes', outline: 'Added mind-map branches' }[command.edit.op];
				case 'lock': return many(before, command.ids, command.locked ? 'Locked' : 'Unlocked');
				case 'delete': return many(before, command.ids, 'Deleted');
				case 'group': return many(before, command.ids, 'Grouped');
				case 'ungroup': return many(before, command.ids, 'Ungrouped');
				case 'arrange': return many(before, command.ids, command.direction === 'front' || command.direction === 'forward' ? 'Brought forward' : 'Sent back');
				case 'duplicate': return command.keepNames ? 'Added a component' : `Duplicated ${command.fragment.resources.length + command.fragment.items.length} items`;
				case 'resize': return many(before, command.ids, 'Resized');
				case 'rotate': return many(before, command.ids, 'Rotated');
				case 'frameSelection': return `Framed ${command.ids.length} items`;
				case 'fitFrame': return `Fitted ${nameOf(before, command.id)}`;
				case 'convertItem': return many(before, command.ids, 'Changed type of');
				case 'spawnConnected': return 'Added a connected item';
				case 'slide': return command.on ? 'Made a presentation slide' : 'Turned a slide into a frame';
				case 'containerStyle': return command.icon ? 'Showed containers as icons' : 'Showed container boxes';
				case 'cutInk': return 'Erased part of a drawing';
				case 'addItems': return `Added ${command.items.length} items`;
			}
		}
	}
	return 'Edited the canvas';
}

export interface SessionStepRow {
	/** The state this row stands for: the canvas right after this step (0 is the start of the session). */
	readonly index: number;
	readonly label: string;
	readonly at: number;
	/** `current`: the canvas now. `done`: before now, click to go back. `undone`: undone, click to redo up to it. */
	readonly state: 'done' | 'current' | 'undone';
}

/** The canvas right after step `index` (0 is the start of the session), or undefined when out of range. */
export function architectureAt(history: Pick<History, 'past' | 'present' | 'future'>, index: number): Architecture | undefined {
	const past = history.past.length;
	if (index < 0 || index > past + history.future.length) {
		return undefined;
	}
	return index < past ? history.past[index] : index === past ? history.present : history.future[index - past - 1];
}

/** A Photoshop-style snapshot of the canvas this session: click it to bring the canvas back to it. */
export interface SessionPin {
	readonly id: string;
	readonly label: string;
	/** The step it was taken after. */
	readonly after?: string;
	readonly at: number;
	readonly architecture: Architecture;
	/** What it looked like, as a picture address. Empty when there was nothing to draw. */
	readonly picture?: string;
}

export const MAX_SESSION_PINS = 20;

/** Pins the canvas right after step `index`. Same step twice is one pin; the oldest pin goes past the limit. */
export function pinStep(pins: readonly SessionPin[], history: Pick<History, 'past' | 'present' | 'future' | 'steps'>, index: number, now = Date.now()): readonly SessionPin[] {
	const architecture = architectureAt(history, index);
	if (!architecture || pins.some(pin => pin.architecture === architecture)) {
		return pins;
	}
	const row = sessionStepRows(history).find(item => item.index === index);
	const pin: SessionPin = { id: `pin-${now}-${index}`, label: `Snapshot ${1 + Math.max(0, ...pins.map(item => Number(/^Snapshot (\d+)$/.exec(item.label)?.[1] ?? 0)))}`, ...(row ? { after: row.label } : {}), at: now, architecture };
	return [pin, ...pins].slice(0, MAX_SESSION_PINS);
}

/** What sort of change a step was, for its icon. Read from the label, so steps from any source have one. */
export function stepKind(label: string): StepKind {
	return STEP_KINDS.find(([pattern]) => pattern.test(label))?.[1] ?? 'edit';
}

export type StepKind = 'start' | 'add' | 'remove' | 'move' | 'size' | 'line' | 'style' | 'text' | 'code' | 'variable' | 'return' | 'edit';
const STEP_KINDS: readonly (readonly [RegExp, StepKind])[] = [
	[/^Start of session/, 'start'], [/^Went back/, 'return'], [/code of/, 'code'], [/variables|outputs/, 'variable'], [/connector|connected|relation|related/i, 'line'],
	[/^(Added|Duplicated|Placed|Made|Put)/, 'add'], [/^(Deleted|Removed|Erased|Took)/, 'remove'], [/^(Moved|Laid|Tidied|Applied a layout|Brought|Sent)/, 'move'],
	[/^(Resized|Fitted|Rotated)/, 'size'], [/^(Styled|Showed|Tagged)/, 'style'], [/^(Renamed|Edited text|Wrote)/, 'text'],
];

/** The session step list, newest first, ending with "Start of session". */
export function sessionStepRows(history: Pick<History, 'past' | 'future' | 'steps'>): SessionStepRow[] {
	const past = history.past.length;
	const future = history.future.length;
	const named = (list: readonly HistoryStepMeta[] | undefined, at: number, count: number, fromEnd: boolean) => {
		const source = list ?? [];
		const offset = fromEnd ? source.length - count : 0;
		return source[offset + at] ?? { label: 'Edited the canvas', at: 0 };
	};
	const rows: SessionStepRow[] = [];
	for (let j = future - 1; j >= 0; j--) {
		const meta = named(history.steps?.future, j, future, false);
		rows.push({ index: past + j + 1, label: meta.label, at: meta.at, state: 'undone' });
	}
	for (let i = past - 1; i >= 0; i--) {
		const meta = named(history.steps?.past, i, past, true);
		rows.push({ index: i + 1, label: meta.label, at: meta.at, state: i === past - 1 ? 'current' : 'done' });
	}
	rows.push({ index: 0, label: 'Start of session', at: 0, state: past === 0 ? 'current' : 'done' });
	return rows;
}
