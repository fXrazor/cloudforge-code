/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Starting diagrams, opened from the Design section of the library: every one is made of ordinary shapes,
// notes, lines and mind-map nodes, so all of it can be edited. They are drawings and deploy nothing.

import { kanbanItem, newKanban } from './kanban.ts';
import type { ArrowHeadId } from './arrowHeads.ts';
import { elementEndpoint, type EndpointPort } from './connectionEndpoints.ts';
import { drawFlowchart, parseFlowchart } from './mermaid.ts';
import { applyMindCommand, layoutMindMap, mindMapItems, mindTemplates, outlineFromText, type MindTemplate } from './mindMap.ts';
import type { Architecture, BoardItem, DesignConnection } from './model.ts';
import { drawSchemaText } from './schemaDrawing.ts';
import { shapeLooks, type ShapeId, type ShapeLookId } from './shapes.ts';

type Drawing = Pick<Architecture, 'items' | 'connections'>;
type Look = Partial<BoardItem>;
type LineLook = Partial<Omit<DesignConnection, 'id' | 'source' | 'target'>> & { from?: EndpointPort; to?: EndpointPort; /** How far along that side the line sits, 0 to 1. */ fromAt?: number; toAt?: number };

export const diagramGroups = ['Mind maps', 'Flow and process', 'Databases', 'Software and data', 'Plans and teams', 'Ideas and decisions'] as const;
export type DiagramGroup = typeof diagramGroups[number];
export interface DiagramTemplate { readonly id: string; readonly title: string; readonly detail: string; readonly group: DiagramGroup; readonly words: string; readonly draw: (pen: Pen) => void }

const ink = '#1d2233';
const paint = (look: ShapeLookId): Look => { const { fill, stroke } = shapeLooks.find(item => item.id === look)!; return { fill, strokeColor: stroke, textColor: look === 'dark' ? '#ffffff' : ink }; };

/** Puts elements on an empty sheet; each method gives back the id to draw lines from. */
class Pen {
	items: BoardItem[] = []; connections: DesignConnection[] = [];
	private readonly makeId: () => string;
	constructor(makeId: () => string) { this.makeId = makeId; }
	private put(kind: BoardItem['kind'], x: number, y: number, width: number, height: number, text: string, look: Look): string {
		const id = this.makeId(); this.items.push({ id, kind, text, width, height, positions: { visual: { x, y }, technical: { x, y } }, members: [], ...look }); return id;
	}
	shape(shape: ShapeId, x: number, y: number, width: number, height: number, text = '', look: ShapeLookId = 'outline', extra: Look = {}) { return this.put('shape', x, y, width, height, text, { shape, fontSize: 14, ...paint(look), ...extra }); }
	box(x: number, y: number, width: number, height: number, text = '', look: ShapeLookId = 'outline', extra: Look = {}) { return this.shape('rounded', x, y, width, height, text, look, extra); }
	/** Loose words, in the colour of the theme. */
	text(x: number, y: number, width: number, height: number, text: string, extra: Look = {}) { return this.put('text', x, y, width, height, text, { fontSize: 14, verticalAlign: 'middle', ...extra }); }
	note(x: number, y: number, width: number, height: number, text: string, extra: Look = {}) { return this.put('note', x, y, width, height, text, extra); }
	/** A titled list of rows, as entities and classes are drawn. */
	table(x: number, y: number, title: string, rows: readonly string[], look: ShapeLookId = 'outline') { return this.note(x, y, 210, 56 + rows.length * 20, [title, '─'.repeat(14), ...rows].join('\n'), { fontSize: 14, textAlign: 'left', verticalAlign: 'top', ...paint(look), strokeWidth: 1.5 }); }
	/** A box around everything drawn so far that lies in it. */
	lanes(x: number, y: number, title: string, direction: 'rows' | 'columns', titles: readonly string[], size: number, length: number) {
		const rows = direction === 'rows';
		this.put('frame', x, y, rows ? length : size * titles.length, rows ? size * titles.length : length, title, { lanes: { direction, lanes: titles.map(lane => ({ title: lane, size })) } }); const frame = this.items.pop()!;
		this.items.unshift({ ...frame, members: this.items.map(item => item.id) });
	}
	board(title: string, columns: readonly string[], cards: readonly string[]) {
		const kanban = newKanban(columns, this.makeId); this.items.push(kanbanItem(title, { ...kanban, cards: cards.map(card => ({ id: this.makeId(), column: kanban.columns[0].id, title: card })) }, this.makeId(), { x: 0, y: 0 }));
	}
	/** Real tables with their relations, from DBML. */
	tables(dbml: string) { const drawing = drawSchemaText(dbml, { x: 0, y: 0 }, this.makeId)!.drawing; this.items.push(...drawing.items); this.connections.push(...drawing.connections); }
	line(from: string, to: string, { from: out = 'output', to: into = 'input', fromAt, toAt, ...look }: LineLook = {}) {
		const end = (id: string, port: EndpointPort, at?: number) => elementEndpoint(id, port, at === undefined ? undefined : port === 'input' || port === 'output' ? { x: port === 'input' ? 0 : 1, y: at } : { x: at, y: port === 'top' ? 0 : 1 });
		this.connections.push({ id: this.makeId(), source: end(from, out, fromAt), target: end(to, into, toAt), routing: 'elbow', width: 2, ...look });
	}
	chart(source: string) { const drawing = drawFlowchart(parseFlowchart(source), { x: 0, y: 0 }, this.makeId)!; this.items.push(...drawing.items); this.connections.push(...drawing.connections); }
	/** A mind map from an outline whose first line is the centre. */
	mind(template: MindTemplate['id'], outline: string) {
		const [root] = mindMapItems(mindTemplates.find(item => item.id === template)!, { x: 0, y: 0 }, this.makeId); const [first, ...lines] = outlineFromText(outline, this.makeId);
		const boxed = mindTemplates.find(item => item.id === template)!.shape;
		let items = applyMindCommand([{ ...root, text: first.text }], { op: 'outline', to: root.id, lines });
		if (boxed !== 'none') { items = applyMindCommand(items, { op: 'shape', ids: lines.map(line => line.id), shape: boxed }); }
		this.items.push(...layoutMindMap(items, root.id));
	}
}

const none = { endArrow: false } as const;
const heads = (startHead: ArrowHeadId | undefined, endHead: ArrowHeadId | undefined): LineLook => ({ startArrow: !!startHead, endArrow: !!endHead, ...(startHead ? { startHead } : {}), ...(endHead ? { endHead } : {}) });

const shopTables = `Table customers [headercolor: #1f6feb] {
  id integer [pk, increment]
  name varchar(120) [not null]
  email varchar(255) [not null, unique]
}
Table orders {
  id integer [pk, increment]
  customer_id integer [not null, ref: > customers.id]
  status varchar(20) [not null, default: 'new']
  placed_at timestamp [not null, default: \`now()\`]
}
Table order_lines {
  order_id integer [pk, ref: > orders.id]
  product_id integer [pk, ref: > products.id]
  quantity integer [not null, default: 1]
  price numeric(10,2) [not null]
}
Table products [headercolor: #0f9d8a] {
  id integer [pk, increment]
  title varchar(200) [not null]
  price numeric(10,2) [not null]
}`;
const accountTables = `Table organisations [headercolor: #1f6feb] {
  id uuid [pk]
  name varchar(120) [not null]
}
Table users {
  id uuid [pk]
  email varchar(255) [not null, unique]
  created_at timestamp [not null, default: \`now()\`]
}
Table members {
  organisation_id uuid [pk, ref: > organisations.id]
  user_id uuid [pk, ref: > users.id]
  role_id integer [not null, ref: > roles.id]
}
Table roles [headercolor: #0f9d8a] {
  id integer [pk, increment]
  name varchar(60) [not null, unique]
  may_deploy boolean [not null, default: false]
}
Table sessions [headercolor: #6b7285] {
  id uuid [pk]
  user_id uuid [not null, ref: > users.id]
  expires_at timestamp [not null]
}`;
const starTables = `Table sales_facts {
  id bigint [pk, increment]
  date_id integer [not null, ref: > dates.id]
  product_id integer [not null, ref: > products.id]
  shop_id integer [not null, ref: > shops.id]
  quantity integer [not null]
  amount numeric(12,2) [not null]
}
Table dates [headercolor: #0f9d8a] {
  id integer [pk]
  day date [not null, unique]
  month integer [not null]
  year integer [not null]
}
Table products [headercolor: #0f9d8a] {
  id integer [pk]
  name varchar(200) [not null]
  category varchar(80)
}
Table shops [headercolor: #0f9d8a] {
  id integer [pk]
  name varchar(120) [not null]
  country varchar(60)
}`;
const blogTables = `Table authors [headercolor: #1f6feb] {
  id integer [pk, increment]
  name varchar(120) [not null]
}
Table posts {
  id integer [pk, increment]
  author_id integer [not null, ref: > authors.id]
  title varchar(200) [not null]
  body text
  published_at timestamp
}
Table comments [headercolor: #6b7285] {
  id integer [pk, increment]
  post_id integer [not null, ref: > posts.id]
  body text [not null]
}
Table post_tags {
  post_id integer [pk, ref: > posts.id]
  tag_id integer [pk, ref: > tags.id]
}
Table tags [headercolor: #0f9d8a] {
  id integer [pk, increment]
  name varchar(60) [not null, unique]
}`;

export const diagramTemplates: readonly DiagramTemplate[] = [
	// ---- Mind maps
	{ id: 'mind-map', title: 'Mind map', detail: 'Branches in colour from one idea', group: 'Mind maps', words: 'brainstorm ideas branches topic', draw: pen => pen.mind('curve-both', 'Main idea\n\tTopic 1\n\t\tDetail\n\t\tDetail\n\tTopic 2\n\t\tDetail\n\tTopic 3\n\t\tDetail\n\t\tDetail\n\tTopic 4\n\t\tDetail') },
	{ id: 'logic-tree', title: 'Logic tree', detail: 'Break a question down, left to right', group: 'Mind maps', words: 'mind map issue tree brace breakdown right', draw: pen => pen.mind('elbow-right', 'How do we cut cloud costs?\n\tUse less\n\t\tTurn off idle servers\n\t\tKeep less data\n\tPay less\n\t\tReserve capacity\n\t\tSmaller sizes\n\tWaste less\n\t\tDelete unused disks') },
	{ id: 'org-chart', title: 'Org chart', detail: 'Who reports to whom, top down', group: 'Mind maps', words: 'organisation organization people team hierarchy company structure family tree', draw: pen => pen.mind('elbow-down', 'Director\n\tPlatform lead\n\t\tCloud engineer\n\t\tSite reliability\n\tProduct lead\n\t\tDesigner\n\t\tDeveloper\n\tSecurity lead\n\t\tAnalyst') },
	{ id: 'work-breakdown', title: 'Work breakdown', detail: 'A project split into pieces of work', group: 'Mind maps', words: 'wbs project tasks tree hierarchy', draw: pen => pen.mind('elbow-down', 'Cloud migration\n\t1 Plan\n\t\t1.1 List the systems\n\t\t1.2 Choose the order\n\t2 Build\n\t\t2.1 Network\n\t\t2.2 Accounts\n\t3 Move\n\t\t3.1 Test run\n\t\t3.2 Switch over') },
	{ id: 'concept-map', title: 'Concept map', detail: 'Ideas joined by words that say how', group: 'Mind maps', words: 'semantic knowledge relation bubble', draw: pen => {
		const [app, user, data, team] = [['Web app', 260, 130], ['Customer', 0, 0], ['Orders', 520, 0], ['Support team', 260, 290]].map(([text, x, y], at) => pen.shape('ellipse', x as number, y as number, 150, 90, text as string, (['violet', 'blue', 'teal', 'yellow'] as const)[at]));
		pen.line(user, app, { from: 'bottom', to: 'input', routing: 'curve', label: 'signs in to' }); pen.line(app, data, { to: 'bottom', routing: 'curve', label: 'saves' }); pen.line(team, app, { from: 'top', to: 'bottom', routing: 'curve', label: 'looks after' }); pen.line(user, data, { routing: 'curve', label: 'places' });
	} },

	// ---- Flow and process
	{ id: 'flowchart', title: 'Flowchart', detail: 'Steps and a yes or no decision', group: 'Flow and process', words: 'flow process steps algorithm yes no', draw: pen => pen.chart('flowchart TB\n	A([Start]) --> B[Do the work]\n	B --> C{Does it pass?}\n	C -->|Yes| D[Release it]\n	C -->|No| E[Fix it]\n	D --> F([End])\n	E --> F') },
	{ id: 'decision-tree', title: 'Decision tree', detail: 'Questions that lead to an answer', group: 'Flow and process', words: 'choice yes no options flowchart', draw: pen => pen.chart('flowchart LR\n	A{Runs all day?} -->|Yes| B{Needs its own server?}\n	A -->|No| C[Serverless function]\n	B -->|Yes| D[Virtual machine]\n	B -->|No| E[Container service]') },
	{ id: 'swimlanes', title: 'Swimlanes', detail: 'A process across teams', group: 'Flow and process', words: 'cross functional lanes process team rows', draw: pen => {
		const ask = pen.shape('terminator', 70, 45, 140, 70, 'Ask for access', 'green'); const check = pen.box(270, 205, 140, 70, 'Check the request'); const allow = pen.shape('decision', 460, 180, 150, 120, 'Allowed?', 'yellow'); const give = pen.box(660, 365, 140, 70, 'Give access'); const done = pen.shape('terminator', 860, 45, 140, 70, 'Start work', 'green'); const no = pen.box(465, 45, 140, 70, 'Told why not', 'red');
		pen.line(ask, check, { from: 'bottom' }); pen.line(check, allow); pen.line(allow, give, { from: 'bottom', to: 'input', label: 'Yes' }); pen.line(allow, no, { from: 'top', to: 'bottom', label: 'No' }); pen.line(give, done, { to: 'bottom' });
		pen.lanes(0, 0, 'Access request', 'rows', ['Person', 'Manager', 'Platform team'], 160, 1060);
	} },
	{ id: 'bpmn', title: 'BPMN process', detail: 'Events, tasks and gateways', group: 'Flow and process', words: 'business process model notation event gateway task', draw: pen => {
		const start = pen.shape('start-event', 0, 52, 56, 56, '', 'green'); const task = pen.box(120, 40, 150, 80, 'Check the order'); const gate = pen.shape('decision', 330, 40, 80, 80, '×', 'yellow', { fontSize: 24 }); const pay = pen.box(480, -40, 150, 80, 'Take payment'); const wait = pen.box(480, 120, 150, 80, 'Ask the customer'); const join = pen.shape('decision', 700, 40, 80, 80, '×', 'yellow', { fontSize: 24 }); const end = pen.shape('start-event', 850, 52, 56, 56, '', 'red', { strokeWidth: 4 });
		pen.line(start, task); pen.line(task, gate); pen.line(gate, pay, { from: 'top', label: 'complete' }); pen.line(gate, wait, { from: 'bottom', label: 'not yet' }); pen.line(pay, join, { to: 'top' }); pen.line(wait, join, { to: 'bottom' }); pen.line(join, end);
	} },
	{ id: 'data-flow', title: 'Data flow', detail: 'Where data comes from, goes and rests', group: 'Flow and process', words: 'dfd data movement store pipeline', draw: pen => {
		const person = pen.shape('rectangle', 0, 60, 140, 80, 'Customer', 'blue'); const take = pen.shape('ellipse', 240, 45, 120, 110, 'Take order', 'violet'); const store = pen.shape('database', 460, 40, 120, 120, 'Orders', 'teal'); const send = pen.shape('ellipse', 460, 240, 120, 110, 'Send parcel', 'violet'); const courier = pen.shape('rectangle', 700, 255, 140, 80, 'Courier', 'blue');
		pen.line(person, take, { label: 'order' }); pen.line(take, store, { label: 'saved order' }); pen.line(store, send, { from: 'bottom', to: 'top', label: 'open orders' }); pen.line(send, courier, { label: 'address' }); pen.line(send, person, { from: 'input', to: 'bottom', label: 'tracking number' });
	} },
	{ id: 'state', title: 'State diagram', detail: 'The states something can be in', group: 'Flow and process', words: 'uml state machine transition status', draw: pen => {
		const start = pen.shape('junction', 0, 27, 26, 26, '', 'dark'); const [draft, plan, live, failed] = [pen.box(90, 5, 140, 70, 'Draft'), pen.box(330, 5, 140, 70, 'Planned', 'blue'), pen.box(570, 5, 140, 70, 'Live', 'green'), pen.box(330, 165, 140, 70, 'Failed', 'red')];
		pen.line(start, draft); pen.line(draft, plan, { label: 'plan' }); pen.line(plan, live, { label: 'apply' }); pen.line(plan, failed, { from: 'bottom', to: 'top', label: 'error' }); pen.line(failed, draft, { from: 'input', to: 'bottom', label: 'fix' });
	} },
	{ id: 'cycle', title: 'Cycle', detail: 'Steps that go round again', group: 'Flow and process', words: 'loop circle continuous pdca devops', draw: pen => {
		const steps = [['Plan', 220, 0, 'blue'], ['Build', 440, 150, 'teal'], ['Run', 220, 300, 'green'], ['Learn', 0, 150, 'yellow']].map(([text, x, y, look]) => pen.shape('ellipse', x as number, y as number, 130, 100, text as string, look as ShapeLookId)); const curve = { routing: 'curve', width: 3 } as const;
		pen.line(steps[0], steps[1], { ...curve, to: 'top' }); pen.line(steps[1], steps[2], { ...curve, from: 'bottom', to: 'output' }); pen.line(steps[2], steps[3], { ...curve, from: 'input', to: 'bottom' }); pen.line(steps[3], steps[0], { ...curve, from: 'top', to: 'input' });
	} },

	// ---- Software and data
	{ id: 'sequence', title: 'Sequence diagram', detail: 'Who calls whom, in order', group: 'Software and data', words: 'uml messages calls lifeline api interaction', draw: pen => {
		const life = ['Browser', 'API', 'Database'].map((name, at) => { const x = at * 270; const head = pen.shape('rectangle', x, 0, 150, 56, name, (['blue', 'violet', 'teal'] as const)[at]); const bar = pen.shape('rectangle', x + 67, 100, 16, 320, '', 'grey'); pen.line(head, bar, { from: 'bottom', to: 'top', routing: 'straight', pattern: 'dashed', width: 1.5, ...none }); return bar; });
		const say = (from: number, to: number, at: number, label: string, answer = false) => pen.line(life[from], life[to], { from: to > from ? 'output' : 'input', to: to > from ? 'input' : 'output', fromAt: at, toAt: at, routing: 'straight', label, labelPosition: 'above', labelFontSize: 13, ...(answer ? { pattern: 'dashed', endHead: 'open' } as const : {}) });
		say(0, 1, 0.12, 'POST /orders'); say(1, 2, 0.34, 'save order'); say(2, 1, 0.58, 'order 42', true); say(1, 0, 0.82, '201 created', true);
	} },
	{ id: 'erd', title: 'Database diagram (ERD)', detail: 'Tables, keys and how they relate', group: 'Databases', words: 'entity relationship erd er database tables keys crows foot one many schema sql shop store orders', draw: pen => pen.tables(shopTables) },
	{ id: 'erd-accounts', title: 'Users and access', detail: 'People, teams, roles and sessions', group: 'Databases', words: 'entity relationship erd database tables schema sql login auth permission role saas tenant multi', draw: pen => pen.tables(accountTables) },
	{ id: 'erd-warehouse', title: 'Star schema', detail: 'Sales facts with their dimensions', group: 'Databases', words: 'entity relationship erd database tables schema sql data warehouse fact dimension analytics reporting bi', draw: pen => pen.tables(starTables) },
	{ id: 'erd-blog', title: 'Posts and tags', detail: 'Writing, comments, and many to many', group: 'Databases', words: 'entity relationship erd database tables schema sql blog content cms many', draw: pen => pen.tables(blogTables) },
	{ id: 'class', title: 'Class diagram', detail: 'Classes, what they hold and inherit', group: 'Software and data', words: 'uml object oriented inheritance interface code', draw: pen => {
		const base = pen.table(170, 0, 'Resource', ['+ name', '+ region', 'deploy()'], 'violet'); const vm = pen.table(0, 220, 'VirtualMachine', ['+ size', 'restart()']); const store = pen.table(340, 220, 'Storage', ['+ tier', 'upload()']); const disk = pen.table(0, 410, 'Disk', ['+ sizeGb'], 'grey');
		pen.line(vm, base, { from: 'top', to: 'bottom', ...heads(undefined, 'triangle-hollow') }); pen.line(store, base, { from: 'top', to: 'bottom', ...heads(undefined, 'triangle-hollow') }); pen.line(vm, disk, { from: 'bottom', to: 'top', ...heads('diamond', undefined) });
	} },
	{ id: 'use-case', title: 'Use cases', detail: 'What people can do with a system', group: 'Software and data', words: 'uml actor goals system requirements', draw: pen => {
		const actor = pen.shape('actor', 0, 110, 90, 110, '', 'outline'); pen.text(-15, 225, 120, 30, 'Engineer', { textAlign: 'center' }); const cases = ['Draw a design', 'Check the cost', 'Deploy it'].map((text, at) => pen.shape('ellipse', 240, at * 115, 200, 90, text, 'violet')); const admin = pen.shape('actor', 580, 110, 90, 110, '', 'outline'); pen.text(565, 225, 120, 30, 'Approver', { textAlign: 'center' });
		for (const item of cases) { pen.line(actor, item, { routing: 'straight', ...none }); } pen.line(admin, cases[2], { from: 'input', to: 'output', routing: 'straight', ...none });
	} },
	{ id: 'c4', title: 'C4 container diagram', detail: 'People, apps and stores of one system', group: 'Software and data', words: 'c4 software architecture context component', draw: pen => {
		const person = pen.shape('person', 285, 0, 90, 90, '', 'blue'); pen.text(395, 25, 160, 40, 'Customer'); const card = (x: number, y: number, text: string, look: ShapeLookId) => pen.box(x, y, 210, 110, text, look, { fontSize: 13 });
		const web = card(225, 170, 'Web app\n[React]', 'blue'); const api = card(225, 360, 'API\n[Node.js]', 'blue'); const data = pen.shape('database', -80, 360, 130, 110, 'Database', 'teal'); const mail = card(610, 360, 'Email service\n[other system]', 'grey');
		pen.line(person, web, { from: 'bottom', to: 'top', label: 'uses' }); pen.line(web, api, { from: 'bottom', to: 'top', label: 'calls, HTTPS' }); pen.line(api, data, { from: 'input', to: 'output', label: 'reads, writes' }); pen.line(api, mail, { label: 'sends with', pattern: 'dashed' });
	} },
	{ id: 'network', title: 'Network', detail: 'Internet, firewall, switch and machines', group: 'Software and data', words: 'topology lan router switch firewall server', draw: pen => {
		const net = pen.shape('cloud', 235, 0, 170, 100, 'Internet', 'blue'); const wall = pen.shape('shield-shape', 280, 160, 80, 80, '', 'red'); pen.text(375, 180, 110, 40, 'Firewall'); const hub = pen.box(235, 300, 170, 60, 'Switch', 'grey');
		const ends = ([['server-rack', 'Servers'], ['monitor-screen', 'Desks'], ['phone-device', 'Phones']] as const).map(([shape, name], at) => { const x = 40 + at * 240; const id = pen.shape(shape, x, 440, 80, 80, '', 'teal'); pen.text(x - 20, 525, 120, 30, name, { textAlign: 'center' }); return id; });
		pen.line(net, wall, { from: 'bottom', to: 'top', ...none }); pen.line(wall, hub, { from: 'bottom', to: 'top', ...none }); for (const end of ends) { pen.line(hub, end, { from: 'bottom', to: 'top', ...none }); }
	} },

	// ---- Plans and teams
	{ id: 'timeline', title: 'Timeline', detail: 'Milestones along a line', group: 'Plans and teams', words: 'roadmap milestones history dates', draw: pen => {
		const dots = ['January', 'March', 'June', 'September'].map((month, at) => { const x = at * 220; const above = at % 2 === 0; const dot = pen.shape('junction', x + 77, 130, 26, 26, '', 'violet', { fill: '#7565bd' }); pen.box(x, above ? 20 : 200, 180, 70, ['Kick-off', 'First release', 'Move data', 'Old system off'][at], (['blue', 'teal', 'yellow', 'green'] as const)[at]); pen.text(x + 20, above ? 165 : 90, 140, 28, month, { textAlign: 'center', bold: true }); return dot; });
		for (let at = 1; at < dots.length; at++) { pen.line(dots[at - 1], dots[at], { routing: 'straight', width: 4, endArrow: at === dots.length - 1 }); }
	} },
	{ id: 'gantt', title: 'Gantt chart', detail: 'Tasks as bars over weeks', group: 'Plans and teams', words: 'schedule project plan weeks tasks', draw: pen => {
		for (let week = 0; week < 6; week++) { pen.shape('rectangle', 180 + week * 100, 0, 100, 40, 'Week ' + (week + 1), 'grey', { fontSize: 13 }); }
		([['Design', 0, 2, 'blue'], ['Network', 1, 2, 'teal'], ['Move apps', 2, 3, 'violet'], ['Test', 4, 1, 'yellow'], ['Go live', 5, 1, 'green']] as const).forEach(([task, start, weeks, look], at) => { pen.text(0, 56 + at * 52, 170, 40, task); pen.box(180 + start * 100, 58 + at * 52, weeks * 100, 36, '', look); });
	} },
	{ id: 'kanban', title: 'Kanban board', detail: 'Cards you drag from to do to done', group: 'Plans and teams', words: 'board tasks columns sprint agile trello tickets', draw: pen => pen.board('Kanban board', ['To do', 'Doing', 'Done'], []) },
	{ id: 'kanban-rollout', title: 'Cloud rollout board', detail: 'From design to live, ready filled in', group: 'Plans and teams', words: 'kanban deploy release tasks landing zone checklist plan', draw: pen => pen.board('Cloud rollout', ['To do', 'Building', 'Review', 'Live'], ['Agree the region and names', 'Create the network', 'Set who has access', 'Deploy to test', 'Check cost and alerts']) },
	{ id: 'journey', title: 'Customer journey', detail: 'Stages, actions and feelings', group: 'Plans and teams', words: 'user experience map stages touchpoints story', draw: pen => {
		['Finds us', 'Signs up', 'First use', 'Needs help'].forEach((stage, at) => { pen.shape('arrow-tag', 130 + at * 190, 0, 180, 60, stage, 'violet'); pen.note(135 + at * 190, 80, 165, 100, ['Reads a page', 'Fills in a form', 'Draws a design', 'Opens a ticket'][at], { fill: '#d8ecff' }); });
		pen.text(0, 100, 120, 50, 'Does'); pen.text(0, 230, 120, 50, 'Feels'); const faces = ['🙂', '😐', '😀', '🙁'].map((face, at) => pen.shape('ellipse', 185 + at * 190, [230, 270, 200, 290][at], 60, 60, face, 'yellow', { fontSize: 24 })); for (let at = 1; at < faces.length; at++) { pen.line(faces[at - 1], faces[at], { routing: 'curve', ...none }); }
	} },

	// ---- Ideas and decisions
	{ id: 'fishbone', title: 'Fishbone', detail: 'Causes that lead to one problem', group: 'Ideas and decisions', words: 'ishikawa cause effect root problem analysis', draw: pen => {
		const head = pen.shape('arrow-tag', 700, 150, 180, 80, 'The problem', 'red'); const tail = pen.shape('junction', 0, 180, 20, 20, '', 'dark'); pen.line(tail, head, { routing: 'straight', width: 4, ...none });
		['People', 'Process', 'Tools', 'Data', 'Place', 'Suppliers'].forEach((cause, at) => { const up = at < 3; const x = 60 + (at % 3) * 210; const bone = pen.box(x, up ? 0 : 320, 140, 56, cause, 'blue'); const joint = pen.shape('junction', x + 160, 184, 12, 12, '', 'dark'); pen.line(bone, joint, { from: up ? 'bottom' : 'top', to: up ? 'top' : 'bottom', routing: 'straight', ...none }); });
	} },
	{ id: 'swot', title: 'SWOT', detail: 'Strengths, weaknesses, chances, threats', group: 'Ideas and decisions', words: 'strategy analysis quadrant strengths weaknesses opportunities threats', draw: pen => ([['Strengths', 'green'], ['Weaknesses', 'red'], ['Opportunities', 'blue'], ['Threats', 'yellow']] as const).forEach(([title, look], at) => { const x = (at % 2) * 290; const y = at > 1 ? 230 : 0; pen.note(x, y, 280, 220, title + '\n• \n• ', { fontSize: 18, textAlign: 'left', verticalAlign: 'top', ...paint(look) }); }) },
	{ id: 'priority-matrix', title: 'Priority matrix', detail: 'Value against effort', group: 'Ideas and decisions', words: 'impact effort eisenhower quadrant 2x2 urgent important risk', draw: pen => {
		([['Do first', 'green'], ['Plan it', 'blue'], ['Quick extras', 'yellow'], ['Leave it', 'grey']] as const).forEach(([title, look], at) => pen.shape('rectangle', 60 + (at % 2) * 250, at > 1 ? 200 : 0, 250, 200, title, look, { verticalAlign: 'top' })); pen.text(60, 410, 500, 30, 'Effort, low to high', { textAlign: 'center' }); pen.text(-85, 185, 260, 30, 'Value, low to high', { textAlign: 'center', rotation: 270 });
	} },
	{ id: 'venn', title: 'Venn diagram', detail: 'What three things share', group: 'Ideas and decisions', words: 'overlap circles compare common sets', draw: pen => ([['Useful', 110, 0, 'blue'], ['Possible', 0, 190, 'yellow'], ['Affordable', 220, 190, 'red']] as const).forEach(([text, x, y, look]) => { pen.shape('ellipse', x, y, 300, 300, '', look, { opacity: 0.6 }); pen.text(x + (x === 110 ? 90 : x ? 160 : 20), y + (x === 110 ? 50 : 190), 120, 40, text, { textAlign: 'center', bold: true, textColor: ink }); }) },
	{ id: 'pyramid', title: 'Pyramid', detail: 'Layers from base to top', group: 'Ideas and decisions', words: 'hierarchy levels triangle layers', draw: pen => {
		pen.shape('triangle', 180, 0, 120, 100, '', 'red'); pen.text(310, 40, 150, 40, 'Goal'); (['yellow', 'teal', 'blue'] as const).forEach((look, at) => pen.shape('trapezoid', 120 - at * 60, 110 + at * 80, 240 + at * 120, 72, ['Strategy', 'Projects', 'Foundations'][at], look));
	} },
	{ id: 'funnel', title: 'Funnel', detail: 'How many get through each step', group: 'Ideas and decisions', words: 'sales marketing conversion stages', draw: pen => (['blue', 'teal', 'yellow', 'green'] as const).forEach((look, at) => pen.shape('manual', at * 45, at * 82, 460 - at * 90, 74, ['Visited 1,000', 'Signed up 300', 'Tried it 120', 'Paid 40'][at], look)) },
	{ id: 'affinity', title: 'Affinity diagram', detail: 'Notes sorted into themes', group: 'Ideas and decisions', words: 'brainstorm cluster group sticky notes themes retro', draw: pen => {
		['Went well', 'Went badly', 'Try next'].forEach((theme, column) => { pen.text(column * 250, 0, 220, 40, theme, { bold: true, fontSize: 18, textAlign: 'center' }); [0, 1].forEach(row => pen.note(column * 250 + 25, 55 + row * 160, 170, 140, '', { fill: ['#c9efb8', '#ffc8d8', '#d8ecff'][column] })); });
	} },
];

export const isDiagram = (id: string) => diagramTemplates.some(item => item.id === id);

/** A diagram as items and lines around the origin. */
export function diagramDrawing(id: string, makeId: () => string): Drawing | undefined {
	const template = diagramTemplates.find(item => item.id === id); if (!template) { return undefined; }
	const pen = new Pen(makeId); template.draw(pen);
	return { items: pen.items, connections: pen.connections };
}

export function findDiagrams(query: string): readonly DiagramTemplate[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return diagramTemplates.filter(item => { const text = (item.title + ' ' + item.detail + ' ' + item.group + ' ' + item.words).toLowerCase(); return words.every(word => text.includes(word)); });
}
