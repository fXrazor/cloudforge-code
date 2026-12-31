/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure bidirectional adapter between the CloudForge Rust service's sanitized graph/validation
 * snapshots (`CanvasGraphSnapshot`, `ValidationRun`, `CanvasEngineValidateReport`) and
 * CloudForge Studio's single `Architecture` model.
 *
 * Guarantees:
 * - Preserves opaque Rust node IDs 1:1 so selection, Open Source, and validation findings match.
 * - Suggests visual grouping from graph edges without claiming provider ownership.
 * - Preserves field bindings created in Studio; summary graph edges do not identify field paths.
 * - Preserves user-positioned node coordinates across live `sourceRevision` refreshes.
 * - Never copies architecture data into a second store or fabricates unverified validation claims.
 */

import { parseDoc } from './elementDocs.ts';
import { nodeAddress, resourceAddresses } from './resourceIdentity.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { withoutBlocks } from './cloudlab-core/hcl.ts';
import { catalogueIconFor } from './catalogue.ts';
import { coreIcon } from './coreIcons.ts';
import type { Architecture, DesignConnection, Position, Provider, Resource, ResourceBlock, ResourceKind } from './model.ts';
import { elementEndpoint, endpointExists, endpointKey } from './connectionEndpoints.ts';
import type { Diagnostic } from './diagnostics.ts';
import { providerRegions, resourceDefinition, resourceTypes } from './fixture.ts';
import { fieldAliases } from './fieldBindings.ts';
import { arrangeArchitecture, layoutPairs, LAYOUT, suggestVisualContainers } from './autoLayout.ts';
import { resourceCanvasBounds, type CanvasBounds } from './resourceBounds.ts';
import { copiesOf, copiesReach } from './copies.ts';
import { resourceIconSize } from './resourceGeometry.ts';
import { rebaseSnapshot } from './historyRebase.ts';
import { containerRules } from './containerRules.ts';
import { drawnDimensions, fitResourceContainers, forgetResourceIndex, isResourceContainer, resourceAddress, resourcePlacement, visualParentId, visualResourcePlacement } from './resourceHierarchy.ts';
import { acceptsSecrets, projectSourceFiles, resourceSourceFile, terraformCode } from './terraformProjection.ts';
import { outputSourceFile } from './outputs.ts';
import { undeclaredInputs } from './inputFindings.ts';
import { variableTerraformEdits } from './projectFiles.ts';
import type { FileVariable } from './resourceValues.ts';
import { restoreBoard, serializeBoard } from './boardState.ts';
import { restoreDrawingItems, serializeDrawingItems } from './drawingItems.ts';
import { displayName } from './resourceNaming.ts';
import type {
	HostCloudRegionsPayload,
	HostEngineValidateReport,
	HostGraphSnapshot,
	HostNodeSummary,
	HostPoint,
	HostValidationRun,
	HostViewport,
	HostGraphViewState,
	HostResourceAppearance,
	HostViewState,
} from './webviewBridge.ts';

export interface ProjectGraphOptions {
	/** Only supply the previous model for a refresh of the same architecture (enforced by App). */
	readonly previousArchitecture?: Architecture;
	/** The project renamed this architecture since the last snapshot: take the service title. */
	readonly preferSnapshotName?: boolean;
	readonly viewState?: Partial<HostViewState>;
}

export interface ProjectedGraphResult {
	readonly architecture: Architecture;
	readonly hasSourceById: Readonly<Record<string, boolean>>;
	readonly sourceRevision: string;
	readonly status: 'complete' | 'partial';
	/** Old resource ID -> new opaque node ID when a refresh shifts Rust node IDs or adopts newly saved canvas nodes. */
	readonly idRemap: Readonly<Record<string, string>>;
	/** Resources that had no place on the canvas yet, neither open nor saved. */
	readonly unplaced: ReadonlySet<string>;
}

const KNOWN_TYPE_TO_KIND: Readonly<Record<string, ResourceKind>> = {
	azurerm_resource_group: 'group',
	azurerm_virtual_network: 'network',
	azurerm_subnet: 'subnet',
	azurerm_application_gateway: 'gateway',
	azurerm_kubernetes_cluster: 'cluster',
	azurerm_storage_account: 'storage',
	azurerm_log_analytics_workspace: 'monitor',
	azurerm_linux_virtual_machine: 'compute',
	azurerm_mssql_database: 'database',
	aws_resourcegroups_group: 'group',
	aws_vpc: 'network',
	aws_subnet: 'subnet',
	aws_lb: 'gateway',
	aws_eks_cluster: 'cluster',
	aws_s3_bucket: 'storage',
	aws_cloudwatch_log_group: 'monitor',
	aws_instance: 'compute',
	aws_db_instance: 'database',
	google_project: 'group',
	google_compute_network: 'network',
	google_compute_subnetwork: 'subnet',
	google_compute_global_forwarding_rule: 'gateway',
	google_container_cluster: 'cluster',
	google_storage_bucket: 'storage',
	google_logging_project_sink: 'monitor',
	google_compute_instance: 'compute',
	google_sql_database_instance: 'database',
};

function explicitCloudProvider(resourceType: string | null | undefined): Provider | undefined {
	if (!resourceType) {
		return undefined;
	}
	if (resourceType.startsWith('aws_')) {
		return 'aws';
	}
	if (resourceType.startsWith('google_')) {
		return 'gcp';
	}
	if (resourceType.startsWith('azurerm_') || resourceType.startsWith('azuread_') || resourceType.startsWith('azapi_')) {
		return 'azure';
	}
	return undefined;
}

export function dominantCloudProvider(nodes: readonly Pick<HostNodeSummary, 'resourceType'>[]): Provider {
	const counts: Record<Provider, number> = { azure: 0, aws: 0, gcp: 0 };
	for (const node of nodes) {
		const provider = explicitCloudProvider(node.resourceType);
		if (provider) {
			counts[provider]++;
		}
	}
	if (counts.aws > counts.azure && counts.aws >= counts.gcp) {
		return 'aws';
	}
	if (counts.gcp > counts.azure && counts.gcp > counts.aws) {
		return 'gcp';
	}
	return 'azure';
}

export function inferProvider(resourceType: string | null, defaultProvider: Provider = 'azure'): Provider {
	return explicitCloudProvider(resourceType) ?? defaultProvider;
}

const UTILITY_PROVIDER_PREFIXES = ['random_', 'tls_', 'null_', 'time_', 'local_'];

function thirdPartyFallbackIcon(resourceType: string): string | undefined {
	if (resourceType.startsWith('helm_')) {
		return 'icon-library/thesvg/helm.svg';
	}
	if (resourceType.startsWith('cloudflare_')) {
		return 'icon-library/thesvg/cloudflare.svg';
	}
	if (UTILITY_PROVIDER_PREFIXES.some(prefix => resourceType.startsWith(prefix))) {
		return 'icon-library/thesvg/terraform.svg';
	}
	return undefined;
}

/**
 * Neutral icons for types no loaded catalogue knows yet. They are marked `iconMatch: 'fallback'` so the
 * node swaps in the palette icon as soon as the provider catalogue loads (never the resource group icon,
 * which made virtual machines and peerings look like resource groups after a save).
 */
export const FALLBACK_ICONS: Readonly<Record<Provider, string>> = {
	azure: 'catalog-icons/azure/azure-all-resources.svg',
	aws: 'catalog-icons/aws/aws-management-console.svg',
	gcp: 'catalog-icons/gcp/gcp-cloud-generic.svg',
};

function normaliseIconPath(icon: string): string {
	const fileName = icon.replace(/^\/?icons\//, '');
	return fileName.includes('/') && !fileName.startsWith('catalog-icons/') ? 'catalog-icons/' + fileName : fileName;
}

function defaultIconFor(provider: Provider, resourceType: string | null): { readonly icon: string; readonly fallback: boolean } {
	const def = resourceType ? getDef(resourceType) : undefined;
	if (def?.icon) {
		return { icon: normaliseIconPath(def.icon), fallback: false };
	}
	const palette = resourceType ? catalogueIconFor(resourceType) : undefined;
	if (palette) {
		return { icon: palette, fallback: false };
	}
	const thirdParty = resourceType ? thirdPartyFallbackIcon(resourceType) : undefined;
	if (thirdParty) {
		return { icon: thirdParty, fallback: true };
	}
	return { icon: FALLBACK_ICONS[provider], fallback: true };
}

function friendlyLabelForType(resourceType: string): string {
	const def = getDef(resourceType);
	if (def?.displayName) {
		return def.displayName;
	}
	return resourceType
		.replace(/^(azurerm|aws|google|kubernetes)_/, '')
		.split('_')
		.filter(Boolean)
		.map(part => part[0].toUpperCase() + part.slice(1))
		.join(' ');
}

/** A display-name key ("Size") and its Terraform argument ("size") are one setting: keep the argument, so the form lists it once. */
function oneSettingPerArgument<T>(settings: Record<string, T>): Record<string, T> {
	return Object.fromEntries(Object.entries(settings).filter(([key]) => !Object.hasOwn(fieldAliases, key) || !Object.hasOwn(settings, fieldAliases[key])));
}

function createResourceFromNode(node: HostNodeSummary, fallbackPosition: Position, preserved?: Resource, defaultProvider: Provider = 'azure'): Resource {
	const provider = inferProvider(node.resourceType, defaultProvider);
	const isModule = node.kind === 'module';
	const isData = node.kind === 'data';
	const mappedKind: ResourceKind = isModule
		? 'module'
		: isData
			? 'generic'
			: (node.resourceType && KNOWN_TYPE_TO_KIND[node.resourceType]) || 'generic';
	const def = node.resourceType ? getDef(node.resourceType) : undefined;
	const icon = node.resourceType ? defaultIconFor(provider, node.resourceType) : undefined;
	// A resource placed from the palette keeps the palette's entry (icon, label, fields) across saves.
	const preservedCatalogue = preserved?.catalogue && preserved.catalogue.type === node.resourceType && preserved.catalogue.iconMatch !== 'fallback'
		? structuredClone(preserved.catalogue)
		: undefined;
	// Keep the icon the resource already had (from the Library or Replace icon) instead of a type default.
	const keptIcon = preserved?.catalogue?.type === node.resourceType && preserved.catalogue.icon && !preserved.catalogue.icon.endsWith('azure-resource-groups.svg') && preserved.catalogue.icon !== FALLBACK_ICONS[provider]
		? preserved.catalogue.icon
		: undefined;
	const catalogueIcon = keptIcon ?? (node.resourceType && icon ? coreIcon(node.resourceType, icon.icon) : undefined);
	const catalogue = !isModule && mappedKind === 'generic' && node.resourceType && icon && catalogueIcon
		? preservedCatalogue ?? {
			type: node.resourceType,
			label: friendlyLabelForType(node.resourceType),
			service: def?.service ?? friendlyLabelForType(node.resourceType),
			category: def?.category ?? 'Other',
			icon: catalogueIcon,
			...(icon.fallback && catalogueIcon === icon.icon ? { iconMatch: 'fallback' } : {}),
			fields: (def?.attributes ?? [])
				.filter(attr => attr.type !== 'block' && ['string', 'number', 'bool'].includes(attr.type))
				.map(attr => ({
					name: attr.name,
					type: attr.type as 'string' | 'number' | 'bool',
					required: attr.required,
					description: attr.description,
					...(attr.default !== undefined && (typeof attr.default === 'string' || typeof attr.default === 'number' || typeof attr.default === 'boolean') ? { default: attr.default } : {}),
					...(attr.options ? { options: [...attr.options] } : {}),
					...(attr.sensitive ? { sensitive: true } : {}),
				})),
			}
		: undefined;

	const defaultSettings = isModule
		? { Source: node.label || node.name, 'Source type': 'local', Version: 'Workspace' }
		: resourceDefinition({ kind: mappedKind, provider }).defaults;
	// Earlier versions gave AWS and Google Cloud resources Azure's defaults (an address_space on a VPC).
	const preservedSettings = provider === 'azure' || !preserved ? preserved?.settings
		: Object.fromEntries(Object.entries(preserved.settings).filter(([key]) => isModule || !Object.hasOwn(resourceTypes[mappedKind].defaults, key)));

	const positions = preserved
		? { visual: { ...preserved.positions.visual }, technical: { ...preserved.positions.technical } }
		: { visual: { ...fallbackPosition }, technical: { ...fallbackPosition } };

	return {
		id: node.id,
		kind: mappedKind,
		...(isData ? { blockKind: 'data' as const } : {}),
		...(catalogue ? { catalogue } : {}),
		provider,
		// The graph only knows the Terraform name. The `name` argument follows with the values, and what the file said last
		// stands until then: without it, a name that is being typed would look changed on both sides.
		name: preserved?.terraformName === node.name ? preserved.name : node.name,
		terraformName: node.name,
		...(node.sourceFile ? { sourceFile: node.sourceFile } : preserved?.sourceFile ? { sourceFile: preserved.sourceFile } : {}),
		...(node.sourceLine !== undefined ? { sourceLine: node.sourceLine } : preserved?.sourceLine !== undefined ? { sourceLine: preserved.sourceLine } : {}),
		...(preserved?.label ? { label: preserved.label } : {}),
		region: preserved?.region ?? '',
		settings: oneSettingPerArgument({ ...defaultSettings, ...preservedSettings }),
		blocks: preserved ? structuredClone(preserved.blocks) : [],
		...(preserved?.terraformExtras ? { terraformExtras: structuredClone(preserved.terraformExtras) } : {}),
		...(preserved?.setInFile ? { setInFile: [...preserved.setInFile] } : {}),
		...(preserved?.plainSecrets ? { plainSecrets: [...preserved.plainSecrets] } : {}),
		...(preserved?.meta ? { meta: structuredClone(preserved.meta) } : {}),
		...(preserved?.fieldBindings ? { fieldBindings: structuredClone(preserved.fieldBindings) } : {}),
		...(preserved?.resourceRefs ? { resourceRefs: structuredClone(preserved.resourceRefs) } : {}),
		...(preserved?.inheritanceOverrides ? { inheritanceOverrides: [...preserved.inheritanceOverrides] } : {}),
		...(preserved?.containerSize ? { containerSize: { ...preserved.containerSize } } : {}),
		...(preserved?.iconSize ? { iconSize: preserved.iconSize } : {}),
		...(preserved?.doc ? { doc: preserved.doc } : {}),
		...(preserved?.containerStyle ? { containerStyle: preserved.containerStyle } : {}),
		...(preserved?.containerFill ? { containerFill: preserved.containerFill } : {}),
		...(preserved?.containerBorder ? { containerBorder: preserved.containerBorder } : {}),
		...(preserved?.iconKind ? { iconKind: preserved.iconKind } : {}),
		...(preserved?.iconOverride ? { iconOverride: { ...preserved.iconOverride } } : {}),
		...(preserved?.visualParentId !== undefined ? { visualParentId: preserved.visualParentId } : {}),
		...(preserved?.canvasLocked ? { canvasLocked: true } : {}),
		positions,
		hasSource: node.hasSource,
	};
}

function containerSpecificity(resource: Resource): number {
	const type = resourceDefinition(resource).type;
	// Deeper/more specific containers win over broader containers (e.g., Subnet > VNet > Resource Group).
	if (['azurerm_subnet', 'aws_subnet', 'google_compute_subnetwork'].includes(type)) {
		return 3;
	}
	if (['azurerm_virtual_network', 'aws_vpc', 'google_compute_network'].includes(type)) {
		return 2;
	}
	if (['azurerm_resource_group', 'aws_resourcegroups_group', 'google_project'].includes(type)) {
		return 1;
	}
	return isResourceContainer(resource) ? 1 : 0;
}

function canDirectlyContain(parent: Resource, child: Resource): boolean {
	if (parent.id === child.id || parent.provider !== child.provider || !isResourceContainer(parent)) {
		return false;
	}
	const parentType = resourceDefinition(parent).type;
	const childType = resourceDefinition(child).type;
	if (childType.startsWith('kubernetes_')) { return false; } // Namespace membership uses source metadata.
	if (child.kind === 'module') {
		return parentType === 'azurerm_resource_group' || parentType === 'aws_resourcegroups_group' || parentType === 'google_project';
	}
	return containerRules(child).parents.includes(parentType);
}

function unionBounds(architecture: Pick<Architecture, 'variables'>, resources: readonly Resource[], items: Architecture['items'] = []): CanvasBounds | undefined {
	let bounds: CanvasBounds | undefined;
	const include = (left: number, top: number, right: number, bottom: number) => {
		if (![left, top, right, bottom].every(Number.isFinite)) {
			return;
		}
		bounds = bounds
			? { left: Math.min(bounds.left, left), top: Math.min(bounds.top, top), right: Math.max(bounds.right, right), bottom: Math.max(bounds.bottom, bottom) }
			: { left, top, right, bottom };
	};
	for (const resource of resources) {
		const box = resourceCanvasBounds(resource, architecture);
		include(box.left, box.top, box.right, box.bottom);
	}
	for (const item of items) {
		const { x, y } = item.positions.visual;
		include(x, y, x + item.width, y + item.height);
	}
	return bounds;
}

function visuallyInside(resource: Resource, containerId: string, byId: ReadonlyMap<string, Resource>): boolean {
	const seen = new Set<string>();
	let parent = visualParentId(resource);
	while (parent && !seen.has(parent)) {
		if (parent === containerId) {
			return true;
		}
		seen.add(parent);
		const item = byId.get(parent);
		if (!item) {
			return false;
		}
		parent = visualParentId(item);
	}
	return false;
}

/** The new resources laid out at icon scale, ready to be put somewhere as one. */
function arrangeNewCluster(architecture: Architecture, members: readonly Resource[]): { readonly resources: readonly Resource[]; readonly box: CanvasBounds } | undefined {
	const resources = members.length ? arrangeArchitecture({
		...architecture,
		resources: members.map(resource => structuredClone(resource)),
		items: [],
	}, { origin: { x: 0, y: 0 }, refineContainers: false }).resources : [];
	const box = unionBounds(architecture, resources);
	return box ? { resources, box } : undefined;
}

/** Moves an arranged cluster onto `target` (its top-left). */
function placeNewCluster(architecture: Architecture, cluster: ReturnType<typeof arrangeNewCluster>, target: Position): void {
	if (!cluster) {
		return;
	}
	const dx = target.x - cluster.box.left;
	const dy = target.y - cluster.box.top;
	const laid = new Map(cluster.resources.map(resource => [resource.id, resource]));
	for (const resource of architecture.resources) {
		const next = laid.get(resource.id);
		if (!next) {
			continue;
		}
		const x = Math.round(next.positions.visual.x + dx);
		const y = Math.round(next.positions.visual.y + dy);
		resource.positions = { visual: { x, y }, technical: { x, y } };
		if (isResourceContainer(next) && next.containerSize) {
			resource.containerSize = { ...next.containerSize };
		}
	}
}

const union = (a: CanvasBounds, b: CanvasBounds): CanvasBounds => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
/** The area two boxes share. */
const shared = (a: CanvasBounds, b: CanvasBounds) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Where a new cluster goes in a box that already holds something. Nothing that is there moves, so the box may only
 * grow over empty canvas: more of the same goes under what is there already, in the same columns, so a second machine
 * stands under the first; then a free place inside it, beside or below what it holds; then growing to the right or down,
 * whichever covers less of the boxes around it.
 */
function placeInContainer(architecture: Architecture, container: Resource, cluster: NonNullable<ReturnType<typeof arrangeNewCluster>>, preserved: readonly Resource[], byId: ReadonlyMap<string, Resource>): Position {
	const size = { width: cluster.box.right - cluster.box.left, height: cluster.box.bottom - cluster.box.top };
	// Measured without the newcomers, which have no place yet.
	const standing: Architecture = { ...architecture, resources: [...preserved] };
	const boxOf = (resource: Resource): CanvasBounds => {
		if (!isResourceContainer(resource)) { return resourceCanvasBounds(resource, architecture); }
		const { x, y } = resource.positions.visual;
		const { width, height } = drawnDimensions(standing, resource, 'visual');
		return { left: x, top: y, right: x + width, bottom: y + height };
	};
	const own = boxOf(container);
	const origin = { x: own.left + LAYOUT.padX, y: own.top + LAYOUT.padTop };
	const drawings = architecture.items.filter(item => item.kind !== 'frame').map((item): CanvasBounds => ({ left: item.positions.visual.x, top: item.positions.visual.y, right: item.positions.visual.x + item.width, bottom: item.positions.visual.y + item.height }));
	const inside = [...preserved.filter(resource => visuallyInside(resource, container.id, byId)).map(boxOf), ...drawings.filter(area => shared(area, own) > 0)];
	if (!inside.length) {
		return origin;
	}
	const at = ({ x, y }: Position): CanvasBounds => ({ left: x, top: y, right: x + size.width, bottom: y + size.height });
	const free = (spot: Position) => inside.every(area => shared(area, at(spot)) === 0);
	const fits = (spot: Position) => { const area = at(spot); return area.right + LAYOUT.padX <= own.right && area.bottom + LAYOUT.padBottom <= own.bottom; };
	const content = inside.reduce(union);
	const beside = { x: content.right + LAYOUT.columnGap, y: Math.max(origin.y, content.top) };
	const below = { x: Math.max(origin.x, content.left), y: content.bottom + LAYOUT.rowGap };
	const slots = [beside, ...[origin.y, ...inside.map(area => area.bottom + LAYOUT.rowGap)].sort((a, b) => a - b).flatMap(y => [origin.x, ...inside.map(area => area.right + LAYOUT.rowGap)].sort((a, b) => a - b).map(x => ({ x, y })))];
	/** Under its own kind, when everything new has its kind here. A column stops before the box gets much taller than wide. */
	const under = (): Position | undefined => {
		const kinds = new Map<string, Resource[]>();
		for (const resource of preserved) { if (visualParentId(resource) === container.id && !isResourceContainer(resource)) { const { type } = resourceDefinition(resource); kinds.set(type, [...kinds.get(type) ?? [], resource]); } }
		const pairs = cluster.resources.map(resource => ({ resource, like: isResourceContainer(resource) ? undefined : kinds.get(resourceDefinition(resource).type) }));
		if (!pairs.every(pair => pair.like)) { return undefined; }
		const [first] = [...pairs].sort((a, b) => a.resource.positions.visual.x - b.resource.positions.visual.x || a.resource.positions.visual.y - b.resource.positions.visual.y);
		const x = Math.max(own.left, Math.min(...first.like!.map(resource => resource.positions.visual.x)) - (first.resource.positions.visual.x - cluster.box.left));
		const above = inside.filter(area => area.left < x + size.width && area.right > x);
		const spot = { x, y: Math.max(origin.y, ...above.map(area => area.bottom + LAYOUT.rowGap)) };
		const all = union(inside.reduce(union), at(spot));
		return all.bottom - all.top > Math.max(LAYOUT.foldWidth, (all.right - all.left) * 2) ? undefined : spot;
	};
	const slot = slots.find(spot => spot.x >= origin.x && spot.y >= origin.y && fits(spot) && free(spot));
	/** How much this box, grown around the cluster, would newly cover of what stands around it, and so on outwards. */
	const covers = (spot: Position): number => {
		let covered = 0;
		let grown = union(own, { left: spot.x, top: spot.y, right: spot.x + size.width + LAYOUT.padX, bottom: spot.y + size.height + LAYOUT.padBottom });
		let current: Resource | undefined = container;
		const seen = new Set<string>();
		while (current && !seen.has(current.id)) {
			seen.add(current.id);
			const before = boxOf(current);
			const parent: string | undefined = visualParentId(current);
			for (const other of preserved) {
				if (other.id !== current.id && visualParentId(other) === parent) { covered += shared(grown, boxOf(other)) - shared(before, boxOf(other)); }
			}
			for (const area of drawings) { covered += shared(grown, area) - shared(before, area); }
			current = parent ? byId.get(parent) : undefined;
			if (current) { grown = union(boxOf(current), { ...grown, right: grown.right + LAYOUT.padX, bottom: grown.bottom + LAYOUT.padBottom }); }
		}
		return covered;
	};
	const same = under();
	if (same && covers(same) === 0) {
		return same;
	}
	return slot ?? (covers(below) < covers(beside) ? below : beside);
}

/**
 * Place resources added since the last refresh.
 * Reads where the open diagram actually sits and puts the new cluster just to its right,
 * at the same icon spacing as a newly opened architecture. Existing positions stay put.
 * A new resource drawn inside an existing container takes a free place in it.
 */
export function layoutNewResources(architecture: Architecture, preservedIds: ReadonlySet<string>): void {
	const newcomers = architecture.resources.filter(resource => !preservedIds.has(resource.id));
	if (!newcomers.length) {
		return;
	}
	const byId = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const preserved = architecture.resources.filter(resource => preservedIds.has(resource.id));
	const attached = new Map<string, Resource[]>();
	const free: Resource[] = [];
	for (const resource of newcomers) {
		const seen = new Set<string>();
		let parent = visualParentId(resource);
		let containerId: string | undefined;
		while (parent && !seen.has(parent)) {
			seen.add(parent);
			const container = byId.get(parent);
			if (preservedIds.has(parent) && container && isResourceContainer(container)) {
				containerId = parent;
				break;
			}
			if (!container) {
				break;
			}
			parent = visualParentId(container);
		}
		if (!containerId) {
			free.push(resource);
			continue;
		}
		const list = attached.get(containerId) ?? [];
		list.push(resource);
		attached.set(containerId, list);
	}

	// Innermost first: a box that grows because of what is added to it is then in the way at its new size.
	const depth = (id: string) => { let count = 0; const seen = new Set<string>(); for (let at: string | undefined = id; at && !seen.has(at); at = byId.has(at) ? visualParentId(byId.get(at)!) : undefined) { seen.add(at); count++; } return count; };
	for (const [containerId, members] of [...attached].sort((a, b) => depth(b[0]) - depth(a[0]))) {
		const container = byId.get(containerId);
		if (!container) {
			free.push(...members);
			continue;
		}
		const cluster = arrangeNewCluster(architecture, members);
		if (cluster) {
			placeNewCluster(architecture, cluster, placeInContainer(architecture, container, cluster, preserved, byId));
			// What is placed now is in the way of the next cluster.
			preserved.push(...members);
		}
	}

	if (!free.length) {
		return;
	}
	const freeIds = new Set(free.map(resource => resource.id));
	const occupied = unionBounds(architecture, architecture.resources.filter(resource => !freeIds.has(resource.id)), architecture.items);
	placeNewCluster(architecture, arrangeNewCluster(architecture, free), occupied
		? { x: occupied.right + LAYOUT.columnGap, y: occupied.top }
		: { x: 60, y: 60 });
}

/** Connections projected from service graph edges use `source->target`; user drawing links never do. */
function isServiceEdgeId(id: string): boolean {
	return id.includes('->');
}

function nodeIdentityKey(node: HostNodeSummary): string | undefined {
	if (node.kind === 'module') {
		return `module:${node.name}`;
	}
	if (node.kind === 'data' && node.resourceType) {
		return `data:${node.resourceType}.${node.name}`;
	}
	if (node.kind === 'resource' && node.resourceType) {
		return `resource:${node.resourceType}.${node.name}`;
	}
	return undefined;
}

function resourceIdentityKey(resource: Resource): string {
	const name = terraformIdentifier(resource);
	if (resource.kind === 'module') {
		return `module:${name}`;
	}
	if (resource.blockKind === 'data') {
		return `data:${resourceDefinition(resource).type}.${name}`;
	}
	return `resource:${resourceDefinition(resource).type}.${name}`;
}

function isCompatiblePrevious(node: HostNodeSummary, candidate: Resource): boolean {
	if (node.kind === 'module') {
		return candidate.kind === 'module';
	}
	if (candidate.kind === 'module') {
		return false;
	}
	if ((node.kind === 'data') !== (candidate.blockKind === 'data')) {
		return false;
	}
	return !!node.resourceType && resourceDefinition(candidate).type === node.resourceType;
}

function remapDesignEndpoint(endpoint: DesignConnection['source'], idRemap: ReadonlyMap<string, string>): DesignConnection['source'] {
	if (endpoint.kind === 'element') {
		const nextId = idRemap.get(endpoint.elementId);
		return nextId ? { ...endpoint, elementId: nextId } : endpoint;
	}
	return endpoint;
}

function remapResourceRefs(
	refs: Resource['resourceRefs'],
	idRemap: ReadonlyMap<string, string>,
	validIds: ReadonlySet<string>
): Resource['resourceRefs'] {
	if (!refs) {
		return undefined;
	}
	const out: NonNullable<Resource['resourceRefs']> = {};
	for (const [key, binding] of Object.entries(refs)) {
		const mappedRefs = binding.refs
			.map(entry => ({ ...entry, resourceId: idRemap.get(entry.resourceId) ?? entry.resourceId }))
			.filter(entry => validIds.has(entry.resourceId));
		const mappedItems = binding.items?.map(item => item.kind === 'ref'
			? { ...item, resourceId: idRemap.get(item.resourceId) ?? item.resourceId }
			: item
		).filter(item => item.kind !== 'ref' || validIds.has(item.resourceId));
		if (mappedRefs.length > 0 || (mappedItems && mappedItems.length > 0)) {
			out[key] = {
				refs: mappedRefs,
				...(mappedItems ? { items: mappedItems } : {}),
			};
		}
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function remapDependencyStyles(
	styles: Architecture['dependencyStyles'],
	idRemap: ReadonlyMap<string, string>,
	validIds: ReadonlySet<string>
): Architecture['dependencyStyles'] {
	if (!styles) {
		return undefined;
	}
	const out: NonNullable<Architecture['dependencyStyles']> = {};
	for (const [key, style] of Object.entries(styles)) {
		if (!key.startsWith('dependency:')) {
			out[key] = structuredClone(style);
			continue;
		}
		const rest = key.slice('dependency:'.length);
		const sep = rest.indexOf(':');
		if (sep < 0) {
			out[key] = structuredClone(style);
			continue;
		}
		const source = idRemap.get(rest.slice(0, sep)) ?? rest.slice(0, sep);
		const target = idRemap.get(rest.slice(sep + 1)) ?? rest.slice(sep + 1);
		if (validIds.has(source) && validIds.has(target)) {
			out[`dependency:${source}:${target}`] = structuredClone(style);
		}
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Project a live sanitized `CanvasGraphSnapshot` from the Rust service into CloudForge Studio's
 * single `Architecture` model, inferring containment and typed resource references automatically.
 */
export function projectGraphSnapshotToArchitecture(
	snapshot: HostGraphSnapshot,
	options: ProjectGraphOptions = {}
): ProjectedGraphResult {
	const previousResources = options.previousArchitecture?.resources ?? [];
	const previousById = new Map(previousResources.map(resource => [resource.id, resource]));
	const previousByIdentity = new Map<string, Resource[]>();
	for (const resource of previousResources) {
		const key = resourceIdentityKey(resource);
		const list = previousByIdentity.get(key) ?? [];
		list.push(resource);
		previousByIdentity.set(key, list);
	}

	// Match incoming nodes against previous resources in two passes so opaque Rust node ID shifts
	// (e.g., adding a resource that sorts earlier in BTreeMap order) never cross-contaminate
	// settings, blocks, or nesting between unrelated resource types.
	const matchedPrevious = new Map<string, Resource>();
	const claimedPreviousIds = new Set<string>();
	const oldIdToNewId = new Map<string, string>();

	// Pass 1: exact canonical Terraform address (`type.name` / `module.name`).
	for (const node of snapshot.nodes) {
		const identity = nodeIdentityKey(node);
		if (!identity) {
			continue;
		}
		const candidates = previousByIdentity.get(identity) ?? [];
		const match = candidates.find(candidate => !claimedPreviousIds.has(candidate.id) && candidate.id === node.id)
			?? candidates.find(candidate => !claimedPreviousIds.has(candidate.id));
		if (match) {
			matchedPrevious.set(node.id, match);
			claimedPreviousIds.add(match.id);
			oldIdToNewId.set(match.id, node.id);
		}
	}

	// Pass 2: fallback to same opaque node ID ONLY when the resource kind & type still match
	// (covers in-place renames whose opaque ID stayed stable).
	for (const node of snapshot.nodes) {
		if (matchedPrevious.has(node.id)) {
			continue;
		}
		const candidate = previousById.get(node.id);
		if (candidate && !claimedPreviousIds.has(candidate.id) && isCompatiblePrevious(node, candidate)) {
			matchedPrevious.set(node.id, candidate);
			claimedPreviousIds.add(candidate.id);
			oldIdToNewId.set(candidate.id, node.id);
		}
	}

	const idRemapRecord: Record<string, string> = {};
	for (const [oldId, newId] of oldIdToNewId) {
		if (oldId !== newId) {
			idRemapRecord[oldId] = newId;
		}
	}

	const previousConnectionsById = new Map<string, DesignConnection>();
	for (const connection of options.previousArchitecture?.connections ?? []) {
		previousConnectionsById.set(connection.id, connection);
		if (isServiceEdgeId(connection.id)) {
			const [fromOld, toOld] = connection.id.split('->');
			if (fromOld && toOld) {
				const remappedEdgeId = `${oldIdToNewId.get(fromOld) ?? fromOld}->${oldIdToNewId.get(toOld) ?? toOld}`;
				if (!previousConnectionsById.has(remappedEdgeId)) {
					previousConnectionsById.set(remappedEdgeId, connection);
				}
			}
		}
	}

	const viewPositions = options.viewState?.nodePositions?.visual ?? options.viewState?.nodePositions?.technical ?? {};
	// Saved view state is keyed by the ids resources had when it was written; with its addresses, follow each
	// resource to its current id and never hand one resource's position to the block that now has its old id.
	const savedAddresses = options.viewState?.addresses;
	const savedIdByAddress = new Map(Object.entries(savedAddresses ?? {}).map(([id, address]) => [address, id]));
	const idByAddress = new Map(snapshot.nodes.map(node => [nodeAddress(node), node.id]));
	const savedId = (node: HostNodeSummary): string | undefined => {
		if (!savedAddresses) { return node.id; }
		const address = nodeAddress(node);
		const match = address ? savedIdByAddress.get(address) : undefined;
		return match ?? (savedAddresses[node.id] === undefined ? node.id : undefined);
	};
	const hasSourceById: Record<string, boolean> = {};
	const preservedIds = new Set<string>();

	const defaultProvider = dominantCloudProvider(snapshot.nodes);
	const resources: Resource[] = snapshot.nodes.map((node, index) => {
		hasSourceById[node.id] = node.hasSource;
		const previous = matchedPrevious.get(node.id);
		const viewId = savedId(node);
		// Only reuse persisted viewState coordinates when either addresses verify the resource
		// identity or no different previous resource previously occupied that opaque slot.
		const canUseViewPos = !previous && viewId !== undefined && (!!savedAddresses || !options.previousArchitecture || !previousById.has(viewId));
		const savedPos = canUseViewPos ? viewPositions[viewId] : undefined;
		if (previous || savedPos) {
			preservedIds.add(node.id);
		}
		const fallback: Position = savedPos
			? { x: savedPos.x, y: savedPos.y }
			: { x: 80 + (index % 4) * 260, y: 80 + Math.floor(index / 4) * 190 };
		const resource = createResourceFromNode(node, fallback, previous, defaultProvider);
		if (resource.visualParentId && typeof resource.visualParentId === 'string') {
			resource.visualParentId = oldIdToNewId.get(resource.visualParentId) ?? resource.visualParentId;
		}
		if (!previous && savedPos) {
			resource.positions = { visual: { ...savedPos }, technical: { ...savedPos } };
		}
		const look = !previous && viewId !== undefined ? options.viewState?.appearance?.[viewId] : undefined;
		return look ? withAppearance(resource, look, idByAddress) : resource;
	});

	const byId = new Map(resources.map(resource => [resource.id, resource]));
	const validResourceIds = new Set(byId.keys());
	for (const resource of resources) {
		if (resource.resourceRefs) {
			const remapped = remapResourceRefs(resource.resourceRefs, oldIdToNewId, validResourceIds);
			if (remapped) {
				resource.resourceRefs = remapped;
			} else {
				delete resource.resourceRefs;
			}
		}
	}

	// Collect candidate container parents from graph edges (both directions checked against schema rules).
	const candidateParents = new Map<string, Resource[]>();
	/** What each resource uses: a service edge runs from the used resource to its user. */
	const used = new Map<string, Set<string>>();
	const addCandidate = (childId: string, parent: Resource) => {
		const list = candidateParents.get(childId) ?? [];
		if (!list.some(item => item.id === parent.id)) {
			list.push(parent);
			candidateParents.set(childId, list);
		}
	};

	for (const edge of snapshot.edges) {
		if (edge.kind !== 'reference') { continue; }
		const a = byId.get(edge.fromId);
		const b = byId.get(edge.toId);
		if (!a || !b || a.id === b.id) {
			continue;
		}
		used.set(b.id, (used.get(b.id) ?? new Set()).add(a.id));
		if (canDirectlyContain(b, a)) {
			addCandidate(a.id, b);
		}
		if (canDirectlyContain(a, b)) {
			addCandidate(b.id, a);
		}
	}

	const remappedItems = (options.previousArchitecture?.items ?? []).map(item => {
		const clone = structuredClone(item);
		if (clone.members.length > 0) {
			clone.members = [...new Set(clone.members.map(member => oldIdToNewId.get(member) ?? member))];
		}
		return clone;
	});
	// Q20: on a close/reopen there is no in-memory previous architecture, so drawings come from the
	// persisted view state. Follow each saved member id to its current resource id via the saved
	// addresses; members that no longer resolve to a current resource are dropped by the restorer.
	const followSaved = (member: string) => {
		const address = savedAddresses?.[member];
		const current = address ? idByAddress.get(address) : undefined;
		return current ?? (byId.has(member) ? member : undefined);
	};
	const board = options.previousArchitecture ? undefined : restoreBoard(options.viewState?.board, followSaved, validResourceIds);
	const restoredItems = options.previousArchitecture ? [] : board?.items ?? restoreDrawingItems(options.viewState, followSaved, validResourceIds);
	/** Where lines, groups, layers and line styles come from: this window's copy, or the saved board on a reopen. */
	const drawnBefore = options.previousArchitecture ?? board;
	for (const connection of board?.connections ?? []) {
		previousConnectionsById.set(connection.id, connection);
	}
	const drawingItems = restoredItems.length ? restoredItems : remappedItems;

	// Assign the most specific compatible container first (e.g. Subnet > VNet > Resource Group),
	// verifying cycle safety via `resourcePlacement`.
	forgetResourceIndex(resources); // References and parents were rewritten in place above.
	const defaultRegions = options.previousArchitecture ? options.previousArchitecture.defaultRegions : options.viewState?.defaultRegions;
	const baseArch: Architecture = {
		...(defaultRegions ? { defaultRegions: { ...defaultRegions } } : {}),
		// Like edge appearance, a locally edited title survives service refreshes. A different
		// architecture is projected without previousArchitecture and takes its service title.
		name: (options.preferSnapshotName && snapshot.architectureName) || (options.previousArchitecture?.name ?? (snapshot.architectureName || 'CloudForge Architecture')),
		variables: options.previousArchitecture?.variables ? structuredClone(options.previousArchitecture.variables) : [],
		...(options.previousArchitecture?.outputs ? { outputs: structuredClone(options.previousArchitecture.outputs) } : {}),
		// Q21: carry the arrangement origin across a refresh (previous architecture) or a reopen (view state).
		...(options.previousArchitecture?.layoutOrigin ? { layoutOrigin: options.previousArchitecture.layoutOrigin }
			: options.viewState?.layoutOrigin ? { layoutOrigin: options.viewState.layoutOrigin } : {}),
		resources,
		items: drawingItems,
		connections: [],
	};

	// Sort parents shallowest-first so container chains establish cleanly.
	const orderedResources = [...resources].sort((a, b) => containerSpecificity(a) - containerSpecificity(b));
	for (const resource of orderedResources) {
		const rawPreviousParent = matchedPrevious.get(resource.id)?.parentId;
		const previousParent = rawPreviousParent ? (oldIdToNewId.get(rawPreviousParent) ?? rawPreviousParent) : undefined;
		if (previousParent && byId.has(previousParent) && resourcePlacement(baseArch, resource, previousParent).ok) {
			resource.parentId = previousParent;
			forgetResourceIndex(resources);
			continue;
		}
		// A summary edge carries no source field. It may suggest diagram nesting, but cannot
		// establish inherited Terraform fields or ownership (e.g. a location-only RG reference).
		if (resource.visualParentId !== undefined) { continue; }
		const named = candidateParents.get(resource.id) ?? [];
		// A peering names two networks: its own is the one whose resource group it names as well.
		const own = (candidate: Resource) => Number(!!candidateParents.get(candidate.id)?.some(box => used.get(resource.id)?.has(box.id)));
		const candidates = named.slice().sort((a, b) => containerSpecificity(b) - containerSpecificity(a) || own(b) - own(a));
		for (const candidate of candidates) {
			if (visualResourcePlacement(baseArch, resource, candidate.id).ok) {
				resource.visualParentId = candidate.id;
				forgetResourceIndex(resources);
				break;
			}
		}
	}

	// Preserve typed local field bindings and retain source-summary edges with their original kind.
	for (const resource of resources) {
		if (resource.visualParentId && (!byId.has(resource.visualParentId) || !visualResourcePlacement(baseArch, resource, resource.visualParentId).ok)) { delete resource.visualParentId; forgetResourceIndex(resources); }
	}
	const connections: DesignConnection[] = [];
	const seenConnections = new Set<string>();
	for (const edge of snapshot.edges) {
		const from = byId.get(edge.fromId);
		const to = byId.get(edge.toId);
		if (!from || !to || from.id === to.id) {
			continue;
		}
		// Keep opaque reference/depends_on edges intact. Without a source field path, a
		// compatible resource pair is insufficient evidence for a typed attachment binding.
		const edgeId = `${from.id}->${to.id}`;
		if (!seenConnections.has(edgeId)) {
			seenConnections.add(edgeId);
			// Keep the user's styling (label, stroke, routing, arrows) on a service edge seen before.
			const styled = previousConnectionsById.get(edgeId);
			connections.push({
				...(edge.kind && edge.kind !== 'reference' ? { label: edge.kind } : {}),
				...(styled ? structuredClone(styled) : {}),
				id: edgeId,
				origin: { kind: 'service', edgeKind: edge.kind },
				source: elementEndpoint(from.id),
				target: elementEndpoint(to.id),
			});
		}
	}

	// Studio-only presentation state is not in the service graph: carry the user's drawing links,
	// groups and layer order through the refresh, pruned to elements that still exist.
	const elementIds = new Set([...resources.map(resource => resource.id), ...baseArch.items.map(item => item.id)]);
	for (const item of baseArch.items) {
		if (item.members.length > 0) {
			item.members = item.members.filter(id => elementIds.has(id));
		}
	}
	const serviceEndpoints = new Set(connections.map(connection => endpointKey(connection.source, 'source') + '\u0000' + endpointKey(connection.target, 'target')));
	for (const previous of drawnBefore?.connections ?? []) {
		const remappedSource = remapDesignEndpoint(previous.source, oldIdToNewId);
		const remappedTarget = remapDesignEndpoint(previous.target, oldIdToNewId);
		if (isServiceEdgeId(previous.id) || !endpointExists(remappedSource, elementIds) || !endpointExists(remappedTarget, elementIds)) {
			continue;
		}
		if (serviceEndpoints.has(endpointKey(remappedSource, 'source') + '\u0000' + endpointKey(remappedTarget, 'target')) || connections.some(connection => connection.id === previous.id)) {
			continue;
		}
		connections.push({
			...structuredClone(previous),
			source: remappedSource,
			target: remappedTarget,
		});
	}
	const groups = (drawnBefore?.groups ?? [])
		.map(group => ({ ...group, members: [...new Set(group.members.map(id => oldIdToNewId.get(id) ?? id))].filter(id => elementIds.has(id)) }))
		.filter(group => group.members.length > 1);
	const layerOrder = drawnBefore?.layerOrder
		? [...new Set(drawnBefore.layerOrder.map(id => oldIdToNewId.get(id) ?? id))].filter(id => elementIds.has(id))
		: undefined;
	const dependencyStyles = remapDependencyStyles(drawnBefore?.dependencyStyles, oldIdToNewId, validResourceIds);

	const assembled: Architecture = {
		...baseArch,
		connections,
		...(groups.length ? { groups } : {}),
		...(layerOrder ? { layerOrder } : {}),
		...(dependencyStyles ? { dependencyStyles } : {}),
		...(drawnBefore?.views ? { views: drawnBefore.views.map(view => ({ ...view, shown: [...new Set(view.shown.map(id => oldIdToNewId.get(id) ?? id))] })) } : {}),
	};
	// Opened for the first time (a template, an imported project): lay the whole diagram out.
	// Otherwise only resources new since the last refresh are placed, beside what the user arranged.
	let architecture: Architecture;
	if (preservedIds.size === 0 && resources.length > 0) {
		architecture = fitResourceContainers(arrangeArchitecture(assembled, { refineContainers: true, origin: { x: 60, y: 60 } }));
	} else {
		if (preservedIds.size < resources.length) {
			const suggestions = suggestVisualContainers(assembled, layoutPairs(assembled), resource => !preservedIds.has(resource.id) && !resource.canvasLocked);
			for (const [id, parent] of suggestions) {
				byId.get(id)!.visualParentId = parent;
			}
			if (suggestions.size) { forgetResourceIndex(resources); }
		}
		layoutNewResources(assembled, preservedIds);
		// A saved canvas is never rearranged (Dale, 21 Dec: automatic layout did more harm than good).
		architecture = fitResourceContainers(assembled);
	}

	return {
		architecture,
		hasSourceById,
		sourceRevision: snapshot.sourceRevision,
		status: snapshot.status,
		idRemap: idRemapRecord,
		unplaced: new Set(resources.filter(resource => !preservedIds.has(resource.id)).map(resource => resource.id)),
	};
}

/** A copy of the architecture with every resource where `places` has it. */
function withPlaces(architecture: Architecture, places: Architecture): Architecture {
	const byId = new Map(places.resources.map(resource => [resource.id, resource]));
	return {
		...architecture, resources: architecture.resources.map(resource => {
			const at = byId.get(resource.id);
			if (!at) { return { ...resource }; }
			const { containerSize: _size, ...rest } = resource;
			return { ...rest, positions: structuredClone(at.positions), ...(at.containerSize ? { containerSize: { ...at.containerSize } } : {}) };
		})
	};
}

const drawnCopies = (resource: Resource | undefined, architecture: Architecture) => resource ? copiesOf(resource, architecture)?.keys.length ?? 1 : 1;

/** Whether a block is drawn more often than before. */
export function drawsMoreCopies(after: Architecture, before: Architecture): boolean {
	const earlier = new Map(before.resources.map(resource => [resource.id, resource]));
	return after.resources.some(resource => !isResourceContainer(resource) && drawnCopies(resource, after) > drawnCopies(earlier.get(resource.id), before));
}

/** Blocks that make more copies than before, and whose new copies would lie on what stands beside them. Only these get a new place. */
function crowdedCopies(before: Architecture, after: Architecture): Set<string> {
	const earlier = new Map(before.resources.map(resource => [resource.id, resource])); const crowded = new Set<string>();
	for (const resource of after.resources) {
		if (resource.canvasLocked || isResourceContainer(resource) || !earlier.has(resource.id) || drawnCopies(resource, after) <= drawnCopies(earlier.get(resource.id), before)) { continue; }
		const parent = visualParentId(resource); const own = resourceCanvasBounds(resource, after);
		const beside = after.resources.filter(other => other.id !== resource.id && visualParentId(other) === parent).map(other => {
			if (!isResourceContainer(other)) { return resourceCanvasBounds(other, after); }
			const { x, y } = other.positions.visual; const { width, height } = drawnDimensions(after, other, 'visual');
			return { left: x, top: y, right: x + width, bottom: y + height };
		});
		if (beside.some(area => shared(own, area) > 0)) { crowded.add(resource.id); }
	}
	return crowded;
}

/**
 * How many copies a block makes is in its values, which arrive after the blocks themselves got their places. What was
 * placed a moment ago is placed again with the room the copies need; anything else only moves when its new copies would
 * lie on something. `before` is the same architecture without the values. A canvas that was just opened is shown as it
 * was saved: there is nothing to compare the number of copies with, so only what is new on it is placed.
 */
export function makeRoomForCopies(architecture: Architecture, before: Architecture, unplaced: ReadonlySet<string>, opened = false): Architecture {
	const earlier = new Map(before.resources.map(resource => [resource.id, resource]));
	const grown = architecture.resources.filter(resource => !isResourceContainer(resource) && drawnCopies(resource, architecture) > drawnCopies(earlier.get(resource.id), before));
	if (!grown.length) { return architecture; }
	const moving = opened ? new Set<string>() : crowdedCopies(before, architecture);
	if (grown.some(resource => unplaced.has(resource.id))) { for (const id of unplaced) { moving.add(id); } }
	if (architecture.resources.every(resource => moving.has(resource.id) && unplaced.has(resource.id))) {
		return fitResourceContainers(arrangeArchitecture(architecture, { refineContainers: true, origin: { x: 60, y: 60 } }));
	}
	const next = { ...architecture, resources: architecture.resources.map(resource => ({ ...resource })) };
	for (const id of [...moving]) { if (next.resources.some(resource => resource.id === id && resource.canvasLocked)) { moving.delete(id); } }
	if (moving.size) { layoutNewResources(next, new Set(next.resources.filter(resource => !moving.has(resource.id)).map(resource => resource.id))); }
	return fitResourceContainers(next);
}

/**
 * A refresh is projected from what the files said last, which knows only the places of the last save. The person may
 * have moved things since, and places are not in the files, so the canvas decides: what is on it stays where it is, and
 * what is new gets its place beside it. Both sides of the rebase get those places, so it moves nothing by itself.
 * `present` and `base` still have the ids from before the refresh; `rekey` gives them the new ones.
 */
export function placeOnCanvas(incoming: Architecture, base: Architecture, present: Architecture, unplaced: ReadonlySet<string>, rekey: (architecture: Architecture) => Architecture = architecture => architecture): { readonly architecture: Architecture; readonly base: Architecture } {
	const standing = rekey(present);
	const here = new Set(standing.resources.map(resource => resource.id));
	let canvas = withPlaces(rebaseSnapshot(standing, rekey(base), incoming, { preserveConflicts: true }), standing);
	const crowded = crowdedCopies(standing, canvas);
	if (crowded.size || canvas.resources.some(resource => !here.has(resource.id))) {
		layoutNewResources(canvas, new Set(canvas.resources.filter(resource => !crowded.has(resource.id) && (here.has(resource.id) || !unplaced.has(resource.id))).map(resource => resource.id)));
		canvas = fitResourceContainers(canvas);
	}
	return { architecture: withPlaces(incoming, canvas), base: withPlaces(base, present) };
}

export interface HostDiagnostic extends Diagnostic {
	readonly source: 'local' | 'graph' | 'validation' | 'cli';
	readonly code?: string;
	readonly remediation?: string;
}

function resolveResourceIdByAddress(architecture: Architecture, address: string | undefined): string {
	if (!address) {
		return architecture.resources[0]?.id ?? '';
	}
	const trimmed = address.trim();
	const exact = architecture.resources.find(resource =>
		resource.id === trimmed
		|| resourceAddress(resource) === trimmed
		|| resource.name === trimmed
		|| (resource.kind === 'module' && `module.${resource.name}` === trimmed)
	);
	return exact?.id ?? architecture.resources[0]?.id ?? '';
}

/** Codes the service gives graph (parser) diagnostics; a validation run reports the same ones again. */
const GRAPH_DIAGNOSTIC_CODES: ReadonlySet<string> = new Set(['INVALID_TERRAFORM', 'DUPLICATE_DECLARATION', 'UNRESOLVED_REFERENCE', 'GRAPH_LIMIT', 'STATIC_ANALYSIS_WARNING']);

/** The resource whose block starts on that line of that file, if the canvas has it. */
function resourceIdAtLine(architecture: Architecture, file: string, line: number): string | undefined {
	const name = file.toLowerCase();
	return architecture.resources.find(resource => resource.sourceLine === line && resource.sourceFile?.toLowerCase() === name)?.id;
}

/**
 * Unify Rust graph diagnostics, Stage 3/5 ValidationRun findings, and Stage 9A CLI `validate -json`
 * diagnostics into Studio's Diagnostic model without losing source provenance.
 */
export function projectHostDiagnostics(
	architecture: Architecture,
	snapshot?: HostGraphSnapshot | null,
	validationRun?: HostValidationRun | null,
	engineValidateReport?: HostEngineValidateReport | null
): HostDiagnostic[] {
	// Findings about files that have changed since are history. They stay out until the check runs again.
	const current = <T>(report: T | null | undefined, revision: string | undefined) => !snapshot || !revision || revision === snapshot.sourceRevision ? report : undefined;
	validationRun = current(validationRun, validationRun?.capturedRevision);
	engineValidateReport = current(engineValidateReport, engineValidateReport?.sourceRevision);
	const out: HostDiagnostic[] = [];
	const fallbackResourceId = architecture.resources[0]?.id ?? '';

	if (snapshot) {
		snapshot.diagnostics.forEach((diag, index) => {
			const at = diag.source;
			out.push({
				id: `graph:${index}:${diag.code}${at ? `:${at.file}:${at.line}` : ''}`,
				resourceId: at ? resourceIdAtLine(architecture, at.file, at.line) ?? fallbackResourceId : fallbackResourceId,
				severity: diag.severity === 'error' ? 'error' : 'warning',
				code: diag.code,
				message: diag.message,
				source: 'graph',
				sourceRevision: snapshot.sourceRevision,
				...(at ? { location: { fileName: at.file, line: at.line, ...(at.column ? { column: at.column } : {}) } } : {}),
			});
		});
	}

	if (validationRun) {
		for (const nodeResult of Object.values(validationRun.nodeResults)) {
			for (const finding of nodeResult.findings) {
				// A validation run repeats the graph's own diagnostics; the graph already listed them once.
				if (snapshot && GRAPH_DIAGNOSTIC_CODES.has(finding.code)) {
					continue;
				}
				out.push({
					id: `validation:${finding.id}`,
					resourceId: finding.nodeId ?? nodeResult.nodeId ?? fallbackResourceId,
					severity: finding.severity === 'error' ? 'error' : 'warning',
					code: finding.code,
					message: finding.message,
					remediation: finding.remediation,
					source: 'validation',
					sourceRevision: validationRun.capturedRevision,
				});
			}
		}
	}

	if (engineValidateReport) {
		// Studio checks the inputs itself, once for each variable. The engine names one for every place that uses it.
		const undeclared = new Set(engineValidateReport.diagnostics.length ? undeclaredInputs(architecture) : []);
		engineValidateReport.diagnostics.forEach((diag, index) => {
			const input = /^Reference to undeclared input variable/i.test(diag.summary) ? /variable (?:with the name )?"([^"]+)"/.exec(diag.detail ?? '')?.[1] : undefined;
			if (input && undeclared.has(input)) {
				return;
			}
			const location = diag.filename ? `${diag.filename}${diag.line ? ':' + diag.line : ''}` : undefined;
			out.push({
				id: `cli:${engineValidateReport.engine}:${index}:${diag.summary}`,
				resourceId: resolveResourceIdByAddress(architecture, diag.address),
				severity: diag.severity === 'error' ? 'error' : 'warning',
				path: diag.address || location,
				message: diag.detail ? `${diag.summary} — ${diag.detail}` : diag.summary,
				source: 'cli',
				sourceRevision: engineValidateReport.sourceRevision,
				...(diag.filename ? { location: { fileName: diag.filename, ...(diag.line ? { line: diag.line } : {}), ...(diag.column ? { column: diag.column } : {}) } } : {}),
			});
		});
	}

	return out;
}

export function sanitizeDraftTfFileName(architectureName: string): string {
	const slug = architectureName
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64);
	return `${slug || 'cloudforge-studio'}.tf`;
}

/** Resolve the default `.tf` project file corresponding to the active selection or architecture. */
export function defaultTargetTfFile(architecture: Architecture, selectedResourceId?: string): string {
	if (selectedResourceId) {
		const selected = architecture.resources.find(item => item.id === selectedResourceId);
		if (selected?.sourceFile) {
			return resourceSourceFile(selected);
		}
	}
	const explicitFiles = architecture.resources
		.map(resource => resource.sourceFile)
		.filter((file): file is string => !!file && !file.startsWith('.') && /^[A-Za-z0-9._-]+\.tf$/i.test(file));
	if (explicitFiles.includes('main.tf')) {
		return 'main.tf';
	}
	if (explicitFiles.length > 0) {
		return explicitFiles[0];
	}
	// Every new architecture starts with a `main.tf` (the service's starter or a template), so the
	// first resources go there rather than into a second file named after the architecture.
	return 'main.tf';
}

/** Generate a guarded `.tf` draft payload scoped to the corresponding project `.tf` file. */
/** Terraform identifier the projection writes for a canvas name (mirrors terraformProjection). */
function terraformIdentifier(resource: Pick<Resource, 'name' | 'terraformName'>): string {
	if (resource.terraformName) {
		return resource.terraformName;
	}
	const cleaned = resource.name.replace(/[^A-Za-z0-9_-]/g, '_');
	return /^[A-Za-z_]/.test(resource.name) ? cleaned : '_' + cleaned;
}

export interface SourceChanges {
	/** Blocks in the file on disk that were deleted on the canvas. */
	readonly removeAddresses: readonly string[];
	/** Blocks renamed on the canvas; the service renames them in place and writes `moved`. */
	readonly renames: readonly { readonly from: string; readonly to: string }[];
}

/**
 * What the canvas changed in `fileName` compared with the host graph: deleted blocks and renamed
 * blocks. A focused save applies these; everything else the canvas does not generate is kept.
 */
export function sourceChanges(architecture: Architecture, snapshot: HostGraphSnapshot | null | undefined, fileName: string): SourceChanges {
	const removeAddresses: string[] = [];
	const renames: { from: string; to: string }[] = [];
	if (!snapshot) {
		return { removeAddresses, renames };
	}
	const current = new Map(architecture.resources.map(resource => [resource.id, resource]));
	const address = (kind: string, type: string | null, name: string) =>
		kind === 'resource' && type ? `${type}.${name}` : kind === 'data' && type ? `data.${type}.${name}` : kind === 'module' ? `module.${name}` : undefined;
	for (const node of snapshot.nodes) {
		if (!node.hasSource || node.sourceFile !== fileName) {
			continue;
		}
		const from = address(node.kind, node.resourceType, node.name);
		if (!from) {
			continue;
		}
		const resource = current.get(node.id);
		if (!resource) {
			removeAddresses.push(from);
			continue;
		}
		const name = terraformIdentifier(resource);
		if (node.kind !== 'data' && name !== node.name) {
			renames.push({ from, to: address(node.kind, node.resourceType, name)! });
		}
	}
	return { removeAddresses: removeAddresses.slice(0, 256), renames: renames.slice(0, 256) };
}

/** Outputs renamed on the canvas keep their place in the file: `output.old` becomes `output.new`. */
function outputRenames(architecture: Architecture, baseline: Architecture, fileName: string): { from: string; to: string }[] {
	const before = new Map((baseline.outputs ?? []).filter(output => outputSourceFile(baseline, output) === fileName).map(output => [output.id, output.name]));
	return (architecture.outputs ?? []).flatMap(output => {
		const name = before.get(output.id);
		return name && name !== output.name && outputSourceFile(architecture, output) === fileName ? [{ from: 'output.' + name, to: 'output.' + output.name }] : [];
	}).slice(0, 64);
}

function withOutputRenames(changes: SourceChanges, architecture: Architecture, baseline: Architecture | null | undefined, fileName: string): SourceChanges {
	const renames = baseline ? outputRenames(architecture, baseline, fileName) : [];
	return renames.length ? { ...changes, renames: [...changes.renames, ...renames] } : changes;
}

function baselineContents(baseline: Architecture, fileName: string, knownProjectFiles: ReadonlySet<string>): string {
	if (projectSourceFiles(baseline).includes(fileName)) {
		return terraformCode(baseline, undefined, fileName);
	}
	if (knownProjectFiles.has(fileName) || projectSourceFiles(baseline).length > 1) {
		return '';
	}
	return terraformCode(baseline);
}

export function buildDraftSavePayload(
	architecture: Architecture,
	fileName?: string,
	selectedResourceId?: string,
	snapshot?: HostGraphSnapshot | null,
	baseline?: Architecture | null
): { readonly fileName: string; readonly contents: string; readonly baseContents?: string; /** The person chose to write a secret in this file. */ readonly allowSecrets?: true } & SourceChanges {
	const safeName = fileName && /^[A-Za-z0-9._-]+\.tf$/i.test(fileName) && !fileName.startsWith('.')
		? fileName
		: defaultTargetTfFile(architecture, selectedResourceId);
	const files = projectSourceFiles(architecture);
	const knownProjectFiles = new Set<string>([
		...(baseline ? projectSourceFiles(baseline) : []),
		...(snapshot?.nodes.map(node => node.sourceFile).filter((name): name is string => typeof name === 'string' && name.length > 0) ?? []),
	]);
	// TF-02: if `safeName` previously held declarations on disk/baseline and was emptied by a move
	// or delete (or if the architecture already spans multiple `.tf` files), emit empty contents for
	// `safeName` instead of dumping the whole architecture into it. Keep the whole-architecture
	// fallback only when exporting a single-file draft into an explicitly chosen brand-new filename.
	const contents = files.includes(safeName)
		? terraformCode(architecture, undefined, safeName)
		: (knownProjectFiles.has(safeName) || files.length > 1 ? '' : terraformCode(architecture));
	return {
		fileName: safeName,
		contents,
		...(acceptsSecrets(architecture, safeName) ? { allowSecrets: true as const } : {}),
		...withOutputRenames(sourceChanges(architecture, snapshot, safeName), architecture, baseline, safeName),
		// What the canvas generated for this file when it loaded it: the service then applies only
		// what changed since, so canvas defaults never overwrite values in the file.
		...(baseline && baseline !== architecture ? { baseContents: baselineContents(baseline, safeName, knownProjectFiles) } : {}),
	};
}

/**
 * True when `next` is the architecture already on the canvas under new ids: the service mints a
 * new workspace id, and so new architecture ids, each time it reconnects to the project (for
 * example after a template writes its files), and the canvas then keeps its layout and edits.
 */
export function continuesArchitecture(previous: Pick<HostGraphSnapshot, 'workspaceId' | 'architectureName'> | null, next: Pick<HostGraphSnapshot, 'workspaceId' | 'architectureName'>): boolean {
	return !!previous && previous.workspaceId !== next.workspaceId && previous.architectureName === next.architectureName;
}

/**
 * What a refresh of the same architecture is projected from: the last state the files said
 * (`baseline`), not the canvas with its unsaved edits, so the new baseline stays a faithful copy
 * of the files and the next three-way save still sees those edits. Resources and connections
 * that exist only on the canvas (added and not yet reloaded) come from `present`, so a resource
 * the user just saved keeps its canvas configuration when it first appears in the graph.
 */
export function refreshPrevious(baseline: Architecture | null | undefined, present: Architecture): Architecture {
	if (!baseline || baseline === present) {
		return present;
	}
	const resourceIds = new Set(baseline.resources.map(resource => resource.id));
	const connectionIds = new Set(baseline.connections.map(connection => connection.id));
	return {
		...baseline,
		resources: [...baseline.resources, ...present.resources.filter(resource => !resourceIds.has(resource.id))],
		connections: [...baseline.connections, ...present.connections.filter(connection => !connectionIds.has(connection.id))],
	};
}

/**
 * After a save, the saved files say what the canvas said: resources of those files take the
 * saved canvas version (and ones deleted on the canvas leave), so the next baseline treats them
 * as saved even where `readResourceValues` cannot hydrate a value (expressions, bindings).
 */
export function adoptSavedFiles(baseline: Architecture, saved: Architecture, files: ReadonlySet<string>): Architecture {
	const savedById = new Map(saved.resources.map(resource => [resource.id, resource]));
	const inSavedFile = (resource: Architecture['resources'][number]) => files.has(resourceSourceFile(resource));
	const resources = baseline.resources
		.filter(resource => !inSavedFile(resource) || savedById.has(resource.id))
		.map(resource => {
			const mine = savedById.get(resource.id);
			return mine && (inSavedFile(resource) || inSavedFile(mine)) ? mine : resource;
		});
	const known = new Set(resources.map(resource => resource.id));
	for (const resource of saved.resources) {
		if (!known.has(resource.id) && inSavedFile(resource)) {
			resources.push(resource);
		}
	}
	return { ...baseline, resources };
}

/**
 * What a live save wrote when it left deletions for the person to review: the deleted resources are still in
 * the file, so the next baseline keeps them and the canvas goes on showing them as deleted and not saved.
 */
export function withUnsavedRemovals(saved: Architecture, baseline: Architecture, fileName: string): Architecture {
	const known = new Set(saved.resources.map(resource => resource.id));
	const removed = baseline.resources.filter(resource => !known.has(resource.id) && resourceSourceFile(resource) === fileName);
	return removed.length ? { ...saved, resources: [...saved.resources, ...removed] } : saved;
}

/**
 * A save that leaves the deletions out: they wait for the person's review. The text the canvas loaded must not have
 * those blocks either, or the service sees that the draft misses them and still takes it as a deletion.
 */
export function withoutRemovals<T extends DraftSavePayload>(payload: T): T {
	if (!payload.removeAddresses.length) { return payload; }
	return { ...payload, removeAddresses: [], ...(payload.baseContents ? { baseContents: withoutBlocks(payload.baseContents, new Set(payload.removeAddresses)) } : {}) };
}

export type DraftSavePayload = ReturnType<typeof buildDraftSavePayload>;

/**
 * Every project file the canvas changed since it loaded, ready for one `previewFocusedSaveBatch`.
 * A file is included when its generated text differs from what the canvas generated at load, or
 * when blocks in it were deleted or renamed. A file that only exists in the baseline (its last
 * resource moved or was deleted) is sent with empty contents so the three-way merge removes the
 * blocks the canvas no longer generates. Without a baseline nothing can be compared and the
 * result is empty; the single-file save handles that case.
 */
/** Every Terraform file of a canvas drawn before any architecture was open, to create one from it. */
export function newArchitectureFiles(architecture: Architecture): { fileName: string; contents: string }[] {
	return projectSourceFiles(architecture)
		.filter(fileName => /^[A-Za-z0-9._-]+\.tf$/i.test(fileName) && !fileName.startsWith('.'))
		.slice(0, 16)
		.map(fileName => ({ fileName, contents: terraformCode(architecture, undefined, fileName) }));
}

export const SAVE_ALL_BATCH_LIMIT = 16;

export interface SaveAllBatchEntry {
	readonly fileName: string;
	readonly contents: string;
	readonly removeAddresses?: readonly string[];
	readonly renames?: readonly { readonly from: string; readonly to: string }[];
	readonly baseContents?: string;
	readonly allowSecrets?: true;
}

export function changedFilePayloads(
	architecture: Architecture,
	snapshot?: HostGraphSnapshot | null,
	baseline?: Architecture | null,
	declarations?: readonly FileVariable[]
): DraftSavePayload[] {
	if (!baseline || baseline === architecture) {
		return [];
	}
	const current = projectSourceFiles(architecture);
	const before = projectSourceFiles(baseline);
	// `variable` blocks live outside the generated files, so their edits and deletions are folded in per file.
	const variables = declarations ? variableTerraformEdits(baseline, architecture, declarations) : undefined;
	const names = [...new Set([...current, ...before, ...(variables?.keys() ?? [])])].filter(name => /^[A-Za-z0-9._-]+\.tf$/i.test(name) && !name.startsWith('.'));
	const payloads: DraftSavePayload[] = [];
	for (const fileName of names) {
		const contents = current.includes(fileName) ? terraformCode(architecture, undefined, fileName) : '';
		const baseContents = before.includes(fileName) ? terraformCode(baseline, undefined, fileName) : '';
		const changes = withOutputRenames(sourceChanges(architecture, snapshot, fileName), architecture, baseline, fileName);
		const edit = variables?.get(fileName);
		if (!edit && contents === baseContents && !changes.removeAddresses.length && !changes.renames.length) {
			continue;
		}
		const allowed = acceptsSecrets(architecture, fileName) ? { allowSecrets: true as const } : {};
		payloads.push(edit ? {
			...allowed,
			fileName, renames: changes.renames,
			contents: [contents, ...edit.contents].filter(Boolean).join('\n\n'),
			baseContents: [baseContents, ...edit.base].filter(Boolean).join('\n\n'),
			removeAddresses: [...changes.removeAddresses, ...edit.removeAddresses]
		} : { ...allowed, fileName, contents, ...changes, baseContents });
	}
	return payloads;
}

/** Whether the canvas may hold Terraform the files do not have. An edit counts as one until it has been compared with the files. */
export function canvasDiffersFromFiles(
	present: Architecture,
	baseline: Architecture | null | undefined,
	checked: { readonly present?: Architecture; readonly baseline?: Architecture | null; readonly dirty: boolean },
): boolean {
	return !!baseline && present !== baseline && (checked.present !== present || checked.baseline !== baseline || checked.dirty);
}

/**
 * TF-03: Partition all changed canvas payloads plus optional missing project-file additions into
 * the 16-file guarded RPC batch (`batchFiles`) and any overflow (`deferredFileNames`) so no file
 * is ever silently omitted before confirmation or after apply.
 */
export function planSaveAllBatch(
	payloads: readonly DraftSavePayload[],
	additions: readonly { readonly fileName: string; readonly contents: string }[],
	limit: number = SAVE_ALL_BATCH_LIMIT,
): {
	readonly allFiles: readonly SaveAllBatchEntry[];
	readonly batchFiles: readonly SaveAllBatchEntry[];
	readonly deferredFileNames: readonly string[];
} {
	const files: SaveAllBatchEntry[] = payloads.map(payload => ({
		fileName: payload.fileName,
		contents: payload.contents,
		...(payload.removeAddresses.length ? { removeAddresses: payload.removeAddresses } : {}),
		...(payload.renames.length ? { renames: payload.renames } : {}),
		...(payload.baseContents !== undefined ? { baseContents: payload.baseContents } : {}),
		...(payload.allowSecrets ? { allowSecrets: true as const } : {}),
	}));
	for (const addition of additions) {
		const index = files.findIndex(file => file.fileName.toLowerCase() === addition.fileName.toLowerCase());
		if (index >= 0) {
			files[index] = { ...files[index], contents: files[index].contents.trimEnd() + '\n\n' + addition.contents };
		} else {
			files.push({ fileName: addition.fileName, contents: addition.contents });
		}
	}
	return {
		allFiles: files,
		batchFiles: files.slice(0, limit),
		deferredFileNames: files.slice(limit).map(file => file.fileName),
	};
}

/** The guarded merge would write nothing: every checked file already matches disk. */
export function savePreviewMatchesDisk(preview: { readonly files: readonly { readonly changed: boolean }[] } | null | undefined): boolean {
	return !!preview && preview.files.length > 0 && preview.files.every(file => !file.changed);
}

/**
 * A save-all preview that writes nothing can still leave Organise blocked. Catalogue icons
 * and a template layout replace the canvas object after the preview starts, so the object
 * that was checked is no longer the one on screen. Adopt the present canvas when it still
 * generates the same Terraform as that check. An edit during the preview keeps the old baseline.
 */
export function baselineAfterEmptySavePreview(
	present: Architecture,
	checked: Architecture | null | undefined,
	snapshot?: HostGraphSnapshot | null,
): Architecture | null {
	if (!checked) {
		return null;
	}
	if (present === checked) {
		return present;
	}
	if (changedFilePayloads(present, snapshot, checked).length !== 0) {
		return null;
	}
	if (changedFilePayloads(checked, snapshot, present).length !== 0) {
		return null;
	}
	return present;
}

/**
 * Serialize Studio's presentation state (mode, theme, selection, inspector, viewports, and
 * node positions) into the canonical `CanvasViewState` contract persisted by `CloudForgeCanvasPanel`.
 */
/** Resource presentation choices Terraform does not record, keyed by resource id. */
function appearance(architecture: Architecture, addresses: Readonly<Record<string, string>>): Record<string, HostResourceAppearance> | undefined {
	const out: Record<string, HostResourceAppearance> = {};
	for (const resource of architecture.resources.slice(0, 2048)) {
		const icon = resource.catalogue?.icon && !resource.catalogue.icon.endsWith('azure-resource-groups.svg') ? resource.catalogue.icon : undefined;
		// Save the box the resource is shown in, including one it follows from its Terraform parent:
		// that parent is not rebuilt on reopen when the source holds no reference edge to it.
		const parent = resource.visualParentId === undefined ? resource.parentId : resource.visualParentId;
		const visualParent = typeof parent === 'string' ? addresses[parent] : parent;
		const entry: HostResourceAppearance = {
			...(icon ? { icon } : {}),
			...(resource.iconSize ? { iconSize: resource.iconSize } : {}),
			...(resource.iconKind ? { iconKind: resource.iconKind } : {}),
			...(resource.iconOverride ? { override: { ...resource.iconOverride } } : {}),
			...(visualParent !== undefined ? { visualParent } : {}),
			...(resource.containerSize ? { containerSize: { ...resource.containerSize } } : {}),
			...(resource.containerStyle ? { containerStyle: resource.containerStyle } : {}),
			...(resource.containerFill ? { containerFill: resource.containerFill } : {}),
			...(resource.containerBorder ? { containerBorder: resource.containerBorder } : {}),
			...(resource.doc ? { doc: { ...resource.doc } } : {}),
			...(displayName(resource, architecture) ? { label: displayName(resource, architecture)!.slice(0, 200) } : {}),
		};
		if (Object.keys(entry).length) { out[resource.id] = entry; }
	}
	return Object.keys(out).length ? out : undefined;
}

/** Re-applies presentation choices to a resource rebuilt from the Terraform graph. */
function withAppearance(resource: Resource, look: HostResourceAppearance, idByAddress: ReadonlyMap<string | undefined, string>): Resource {
	const visualParentId = typeof look.visualParent === 'string' ? idByAddress.get(look.visualParent) : look.visualParent;
	return {
		...resource,
		...(look.icon && resource.catalogue ? { catalogue: { ...resource.catalogue, icon: look.icon } } : {}),
		...(look.iconSize ? { iconSize: look.iconSize } : {}),
		...(look.iconKind && Object.hasOwn(resourceTypes, look.iconKind) ? { iconKind: look.iconKind as ResourceKind } : {}),
		...(look.override ? { iconOverride: { ...look.override } } : {}),
		...(visualParentId !== undefined ? { visualParentId } : {}),
		...(look.containerSize ? { containerSize: { ...look.containerSize } } : {}),
		...(look.containerStyle === 'icon' ? { containerStyle: 'icon' as const } : {}),
		...(look.containerFill ? { containerFill: look.containerFill } : {}),
		...(look.containerBorder ? { containerBorder: look.containerBorder } : {}),
		...(parseDoc(look.doc) ? { doc: parseDoc(look.doc) } : {}),
		...(look.label ? { label: look.label } : {}),
	};
}

export function buildHostViewState(params: {
	readonly libraryProvider?: Provider;
	readonly architecture: Architecture;
	readonly mode: 'visual' | 'technical';
	readonly theme: 'workbench' | 'light' | 'dark';
	readonly selectedId: string;
	readonly focusedWorkspaceOpen: boolean;
	readonly inspectorOpen: boolean;
	readonly libraryOpen: boolean;
	readonly viewports?: Partial<Record<'visual' | 'technical', HostViewport>>;
	/** Graph presentation, persisted under its own key so pins never become design positions. */
	readonly graph?: HostGraphViewState;
	readonly organiseDismissed?: Readonly<Record<string, number>>;
}): HostViewState {
	const visualPositions: Record<string, HostPoint> = {};
	const technicalPositions: Record<string, HostPoint> = {};
	for (const resource of params.architecture.resources.slice(0, 2048)) {
		if (Number.isFinite(resource.positions.visual.x) && Number.isFinite(resource.positions.visual.y)) {
			visualPositions[resource.id] = {
				x: Math.round(resource.positions.visual.x),
				y: Math.round(resource.positions.visual.y),
			};
		}
		if (Number.isFinite(resource.positions.technical.x) && Number.isFinite(resource.positions.technical.y)) {
			technicalPositions[resource.id] = {
				x: Math.round(resource.positions.technical.x),
				y: Math.round(resource.positions.technical.y),
			};
		}
	}

	const viewports: Partial<Record<'visual' | 'technical', HostViewport>> = {};
	for (const key of ['visual', 'technical'] as const) {
		const vp = params.viewports?.[key];
		if (vp && Number.isFinite(vp.x) && Number.isFinite(vp.y) && Number.isFinite(vp.zoom) && vp.zoom >= 0.05 && vp.zoom <= 8) {
			viewports[key] = { x: vp.x, y: vp.y, zoom: vp.zoom };
		}
	}

	const addresses = resourceAddresses(params.architecture);
	const resourceAppearance = appearance(params.architecture, addresses);
	const drawings = serializeDrawingItems(params.architecture.items);
	const board = serializeBoard(params.architecture);
	return {
		mode: params.mode,
		theme: params.theme,
		grid: 'lines',
		selectedId: params.selectedId || null,
		focusedWorkspaceOpen: !!params.selectedId && params.focusedWorkspaceOpen,
		inspectorOpen: params.inspectorOpen,
		listOpen: params.libraryOpen,
		collapsedGroups: [],
		viewports,
		hiddenLayers: [],
		snapToGrid: true,
		frames: drawings.frames,
		annotations: drawings.annotations,
		...(board ? { board } : {}),
		nodePositions: {
			...(Object.keys(visualPositions).length ? { visual: visualPositions } : {}),
			...(Object.keys(technicalPositions).length ? { technical: technicalPositions } : {}),
		},
		checkpoints: [],
		sampleContext: null,
		...(params.graph ? { graph: params.graph } : {}),
		...(resourceAppearance ? { appearance: resourceAppearance } : {}),
		addresses,
		...(params.libraryProvider ? { libraryProvider: params.libraryProvider } : {}),
		...(params.architecture.defaultRegions ? { defaultRegions: { ...params.architecture.defaultRegions } } : {}),
		...(params.architecture.layoutOrigin ? { layoutOrigin: params.architecture.layoutOrigin } : {}),
		...(params.organiseDismissed && Object.keys(params.organiseDismissed).length ? { organiseDismissed: { ...params.organiseDismissed } } : {}),
	};
}

/** Merge Rust Stage 6 `cloudRegions` payloads into Studio's per-provider region options. */
export function resolveProviderRegions(
	provider: Provider,
	hostRegions?: Readonly<Partial<Record<'azure' | 'aws' | 'google', HostCloudRegionsPayload>>>
): string[] {
	const hostKey = provider === 'gcp' ? 'google' : provider;
	const payload = hostRegions?.[hostKey];
	if (!payload || (payload.regions.length === 0 && payload.isFallback)) {
		return [...providerRegions[provider]];
	}
	const out: string[] = [];
	const seen = new Set<string>();
	for (const region of payload.regions) {
		const label = provider === 'azure' ? (region.displayName || region.name) : region.name;
		if (label && !seen.has(label)) {
			seen.add(label);
			out.push(label);
		}
	}
	if (!payload.isFallback) { return out; }
	for (const fallback of providerRegions[provider]) {
		if (!seen.has(fallback)) {
			seen.add(fallback);
			out.push(fallback);
		}
	}
	return out;
}
