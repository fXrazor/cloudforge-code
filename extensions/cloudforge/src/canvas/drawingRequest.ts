/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Make a mind map of this design" and other messages that ask for a drawing instead of cloud resources. Shared with
// the Studio, so no `vscode` import.

export const designDrawings = ['mind map', 'Kanban board'] as const;
export type DesignDrawing = typeof designDrawings[number];

const POLITE = String.raw`^\W*(?:(?:hi|hello|hey|please|ok|okay|now|and|then|also)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i(?:'d like| want| need)\s+(?:you )?(?:to\s+)?|let'?s\s+)?(?:please\s+)?`;
const VERB = String.raw`(?:build|create|add|make|draw|generate|give|show|design|do|get)`;
const KIND = String.raw`(?<kind>mind[ -]?map|(?:kanban|task)(?:[ -]?board)?)`;
const DESIGN = String.raw`(?:(?:everything|all|what(?:'s| is))\s+(?:in|on|of)\s+)?(?:(?:the|this|my|our|current|whole|entire|open|existing|cloud)\s+)*(?:design|architecture|canvas|project|diagram|infrastructure|infra|environment|resources|this|it)`;
const PLAIN = [
	new RegExp(String.raw`${POLITE}(?:${VERB}\s+)?(?:me\s+|us\s+)?(?:(?:an?|the)\s+)?(?:(?:new|simple|quick|full)\s+)*${KIND}\s+(?:based (?:on|off)|from|of|for|out of|about|showing|using)\s+${DESIGN}(?:\s+(?:design|architecture))?(?:\s+on (?:the|my) canvas)?(?:,?\s+please)?[\s.!?]*$`, 'i'),
	new RegExp(String.raw`${POLITE}(?:turn|make|convert|change)\s+${DESIGN}\s+(?:in)?to\s+(?:an?\s+)?${KIND}(?:,?\s+please)?[\s.!?]*$`, 'i')
];

/** The drawing CloudForge can make from the open design by itself. Anything more, such as "with the risks", is for a model. */
export function designDrawingAsked(text: string): DesignDrawing | undefined {
	const kind = text.length > 200 ? undefined : PLAIN.map(pattern => pattern.exec(text.trim())?.groups?.kind).find(found => found);
	return kind ? /^mind/i.test(kind) ? 'mind map' : 'Kanban board' : undefined;
}

const ASKS = new RegExp(String.raw`${POLITE}(?:${VERB}|turn|convert|put|write|sketch|map)\b[^\n]*?\b(?:mind[ -]?map|kanban|task[ -]?board|flow[ -]?chart|(?:flow|process|decision|sequence|state|data[ -]?flow) diagram|erd\b|er[ -]diagram|entity[ -]relationship|(?:database|db|table) (?:diagram|schema|design|model)|data model)`, 'i');

/** "Build a web shop with a flowchart": the drawing goes with something that is built. */
const BESIDE = new RegExp(String.raw`${POLITE}(?:build|create|add|make|generate|design|do|get)\s+(?:(?!${KIND.replace('?<kind>', '?:')}|flow[ -]?chart|diagram)[^\n])+?(?:,|\b(?:with|and|plus|including))\s+(?:(?:also|then)\s+)*(?:(?:draw|add|make|create|include|give|show)\s+(?:me\s+)?)?(?:an?|the|its|some)\s+(?:[\w-]+\s+){0,3}?(?:mind[ -]?map|kanban|task[ -]?board|flow[ -]?chart|(?:\w+ )?diagram)`, 'i');

/** True for "make a mind map of the risks" and "draw a flowchart of a deployment", not for "what is a Kanban board?" or for a design with a drawing beside it. */
export function asksForDrawing(text: string): boolean { return ASKS.test(text.trim()) && !BESIDE.test(text.trim()); }

/** Tells a model how to hand over a drawing. It works with every model, because it needs no tool. */
export const DRAWING_GUIDANCE = '[The person asks for a drawing, not for cloud resources. Answer with one or two plain sentences and exactly one ```mermaid block, and CloudForge draws it on the canvas as shapes the person can edit. The block starts with mindmap, flowchart, kanban or erDiagram; use flowchart for a process, decision or sequence. For database tables use erDiagram with every column as `type name PK`, `FK` or `UK`, and one relation line for each foreign key, such as customers ||--o{ orders : customer_id. In a kanban block a column is a line such as todo[To do] and each card an indented line below it such as c1[Create the network]. Base it on the open architecture when the message is about it. Do not build, propose or comment anything for this, and do not say that you cannot draw.]';

/** The last drawing in an answer that the canvas can read. */
export function drawingIn(answer: string): string | undefined {
	return [...answer.matchAll(/```(?:mermaid)?[ \t]*\r?\n(?<code>\s*(?:---\r?\n[\s\S]*?\r?\n---\s*)?(?:%%[^\n]*\n\s*)*(?:flowchart|graph|mindmap|kanban|erDiagram)\b[\s\S]*?)```/g)].at(-1)?.groups?.code.trim();
}
