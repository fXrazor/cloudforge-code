/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { isArrowHead, isLinePattern, type ArrowHeadId, type LinePattern } from './arrowHeads.ts';
import { followContainerField } from './containerFollow.ts';
import { azureVmPilot, inputKey, moduleFor } from './readyModules.ts';
import { renameNetworkReference } from './networkExpression.ts';
import { variableError, variableUses, type VariableDefinition } from './variables.ts';
import { canConnect, canConnectEndpoints } from './designConnections.ts';
import { elementEndpoint, endpointKey, normaliseArchitectureConnections, type ArchitectureInput, type DesignEndpoint, type EndpointPort } from './connectionEndpoints.ts';
export type { DesignEndpoint } from './connectionEndpoints.ts';
import { applyCanvasCommand, canvasElements, type CanvasCommand } from './canvasOperations.ts';
import { createRekeyer } from './resourceIdentity.ts';
import { bindingKey, bindingTarget, acceptsAzureRegionInput, acceptsResourceRefs, attachesHeldReference, acceptsVariable, canBindField, fieldDefinition, fieldTargetPath, findResourceBlock, pruneBlockBindings, pruneBlockResourceRefs, type FieldTarget, type ResourceRefBinding, type ResourceRefEntry, type VariableBinding, type ListEntry } from './fieldBindings.ts';
import { fitResourceContainers, isResourceContainer, reparentResource, resourcePlacement, visualResourcePlacement, terraformIdentifier, resourceAddress, withoutOwnContainerValue } from './resourceHierarchy.ts';
import { settleMindMaps, type MindNode } from './mindMap.ts';
import type { BlockId } from './blocks.ts';
import type { SavedView } from './savedViews.ts';
import type { ElementDoc } from './elementDocs.ts';
import type { Swimlanes } from './swimlanes.ts';
import type { Kanban } from './kanban.ts';
import { settleTables, type DbTable, type Relation } from './schema.ts';
import type { NoteTag } from './noteTags.ts';
import type { ShapeId } from './shapes.ts';
import { withPageTexts, type PageText } from './projectPages.ts';
import { rebaseHistory } from './historyRebase.ts';
import { describeEdit } from './stepLabels.ts';
import { applyConflictResolutions, type SourceFieldConflict } from './sourceConflicts.ts';
import { followResourceChanges } from './outputs.ts';
import type { TerraformExtraBody } from './additionalTerraform.ts';
import { pruneTerraformExtras } from './additionalTerraform.ts';
import { withIdentifier } from './resourceNaming.ts';
export type DesignMode = 'visual' | 'technical';
export type ResourceKind = 'network' | 'subnet' | 'gateway' | 'cluster' | 'storage' | 'monitor' | 'group' | 'compute' | 'database' | 'module' | 'generic';
export type Provider = 'azure' | 'aws' | 'gcp';
export type Position = { x: number; y: number };

export interface CatalogueField {
 name: string; type: 'string' | 'number' | 'bool'; required?: boolean;
 description?: string; default?: string | number | boolean; options?: string[]; sensitive?: boolean;
}
export interface CatalogueEntry {
 blockKind?: 'data' | 'resource';
 type: string; label: string; service: string; category: string; icon: string; fields: CatalogueField[]; curated?: boolean; iconMatch?: string;
 providerVersion?: string; providerSource?: string;
}

export interface Resource {
	/** Only explicit overrides on the parent call. Child resources stay read-only. */
	localModuleEdits?: {
		source: string;
		values: Record<string, string | boolean | { literal: unknown } | null>;
	};
	parentId?: string;
	/** Visual containment override. Undefined follows inheritance; null explicitly means canvas. */
	visualParentId?: string | null;
	/** A sized resource can act as a visual container even without Terraform inheritance rules. */
	containerSize?: { width: number; height: number };
	/** `'icon'` draws a container as its icon and name only: no box, contents and nesting unchanged. */
	containerStyle?: 'icon';
	/** The colours chosen for a container box (`#rrggbb`). Drawing only, never Terraform. */
	containerFill?: string;
	containerBorder?: string;
	/** Its page of documentation. Never Terraform. */
	doc?: ElementDoc;
	inheritanceOverrides?: string[];
	canvasLocked?: boolean;
	iconSize?: number;
	fieldBindings?: Record<string, VariableBinding>;
	resourceRefs?: Record<string, ResourceRefBinding>;
	id: string;
	kind: ResourceKind;
	/** Terraform HCL block keyword (`resource` when omitted, `data` for data sources). */
	blockKind?: 'resource' | 'data';
	catalogue?: CatalogueEntry;
	provider: Provider;
	name: string;
	terraformName?: string;
	sourceFile?: string;
	sourceLine?: number;
	label?: string;
	iconKind?: ResourceKind;
	iconOverride?: { provider: Provider; icon: string; label: string };
	region: string;
	settings: Record<string, string>;
	blocks: ResourceBlock[];
	/** Sparse expressions/dynamic blocks which cannot be represented by ordinary form fields. */
	terraformExtras?: TerraformExtraBody;
	/**
	 * Arguments and blocks the `.tf` file sets but the canvas cannot show: `dynamic` blocks and lines the service
	 * hides because they look like a secret. Keys as in `bindingKey`. Only the checks read this, so that a field
	 * the file sets is not called missing; it is never written to a file.
	 */
	setInFile?: readonly string[];
	/** Secret fields whose typed value the person chose to write in the `.tf` file as it is. Keys as in `bindingKey`. */
	plainSecrets?: readonly string[];
	/** Terraform meta-arguments: count, for_each, depends_on and lifecycle. */
	meta?: ResourceMeta;
	positions: Record<DesignMode, Position>;
	/** True if this resource originates from a live Terraform source (hosted graph). */
	hasSource?: boolean;
}

/**
 * Terraform meta-arguments (Brainboard's "Extra attributes"). `count` and `for_each` are HCL
 * expression text (`2`, `var.zones`), `dependsOn` names canvas resources by id, and
 * `ignoreChanges` lists argument paths (`tags`, `site_config[0].app_command_line`).
 */
export interface ResourceMeta {
	count?: string;
	forEach?: string;
	dependsOn?: string[];
	lifecycle?: { preventDestroy?: boolean; createBeforeDestroy?: boolean; ignoreChanges?: string[] };
	/** The provider configuration this resource uses: `azurerm.west`, or `google-beta`. Unset is the default one. */
	provider?: string;
}

/**
 * A root module output (`output "name" { value = ... }`). `value` is HCL expression text, so an
 * output that reads one resource follows it by address; `file` is where the files declare it.
 */
export interface OutputDefinition {
	id: string;
	name: string;
	value: string;
	description?: string;
	sensitive?: boolean;
	file?: string;
}

export interface ResourceBlock {
	id: string;
	type: string;
	values: Record<string, string>;
	blocks: ResourceBlock[];
}

export interface Architecture {
	groups?: { id: string; label: string; members: string[] }[];
	layerOrder?: string[];
	name: string;
	/**
	 * How the current resource arrangement came to be (Q21). `'template'` means a template/import
	 * laid the resources out and a defective saved layout may be auto-repaired on reopen;
	 * `'user'` means the person arranged the canvas, so geometry alone never justifies reordering
	 * it. Absent on legacy states, which are treated conservatively as user-arranged.
	 */
	layoutOrigin?: 'template' | 'user';
	/** Region new resources start in, per provider (display label, e.g. "UK South"). Absent = provider fallback. */
	defaultRegions?: Partial<Record<Provider, string>>;
	variables?: VariableDefinition[];
	/** Root module outputs, read from and written to the files. */
	outputs?: OutputDefinition[];
	resources: Resource[];
	items: BoardItem[];
	connections: DesignConnection[];
	/** Appearance of derived dependency lines, keyed by dependency id or '*' for all. Never Terraform. */
	dependencyStyles?: Record<string, DependencyStyle>;
	/** Named views that show part of this design. Never Terraform. */
	views?: readonly SavedView[];
	/** Quick sketches only: Terraform pasted into the sketch, as written. Its resources are drawn, and become real with the project. */
	terraform?: readonly string[];
}

export type DependencyStyle = Partial<Pick<DesignConnection, 'routing' | 'pattern' | 'width' | 'stroke'>>;

export interface DesignConnection {
	id: string; source: DesignEndpoint; target: DesignEndpoint;
	/** Preserve source graph provenance separately from editable labels and appearance. */
	origin?: { kind: 'service'; edgeKind: string };
	label?: string;
	labelFontSize?: number;
	labelColor?: string;
	labelPosition?: 'above' | 'center' | 'below';
	routing?: 'straight' | 'elbow' | 'curve';
	/** Optional draggable bend/route point in world coordinates. Never Terraform. */
	waypoint?: Position;
	/** Two or more bends, in order from the start; replaces `waypoint` while set. */
	points?: Position[];
	stroke?: string;
	width?: number;
	pattern?: LinePattern;
	startArrow?: boolean;
	endArrow?: boolean;
	/** Which head an end has while its arrow is on; absent = a filled arrow. */
	startHead?: ArrowHeadId;
	endHead?: ArrowHeadId;
	/** Hop over the lines it crosses; straight and elbow lines only. */
	jumps?: boolean;
	/** Between two database tables: the columns it joins. */
	relation?: Relation;
}

/** The thickest line the menu offers. */
export const MAX_LINE_WIDTH = 12;
export interface BoardItem {
	canvasLocked?: boolean;
	italic?: boolean;
	underline?: boolean;
	textColor?: string;
	fontFamily?: string;
	textAlign?: 'left' | 'center' | 'right';
	verticalAlign?: 'top' | 'middle' | 'bottom';
	opacity?: number;
	id: string;
	kind: 'frame' | 'note' | 'text' | 'shape' | 'ink' | 'icon';
	shape?: ShapeId;
	/** `icon` drawings: a bundled Icons & Logos library path (`icon-library/thesvg/<slug>.svg`); the caption is `text`. */
	icon?: string;
	/** A frame drawn as a cloud scope, with that scope's official icon (an Azure subscription's gold key). */
	scope?: 'subscription';
	/** Clockwise degrees about the element's centre; drawings only (frames and resources stay upright). */
	rotation?: number;
	/** Freehand stroke for `ink` drawings, in a 0–100 viewBox stretched to the element. */
	path?: string;
	/** Coloured labels on a sticky note; kept, but not shown, while the note is switched to another type. */
	tags?: NoteTag[];
	strokeColor?: string;
	strokeWidth?: number;
	strokeStyle?: 'solid' | 'dashed' | 'dotted';
	text: string;
	fill?: string;
	fontSize?: number;
	bold?: boolean;
	positions: Record<DesignMode, Position>;
	width: number;
	height: number;
	members: string[];
	/** Its page of documentation. */
	doc?: ElementDoc;
	/** Shapes and frames: a cloud-neutral block, which can become a real resource. */
	block?: BlockId;
	/** Quick sketches only: the address of the pasted Terraform block that this drawing stands for. */
	terraform?: string;
	/** Shapes only: a documentation card, which shows its page. */
	card?: true;
	/** Shapes only: a Kanban board, with its columns and cards. */
	kanban?: Kanban;
	/** Shapes only: a database table, with its columns. */
	table?: DbTable;
	/** Frames only: split into titled lanes. */
	lanes?: Swimlanes;
	/** Text drawings only: a node of a mind map. */
	mind?: MindNode;
	/** Frames only: a 16:9 presentation slide, exported to PowerPoint in reading order. */
	slide?: true;
	/** Frames only: show the title without the outline and background. */
	containerStyle?: 'icon';
}

export interface History {
	past: Architecture[];
	present: Architecture;
	future: Architecture[];
	/**
	 * What each undo step did, for the session step list. `steps.past[i]` is the edit from
	 * `past[i]` to the next state; `steps.future[i]` is the edit that produces `future[i]`.
	 * Optional so plain snapshot histories still work; missing names show as "Edited the canvas".
	 */
	steps?: { past: HistoryStepMeta[]; future: HistoryStepMeta[] };
}

export interface HistoryStepMeta {
	readonly label: string;
	readonly at: number;
	/** Steps with the same key a moment apart join into one (live code typing is one step, not one per pause). */
	readonly key?: string;
}

/** Live code edits to the same resources within this long of each other are one step. */
export const LIVE_EDIT_JOIN_MS = 3000;

/** Undo steps kept for one session; the oldest go first. */
export const MAX_STEPS = 200;

const UNNAMED_STEP: HistoryStepMeta = { label: 'Edited the canvas', at: 0 };

/** Keeps step names lined up with the snapshots after a rebase or an older history. */
function alignSteps(steps: History['steps'], past: number, future: number): { past: HistoryStepMeta[]; future: HistoryStepMeta[] } {
	const before = steps?.past ?? [];
	const after = steps?.future ?? [];
	return {
		past: before.length >= past ? before.slice(before.length - past) : [...Array(past - before.length).fill(UNNAMED_STEP), ...before],
		future: after.length >= future ? after.slice(0, future) : [...after, ...Array(future - after.length).fill(UNNAMED_STEP)],
	};
}

/** A container added while every other one is shown as an icon joins them, so turning boxes off stays off. */
function withoutBox(architecture: Architecture, added: Resource): Resource {
	const containers = isResourceContainer(added) ? architecture.resources.filter(isResourceContainer) : [];
	return containers.length && containers.every(item => item.containerStyle === 'icon') ? { ...added, containerStyle: 'icon' } : added;
}

export type Edit =
	| { type: 'placeResource'; id: string; parentId?: string; visualParentId?: string | null; mode: DesignMode; positions?: Record<string,Position> }
	| { type: 'resizeContainer'; id: string; position: Position; width: number; height: number }
	/** Settles a resource that points at one container and stands in another: take the container's value, or move to the one it points at. */
	| { type: 'settleContainer'; id: string; path: string; use: 'container' | 'value' }
	| { type: 'useInheritance'; id: string; target: FieldTarget; enabled: boolean }
	| { type: 'canvas'; command: CanvasCommand }
	| { type: 'resizeResource'; id: string; position: Position; iconSize: number }
	| { type: 'bindVariable'; id: string; target: FieldTarget; variableId?: string; path?: string[] }
	| { type: 'setListEntries'; id: string; target: FieldTarget; items: ListEntry[] | null }
	| { type: 'bindResourceRef'; id: string; target: FieldTarget; refs?: ResourceRefEntry[] }
	| { type: 'updateConnection'; id: string; patch: Partial<Omit<DesignConnection, 'id' | 'source' | 'target'>> }
	| { type: 'reverseConnection'; id: string }
	/** Move a line whose ends are both on the bare canvas. */
	| { type: 'moveConnection'; id: string; dx: number; dy: number }
	/** Cloud-neutral blocks become these resources, which carry the ids of the blocks, so lines and frames keep them. */
	| { type: 'makeReal'; resources: Resource[] }
	/** The whole list of saved views. */
	| { type: 'setViews'; views: readonly SavedView[] }
	| { type: 'styleDependency'; key: string; patch: DependencyStyle | null }
	| { type: 'deleteConnection'; id: string }
	| { type: 'connectEndpoints'; id: string; source: DesignEndpoint; target: DesignEndpoint; style?: Pick<DesignConnection, 'routing' | 'endArrow' | 'stroke' | 'width' | 'points' | 'waypoint'> }
	| { type: 'reconnectConnection'; id: string; side: 'source' | 'target'; endpoint: DesignEndpoint }
	| { type: 'update'; id: string; typingGroup?: number; patch: Partial<Pick<Resource, 'name' | 'terraformName' | 'label' | 'iconKind' | 'iconOverride' | 'region' | 'settings' | 'blocks' | 'meta' | 'terraformExtras' | 'fieldBindings' | 'resourceRefs' | 'localModuleEdits'>> }
	| { type: 'move'; id: string; mode: DesignMode; position: Position }
	| { type: 'applyResourceCode'; resources: Resource[] }
	| { type: 'add'; resource: Resource }
	| { type: 'insert'; architecture: Architecture }
	/** Merge an imported project bundle: elements, connectors, groups, layer order and new variables, as one undo step. */
	| { type: 'mergeArchitecture'; architecture: Architecture }
	/** Swap in a precomputed architecture (bundle layout restore) as one undo step. */
	| { type: 'applyContent'; architecture: Architecture; label?: string }
	| { type: 'delete'; id: string }
	| { type: 'addItem'; item: BoardItem }
	/** Drop a connector on empty canvas: create the drawing there and link to it, as one undo step. */
	| { type: 'addConnectedItem'; source: string; sourcePort?: EndpointPort; item: BoardItem }
	| { type: 'updateItem'; id: string; patch: Partial<Pick<BoardItem, 'text' | 'width' | 'height' | 'fill' | 'fontSize' | 'bold' | 'shape' | 'icon' | 'strokeColor' | 'strokeWidth' | 'strokeStyle'>> }
	| { type: 'moveItem'; id: string; mode: DesignMode; position: Position }
	| { type: 'resizeItem'; id: string; mode: DesignMode; position: Position; width: number; height: number }
	| { type: 'deleteItem'; id: string }
	| { type: 'importVariables'; variables: VariableDefinition[]; override: boolean }
	| { type: 'addVariables'; variables: VariableDefinition[] }
	| { type: 'saveVariable'; variable: VariableDefinition; azureRegionTargets?: readonly string[] }
	| { type: 'deleteVariable'; id: string; inline?: boolean }
	| { type: 'saveOutput'; output: OutputDefinition }
	| { type: 'deleteOutput'; id: string }
	| { type: 'renameArchitecture'; name: string }
	| { type: 'setDefaultRegion'; provider: Provider; region?: string }
	| { type: 'resolveSourceConflicts'; conflicts: readonly SourceFieldConflict[] }
	| { type: 'connect'; source: string; target: string; style?: Pick<DesignConnection, 'width'> };

export type Action = Edit | { type: 'undo' } | { type: 'redo' } | { type: 'replace'; architecture: Architecture }
	/** Session step list: go to the state after step `index` (0 = before any step), undoing or redoing as needed. */
	| { type: 'jumpTo'; index: number }
	/** Session step list: takes back step `index` and forgets it with every step after it. */
	| { type: 'dropSteps'; index: number }
	/** Session step list: forgets every step. The canvas stays as it is. */
	| { type: 'clearSteps' }
	/** A live refresh of the same architecture: keeps undo/redo, rebased onto the refreshed state. */
	/** The text of project pages. It is part of the page and its own history, so no step of the canvas. */
	| { type: 'pageText'; pages: readonly PageText[] }
	| { type: 'rebase'; architecture: Architecture; base?: Architecture; rekey?: ReadonlyMap<string, string>; preserveConflicts?: boolean };

export function createHistory(architecture: ArchitectureInput): History {
	return { past: [], present: normaliseArchitectureConnections(architecture), future: [] };
}

function renameSubnetUses(architecture: Architecture, from: string, to: string): Architecture {
	const key = inputKey('network_interfaces');
	let changed = false;
	const resources = architecture.resources.map(resource => {
		const raw = resource.settings[key];
		if (!raw || !azureVmPilot(moduleFor(resource))) { return resource; }
		const next = renameNetworkReference(raw, from, to);
		if (next === raw) { return resource; }
		changed = true;
		return { ...resource, settings: { ...resource.settings, [key]: next } };
	});
	return changed ? { ...architecture, resources } : architecture;
}

export function renameNetworkVariable(architecture: Architecture, from: string, to: string) {
	const next = renameSubnetUses(architecture, 'var.' + from, 'var.' + to);
	return variableUses(next).has(from) ? undefined : next;
}

/** One edit, without history. */
export function editArchitecture(architecture: Architecture, action: Edit): Architecture {
	let next = editArchitectureOnce(architecture, action);
	if (next !== architecture && action.type === 'update' && action.patch.terraformName !== undefined) {
		const before = architecture.resources.find(r => r.id === action.id);
		const after = next.resources.find(r => r.id === action.id);
		if (before && after && resourceAddress(before) !== resourceAddress(after) &&
			/^(?:data\.)?azurerm_subnet\./.test(resourceAddress(before)) &&
			!next.resources.some(r => r !== after && resourceAddress(r) === resourceAddress(after))) {
			next = renameSubnetUses(next, resourceAddress(before) + '.id', resourceAddress(after) + '.id');
		}
	}
	// Switching a resource's resource group / network / VPC to another container on the canvas moves it there.
	return next !== architecture && (action.type === 'bindResourceRef' || action.type === 'update') ? followContainerField(next, action.id) : next;
}

function editArchitectureOnce(architecture: Architecture, action: Edit): Architecture {
	switch (action.type) {
		case 'placeResource': {
			const resource = architecture.resources.find(item=>item.id===action.id);
			if (!resource || resource.canvasLocked) { return architecture; }
			const placement = action.visualParentId !== undefined ? visualResourcePlacement(architecture,resource,action.visualParentId??undefined) : resourcePlacement(architecture,resource,action.parentId);
			if (!placement.ok) { return architecture; }
			const moved = action.positions ? applyCanvasCommand(architecture,{kind:'move',mode:action.mode,positions:action.positions,fit:false}) : architecture;
			return fitResourceContainers(reparentResource(moved,action.id,placement.parentId,action.visualParentId !== undefined ? action.visualParentId : undefined));
		}
		case 'resizeContainer': {
			const resource = architecture.resources.find(item=>item.id===action.id);
			if (!resource || !isResourceContainer(resource) || resource.canvasLocked || ![action.position.x,action.position.y,action.width,action.height].every(Number.isFinite) || action.width<280 || action.height<180 || action.width>10000 || action.height>10000) { return architecture; }
			if(resource.positions.visual.x===action.position.x&&resource.positions.visual.y===action.position.y&&resource.containerSize?.width===action.width&&resource.containerSize?.height===action.height){return architecture;}
			return fitResourceContainers({...architecture,resources:architecture.resources.map(item=>item.id===action.id?{...item,positions:{visual:action.position,technical:action.position},containerSize:{width:action.width,height:action.height}}:item)});
		}
		case 'settleContainer': {
			if (action.use === 'value') { return followContainerField(architecture, action.id); }
			const resource = architecture.resources.find(item => item.id === action.id);
			const settled = resource && withoutOwnContainerValue(architecture, resource, action.path);
			return settled && settled !== resource ? { ...architecture, resources: architecture.resources.map(item => item.id === action.id ? settled : item) } : architecture;
		}
		case 'useInheritance': {
			const resource = architecture.resources.find(item=>item.id===action.id); if (!resource) { return architecture; }
			const path = fieldTargetPath(resource,action.target).join('.'); const key = bindingKey(action.target);
			if (action.enabled) {
				const cleared = withoutOwnContainerValue(architecture, resource, path);
				if (cleared !== resource) { return {...architecture,resources:architecture.resources.map(item=>item.id===action.id?cleared:item)}; }
			}
			const fieldBindings = {...resource.fieldBindings}; const resourceRefs = {...resource.resourceRefs};
			if (action.enabled) { delete fieldBindings[key]; delete resourceRefs[key]; }
			const inheritanceOverrides = action.enabled ? (resource.inheritanceOverrides??[]).filter(item=>item!==path) : [...new Set([...(resource.inheritanceOverrides??[]),path])];
			if (inheritanceOverrides.join('|')===(resource.inheritanceOverrides??[]).join('|') && fieldBindings[key]===resource.fieldBindings?.[key] && resourceRefs[key]===resource.resourceRefs?.[key]) { return architecture; }
			return {...architecture,resources:architecture.resources.map(item=>item.id===action.id?{...item,fieldBindings,resourceRefs,inheritanceOverrides}:item)};
		}
		case 'canvas': return applyCanvasCommand(architecture, action.command);
		case 'bindVariable': {
			const resource = architecture.resources.find(item => item.id === action.id);
			if (!resource || !canBindField(resource,action.target)) { return architecture; }
			const target = action.target;
			if (target.kind === 'block' && !findResourceBlock(resource.blocks, target.blockId)) { return architecture; }
			const variable = architecture.variables?.find(item => item.id === action.variableId);
			if (action.variableId && (!variable || !acceptsVariable(variable, fieldDefinition(resource, target), action.path))) { return architecture; }
			const key = bindingKey(target); const fieldBindings = { ...resource.fieldBindings }; const resourceRefs = { ...resource.resourceRefs };
			if (fieldBindings[key]?.variableId === action.variableId && (fieldBindings[key]?.path ?? []).join('.') === (action.path ?? []).join('.') && (!action.variableId || !resourceRefs[key])) { return architecture; }
			if (action.variableId) { fieldBindings[key] = action.path?.length ? { variableId: action.variableId, path: [...action.path] } : { variableId: action.variableId }; delete resourceRefs[key]; } else { delete fieldBindings[key]; }
			const blocks = structuredClone(resource.blocks);
			const settings = { ...resource.settings };
			if (target.kind === 'setting' && action.variableId) { settings[target.name] ??= ''; }
			if (target.kind === 'block' && action.variableId) { const block = findResourceBlock(blocks, target.blockId)!; block.values[target.name] ??= ''; }
			const inheritanceOverrides = action.variableId ? [...new Set([...(resource.inheritanceOverrides??[]),fieldTargetPath(resource,target).join('.')])] : resource.inheritanceOverrides;
			return { ...architecture, resources: architecture.resources.map(item => item.id === action.id ? { ...item, fieldBindings, resourceRefs, blocks, settings, inheritanceOverrides } : item) };
		}
		case 'bindResourceRef': {
			const resource = architecture.resources.find(item => item.id === action.id);
			if (!resource || !canBindField(resource, action.target)) { return architecture; }
			const target = action.target;
			if (target.kind === 'block' && !findResourceBlock(resource.blocks, target.blockId)) { return architecture; }
			const refs = action.refs?.length ? action.refs : undefined;
			const definition = fieldDefinition(resource, target);
			if (refs && !acceptsResourceRefs(architecture, resource, refs, definition)) { return architecture; }
			const key = bindingKey(target);
			if (refs && attachesHeldReference(architecture, resource, refs, resource.resourceRefs?.[key]?.refs, definition)) { return architecture; }
			const resourceRefs = { ...resource.resourceRefs };
			const fieldBindings = { ...resource.fieldBindings };
			if (JSON.stringify(resourceRefs[key]?.refs ?? null) === JSON.stringify(refs ?? null) && (!refs || !fieldBindings[key])) { return architecture; }
			if (refs) { resourceRefs[key] = { refs: refs.map(entry => ({ resourceId: entry.resourceId, attribute: entry.attribute })) }; delete fieldBindings[key]; }
			else { delete resourceRefs[key]; }
			const blocks = structuredClone(resource.blocks);
			const settings = { ...resource.settings };
			if (target.kind === 'setting' && refs) { settings[target.name] ??= ''; }
			if (target.kind === 'block' && refs) { const block = findResourceBlock(blocks, target.blockId)!; block.values[target.name] ??= ''; }
			const inheritanceOverrides = refs ? [...new Set([...(resource.inheritanceOverrides ?? []), fieldTargetPath(resource, target).join('.')])] : resource.inheritanceOverrides;
			return { ...architecture, resources: architecture.resources.map(item => item.id === action.id ? { ...item, fieldBindings, resourceRefs, blocks, settings, inheritanceOverrides } : item) };
		}
		case 'setListEntries': {
			// A list that mixes typed values, variables and references. A list of plain values collapses back to an ordinary literal.
			const resource = architecture.resources.find(item => item.id === action.id);
			if (!resource || !canBindField(resource, action.target)) { return architecture; }
			const target = action.target;
			if (target.kind === 'block' && !findResourceBlock(resource.blocks, target.blockId)) { return architecture; }
			const definition = fieldDefinition(resource, target);
			if (definition && definition.type !== 'list') { return architecture; }
			const key = bindingKey(target); const items = action.items;
			const resourceRefs = { ...resource.resourceRefs }; const fieldBindings = { ...resource.fieldBindings };
			const blocks = structuredClone(resource.blocks); const settings = { ...resource.settings };
			const write = (text: string) => { if (target.kind === 'setting') { settings[target.name] = text; } else if (target.kind === 'block') { findResourceBlock(blocks, target.blockId)!.values[target.name] = text; } };
			const mixed = !!items && items.some(entry => entry.kind !== 'value');
			if (!mixed) {
				if (!resourceRefs[key]?.items && !items) { return architecture; }
				delete resourceRefs[key];
				if (items) { const numeric = (definition?.literalShape?.kind === 'list' || definition?.literalShape?.kind === 'set') && definition.literalShape.element?.kind === 'number'; write(items.length ? JSON.stringify(items.map(entry => { const text = entry.kind === 'value' ? entry.value : ''; return numeric && text.trim() && Number.isFinite(Number(text)) ? Number(text) : text; })) : ''); }
			} else {
				if (items.some(entry => entry.kind === 'variable' && !architecture.variables?.some(variable => variable.id === entry.variableId))) { return architecture; }
				const refs = items.flatMap(entry => entry.kind === 'ref' ? [{ resourceId: entry.resourceId, attribute: entry.attribute }] : []);
				if (refs.length && !acceptsResourceRefs(architecture, resource, refs, definition)) { return architecture; }
				if (attachesHeldReference(architecture, resource, refs, resourceRefs[key]?.refs, definition)) { return architecture; }
				const next = { refs, items: structuredClone(items) };
				if (JSON.stringify(resourceRefs[key] ?? null) === JSON.stringify(next) && !fieldBindings[key]) { return architecture; }
				resourceRefs[key] = next; delete fieldBindings[key];
				if (target.kind === 'setting') { settings[target.name] ??= ''; }
				if (target.kind === 'block') { findResourceBlock(blocks, target.blockId)!.values[target.name] ??= ''; }
			}
			const inheritanceOverrides = mixed ? [...new Set([...(resource.inheritanceOverrides ?? []), fieldTargetPath(resource, target).join('.')])] : resource.inheritanceOverrides;
			return { ...architecture, resources: architecture.resources.map(item => item.id === action.id ? { ...item, fieldBindings, resourceRefs, blocks, settings, inheritanceOverrides } : item) };
		}
		case 'resizeResource': {
			const resource = architecture.resources.find(item => item.id === action.id);
			if (!resource || isResourceContainer(resource) || resource.canvasLocked || ![action.position.x, action.position.y, action.iconSize].every(Number.isFinite) || action.iconSize < 24 || action.iconSize > 160) { return architecture; }
			if ((resource.iconSize ?? 48) === action.iconSize && resource.positions.visual.x === action.position.x && resource.positions.visual.y === action.position.y) { return architecture; }
			return fitResourceContainers({ ...architecture, resources: architecture.resources.map(item => item.id === action.id ? { ...item, iconSize: action.iconSize, positions: { visual: action.position, technical: action.position } } : item) });
		}
		case 'reverseConnection': {
			const connection = architecture.connections.find(item => item.id === action.id);
			if (!connection || connection.origin || connection.id.includes('->') || !canConnectEndpoints(architecture, connection.target, connection.source, connection.id)) { return architecture; }
			return { ...architecture, connections: architecture.connections.map(item => item.id === action.id ? { ...item, source: item.target, target: item.source, ...(item.points ? { points: [...item.points].reverse() } : {}) } : item) };
		}
		case 'moveConnection': {
			const link = architecture.connections.find(item => item.id === action.id);
			if (link?.source.kind !== 'point' || link.target.kind !== 'point' || !Number.isFinite(action.dx) || !Number.isFinite(action.dy) || (!action.dx && !action.dy)) { return architecture; }
			const shift = (point: Position) => ({ x: Math.round((point.x + action.dx) * 10) / 10, y: Math.round((point.y + action.dy) * 10) / 10 });
			const moved: DesignConnection = { ...link, source: { kind: 'point', position: shift(link.source.position) }, target: { kind: 'point', position: shift(link.target.position) }, ...(link.waypoint ? { waypoint: shift(link.waypoint) } : {}), ...(link.points ? { points: link.points.map(shift) } : {}) };
			return { ...architecture, connections: architecture.connections.map(item => item.id === link.id ? moved : item) };
		}
		case 'updateConnection': {
			const connection = architecture.connections.find(connection => connection.id === action.id);
			if (!connection) { return architecture; }
			const patch = action.patch;
			if ('source' in patch || 'target' in patch || 'id' in patch || 'origin' in patch) { return architecture; }
			const hasWaypoint = Object.hasOwn(patch, 'waypoint');
			let nextWaypoint: Position | undefined = connection.waypoint;
			if (hasWaypoint) {
				if (patch.waypoint === undefined) {
					nextWaypoint = undefined;
				} else if (!patch.waypoint || typeof patch.waypoint !== 'object' || !Number.isFinite(patch.waypoint.x) || !Number.isFinite(patch.waypoint.y)) {
					return architecture;
				} else {
					nextWaypoint = { x: Math.round(patch.waypoint.x * 10) / 10, y: Math.round(patch.waypoint.y * 10) / 10 };
				}
			}
			if (patch.width !== undefined && (!Number.isFinite(patch.width) || patch.width < 1 || patch.width > MAX_LINE_WIDTH)
				|| patch.stroke !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.stroke)
				|| patch.routing !== undefined && !['straight', 'elbow', 'curve'].includes(patch.routing)
				|| patch.pattern !== undefined && !isLinePattern(patch.pattern)
				|| patch.labelFontSize !== undefined && (!Number.isFinite(patch.labelFontSize) || patch.labelFontSize < 10 || patch.labelFontSize > 32)
				|| patch.labelColor !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.labelColor)
				|| patch.labelPosition !== undefined && !['above', 'center', 'below'].includes(patch.labelPosition)
				|| [patch.startHead, patch.endHead].some(head => head !== undefined && !isArrowHead(head))
				|| patch.points !== undefined && (!Array.isArray(patch.points) || patch.points.length > 60 || patch.points.some(point => !Number.isFinite(point?.x) || !Number.isFinite(point?.y)))
				|| patch.label !== undefined && patch.label.length > 200) { return architecture; }
			const sameWaypoint = (!nextWaypoint && !connection.waypoint) || (!!nextWaypoint && !!connection.waypoint && nextWaypoint.x === connection.waypoint.x && nextWaypoint.y === connection.waypoint.y);
			if (sameWaypoint && Object.entries(patch).filter(([key]) => key !== 'waypoint').every(([key, value]) => connection[key as keyof DesignConnection] === value)) { return architecture; }
			return {
				...architecture,
				connections: architecture.connections.map(item => {
					if (item.id !== action.id) { return item; }
					const updated: DesignConnection = { ...item, ...patch };
					if (hasWaypoint) {
						if (nextWaypoint) { updated.waypoint = nextWaypoint; }
						else { delete updated.waypoint; }
					}
					for (const key of ['points', 'startHead', 'endHead', 'stroke'] as const) { if (updated[key] === undefined) { delete updated[key]; } }
					if (!updated.jumps) { delete updated.jumps; }
					return updated;
				}),
			};
		}
		case 'makeReal': {
			const made = action.resources.filter(resource => architecture.items.some(item => item.id === resource.id && item.block && !item.canvasLocked)); if (!made.length) { return architecture; } const ids = new Set(made.map(item => item.id));
			return fitResourceContainers({ ...architecture, items: architecture.items.filter(item => !ids.has(item.id)), resources: [...architecture.resources, ...made.reduce<Resource[]>((done, resource) => [...done, withoutBox(architecture, withIdentifier(resource, [...architecture.resources, ...done]))], [])] });
		}
		case 'setViews': { const { views: _views, ...rest } = architecture; return action.views.length ? { ...rest, views: action.views } : rest; }
		case 'styleDependency': {
			const styles = { ...architecture.dependencyStyles };
			if (action.patch === null) {
				if (!(action.key in styles)) { return architecture; }
				delete styles[action.key];
			} else {
				const patch = action.patch;
				if (Object.keys(patch).some(key => !['routing', 'pattern', 'width', 'stroke'].includes(key))
					|| patch.width !== undefined && (!Number.isFinite(patch.width) || patch.width < 1 || patch.width > MAX_LINE_WIDTH)
					|| patch.stroke !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.stroke)
					|| patch.routing !== undefined && !['straight', 'elbow', 'curve'].includes(patch.routing)
					|| patch.pattern !== undefined && !isLinePattern(patch.pattern)) { return architecture; }
				const current = styles[action.key] ?? {};
				if (Object.entries(patch).every(([key, value]) => current[key as keyof DependencyStyle] === value)) { return architecture; }
				styles[action.key] = { ...current, ...patch };
			}
			const { dependencyStyles: _previous, ...rest } = architecture;
			return Object.keys(styles).length ? { ...rest, dependencyStyles: styles } : rest;
		}
		case 'deleteConnection':
			return architecture.connections.some(connection => connection.id === action.id && !connection.origin && !connection.id.includes('->')) ? { ...architecture, connections: architecture.connections.filter(connection => connection.id !== action.id) } : architecture;
		case 'connectEndpoints': {
			if (!action.id || action.id.includes('->') || architecture.connections.some(link => link.id === action.id) || !canConnectEndpoints(architecture, action.source, action.target)) { return architecture; }
			return { ...architecture, connections: [...architecture.connections, { id: action.id, source: action.source, target: action.target, ...action.style }] };
		}
		case 'reconnectConnection': {
			const link = architecture.connections.find(item => item.id === action.id);
			if (!link || link.id.includes('->') || !['source', 'target'].includes(action.side) || endpointKey(link[action.side], action.side) === endpointKey(action.endpoint, action.side)) { return architecture; }
			const next = { ...link, [action.side]: action.endpoint };
			if (!canConnectEndpoints(architecture, next.source, next.target, link.id)) { return architecture; }
			return { ...architecture, connections: architecture.connections.map(item => item.id === link.id ? next : item) };
		}
		case 'importVariables': {
			const variables = [...(architecture.variables ?? [])];
			for (const imported of action.variables) {
				const index = variables.findIndex(variable => variable.name === imported.name);
				if (index < 0) { variables.push(imported); } else if (action.override) { variables[index] = { ...imported, id: variables[index].id }; }
			}
			if (new Set(variables.map(variable => variable.id)).size !== variables.length || variables.some(variable => variableError(variable, variables))) { return architecture; }
			return { ...architecture, variables };
		}
		case 'addVariables': {
			const existing = architecture.variables ?? [];
			const variables = [...existing, ...action.variables];
			if (!action.variables.length || new Set(variables.map(variable => variable.id)).size !== variables.length || action.variables.some(variable => variableError(variable, variables))) { return architecture; }
			return { ...architecture, variables };
		}
		case 'saveVariable': {
			const variables = architecture.variables ?? [];
			if (variableError(action.variable, variables)) { return architecture; }
			const previous = variables.find(variable => variable.id === action.variable.id);
			const renamed = previous && previous.name !== action.variable.name
				? renameNetworkVariable(architecture, previous.name, action.variable.name) : architecture;
			if (!renamed) { return architecture; }
			const next = { ...renamed, variables: previous ? variables.map(variable => variable.id === previous.id ? action.variable : variable) : [...variables, action.variable] };
			if (!action.azureRegionTargets?.length) { return next; }
			if (action.variable.type !== 'string' || action.variable.sensitive) { return architecture; }
			const targets = new Set(action.azureRegionTargets);
			if (next.resources.filter(resource => targets.has(resource.id) && acceptsAzureRegionInput(resource)).length !== targets.size) { return architecture; }
			return { ...next, resources: next.resources.map(resource => {
				if (!targets.has(resource.id)) { return resource; }
				const key = bindingKey({ kind: 'region' });
				const resourceRefs = { ...resource.resourceRefs };
				delete resourceRefs[key];
				return {
					...resource, resourceRefs,
					fieldBindings: { ...resource.fieldBindings, [key]: { variableId: action.variable.id } },
					inheritanceOverrides: [...new Set([...resource.inheritanceOverrides ?? [], 'location'])],
				};
			}) };
		}
		case 'deleteVariable': {
			const variable = architecture.variables?.find(variable => variable.id === action.id);
			if (!variable) { return architecture; }
			const used = variableUses(architecture).get(variable.name);
			if (used && !action.inline) { return architecture; }
			const variables = architecture.variables!.filter(item => item.id !== action.id);
			if (!used) { return { ...architecture, variables }; }
			const resources = architecture.resources.map(resource => used.has(resource.id) ? inlineVariable(resource, variable) : resource);
			return { ...architecture, variables, resources };
		}
		case 'applyResourceCode': {
			const updates = new Map(action.resources.map(resource => [resource.id, resource]));
			if (action.resources.some(resource => !architecture.resources.some(existing => existing.id === resource.id))) { return architecture; }
			return { ...architecture, resources: architecture.resources.map(resource => updates.get(resource.id) ?? resource) };
		}
		case 'saveOutput': {
			const outputs = architecture.outputs ?? [];
			const index = outputs.findIndex(output => output.id === action.output.id);
			if (index >= 0 && JSON.stringify(outputs[index]) === JSON.stringify(action.output)) { return architecture; }
			return { ...architecture, outputs: index >= 0 ? outputs.map((output, at) => at === index ? action.output : output) : [...outputs, action.output] };
		}
		case 'deleteOutput':
			return architecture.outputs?.some(output => output.id === action.id) ? { ...architecture, outputs: architecture.outputs.filter(output => output.id !== action.id) } : architecture;
		case 'renameArchitecture':
			return { ...architecture, name: action.name };
		case 'setDefaultRegion': {
			const current = architecture.defaultRegions?.[action.provider];
			if ((action.region ?? undefined) === current) { return architecture; }
			const defaultRegions = { ...architecture.defaultRegions };
			if (action.region) { defaultRegions[action.provider] = action.region; } else { delete defaultRegions[action.provider]; }
			return { ...architecture, defaultRegions };
		}
		case 'update':
			if (!architecture.resources.some(resource => resource.id === action.id && Object.entries(action.patch).some(([key, value]) => resource[key as keyof Resource] !== value))) { return architecture; }
			return {
				...architecture,
				resources: architecture.resources.map(resource => resource.id === action.id ? { ...resource, ...(action.patch.name!==undefined?{terraformName:terraformIdentifier(resource)}:{}), ...action.patch, ...(action.patch.blocks ? {fieldBindings:pruneBlockBindings(resource,action.patch.blocks),resourceRefs:pruneBlockResourceRefs(resource,action.patch.blocks),terraformExtras:pruneTerraformExtras(resource,action.patch.blocks)} : {}) } : resource)
			};
		case 'move': return applyCanvasCommand(architecture,{kind:'move',mode:action.mode,positions:{[action.id]:action.position}});
		case 'insert':
   return fitResourceContainers({ ...architecture, resources: [...architecture.resources, ...action.architecture.resources], items: [...architecture.items, ...action.architecture.items], connections: [...architecture.connections, ...action.architecture.connections] });
  case 'applyContent':
			return fitResourceContainers(action.architecture);
  case 'mergeArchitecture': {
			const taken = new Set([...architecture.resources.map(item => item.id), ...architecture.items.map(item => item.id)]);
			const incoming = action.architecture;
			if ([...incoming.resources, ...incoming.items].some(item => taken.has(item.id))) { return architecture; }
			const names = new Set((architecture.variables ?? []).map(variable => variable.name));
			const variables = [...(architecture.variables ?? []), ...(incoming.variables ?? []).filter(variable => !names.has(variable.name))];
			const groups = [...(architecture.groups ?? []), ...(incoming.groups ?? [])];
			const layerOrder = architecture.layerOrder || incoming.layerOrder ? [...(architecture.layerOrder ?? []), ...(incoming.layerOrder ?? [])] : undefined;
			return fitResourceContainers({ ...architecture, resources: [...architecture.resources, ...incoming.resources], items: [...architecture.items, ...incoming.items], connections: [...architecture.connections, ...incoming.connections],
				...(variables.length ? { variables } : {}), ...(groups.length ? { groups } : {}), ...(layerOrder ? { layerOrder } : {}) });
		}
  case 'add':
			return fitResourceContainers({ ...architecture, resources: [...architecture.resources, withoutBox(architecture, withIdentifier(action.resource, architecture.resources))] });
		case 'delete':
			return applyCanvasCommand(architecture, { kind: 'delete', ids: [action.id] });
		case 'addItem':
			return { ...architecture, items: [...architecture.items, action.item] };
		case 'addConnectedItem': {
			if (architecture.items.some(item => item.id === action.item.id) || !canvasElements(architecture).some(element => element.id === action.source)) { return architecture; }
			const withItem = { ...architecture, items: [...architecture.items, action.item] };
			if (action.sourcePort && action.sourcePort !== 'output') {
				const opposite: Record<EndpointPort, EndpointPort> = { output: 'input', input: 'output', top: 'bottom', bottom: 'top' };
				return editArchitecture(withItem, { type: 'connectEndpoints', id: action.source + '-' + action.item.id + '-' + action.sourcePort, source: elementEndpoint(action.source, action.sourcePort), target: elementEndpoint(action.item.id, opposite[action.sourcePort]) });
			}
			return editArchitecture(withItem, { type: 'connect', source: action.source, target: action.item.id });
		}
		case 'updateItem':
			if (architecture.items.find(item => item.id === action.id)?.canvasLocked) { return architecture; }
			if (!architecture.items.some(item => item.id === action.id && Object.entries(action.patch).some(([key, value]) => item[key as keyof BoardItem] !== value))) { return architecture; }
			return { ...architecture, items: architecture.items.map(item => item.id === action.id ? { ...item, ...action.patch } : item) };
		case 'resizeItem':
			if (architecture.items.find(item => item.id === action.id)?.canvasLocked) { return architecture; }
			if (![action.width, action.height, action.position.x, action.position.y].every(Number.isFinite) || action.width <= 0 || action.height <= 0) { return architecture; }
			return editArchitecture(applyCanvasCommand(architecture, { kind: 'move', mode: action.mode, positions: { [action.id]: action.position }, alone: true }), { type: 'updateItem', id: action.id, patch: { width: action.width, height: action.height } });
		case 'deleteItem':
			return applyCanvasCommand(architecture, { kind: 'delete', ids: [action.id] });
		case 'moveItem': {
			return applyCanvasCommand(architecture, { kind: 'move', mode: action.mode, positions: { [action.id]: action.position } });
		}
		case 'resolveSourceConflicts':
			return applyConflictResolutions(architecture, action.conflicts);
		case 'connect':
			if (!canConnect(architecture, action.source, action.target)) {
				return architecture;
			}
			return {
				...architecture,
				connections: [...architecture.connections, {
					id: action.source + '-' + action.target,
					source: elementEndpoint(action.source),
					target: elementEndpoint(action.target),
					...action.style
				}]
			};
	}
}

/** An edit that only writes on a project page, as the new text of that page. */
function pageWriting(architecture: Architecture, action: Action): readonly PageText[] | undefined {
	if (action.type !== 'canvas' || action.command.kind !== 'doc') { return undefined; }
	const { id, doc, title, unlink } = action.command; const element = architecture.resources.find(item => item.id === id) ?? architecture.items.find(item => item.id === id); const held = element?.doc;
	if (!element || !held?.file || unlink || (title === undefined ? !doc : !('card' in element && element.card)) || doc?.file && doc.file !== held.file) { return undefined; }
	return [{ file: held.file, body: title === undefined ? doc!.body : held.body, kind: held.kind, ...(title !== undefined ? { title } : 'card' in element && element.card ? { title: element.text } : {}) }];
}

export function historyReducer(history: History, action: Action): History {
	if (action.type === 'replace') {
		return createHistory(action.architecture);
	}
	if (action.type === 'rebase') {
		// Ids the service renumbered are renamed through the whole history first, so undo stays on the right resource.
		const rekey = createRekeyer(action.rekey ?? new Map());
		const renamed = action.rekey?.size ? { ...history, past: history.past.map(rekey), present: rekey(history.present), future: history.future.map(rekey) } : history;
		const rebased = rebaseHistory(
			renamed,
			normaliseArchitectureConnections(action.architecture),
			action.base && normaliseArchitectureConnections(rekey(action.base)),
			action.preserveConflicts ? { preserveConflicts: true } : undefined,
		);
		return { ...rebased, steps: alignSteps(history.steps, rebased.past.length, rebased.future.length) };
	}
	if (action.type === 'pageText') {
		const show = (architecture: Architecture) => withPageTexts(architecture, action.pages);
		return { ...history, past: history.past.map(show), present: show(history.present), future: history.future.map(show) };
	}
	const pages = pageWriting(history.present, action);
	if (pages) { return historyReducer(history, { type: 'pageText', pages }); }
	if (action.type === 'jumpTo') {
		const target = Math.max(0, Math.min(Math.trunc(action.index), history.past.length + history.future.length));
		let moved = history;
		while (moved.past.length > target) { moved = historyReducer(moved, { type: 'undo' }); }
		while (moved.past.length < target) { moved = historyReducer(moved, { type: 'redo' }); }
		return moved;
	}
	const steps = alignSteps(history.steps, history.past.length, history.future.length);
	if (action.type === 'dropSteps') {
		const count = history.past.length + history.future.length;
		if (action.index < 1 || action.index > count) { return history; }
		// A step that is already undone goes without moving the canvas.
		const kept = historyReducer(history, { type: 'jumpTo', index: Math.min(history.past.length, action.index - 1) });
		const undone = action.index - 1 - kept.past.length;
		const names = alignSteps(kept.steps, kept.past.length, kept.future.length);
		return { ...kept, future: kept.future.slice(0, undone), steps: { past: names.past, future: names.future.slice(0, undone) } };
	}
	if (action.type === 'clearSteps') {
		return createHistory(history.present);
	}
	if (action.type === 'undo') {
		const previous = history.past.at(-1);
		return previous ? {
			past: history.past.slice(0, -1),
			present: previous,
			future: [history.present, ...history.future],
			steps: { past: steps.past.slice(0, -1), future: [steps.past.at(-1)!, ...steps.future] },
		} : history;
	}
	if (action.type === 'redo') {
		const next = history.future[0];
		return next ? {
			past: [...history.past, history.present],
			present: next,
			future: history.future.slice(1),
			steps: { past: [...steps.past, steps.future[0]], future: steps.future.slice(1) },
		} : history;
	}
	const next = settleTables(history.present, settleMindMaps(history.present, followResourceChanges(history.present, editArchitecture(history.present, action))));
	if (next === history.present) {
		return history;
	}
	const now = Date.now();
	const key = action.type === 'update' && action.typingGroup !== undefined
		? 'field:' + action.id + ':' + action.typingGroup
		: action.type === 'applyResourceCode' ? 'code:' + action.resources.map(resource => resource.id).sort().join(',') : undefined;
	const last = steps.past.at(-1);
	if (key && history.future.length === 0 && last?.key === key && now - last.at <= LIVE_EDIT_JOIN_MS && history.past.length > 0) {
		// Same resources still being typed: the step keeps its "before" state and moves its end forward.
		return { ...history, present: next, future: [], steps: { past: [...steps.past.slice(0, -1), { ...last, at: now }], future: [] } };
	}
	const meta: HistoryStepMeta = { label: describeEdit(action, history.present), at: now, ...(key ? { key } : {}) };
	return { past: [...history.past.slice(1 - MAX_STEPS), history.present], present: next, future: [], steps: { past: [...steps.past.slice(1 - MAX_STEPS), meta], future: [] } };
}

export interface Finding {
	resourceId: string;
	message: string;
}

/** Local draft checks only. Provider, source and cloud validation belong to Rust. */
export function checkDraft(architecture: Architecture): Finding[] {
	const findings: Finding[] = [];
	const addresses = new Set<string>();
	for (const resource of architecture.resources) {
		const address = resourceAddress(resource);
		if (!resource.name.trim()) {
			findings.push({ resourceId: resource.id, message: 'Enter a resource name.' });
		} else if (addresses.has(address)) {
			findings.push({ resourceId: resource.id, message: 'Use a unique Terraform address for this declaration.' });
		}
		addresses.add(address);
	}
	return findings;
}

/** Replaces every use of a variable in one resource with the variable's value, so the variable can be deleted. */
export function inlineVariable(resource: Resource, variable: VariableDefinition): Resource {
	const raw = variable.sensitive || variable.ephemeral ? undefined : (variable.value ?? variable.defaultValue);
	const literal = raw === undefined || raw === null ? '' : typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
	const escapedName = variable.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = new RegExp('\\$\\{\\s*var\\.' + escapedName + '\\s*\\}|\\bvar\\.' + escapedName + '(?![A-Za-z0-9_-])', 'g');
	const swap = (value: string): string => value.trim() === 'var.' + variable.name ? literal : value.replace(pattern, literal);
	const fieldBindings = { ...resource.fieldBindings };
	const settings = { ...resource.settings };
	const blocks = structuredClone(resource.blocks);
	let region = resource.region;
	for (const [key, binding] of Object.entries(resource.fieldBindings ?? {})) {
		if (binding.variableId !== variable.id) { continue; }
		delete fieldBindings[key];
		const target = bindingTarget(key);
		if (target?.kind === 'setting') { settings[target.name] = literal; }
		if (target?.kind === 'block') { const block = findResourceBlock(blocks, target.blockId); if (block) { block.values[target.name] = literal; } }
		if (target?.kind === 'region') { region = literal; }
	}
	for (const name of Object.keys(settings)) { settings[name] = swap(settings[name]); }
	const visit = (items: typeof blocks): void => { for (const block of items) { for (const name of Object.keys(block.values)) { block.values[name] = swap(block.values[name]); } visit(block.blocks); } };
	visit(blocks);
	const resourceRefs = Object.fromEntries(Object.entries(resource.resourceRefs ?? {}).map(([key, binding]) => [key, { ...binding, items: binding.items?.filter(entry => !(entry.kind === 'variable' && entry.variableId === variable.id)) }]));
	return { ...resource, region: swap(region), settings, blocks, fieldBindings, resourceRefs };
}
