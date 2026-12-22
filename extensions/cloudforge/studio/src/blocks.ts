/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Cloud-neutral blocks: "a database" before anyone has picked a cloud. A block is a drawing, so it costs nothing and
// Terraform never sees it. Making it real swaps it for the matching resource of one cloud, in the same place and with
// the same lines, because the resource takes over the id of the drawing.

import { catalogueResource, type NewResource } from './newResource.ts';
import { editArchitecture, type Architecture, type BoardItem, type CatalogueEntry, type Position, type Provider, type Resource } from './model.ts';
import { withContents } from './savedViews.ts';
import { isResourceContainer, resourceDimensions, visualAncestors } from './resourceHierarchy.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import type { ShapeId } from './shapes.ts';

interface Block { readonly label: string; readonly words: string; /** Drawn as a frame when it holds others. */ readonly shape?: ShapeId; readonly types: Readonly<Record<Provider, string>> }
const block = (label: string, shape: ShapeId | undefined, azure: string, aws: string, gcp: string, words: string): Block => ({ label, words, ...(shape ? { shape } : {}), types: { azure: 'azurerm_' + azure, aws: 'aws_' + aws, gcp: 'google_' + gcp } });
export const blocks = {
	network: block('Network', undefined, 'virtual_network', 'vpc', 'compute_network', 'vnet vpc'),
	subnet: block('Subnet', undefined, 'subnet', 'subnet', 'compute_subnetwork', 'network range'),
	vm: block('Virtual machine', 'rounded', 'linux_virtual_machine', 'instance', 'compute_instance', 'vm server compute ec2'),
	kubernetes: block('Kubernetes', 'hexagon', 'kubernetes_cluster', 'eks_cluster', 'container_cluster', 'cluster aks eks gke'),
	container: block('Container app', 'process-lined', 'container_app', 'ecs_service', 'cloud_run_v2_service', 'docker ecs cloud run'),
	function: block('Function', 'preparation', 'linux_function_app', 'lambda_function', 'cloudfunctions2_function', 'serverless lambda'),
	database: block('SQL database', 'database', 'postgresql_flexible_server', 'db_instance', 'sql_database_instance', 'postgres rds relational'),
	nosql: block('NoSQL database', 'disk', 'cosmosdb_account', 'dynamodb_table', 'firestore_database', 'document cosmos dynamodb firestore'),
	cache: block('Cache', 'direct-data', 'managed_redis', 'elasticache_replication_group', 'redis_instance', 'redis memory'),
	storage: block('Object storage', 'bucket', 'storage_account', 's3_bucket', 'storage_bucket', 'files blob s3'),
	queue: block('Messages', 'queue', 'servicebus_namespace', 'sqs_queue', 'pubsub_topic', 'queue topic service bus sqs pubsub events'),
	balancer: block('Load balancer', 'parallelogram', 'lb', 'lb', 'compute_forwarding_rule', 'traffic alb nlb'),
	firewall: block('Firewall', 'subprocess', 'firewall', 'networkfirewall_firewall', 'compute_firewall', 'security'),
	secrets: block('Secrets', 'octagon', 'key_vault', 'secretsmanager_secret', 'secret_manager_secret', 'key vault password'),
	identity: block('Identity', 'terminator', 'user_assigned_identity', 'iam_role', 'service_account', 'role access'),
	logs: block('Logs', 'document', 'log_analytics_workspace', 'cloudwatch_log_group', 'logging_project_bucket_config', 'monitoring cloudwatch'),
	registry: block('Image registry', 'folder', 'container_registry', 'ecr_repository', 'artifact_registry_repository', 'docker acr ecr')
} as const satisfies Record<string, Block>;
export type BlockId = keyof typeof blocks;
export const blockIds = Object.keys(blocks) as BlockId[];
export const isBlockId = (value: unknown): value is BlockId => typeof value === 'string' && Object.hasOwn(blocks, value);
export const blockTypes = (provider: Provider): string[] => blockIds.map(id => blocks[id].types[provider]);

export function blockItem(id: BlockId, itemId: string, at: Position, text: string = blocks[id].label): BoardItem {
	const { shape } = blocks[id] as Block; const look = { strokeColor: '#64748b', strokeWidth: 2, strokeStyle: 'dashed' as const };
	return { id: itemId, block: id, text, positions: { visual: { ...at }, technical: { ...at } }, members: [], ...(shape ? { kind: 'shape' as const, shape, width: 150, height: 90, fill: '#ffffff', textColor: '#334155', ...look } : { kind: 'frame' as const, width: id === 'network' ? 560 : 420, height: id === 'network' ? 380 : 260, ...look }) };
}

/** The unlocked blocks among these elements, with those inside selected networks: outer ones first, then left to right. */
export function blocksIn(architecture: Architecture, ids: readonly string[]): BoardItem[] {
	const picked = new Set(withContents(architecture, ids)); const area = (item: BoardItem) => item.kind === 'frame' ? item.width * item.height : 0;
	return architecture.items.filter(item => picked.has(item.id) && item.block && !item.canvasLocked).sort((a, b) => area(b) - area(a) || a.positions.visual.x - b.positions.visual.x);
}

export type RealSetup = Pick<NewResource, 'hosted' | 'regions' | 'schemas'> & { /** Finds a resource type; its catalogue must be loaded. */ readonly entry: (type: string) => CatalogueEntry | undefined };

/** The resources that these blocks become. Each keeps the id, place, name and page of its block. */
export function realBlocks(architecture: Architecture, ids: readonly string[], provider: Provider, setup: RealSetup): { readonly resources: Resource[]; /** Blocks this cloud has no type for here. */ readonly left: string[] } {
	const resources: Resource[] = []; const left: string[] = []; let working = architecture; const taken = new Set(architecture.resources.map(item => item.name));
	for (const item of blocksIn(architecture, ids)) {
		const entry = setup.entry(blocks[item.block!].types[provider]); if (!entry) { left.push(item.text || blocks[item.block!].label); continue; }
		const { x, y } = item.positions.visual; const middle = { x: x + item.width / 2, y: y + item.height / 2 };
		const around = working.resources.filter(parent => {
			if (parent.provider !== provider || !isResourceContainer(parent)) { return false; } const at = parent.positions.visual; const size = resourceDimensions(working, parent, 'visual');
			return middle.x >= at.x && middle.y >= at.y && middle.x <= at.x + size.width && middle.y <= at.y + size.height;
		}).sort((a, b) => visualAncestors(working, b).length - visualAncestors(working, a).length)[0];
		// The words on a block become its name in the cloud, which rarely allows spaces or capitals.
		const words = (item.text.split('\n')[0].toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 40).replace(/-+$/, '')) || item.block!;
		// Azure takes no dashes in these two names, which are at most 24 and 50 characters long.
		const joined = /^azurerm_(?:storage_account|container_registry)$/.test(entry.type); const base = joined ? words.replace(/-/g, '').slice(0, 22) : words; let name = base; for (let count = 2; taken.has(name); count++) { name = base + (joined ? '' : '-') + count; } taken.add(name);
		const wanted = { id: item.id, entry, provider, name, position: { x, y }, hosted: setup.hosted, regions: setup.regions, schemas: setup.schemas };
		const placed = around ? catalogueResource(working, { ...wanted, parentId: around.id }) : undefined; const made = placed && !('problem' in placed) ? placed : catalogueResource(working, wanted); if ('problem' in made) { left.push(item.text); continue; }
		const half = resourceIconSize(made) / 2; const at = item.kind === 'frame' && isResourceContainer(made) ? { x, y } : { x: Math.round(middle.x - half), y: Math.round(middle.y - half) };
		const resource: Resource = { ...made, positions: { visual: at, technical: at }, ...(isResourceContainer(made) && item.kind === 'frame' ? { containerSize: { width: item.width, height: item.height } } : {}), ...(item.doc ? { doc: item.doc } : {}) };
		resources.push(resource); working = editArchitecture(working, { type: 'makeReal', resources: [resource] });
	}
	return { resources, left };
}
