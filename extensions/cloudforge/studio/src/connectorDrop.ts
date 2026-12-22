/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { BoardItem, Position } from './model.ts';
import { docCard, docKinds, type DocKind } from './elementDocs.ts';
import type { ShapeId } from './shapes.ts';

export type DropChoice = { kind: BoardItem['kind']; shape?: ShapeId; label: string; card?: DocKind };
export const dropChoices: DropChoice[] = [
	{ kind: 'note', label: 'Sticky note' },
	{ kind: 'shape', shape: 'rectangle', label: 'Rectangle' },
	{ kind: 'shape', shape: 'ellipse', label: 'Ellipse' },
	{ kind: 'shape', shape: 'diamond', label: 'Decision' },
	{ kind: 'text', label: 'Text' },
	{ kind: 'shape', card: 'runbook', label: 'Runbook' },
	{ kind: 'shape', card: 'adr', label: 'Decision record' },
	{ kind: 'shape', card: 'policy', label: 'Security rules' },
	{ kind: 'shape', card: 'note', label: 'Markdown note' },
];
/**
 * The drawing a connector creates when dropped on empty canvas: its input port (left edge,
 * vertical centre) lands on the drop point so the new link reads as a continuation.
 */
export function droppedItem(choice: DropChoice, id: string, at: Position): BoardItem {
	if (choice.card) { const { height } = docKinds[choice.card]; return docCard(choice.card, id, { x: Math.round(at.x), y: Math.round(at.y - height / 2) }, choice.label); }
	const width = choice.kind === 'shape' ? 160 : 220; const height = choice.kind === 'shape' ? 100 : choice.kind === 'text' ? 60 : 140;
	const position = { x: Math.round(at.x), y: Math.round(at.y - height / 2) };
	const text = choice.kind === 'note' ? 'Add a note' : choice.kind === 'text' ? 'Label' : choice.shape === 'diamond' ? 'Decision' : 'Step';
	return { id, kind: choice.kind, shape: choice.shape, text, positions: { visual: position, technical: position }, width, height, members: [] };
}

