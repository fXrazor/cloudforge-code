/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// "Build an Azure VM" without waiting for a model. A plain request for one resource names everything there is to
// know, so CloudForge takes the checked blocks from its library, fits them to the open architecture and makes the
// build call itself. Everything else goes to the model. No `vscode` import, so the tests run in Node.

import { asksForDrawing, designDrawingAsked, DRAWING_GUIDANCE, drawingIn, type DesignDrawing } from '../canvas/drawingRequest.ts';
import { planTemplateImport, type HclFile } from '../templates/importPlan.ts';
import { readAttributes, scanTerraformBlocks } from '../templates/hclScan.ts';
import { asksForChange, asksForDesign, asksForSeveral, proposalIn, type BridgePart, type BridgeRequest } from './aiStudioModel.ts';
import { withoutAttached } from './examQuestion.ts';
import type { Amounts } from './library.ts';

export type Cloud = 'azurerm' | 'aws' | 'google';

const PLAIN = /^\W*(?:(?:hi|hello|hey|please|ok|okay|now)\b[\s,.!]*)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i(?:'d like| want| need)(?: you)? to\s+|let'?s\s+)?(?:build|create|add|make|draw|set up|put)\s+(?:me\s+|us\s+)?(?:(?:an?|one|the)\s+)?(?:(?:new|single|simple|basic)\s+)?(?<thing>[a-z0-9 ]+?)(?:\s+(?:in|on|to)\s+(?:(?:the|my|this)\s+)?(?<where>azure|aws|amazon|google cloud|google|gcp|canvas|architecture|diagram))?(?:\s+(?:please|for me|now))*[\s.!]*$/i;
const CLOUD_WORDS: readonly (readonly [RegExp, Cloud])[] = [[/\b(?:microsoft )?azure\b/, 'azurerm'], [/\b(?:amazon|aws)\b/, 'aws'], [/\b(?:google cloud|google|gcp)\b/, 'google']];

/** What people call a resource, and its type in each cloud. Any other name is tried as the type itself: "key vault" is `azurerm_key_vault`. */
const CALLED: readonly (readonly [RegExp, Readonly<Record<Cloud, string>>])[] = [
	[/^(?:(?:linux ubuntu|ubuntu linux|linux|ubuntu) )?(?:vm|virtual machine|server|instance)$|^(?:ec2|compute)(?: instance)?$/, { azurerm: 'azurerm_linux_virtual_machine', aws: 'aws_instance', google: 'google_compute_instance' }],
	[/^windows (?:vm|virtual machine|server)$/, { azurerm: 'azurerm_windows_virtual_machine', aws: '', google: '' }],
	[/^(?:vnet|vpc|network|virtual network)$/, { azurerm: 'azurerm_virtual_network', aws: 'aws_vpc', google: 'google_compute_network' }],
	[/^(?:subnet|subnetwork)$/, { azurerm: 'azurerm_subnet', aws: 'aws_subnet', google: 'google_compute_subnetwork' }],
	[/^(?:storage|storage account|blob storage|(?:s3 |storage |cloud storage )?bucket|s3)$/, { azurerm: 'azurerm_storage_account', aws: 'aws_s3_bucket', google: 'google_storage_bucket' }],
	[/^(?:aks|eks|gke|kubernetes)(?: cluster)?$/, { azurerm: 'azurerm_kubernetes_cluster', aws: 'aws_eks_cluster', google: 'google_container_cluster' }],
	[/^(?:nsg|(?:network )?security group)$/, { azurerm: 'azurerm_network_security_group', aws: 'aws_security_group', google: 'google_compute_firewall' }],
	[/^(?:(?:azure |ms)?sql(?: server)?(?: database| db)?)$/, { azurerm: 'azurerm_mssql_database', aws: '', google: '' }],
	[/^(?:postgres|postgresql|rds)(?: server| database| db)?$/, { azurerm: 'azurerm_postgresql_flexible_server', aws: 'aws_db_instance', google: 'google_sql_database_instance' }],
	[/^mysql(?: server| database| db)?$/, { azurerm: 'azurerm_mysql_flexible_server', aws: 'aws_db_instance', google: 'google_sql_database_instance' }],
	[/^(?:key vault|secrets? manager)$/, { azurerm: 'azurerm_key_vault', aws: 'aws_secretsmanager_secret', google: 'google_secret_manager_secret' }],
	[/^(?:private|vpc) endpoint$/, { azurerm: 'azurerm_private_endpoint', aws: 'aws_vpc_endpoint', google: '' }],
	[/^app(?:lication)? gateway$/, { azurerm: 'azurerm_application_gateway', aws: '', google: '' }],
	[/^(?:web app|app service)$/, { azurerm: 'azurerm_linux_web_app', aws: '', google: '' }],
	[/^(?:function app|lambda|lambda function|cloud function)$/, { azurerm: 'azurerm_linux_function_app', aws: 'aws_lambda_function', google: 'google_cloudfunctions2_function' }],
	[/^(?:public ip|elastic ip|eip)$/, { azurerm: 'azurerm_public_ip', aws: 'aws_eip', google: 'google_compute_address' }],
	[/^(?:load balancer|alb|nlb)$/, { azurerm: 'azurerm_lb', aws: 'aws_lb', google: 'google_compute_forwarding_rule' }],
	[/^nat gateway$/, { azurerm: 'azurerm_nat_gateway', aws: 'aws_nat_gateway', google: 'google_compute_router_nat' }],
	[/^bastion(?: host)?$/, { azurerm: 'azurerm_bastion_host', aws: '', google: '' }],
	[/^(?:azure |cloud )?firewall$/, { azurerm: 'azurerm_firewall', aws: 'aws_networkfirewall_firewall', google: 'google_compute_firewall' }],
	[/^route table$/, { azurerm: 'azurerm_route_table', aws: 'aws_route_table', google: '' }],
	[/^(?:nic|network interface)$/, { azurerm: 'azurerm_network_interface', aws: 'aws_network_interface', google: '' }],
	[/^(?:managed disk|data disk|ebs|ebs volume|persistent disk)$/, { azurerm: 'azurerm_managed_disk', aws: 'aws_ebs_volume', google: 'google_compute_disk' }],
	[/^(?:redis|redis cache|elasticache)$/, { azurerm: 'azurerm_redis_cache', aws: 'aws_elasticache_cluster', google: 'google_redis_instance' }],
	[/^(?:cosmos|cosmos db|cosmosdb|dynamodb)$/, { azurerm: 'azurerm_cosmosdb_account', aws: 'aws_dynamodb_table', google: '' }],
	[/^(?:container app|cloud run|ecs(?: cluster)?)$/, { azurerm: 'azurerm_container_app', aws: 'aws_ecs_cluster', google: 'google_cloud_run_v2_service' }],
	[/^(?:container instance|aci)$/, { azurerm: 'azurerm_container_group', aws: '', google: '' }],
	[/^(?:container registry|acr|ecr|artifact registry)$/, { azurerm: 'azurerm_container_registry', aws: 'aws_ecr_repository', google: 'google_artifact_registry_repository' }],
	[/^(?:log analytics(?: workspace)?|cloudwatch(?: log group)?)$/, { azurerm: 'azurerm_log_analytics_workspace', aws: 'aws_cloudwatch_log_group', google: '' }],
	[/^(?:app(?:lication)? insights)$/, { azurerm: 'azurerm_application_insights', aws: '', google: '' }],
	[/^(?:managed identity|iam role|service account)$/, { azurerm: 'azurerm_user_assigned_identity', aws: 'aws_iam_role', google: 'google_service_account' }],
	[/^private dns(?: zone)?$/, { azurerm: 'azurerm_private_dns_zone', aws: 'aws_route53_zone', google: 'google_dns_managed_zone' }],
	[/^(?:dns zone|route ?53)$/, { azurerm: 'azurerm_dns_zone', aws: 'aws_route53_zone', google: 'google_dns_managed_zone' }],
	[/^(?:service bus|sqs(?: queue)?|pub ?sub(?: topic)?)$/, { azurerm: 'azurerm_servicebus_namespace', aws: 'aws_sqs_queue', google: 'google_pubsub_topic' }],
	[/^(?:event hub|sns(?: topic)?)$/, { azurerm: 'azurerm_eventhub_namespace', aws: 'aws_sns_topic', google: 'google_pubsub_topic' }],
	[/^(?:api management|apim|api gateway)$/, { azurerm: 'azurerm_api_management', aws: 'aws_apigatewayv2_api', google: '' }],
	[/^(?:front door|cloudfront|cdn)$/, { azurerm: 'azurerm_cdn_frontdoor_profile', aws: 'aws_cloudfront_distribution', google: '' }],
	[/^(?:internet gateway|igw)$/, { azurerm: '', aws: 'aws_internet_gateway', google: '' }],
	[/^vpn gateway$/, { azurerm: 'azurerm_virtual_network_gateway', aws: 'aws_vpn_gateway', google: 'google_compute_ha_vpn_gateway' }],
	[/^(?:waf|web application firewall|cloud armor)$/, { azurerm: 'azurerm_web_application_firewall_policy', aws: 'aws_wafv2_web_acl', google: 'google_compute_security_policy' }],
	[/^app service plan$/, { azurerm: 'azurerm_service_plan', aws: '', google: '' }],
	[/^sql server$/, { azurerm: 'azurerm_mssql_server', aws: '', google: '' }],
	[/^container app environment$/, { azurerm: 'azurerm_container_app_environment', aws: '', google: '' }],
	[/^event grid$/, { azurerm: 'azurerm_eventgrid_topic', aws: '', google: '' }],
	[/^eks node group$/, { azurerm: '', aws: 'aws_eks_node_group', google: '' }],
	[/^cloud sql$/, { azurerm: '', aws: '', google: 'google_sql_database_instance' }],
	[/^memorystore$/, { azurerm: '', aws: '', google: 'google_redis_instance' }],
	[/^bigquery(?: dataset)?$/, { azurerm: '', aws: '', google: 'google_bigquery_dataset' }],
	[/^firestore(?: database)?$/, { azurerm: '', aws: '', google: 'google_firestore_database' }]
];
/** Cloud-neutral Kubernetes and Entra ID terms recognized by `namedTypes` so checked examples and schemas are pre-attached. */
const EXTRA_TYPES: readonly (readonly [RegExp, string])[] = [
	[/^(?:entra(?: id)? )?(?:app registration|enterprise app)$/, 'azuread_application'],
	[/^entra(?: id)? (?:security )?group$/, 'azuread_group'],
	[/^service principal$/, 'azuread_service_principal'],
	[/^(?:k8s|kubernetes) deployment$/, 'kubernetes_deployment_v1'],
	[/^(?:k8s|kubernetes) service$/, 'kubernetes_service_v1'],
	[/^(?:k8s|kubernetes) ingress$/, 'kubernetes_ingress_v1'],
	[/^(?:k8s|kubernetes) namespace$/, 'kubernetes_namespace_v1'],
	[/^(?:k8s|kubernetes) configmap$/, 'kubernetes_config_map_v1'],
	[/^(?:k8s|kubernetes) secret$/, 'kubernetes_secret_v1'],
	[/^(?:k8s|kubernetes) statefulset$/, 'kubernetes_stateful_set_v1'],
	[/^(?:k8s|kubernetes) network policy$/, 'kubernetes_network_policy_v1']
];
const ONLY_IN: readonly (readonly [RegExp, Cloud])[] = [
	[/^(?:vnet|nsg|aks|acr|aci|apim|bastion|cosmos|cosmosdb|key vault|front door|log analytics|app(?:lication)? insights|service bus|event hub|event grid|app service plan|container app environment|managed identity)\b/, 'azurerm'],
	[/^(?:ec2|s3|eks|lambda|alb|nlb|eip|ebs|ecr|rds|sqs|sns|dynamodb|elasticache|cloudfront|cloudwatch|route ?53|ecs|igw|internet gateway)\b/, 'aws'],
	[/^(?:gke|cloud run|cloud function|cloud sql|cloud armor|memorystore|bigquery|firestore|artifact registry|persistent disk)\b/, 'google']
];

const NUMBERS: readonly string[] = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const COUNTED = new RegExp(`^(?<many>\\d{1,3}|${NUMBERS.join('|')})(?: x)? (?<rest>.*[a-z])$`);

/** How many of one thing a plain request asks for: "5 vms" is five times a vm. */
function counted(thing: string): { readonly thing: string; readonly many: number } | undefined {
	const found = COUNTED.exec(thing)?.groups;
	if (!found) { return { thing, many: 1 }; }
	const many = NUMBERS.indexOf(found.many) + 2;
	const wanted = many > 1 ? many : Number(found.many);
	return wanted > 0 && wanted <= 100 ? { thing: found.rest.replace(/^(?:new|separate|more|identical) /, '').replace(/(?<=[^s])s$/, ''), many: wanted } : undefined;
}

/** How many a plain request asks for. */
export function plainAmount(text: string): number {
	return counted(PLAIN.exec(text.trim())?.groups?.thing.toLowerCase().trim() ?? '')?.many ?? 1;
}

/** The resource type a message asks for, when it asks for one resource, or some of the same, and nothing else. */
export function plainRequest(text: string, open: Cloud | undefined): string | undefined {
	const found = PLAIN.exec(text.trim())?.groups;
	if (!found) { return undefined; }
	let thing = counted(found.thing.toLowerCase())?.thing;
	if (!thing) { return undefined; }
	const said = CLOUD_WORDS.filter(([word]) => word.test(`${thing} ${found.where?.toLowerCase() ?? ''}`)).map(([, cloud]) => cloud);
	for (const [word] of CLOUD_WORDS) { thing = thing.replace(word, ' '); }
	thing = thing.replace(/\s+/g, ' ').trim();
	const cloud = said[0] ?? ONLY_IN.find(([name]) => name.test(thing))?.[1] ?? open;
	if (!thing || !cloud || said.length > 1) { return undefined; }
	const called = CALLED.find(([name]) => name.test(thing))?.[1];
	return (called ? called[cloud] : `${cloud}_${thing.replace(/ /g, '_')}`) || undefined;
}

/** The types a longer message names: "a VM called web behind a security group" is a machine and a security group. */
export function namedTypes(text: string, open: Cloud | undefined, most = 3): string[] {
	const cloud = CLOUD_WORDS.find(([word]) => word.test(text.toLowerCase()))?.[1] ?? open;
	const words: string[] = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
	const types = new Set<string>();
	// The longest name first, and each word once: a "network security group" is not a network, and an "entra id security group" is not an NSG.
	for (const length of [4, 3, 2, 1]) {
		for (let at = 0; at + length <= words.length; at++) {
			const name = words.slice(at, at + length).join(' ').replace(/s$/, '');
			const type = (cloud ? CALLED.find(([called]) => called.test(name))?.[1][cloud] : undefined)
				?? EXTRA_TYPES.find(([called]) => called.test(name))?.[1];
			if (type) { types.add(type); words.fill('', at, at + length); }
		}
	}
	return [...types].slice(0, most);
}

/** What goes with a resource that nobody names. Without it a private endpoint has no address that others find. */
export const GOES_WITH: Readonly<Record<string, readonly string[]>> = { azurerm_private_endpoint: ['azurerm_private_dns_zone_virtual_network_link'] };

/** The cloud most of the architecture is in. */
export function cloudOf(types: readonly (string | null | undefined)[]): Cloud | undefined {
	const count = (cloud: Cloud) => types.filter(type => type?.startsWith(`${cloud}_`)).length;
	return CLOUD_WORDS.map(([, cloud]) => cloud).filter(count).sort((a, b) => count(b) - count(a))[0];
}

/** A request with the cloud of the open architecture, unless it names one: "a VM" beside Azure blocks is not an AWS one. */
export function withCloud(text: string, open: Cloud | undefined): string {
	const names = open && !CLOUD_WORDS.some(([word]) => word.test(text.toLowerCase())) ? ` ${open === 'azurerm' ? 'azure' : open}` : '';
	return text + names;
}

/** Leaves something out, or goes into what is there. A whole design put down first would be in the way. */
const NOT_FROM_SCRATCH = /\b(?:without|except|instead|no|not|don'?t|existing|already|(?:is|are) there)\b/i;

/** The words to find a whole design with, when a message asks for one, in a known cloud and an architecture that has at most resource groups. Sketches are not in the way. */
export function wholeDesignRequest(text: string, types: readonly (string | null | undefined)[]): string | undefined {
	if (!asksForDesign(text) || asksForSeveral(text) || asksForDrawing(text) || NOT_FROM_SCRATCH.test(text) || types.some(type => type !== GROUP && cloudOf([type]))) { return undefined; }
	const query = withCloud(text, cloudOf(types));
	const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
	return CLOUD_WORDS.some(([word]) => word.test(query.toLowerCase())) || words.some(word => ONLY_IN.some(([name]) => name.test(word))) ? query : undefined;
}

/** What the model hears after CloudForge put a design down for a large request, so that it adds the rest and does not start again. */
export function designNote(about: string): string {
	return `CloudForge built this from its checked library for the message: ${about} Compare it with the message. If something the message asks for is missing, or there are fewer of it, build only that with one cloudforge_build call that refers to what is there, and look nothing up. Leave out nothing you could not add: say so. If all is there, build nothing. Then say in two to four short sentences what is there and what the user still fills in. Pages that the message asks for in the page form come after that.`;
}

export interface DirectBuild {
	readonly hcl: string;
	/** The resource that was asked for, by its new address. */
	readonly address: string;
	/** What the architecture already has and the new resource goes into. */
	readonly inside: readonly string[];
	/** Values a person still has to fill in. */
	readonly fill: readonly string[];
}

interface Block { readonly kind: string; readonly address: string; readonly text: string; readonly body: string }

const GROUP = 'azurerm_resource_group';
const SUBNETS = ['azurerm_subnet', 'aws_subnet', 'google_compute_subnetwork'];
const NETWORKS = ['azurerm_virtual_network', 'aws_vpc', 'google_compute_network'];
/** One per network, or made for the network of the library: these cannot come along into a network that is there. */
const PART_OF_NETWORK = /(?:_gateway|_route\w*|_subnet|_subnetwork)$/;
/** What a template calls a block for its own story. On its own the block needs a plain name. */
const STORY = /^(?:lab|state|example|demo|workload|deployment)$/;
const NO_DASH = /^(?:azurerm_storage_account|azurerm_container_registry)$/;

function read(files: readonly HclFile[]): Block[] {
	return files.flatMap(file => scanTerraformBlocks(file.contents, file.fileName).map(block => ({
		kind: block.kind, body: block.body, text: file.contents.slice(block.start, block.end),
		address: block.kind === 'resource' ? block.labels.join('.') : [block.kind === 'locals' ? 'locals' : block.kind, ...block.labels].join('.')
	})));
}

const typeOf = (address: string) => address.split('.')[0];

/**
 * One checked block of each type, from what the library has for the types a message names. A model remembers the
 * arguments of an older provider, thinks about them for minutes, and gets them wrong.
 */
export function examplesText(found: readonly string[]): string | undefined {
	const examples = new Map<string, string>();
	for (const block of read(found.map(contents => ({ fileName: 'main.tf', contents })))) {
		const type = typeOf(block.address);
		if (block.kind === 'resource' && type !== GROUP && !examples.has(type)) { examples.set(type, block.text); }
	}
	return examples.size ? `Checked examples from CloudForge's library, one of each type. Their arguments are right for the provider version here, also where you remember others. Copy what you need and change names, references and values:\n\`\`\`hcl\n${[...examples.values()].join('\n\n')}\n\`\`\`` : undefined;
}

function refersTo(text: string): string[] {
	return [...text.matchAll(/(?<![\w.-])(?<first>[a-z][\w-]*)\.(?<second>[\w-]+)(?:\.(?<third>[\w-]+))?/gi)].map(({ groups }) =>
		groups!.first === 'var' ? `variable.${groups!.second}` : groups!.first === 'local' ? 'locals' : groups!.first === 'data' ? `data.${groups!.second}.${groups!.third}` : `${groups!.first}.${groups!.second}`);
}

/** Azure keeps some subnets for one service, and a delegated subnet takes nothing else. */
const takesAnything = (block: Block) => !/^\s*(?:delegation\b|name\s*=\s*"\w*Subnet")/m.test(block.body);

/** The blocks for one resource and what it needs, put into the group and network the architecture already has. */
export function directBuild(input: { readonly target: string; readonly template: readonly HclFile[]; readonly templateId: string; readonly templateName: string; readonly templateVersion: string; readonly existing: readonly HclFile[]; readonly architectureName: string }): DirectBuild | undefined {
	const library = read(input.template);
	const here = read(input.existing);
	const inHere = (type: string) => here.filter(block => block.kind === 'resource' && typeOf(block.address) === type);
	const reused = new Map<string, string>();
	const needed = () => {
		const wanted = new Set<string>();
		const open = [input.target];
		for (let next = open.pop(); next; next = open.pop()) {
			const blocks = library.filter(block => block.address === next);
			if (!blocks.length || wanted.has(next) || reused.has(next)) { continue; }
			wanted.add(next);
			open.push(...blocks.flatMap(block => refersTo(block.text)));
		}
		return library.filter(block => wanted.has(block.address));
	};

	const targetType = typeOf(input.target);
	const first = needed();
	const providers = here.filter(block => block.kind === 'provider').map(block => block.address);
	// Another cloud needs its provider, account and region as well: that is more than one resource.
	if (!first.length || providers.length && !providers.includes(`provider.${targetType.split('_')[0]}`)) { return undefined; }
	const subnet = SUBNETS.flatMap(inHere).find(block => first.some(need => typeOf(need.address) === typeOf(block.address)) && takesAnything(block));
	const around = subnet && targetType !== typeOf(subnet.address) ? refersTo(subnet.text) : [];
	for (const type of [GROUP, ...NETWORKS, ...SUBNETS]) {
		const ours = around.length && type === typeOf(subnet!.address) ? subnet!.address : around.find(address => typeOf(address) === type) ?? (type === GROUP ? inHere(type)[0]?.address : undefined);
		if (!ours || type === targetType) { continue; }
		for (const need of first) { if (need.kind === 'resource' && typeOf(need.address) === type) { reused.set(need.address, ours); } }
	}
	const blocks = needed();
	const types = blocks.filter(block => block.kind === 'resource' && block.address !== input.target).map(block => typeOf(block.address));
	const networkReused = [...reused.keys()].some(address => NETWORKS.includes(typeOf(address)));
	// A second network beside the one that is there is a choice, and so is a place inside it. The model asks or decides.
	if (types.some(type => NETWORKS.includes(type) && inHere(type).length || networkReused && PART_OF_NETWORK.test(type))) { return undefined; }

	let contents = blocks.map(block => block.text).join('\n\n');
	for (const [from, to] of reused) { contents = contents.replace(new RegExp(`(?<![\\w.-])${from.replace('.', '\\.')}(?![\\w-])`, 'g'), to); }
	const plain = STORY.test(input.target.split('.')[1]) && !library.some(block => block.address === `${targetType}.main`) ? `${targetType}.main` : input.target;
	if (plain !== input.target) {
		contents = contents.replace(`resource "${targetType}" "${input.target.split('.')[1]}"`, `resource "${targetType}" "main"`)
			.replace(new RegExp(`(?<![\\w.-])${input.target.replace('.', '\\.')}(?![\\w-])`, 'g'), plain);
	}
	const plan = planTemplateImport({ architectureName: input.architectureName, templateId: input.templateId, templateName: input.templateName, templateVersion: input.templateVersion, existing: input.existing, template: [{ fileName: 'main.tf', contents }] });
	const heading = `# ${input.templateName.replace(/[\r\n]+/g, ' ')} (template ${input.templateId} `;
	let hcl = plan.files.map(file => file.contents.slice(file.contents.lastIndexOf(heading))).join('\n');
	// A second machine gets a second address. Its name in the cloud has to differ as well.
	for (const { to } of plan.addressRemaps) {
		const [type, name] = to.split('.');
		const number = /_(?<n>\d+)$/.exec(name)?.groups?.n;
		const block = read([{ fileName: 'main.tf', contents: hcl }]).find(block => block.address === to);
		if (!block || block.kind !== 'resource' || !/^(?:\t| {2})(?:name|bucket)\s*=/m.test(block.body)) { continue; }
		const before = hcl;
		hcl = hcl.replace(new RegExp(`(resource "${type}" "${name}" \\{(?:(?!\\n\\})[^])*?\\n(?:\\t| {2})name\\s*=\\s*"(?:[^"$\\n]|\\$\\{[\\w.]+\\})*)"`), `$1${NO_DASH.test(type) ? '' : '-'}${number}"`);
		// A name that is worked out would come out the same twice.
		if (hcl === before) { return undefined; }
	}
	return {
		hcl,
		address: plan.addressRemaps.find(remap => remap.from === plain)?.to ?? plain,
		inside: [...new Set(reused.values())].filter(address => refersTo(hcl).includes(address)),
		fill: read([{ fileName: 'main.tf', contents: hcl }]).filter(block => block.kind === 'variable' && !readAttributes(block.body).has('default')).map(block => block.address.slice('variable.'.length))
	};
}

/** What the bridge needs from CloudForge to answer without a model. */
export interface DirectCanvas {
	/** The build call for a plain request, and what to say when it is on the canvas or waits for Apply. `tool` is the build tool the agent has. */
	plan(text: string, tool: string, chat: boolean): Promise<{
		readonly input: { readonly title: string; readonly hcl?: string; readonly use?: string; readonly quantities?: Amounts }; readonly said: string; readonly waits: string;
		/** Set when this is only the start of what was asked for: what the model hears before it adds the rest. */
		readonly then?: string;
	} | undefined>;
	/** Puts a stored change on the canvas. False when a person has to look at it first. */
	land(proposalId: string): Promise<boolean>;
	/** What the library has for a request, for the model. One that `reads` fast gets checked blocks to copy from, when no design already is what was asked for. */
	lookup(text: string, reads?: boolean): Promise<string | undefined>;
	/** How many of each thing a request names. */
	amounts?(text: string): Promise<Amounts>;
	/** Draws on the open canvas and says how that went. Undefined when the agent with this build tool works on another architecture. */
	draw(what: DesignDrawing | { readonly mermaid: string }, tool: string): Promise<string | undefined>;
	/** Shows on the canvas that an agent with this build tool began on something, or with no `doing` that it ended. */
	working?(agent: string, tool: string, doing: string | undefined): void;
	/** Draws the next piece of a build call while an agent writes it. With no `text` the call is over. */
	writing?(agent: string, tool: string, call: string, text: string | undefined): void;
}

type DirectPlan = NonNullable<Awaited<ReturnType<DirectCanvas['plan']>>>;

/** Starts what the engine itself told the model before a message (`door.ts` in cloudforge-agent). */
const ANSWERED = '[CloudForge]';
/** Turn-1 architecture database snapshot injected by `door.ts`; skipped when finding the user's real prompt. */
const SNAPSHOT = '[CloudForge Architecture Database]';

/** Answers what needs no model, and gives the model what it would otherwise look up first. */
export class DirectLane {
	private readonly said = new Map<string, DirectPlan>();
	private readonly landed = new Map<string, Promise<boolean>>();
	/** What was added to a message, by its call or its text. It stays in every later request, or a model on this computer has to read the conversation again. */
	private readonly added = new Map<string, string>();
	private readonly canvas: DirectCanvas;

	constructor(canvas: DirectCanvas) { this.canvas = canvas; }

	/** What a message needs no model for: a drawing of the design that is there now, or the build call for one resource. */
	private async without(text: string, tool: string, chat: boolean): Promise<{ readonly said?: string; readonly plan?: DirectPlan }> {
		// The chat draws before it asks for a model.
		const kind = chat ? undefined : designDrawingAsked(text);
		const said = kind && await this.canvas.draw(kind, tool);
		return said ? { said } : { plan: await this.canvas.plan(text, tool, chat) };
	}

	/**
	 * The same help for a model that does not pass CloudForge, such as one from a subscription. The engine asks before
	 * the model gets the message, makes the build call itself, and tells the model what came of it.
	 */
	async ask(body: unknown, chat = false): Promise<object> {
		const { step, text, tool, agent } = (body ?? {}) as Readonly<Record<string, unknown>>;
		const asked = typeof text === 'string' ? withoutAttached(text) : '';
		if (typeof tool !== 'string') { return {}; }
		if ((step === 'begin' || step === 'end') && typeof agent === 'string' && agent) {
			this.canvas.working?.(agent.slice(0, 80), tool, step === 'begin' ? asked.replace(/\s+/g, ' ').trim().slice(0, 200) : undefined);
			return {};
		}
		if (step === 'write') {
			const { call, input } = body as Readonly<Record<string, unknown>>;
			if (typeof agent === 'string' && typeof call === 'string') { this.canvas.writing?.(agent.slice(0, 80), tool, call, typeof input === 'string' ? input : undefined); }
			return {};
		}
		if (step === 'land') {
			if (chat) { return { landed: false }; }
			const id = proposalIn(tool, typeof (body as { output?: unknown }).output === 'string' ? (body as { output: string }).output : undefined);
			return { landed: !!id && asksForChange(asked) && await this.land(id) };
		}
		if (step !== 'plan' || !asked) { return {}; }
		const { said, plan } = await this.without(asked, tool, chat);
		if (said || plan) { return { said, ...plan }; }
		if (!asksForChange(asked) || asksForDrawing(asked)) { return {}; }
		// The engine sends the numbers along itself when the model leaves them out.
		const [facts, quantities] = await Promise.all([chat ? Promise.resolve(undefined) : this.canvas.lookup(asked, true), this.canvas.amounts?.(asked)]);
		return { change: true, facts, ...(quantities && Object.keys(quantities).length ? { quantities } : {}) };
	}

	/** `parts` is the whole answer. Without it the model answers `request`. */
	async take(request: BridgeRequest, chat: boolean): Promise<{ readonly request: BridgeRequest; readonly parts?: readonly BridgePart[] }> {
		const build = request.tools.find(tool => /cloudforge_build$/.test(tool.name));
		const isSnapshot = (message: BridgeRequest['messages'][number] | undefined) => message?.role === 'user' && message.text.startsWith(SNAPSHOT);
		const at = request.messages.findLastIndex(message => message.role === 'user' && !isSnapshot(message));
		const asked = request.messages[at];
		const last = request.messages.at(-1);
		if (!build || !asked || !last) { return { request }; }
		// A side question changes nothing, whatever it asks for.
		if (request.messages.some(message => message.role !== 'tool' && message.text?.includes('<side-thread>'))) { return { request }; }
		// The engine did not know that this model comes from CloudForge, and did all this already.
		if ([asked, request.messages[at - 1]].some(message => message?.role === 'user' && message.text.startsWith(ANSWERED))) { return { request }; }
		const onUserTurn = last === asked || (isSnapshot(last) && request.messages.slice(at + 1).every(isSnapshot));
		const text = withoutAttached(asked.text);
		if (onUserTurn) {
			const { said, plan } = await this.without(text, build.name, chat);
			if (said) { return { request, parts: [{ kind: 'text', text: said }] }; }
			if (plan) {
				const id = `call_direct_${Date.now().toString(36)}`;
				this.said.set(id, plan);
				return { request, parts: [{ kind: 'toolCall', id, name: build.name, input: plan.input }] };
			}
		}
		if (last.role === 'tool') {
			const call = request.messages.flatMap(message => message.role === 'assistant' ? message.toolCalls : []).find(call => call.id === last.callId);
			const id = call && proposalIn(call.name, last.text);
			// The chat shows its changes itself, with Undo beside them.
			const landed = !!id && !chat && asksForChange(text) && await this.land(id);
			const said = this.said.get(last.callId);
			if (said && !said.then && /"built":\s*true/.test(last.text)) {
				const agent = /"agent":\s*"(?<name>[^"\\]+)"/.exec(last.text)?.groups?.name;
				const words = chat || landed || /"applied":\s*true/.test(last.text) ? said.said : said.waits;
				return { request, parts: [{ kind: 'text', text: agent ? `${words}\n\nMade by ${agent}.` : words }] };
			}
			const notes = [said && /"built":\s*true/.test(last.text) ? said.then : undefined, landed ? 'CloudForge put this on the canvas already. Nothing is left for the user to press or confirm.' : undefined].filter(Boolean);
			if (notes.length) { this.added.set(last.callId, `[${notes.join(' ')}]`); }
		}
		if (chat) { return { request }; }
		if (onUserTurn && asksForChange(text)) {
			const found = asksForDrawing(text) ? DRAWING_GUIDANCE : await this.canvas.lookup(text);
			if (found) { this.added.set(asked.text, found); }
		}
		return {
			request: {
				...request, messages: request.messages.map(message => {
					const added = message.role === 'tool' ? this.added.get(message.callId) : message.role === 'user' ? this.added.get(message.text) : undefined;
					return added ? { ...message, text: `${message.text}\n\n${added}` } : message;
				})
			}
		};
	}

	/** Puts the drawing in a complete answer on the canvas, when the person asked for one. The chat does this itself. */
	async answered(request: BridgeRequest, parts: readonly BridgePart[], chat: boolean): Promise<string | undefined> {
		const build = request.tools.find(tool => /cloudforge_build$/.test(tool.name));
		const asked = request.messages.findLast(message => message.role === 'user');
		if (chat || !build || !asked || parts.some(part => part.kind === 'toolCall') || !asksForDrawing(withoutAttached(asked.text))) { return undefined; }
		const mermaid = drawingIn(parts.map(part => part.kind === 'text' ? part.text : '').join(''));
		return mermaid && this.canvas.draw({ mermaid }, build.name);
	}

	/** Once for each change: an engine that sends a request again must not apply it again. */
	private land(id: string): Promise<boolean> {
		const known = this.landed.get(id) ?? this.canvas.land(id).catch(() => false);
		this.landed.set(id, known);
		return known;
	}
}
