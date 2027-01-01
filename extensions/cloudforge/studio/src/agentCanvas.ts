/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What an agent in Agent Studio may do on the drawing while the person watches: look where everything stands, look up
// an edit, and carry edits out as one step. Terraform goes through the service's own live editing, with its checks.

import { boardProblems, type BoardProblem } from './boardQuality.ts';
import { canvasAbilities, describeAbility, findAbilities } from './canvasAbilities.ts';
import { applyEdits, drawingName, elementKind, elementName, type EditSetup } from './canvasEdits.ts';
import { componentBoxes } from './components.ts';
import { copiesOf } from './copies.ts';
import { endpointElementId } from './connectionEndpoints.ts';
import { boardText } from './kanban.ts';
import { relationText, schemaOf } from './schemaDrawing.ts';
import { toDbml } from './schemaText.ts';
import type { Architecture } from './model.ts';
import { visualAncestors } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import type { HostCanvasAgentMark } from './webviewBridge.ts';

export interface CanvasViewport { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly zoom: number }
export interface AgentCanvasCall { readonly agent: string; readonly request: { readonly op?: unknown; readonly words?: unknown; readonly note?: unknown; readonly edits?: unknown; /** Bring the result into view. */ readonly show?: unknown; /** Attach a live WebP canvas screenshot for multimodal vision inspection. */ readonly picture?: unknown } }
export interface AgentCanvasResult { readonly answer: Readonly<Record<string, unknown>>; /** The drawing afterwards, when something changed. */ readonly architecture?: Architecture; readonly note?: string; readonly touched?: readonly string[] }

/** What fits in an answer to an agent. */
const answerLimit = 48_000;
const text = (value: unknown, most: number) => typeof value === 'string' ? value.trim().slice(0, most) : '';

/** How agents name an element: a Terraform address, or the id of a drawing. */
export function agentRef(architecture: Architecture, id: string): string {
	const resource = architecture.resources.find(item => item.id === id); return resource ? resourceIdentity(resource) : id;
}

/** What is hard to read, in words, and the edit that usually puts it right. */
function told(architecture: Architecture, problem: BoardProblem): { readonly problem: string; readonly fix: string; readonly edit?: Readonly<Record<string, unknown>> } {
	const say = (id: string) => `“${elementName(architecture, id)}” (${agentRef(architecture, id)})`; const resource = architecture.resources.find(item => item.id === problem.id); const parent = resource && visualAncestors(architecture, resource)[0];
	const both = resource && architecture.resources.some(item => item.id === problem.with);
	const layOutEdit = (on: string | readonly string[]) => ({ do: 'lay_out', on });
	const nudgeEdit = { do: 'move', on: agentRef(architecture, problem.id), near: agentRef(architecture, problem.with), side: 'right' };
	switch (problem.kind) {
		case 'overlap': {
			const edit = both ? layOutEdit(parent ? agentRef(architecture, parent.id) : [agentRef(architecture, problem.id), agentRef(architecture, problem.with)]) : nudgeEdit;
			return { problem: `${say(problem.id)} lies on ${say(problem.with)}.`, fix: JSON.stringify(edit), edit };
		}
		case 'outside': {
			const edit = both ? layOutEdit(agentRef(architecture, problem.with)) : { do: 'fit_frame', on: agentRef(architecture, problem.with) };
			return { problem: `${say(problem.id)} sticks out of ${say(problem.with)}.`, fix: JSON.stringify(edit), edit };
		}
		case 'title': {
			const edit = layOutEdit(agentRef(architecture, problem.with));
			return { problem: `${say(problem.id)} covers the title of ${say(problem.with)}.`, fix: JSON.stringify(edit), edit };
		}
		case 'crossed': {
			const line = architecture.connections.find(item => item.id === problem.with); const from = line && endpointElementId(line.source); const to = line && endpointElementId(line.target);
			const edit = from && to ? { do: 'line', from: agentRef(architecture, from), to: agentRef(architecture, to), route: 'elbow' } : undefined;
			return { problem: `The line ${from && to ? `from ${say(from)} to ${say(to)} ` : ''}runs through ${say(problem.id)}.`, fix: edit ? `Move ${agentRef(architecture, problem.id)} out of the way, or ${JSON.stringify(edit)}` : 'Move it out of the way.', ...(edit ? { edit } : {}) };
		}
	}
}

/** The check that every answer carries, so that an agent sees what a person would see at once. */
function readable(architecture: Architecture, problems: readonly BoardProblem[], about = 'the drawing') {
	if (!problems.length) { return { hardToRead: 0, note: `Nothing in ${about} overlaps, sticks out of its box or lies under a line.` }; }
	const described = problems.slice(0, 8).map(problem => told(architecture, problem));
	const seen = new Set<string>();
	const suggestedEdits: Readonly<Record<string, unknown>>[] = [];
	// When several resource layout problems span multiple places, lead with one whole-canvas lay_out so the agent fixes everything in a single call.
	const resourceIds = new Set(architecture.resources.map(r => r.id));
	const multiResourceProblems = problems.filter(p => p.kind !== 'crossed' && resourceIds.has(p.id));
	const affectedParents = new Set(multiResourceProblems.map(p => {
		const res = architecture.resources.find(r => r.id === p.id);
		return res ? (visualAncestors(architecture, res)[0]?.id ?? 'root') : 'root';
	}));
	if (multiResourceProblems.length >= 3 && (affectedParents.size >= 2 || affectedParents.has('root'))) {
		const whole = { do: 'lay_out', on: 'all' };
		seen.add(JSON.stringify(whole));
		suggestedEdits.push(whole);
	}
	for (const problem of problems.slice(0, 24)) {
		const { edit } = told(architecture, problem);
		if (!edit) { continue; }
		const key = JSON.stringify(edit);
		if (!seen.has(key)) { seen.add(key); suggestedEdits.push(edit); if (suggestedEdits.length >= 8) { break; } }
	}
	return { hardToRead: problems.length, first: described.map(({ problem, fix }) => ({ problem, fix })), ...(suggestedEdits.length ? { suggestedEdits } : {}) };
}

function overlapsViewport(box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, vp: CanvasViewport): boolean {
	return box.x + box.width >= vp.x && box.x <= vp.x + vp.width && box.y + box.height >= vp.y && box.y <= vp.y + vp.height;
}

function look(architecture: Architecture, words: string, marks: readonly HostCanvasAgentMark[], selected: readonly string[], viewport?: CanvasViewport) {
	const boxes = new Map(componentBoxes(architecture).map(box => [box.id, box])); const held = new Map(marks.filter(mark => mark.state === 'working').map(mark => [mark.address, mark.agent]));
	const resourceById = new Map(architecture.resources.map(entry => [entry.id, entry]));
	const itemById = new Map(architecture.items.map(entry => [entry.id, entry]));
	const refOf = (id: string) => { const resource = resourceById.get(id); return resource ? resourceIdentity(resource) : id; };
	const frameOwner = new Map<string, string>();
	for (const entry of architecture.items) { if (entry.kind === 'frame') { for (const member of entry.members) { if (!frameOwner.has(member)) { frameOwner.set(member, entry.id); } } } }
	const normalized = words.toLowerCase().trim();
	const onlyVisible = !!viewport && /^(?:in\s*view|visible|viewport|on\s*screen)$/.test(normalized);
	const onlySelected = /^(?:selected|selection)$/.test(normalized);
	const wanted = onlyVisible || onlySelected ? [] : normalized.split(/[\s,]+/).filter(Boolean);
	const selectedSet = new Set(selected);
	const locked = new Set([...architecture.resources, ...architecture.items].filter(item => item.canvasLocked).map(item => item.id));
	const rows = [...architecture.resources, ...architecture.items].filter(item => !('kind' in item && item.kind === 'ink' && 'path' in item)).flatMap(item => {
		const box = boxes.get(item.id); if (!box) { return []; }
		const inView = viewport ? overlapsViewport(box, viewport) : undefined;
		if (onlyVisible && !inView) { return []; }
		if (onlySelected && !selectedSet.has(item.id)) { return []; }
		const resource = resourceById.get(item.id); const drawing = resource ? undefined : itemById.get(item.id)!;
		const parent = resource ? visualAncestors(architecture, resource)[0]?.id : frameOwner.get(item.id); const ref = refOf(item.id); const copies = resource && copiesOf(resource, architecture);
		const row = { on: ref, name: elementName(architecture, item.id).slice(0, 80), kind: drawing ? drawingName(drawing) : elementKind(architecture, item.id), x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), ...(inView ? { inView: true } : {}), ...(copies ? { copies: copies.total ?? 'known after a plan' } : {}), ...(parent ? { in: refOf(parent) } : {}), ...(locked.has(item.id) ? { locked: true } : {}), ...(held.has(ref) ? { heldBy: held.get(ref) } : {}), ...(drawing?.kanban ? { board: boardText(drawing.kanban).slice(0, 4_000) } : {}), ...(drawing?.table ? { table: toDbml(schemaOf(architecture, [drawing.id])).trim().slice(0, 4_000) } : {}) };
		const said = `${row.on} ${row.name} ${row.kind}`.toLowerCase(); return !wanted.length || wanted.some(word => said.includes(word)) ? [row] : [];
	});
	const lines = architecture.connections.flatMap(link => { const from = endpointElementId(link.source); const to = endpointElementId(link.target); return from && to ? [{ from: refOf(from), to: refOf(to), ...(link.label ? { label: link.label.slice(0, 80) } : {}), ...(link.relation ? { relation: relationText(architecture, link) } : {}) }] : []; }).slice(0, 200);
	const shown = new Set(rows.map(row => row.on)); const layout = readable(architecture, boardProblems(architecture).filter(problem => (!wanted.length && !onlyVisible && !onlySelected) || [problem.id, problem.with].some(id => shown.has(refOf(id)))), wanted.length || onlyVisible || onlySelected ? 'what is listed' : undefined);
	const vp = viewport ? { x: Math.round(viewport.x), y: Math.round(viewport.y), width: Math.round(viewport.width), height: Math.round(viewport.height), zoom: Number(viewport.zoom.toFixed(2)) } : undefined;
	const answer = (count: number) => ({ design: architecture.name, axes: 'x grows to the right, y grows downwards; x and y are the top left corner', ...(vp ? { viewport: vp } : {}), selected: selected.slice(0, 20).map(refOf), layout, elements: rows.slice(0, count), lines, ...(count < rows.length ? { more: `${rows.length - count} more elements. Use words (or "in view" / "selected") to narrow the list down.` } : {}) });
	let count = Math.min(rows.length, 400); while (count > 1 && JSON.stringify(answer(count)).length > answerLimit) { count = Math.floor(count * 0.7); }
	return answer(count);
}

export function agentOnCanvas(architecture: Architecture, call: AgentCanvasCall, setup: EditSetup, marks: readonly HostCanvasAgentMark[] = [], selected: readonly string[] = [], viewport?: CanvasViewport): AgentCanvasResult {
	const words = text(call.request.words, 300); const refuse = (reason: string, problems?: readonly string[]): AgentCanvasResult => ({ answer: { applied: false, reason, ...(problems ? { problems: problems.slice(0, 20) } : {}) } });
	switch (call.request.op) {
		case 'look': return { answer: look(architecture, words, marks, selected, viewport) };
		case 'how': {
			const drawn = canvasAbilities.filter(item => !item.terraform); const found = (words ? findAbilities(words, 'design', 12) : []).filter(item => !item.terraform).slice(0, 8);
			return { answer: { ...(found.length ? { edits: found.map(describeAbility) } : {}), all: drawn.map(item => item.id).join(', '), naming: 'Name an element by "on" from look. A new element can be given a short name with "as" and used in later edits of the same call.' } };
		}
		case 'edit': {
			const edits = Array.isArray(call.request.edits) ? call.request.edits : []; if (!edits.length) { return refuse('There are no edits.'); }
			const result = applyEdits(architecture, edits, setup);
			if (result.problems.length) {
				const benignNoOp = (problem: string) => /already (?:laid out|looks like that|stands? like that|lined up|fits|in that|aligned|there|has that size|at that angle|on the open canvas)/i.test(problem);
				if (result.problems.every(benignNoOp)) {
					// If every edit in the call was a no-op, report unchanged cleanly; if other edits in the
					// same batch actually changed the canvas, keep going and apply them instead of dropping them!
					if (result.architecture === architecture) {
						const existingProblems = boardProblems(architecture);
						return {
							answer: {
								applied: true,
								unchanged: true,
								done: [],
								touched: [],
								remainingHardToRead: existingProblems.length,
								...(existingProblems.length ? { layout: readable(architecture, existingProblems) } : {}),
								note: 'The canvas already matches this layout — no further edits needed.'
							}
						};
					}
				} else {
					return refuse('Nothing was changed, because some edits cannot be done.', result.problems);
				}
			}
			const terraform = result.lines.find(line => line.terraform); if (terraform) { return refuse(`“${terraform.text}” changes Terraform. Use cloudforge_live_edit for that, and this tool for the drawing.`); }
			const before = new Set([...architecture.resources, ...architecture.items].map(item => item.id)); const after = new Set([...result.architecture.resources, ...result.architecture.items].map(item => item.id));
			const changed = [...result.touched, ...[...before].filter(id => !after.has(id))]; const holder = marks.find(mark => mark.state === 'working' && mark.agent !== call.agent && changed.some(id => agentRef(architecture, id) === mark.address));
			if (holder) { return refuse(`${holder.agent} is working on ${holder.address}. Leave it where it is, or try again when it is released.`); }
			if (result.architecture === architecture) {
				const existingProblems = boardProblems(architecture);
				return {
					answer: {
						applied: true,
						unchanged: true,
						done: [],
						touched: [],
						remainingHardToRead: existingProblems.length,
						...(existingProblems.length ? { layout: readable(architecture, existingProblems) } : {}),
						note: 'The canvas already matches this layout — no further edits needed.'
					}
				};
			}
			const boxes = new Map(componentBoxes(result.architecture).map(box => [box.id, box])); const key = (problem: BoardProblem) => `${problem.kind} ${problem.id} ${problem.with}`; const known = new Set(boardProblems(architecture).map(key));
			const afterProblems = boardProblems(result.architecture);
			const worse = afterProblems.filter(problem => !known.has(key(problem)));
			return {
				architecture: result.architecture, touched: result.touched, note: text(call.request.note, 160) || result.lines[0]?.text || 'Changed the drawing',
				answer: {
					applied: true, done: result.lines.map(line => line.text).slice(0, 40), touched: result.touched.slice(0, 60).map(id => agentRef(result.architecture, id)),
					now: result.touched.slice(0, 40).flatMap(id => { const box = boxes.get(id); return box ? [{ on: agentRef(result.architecture, id), x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }] : []; }),
					remainingHardToRead: afterProblems.length,
					...(worse.length ? { layout: { ...readable(result.architecture, worse), note: 'This edit made these places hard to read. Put them right with one more edit.' } } : afterProblems.length ? { layout: readable(result.architecture, afterProblems) } : {}),
					note: 'Shown on the canvas. The person can take it back with one undo.'
				}
			};
		}
		default: return refuse('The canvas does not know this request.');
	}
}
