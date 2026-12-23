/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Rules about which cloud resources can be joined, each with the sentence of the official page that says so. They give
// hints without a model, check an answer key without a model, and mark the possible and impossible connections of a
// practice architecture. A rule only decides a question when the question's own table gives every fact it needs.
// Pure; unit-tested with `node --test`.

import type { Evidence, StudyAnswer, StudyQuestion } from './study.ts';

export type ResourceKind = 'virtualNetwork' | 'networkSecurityGroup' | 'routeTable' | 'networkInterface' | 'virtualMachine' | 'natGateway' | 'recoveryVault' | 'securityGroup' | 'vpc' | 'instance';
type Fact = 'region' | 'subscription' | 'network';

const KINDS: Readonly<Record<ResourceKind, { readonly one: string; readonly many: string; readonly named: RegExp; readonly like: RegExp }>> = {
	virtualNetwork: { one: 'virtual network', many: 'virtual networks', named: /^(azure )?(virtual network|vnet)s?$/i, like: /vnet/i },
	networkSecurityGroup: { one: 'network security group', many: 'network security groups', named: /^(network security group|nsg)s?( \(nsg\))?$/i, like: /nsg/i },
	routeTable: { one: 'route table', many: 'route tables', named: /^(route table|udr)s?$/i, like: /^(rt|route)/i },
	networkInterface: { one: 'network interface', many: 'network interfaces', named: /^(virtual )?(network interface( card)?|nic)s?$/i, like: /nic\d*$/i },
	virtualMachine: { one: 'virtual machine', many: 'virtual machines', named: /^(azure )?(virtual machine|vm)s?$/i, like: /vm\d*$/i },
	natGateway: { one: 'NAT gateway', many: 'NAT gateways', named: /^nat gateways?$/i, like: /nat/i },
	recoveryVault: { one: 'Recovery Services vault', many: 'Recovery Services vaults', named: /^recovery services vaults?$/i, like: /(vault|rsv)\d*$/i },
	securityGroup: { one: 'security group', many: 'security groups', named: /^(ec2 )?security groups?$/i, like: /^sg/i },
	vpc: { one: 'VPC', many: 'VPCs', named: /^(amazon |aws )?(vpc|virtual private cloud)s?$/i, like: /vpc/i },
	instance: { one: 'EC2 instance', many: 'EC2 instances', named: /^(ec2 )?instances?$/i, like: /^(ec2|instance|i-)/i },
};

export interface ConceptRule {
	readonly id: string;
	/** What gets associated, and what it is associated with. */
	readonly source: ResourceKind;
	readonly target: ResourceKind;
	/** The part of the target that takes it, as people say it. */
	readonly place: string;
	/** Facts that must be the same on both. */
	readonly same: readonly Fact[];
	readonly rule: string;
	/** Asked before anything is given away. */
	readonly ask: string;
	readonly evidence: Evidence;
	/** Has exceptions a question may be about, so it gives hints but does not decide an answer. */
	readonly hintOnly?: boolean;
}

const SUBNETS = 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-manage-subnet';
const SUBNETS_TITLE = 'Add, change, or delete a virtual network subnet';
const NICS = 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-network-interface';
const VM_NETWORK = 'https://learn.microsoft.com/en-us/azure/virtual-machines/network-overview';

/** Quotes read on 23 December 2026. */
export const CONCEPT_RULES: readonly ConceptRule[] = [
	{
		id: 'nsg-subnet', source: 'networkSecurityGroup', target: 'virtualNetwork', place: 'subnet', same: ['region', 'subscription'],
		rule: 'A network security group can be associated with a subnet when both are in the same region and the same subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which subnets a network security group can be associated with?',
		evidence: { title: SUBNETS_TITLE, url: SUBNETS, quote: 'The NSG must exist in the same subscription and location as the virtual network.' }
	},
	{
		id: 'nsg-nic', source: 'networkSecurityGroup', target: 'networkInterface', place: 'network interface', same: ['region', 'subscription'], hintOnly: true,
		rule: 'A network security group and the network interface it is associated with are in the same region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which network interfaces a network security group can be associated with?',
		evidence: { title: SUBNETS_TITLE, url: SUBNETS, quote: 'The NSG must exist in the same subscription and location as the virtual network.' }
	},
	{
		id: 'route-table-subnet', source: 'routeTable', target: 'virtualNetwork', place: 'subnet', same: ['region', 'subscription'],
		rule: 'A route table can be associated with subnets of virtual networks in the same region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which subnets a route table can be associated with?',
		evidence: { title: 'Create, change, or delete a route table', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/manage-route-table', quote: 'You can only associate a route table to subnets in virtual networks that exist in the same Azure location and subscription as the route table.' }
	},
	{
		id: 'nat-subnet', source: 'natGateway', target: 'virtualNetwork', place: 'subnet', same: ['region', 'subscription'],
		rule: 'A NAT gateway serves subnets of a virtual network in the same region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which subnets a NAT gateway can serve?',
		evidence: { title: SUBNETS_TITLE, url: SUBNETS, quote: 'The NAT gateway must exist in the same subscription and location as the virtual network.' }
	},
	{
		id: 'nic-network', source: 'networkInterface', target: 'virtualNetwork', place: 'subnet', same: ['region', 'subscription'],
		rule: 'A network interface connects to a virtual network in its own region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which virtual network a network interface can connect to?',
		evidence: { title: 'Virtual networks and virtual machines in Azure', url: VM_NETWORK, quote: 'Each NIC must be connected to a virtual network that exists in the same Azure location and subscription as the NIC.' }
	},
	{
		id: 'nic-vm', source: 'networkInterface', target: 'virtualMachine', place: 'virtual machine', same: ['region', 'subscription'],
		rule: 'A network interface can be added to a virtual machine in the same region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which virtual machine a network interface can be added to?',
		evidence: { title: 'Virtual networks and virtual machines in Azure', url: VM_NETWORK, quote: 'Each NIC attached to a VM must exist in the same location and subscription as the VM.' }
	},
	{
		id: 'vm-network', source: 'virtualMachine', target: 'virtualNetwork', place: 'subnet', same: ['region', 'subscription'],
		rule: 'A virtual machine connects to a virtual network in its own region and subscription. The resource group does not matter.',
		ask: 'Does the resource group decide which virtual network a virtual machine can connect to?',
		evidence: { title: 'Create, change, or delete a network interface', url: NICS, quote: 'Each NIC must be connected to a virtual network that exists in the same Azure location and subscription as the NIC.' }
	},
	{
		id: 'vault-vm', source: 'recoveryVault', target: 'virtualMachine', place: 'virtual machine', same: ['region'],
		rule: 'Azure Backup protects a virtual machine with a Recovery Services vault in the same region. The resource group does not matter.',
		ask: 'Does the resource group decide which virtual machines a vault can back up?',
		evidence: { title: 'Support matrix for Azure VM backups', url: 'https://learn.microsoft.com/en-us/azure/backup/backup-support-matrix-iaas', quote: 'The VM and Recovery Services vault must be in the same region.' }
	},
	{
		id: 'network-peering', source: 'virtualNetwork', target: 'virtualNetwork', place: 'virtual network', same: [], hintOnly: true,
		rule: 'Virtual networks can be peered across regions, resource groups and subscriptions, as long as their address spaces do not overlap.',
		ask: 'Do two virtual networks have to be in the same region to be peered?',
		evidence: { title: 'Azure virtual network peering overview', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-peering-overview', quote: 'Connect virtual networks across Azure regions.' }
	},
	{
		id: 'security-group-vpc', source: 'securityGroup', target: 'instance', place: 'instance', same: ['network'], hintOnly: true,
		rule: 'A security group is used by resources in its own VPC, or in other VPCs of the same Region that it has been associated with.',
		ask: 'Which part of the network does a security group belong to?',
		evidence: { title: 'Control traffic to your AWS resources using security groups', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html', quote: 'You can assign a security group to resources created in the same VPC as the security group' }
	},
];

export interface StudyResource {
	readonly name: string;
	readonly kind: ResourceKind;
	readonly region?: string;
	readonly group?: string;
	readonly subscription?: string;
	readonly network?: string;
}

const COLUMNS = {
	name: /^(resource )?name$/i, type: /^(resource )?type$/i, region: /^(azure )?(region|location)$/i, group: /^resource group( name)?$/i,
	subscription: /^subscription( name)?$/i, network: /^(vpc|virtual network|vnet|connected to)$/i
};
const plain = (text: string) => text.replaceAll('`', '').trim();
const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toLowerCase().replaceAll(/\s+/g, '') === b.toLowerCase().replaceAll(/\s+/g, '');

/** The resources a question lists in its tables. Nothing is added that the question does not say. */
export function readResources(question: StudyQuestion): StudyResource[] {
	return question.tables.flatMap(({ header, rows }) => {
		const column = (wanted: RegExp) => header.findIndex(cell => wanted.test(plain(cell)));
		const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, wanted]) => [key, column(wanted)])) as Record<keyof typeof COLUMNS, number>;
		if (at.name < 0) { return []; }
		return rows.flatMap(row => {
			const cell = (index: number) => plain(row[index] ?? '') || undefined;
			const name = cell(at.name);
			const type = cell(at.type);
			// Without a type column the name has to say it: "VNet1".
			const kind = name && (Object.keys(KINDS) as ResourceKind[]).find(kind => type ? KINDS[kind].named.test(type) : KINDS[kind].like.test(name));
			return name && kind ? [{ name, kind, region: cell(at.region), group: cell(at.group), subscription: cell(at.subscription), network: cell(at.network) }] : [];
		});
	});
}

const mentions = (text: string, name: string) => new RegExp(`(^|[^\\w-])${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text);
const JOINS = /\b(associat|attach|connect|assign|appl(?:y|ied)|link|add|join|back(?:ing)? up|backup|protect|use|peer|deploy|serve)/i;

export interface Candidate {
	readonly resource: StudyResource;
	/** Undefined when the question does not give a fact the rule needs. */
	readonly possible: boolean | undefined;
	readonly because: string;
}
export interface Concept {
	readonly rule: ConceptRule;
	readonly source: StudyResource;
	readonly candidates: readonly Candidate[];
	/** The question also says something that does not decide it. */
	readonly distractor?: 'resource group';
}

/** Which rule a question is about, with every resource it could be about. */
export function findConcept(question: StudyQuestion): Concept | undefined {
	const resources = readResources(question);
	if (resources.length < 2 || !JOINS.test(question.prompt)) { return undefined; }
	const asked = resources.filter(resource => mentions(question.prompt, resource.name));
	// "To which network can you connect NIC1?" names the source; "What can you connect to VNet1?" names the target.
	for (const source of asked) {
		for (const rule of CONCEPT_RULES) {
			const targets = resources.filter(resource => resource.kind === rule.target && resource !== source);
			if (rule.source !== source.kind || !targets.length) { continue; }
			const said = [question.prompt, ...question.options.map(option => option.text), ...question.statements.map(statement => statement.text)].join('\n');
			// Of two rules for the same source, the one whose targets the options name.
			if (!targets.some(target => mentions(said, target.name)) && !new RegExp(KINDS[rule.target].one, 'i').test(said)) { continue; }
			return {
				rule, source,
				candidates: targets.map(resource => judge(rule, source, resource)),
				...(resources.some(resource => resource.group) ? { distractor: 'resource group' as const } : {})
			};
		}
	}
	return undefined;
}

function judge(rule: ConceptRule, source: StudyResource, resource: StudyResource): Candidate {
	const differs = rule.same.find(fact => source[fact] && resource[fact] && !same(source[fact], resource[fact]));
	if (differs) {
		return { resource, possible: false, because: `${resource.name} is in ${resource[differs]}, ${source.name} is in ${source[differs]}.` };
	}
	// One subscription for everything is usually said in words, not in the table. A region has to be there.
	const missing = rule.same.find(fact => fact !== 'subscription' && !(source[fact] && resource[fact]));
	if (missing) { return { resource, possible: undefined, because: `The question does not give the ${missing} of both.` }; }
	const shared = rule.same.find(fact => source[fact]);
	return { resource, possible: true, because: shared ? `${resource.name} and ${source.name} are both in ${source[shared]}.` : rule.rule };
}

/** Three steps that lead to the answer without giving it: what it is about, what does not decide it, and where to look. */
export function conceptHints(concept: Concept): string[] {
	const { rule, source, distractor } = concept;
	const { one } = KINDS[source.kind];
	const { many } = KINDS[rule.target];
	return [
		`This is about a ${one} and the ${rule.place === KINDS[rule.target].one ? many : `${rule.place}s of ${many}`}, and about what has to match before the two can be joined. Which columns of the table could decide that?`,
		`${rule.ask}${distractor ? ` Look at ${source.name} and ask yourself what a ${distractor} is for.` : ''}`,
		rule.same.length ? `Compare the ${rule.same[0] === 'network' ? 'network' : rule.same[0]} of ${source.name} with the ${rule.same[0] === 'network' ? 'network' : rule.same[0]} of each of the ${many}.` : 'Look at the address spaces, not at the regions.',
	];
}

const escapeWords = /minimi[sz]e (?:the )?(?:costs?|administrative effort|downtime|data loss|the number of [\w ]{3,30})|(?:least|minimum) (?:privileged?|administrative effort|amount of [\w ]{3,30}|number of [\w ]{3,30}|expensive)|most cost[- ]effective|lowest cost|highest availability|as soon as possible|automatically|without [\w ]{4,40}|must (?:be|not|have|use|remain) [\w ]{3,40}|\b(?:NOT|EXCEPT|ONLY)\b/g;

/** Hints for a question no rule covers: the words that narrow it, taken from the question itself. */
export function wordHint(question: StudyQuestion): string | undefined {
	const found = [...new Set([...`${question.scenario}\n${question.prompt}`.matchAll(escapeWords)].map(match => match[0].trim()))].slice(0, 4);
	return found.length ? `These words narrow it down: ${found.map(words => `"${words}"`).join(', ')}. Which options do not meet them?` : undefined;
}

export interface Solved {
	readonly answer: StudyAnswer;
	/** Why each option is right or wrong. */
	readonly why: Readonly<Record<string, string>>;
	readonly note: string;
	readonly evidence: Evidence;
}

/**
 * Works a question out from its table and a rule. Only when every candidate is certain, and exactly one option names the
 * possible ones and nothing else.
 */
export function solve(question: StudyQuestion, concept = findConcept(question)): Solved | undefined {
	if (!concept || concept.rule.hintOnly || question.kind !== 'singleChoice' || concept.candidates.some(candidate => candidate.possible === undefined)) { return undefined; }
	const names = concept.candidates.map(candidate => candidate.resource.name);
	const possible = concept.candidates.filter(candidate => candidate.possible);
	const why: Record<string, string> = {};
	const right: string[] = [];
	for (const option of question.options) {
		const named = /\b(all|any|every)\b/i.test(option.text) && !names.some(name => mentions(option.text, name)) ? names : names.filter(name => mentions(option.text, name));
		const none = /\b(none|cannot|no (?:subnets?|virtual networks?))\b/i.test(option.text) && !named.length;
		if (!named.length && !none) { return undefined; }
		const wrong = concept.candidates.filter(candidate => named.includes(candidate.resource.name) && !candidate.possible);
		const missed = possible.filter(candidate => !named.includes(candidate.resource.name));
		if (!wrong.length && !missed.length) { right.push(option.id); }
		why[option.id] = wrong.length ? wrong.map(candidate => candidate.because).join(' ') : (missed.length ? missed : possible).map(candidate => candidate.because).join(' ');
	}
	return right.length === 1 ? {
		answer: { type: 'options', ids: right }, why, evidence: concept.rule.evidence,
		note: `${concept.rule.rule} ${possible.map(candidate => candidate.because).join(' ') || 'None of the listed ones match.'}`
	} : undefined;
}
