/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Carries out a list of edits written by a model, one ability at a time. Elements are found by name or address and
// never guessed: a name that fits nothing, or more than one thing, becomes a problem instead of an edit. The result
// is a new design and a plain sentence for every change, which a person reads before anything is applied.

import { cardsIn, kanbanItem, newKanban, nextColumn, tagLabels, type KanbanCard, type KanbanEdit } from './kanban.ts';
import { providerNames } from './fixture.ts';
import { blockItem, blocks, blocksIn, blockTypes, realBlocks, type BlockId } from './blocks.ts';
import { ability, canvasAbilities, type AbilityInput, type ElementKind } from './canvasAbilities.ts';
import { canvasElements, selectionFragment, type CanvasCommand, type TextAppearance } from './canvasOperations.ts';
import { clearSpot, componentBounds, componentBoxes, placeComponent } from './components.ts';
import { elementEndpoint, endpointElementId } from './connectionEndpoints.ts';
import { patternDrawing } from './designPatterns.ts';
import { diagramDrawing } from './diagramTemplates.ts';
import { designDrawing } from './designDrawings.ts';
import type { DesignDrawing } from '../../src/canvas/drawingRequest.ts';
import { listed } from './providerRules.ts';
import { canvasFile } from '../../src/documents/canvasPages.ts';
import { docCard, docLimit, type DocKind } from './elementDocs.ts';
import { bindingKey, eligibleReferenceTargets, fieldDefinition, fieldPath, type FieldTarget } from './fieldBindings.ts';
import { resourceDefinition } from './fixture.ts';
import { editableFields } from './formDefinition.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { diagramFromMermaid, isMermaid } from './mermaid.ts';
import { outlineFromText, type MindCommand, type MindLayout, type MindLine, type MindShape } from './mindMap.ts';
import { editArchitecture, type Architecture, type BoardItem, type CatalogueEntry, type DesignConnection, type Edit, type Position, type Provider, type Resource } from './model.ts';
import { catalogueResource } from './newResource.ts';
import { normaliseTagLabel, resolveTag } from './noteTags.ts';
import { listedRegion, regionPatch } from './regionMatch.ts';
import { regionAttribute } from './fieldBindings.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { inheritedReference, isResourceContainer, visualAncestors, visualDescendants } from './resourceHierarchy.ts';
import { layoutSelection, type Alignment } from './selectionGeometry.ts';
import { drawSchemaText, schemaOf, schemaSize, tableIn } from './schemaDrawing.ts';
import { readSchema, schemaKind, writeSchema } from './schemaText.ts';
import { columnFromText, settleTables, type DbColumn } from './schema.ts';
import { shapeSize, type ShapeId } from './shapes.ts';
import type { Swimlanes } from './swimlanes.ts';
import { isSensitiveProperty } from './variables.ts';
import type { HostCloudRegionsPayload } from './webviewBridge.ts';
import { renameResource, resourceTitle } from './resourceNaming.ts';

export interface EditSetup {
	/** The element the request is about, called "this" in the edits. */
	readonly target?: string;
	readonly makeId: () => string;
	/** Finds a provider resource type; the catalogues must be loaded first (see `typesIn`). */
	readonly catalogue?: (type: string) => { readonly entry: CatalogueEntry; readonly provider: Provider } | undefined;
	readonly regions: (provider: Provider) => { readonly names: readonly string[]; readonly source?: HostCloudRegionsPayload };
	readonly schemas?: LiveSchemaMap; readonly hosted: boolean;
}
export interface EditLine { readonly text: string; /** Also changes what Terraform builds. */ readonly terraform?: true }
export interface EditResult { readonly architecture: Architecture; readonly lines: readonly EditLine[]; readonly problems: readonly string[]; /** Elements to select afterwards. */ readonly touched: readonly string[] }

export const editLimit = 60;
class Problem extends Error { }
const fail = (text: string): never => { throw new Problem(text); };

const paper: Readonly<Record<string, string>> = { yellow: '#fff0b5', green: '#d3f9d8', blue: '#d0ebff', purple: '#e5dbff', violet: '#e5dbff', orange: '#ffe3c4', pink: '#ffd6e7', red: '#ffd9d9', grey: '#e9ecef', gray: '#e9ecef', white: '#ffffff', black: '#1d2233', teal: '#c3fae8', cyan: '#c5f6fa' };
const ink: Readonly<Record<string, string>> = { yellow: '#e8a80c', green: '#2b8a3e', blue: '#1769c2', purple: '#6741e8', violet: '#6741e8', orange: '#e8590c', pink: '#d6409f', red: '#e03131', grey: '#6d7c90', gray: '#6d7c90', white: '#ffffff', black: '#1d2233', teal: '#0b7a75', cyan: '#0c8599' };
export function colourValue(value: string, use: 'fill' | 'line'): string | undefined {
	const text = value.trim().toLowerCase(); const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text);
	return /^#[0-9a-f]{6}$/.test(text) ? text : short ? '#' + short.slice(1).map(digit => digit + digit).join('') : (use === 'fill' ? paper : ink)[text.replace(/^(?:light|dark|pale|bright)[ -]/, '')];
}

const firstLine = (text: string) => text.trim().split('\n')[0].slice(0, 80);
export const drawingName = (item: BoardItem) => item.mind ? 'mind map node' : item.card ? 'documentation card' : item.kanban ? 'Kanban board' : item.table ? item.table.values ? 'list of values' : 'database table' : item.lanes ? 'swimlanes' : item.slide ? 'slide' : { note: 'sticky note', ink: 'pen stroke', icon: 'icon', frame: 'frame', text: 'text', shape: 'shape' }[item.kind];
/** What an element is called in a sentence. */
export function elementName(architecture: Architecture, id: string): string {
	const resource = architecture.resources.find(item => item.id === id); if (resource) { return resourceTitle(resource, architecture) || resourceIdentity(resource); }
	const item = architecture.items.find(entry => entry.id === id); return !item ? 'an element' : firstLine(item.text) || 'the ' + drawingName(item);
}
export function elementKind(architecture: Architecture, id: string): ElementKind {
	const resource = architecture.resources.find(item => item.id === id); if (resource) { return isResourceContainer(resource) ? 'container' : 'resource'; }
	const item = architecture.items.find(entry => entry.id === id);
	return !item ? 'design' : item.mind ? 'mind' : item.card ? 'card' : item.kanban ? 'board' : item.table ? 'table' : item.kind === 'frame' || item.kind === 'note' || item.kind === 'text' ? item.kind : 'shape';
}

/** The Terraform types that a list of edits adds, so that their catalogue and forms can be loaded first. */
export function typesIn(edits: readonly unknown[]): string[] {
	return [...new Set(edits.flatMap(edit => { const { do: id, type, cloud } = (edit ?? {}) as { do?: unknown; type?: unknown; cloud?: unknown }; if (id === 'make_real' && (cloud === 'azure' || cloud === 'aws' || cloud === 'gcp')) { return blockTypes(cloud); } return id === 'add_resource' && typeof type === 'string' && /^[a-z][a-z0-9_]{2,100}$/.test(type) ? [type] : []; }))];
}
export const providerOfType = (type: string): Provider | undefined => /^azure(?:rm|ad)_/.test(type) ? 'azure' : type.startsWith('aws_') ? 'aws' : type.startsWith('google_') ? 'gcp' : undefined;

type Values = Record<string, unknown>;
/** One edit at work: the design so far, and the names given to new elements. */
class Editor {
	architecture: Architecture; readonly names = new Map<string, string>(); readonly lines: EditLine[] = []; readonly touched = new Set<string>(); readonly setup: EditSetup;
	constructor(architecture: Architecture, setup: EditSetup) { this.architecture = architecture; this.setup = setup; }

	id(): string { return this.setup.makeId(); }
	name(id: string): string { return `“${elementName(this.architecture, id)}”`; }
	say(text: string, terraform = false): void { this.lines.push(terraform ? { text, terraform: true } : { text }); }
	/** Does one edit of the canvas; an edit that changes nothing is a problem. */
	edit(action: Edit, unchanged: string): void { const next = settleTables(this.architecture, editArchitecture(this.architecture, action)); if (next === this.architecture) { fail(unchanged); } this.architecture = next; }
	canvas(command: CanvasCommand, unchanged: string): void { this.edit({ type: 'canvas', command }, unchanged); }

	find(wanted: string): string {
		const text = wanted.trim().replace(/^["'“”‘’@]+|["'“”‘’]+$/g, ''); const lower = text.toLowerCase();
		if (/^(?:this|it|selected|target)$/.test(lower)) { return this.setup.target && this.elements().some(item => item.id === this.setup.target) ? this.setup.target : fail('No element is selected, so “this” is not known.'); }
		const named = this.names.get(lower); if (named) { return named; }
		const all = this.elements();
		const exact = all.filter(item => item.id === text || item.ref === text || item.ref.toLowerCase() === lower); if (exact.length === 1) { return exact[0].id; }
		const same = all.filter(item => item.names.some(name => name.toLowerCase() === lower)); if (same.length === 1) { return same[0].id; }
		if (same.length) { return fail(`More than one element is called “${text}”: ${same.slice(0, 4).map(item => item.ref).join(', ')}.`); }
		const near = all.filter(item => lower.length > 2 && (item.ref.toLowerCase().includes(lower) || item.names.some(name => name.toLowerCase().includes(lower)))).slice(0, 4);
		const labelOf = (item: { ref: string; names: string[] }) => item.names[0] && item.names[0] !== item.ref ? `${item.names[0]} (${item.ref})` : item.ref;
		return fail(`Nothing here is called “${text}”.${near.length ? ` The closest are ${near.map(labelOf).join(', ')}.` : ''}`);
	}
	private elements(): { id: string; ref: string; names: string[] }[] {
		return [...this.architecture.resources.map(item => ({ id: item.id, ref: resourceIdentity(item), names: [resourceTitle(item, this.architecture), item.label, item.name].filter((name): name is string => !!name) })), ...this.architecture.items.map(item => ({ id: item.id, ref: item.id, names: item.text.trim() ? [firstLine(item.text), item.text.trim()] : [] }))];
	}
	resource(id: string): Resource { return this.architecture.resources.find(item => item.id === id) ?? fail(`${this.name(id)} is a drawing, not a cloud resource.`); }
	item(id: string): BoardItem { return this.architecture.items.find(item => item.id === id) ?? fail(`${this.name(id)} is a cloud resource, so this cannot be done to it.`); }
	box(id: string) { return componentBoxes(this.architecture).find(box => box.id === id) ?? fail('That element is no longer there.'); }
	/** The drawn lines between two elements, whichever way they point. */
	linesBetween(from: string, to: string): DesignConnection[] {
		const found = this.architecture.connections.filter(line => { const ends = [endpointElementId(line.source), endpointElementId(line.target)]; return ends.includes(from) && ends.includes(to); });
		return found.length ? found : fail(`There is no drawn line between ${this.name(from)} and ${this.name(to)}.`);
	}
	/** A free place of this size beside an element, or clear of the whole design. */
	spot(size: { width: number; height: number }, near?: string, side: string = 'right', ignore: ReadonlySet<string> = new Set()): Position {
		const boxes = componentBoxes(this.architecture).filter(box => !ignore.has(box.id));
		if (!near) { if (!boxes.length) { return { x: 0, y: 0 }; } const all = componentBounds(this.architecture); return { x: Math.round(all.x + all.width + 80), y: Math.round(all.y) }; }
		const by = this.box(near); const gap = 60; const around = (box: typeof by) => box.x <= by.x && box.y <= by.y && box.x + box.width >= by.x + by.width && box.y + box.height >= by.y + by.height;
		const others = boxes.filter(box => box.id === near || !around(box)); const middleX = by.x + (by.width - size.width) / 2; const middleY = by.y + (by.height - size.height) / 2;
		const at = side === 'left' ? { x: by.x - gap - size.width, y: middleY } : side === 'above' ? { x: middleX, y: by.y - gap - size.height } : side === 'below' ? { x: middleX, y: by.y + by.height + gap } : { x: by.x + by.width + gap, y: middleY };
		for (let turn = 0; turn < 40; turn++) {
			const hit = others.find(box => box.x < at.x + size.width + 16 && box.x + box.width > at.x - 16 && box.y < at.y + size.height + 16 && box.y + box.height > at.y - 16); if (!hit) { break; }
			if (side === 'left') { at.x = hit.x - 24 - size.width; } else if (side === 'above') { at.y = hit.y - 24 - size.height; } else if (side === 'below') { at.y = hit.y + hit.height + 24; } else { at.x = hit.x + hit.width + 24; }
		}
		return { x: Math.round(at.x), y: Math.round(at.y) };
	}
	/** A free place in a container or frame. */
	spotIn(id: string, size: { width: number; height: number }, moving?: string): Position {
		const box = this.box(id); const within = new Set(moving ? [moving, ...visualDescendants(this.architecture, moving).map(item => item.id)] : []); const inside = componentBoxes(this.architecture).filter(other => other.id !== id && !within.has(other.id) && other.x >= box.x && other.y >= box.y && other.x < box.x + box.width && other.y < box.y + box.height);
		const across = Math.max(1, Math.floor((box.width - 60) / (size.width + 70)));
		for (let at = 0; at < 400; at++) {
			const x = Math.round(box.x + 40 + (at % across) * (size.width + 70)); const y = Math.round(box.y + 76 + Math.floor(at / across) * (size.height + 60));
			if (!inside.some(other => other.x < x + size.width + 20 && other.x + other.width > x - 20 && other.y < y + size.height + 20 && other.y + other.height > y - 20)) { return { x, y }; }
		}
		return { x: box.x + 40, y: box.y + 76 };
	}
	add(item: Omit<BoardItem, 'id' | 'positions' | 'members'>, given: Values): string {
		const id = this.id(); const at = this.spot(item, given.near as string | undefined, given.side as string | undefined);
		this.canvas({ kind: 'addItems', items: [{ ...item, id, positions: { visual: at, technical: at }, members: [] }] }, 'It could not be added.'); this.call(id, given.as, item.text); return id;
	}
	call(id: string, as: unknown, text?: string): void { for (const name of [as, text && firstLine(text)]) { if (typeof name === 'string' && name.trim() && !this.names.has(name.trim().toLowerCase())) { this.names.set(name.trim().toLowerCase(), id); } } this.touched.add(id); }
	/** Puts a ready drawing on the canvas. */
	place(drawing: Pick<Architecture, 'items' | 'connections'>, near?: string): void {
		const part: Architecture = { ...this.architecture, resources: [], variables: [], outputs: undefined, groups: [], layerOrder: undefined, dependencyStyles: undefined, views: undefined, ...drawing };
		const size = componentBounds(part); const corner = this.spot(size, near); const at = clearSpot(part, this.architecture, { x: corner.x + size.width / 2, y: corner.y + size.height / 2 });
		const { ids, command } = placeComponent(part, this.architecture, at, () => this.id()); this.canvas(command, 'The drawing could not be added.'); ids.forEach(id => this.touched.add(id));
	}
	mind(edit: MindCommand, unchanged: string): void { this.canvas({ kind: 'mind', edit }, unchanged); }
}

const list = (names: string[]) => names.length < 2 ? names[0] ?? '' : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
const plain = (value: string) => value.length > 80 ? value.slice(0, 77) + '…' : value;

/** Reads one input as its type, and says what is wrong with it. */
function readInput(editor: Editor, name: string, input: AbilityInput, value: unknown): unknown {
	if (value === undefined || value === null || value === '') { return input.optional ? undefined : fail(`“${name}” is missing.`); }
	const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
	switch (input.type) {
		case 'element': return editor.find(text ?? fail(`“${name}” must name one element.`));
		case 'elements': {
			const entries = Array.isArray(value) ? value : [value];
			if (entries.length === 1 && typeof entries[0] === 'string' && /^(?:all|everything|canvas|design|whole\s+(?:canvas|design))$/i.test(entries[0].trim())) {
				return ['*'];
			}
			const all = entries.map(entry => typeof entry === 'string' ? editor.find(entry) : fail(`“${name}” must name elements.`));
			return all.length ? [...new Set(all)] : fail(`“${name}” is empty.`);
		}
		case 'number': { const number = typeof value === 'number' ? value : Number((text ?? '').replace(/(?:px|°|deg)$/, '').trim() || NaN); return Number.isFinite(number) && Math.abs(number) <= 20_000 ? number : fail(`“${name}” must be a number.`); }
		case 'yes-no': return value === true || /^(?:true|yes|on)$/i.test(text ?? '') ? true : value === false || /^(?:false|no|off)$/i.test(text ?? '') ? false : fail(`“${name}” must be true or false.`);
		case 'choice': return input.choices!.find(choice => choice.toLowerCase() === (text ?? '').trim().toLowerCase()) ?? fail(`“${name}” cannot be “${plain(text ?? '')}”. It can be ${input.choices!.slice(0, 12).join(', ')}${input.choices!.length > 12 ? ' and others' : ''}.`);
		case 'colour': return text && colourValue(text, name === 'fill' ? 'fill' : 'line') ? text : fail(`“${plain(text ?? '')}” is not a colour that can be used here.`);
		default: return Array.isArray(value) && value.every(entry => typeof entry === 'string') ? value.join('\n') : text !== undefined && text.length <= docLimit ? text : fail(`“${name}” must be text of at most ${docLimit.toLocaleString('en')} characters.`);
	}
}

/** The place in a form that a Terraform argument name means, such as `size` or `os_disk.caching`. */
function settingTarget(resource: Resource, name: string): FieldTarget {
	const alias = Object.keys(resource.settings).find(key => key === name.trim() || fieldPath(key).join('.') === name.trim()); if (alias) { return { kind: 'setting', name: alias }; }
	const path = name.trim().split('.'); let blocks = resource.blocks; let block: Resource['blocks'][number] | undefined;
	for (const type of path.slice(0, -1)) { const found = blocks.filter(item => item.type === type); if (found.length !== 1) { return fail(found.length ? `There are ${found.length} “${type}” blocks, so it is not clear which one is meant.` : `It has no “${type}” block yet. Add it in its form first.`); } block = found[0]; blocks = block.blocks; }
	const last = path[path.length - 1]; if (block) { return { kind: 'block', blockId: block.id, name: last }; }
	return { kind: 'setting', name: last };
}

type Run = (editor: Editor, given: Values) => void;
const runs: Readonly<Record<string, Run>> = {
	rename(editor, { on, to }) {
		const id = on as string; const name = (to as string).trim() || fail('The new name is empty.'); const before = editor.name(id); const resource = editor.architecture.resources.find(item => item.id === id);
		if (resource) {
			if (resource.canvasLocked) { fail(`${before} is locked.`); }
			const renamed = renameResource(resource, name, editor.architecture); if ('problem' in renamed) { return fail(`${before} was not renamed. ${renamed.problem}`); }
			editor.edit({ type: 'update', id, patch: { ...renamed.patch, ...(resource.label ? { label: name } : {}) } }, `${before} already has that name.`); editor.say(`Rename ${before} to “${name}”. Clouds usually rebuild a resource when its name changes.`, true);
		} else {
			const item = editor.item(id); if (item.canvasLocked) { fail(`${before} is locked.`); }
			if (item.card) { editor.canvas({ kind: 'doc', id, title: name }, 'The title is the same.'); } else { editor.edit({ type: 'updateItem', id, patch: { text: name } }, `${before} already says that.`); }
			editor.say(`Change ${before} to “${plain(name)}”`);
		}
		editor.touched.add(id);
	},
	connect(editor, { from, to, label }) {
		const id = editor.id(); const ends = [from, to].map(end => elementEndpoint(end as string)); if ([from, to].some(end => editor.architecture.items.find(item => item.id === end)?.kind === 'frame')) { fail('A line cannot end on a frame. Connect something inside it.'); }
		editor.edit({ type: 'connectEndpoints', id, source: ends[0], target: ends[1], style: { endArrow: true } }, from === to ? 'An element cannot be connected to itself.' : `${editor.name(from as string)} and ${editor.name(to as string)} are already connected.`);
		if (label) { editor.edit({ type: 'updateConnection', id, patch: { label: (label as string).slice(0, 200) } }, 'The label could not be set.'); }
		editor.say(`Connect ${editor.name(from as string)} to ${editor.name(to as string)}${label ? `, labelled “${plain(label as string)}”` : ''}`); editor.touched.add(from as string);
	},
	disconnect(editor, { from, to }) {
		for (const line of editor.linesBetween(from as string, to as string)) { editor.edit({ type: 'deleteConnection', id: line.id }, 'That line comes from Terraform. Change the setting that makes it instead.'); }
		editor.say(`Remove the line between ${editor.name(from as string)} and ${editor.name(to as string)}`);
	},
	line(editor, given) {
		const from = given.from as string; const to = given.to as string; const colour = given.colour === undefined ? undefined : colourValue(given.colour as string, 'line'); const width = given.width as number | undefined;
		if (width !== undefined && (width < 1 || width > 8)) { fail('A line can be 1 to 8 wide.'); }
		const patch: Partial<DesignConnection> = { ...(given.route ? { routing: given.route as DesignConnection['routing'] } : {}), ...(given.pattern ? { pattern: given.pattern as DesignConnection['pattern'] } : {}), ...(colour ? { stroke: colour } : {}), ...(width ? { width } : {}), ...(given.label !== undefined ? { label: (given.label as string).slice(0, 200) } : {}), ...(given.startArrow !== undefined ? { startArrow: given.startArrow as boolean } : {}), ...(given.endArrow !== undefined ? { endArrow: given.endArrow as boolean } : {}), ...(given.head ? { endHead: given.head as DesignConnection['endHead'], endArrow: true } : {}), ...(given.hops !== undefined ? { jumps: given.hops as boolean } : {}) };
		if (!Object.keys(patch).length && !given.reverse) { fail('Nothing about the line was given to change.'); }
		for (const line of editor.linesBetween(from, to)) { if (Object.keys(patch).length) { editor.edit({ type: 'updateConnection', id: line.id, patch }, 'The line already looks like that.'); } if (given.reverse) { editor.edit({ type: 'reverseConnection', id: line.id }, 'That line cannot be turned round.'); } }
		const said = Object.entries(given).filter(([key, value]) => !['from', 'to'].includes(key) && value !== undefined).map(([key, value]) => typeof value === 'boolean' ? (value ? '' : 'no ') + ({ startArrow: 'arrow at the start', endArrow: 'arrow at the end', hops: 'hops', reverse: 'turned round' }[key] ?? key) : key === 'label' ? `label “${plain(value as string)}”` : `${key} ${value}`);
		editor.say(`Change the line between ${editor.name(from)} and ${editor.name(to)}: ${said.join(', ')}`);
	},
	move(editor, given) {
		const ids = given.on as string[]; const near = given.near as string | undefined; if (!near && !given.right && !given.down) { fail('How far to move was not given.'); } if (near && ids.includes(near)) { fail('An element cannot be put beside itself.'); }
		const boxes = ids.map(id => editor.box(id)); const x = Math.min(...boxes.map(box => box.x)); const y = Math.min(...boxes.map(box => box.y)); const size = { width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
		const along = new Set(ids.flatMap(id => [id, ...visualDescendants(editor.architecture, id).map(item => item.id), ...editor.architecture.items.find(item => item.id === id)?.members ?? []]));
		const at = near ? editor.spot(size, near, given.side as string | undefined, along) : { x: x + (given.right as number ?? 0), y: y + (given.down as number ?? 0) };
		editor.canvas({ kind: 'move', mode: 'visual', positions: Object.fromEntries(boxes.map(box => [box.id, { x: box.x + at.x - x, y: box.y + at.y - y }])) }, `${list(ids.map(id => editor.name(id)))} could not be moved. It may be locked.`);
		editor.say(near ? `Move ${list(ids.map(id => editor.name(id)))} beside ${editor.name(near)}` : `Move ${list(ids.map(id => editor.name(id)))}`); ids.forEach(id => editor.touched.add(id));
	},
	put_in(editor, given) {
		const id = given.on as string; const into = given.in as string | undefined; const name = editor.name(id); if (id === into) { fail('An element cannot be put inside itself.'); }
		const container = into && editor.architecture.resources.find(item => item.id === into); const frame = into && editor.architecture.items.find(item => item.id === into); const resource = editor.architecture.resources.find(item => item.id === id);
		if (container && !isResourceContainer(container)) { fail(`${editor.name(into!)} cannot hold other elements.`); } if (frame && frame.kind !== 'frame') { fail(`${editor.name(into!)} is not a frame.`); }
		if (!into && !(resource ? visualAncestors(editor.architecture, resource).length : editor.architecture.items.some(item => item.members.includes(id)))) { fail(`${name} is already on the open canvas.`); }
		const box = editor.box(id); const outside = resource && visualAncestors(editor.architecture, resource).at(-1)?.id; const at = into ? editor.spotIn(into, box, id) : outside ? editor.spot(box, outside) : undefined;
		if (resource && !frame) { editor.edit({ type: 'placeResource', id, visualParentId: into ?? null, mode: 'visual', positions: { [id]: at! } }, `${name} cannot go in ${into ? editor.name(into) : 'the open canvas'}. It may be locked, or the cloud does not allow it.`); }
		else if (at) { editor.canvas({ kind: 'move', mode: 'visual', positions: { [id]: at } }, `${name} could not be moved. It may be locked.`); }
		if (frame || !into) { editor.architecture = { ...editor.architecture, items: editor.architecture.items.map(item => item.kind === 'frame' && (item.members.includes(id) || item.id === into) ? { ...item, members: [...item.members.filter(member => member !== id), ...(item.id === into ? [id] : [])] } : item) }; }
		editor.say(into ? `Put ${name} in ${editor.name(into)}` : `Move ${name} out onto the canvas`, !!resource && !frame); editor.touched.add(id);
	},
	resize(editor, { on, width, height }) {
		const id = on as string; const box = editor.box(id); const position = { x: box.x, y: box.y }; const wide = Math.round(width as number); const high = Math.round(height as number ?? (box.height * wide / box.width)); const resource = editor.architecture.resources.find(item => item.id === id);
		if (editor.architecture.items.find(item => item.id === id)?.mind) { fail(`${editor.name(id)} is a mind map node, which is as big as its text. Change the text size instead.`); }
		if (!resource) { if (wide < 24 || high < 16 || wide > 10_000 || high > 10_000) { fail('That size is outside what the canvas allows.'); } editor.edit({ type: 'resizeItem', id, mode: 'visual', position, width: wide, height: high }, `${editor.name(id)} already has that size, or is locked.`); }
		else if (isResourceContainer(resource)) { editor.edit({ type: 'resizeContainer', id, position, width: wide, height: high }, `${editor.name(id)} cannot have that size. A container is at least 280 by 180, and may be locked.`); }
		else { editor.edit({ type: 'resizeResource', id, position, iconSize: wide }, `${editor.name(id)} cannot have that size. An icon is 24 to 160 wide.`); }
		editor.say(`Resize ${editor.name(id)} to ${wide}${resource && !isResourceContainer(resource) ? '' : ' by ' + high}`); editor.touched.add(id);
	},
	match_size(editor, { on, match }) { const ids = on as string[]; if (ids.length < 2) { fail('Matching a size needs two elements.'); } editor.canvas({ kind: 'resize', ids, mode: 'visual', match: match as 'size' }, 'They already have the same size.'); editor.say(`Give ${list(ids.map(id => editor.name(id)))} the same ${match}`); },
	rotate(editor, { on, angle }) { const ids = on as string[]; editor.canvas({ kind: 'rotate', ids, angle: angle as number }, 'It is already at that angle, or cannot be turned.'); editor.say(`Turn ${list(ids.map(id => editor.name(id)))} to ${angle}°`); },
	align(editor, { on, how }) {
		const ids = on as string[]; if (ids.length < 2) { fail('Lining up needs two elements.'); } const alignment = ({ centre: 'center', 'spread-across': 'horizontal', 'spread-down': 'vertical' } as Record<string, Alignment>)[how as string] ?? how as Alignment;
		editor.canvas({ kind: 'move', mode: 'visual', positions: layoutSelection(editor.architecture, ids, 'visual', alignment, Object.fromEntries(componentBoxes(editor.architecture).map(box => [box.id, box])), undefined) }, 'They are already lined up.');
		editor.say(`${(how as string).startsWith('spread') ? 'Spread out' : 'Line up'} ${list(ids.map(id => editor.name(id)))}${(how as string).startsWith('spread') ? '' : ` (${how})`}`); ids.forEach(id => editor.touched.add(id));
	},
	duplicate(editor, { on, as }) {
		const ids = on as string[]; const fragment = selectionFragment(editor.architecture, ids); const idMap = Object.fromEntries([...canvasElements(fragment), ...(fragment.groups ?? []), ...fragment.connections].map(item => [item.id, editor.id()])); const box = componentBounds(fragment); const drawings = !fragment.resources.length; const names = list(ids.map(id => editor.name(id)));
		editor.canvas({ kind: 'duplicate', fragment, idMap, offset: drawings ? Math.round(box.width) + 24 : 30, offsetY: drawings ? 0 : 30 }, 'It could not be copied.'); editor.call(idMap[ids[0]], as); ids.forEach(id => editor.touched.add(idMap[id])); editor.say(`Duplicate ${names}`, !drawings);
	},
	delete(editor, { on }) {
		const ids = on as string[]; const names = list(ids.map(id => editor.name(id))); const before = editor.architecture; editor.canvas({ kind: 'delete', ids }, `${names} could not be deleted. It may be locked.`);
		const kept = ids.filter(id => canvasElements(editor.architecture).some(item => item.id === id)); if (kept.length) { fail(`${list(kept.map(id => editor.name(id)))} is locked, or holds something that is.`); }
		const gone = canvasElements(before).length - canvasElements(editor.architecture).length - ids.length; const resources = before.resources.length - editor.architecture.resources.length;
		editor.say(`Delete ${names}${gone > 0 ? ` and ${gone} more inside or below it` : ''}`, resources > 0);
	},
	style(editor, given) {
		const ids = given.on as string[]; const patch: Partial<TextAppearance> = {};
		if (given.fill) { patch.fill = colourValue(given.fill as string, 'fill'); } if (given.border) { patch.strokeColor = colourValue(given.border as string, 'line'); } if (given.textColour) { patch.textColor = colourValue(given.textColour as string, 'line'); }
		if (given.borderWidth) { patch.strokeWidth = given.borderWidth as number; } if (given.borderPattern) { patch.strokeStyle = given.borderPattern as 'solid'; } if (given.textSize) { patch.fontSize = given.textSize as number; } if (given.font) { patch.fontFamily = given.font as 'sans'; } if (given.opacity !== undefined) { patch.opacity = given.opacity as number; }
		for (const key of ['bold', 'italic', 'underline'] as const) { if (given[key] !== undefined) { patch[key] = given[key] as boolean; } } if (given.textAlign) { patch.textAlign = given.textAlign as 'left'; } if (given.textPlace) { patch.verticalAlign = given.textPlace as 'top'; }
		if (!Object.keys(patch).length) { fail('No style was given.'); } const styled = editor.architecture.resources.filter(item => ids.includes(item.id));
		if (styled.some(item => !isResourceContainer(item))) { fail('Cloud resources keep their official look. Only drawings and container boxes can be styled.'); }
		if (styled.length && Object.keys(patch).some(key => key !== 'fill' && key !== 'strokeColor')) { fail('A container box only takes a fill and a border colour.'); }
		editor.canvas({ kind: 'style', ids, patch }, 'It already looks like that, is locked, or the value is out of range.');
		const words: Record<string, string> = { fill: 'fill', border: 'border', borderWidth: 'border width', borderPattern: 'border', textColour: 'text', textSize: 'text size', textAlign: 'text', textPlace: 'text at the', font: 'typeface', opacity: 'opacity' };
		editor.say(`Style ${list(ids.map(id => editor.name(id)))}: ${Object.entries(given).filter(([key, value]) => key !== 'on' && value !== undefined).map(([key, value]) => typeof value === 'boolean' ? (value ? '' : 'not ') + key : `${words[key] ?? key} ${value}`).join(', ')}`); ids.forEach(id => editor.touched.add(id));
	},
	change_shape(editor, { on, to }) {
		const ids = on as string[]; const name = list(ids.map(id => editor.name(id))); const kind = to === 'note' || to === 'text' ? to : 'shape'; editor.canvas({ kind: 'convertItem', ids, targetKind: kind, ...(kind === 'shape' ? { shape: to as ShapeId } : {}) }, `${name} is already that, or cannot be changed into it.`); editor.say(`Turn ${name} into a ${kind === 'note' ? 'sticky note' : to}`); ids.forEach(id => editor.touched.add(id));
	},
	layer(editor, { on, to }) { const ids = on as string[]; editor.canvas({ kind: 'arrange', ids, direction: to as 'front' }, 'It is already there.'); editor.say(`${to === 'front' || to === 'forward' ? 'Bring' : 'Send'} ${list(ids.map(id => editor.name(id)))} ${to === 'front' ? 'to the front' : to === 'back' ? 'to the back' : to}`); },
	group(editor, { on, together }) { const ids = on as string[]; if (together && ids.length < 2) { fail('A group needs two elements.'); } editor.canvas(together ? { kind: 'group', ids, id: editor.id() } : { kind: 'ungroup', ids }, together ? 'They could not be grouped.' : 'It is not in a group.'); editor.say(`${together ? 'Group' : 'Ungroup'} ${list(ids.map(id => editor.name(id)))}`); },
	lock(editor, { on, locked }) { const ids = on as string[]; editor.canvas({ kind: 'lock', ids, locked: locked as boolean }, `It is already ${locked ? 'locked' : 'unlocked'}.`); editor.say(`${locked ? 'Lock' : 'Unlock'} ${list(ids.map(id => editor.name(id)))}`); },
	tag(editor, { on, tag, remove }) { const ids = on as string[]; const label = normaliseTagLabel(tag as string) || fail('The tag is empty.'); editor.canvas({ kind: 'tag', ids, tag: resolveTag(editor.architecture.items, label), on: !remove }, remove ? 'It does not have that tag.' : 'Only sticky notes take tags, and this one may have it already.'); editor.say(`${remove ? 'Take the tag' : 'Add the tag'} “${label}” ${remove ? 'off' : 'to'} ${list(ids.map(id => editor.name(id)))}`); },
	box_or_icon(editor, { on, icon }) { const ids = on as string[]; editor.canvas({ kind: 'containerStyle', ids, icon: icon as boolean }, 'It is already shown like that, or is not a container.'); editor.say(`Show ${list(ids.map(id => editor.name(id)))} as ${icon ? 'an icon only' : 'a box'}`); },
	add_shape(editor, given) { const shape = given.shape as ShapeId; const text = given.text as string ?? ''; editor.add({ kind: 'shape', shape, text, ...shapeSize(shape) }, given); editor.say(`Add a ${shape.replace(/-/g, ' ')}${text ? ` saying “${plain(text)}”` : ''}${given.near ? ` beside ${editor.name(given.near as string)}` : ''}`); },
	insert_on_line(editor, { from, to, shape, text, as }) {
		const line = editor.linesBetween(from as string, to as string)[0]; const id = editor.id(); const at = { x: 0, y: 0 };
		editor.canvas({ kind: 'insertOnLine', connectionId: line.id, newConnectionId: editor.id(), item: { id, kind: 'shape', shape: shape as ShapeId, text: text as string ?? '', ...shapeSize(shape as ShapeId), positions: { visual: at, technical: at }, members: [] } }, 'That line comes from Terraform, so nothing can be put on it.'); editor.call(id, as, text as string | undefined); editor.say(`Put a ${shape}${text ? ` saying “${plain(text as string)}”` : ''} between ${editor.name(from as string)} and ${editor.name(to as string)}`);
	},
	add_note(editor, given) { const text = given.text as string; editor.add({ kind: 'note', text, width: 220, height: 140, ...(given.fill ? { fill: colourValue(given.fill as string, 'fill') } : {}) }, given); editor.say(`Add a sticky note: “${plain(text)}”`); },
	add_text(editor, given) { const text = given.text as string; editor.add({ kind: 'text', text, width: Math.min(420, Math.max(120, Math.max(...text.split('\n').map(line => line.length)) * 9 + 24)), height: Math.max(40, text.split('\n').length * 26 + 14) }, given); editor.say(`Add the text “${plain(text)}”`); },
	add_frame(editor, { around, title, as }) { const ids = around as string[]; const id = editor.id(); editor.canvas({ kind: 'frameSelection', ids, id, mode: 'visual', label: title as string }, 'A frame could not be drawn around that. It may be locked, or a frame already.'); editor.call(id, as, title as string); editor.say(`Draw the frame “${plain(title as string)}” around ${list(ids.map(entry => editor.name(entry)))}`); },
	fit_frame(editor, { on }) { editor.canvas({ kind: 'fitFrame', id: on as string, mode: 'visual' }, 'It already fits, is empty, or is not a frame.'); editor.say(`Fit ${editor.name(on as string)} to what is in it`); },
	slide(editor, { on, slide }) { const ids = on as string[]; editor.canvas({ kind: 'slide', ids, on: slide as boolean }, slide ? 'It is already a slide, or is not a frame.' : 'It is not a slide.'); editor.say(slide ? `Make ${list(ids.map(id => editor.name(id)))} a slide` : `Make ${list(ids.map(id => editor.name(id)))} an ordinary frame`); },
	add_lanes(editor, given) {
		const titles = (given.titles as string).split(/[,\n]/).map(title => title.trim().slice(0, 80)).filter(Boolean).slice(0, 12); if (!titles.length) { fail('The lane titles are missing.'); } const rows = given.direction === 'rows'; const size = rows ? 160 : 240;
		const lanes: Swimlanes = { direction: given.direction as 'rows', lanes: titles.map(title => ({ title, size })) }; editor.add({ kind: 'frame', text: 'Swimlanes', lanes, width: rows ? 860 : size * titles.length, height: rows ? size * titles.length : 520 }, given); editor.say(`Add swimlanes: ${list(titles)}`);
	},
	edit_lane(editor, { on, lane, change, title, size }) {
		const id = on as string; const item = editor.item(id); const lanes = item.lanes ?? fail(`${editor.name(id)} has no swimlanes.`); const at = (lane as number ?? 0) - 1; if (change !== 'add' && !lanes.lanes[at]) { fail(`There is no lane ${lane ?? ''}.`); } const name = change === 'add' ? '' : `“${lanes.lanes[at].title}”`;
		editor.canvas({ kind: 'lanes', id, edit: change === 'add' ? { op: 'add' } : change === 'remove' ? { op: 'remove', at } : change === 'rename' ? { op: 'title', at, title: title as string ?? fail('The new title is missing.') } : change === 'resize' ? { op: 'size', at, size: size as number ?? fail('The new size is missing.') } : { op: 'move', at, by: change === 'earlier' ? -1 : 1 } }, 'The lanes could not be changed like that.');
		if (change === 'add' && title) { editor.canvas({ kind: 'lanes', id, edit: { op: 'title', at: lanes.lanes.length, title: title as string } }, 'The new lane could not be named.'); }
		editor.say(change === 'add' ? `Add a lane${title ? ` “${title}”` : ''}` : change === 'rename' ? `Rename the lane ${name} to “${title}”` : change === 'remove' ? `Remove the lane ${name}` : change === 'resize' ? `Resize the lane ${name}` : `Move the lane ${name} ${change}`);
	},
	add_board(editor, given) {
		const titles = (given.columns as string ?? 'To do, Doing, Done').split(/[,\n]/).map(title => title.trim()).filter(Boolean); if (!titles.length) { fail('The column titles are missing.'); } let kanban = newKanban(titles, () => editor.id());
		const cards = (given.cards as string ?? '').split('\n').map(card => card.trim()).filter(Boolean).map((title): KanbanCard => ({ id: editor.id(), column: kanban.columns[0].id, title })); kanban = { ...kanban, cards };
		const { id: _id, positions: _positions, members: _members, ...item } = kanbanItem(given.title as string ?? 'Kanban board', kanban, '', { x: 0, y: 0 }); editor.add(item, given); editor.say(`Add the Kanban board “${plain(item.text)}” with the columns ${list(kanban.columns.map(column => column.title))}${cards.length ? ` and ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}` : ''}`);
	},
	edit_board(editor, { on, change, card, column, to, note, owner, due, about, tags, limit }) {
		const id = on as string; const kanban = editor.item(id).kanban ?? fail(`${editor.name(id)} is not a Kanban board.`); const same = (a: string, b: unknown) => a.trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
		const columnCalled = (name: unknown) => kanban.columns.find(entry => same(entry.title, name)) ?? fail(`There is no column “${plain(String(name ?? ''))}”. The columns are ${list(kanban.columns.map(entry => entry.title))}.`);
		const cardCalled = () => kanban.cards.find(entry => same(entry.title, card)) ?? fail(`There is no card “${plain(String(card ?? ''))}”.`);
		if (due !== undefined && (!/^\d{4}-\d\d-\d\d$/.test(due as string) || Number.isNaN(Date.parse(due as string)))) { fail('The due date must be written as 2026-01-31.'); }
		const refOf = (element: string) => { const resource = editor.architecture.resources.find(item => item.id === element); return resource ? resourceIdentity(resource) : element; };
		const more = { ...(note !== undefined ? { note: note as string } : {}), ...(owner !== undefined ? { owner: owner as string } : {}), ...(due !== undefined ? { due: due as string } : {}), ...(about !== undefined ? { about: refOf(about as string) } : {}), ...(tags !== undefined ? { tags: tagLabels(tags as string).map(label => resolveTag(editor.architecture.items, label)) } : {}) };
		const run = (edit: KanbanEdit) => editor.canvas({ kind: 'kanban', id, edit }, 'The board already looks like that, or is locked.');
		switch (change) {
			case 'add card': { const into = column ? columnCalled(column) : kanban.columns[0]; run({ op: 'add', card: { id: editor.id(), column: into.id, title: card as string ?? fail('The title of the card is missing.'), ...more } }); editor.say(`Add the card “${plain(card as string)}” to ${into.title}`); break; }
			case 'move card': { const moved = cardCalled(); const into = columnCalled(column); run({ op: 'move', id: moved.id, column: into.id }); editor.say(`Move the card “${plain(moved.title)}” to ${into.title}`); break; }
			case 'change card': { const changed = cardCalled(); run({ op: 'card', id: changed.id, patch: { ...more, ...(to ? { title: to as string } : {}) } }); editor.say(`Change the card “${plain(changed.title)}”`); break; }
			case 'delete card': { const gone = cardCalled(); run({ op: 'remove', id: gone.id }); editor.say(`Delete the card “${plain(gone.title)}”`); break; }
			case 'add column': { const title = column as string ?? fail('The title of the column is missing.'); const next = nextColumn(kanban, title, editor.id()); run({ op: 'addColumn', column: { ...next, ...(limit ? { limit: limit as number } : {}) } }); editor.say(`Add the column “${plain(title)}”`); break; }
			case 'change column': { const changed = columnCalled(column); run({ op: 'column', id: changed.id, patch: { ...(to ? { title: to as string } : {}), ...(limit !== undefined ? { limit: limit as number } : {}) } }); editor.say(`Change the column “${plain(changed.title)}”`); break; }
			case 'delete column': { const gone = columnCalled(column); run({ op: 'removeColumn', id: gone.id }); editor.say(`Delete the column “${plain(gone.title)}”${cardsIn(kanban, gone.id).length ? '; its cards go to the column beside it' : ''}`); break; }
		}
	},
	add_diagram(editor, { mermaid, near }) { const text = mermaid as string; let drawing; try { drawing = drawSchemaText(text, { x: 0, y: 0 }, () => editor.id())?.drawing ?? (isMermaid(text) ? diagramFromMermaid(text, { x: 0, y: 0 }, () => editor.id()) : undefined); } catch { drawing = undefined; } editor.place(drawing ?? fail('The Mermaid text could not be read. It must be a flowchart, a mindmap, a kanban or an erDiagram.'), near as string | undefined); editor.say(`Draw a diagram with ${drawing!.items.length} parts`); },
	write_schema(editor, { schema, near }) {
		const text = schema as string; const first = readSchema(text) ?? fail('No tables could be read. Write DBML, or SQL with CREATE TABLE.'); const all = editor.architecture.items.filter(item => item.table); const named = new Set(first.schema.tables.map(table => table.name.toLowerCase()));
		// The tables that are left out are read along with the text, so that it can point at them.
		const drawn = schemaOf(editor.architecture); const rest = { tables: drawn.tables.filter(table => !named.has(table.name.toLowerCase())), relations: drawn.relations.filter(relation => !named.has(relation.from.toLowerCase())), groups: [] }; const kind = schemaKind(text);
		const reading = rest.tables.length ? readSchema(kind === 'mermaid' ? text + '\n' + writeSchema(rest, 'mermaid').replace(/^\s*erDiagram/, '') : writeSchema(rest, kind === 'dbml' ? 'dbml' : 'postgres') + '\n' + text) ?? first : first; if (reading.notes.length) { fail(reading.notes[0]); }
		const fresh = reading.schema.tables.length - reading.schema.tables.filter(table => all.some(item => item.text.trim().toLowerCase() === table.name.toLowerCase())).length; const spot = editor.spot({ width: 700, height: 420 }, near as string | undefined); const before = new Set(editor.architecture.items.map(item => item.id));
		editor.canvas({ kind: 'schema', schema: reading.schema, only: all.map(item => item.id), seed: editor.id(), at: { x: spot.x + 350, y: spot.y + 210 }, ...(kind === 'dbml' ? {} : { loose: true }) }, 'The tables already look like that, or are locked.');
		for (const item of editor.architecture.items) { if (item.table && (!before.has(item.id) || named.has(item.text.trim().toLowerCase()))) { editor.touched.add(item.id); } }
		const changed = first.schema.tables.length - fresh; editor.say([fresh ? `Draw ${schemaSize(fresh, 0)}: ${list(first.schema.tables.filter(table => !drawn.tables.some(entry => entry.name.toLowerCase() === table.name.toLowerCase())).map(table => table.name).slice(0, 12))}` : '', changed > 0 ? `${fresh ? 'change' : 'Change'} ${schemaSize(changed, 0)}` : ''].filter(Boolean).join(' and '));
	},
	edit_table(editor, { on, change, column, to, type, rules, default: normal, note, points_at, on_delete, colour }) {
		const id = on as string; const table = editor.item(id).table ?? fail(`${editor.name(id)} is not a database table.`); const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
		if (change === 'change table') { editor.canvas({ kind: 'table', id, edit: { op: 'table', patch: { ...(note !== undefined ? { note: note as string } : {}), ...(colour ? { colour: colourValue(colour as string, 'line') } : {}) } } }, 'The table already looks like that, or is locked.'); editor.say(`Change the table ${editor.name(id)}`); return; }
		const name = column as string ?? fail('The name of the column is missing.'); const known = table.columns.find(entry => same(entry.name, name)); if (change === 'add column' ? known : !known) { fail(known ? `${editor.name(id)} already has a column “${plain(name)}”.` : `There is no column “${plain(name)}”. The columns are ${list(table.columns.map(entry => entry.name))}.`); }
		if (change === 'delete column') { editor.canvas({ kind: 'table', id, edit: { op: 'remove', id: known!.id } }, 'The column could not be deleted.'); editor.say(`Delete the column “${plain(name)}” of ${editor.name(id)}`); return; }
		const said = rules === undefined ? {} : { pk: /primary|\bpk\b/i.test(rules as string), required: /not null|required/i.test(rules as string), unique: /unique/i.test(rules as string), auto: /auto|increment|identity/i.test(rules as string) };
		const patch = { ...said, ...(type !== undefined ? { type: type as string } : {}), ...(normal !== undefined ? { default: normal as string } : {}), ...(note !== undefined ? { note: note as string } : {}), ...(to ? { name: to as string } : {}) }; const key = known?.id ?? editor.id(); const others = points_at !== undefined || on_delete !== undefined;
		if (!known) { const made: DbColumn = columnFromText(name, key) ?? fail('The name of the column is missing.'); editor.canvas({ kind: 'table', id, edit: { op: 'add', columns: [{ ...made, name, ...patch } as DbColumn] } }, 'The column could not be added.'); editor.say(`Add the column “${plain(name)}” to ${editor.name(id)}`); }
		else if (Object.keys(patch).length || !others) { editor.canvas({ kind: 'table', id, edit: { op: 'column', id: key, patch } }, 'The column already looks like that, or the table is locked.'); editor.say(`Change the column “${plain(name)}” of ${editor.name(id)}`); }
		const line = () => editor.architecture.connections.find(entry => entry.relation?.from.includes(key) && endpointElementId(entry.source) === id);
		if (points_at !== undefined) {
			const now = line(); if (/^(?:nothing|none|)$/i.test((points_at as string).trim())) { if (now) { editor.edit({ type: 'deleteConnection', id: now.id }, 'The relation could not be removed.'); editor.say(`“${plain(name)}” no longer points at another table`); } }
			else { const end = tableIn(editor.architecture, points_at as string) ?? fail(`There is no “${plain(points_at as string)}”. Write a table and a column, as customers.id.`); editor.canvas({ kind: 'relate', id: editor.id(), from: { table: id, column: key }, to: end, ...(now ? { instead: now.id } : {}) }, 'These columns are related already, or cannot be.'); editor.say(`“${plain(name)}” points at ${plain(points_at as string)}`); }
		}
		if (on_delete !== undefined) { const now = line() ?? fail(`“${plain(name)}” does not point at another table.`); editor.canvas({ kind: 'relation', id: now.id, patch: { onDelete: on_delete as 'cascade' } }, 'That is already the rule.'); editor.say(`When that row is deleted: ${on_delete}`); }
	},
	lay_out(editor, { on }) {
		const raw = on as string[] | undefined;
		const whole = !raw || (raw.length === 1 && raw[0] === '*');
		const ids = whole
			? editor.architecture.resources.filter(resource => visualAncestors(editor.architecture, resource).length === 0).map(resource => resource.id)
			: raw;
		if (!ids.length) { fail('There are no resources on the canvas to lay out.'); }
		const names = whole ? 'the whole canvas' : list(ids.map(id => editor.name(id)));
		for (const id of ids) { editor.resource(id); }
		const before = new Map(editor.architecture.resources.map(r => [r.id, `${r.positions.visual.x},${r.positions.visual.y},${r.visualParentId ?? ''},${r.containerSize?.width ?? ''},${r.containerSize?.height ?? ''}`]));
		editor.canvas({ kind: 'layOut', ids }, `${names} already ${!whole && ids.length > 1 ? 'stand' : 'stands'} like that, or something in it is locked.`);
		for (const r of editor.architecture.resources) {
			const after = `${r.positions.visual.x},${r.positions.visual.y},${r.visualParentId ?? ''},${r.containerSize?.width ?? ''},${r.containerSize?.height ?? ''}`;
			if (before.get(r.id) !== after) { editor.touched.add(r.id); }
		}
		editor.say(`Lay out ${names} by what uses what`);
	},
	tidy_tables(editor, { on }) { const ids = on as string[] | undefined ?? editor.architecture.items.filter(item => item.table).map(item => item.id); editor.canvas({ kind: 'tidyTables', ids }, 'There are no two tables that need it.'); editor.say(`Lay out ${schemaSize(ids.length, 0)} by their relations`); },
	draw_design(editor, { what, near }) {
		const drawing = designDrawing(what as DesignDrawing, editor.architecture, () => editor.id()) ?? fail('The design has no resources yet.'); const count = editor.architecture.resources.length; editor.place(drawing, near as string | undefined);
		editor.say(`Draw a ${what} of the design with ${count} ${count === 1 ? 'resource' : 'resources'}${drawing.left ? `; the last ${drawing.left} did not fit` : ''}`);
	},
	add_pattern(editor, { pattern, near }) { const drawing = patternDrawing(pattern as string, () => editor.id()) ?? diagramDrawing(pattern as string, () => editor.id()) ?? fail('There is no such template.'); editor.place(drawing, near as string | undefined); editor.say(`Add the template “${drawing.items[0].text}”`); },
	add_block(editor, given) { const id = given.block as BlockId; const { id: _id, positions: _positions, members: _members, ...item } = blockItem(id, '', { x: 0, y: 0 }, given.name as string | undefined); editor.add(item, given); editor.say(`Add a ${blocks[id].label.toLowerCase()} block “${plain(item.text)}”`); },
	make_real(editor, { on, cloud }) {
		const provider = cloud as Provider; const ids = on as string[]; if (!blocksIn(editor.architecture, ids).length) { fail(`${editor.name(ids[0])} is not a cloud-neutral block.`); }
		const { resources, left } = realBlocks(editor.architecture, ids, provider, { hosted: editor.setup.hosted, regions: editor.setup.regions(provider).source, schemas: editor.setup.schemas, entry: type => editor.setup.catalogue?.(type)?.entry }); if (!resources.length) { fail(`These blocks could not be made real: ${list(left)}.`); }
		editor.edit({ type: 'makeReal', resources }, 'The blocks could not be made real.'); resources.forEach(item => editor.touched.add(item.id)); editor.say(`Make ${list(resources.map(item => editor.name(item.id)))} real in ${providerNames[provider]}. Check the settings before you deploy.${left.length ? ` Left as blocks: ${list(left)}.` : ''}`, true);
	},
	add_resource(editor, given) {
		const type = (given.type as string).trim(); const found = editor.setup.catalogue?.(type) ?? fail(`“${plain(type)}” is not a resource type in the catalogue.`); const into = given.in as string | undefined; const name = (given.name as string).trim();
		if (!name || name.length > 128 || /[\n"\\]|[$%]\{/.test(name)) { fail(`“${plain(name)}” cannot be the name of a resource.`); } if (into && !isResourceContainer(editor.resource(into))) { fail(`${editor.name(into)} cannot hold other resources.`); }
		const size = { width: 72, height: 96 }; const id = editor.id(); const near = given.near as string | undefined; const resource = catalogueResource(editor.architecture, { id, entry: found.entry, provider: found.provider, position: into ? editor.spotIn(into, size) : editor.spot(size, near, given.side as string | undefined), parentId: into, name, hosted: editor.setup.hosted, regions: editor.setup.regions(found.provider).source, schemas: editor.setup.schemas });
		if ('problem' in resource) { return fail(resource.problem); }
		editor.edit({ type: 'add', resource }, 'It could not be added.'); editor.call(id, given.as, name); editor.say(`Add ${found.entry.label} “${name}”${into ? ` in ${editor.name(into)}` : ''}. Check its form before you deploy.`, true);
	},
	set(editor, { on, setting, value }) {
		const id = on as string; const resource = editor.resource(id); const name = (setting as string).trim(); let text = value as string; if (resource.canvasLocked) { fail(`${editor.name(id)} is locked.`); }
		if (name === 'name') { runs.rename(editor, { on, to: text }); return; } if (name === 'location' || name === 'region') { runs.region(editor, { on: [id], region: text }); return; }
		const secret = () => fail(`“${name}” is a secret. Set it in the form, with a variable.`); if (isSensitiveProperty(name.split('.').at(-1)!)) { secret(); }
		const target = settingTarget(resource, name); const top = target.kind === 'setting' ? editableFields(resource, editor.setup.schemas).find(field => field.name === target.name || field.name === name) : undefined; const field = top ?? fieldDefinition(resource, target, editor.setup.schemas) ?? fail(`${editor.name(id)} has no setting called “${plain(name)}”.`);
		if (field.sensitive) { secret(); } if (field.readOnly) { fail(`“${name}” is set by the cloud and cannot be changed.`); }
		if (resource.fieldBindings?.[bindingKey(target)]) { fail(`“${name}” comes from a variable. Change the variable instead.`); } if (resource.resourceRefs?.[bindingKey(target)]) { fail(`“${name}” points at another resource. Use “refer” to change it.`); }
		if (inheritedReference(editor.architecture, resource, name.split('.'))) { fail(`“${name}” comes from the container it is in. Move it to another container instead.`); }
		if (!['string', 'number', 'bool'].includes(field.type)) { fail(`“${name}” is a list or a block. Change it in the form.`); } if (/[$%]\{/.test(text) || text.length > 4_000) { fail(`The value for “${name}” must be a plain value, not an expression.`); }
		if (field.type === 'number' && (!text.trim() || !Number.isFinite(Number(text)))) { fail(`“${name}” must be a number.`); } if (field.type === 'bool' && !/^(?:true|false)$/.test(text)) { fail(`“${name}” must be true or false.`); }
		if (field.options?.length && !listed(text, field.options, field.anyCase)) { fail(`“${name}” cannot be “${plain(text)}”. It can be ${field.options.slice(0, 12).join(', ')}${field.options.length > 12 ? ' and others' : ''}.`); }
		const write = (blocks: Resource['blocks']): Resource['blocks'] => blocks.map(block => target.kind === 'block' && block.id === target.blockId ? { ...block, values: { ...block.values, [target.name]: text } } : { ...block, blocks: write(block.blocks) });
		const before = target.kind === 'setting' ? resource.settings[target.name] : undefined; if (field.type === 'bool' && (before === 'Enabled' || before === 'Disabled')) { text = text === 'true' ? 'Enabled' : 'Disabled'; } if (before === text) { fail(`“${name}” is already ${plain(text)}.`); }
		editor.edit({ type: 'update', id, patch: target.kind === 'setting' ? { settings: { ...resource.settings, [target.name]: text } } : { blocks: write(resource.blocks) } }, `“${name}” is already ${plain(text)}.`);
		editor.say(`Set ${name} of ${editor.name(id)} to “${plain(text)}”${before ? ` (it was “${plain(before)}”)` : ''}`, true); editor.touched.add(id);
	},
	region(editor, { on, region }) {
		const ids = on as string[]; for (const id of ids) {
			const resource = editor.resource(id); const { names } = editor.setup.regions(resource.provider); const listed = listedRegion(region as string, names); if (names.length && !names.includes(listed)) { fail(`“${plain(region as string)}” is not a region of this cloud.`); } if (resource.canvasLocked) { fail(`${editor.name(id)} is locked.`); }
			if (!resource.region && !regionAttribute(resource)) { fail(`${editor.name(id)} has no region.`); } if (resource.fieldBindings?.[bindingKey({ kind: 'region' })]) { fail(`The region of ${editor.name(id)} comes from a variable. Change the variable instead.`); }
			editor.edit({ type: 'update', id, patch: regionPatch(resource.settings, regionAttribute(resource), listed) }, `${editor.name(id)} is already in ${listed}.`); editor.say(`Move ${editor.name(id)} to the region ${listed}. Clouds usually rebuild a resource when its region changes.`, true); editor.touched.add(id);
		}
	},
	refer(editor, { on, setting, to, value }) {
		const id = on as string; const resource = editor.resource(id); const source = editor.resource(to as string); const name = (setting as string).trim(); const target = settingTarget(resource, name); const field = fieldDefinition(resource, target, editor.setup.schemas) ?? fail(`${editor.name(id)} has no setting called “${plain(name)}”.`);
		const choices = eligibleReferenceTargets(editor.architecture, resource, field, editor.setup.schemas).filter(item => item.resource.id === source.id); const wanted = choices.find(item => item.attribute === (value ?? 'id')) ?? (value ? undefined : choices[0]); if (!wanted) { return fail(`“${name}” cannot use ${editor.name(source.id)}${value ? ` with “${plain(value as string)}”` : ''}.`); }
		const held = field.type === 'list' ? resource.resourceRefs?.[bindingKey(target)]?.refs ?? [] : []; editor.edit({ type: 'bindResourceRef', id, target, refs: [...held.filter(entry => entry.resourceId !== source.id), { resourceId: source.id, attribute: wanted.attribute }] }, `“${name}” already uses ${editor.name(source.id)}, or cannot.`);
		editor.say(`Set ${name} of ${editor.name(id)} to ${editor.name(source.id)}, as a Terraform reference`, true); editor.touched.add(id);
	},
	write_page(editor, { on, kind, markdown, add }) {
		const id = on as string; const before = canvasElements(editor.architecture).find(item => item.id === id)?.doc; const body = (add && before?.body ? before.body.trimEnd() + '\n\n' : '') + (markdown as string); if (body.length > docLimit) { fail('The page would be too long.'); }
		editor.canvas({ kind: 'doc', id, doc: { kind: kind as DocKind ?? before?.kind ?? 'note', body } }, 'The page could not be written.'); editor.say(`${add && before?.body ? 'Add to' : before?.body ? 'Replace' : 'Write'} the page of ${editor.name(id)}`); editor.touched.add(id);
	},
	add_card(editor, given) {
		const file = given.file as string | undefined; if (file !== undefined && !canvasFile(file)) { fail('“file” must be a Markdown file of the project, such as docs/runbooks/Restore.md.'); }
		// The canvas asks for the text of the file as soon as the card is there.
		const card = docCard(given.kind as DocKind, '', { x: 0, y: 0 }, given.title as string, file === undefined ? given.markdown as string | undefined : '', file); editor.add({ kind: 'shape', shape: 'rectangle', card: true, doc: card.doc, text: card.text, width: card.width, height: card.height }, given); editor.say(`Add the documentation card “${plain(card.text)}”`);
	},
	add_branch(editor, { on, items }) { const lines = outlineFromText(items as string, () => editor.id(), 100); editor.mind({ op: 'outline', to: on as string, lines }, `${editor.name(on as string)} is not part of a mind map.`); lines.forEach(line => editor.call(line.id, line.text)); editor.say(`Add ${lines.length === 1 ? `“${plain(lines[0].text)}”` : lines.length + ' nodes'} below ${editor.name(on as string)}`); },
	mind_move(editor, { on, to }) { const id = on as string; const name = editor.name(id); if (to) { editor.mind({ op: 'reparent', ids: [id], to: to as string }, `${name} cannot hang from that.`); editor.say(`Move the branch ${name} below ${editor.name(to as string)}`); } else { const box = componentBounds(editor.architecture); editor.mind({ op: 'detach', id, position: { x: box.x, y: box.y + box.height + 80 } }, `${name} is not a branch.`); editor.say(`Break ${name} off as a map of its own`); } },
	mind_layout(editor, { on, layout, line, thickness, shape, colourful, tidy, fold }) {
		const id = on as string; const name = editor.name(id); if ([layout, line, thickness, shape, colourful, tidy, fold].every(value => value === undefined)) { fail('Nothing about the mind map was given to change.'); } const same = `The map with ${name} is already like that.`;
		if (layout || line || colourful !== undefined) { editor.mind({ op: 'map', id, ...(layout ? { layout: layout as MindLayout } : {}), ...(line ? { line: line as MindLine } : {}), ...(colourful !== undefined ? { colours: colourful ? 'colourful' : 'plain' } : {}) }, same); }
		if (thickness !== undefined) { editor.mind({ op: 'weight', ids: [id], width: thickness as number }, same); }
		if (shape) { editor.mind({ op: 'shape', ids: [id], shape: shape as MindShape }, same); } if (fold !== undefined) { editor.mind({ op: 'collapse', id, on: fold as boolean }, same); } if (tidy) { editor.mind({ op: 'tidy', id }, same); } editor.say(`Change the mind map with ${name}`);
	}
};

/** Every ability has code behind it; checked when this file loads in the tests. */
export const missingAbilities = () => [...canvasAbilities.filter(item => !Object.hasOwn(runs, item.id)).map(item => item.id), ...Object.keys(runs).filter(id => !ability(id))];

export function applyEdits(architecture: Architecture, edits: readonly unknown[], setup: EditSetup): EditResult {
	const editor = new Editor(architecture, setup); const problems: string[] = [];
	for (const [index, raw] of edits.slice(0, editLimit).entries()) {
		const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Values : {}; const known = ability(given.do); const before = editor.architecture; const said = editor.lines.length;
		try {
			if (!known) { fail(`“${plain(String(given.do ?? ''))}” is not something the canvas can do.`); }
			if (known!.id === 'rename' && /^(?:the )?design$/i.test(String(given.on)) && typeof given.to === 'string' && given.to.trim()) { editor.edit({ type: 'renameArchitecture', name: given.to.trim().slice(0, 120) }, ''); editor.say(`Rename the design to “${given.to.trim()}”`); continue; }
			runs[known!.id](editor, Object.fromEntries(Object.entries(known!.input).map(([name, input]) => [name, readInput(editor, name, input, given[name])])));
		} catch (error) {
			if (!(error instanceof Problem)) { throw error; }
			// A half-done edit is taken back whole.
			editor.architecture = before; editor.lines.length = said; problems.push(`${edits.length > 1 ? `Edit ${index + 1}` : 'The edit'}${known ? ` (${known.label.toLowerCase()})` : ''}: ${error.message}`);
		}
	}
	if (edits.length > editLimit) { problems.push(`Only the first ${editLimit} edits were read.`); }
	const present = new Set(canvasElements(editor.architecture).map(item => item.id));
	return { architecture: editor.architecture, lines: editor.lines, problems, touched: [...editor.touched].filter(id => present.has(id)) };
}

