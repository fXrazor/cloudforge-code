/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A practice architecture from a study question: its networks, resource groups and the resource that is to be
// associated, as Terraform and a board. What the question says is kept as it says it. What it leaves out (address
// spaces, subnet names) is made up and marked as such, in the code and on the board. The possible associations are
// drawings, which never become Terraform; the association itself is only written once the answer has been shown.
// Everything is worked out here, without a model, so the same question always gives the same board. Pure; unit-tested
// with `node --test`.

import { findConcept, readResources, type Candidate, type Concept, type ResourceKind, type StudyResource } from './conceptRules.ts';
import type { StudyQuestion } from './study.ts';

export interface StudyLab {
	readonly name: string;
	readonly files: readonly { readonly fileName: string; readonly contents: string }[];
	/** In the form of a template's layout.json (studio/src/templateLayout.ts). */
	readonly layout: unknown;
}

interface Joined {
	readonly type: string;
	/** Settings besides name, resource group and location. */
	readonly settings: string;
	readonly association: string;
	readonly key: string;
	/** Can serve subnets of one virtual network only. */
	readonly oneNetwork?: boolean;
}
const SOURCES: Partial<Record<ResourceKind, Joined>> = {
	networkSecurityGroup: { type: 'azurerm_network_security_group', settings: '', association: 'azurerm_subnet_network_security_group_association', key: 'network_security_group_id' },
	routeTable: { type: 'azurerm_route_table', settings: '', association: 'azurerm_subnet_route_table_association', key: 'route_table_id' },
	natGateway: { type: 'azurerm_nat_gateway', settings: '  sku_name            = "Standard"\n', association: 'azurerm_subnet_nat_gateway_association', key: 'nat_gateway_id', oneNetwork: true }
};

/** Whether this question can become a practice architecture: subnets of Azure networks, with a region for each part. */
export function labConcept(question: StudyQuestion): Concept | undefined {
	const concept = findConcept(question);
	return concept && SOURCES[concept.source.kind] && concept.rule.target === 'virtualNetwork' && concept.source.region && concept.candidates.every(candidate => candidate.possible !== undefined) && concept.candidates.length <= 8 ? concept : undefined;
}

const slug = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_+|_+$/g, '').replace(/^(?=\d)/, 'r');
const region = (name: string) => name.toLowerCase().replaceAll(/[^a-z0-9]/g, '');
/** One line, for a comment. */
const line = (text: string) => text.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, ' ');
const quoted = (text: string) => JSON.stringify(line(text)).replaceAll(/[$%](?=\{)/g, sign => sign + sign);

/** What a design element takes on the board. The sizes follow the spacing of Design mode (studio/src/autoLayout.ts). */
const SIZE = { icon: 52, iconCell: 140, subnet: { width: 320, height: 170 }, padX: 36, padTop: 76, padBottom: 32, rowGap: 36, frame: { pad: 40, title: 64 }, columnGap: 150, source: 320, card: { width: 420, line: 19 } } as const;
const PENDING = '#7d8590', REFUSED = '#e03131', REAL = '#2b8a3e';

/** What both the Terraform and the board are made from. */
function planLab(question: StudyQuestion, concept: Concept, shown: boolean) {
	const { source, candidates } = concept;
	const joined = SOURCES[source.kind]!;
	const wanted = new Set([source.name, ...candidates.map(candidate => candidate.resource.name)]);
	const parts = readResources(question).filter(resource => wanted.has(resource.name));
	const groupOf = (resource: StudyResource) => resource.group ?? 'rg-practice';
	const groups = new Map<string, StudyResource[]>();
	for (const resource of parts) { groups.set(groupOf(resource), [...groups.get(groupOf(resource)) ?? [], resource]); }
	const valid = candidates.filter(candidate => candidate.possible).slice(0, joined.oneNetwork ? 1 : undefined);

	// Terraform names, unique whatever the question calls things.
	const names = new Map<string, string>();
	const taken = new Set<string>();
	const local = (key: string, text: string) => {
		const known = names.get(key);
		if (known) { return known; }
		const base = slug(text) || 'item';
		let name = base;
		for (let n = 2; taken.has(name); n++) { name = `${base}_${n}`; }
		taken.add(name);
		names.set(key, name);
		return name;
	};
	const groupName = (group: string) => local('group:' + group, group);
	const partName = (resource: StudyResource) => local('part:' + resource.name, resource.name);
	const at = {
		group: (group: string) => `azurerm_resource_group.${groupName(group)}`,
		network: (resource: StudyResource) => `azurerm_virtual_network.${partName(resource)}`,
		subnet: (resource: StudyResource) => `azurerm_subnet.${partName(resource)}`,
		source: `${joined.type}.${partName(source)}`,
		association: (resource: StudyResource) => `${joined.association}.${partName(resource)}`
	};
	return { question, concept, shown, joined, groups, valid, at, groupOf, local: { group: groupName, part: partName } };
}
type Plan = ReturnType<typeof planLab>;

export function studyLab(question: StudyQuestion, shown: boolean, code?: string): StudyLab | undefined {
	const concept = labConcept(question);
	if (!concept) { return undefined; }
	const plan = planLab(question, concept, shown);
	const number = question.source.number ? ` question ${question.source.number}` : '';
	return {
		name: `${code ?? 'Practice'}${number}: ${concept.source.name}`.replaceAll(/[^\w -]/g, '').slice(0, 60) + (shown ? ' answer' : ''),
		files: [{ fileName: 'main.tf', contents: terraform(plan) }, { fileName: 'versions.tf', contents: VERSIONS }],
		layout: board(plan)
	};
}

function terraform({ concept: { source, candidates }, shown, joined, groups, valid, at, groupOf, local }: Plan): string {
	const networks = candidates.map(candidate => candidate.resource);
	const blocks: string[] = ['# A practice architecture for a study question. Nothing here has been deployed.'];
	for (const [group, members] of groups) {
		const regions = [...new Set(members.map(member => member.region!))];
		blocks.push(`${members[0].group ? '' : '# The question names no resource group, so this one is made up.\n'}resource "azurerm_resource_group" "${local.group(group)}" {\n  name     = ${quoted(group)}\n  location = ${quoted(region(regions[0]))} # Made up: the question gives the regions of the resources, not of their groups.\n}`);
	}
	const common = (resource: StudyResource) => `  name                = ${quoted(resource.name)}\n  resource_group_name = ${at.group(groupOf(resource))}.name\n  location            = ${quoted(region(resource.region!))}\n`;
	networks.forEach((network, i) => {
		blocks.push(`resource "azurerm_virtual_network" "${local.part(network)}" {\n${common(network)}  address_space       = ["10.${i + 1}.0.0/16"] # Made up: the question gives no address spaces.\n}`);
		blocks.push(`# Made up: the question speaks of the subnets of ${line(network.name)} without naming them.\nresource "azurerm_subnet" "${local.part(network)}" {\n  name                 = "example-subnet"\n  resource_group_name  = ${at.group(groupOf(network))}.name\n  virtual_network_name = ${at.network(network)}.name\n  address_prefixes     = ["10.${i + 1}.1.0/24"]\n}`);
	});
	blocks.push(`resource "${joined.type}" "${local.part(source)}" {\n${common(source)}${joined.settings}}`);
	if (shown) {
		for (const { resource, because } of valid) {
			blocks.push(`# ${line(because)}\nresource "${joined.association}" "${local.part(resource)}" {\n  subnet_id${' '.repeat(Math.max(1, joined.key.length - 8))}= ${at.subnet(resource)}.id\n  ${joined.key} = ${at.source}.id\n}`);
		}
	}
	return blocks.join('\n\n') + '\n';
}

/**
 * The resource that is to be associated stands between the networks of other regions, on its left, and those of its own
 * region, on its right, so that no line has to cross a box or a title. `room` is the extra width that takes on each side.
 */
function board(plan: Plan, room?: { readonly left: number; readonly right: number }): unknown {
	const { question, concept, shown, groups, valid, at, groupOf } = plan;
	const { rule, source, candidates } = concept;
	// A resource group can hold resources of several regions. Then no frame can stand for a region, and each resource names its own.
	const mixed = [...groups.values()].some(members => new Set(members.map(member => region(member.region!))).size > 1);
	const label = (resource: StudyResource) => mixed ? `${resource.name} (${resource.region})` : resource.name;
	const subnet = { width: SIZE.subnet.width + (mixed ? 110 : 0), height: SIZE.subnet.height };
	const box = { width: subnet.width + SIZE.padX * 2, height: subnet.height + SIZE.padTop + SIZE.padBottom };
	const groupWidth = box.width + SIZE.padX * 2;
	const resources: Record<string, { readonly position: { readonly x: number; readonly y: number } } & Record<string, unknown>> = {};
	const items: Record<string, unknown>[] = [];
	const page = (body: string) => ({ kind: 'note', body });
	const isNetwork = (resource: StudyResource) => resource.kind === 'virtualNetwork';
	const networksOf = (group: string) => groups.get(group)!.filter(isNetwork);
	const stack = (heights: readonly number[]) => heights.reduce((sum, height, i) => sum + (i ? SIZE.rowGap : 0) + height, 0);
	const groupHeight = (group: string) => SIZE.padTop + SIZE.padBottom + Math.max(SIZE.iconCell, stack(networksOf(group).map(() => box.height)));
	const placeNetworks = (group: string, x: number, y: number) => {
		let top = y + SIZE.padTop;
		for (const network of networksOf(group)) {
			const candidate = candidates.find(candidate => candidate.resource.name === network.name)!;
			resources[at.network(network)] = { label: label(network), position: { x: x + SIZE.padX, y: top }, containerSize: box, visualParent: at.group(group), doc: page(`${network.name} is in ${network.region}. Its address space is made up: the question does not give one.`) };
			resources[at.subnet(network)] = { label: 'Example', position: { x: x + SIZE.padX * 2, y: top + SIZE.padTop }, containerSize: subnet, visualParent: at.network(network), doc: page('An example subnet. The question speaks of the subnets of this network without naming them.') };
			if (shown && valid.includes(candidate)) {
				resources[at.association(network)] = { label: 'Association', position: { x: x + SIZE.padX * 2 + (subnet.width - SIZE.icon) / 2, y: top + SIZE.padTop + 66 }, visualParent: at.subnet(network), doc: page(`${candidate.because} This is the real association, and it is in the Terraform.`) };
			}
			top += box.height + SIZE.rowGap;
		}
	};
	const placeGroup = (group: string, x: number, y: number, width: number) => {
		resources[at.group(group)] = { label: group, position: { x, y }, containerSize: { width, height: groupHeight(group) }, visualParent: null };
	};
	/** Groups below each other. Returns where they end. */
	const placeColumn = (column: readonly string[], x: number, y: number) => {
		for (const group of column) {
			placeGroup(group, x, y, groupWidth);
			placeNetworks(group, x, y);
			y += groupHeight(group) + SIZE.rowGap;
		}
		return y - SIZE.rowGap;
	};
	const inset = SIZE.frame.pad;
	const title = SIZE.frame.title;
	const own = groupOf(source);
	const isOwn = (group: string) => region(groups.get(group)![0].region!) === region(source.region!);
	const others = [...groups.keys()].filter(group => group !== own && (mixed || !isOwn(group)));
	const near = [...groups.keys()].filter(group => group !== own && !others.includes(group));
	const frame = (name: string, column: readonly string[], x: number, y: number, width: number, height: number) => items.push({ id: `region-${region(name)}`, kind: 'frame', text: `Region: ${name}`, position: { x, y }, width, height, members: column.map(at.group) });

	let bottom: number = title;
	let y: number = title;
	if (mixed) {
		bottom = others.length ? placeColumn(others, inset, title) : title;
	} else {
		for (const name of new Set(others.map(group => region(groups.get(group)![0].region!)))) {
			const column = others.filter(group => region(groups.get(group)![0].region!) === name);
			const end = placeColumn(column, inset * 2, y + title) + inset;
			frame(groups.get(column[0])![0].region!, column, inset, y, groupWidth + inset * 2, end - y);
			bottom = end;
			y = end + SIZE.rowGap;
		}
	}
	const pad = mixed ? 0 : inset;
	const left = inset + (others.length ? groupWidth + pad * 2 + SIZE.columnGap + (room?.left ?? 0) : 0) + pad;
	const top = title + (mixed ? 0 : title);
	// Its group holds networks of its own, or stands beside those of its region.
	const inside = networksOf(own).length > 0;
	const sourceWidth = SIZE.source + (inside ? (room?.right ?? 0) * 2 : 0);
	const ownWidth = inside ? sourceWidth + groupWidth : sourceWidth;
	const rightHeight = inside ? stack([own, ...near].map(groupHeight)) : Math.max(groupHeight(own), stack(near.map(groupHeight)));
	const height = Math.max(rightHeight, bottom - pad - top);
	const start = top + (height - rightHeight) / 2;
	const ownTop = inside ? start : top + (height - groupHeight(own)) / 2;
	placeGroup(own, left, ownTop, ownWidth);
	if (inside) { placeNetworks(own, left + sourceWidth, ownTop); }
	const content = SIZE.padTop + (groupHeight(own) - SIZE.padTop - SIZE.padBottom - SIZE.iconCell) / 2 + 10;
	resources[at.source] = { label: label(source), position: { x: left + (sourceWidth - SIZE.icon) / 2, y: ownTop + content }, visualParent: at.group(own) };
	const nearLeft = left + sourceWidth + (inside ? 0 : SIZE.columnGap + (room?.right ?? 0));
	placeColumn(near, nearLeft, inside ? start + groupHeight(own) + SIZE.rowGap : start);
	const right = Math.max(left + ownWidth, near.length ? nearLeft + groupWidth : 0) + pad;
	if (!mixed) { frame(source.region!, [own, ...near], left - pad, title, right - left + pad, height + title + pad); }
	bottom = Math.max(bottom, top + height + pad);
	if (!room) {
		// A line leaves from the side when its end is further away sideways than up or down, so far-off networks need more room.
		const from = resources[at.source].position;
		const wanted = { left: 0, right: 0 };
		for (const { resource } of candidates) {
			const to = resources[at.subnet(resource)].position;
			const away = Math.max(to.y - (from.y + SIZE.icon), from.y - (to.y + subnet.height));
			const side = to.x > from.x ? 'right' : 'left';
			wanted[side] = Math.max(wanted[side], away - (side === 'right' ? to.x - (from.x + SIZE.icon) : from.x - (to.x + subnet.width)) + 10);
		}
		if (wanted.left || wanted.right) { return board(plan, wanted); }
	}
	const subscription = source.subscription ?? /subscriptions? (?:named|called) `?([\w-]{1,64})/i.exec(question.scenario)?.[1];
	// The frame around everything comes first, so it lies behind the regions.
	items.unshift({ id: 'subscription', kind: 'frame', scope: 'subscription', text: subscription ?? 'Azure subscription', position: { x: 0, y: 0 }, width: right + inset, height: bottom + inset, members: mixed ? [...groups.keys()].map(at.group) : items.map(item => `item:${item.id as string}`) });
	const body = guide(concept, valid, shown, at.source);
	items.push({
		id: 'lab-guide', kind: 'shape', shape: 'rectangle', card: true, text: shown ? 'What this shows' : 'Your turn', width: SIZE.card.width, height: cardHeight(body),
		position: { x: right + inset + SIZE.frame.pad, y: 0 }, doc: { kind: 'runbook', body }
	});

	const connections = candidates.map(candidate => ({
		source: at.source, target: at.subnet(candidate.resource), routing: 'curve', endArrow: true, width: 2,
		...(!shown ? { label: 'Possible?', pattern: 'dashed', stroke: PENDING }
			: valid.includes(candidate) ? { label: `Associated: same ${rule.same[0]}`, pattern: 'solid', stroke: REAL }
				: { label: candidate.possible ? 'Possible too, not made' : `Not possible: other ${rule.same.find(fact => source[fact] && candidate.resource[fact] && source[fact] !== candidate.resource[fact]) ?? rule.same[0]}`, pattern: 'dashed', stroke: candidate.possible ? PENDING : REFUSED })
	}));
	return { schemaVersion: '1.0.0', resources, items, connections };
}

/** Tall enough for the whole text at the card's width, so nothing is cut off. */
const cardHeight = (body: string) => 76 + body.split('\n').reduce((height, line) => height + (line ? Math.ceil((line.replaceAll(/\]\([^)]*\)/g, '').length + 1) / 62) * SIZE.card.line : 8), 0);

/** The provider version of the built-in templates. */
const VERSIONS = `terraform {
  required_version = ">= 1.10.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.14"
    }
  }
}

provider "azurerm" {
  features {}
}
`;

function guide({ rule, source, candidates }: Concept, valid: readonly Candidate[], shown: boolean, address: string): string {
	const made = '**Made up for this exercise:** the address spaces, the example subnets and the regions of the resource groups. The question does not give them.';
	const legend = shown
		? 'The **green** line is a real association. It is in the Terraform. **Red dashed** lines are drawings of what Azure refuses. They are not in the Terraform and are never deployed.'
		: 'Learning mode: the dashed lines are the possible associations, without saying which one is right. They are drawings, not Terraform.';
	const steps = shown ? [
		`Read why the other ${candidates.length - valid.length === 1 ? 'one is' : 'ones are'} refused: select a red line and compare the regions.`,
		valid.length ? `Open **main.tf** and find the association. Which line refers to \`${address}\`?` : `Nothing here can be associated with ${source.name}. Say what would have to change first.`,
		'Run **Validate** and read what it says.', 'Ask the tutor for the command that shows the association in Azure.'
	] : [
		`Which resources are in the same ${rule.same[0] ?? 'network'} as ${source.name}?`, rule.ask, 'Choose the association you think is right, then answer the question in the Quiz tab.', 'After that, build it again to see the answer on the board and in the Terraform.'
	];
	return [...(shown ? [rule.rule, ...candidates.map(candidate => `- ${candidate.because}`), `Source: [${rule.evidence.title}](${rule.evidence.url})`] : []), legend, made, '### Exercises', ...steps.map(step => `- [ ] ${step}`)]
		.reduce((text, line, i, all) => text + (i ? line.startsWith('- ') && all[i - 1].startsWith('- ') ? '\n' : '\n\n' : '') + line, '');
}
