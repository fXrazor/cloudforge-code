/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What the command bar understands without any AI: names of patterns, documentation cards, mind maps,
// Mermaid, Terraform, CloudFormation, and plain lists of services ("users to load balancer to app").

import { readPastedTerraform } from '../../src/templates/pastedTerraform.ts';
import type { Architecture, CatalogueEntry, Provider } from './model.ts';
import { diagramDrawing, diagramTemplates } from './diagramTemplates.ts';
import { cardGrid, designPatterns, patternDrawing } from './designPatterns.ts';
import { docCard, docKinds, type DocKind } from './elementDocs.ts';
import { diagramFromMermaid, drawFlowchart, isMermaid, type Flowchart } from './mermaid.ts';
import { quickAddMatches } from './quickAdd.ts';
import { drawSchema, schemaSize } from './schemaDrawing.ts';
import { readSchema, schemaKind } from './schemaText.ts';
import { designDrawing } from './designDrawings.ts';
import { designDrawingAsked } from '../../src/canvas/drawingRequest.ts';

export interface CommandChoice {
	readonly id: string; readonly title: string; readonly detail: string; readonly icon: 'pattern' | 'card' | 'mind' | 'code' | 'diagram' | 'real';
	readonly draw?: () => Pick<Architecture, 'items' | 'connections'> | undefined;
	/** Terraform to add to the .tf files as real resources. */
	readonly terraform?: string;
	/** Says why something is not offered; it cannot be picked. */
	readonly blocked?: true;
}
export type Catalogues = Partial<Record<Provider, readonly CatalogueEntry[]>>;

const flow = (): Flowchart => ({ direction: 'LR', nodes: new Map(), edges: [], groups: [] });
const plural = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 's');

/** "aks" as AKS and "sql database" as SQL database. */
const named = (name: string) => { const text = name.replace(/\b(?:aks|eks|gke|ecs|ecr|acr|ec2|rds|s3|sqs|sns|iam|vpc|vnet|nsg|vm|sql|dns|cdn|waf|api|nat|vpn|kv|lb|alb|nlb|efs|emr|kms)\b/gi, word => word.toLowerCase() === 'vnet' ? 'VNet' : word.toUpperCase()); return text[0].toUpperCase() + text.slice(1); };

/** Everything the text can become, most likely first. */
export function commandChoices(text: string, catalogues: Catalogues, provider: Provider | undefined, makeId: () => string, /** Where Terraform can go: the files of the open architecture, or a sketch that keeps it for its project. */ canAddTerraform: boolean | 'sketch' = false, design?: Architecture): CommandChoice[] {
	const query = text.trim(); if (!query) { return []; }
	const asked = design?.resources.length ? designDrawingAsked(query) : undefined;
	if (asked) { return [{ id: 'design', title: `${asked[0].toUpperCase()}${asked.slice(1)} of this design`, detail: plural(design!.resources.length, 'resource'), icon: asked === 'mind map' ? 'mind' : 'diagram', draw: () => designDrawing(asked, design!, makeId) }]; }
	const schema = schemaKind(query) ? readSchema(query)?.schema : undefined;
	if (schema) { return [{ id: 'schema', title: `Draw ${schema.tables.length === 1 ? 'this table' : `these ${schema.tables.length} tables`}`, detail: 'Database diagram · ' + schemaSize(schema.tables.length, schema.relations.length), icon: 'diagram', draw: () => drawSchema(schema, { x: 0, y: 0 }, makeId) }]; }
	if (isMermaid(query)) { return [{ id: 'mermaid', title: 'Draw this Mermaid diagram', detail: 'Mermaid', icon: 'code', draw: () => diagramFromMermaid(query, { x: 0, y: 0 }, makeId) }]; }
	const real = canAddTerraform ? readPastedTerraform(text) : undefined;
	const code = readTerraform(query) ?? readCloudFormation(query);
	if (code || real) {
		const draw: CommandChoice[] = code?.resources.length ? [{ id: 'code', title: `Draw ${plural(code.resources.length, 'resource')} from this ${code.language}`, detail: 'Diagram with an overview card · nothing is deployed', icon: 'code', draw: () => drawCode(code, catalogues, makeId) }] : [];
		if (real && !('problem' in real) && canAddTerraform === 'sketch') { return [{ id: 'terraform', title: `Add ${real.resources ? plural(real.resources, 'resource') : 'this Terraform'} to this sketch`, detail: 'Drawn here with its code kept · becomes real .tf files when you make it a project', icon: 'real', terraform: text }]; }
		return !real ? draw : 'problem' in real ? [...draw, { id: 'terraform', title: 'This Terraform cannot be added yet', detail: real.problem, icon: 'real', blocked: true }]
			: [{ id: 'terraform', title: `Add ${real.resources ? plural(real.resources, 'real resource') : 'this Terraform'} to this architecture`, detail: 'Written to your .tf files and editable here · you confirm first · nothing is deployed', icon: 'real', terraform: text }, ...draw];
	}
	const out: CommandChoice[] = []; const lower = query.toLowerCase(); const words = lower.split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1 && !/^(?:the|an|for|and|with|of|to|create|make|add|draw|diagram|template|new|me)$/.test(word));
	for (const pattern of designPatterns) { const known = (pattern.title + ' ' + pattern.words).toLowerCase().split(/[^\p{L}\p{N}]+/u); if (words.length && words.every(word => known.some(entry => entry.startsWith(word)))) { out.push({ id: pattern.id, title: pattern.title, detail: 'Template · ' + pattern.detail, icon: 'pattern', draw: () => patternDrawing(pattern.id, makeId) }); } }
	for (const diagram of diagramTemplates) { const known = (diagram.title + ' ' + diagram.words).toLowerCase().split(/[^\p{L}\p{N}]+/u); if (diagram.id !== 'mind-map' && words.length && words.every(word => known.includes(word))) { out.push({ id: 'diagram-' + diagram.id, title: diagram.title, detail: 'Diagram · ' + diagram.detail, icon: 'pattern', draw: () => diagramDrawing(diagram.id, makeId) }); } }
	const card = /^(?:(?:create|make|add|write|new|an?)\s+)*(runbook|adr|decision(?: record)?|api(?: spec(?:ification)?)?|slo|policy|note)\b\s*(?:for|about|on|:|-)?\s*([^\n]{0,160})$/i.exec(query);
	if (card) { const word = card[1].toLowerCase(); const kind: DocKind = word.startsWith('decision') ? 'adr' : word.startsWith('api') ? 'api' : word as DocKind; const title = card[2].trim() || docKinds[kind].card; out.push({ id: 'card', title: docKinds[kind].card + (card[2].trim() ? ': ' + title : ''), detail: 'Documentation card', icon: 'card', draw: () => ({ items: [docCard(kind, makeId(), { x: 0, y: 0 }, title[0].toUpperCase() + title.slice(1))], connections: [] }) }); }
	const mind = /\bmind ?map\b\s*(?:for|about|of|on|:|-)?\s*([^\n]{0,120})/i.exec(query);
	if (mind) { const topic = mind[1].trim() || 'Central idea'; out.push({ id: 'mind', title: 'Mind map: ' + topic, detail: 'Press Tab for a branch, Enter for the next one', icon: 'mind', draw: () => diagramFromMermaid(`mindmap\n  ${topic}\n    First idea\n    Second idea\n    Third idea`, { x: 0, y: 0 }, makeId) }); }
	if (!card && !mind) { const plain = readPlain(query, catalogues, provider); if (plain) { out.push({ id: 'diagram', title: 'Draw ' + [...plain.chart.nodes.values()].slice(0, 5).map(node => node.text).join(plain.chart.edges.length ? ' → ' : ', ') + (plain.chart.nodes.size > 5 ? ' …' : ''), detail: plain.unknown.length ? 'Diagram · no icon for ' + plain.unknown.join(', ') : 'Diagram', icon: 'diagram', draw: () => drawFlowchart(plain.chart, { x: 0, y: 0 }, makeId, plain.icons) }); } }
	return out;
}

/** "vnet with 2 subnets, gateway -> aks -> sql": commas and "and" set things side by side, arrows and "to" join them. */
function readPlain(text: string, catalogues: Catalogues, provider: Provider | undefined): { chart: Flowchart; icons: Record<string, string>; unknown: string[] } | undefined {
	if (text.includes('\n') || text.length > 400) { return undefined; }
	const cloud = /\bazure\b/i.test(text) ? 'azure' : /\baws\b|\bamazon\b/i.test(text) ? 'aws' : /\bgcp\b|\bgoogle\b/i.test(text) ? 'gcp' : provider;
	const steps = text.replace(/^(?:(?:please|can you|create|make|draw|build|design|show|me|an?|the)\s+)+/i, '').replace(/\b(?:diagram|architecture)\s+(?:of|with|for)\s+/i, '').replace(/\b(?:on|in|using)\s+(?:azure|aws|amazon|gcp|google(?: cloud)?)\b/gi, '').split(/\s*(?:-+>|→|=>|\bto\b|\bthen\b|\bconnected to\b)\s*/i).map(step => step.split(/\s*(?:,|;|\+|&|\band\b|\bwith\b|\bplus\b)\s*/i).map(part => part.trim().replace(/^(?:an?|the)\s+/i, '').replace(/[.?!]+$/, '')).filter(Boolean)).filter(step => step.length);
	const chart = flow(); const icons: Record<string, string> = {}; const unknown: string[] = []; let found = 0; let before: string[] = [];
	for (const step of steps) {
		const here: string[] = [];
		for (const part of step) {
			const counted = /^(\d{1,2}|two|three|four|five|six)\s+(.+)$/i.exec(part); const count = counted ? Number(counted[1]) || ['two', 'three', 'four', 'five', 'six'].indexOf(counted[1].toLowerCase()) + 2 : 1; const name = counted ? counted[2].replace(/(?<!s)s$/i, '') : part;
			if (name.split(/\s+/).length > 5) { return undefined; }
			const options = { limit: 6 }; const match = [name, name.replace(/(?<!s)s$/i, '')].flatMap(word => [...cloud ? quickAddMatches(word, catalogues, { ...options, provider: cloud }) : [], ...quickAddMatches(word, catalogues, options)]).find(choice => choice.kind === 'resource');
			const person = /^(?:users?|clients?|customers?|people|staff|internet|browser)$/i.test(name);
			if (match || person) { found++; } else { unknown.push(name); }
			for (let copy = 1; copy <= Math.min(12, count); copy++) {
				if (chart.nodes.size >= 60) { return undefined; }
				const id = 'n' + chart.nodes.size; const label = named(name) + (count > 1 ? ' ' + copy : ''); chart.nodes.set(id, { id, text: label, shape: person ? 'terminator' : 'rounded' }); here.push(id);
				if (match?.kind === 'resource' && !person) { icons[id] = match.icon; }
			}
		}
		for (const from of before) { for (const to of here) { chart.edges.push({ from, to, arrow: true }); } } before = here;
	}
	// One unknown word is a search or a question, not a diagram.
	return found && (chart.nodes.size > 1 || !unknown.length) ? { chart, icons, unknown } : undefined;
}

export interface CodeResource { readonly address: string; readonly type: string; readonly name: string; readonly uses: readonly string[] }
export interface CodeDesign { readonly language: 'Terraform' | 'CloudFormation'; readonly resources: readonly CodeResource[] }

/** The resource blocks of some Terraform and which others each one mentions. Undefined when it is not Terraform. */
export function readTerraform(text: string): CodeDesign | undefined {
	const start = /^[ \t]*(resource|data|module)\s+"([\w-]+)"(?:\s+"([\w-]+)")?\s*\{/gm; const found: { address: string; type: string; name: string; body: string }[] = [];
	const clean = text.replace(/^[ \t]*(?:#|\/\/).*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
	for (const match of clean.matchAll(start)) {
		let depth = 1; let at = match.index + match[0].length; let quoted = false;
		for (; at < clean.length && depth; at++) { const char = clean[at]; if (char === '\\' && quoted) { at++; } else if (char === '"') { quoted = !quoted; } else if (char === '\n') { quoted = false; } else if (!quoted && char === '{') { depth++; } else if (!quoted && char === '}') { depth--; } }
		if (match[1] !== 'module' && !match[3]) { continue; }
		const [type, name] = match[1] === 'module' ? ['module', match[2]] : [match[2], match[3]]; found.push({ address: (match[1] === 'data' ? 'data.' : '') + type + '.' + name, type, name, body: clean.slice(match.index + match[0].length, at) });
	}
	if (!found.length) { return undefined; }
	return { language: 'Terraform', resources: found.slice(0, 200).map(({ body, ...item }) => ({ ...item, uses: found.filter(other => other.address !== item.address && new RegExp('(?<![\\w.-])' + other.address.replace(/\./g, '\\.') + '(?![\\w-])').test(body)).map(other => other.address) })) };
}

/** The resources of a CloudFormation template in JSON or YAML. Undefined when it is not one. */
export function readCloudFormation(text: string): CodeDesign | undefined {
	if (!/\bAWS::\w+::\w+/.test(text) || !/\bResources\b/.test(text)) { return undefined; }
	const found: { name: string; type: string; body: string }[] = [];
	try {
		const value = JSON.parse(text) as { Resources?: Record<string, { Type?: string }> };
		for (const [name, body] of Object.entries(value.Resources ?? {})) { if (typeof body?.Type === 'string') { found.push({ name, type: body.Type, body: JSON.stringify(body) }); } }
	} catch {
		const lines = text.split(/\r?\n/); let at = lines.findIndex(line => /^Resources:\s*$/.test(line)) + 1; if (!at) { return undefined; }
		let indent = 0; let open: { name: string; type: string; body: string } | undefined;
		for (; at < lines.length && !/^\S/.test(lines[at]); at++) {
			const name = /^( +)([A-Za-z0-9]+):\s*(?:#.*)?$/.exec(lines[at]); if (name && (!indent || name[1].length === indent)) { indent = name[1].length; open = { name: name[2], type: '', body: '' }; found.push(open); continue; }
			if (open) { open.body += lines[at] + '\n'; open.type ||= /^\s+Type:\s*["']?(AWS::[\w:]+)/.exec(lines[at])?.[1] ?? ''; }
		}
	}
	const known = found.filter(item => item.type).slice(0, 200);
	return { language: 'CloudFormation', resources: known.map(({ body, ...item }) => ({ ...item, address: item.name, uses: known.filter(other => other.name !== item.name && new RegExp(`(?:"Ref"\\s*:\\s*"|!Ref\\s+["']?|\\bRef:\\s*["']?|"Fn::GetAtt"\\s*:\\s*(?:\\[\\s*)?"|!GetAtt\\s+["']?|\\$\\{|DependsOn"?\\s*:\\s*["']?|^\\s*-\\s+)${other.name}(?![A-Za-z0-9])`, 'm').test(body)).map(other => other.name) })) };
}

/** Pasted Terraform as a drawing whose elements each stand for one block of it. */
export function drawTerraform(text: string, catalogues: Catalogues, makeId: () => string): Pick<Architecture, 'items' | 'connections'> | undefined {
	const code = readTerraform(text); return code && drawCode(code, catalogues, makeId, true);
}

function drawCode(code: CodeDesign, catalogues: Catalogues, makeId: () => string, linked = false) {
	const chart = flow(); const icons: Record<string, string> = {}; const ids = new Map(code.resources.map((resource, index) => [resource.address, 'r' + index]));
	const entries = new Map(Object.values(catalogues).flatMap(list => list ?? []).map(entry => [entry.type, entry]));
	for (const resource of code.resources) {
		const id = ids.get(resource.address)!; const guess = resource.type.startsWith('AWS::') ? 'aws_' + resource.type.split('::').slice(1).join(' ') : resource.type;
		const entry = entries.get(resource.type) ?? entries.get('aws_' + (resource.type.split('::').at(-1) ?? '').replace(/(?<=[a-z0-9])(?=[A-Z])/g, '_').toLowerCase()) ?? (resource.type.startsWith('AWS::') ? quickAddMatches(guess.replace(/^aws_/, '').replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' '), { aws: catalogues.aws ?? [] }, { limit: 1 }).map(choice => choice.kind === 'resource' ? choice.entry : undefined)[0] : undefined);
		chart.nodes.set(id, { id, text: resource.name, shape: 'rounded' }); if (entry) { icons[id] = entry.icon; }
		// An arrow runs from what is used to what uses it, as on the rest of the canvas.
		for (const use of resource.uses) { chart.edges.push({ from: ids.get(use)!, to: id, arrow: true }); }
	}
	const drawing = drawFlowchart(chart, { x: 0, y: 0 }, makeId, icons); if (!drawing) { return undefined; }
	const types = new Map<string, string[]>(); for (const resource of code.resources) { types.set(resource.type, [...types.get(resource.type) ?? [], resource.name]); }
	const rows = [...types].sort((a, b) => a[0].localeCompare(b[0])).map(([type, names]) => `| ${type} | ${names.join(', ')} |`);
	const [card] = cardGrid([{ kind: 'note', title: 'Overview', body: `${plural(code.resources.length, 'resource')} read from ${code.language}.\n\n| Type | Names |\n| --- | --- |\n${rows.join('\n')}`.slice(0, 19_000) }], 1, makeId);
	const at = { x: Math.min(...drawing.items.map(item => item.positions.visual.x)) - card.width - 80, y: Math.min(...drawing.items.map(item => item.positions.visual.y)) }; card.positions = { visual: at, technical: { ...at } };
	// The drawing holds one element for each resource, in the same order.
	const items = linked ? drawing.items.map((item, index) => ({ ...item, terraform: code.resources[index].address })) : drawing.items;
	return { items: [card, ...items], connections: drawing.connections };
}
