/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure TypeScript adapters translating CloudForge Rust service Stage 3 (provider catalogue),
// Stage 4 (offline validation runner), and Stage 5 (guarded Terraform draft save) JSON-RPC
// responses into sanitized Architecture Canvas view models. Zero runtime `vscode` or DOM imports.

import { isSensitiveProperty } from './sensitiveNames.ts';
import type { InstanceProjection } from './protocol.ts';
import { parsePlanned } from '../deploy/cloudDrift.ts';
import type { LiteralMember, LiteralShape } from './literalSchema.ts';
import { staleUserMessage } from './staleRefresh.ts';
import type {
	CanvasAzureAksVersionInfo,
	CanvasAzureAksVersionsPayload,
	CanvasAzureDiskSkuInfo,
	CanvasAzureDiskSkusPayload,
	CanvasAzureVmImageInfo,
	CanvasAwsEksVersionInfo,
	CanvasAwsEksVersionsPayload,
	CanvasAwsInstanceTypeInfo,
	CanvasAwsInstanceTypesPayload,
	CanvasGcpGkeVersionInfo,
	CanvasGcpGkeVersionsPayload,
	CanvasGcpMachineTypeInfo,
	CanvasGcpMachineTypesPayload,
	CanvasAzurePostgresSkuInfo,
	CanvasAzurePostgresSkusPayload,
	CanvasAwsRdsInstanceClassInfo,
	CanvasAwsRdsOfferingsPayload,
	CanvasGcpSqlTierInfo,
	CanvasGcpSqlTiersPayload,
	CanvasAzureStorageSkuInfo,
	CanvasAzureStorageSkusPayload,
	CanvasAwsAvailabilityZoneInfo,
	CanvasAwsAvailabilityZonesPayload,
	CanvasGcpZoneInfo,
	CanvasGcpZonesPayload,
	CanvasAzureVmImagesPayload,
	CanvasAzureVmSizesPayload,
	CanvasAzureVmSizesStatus,
	CanvasAzureVmSkuInfo,
	CanvasCatalogueSnapshot,
	CanvasChildModuleRef,
	CanvasCloudRegion,
	CanvasCloudRegionsPayload,
	CanvasCorruptedMirrorPackage,
	CanvasDependencyReport,
	CanvasDetectedEngine,
	CanvasDiagnosticSummary,
	CanvasCatalogueTypes,
	CanvasEdgeSummary,
	CanvasEngineInitOfflineReport,
	CanvasEnginePlanActionKind,
	CanvasEnginePlanOutputChange,
	CanvasEnginePlanReport,
	CanvasPlanCloudTarget,
	CanvasEnginePlanResourceChange,
	CanvasEnginePlanSummary,
	CanvasEngineValidateDiagnostic,
	CanvasEngineValidateReport,
	CanvasExportAuditReport,
	CanvasGraphSnapshot,
	CanvasMirrorPackageKey,
	CanvasMirrorPackageSummary,
	CanvasModuleInspection,
	CanvasModuleOutput,
	CanvasModuleVariable,
	CanvasNodeSummary,
	CanvasOfflineMirrorReadiness,
	CanvasProviderDependency,
	CanvasSchemaDiffReport,
	CanvasSchemaImpactedItem,
	DraftSaveApplyResult,
	DraftSaveError,
	DraftSaveFinding,
	DraftSaveMergeSummary,
	CanvasSchemaPreview,
	DraftSavePreviewResult,
	SaveAllApplyResult,
	SaveAllPreviewFile,
	SaveAllPreviewResult,
	BlockMove
} from './protocol';
import { parseDiagnosticSource } from './protocol.ts';
import type {
	FieldAccess,
	FieldValueType,
	FormAttribute,
	FormBlockType,
	FormCoverage,
	FormSchema,
	SchemaKind,
	SchemaOutput
} from './schemaForm';
import type {
	RunnerFinding,
	RunnerNodeResult,
	RunnerNodeStatus,
	RunnerOutcome,
	RunnerStageId,
	RunnerStageStatus,
	RunnerStageSummary,
	RunnerTimelineEvent,
	ValidationRun
} from './validationRunner';

function collectPrerequisiteIds(graph: CanvasGraphSnapshot, targetNodeId: string): readonly string[] {
	const known = new Set(graph.nodes.map(n => n.id));
	if (!known.has(targetNodeId)) {
		return [];
	}
	const incoming = new Map<string, string[]>();
	for (const edge of graph.edges) {
		if (!known.has(edge.fromId) || !known.has(edge.toId) || edge.fromId === edge.toId) {
			continue;
		}
		let list = incoming.get(edge.toId);
		if (!list) {
			list = [];
			incoming.set(edge.toId, list);
		}
		list.push(edge.fromId);
	}
	const visited = new Set<string>([targetNodeId]);
	const stack = [targetNodeId];
	while (stack.length > 0) {
		const cur = stack.pop()!;
		for (const dep of incoming.get(cur) ?? []) {
			if (!visited.has(dep)) {
				visited.add(dep);
				stack.push(dep);
			}
		}
	}
	return graph.nodes.filter(n => visited.has(n.id)).map(n => n.id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, limit = 1024): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
}

function isSafeString(value: unknown, limit = 2048): value is string {
	return typeof value === 'string' && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
}

function isSha256(value: unknown): value is string {
	return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function isNonNegativeInt(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// ============================================================================
// Stage 3: Read-only Provider Catalogue Adapters
// ============================================================================

export function parseCatalogueSnapshots(value: unknown): readonly CanvasCatalogueSnapshot[] {
	if (!isRecord(value) || !Array.isArray(value.snapshots)) {
		return [];
	}
	const out: CanvasCatalogueSnapshot[] = [];
	for (const entry of value.snapshots) {
		if (!isRecord(entry) || !isRecord(entry.key)) {
			continue;
		}
		const { address, version, formatVersion, sha256 } = entry.key;
		if (!isNonEmptyString(address, 256) || !isNonEmptyString(version, 128) || !isNonEmptyString(formatVersion, 64) || !isSha256(sha256)) {
			continue;
		}
		const counts = isRecord(entry.counts) ? entry.counts : {};
		const resourceCount = isNonNegativeInt(counts.resources) ? counts.resources : 0;
		const dataSourceCount = isNonNegativeInt(counts.dataSources) ? counts.dataSources : 0;
		out.push({
			address,
			version,
			formatVersion,
			sha256,
			resourceCount,
			dataSourceCount,
		});
	}
	return out;
}

/** Extracts the provider short name from a Terraform type like `azurerm_subnet` -> `azurerm`. */
export function inferProviderTypePrefix(typeName: string): string | undefined {
	const idx = typeName.indexOf('_');
	if (idx <= 0) {
		return undefined;
	}
	return typeName.slice(0, idx).toLowerCase();
}

function compareSemverDescending(a: string, b: string): number {
	const aParts = a.split(/[.-]/).map(p => (/^\d+$/.test(p) ? Number(p) : p));
	const bParts = b.split(/[.-]/).map(p => (/^\d+$/.test(p) ? Number(p) : p));
	const len = Math.max(aParts.length, bParts.length);
	for (let i = 0; i < len; i++) {
		const av = aParts[i] ?? 0;
		const bv = bParts[i] ?? 0;
		if (typeof av === 'number' && typeof bv === 'number') {
			if (av !== bv) {
				return bv - av;
			}
		} else {
			const cmp = String(bv).localeCompare(String(av));
			if (cmp !== 0) {
				return cmp;
			}
		}
	}
	return 0;
}

/** Picks the newest verified catalogue snapshot whose address ends with `/<providerPrefix>`. */
export function selectBestSnapshotForType(
	snapshots: readonly CanvasCatalogueSnapshot[],
	typeName: string
): CanvasCatalogueSnapshot | undefined {
	const prefix = inferProviderTypePrefix(typeName);
	if (!prefix) {
		return undefined;
	}
	const matches = snapshots.filter(snap => {
		const segments = snap.address.toLowerCase().split('/');
		return segments.length === 3 && segments[2] === prefix;
	});
	if (matches.length === 0) {
		return undefined;
	}
	return [...matches].sort((a, b) => compareSemverDescending(a.version, b.version))[0];
}

function mapRustAccess(value: unknown): FieldAccess {
	switch (value) {
		case 'required':
			return 'required';
		case 'computedOnly':
		case 'computed_only':
			return 'computedOnly';
		default:
			return 'optional';
	}
}

/** Decode only the service's actual type/nested metadata; absent details stay absent. */
export function readLiteralShape(type: unknown, nested?: unknown, depth = 0): LiteralShape | undefined {
	if (depth > 16) { return undefined; }
	if (isRecord(nested) && Array.isArray(nested.attributes) && ['single', 'group', 'list', 'set', 'map'].includes(String(nested.mode))) {
		const members: Record<string, LiteralMember> = Object.create(null);
		for (const item of nested.attributes) {
			if (!isRecord(item) || typeof item.name !== 'string' || !/^[a-zA-Z0-9_]+$/.test(item.name)) { continue; }
			members[item.name] = { shape: readLiteralShape(item.typeExpr, item.nested, depth + 1), access: item.access === 'required' || item.access === 'computedOnly' ? item.access : 'optional', description: typeof item.description === 'string' ? item.description.slice(0, 2048) : undefined, sensitive: item.sensitive === true };
		}
		const object: LiteralShape = { kind: 'object', members };
		if (nested.mode === 'single' || nested.mode === 'group') { return object; }
		return { kind: nested.mode as 'list' | 'set' | 'map', element: object, ...(Number.isInteger(nested.minItems) && Number(nested.minItems) >= 0 ? { minItems: Number(nested.minItems) } : {}), ...(Number.isInteger(nested.maxItems) && Number(nested.maxItems) > 0 ? { maxItems: Number(nested.maxItems) } : {}) };
	}
	if (!isRecord(type)) { return undefined; }
	if (['string', 'number', 'bool', 'dynamic'].includes(String(type.kind))) { return { kind: type.kind as 'string' | 'number' | 'bool' | 'dynamic' }; }
	if (['list', 'set', 'map'].includes(String(type.kind))) { return { kind: type.kind as 'list' | 'set' | 'map', element: readLiteralShape(type.element, undefined, depth + 1) }; }
	if (type.kind === 'tuple' && Array.isArray(type.elements)) { return { kind: 'tuple', elements: type.elements.map(item => readLiteralShape(item, undefined, depth + 1) ?? { kind: 'dynamic' }) }; }
	if (type.kind === 'object' && isRecord(type.members)) {
		return { kind: 'object', members: Object.fromEntries(Object.entries(type.members).map(([name, member]) => [name, { shape: readLiteralShape(member, undefined, depth + 1) }])) };
	}
	return undefined;
}

function mapRustValueType(editor: unknown, typeExpr: unknown): FieldValueType {
	// Preserve structural types even when a coverage-gap editor has only a text fallback.
	if (isRecord(typeExpr)) {
		if (typeExpr.kind === 'tuple') { return 'listString'; }
		if (typeExpr.kind === 'dynamic') { return 'json'; }
	}
	if (typeof editor === 'string') {
		switch (editor) {
			case 'checkbox':
			case 'bool':
				return 'bool';
			case 'number':
				return 'number';
			case 'stringList':
			case 'list':
			case 'set':
				return 'listString';
			case 'stringMap':
			case 'map':
			case 'object':
				return 'mapString';
			case 'text':
			case 'textarea':
			case 'select':
			case 'secret':
				return 'string';
		}
	}
	if (isRecord(typeExpr) && typeof typeExpr.kind === 'string') {
		switch (typeExpr.kind) {
			case 'bool':
				return 'bool';
			case 'number':
				return 'number';
			case 'list':
			case 'set':
				return 'listString';
			case 'map':
			case 'object':
				return 'mapString';
		}
	}
	return 'string';
}

function mapRustAttributes(raw: unknown): FormAttribute[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const attrs: FormAttribute[] = [];
	for (const item of raw) {
		if (!isRecord(item) || !isNonEmptyString(item.name, 256) || !isNonEmptyString(item.path, 512)) {
			continue;
		}
		const access = mapRustAccess(item.access);
		const literalShape = readLiteralShape(item.typeExpr, item.nested);
		const valueType: FieldValueType = literalShape ? literalShape.kind === 'list' || literalShape.kind === 'set' || literalShape.kind === 'tuple' ? 'listString' : literalShape.kind === 'map' || literalShape.kind === 'object' ? 'mapString' : literalShape.kind === 'dynamic' ? 'json' : literalShape.kind : mapRustValueType(item.editor, item.typeExpr);
		const description = isSafeString(item.description, 2048) && item.description.trim().length > 0
			? item.description.trim()
			: `${item.name} (${valueType})`;
		attrs.push({
			name: item.name,
			path: item.path,
			access,
			valueType,
			...(literalShape ? { literalShape } : {}),
			description,
			...(item.sensitive === true ? { sensitive: true } : {}),
			...(item.deprecated === true ? { deprecated: true } : {}),
			...(item.writeOnly === true ? { writeOnly: true } : {}),
			...(item.access === 'optionalComputed' ? { optionalComputed: true } : {}),
		});
	}
	return attrs;
}

function mapRustBlocks(raw: unknown, depth = 0): FormBlockType[] {
	if (!Array.isArray(raw) || depth > 32) {
		return [];
	}
	const blocks: FormBlockType[] = [];
	for (const item of raw) {
		if (!isRecord(item) || !isNonEmptyString(item.name, 256) || !isNonEmptyString(item.path, 512) || !isRecord(item.block)) {
			continue;
		}
		const attributes = mapRustAttributes(item.block.attributes);
		const description = isSafeString(item.description, 2048) && item.description.trim().length > 0
			? item.description.trim()
			: `Nested ${item.name} block.`;
		blocks.push({
			name: item.name,
			path: item.path,
			...(isNonNegativeInt(item.minItems) ? { minItems: item.minItems } : {}),
			...(isNonNegativeInt(item.maxItems) ? { maxItems: item.maxItems } : {}),
			...(item.deprecated === true || item.block.deprecated === true ? { deprecated: true } : {}),
			description,
			attributes,
		});
		// The service sends a recursive tree; Studio reconstructs it from full paths.
		blocks.push(...mapRustBlocks(item.block.blocks, depth + 1));
	}
	return blocks;
}

function shortProviderSource(address: string): string {
	const segments = address.split('/');
	return segments.length === 3 ? `${segments[1]}/${segments[2]}` : address;
}

function providerDocsUrl(address: string, kind: SchemaKind, typeName: string, version: string): string {
	const source = shortProviderSource(address);
	const prefix = inferProviderTypePrefix(typeName);
	const slug = prefix && typeName.startsWith(`${prefix}_`) ? typeName.slice(prefix.length + 1) : typeName;
	const section = kind === 'dataSource' ? 'data-sources' : 'resources';
	return `https://registry.terraform.io/providers/${source}/${encodeURIComponent(version)}/docs/${section}/${slug}`;
}

/**
 * Adapts a Rust Stage 3 `getResourceFormSchema` result (`{ key, form }`) into the Canvas's
 * `FormSchema`, optionally merging curated offline defaults (like option dropdowns/examples).
 */
export function mapRustFormSchemaToCanvasFormSchema(
	value: unknown,
	bundledFallback?: FormSchema
): FormSchema | undefined {
	if (!isRecord(value) || !isRecord(value.key) || !isRecord(value.form) || !isRecord(value.form.block)) {
		return undefined;
	}
	const { address, version } = value.key;
	const { kind, typeName } = value.form;
	if (
		!isNonEmptyString(address, 256) ||
		!isNonEmptyString(version, 128) ||
		(kind !== 'resource' && kind !== 'dataSource') ||
		!isNonEmptyString(typeName, 256)
	) {
		return undefined;
	}

	const rawAttributes = mapRustAttributes(value.form.block.attributes);
	const bundledAttrMap = new Map((bundledFallback?.attributes ?? []).map(a => [a.name, a]));
	const attributes: FormAttribute[] = rawAttributes.map(attr => {
		const curated = bundledAttrMap.get(attr.name);
		return {
			...attr,
			...(curated?.options ? { options: curated.options } : {}),
			...(curated?.placeholder ? { placeholder: curated.placeholder } : {}),
		};
	});

	const blocks = mapRustBlocks(value.form.block.blocks);
	const outputs: SchemaOutput[] = attributes
		.filter(attr => attr.access === 'computedOnly' || attr.name === 'id' || attr.name === 'name')
		.slice(0, 12)
		.map(attr => ({
			name: attr.name,
			valueType: attr.valueType,
			description: attr.description,
			knownAtApply: attr.access === 'computedOnly',
		}));

	const description = isSafeString(value.form.description, 2048) && value.form.description.trim().length > 0
		? value.form.description.trim()
		: bundledFallback?.description ?? `Verified schema for ${typeName} from ${shortProviderSource(address)} ${version}.`;

	return {
		kind,
		typeName,
		providerSource: shortProviderSource(address),
		providerVersion: version,
		description,
		docsUrl: providerDocsUrl(address, kind, typeName, version),
		exampleHcl: '', // The service schema contains no verified documentation example.
		attributes,
		blocks,
		outputs: outputs.length > 0 ? outputs : (bundledFallback?.outputs ?? []),
	};
}

// ============================================================================
// Stage 4: Live Rust Validation Runner Adapter
// ============================================================================

export interface ServiceValidationStart {
	readonly runId: string;
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
	readonly state: string;
	readonly reused: boolean;
}

export function parseValidationStart(value: unknown): ServiceValidationStart | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.runId, 256) ||
		!isNonEmptyString(value.workspaceId, 256) ||
		!isNonEmptyString(value.architectureId, 256) ||
		!isSha256(value.sourceRevision) ||
		!isNonEmptyString(value.state, 64) ||
		typeof value.reused !== 'boolean'
	) {
		return undefined;
	}
	return {
		runId: value.runId,
		workspaceId: value.workspaceId,
		architectureId: value.architectureId,
		sourceRevision: value.sourceRevision,
		state: value.state,
		reused: value.reused,
	};
}

export interface ServicePollEvent {
	readonly seq: number;
	readonly elapsedMs: number;
	readonly kind: string;
	readonly payload: Record<string, unknown>;
}

export interface ServiceNodeStatus {
	readonly nodeId: string;
	readonly state: RunnerNodeStatus;
	readonly blockedBy: readonly string[];
	readonly reasonCode?: string;
}

export interface ServiceValidationFinding {
	readonly code: string;
	readonly severity: 'error' | 'warning' | 'info';
	readonly message: string;
	readonly nodeId: string | null;
}

export interface ServiceValidationPoll {
	readonly runId: string;
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
	readonly state: 'running' | 'completed' | 'completedWithWarnings' | 'failed' | 'cancelled';
	readonly stage: 'read_architecture' | 'map_dependencies' | 'static_checks';
	readonly coverage: 'complete' | 'partial';
	readonly coverageGaps: readonly string[];
	readonly elapsedMs: number;
	readonly nextCursor: number;
	readonly hasMore: boolean;
	readonly cursorGap: boolean;
	readonly events: readonly ServicePollEvent[];
	readonly snapshotNodes?: readonly ServiceNodeStatus[];
	readonly snapshotFindings?: readonly ServiceValidationFinding[];
}

function parseNodeCheckState(value: unknown): RunnerNodeStatus | undefined {
	switch (value) {
		case 'pending':
		case 'running':
		case 'success':
		case 'warning':
		case 'failed':
		case 'skipped':
			return value;
		default:
			return undefined;
	}
}

function parseSeverity(value: unknown): 'error' | 'warning' | 'info' {
	switch (String(value).toLowerCase()) {
		case 'error':
			return 'error';
		case 'warning':
			return 'warning';
		default:
			return 'info';
	}
}

export function parseValidationPoll(value: unknown): ServiceValidationPoll | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.runId, 256) ||
		!isNonEmptyString(value.workspaceId, 256) ||
		!isNonEmptyString(value.architectureId, 256) ||
		!isSha256(value.sourceRevision) ||
		!isNonNegativeInt(value.elapsedMs) ||
		!isNonNegativeInt(value.nextCursor) ||
		typeof value.hasMore !== 'boolean' ||
		typeof value.cursorGap !== 'boolean' ||
		!Array.isArray(value.events)
	) {
		return undefined;
	}
	const state = value.state;
	if (state !== 'running' && state !== 'completed' && state !== 'completedWithWarnings' && state !== 'failed' && state !== 'cancelled') {
		return undefined;
	}
	const stage = value.stage;
	if (stage !== 'read_architecture' && stage !== 'map_dependencies' && stage !== 'static_checks') {
		return undefined;
	}
	const coverage = value.coverage === 'complete' ? 'complete' : 'partial';
	const coverageGaps = Array.isArray(value.coverageGaps)
		? value.coverageGaps.filter((g): g is string => isNonEmptyString(g, 128))
		: [];

	const events: ServicePollEvent[] = [];
	for (const ev of value.events) {
		if (!isRecord(ev) || !isNonNegativeInt(ev.seq) || !isNonNegativeInt(ev.elapsedMs) || !isNonEmptyString(ev.kind, 64)) {
			continue;
		}
		events.push({
			seq: ev.seq,
			elapsedMs: ev.elapsedMs,
			kind: ev.kind,
			payload: isRecord(ev.payload) ? ev.payload : {},
		});
	}

	let snapshotNodes: ServiceNodeStatus[] | undefined;
	let snapshotFindings: ServiceValidationFinding[] | undefined;
	if (isRecord(value.snapshot)) {
		if (Array.isArray(value.snapshot.nodes)) {
			snapshotNodes = [];
			for (const item of value.snapshot.nodes) {
				if (!isRecord(item) || !isNonEmptyString(item.nodeId, 256)) {
					continue;
				}
				const nodeState = parseNodeCheckState(item.state);
				if (!nodeState) {
					continue;
				}
				const blockedBy = Array.isArray(item.blockedBy)
					? item.blockedBy.filter((id): id is string => isNonEmptyString(id, 256))
					: [];
				snapshotNodes.push({
					nodeId: item.nodeId,
					state: nodeState,
					blockedBy,
					...(isNonEmptyString(item.reasonCode, 128) ? { reasonCode: item.reasonCode } : {}),
				});
			}
		}
		if (Array.isArray(value.snapshot.findings)) {
			snapshotFindings = [];
			for (const f of value.snapshot.findings) {
				if (!isRecord(f) || !isNonEmptyString(f.code, 128) || !isNonEmptyString(f.message, 1024)) {
					continue;
				}
				snapshotFindings.push({
					code: f.code,
					severity: parseSeverity(f.severity),
					message: f.message,
					nodeId: isNonEmptyString(f.nodeId, 256) ? f.nodeId : null,
				});
			}
		}
	}

	return {
		runId: value.runId,
		workspaceId: value.workspaceId,
		architectureId: value.architectureId,
		sourceRevision: value.sourceRevision,
		state,
		stage,
		coverage,
		coverageGaps,
		elapsedMs: value.elapsedMs,
		nextCursor: value.nextCursor,
		hasMore: value.hasMore,
		cursorGap: value.cursorGap,
		events,
		snapshotNodes,
		snapshotFindings,
	};
}

function mapServiceOutcome(state: ServiceValidationPoll['state']): RunnerOutcome {
	switch (state) {
		case 'running':
			return 'running';
		case 'completed':
			return 'completed';
		case 'completedWithWarnings':
			return 'completed_with_warnings';
		case 'failed':
			return 'failed';
		case 'cancelled':
			return 'cancelled';
	}
}

function mapServiceStage(stage: unknown): RunnerStageId {
	switch (stage) {
		case 'read_architecture':
			return 'read';
		case 'map_dependencies':
			return 'dependencies';
		default:
			return 'checks';
	}
}

function findingRemediation(code: string): string {
	switch (code) {
		case 'DEPENDENCY_CYCLE':
			return 'Break the circular reference between these declarations in Terraform source.';
		case 'PREREQUISITE_CYCLE':
			return 'Resolve the upstream dependency cycle so dependent resources can be evaluated.';
		case 'PREREQUISITE_FAILED':
			return 'Fix the upstream resource error and rerun validation.';
		case 'UNRESOLVED_REFERENCE':
			return 'Verify the referenced declaration name or module output exists in this root.';
		case 'EXTERNAL_MODULE_UNVERIFIED':
			return 'External or unexpanded child modules are not statically evaluated in offline validation.';
		default:
			return 'Inspect the declaration in Terraform source and rerun validation.';
	}
}

function describeCoverageGap(code: string): string {
	switch (code) {
		case 'UNRESOLVED_REFERENCE':
			return 'One or more Terraform references could not be statically resolved.';
		case 'EXTERNAL_MODULE_UNVERIFIED':
			return 'External or unexpanded child modules were skipped by offline static analysis.';
		case 'PARTIAL_STATIC_GRAPH':
			return 'Static Terraform graph coverage is partial; check Diagnostics for details.';
		case 'FINDING_LIMIT':
			return 'Validation findings reached the 200-item protocol cap.';
		case 'CANCELLED':
			return 'Run was cancelled before all checks finished.';
		default:
			return `Partial coverage gap: ${code}.`;
	}
}

function reasonFromCode(code: string | undefined, blockedByNames: readonly string[]): string | undefined {
	if (!code) {
		return undefined;
	}
	switch (code) {
		case 'DEPENDENCY_CYCLE':
			return 'Dependency cycle prevents deterministic ordering.';
		case 'PREREQUISITE_CYCLE':
			return blockedByNames.length > 0
				? `Blocked by upstream cycle: ${blockedByNames.join(', ')}.`
				: 'Blocked by an upstream dependency cycle.';
		case 'PREREQUISITE_FAILED':
			return blockedByNames.length > 0
				? `Blocked by prerequisite failure: ${blockedByNames.join(', ')}.`
				: 'Blocked by a failed prerequisite resource.';
		case 'UNRESOLVED_REFERENCE':
			return 'Contains an unresolved static Terraform reference.';
		case 'EXTERNAL_MODULE_UNVERIFIED':
			return 'External child module is not expanded offline.';
		default:
			return code;
	}
}

export interface MapValidationRunContext {
	readonly graph: CanvasGraphSnapshot;
	readonly scope: 'architecture' | 'resource';
	readonly targetNodeId: string | null;
	readonly attempt: number;
	readonly previousRunId: string | null;
	readonly startedAtMs: number;
	readonly accumulatedEvents: readonly ServicePollEvent[];
}

/** Projects a live Rust Stage 4 `pollValidationRun` snapshot and accumulated events into `ValidationRun`. */
export function mapServiceValidationPollToRun(
	poll: ServiceValidationPoll,
	ctx: MapValidationRunContext
): ValidationRun {
	const nodeById = new Map(ctx.graph.nodes.map(n => [n.id, n]));
	const analyzedNodeIds = ctx.scope === 'resource' && ctx.targetNodeId
		? collectPrerequisiteIds(ctx.graph, ctx.targetNodeId)
		: ctx.graph.nodes.map(n => n.id);
	const scopeSet = new Set(analyzedNodeIds);

	const findingsByNode = new Map<string, RunnerFinding[]>();
	const cycleNodeSet = new Set<string>();
	let findingIdx = 1;
	for (const f of poll.snapshotFindings ?? []) {
		if (f.nodeId && !scopeSet.has(f.nodeId)) {
			continue;
		}
		if (f.code === 'DEPENDENCY_CYCLE' && f.nodeId) {
			cycleNodeSet.add(f.nodeId);
		}
		if (f.nodeId) {
			let list = findingsByNode.get(f.nodeId);
			if (!list) {
				list = [];
				findingsByNode.set(f.nodeId, list);
			}
			list.push({
				id: `svc-f-${findingIdx++}`,
				nodeId: f.nodeId,
				code: f.code,
				severity: f.severity,
				message: f.message,
				remediation: findingRemediation(f.code),
			});
		}
	}

	const nodeResults: Record<string, RunnerNodeResult> = {};
	for (const nodeSnap of poll.snapshotNodes ?? []) {
		if (!scopeSet.has(nodeSnap.nodeId)) {
			continue;
		}
		if (nodeSnap.reasonCode === 'DEPENDENCY_CYCLE') {
			cycleNodeSet.add(nodeSnap.nodeId);
		}
		const blockerNames = nodeSnap.blockedBy.map(id => nodeById.get(id)?.name ?? id);
		const findings = findingsByNode.get(nodeSnap.nodeId) ?? [];
		const reason = reasonFromCode(nodeSnap.reasonCode, blockerNames)
			?? findings.find(f => f.severity === 'error')?.message;
		nodeResults[nodeSnap.nodeId] = {
			nodeId: nodeSnap.nodeId,
			status: nodeSnap.state,
			...(reason ? { reason } : {}),
			blockedBy: nodeSnap.blockedBy,
			findings,
			schemaCovered: true,
		};
	}

	const stageStatus: Record<RunnerStageId, { status: RunnerStageStatus; durationMs: number; detail: string }> = {
		read: { status: 'pending', durationMs: 0, detail: `Revision ${poll.sourceRevision.slice(0, 8)}` },
		dependencies: { status: 'pending', durationMs: 0, detail: 'Awaiting dependency analysis' },
		checks: { status: 'pending', durationMs: 0, detail: `${analyzedNodeIds.length} resource(s) in scope` },
	};

	const timelineEvents: RunnerTimelineEvent[] = [];
	for (const ev of ctx.accumulatedEvents.slice(-400)) {
		const stageId = mapServiceStage(ev.payload.stage);
		if (ev.kind === 'stageStarted') {
			stageStatus[stageId] = { ...stageStatus[stageId], status: 'running' };
			timelineEvents.push({
				sequence: ev.seq,
				timestampMs: ctx.startedAtMs + ev.elapsedMs,
				stage: stageId,
				nodeId: null,
				status: 'running',
				message: `Started stage ${String(ev.payload.stage ?? stageId)}.`,
			});
		} else if (ev.kind === 'stageFinished') {
			const rawStatus = ev.payload.status;
			const st: RunnerStageStatus = rawStatus === 'failed'
				? 'failed'
				: rawStatus === 'warning'
					? 'warning'
					: rawStatus === 'skipped'
						? 'skipped'
						: 'completed';
			const dur = isNonNegativeInt(ev.payload.durationMs) ? ev.payload.durationMs : ev.elapsedMs;
			stageStatus[stageId] = {
				status: st,
				durationMs: dur,
				detail: stageId === 'dependencies'
					? (cycleNodeSet.size > 0 ? `${cycleNodeSet.size} cycle member(s)` : 'Acyclic')
					: stageStatus[stageId].detail,
			};
			timelineEvents.push({
				sequence: ev.seq,
				timestampMs: ctx.startedAtMs + ev.elapsedMs,
				stage: stageId,
				nodeId: null,
				status: st,
				message: `Finished stage ${String(ev.payload.stage ?? stageId)} (${st}).`,
			});
		} else if (ev.kind === 'nodeUpdated') {
			const nid = isNonEmptyString(ev.payload.nodeId, 256) ? ev.payload.nodeId : null;
			if (nid && !scopeSet.has(nid)) {
				continue;
			}
			const st = parseNodeCheckState(ev.payload.state) ?? 'running';
			const label = nid ? (nodeById.get(nid)?.name ?? nid) : 'resource';
			timelineEvents.push({
				sequence: ev.seq,
				timestampMs: ctx.startedAtMs + ev.elapsedMs,
				stage: 'checks',
				nodeId: nid,
				status: st,
				message: `${label}: ${st}${isNonEmptyString(ev.payload.reasonCode, 128) ? ` (${ev.payload.reasonCode})` : ''}.`,
			});
		} else if (ev.kind === 'findingAdded') {
			const nid = isNonEmptyString(ev.payload.nodeId, 256) ? ev.payload.nodeId : null;
			if (nid && !scopeSet.has(nid)) {
				continue;
			}
			const sev = parseSeverity(ev.payload.severity);
			const msg = isNonEmptyString(ev.payload.message, 512) ? ev.payload.message : String(ev.payload.code ?? 'Finding');
			timelineEvents.push({
				sequence: ev.seq,
				timestampMs: ctx.startedAtMs + ev.elapsedMs,
				stage: 'checks',
				nodeId: nid,
				status: sev === 'error' ? 'failed' : sev === 'warning' ? 'warning' : 'success',
				message: msg,
			});
		} else if (ev.kind === 'runFinished') {
			const st: RunnerStageStatus = poll.state === 'failed'
				? 'failed'
				: poll.state === 'cancelled'
					? 'skipped'
					: poll.state === 'completedWithWarnings'
						? 'warning'
						: 'completed';
			timelineEvents.push({
				sequence: ev.seq,
				timestampMs: ctx.startedAtMs + ev.elapsedMs,
				stage: 'checks',
				nodeId: null,
				status: st,
				message: `Rust validation finished: ${mapServiceOutcome(poll.state).replace(/_/g, ' ')} (${poll.coverage} coverage).`,
			});
		}
	}

	const outcome = mapServiceOutcome(poll.state);
	const isTerminal = outcome !== 'running';
	if (isTerminal) {
		if (stageStatus.read.status === 'pending' || stageStatus.read.status === 'running') {
			stageStatus.read = { ...stageStatus.read, status: outcome === 'cancelled' ? 'skipped' : 'completed' };
		}
		if (stageStatus.dependencies.status === 'pending' || stageStatus.dependencies.status === 'running') {
			stageStatus.dependencies = {
				...stageStatus.dependencies,
				status: outcome === 'cancelled' ? 'skipped' : cycleNodeSet.size > 0 ? 'failed' : 'completed',
				detail: cycleNodeSet.size > 0 ? `${cycleNodeSet.size} cycle member(s)` : 'Acyclic',
			};
		}
		if (stageStatus.checks.status === 'pending' || stageStatus.checks.status === 'running') {
			stageStatus.checks = {
				...stageStatus.checks,
				status: outcome === 'cancelled'
					? 'skipped'
					: outcome === 'failed'
						? 'failed'
						: outcome === 'completed_with_warnings'
							? 'warning'
							: 'completed',
			};
		}
	}

	const stages: RunnerStageSummary[] = [
		{ id: 'read', label: 'Read Architecture (Rust)', ...stageStatus.read },
		{ id: 'dependencies', label: 'Map Dependencies (Rust)', ...stageStatus.dependencies },
		{ id: 'checks', label: 'Static Checks (Rust)', ...stageStatus.checks },
	];

	return {
		runId: poll.runId,
		attempt: ctx.attempt,
		previousRunId: ctx.previousRunId,
		scope: ctx.scope,
		targetNodeId: ctx.targetNodeId,
		analyzedNodeIds,
		workspaceId: poll.workspaceId,
		architectureId: poll.architectureId,
		capturedRevision: poll.sourceRevision,
		stale: false,
		outcome,
		coverage: poll.coverage,
		coverageNotes: poll.coverageGaps.map(describeCoverageGap),
		startedAtMs: ctx.startedAtMs,
		finishedAtMs: isTerminal ? ctx.startedAtMs + poll.elapsedMs : null,
		stages,
		nodeResults,
		cycleNodeIds: [...cycleNodeSet],
		events: timelineEvents,
	};
}

// ============================================================================
// Stage 5: Guarded Terraform Draft Save Adapters
// ============================================================================

export function parseDraftSavePreview(value: unknown): DraftSavePreviewResult | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.fileName, 255) ||
		typeof value.created !== 'boolean' ||
		!isSha256(value.sourceRevision) ||
		!isSha256(value.afterSha256) ||
		!isNonNegativeInt(value.addedLines) ||
		!isNonNegativeInt(value.removedLines) ||
		!Array.isArray(value.findings) ||
		!isNonEmptyString(value.previewToken, 256)
	) {
		return undefined;
	}
	if (value.beforeSha256 !== undefined && !isSha256(value.beforeSha256)) {
		return undefined;
	}
	const findings: DraftSaveFinding[] = [];
	for (const f of value.findings) {
		if (!isRecord(f) || !isNonEmptyString(f.code, 128) || !isNonEmptyString(f.file, 255)) {
			continue;
		}
		findings.push({
			code: f.code,
			file: f.file,
			...(isNonNegativeInt(f.line) ? { line: f.line } : {}),
		});
	}
	return {
		fileName: value.fileName,
		created: value.created,
		sourceRevision: value.sourceRevision,
		...(typeof value.beforeSha256 === 'string' ? { beforeSha256: value.beforeSha256 } : {}),
		afterSha256: value.afterSha256,
		addedLines: value.addedLines,
		removedLines: value.removedLines,
		findings,
		previewToken: value.previewToken,
		...(value.focused === true ? optionalMerge(value.merge) : {}),
	};
}

function addressList(value: unknown): string[] | undefined {
	if (!Array.isArray(value) || value.length > 2048) {
		return undefined;
	}
	return value.filter((item): item is string => isNonEmptyString(item, 512));
}

/** Validates the `merge` summary of a focused save preview; a malformed summary is dropped. */
function optionalMerge(value: unknown): { merge?: DraftSaveMergeSummary } {
	if (!isRecord(value) || !isNonNegativeInt(value.unchanged) || !isNonNegativeInt(value.preserved)) {
		return {};
	}
	const updated = addressList(value.updated);
	const added = addressList(value.added);
	const removed = addressList(value.removed);
	const skipped = addressList(value.skipped);
	if (!updated || !added || !removed || !skipped) {
		return {};
	}
	const renamed = Array.isArray(value.renamed)
		? value.renamed.slice(0, 256).filter((item): item is { from: string; to: string } => isRecord(item) && isNonEmptyString(item.from, 512) && isNonEmptyString(item.to, 512)).map(({ from, to }) => ({ from, to }))
		: [];
	return { merge: { updated, added, removed, unchanged: value.unchanged, preserved: value.preserved, skipped, renamed } };
}

export function parseDraftSaveApply(value: unknown): DraftSaveApplyResult | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.fileName, 255) ||
		typeof value.created !== 'boolean' ||
		!isSha256(value.newSourceRevision) ||
		!isNonNegativeInt(value.bytesWritten)
	) {
		return undefined;
	}
	return {
		fileName: value.fileName,
		created: value.created,
		newSourceRevision: value.newSourceRevision,
		bytesWritten: value.bytesWritten,
	};
}

function parseFindings(value: unknown[]): DraftSaveFinding[] {
	const findings: DraftSaveFinding[] = [];
	for (const f of value) {
		if (!isRecord(f) || !isNonEmptyString(f.code, 128) || !isNonEmptyString(f.file, 255)) {
			continue;
		}
		findings.push({ code: f.code, file: f.file, ...(isNonNegativeInt(f.line) ? { line: f.line } : {}) });
	}
	return findings;
}

/** `previewFocusedSaveBatch` result: every file merged, one token for all of them. */
export function parseSaveAllPreview(value: unknown): SaveAllPreviewResult | undefined {
	if (!isRecord(value) || !isSha256(value.sourceRevision) || !isNonEmptyString(value.previewToken, 256) || !Array.isArray(value.files) || value.files.length > 16) {
		return undefined;
	}
	const files: SaveAllPreviewFile[] = [];
	for (const file of value.files) {
		if (
			!isRecord(file) ||
			!isNonEmptyString(file.fileName, 255) ||
			typeof file.created !== 'boolean' ||
			typeof file.changed !== 'boolean' ||
			!isNonNegativeInt(file.addedLines) ||
			!isNonNegativeInt(file.removedLines) ||
			!Array.isArray(file.findings)
		) {
			return undefined;
		}
		files.push({
			fileName: file.fileName,
			created: file.created,
			changed: file.changed,
			addedLines: file.addedLines,
			removedLines: file.removedLines,
			findings: parseFindings(file.findings),
			...optionalMerge(file.merge),
		});
	}
	const moved: BlockMove[] = [];
	if (Array.isArray(value.moved)) {
		for (const move of value.moved.slice(0, 256)) {
			if (isRecord(move) && isNonEmptyString(move.address, 512) && isNonEmptyString(move.from, 255) && isNonEmptyString(move.to, 255)) {
				moved.push({ address: move.address, from: move.from, to: move.to });
			}
		}
	}
	return { sourceRevision: value.sourceRevision, files, previewToken: value.previewToken, ...(Array.isArray(value.moved) ? { moved } : {}) };
}

export function parseSaveAllApply(value: unknown): SaveAllApplyResult | undefined {
	if (!isRecord(value) || !isSha256(value.newSourceRevision) || !Array.isArray(value.files) || value.files.length > 16) {
		return undefined;
	}
	const files: { fileName: string; created: boolean; bytesWritten: number }[] = [];
	for (const file of value.files) {
		if (!isRecord(file) || !isNonEmptyString(file.fileName, 255) || typeof file.created !== 'boolean' || !isNonNegativeInt(file.bytesWritten)) {
			return undefined;
		}
		files.push({ fileName: file.fileName, created: file.created, bytesWritten: file.bytesWritten });
	}
	return { files, newSourceRevision: value.newSourceRevision };
}

/** Message for a failed canvas save. SCOPE_DENIED means the canvas holds ids the service no longer grants. */
/** `applying`: the preview was accepted, so the file name is right. What is left to refuse is a secret nobody chose to write. */
export function draftSaveErrorMessage(code: string, applying = false): DraftSaveError {
	if (applying && code === 'INVALID_PARAMS') {
		return { code, message: 'Nothing was saved, because a password or key would be written in the file as plain text. Choose how to keep it in its field in the form.' };
	}
	switch (code) {
		case 'SCOPE_DENIED':
			return {
				code,
				message: 'This canvas lost its link to the open project, usually because CloudForge reconnected to the project folder. Reopen the architecture from the CloudForge panel, then save again.',
			};
		case 'STALE_SOURCE':
			return {
				code,
				message: staleUserMessage(true),
			};
		case 'UNSUPPORTED_FORMAT':
			return {
				code,
				message: 'The generated HCL did not pass Terraform syntax validation. Fix the highlighted resource fields and preview again.',
			};
		case 'INVALID_STATE':
			return {
				code,
				message: 'The save preview expired or no longer matches these changes. Run Preview Save again before applying.',
			};
		case 'LIMIT_EXCEEDED':
			return {
				code,
				message: 'The generated Terraform file exceeds the 512 KiB guarded save limit.',
			};
		case 'INVALID_PARAMS':
			return {
				code,
				message: 'Enter a single top-level .tf filename (letters, numbers, underscores, hyphens, or dots, not starting with a dot).',
			};
		case 'WORKSPACE_UNAVAILABLE':
			return {
				code,
				message: 'The folder of this architecture is missing or in use, so nothing was saved. If it was deleted, restore it from Deleted architectures on the project dashboard, or from the Windows Recycle Bin.',
			};
		default:
			return {
				code,
				message: 'The CloudForge service could not save this draft.',
			};
	}
}

// ============================================================================
// Stage 6: Offline Provider Dependencies & Cloud Region Metadata Adapters
// ============================================================================

/** Only sanitized region codes, labels and a bounded status cross into Studio. */
export function parseLiveRegions(value: unknown, provider: CanvasCloudRegionsPayload['provider']): CanvasCloudRegionsPayload | undefined {
	if (!isRecord(value) || value.provider !== provider || value.status !== 'ok' || !Array.isArray(value.regions) || value.regions.length > 256) { return undefined; }
	const parsed = parseCloudRegionsPayload({ ...value, source: 'authenticatedScopeApi', stale: false, isFallback: false });
	if (!parsed || parsed.regions.length !== value.regions.length || parsed.regions.some(region =>
		!/^[a-z0-9-]{2,64}$/.test(region.name) || region.displayName.toLowerCase().replace(/ /g, '') !== region.name)) {
		return undefined;
	}
	return { ...parsed, discovery: 'ok', regions: parsed.regions.map(({ name, displayName }) => ({ name, displayName, availabilityZones: [] })) };
}

export function parseCloudRegionsPayload(value: unknown): CanvasCloudRegionsPayload | undefined {
	if (
		!isRecord(value) ||
		(value.provider !== 'azure' && value.provider !== 'aws' && value.provider !== 'google') ||
		(value.source !== 'authenticatedScopeApi' && value.source !== 'bundledPublicFallback') ||
		!isNonEmptyString(value.refreshedAt, 64) ||
		typeof value.stale !== 'boolean' ||
		typeof value.isFallback !== 'boolean' ||
		!Array.isArray(value.regions)
	) {
		return undefined;
	}
	const regions: CanvasCloudRegion[] = [];
	for (const entry of value.regions) {
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 128) || !isNonEmptyString(entry.displayName, 256)) {
			continue;
		}
		const availabilityZones = Array.isArray(entry.availabilityZones)
			? entry.availabilityZones.filter((z): z is string => isNonEmptyString(z, 64))
			: [];
		regions.push({
			name: entry.name,
			displayName: entry.displayName,
			availabilityZones,
			...(isNonEmptyString(entry.geography, 128) ? { geography: entry.geography } : {}),
		});
	}
	return {
		provider: value.provider,
		source: value.source,
		refreshedAt: value.refreshedAt,
		stale: value.stale,
		isFallback: value.isFallback,
		regions,
	};
}

const VALID_VM_SIZES_STATUSES = new Set<CanvasAzureVmSizesStatus>(['ok', 'cliMissing', 'notSignedIn', 'noAccess', 'timedOut', 'failed']);

export function parseAzureVmSizesPayload(value: unknown, fallbackLocation: string): CanvasAzureVmSizesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.skus)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	if (location !== fallbackLocation.trim().toLowerCase()) { return undefined; }
	const skus: CanvasAzureVmSkuInfo[] = [];
	for (const entry of value.skus) {
		if (skus.length >= 1000) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 128) || typeof entry.restricted !== 'boolean') {
			continue;
		}
		const zones = Array.isArray(entry.zones)
			? entry.zones.filter((z): z is string => isNonEmptyString(z, 16))
			: [];
		const restrictedZones = Array.isArray(entry.restrictedZones)
			? entry.restrictedZones.filter((z): z is string => isNonEmptyString(z, 16))
			: [];
		skus.push({
			name: entry.name.trim(),
			...(isNonEmptyString(entry.family, 128) ? { family: entry.family.trim() } : {}),
			...(isNonEmptyString(entry.tier, 64) ? { tier: entry.tier.trim() } : {}),
			...(typeof entry.vCpus === 'number' && Number.isFinite(entry.vCpus) && entry.vCpus > 0 ? { vCpus: Math.round(entry.vCpus) } : {}),
			...(typeof entry.memoryGb === 'number' && Number.isFinite(entry.memoryGb) && entry.memoryGb > 0 ? { memoryGb: entry.memoryGb } : {}),
			zones,
			restricted: entry.restricted,
			...(restrictedZones.length ? { restrictedZones } : {}),
			...(isNonEmptyString(entry.restrictionReason, 128) ? { restrictionReason: entry.restrictionReason.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		skus,
		truncated: value.truncated === true || value.skus.length > skus.length,
	};
}

export function parseAzureAksVersionsPayload(value: unknown, fallbackLocation: string): CanvasAzureAksVersionsPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.versions)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const versions: CanvasAzureAksVersionInfo[] = [];
	for (const entry of value.versions) {
		if (versions.length >= 200) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.version, 32)) { continue; }
		versions.push({
			version: entry.version.trim(),
			isDefault: entry.isDefault === true,
			isPreview: entry.isPreview === true,
			isLts: entry.isLts === true,
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		versions,
		truncated: value.truncated === true || value.versions.length > 200,
	};
}

export function parseAzureDiskSkusPayload(value: unknown, fallbackLocation: string): CanvasAzureDiskSkusPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.skus)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const skus: CanvasAzureDiskSkuInfo[] = [];
	for (const entry of value.skus) {
		if (skus.length >= 100) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 64) || typeof entry.restricted !== 'boolean') { continue; }
		const zones = Array.isArray(entry.zones)
			? entry.zones.filter((z): z is string => isNonEmptyString(z, 16))
			: [];
		skus.push({
			name: entry.name.trim(),
			...(isNonEmptyString(entry.tier, 64) ? { tier: entry.tier.trim() } : {}),
			zones,
			restricted: entry.restricted,
			...(isNonEmptyString(entry.restrictionReason, 128) ? { restrictionReason: entry.restrictionReason.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		skus,
		truncated: value.truncated === true || value.skus.length > 100,
	};
}

export function parseAzureVmImagesPayload(value: unknown, fallbackLocation: string): CanvasAzureVmImagesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.images)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const images: CanvasAzureVmImageInfo[] = [];
	for (const entry of value.images) {
		if (images.length >= 100) { break; }
		if (
			!isRecord(entry) ||
			!isNonEmptyString(entry.publisher, 128) ||
			!isNonEmptyString(entry.offer, 128) ||
			!isNonEmptyString(entry.sku, 128)
		) {
			continue;
		}
		images.push({
			...(isNonEmptyString(entry.alias, 64) ? { alias: entry.alias.trim() } : {}),
			publisher: entry.publisher.trim(),
			offer: entry.offer.trim(),
			sku: entry.sku.trim(),
			version: isNonEmptyString(entry.version, 64) ? entry.version.trim() : 'latest',
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		images,
		truncated: value.truncated === true || value.images.length > 100,
	};
}

export function parseAwsInstanceTypesPayload(value: unknown, fallbackRegion: string): CanvasAwsInstanceTypesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.instanceTypes)
	) {
		return undefined;
	}
	const region = isNonEmptyString(value.region, 32) ? value.region.trim().toLowerCase() : fallbackRegion;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const instanceTypes: CanvasAwsInstanceTypeInfo[] = [];
	for (const entry of value.instanceTypes) {
		if (instanceTypes.length >= 1000) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 64)) {
			continue;
		}
		const zones = Array.isArray(entry.zones)
			? entry.zones.filter((z): z is string => isNonEmptyString(z, 40)).map(z => z.trim())
			: [];
		instanceTypes.push({
			name: entry.name.trim(),
			...(isNonEmptyString(entry.family, 32) ? { family: entry.family.trim() } : {}),
			zones,
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		region,
		refreshedAt,
		instanceTypes,
		truncated: value.truncated === true || value.instanceTypes.length > 1000,
	};
}

export function parseAwsEksVersionsPayload(value: unknown, fallbackRegion: string): CanvasAwsEksVersionsPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.versions)
	) {
		return undefined;
	}
	const region = isNonEmptyString(value.region, 32) ? value.region.trim().toLowerCase() : fallbackRegion;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const versions: CanvasAwsEksVersionInfo[] = [];
	for (const entry of value.versions) {
		if (versions.length >= 100) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.version, 32)) {
			continue;
		}
		versions.push({
			version: entry.version.trim(),
			...(isNonEmptyString(entry.status, 40) ? { status: entry.status.trim() } : {}),
			isDefault: entry.isDefault === true,
			...(isNonEmptyString(entry.defaultPlatformVersion, 40) ? { defaultPlatformVersion: entry.defaultPlatformVersion.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		region,
		refreshedAt,
		versions,
		truncated: value.truncated === true || value.versions.length > 100,
	};
}

export function parseGcpMachineTypesPayload(value: unknown, fallbackLocation: string): CanvasGcpMachineTypesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.machineTypes)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const machineTypes: CanvasGcpMachineTypeInfo[] = [];
	for (const entry of value.machineTypes) {
		if (machineTypes.length >= 1000) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 64)) {
			continue;
		}
		machineTypes.push({
			name: entry.name.trim(),
			...(typeof entry.guestCpus === 'number' && Number.isFinite(entry.guestCpus) && entry.guestCpus >= 0 ? { guestCpus: Math.floor(entry.guestCpus) } : {}),
			...(typeof entry.memoryMb === 'number' && Number.isFinite(entry.memoryMb) && entry.memoryMb >= 0 ? { memoryMb: Math.floor(entry.memoryMb) } : {}),
			isSharedCpu: entry.isSharedCpu === true,
			...(isNonEmptyString(entry.description, 120) ? { description: entry.description.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		machineTypes,
		truncated: value.truncated === true || value.machineTypes.length > 1000,
	};
}

export function parseGcpGkeVersionsPayload(value: unknown, fallbackLocation: string): CanvasGcpGkeVersionsPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.versions)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const versions: CanvasGcpGkeVersionInfo[] = [];
	for (const entry of value.versions) {
		if (versions.length >= 100) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.version, 48)) {
			continue;
		}
		versions.push({
			version: entry.version.trim(),
			isDefault: entry.isDefault === true,
			...(isNonEmptyString(entry.channel, 24) ? { channel: entry.channel.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		versions,
		truncated: value.truncated === true || value.versions.length > 100,
	};
}

export function parseAzurePostgresSkusPayload(value: unknown, fallbackLocation: string): CanvasAzurePostgresSkusPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.skus) ||
		!Array.isArray(value.versions)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const skus: CanvasAzurePostgresSkuInfo[] = [];
	for (const entry of value.skus) {
		if (skus.length >= 200) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.skuName, 80) || !isNonEmptyString(entry.tier, 40)) {
			continue;
		}
		const zones = Array.isArray(entry.zones)
			? entry.zones.filter((z): z is string => isNonEmptyString(z, 16)).map(z => z.trim()).slice(0, 16)
			: [];
		skus.push({
			skuName: entry.skuName.trim(),
			tier: entry.tier.trim(),
			...(typeof entry.vCores === 'number' && Number.isFinite(entry.vCores) && entry.vCores > 0 ? { vCores: Math.floor(entry.vCores) } : {}),
			...(typeof entry.memoryGb === 'number' && Number.isFinite(entry.memoryGb) && entry.memoryGb > 0 ? { memoryGb: Math.floor(entry.memoryGb) } : {}),
			zones,
			zoneRedundantHa: entry.zoneRedundantHa === true,
		});
	}
	const versions: string[] = [];
	for (const v of value.versions) {
		if (versions.length >= 200) { break; }
		if (isNonEmptyString(v, 32)) {
			versions.push(v.trim());
		}
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		skus,
		versions,
		truncated: value.truncated === true || value.skus.length > 200 || value.versions.length > 200,
	};
}

export function parseAwsRdsOfferingsPayload(value: unknown, fallbackRegion: string, fallbackEngine: string): CanvasAwsRdsOfferingsPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.instanceClasses) ||
		!Array.isArray(value.versions)
	) {
		return undefined;
	}
	const region = isNonEmptyString(value.region, 32) ? value.region.trim().toLowerCase() : fallbackRegion;
	const engine = isNonEmptyString(value.engine, 32) ? value.engine.trim().toLowerCase() : fallbackEngine;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const instanceClasses: CanvasAwsRdsInstanceClassInfo[] = [];
	for (const entry of value.instanceClasses) {
		if (instanceClasses.length >= 200) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 64)) {
			continue;
		}
		instanceClasses.push({
			name: entry.name.trim(),
			multiAz: entry.multiAz === true,
		});
	}
	const versions: string[] = [];
	for (const v of value.versions) {
		if (versions.length >= 200) { break; }
		if (isNonEmptyString(v, 32)) {
			versions.push(v.trim());
		}
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		region,
		engine,
		refreshedAt,
		instanceClasses,
		versions,
		truncated: value.truncated === true || value.instanceClasses.length > 200 || value.versions.length > 200,
	};
}

export function parseGcpSqlTiersPayload(value: unknown, fallbackLocation: string): CanvasGcpSqlTiersPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.tiers)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const tiers: CanvasGcpSqlTierInfo[] = [];
	for (const entry of value.tiers) {
		if (tiers.length >= 200) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 64)) {
			continue;
		}
		tiers.push({
			name: entry.name.trim(),
			...(typeof entry.ramBytes === 'number' && Number.isFinite(entry.ramBytes) && entry.ramBytes > 0 ? { ramBytes: Math.floor(entry.ramBytes) } : {}),
			...(typeof entry.diskQuotaBytes === 'number' && Number.isFinite(entry.diskQuotaBytes) && entry.diskQuotaBytes > 0 ? { diskQuotaBytes: Math.floor(entry.diskQuotaBytes) } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		tiers,
		truncated: value.truncated === true || value.tiers.length > 200,
	};
}

export function parseAzureStorageSkusPayload(value: unknown, fallbackLocation: string): CanvasAzureStorageSkusPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.skus)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const skus: CanvasAzureStorageSkuInfo[] = [];
	for (const entry of value.skus) {
		if (skus.length >= 200) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 48) || !isNonEmptyString(entry.tier, 32) || !isNonEmptyString(entry.kind, 32) || !isNonEmptyString(entry.replication, 32)) {
			continue;
		}
		const zones = Array.isArray(entry.zones)
			? entry.zones.filter((z): z is string => isNonEmptyString(z, 16)).map(z => z.trim()).slice(0, 16)
			: [];
		skus.push({
			name: entry.name.trim(),
			tier: entry.tier.trim(),
			kind: entry.kind.trim(),
			replication: entry.replication.trim(),
			zones,
			restricted: entry.restricted === true,
			...(isNonEmptyString(entry.restrictionReason, 64) ? { restrictionReason: entry.restrictionReason.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		skus,
		truncated: value.truncated === true || value.skus.length > 200,
	};
}

export function parseAwsAvailabilityZonesPayload(value: unknown, fallbackRegion: string): CanvasAwsAvailabilityZonesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.zones)
	) {
		return undefined;
	}
	const region = isNonEmptyString(value.region, 32) ? value.region.trim().toLowerCase() : fallbackRegion;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const zones: CanvasAwsAvailabilityZoneInfo[] = [];
	for (const entry of value.zones) {
		if (zones.length >= 100) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.zoneName, 48)) {
			continue;
		}
		zones.push({
			zoneName: entry.zoneName.trim(),
			...(isNonEmptyString(entry.zoneId, 32) ? { zoneId: entry.zoneId.trim() } : {}),
			...(isNonEmptyString(entry.zoneType, 32) ? { zoneType: entry.zoneType.trim() } : {}),
			...(isNonEmptyString(entry.state, 32) ? { state: entry.state.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		region,
		refreshedAt,
		zones,
		truncated: value.truncated === true || value.zones.length > 100,
	};
}

export function parseGcpZonesPayload(value: unknown, fallbackLocation: string): CanvasGcpZonesPayload | undefined {
	if (
		!isRecord(value) ||
		typeof value.status !== 'string' ||
		!VALID_VM_SIZES_STATUSES.has(value.status as CanvasAzureVmSizesStatus) ||
		!Array.isArray(value.zones)
	) {
		return undefined;
	}
	const location = isNonEmptyString(value.location, 40) ? value.location.trim().toLowerCase() : fallbackLocation;
	const refreshedAt = isNonEmptyString(value.refreshedAt, 64) ? value.refreshedAt : new Date().toISOString();
	const zones: CanvasGcpZoneInfo[] = [];
	for (const entry of value.zones) {
		if (zones.length >= 100) { break; }
		if (!isRecord(entry) || !isNonEmptyString(entry.name, 48)) {
			continue;
		}
		zones.push({
			name: entry.name.trim(),
			...(isNonEmptyString(entry.status, 24) ? { status: entry.status.trim() } : {}),
		});
	}
	return {
		status: value.status as CanvasAzureVmSizesStatus,
		...(isNonEmptyString(value.detail, 256) ? { detail: value.detail.trim() } : {}),
		location,
		refreshedAt,
		zones,
		truncated: value.truncated === true || value.zones.length > 100,
	};
}

export function parseDependencyReport(value: unknown): CanvasDependencyReport | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	// The service serializes EngineName as openTofu; keep the existing Studio spelling.
	const engine = value.engine === 'openTofu' ? 'opentofu' : value.engine;
	if (
		!isSha256(value.sourceRevision) ||
		(engine !== 'opentofu' && engine !== 'terraform') ||
		typeof value.engineInferred !== 'boolean' ||
		!isRecord(value.lockFile) ||
		!Array.isArray(value.providers)
	) {
		return undefined;
	}
	const lockState = value.lockFile.state;
	if (lockState !== 'absent' && lockState !== 'valid' && lockState !== 'invalid' && lockState !== 'unreadable') {
		return undefined;
	}
	const providers: CanvasProviderDependency[] = [];
	for (const item of value.providers) {
		if (!isRecord(item) || !isNonEmptyString(item.display, 256)) {
			continue;
		}
		const status = item.status;
		if (
			status !== 'locked' &&
			status !== 'unlocked' &&
			status !== 'lockOutsideConstraints' &&
			status !== 'noMatchingRelease' &&
			status !== 'conflict'
		) {
			continue;
		}
		const lockedVersion = isRecord(item.lock) && isNonEmptyString(item.lock.version, 128)
			? item.lock.version
			: undefined;
		const conflictCount = Array.isArray(item.conflicts) ? item.conflicts.length : 0;
		const requirementCount = Array.isArray(item.requirements) ? item.requirements.length : 0;
		providers.push({
			display: item.display,
			...(isNonEmptyString(item.address, 256) && /^[a-z0-9.-]+\/[a-z0-9_-]+\/[a-z0-9_-]+$/i.test(item.address) ? { address: item.address.toLowerCase() } : {}),
			status,
			...(lockedVersion ? { lockedVersion } : {}),
			conflictCount,
			requirementCount,
			...(isNonEmptyString(item.combined, 512) ? { constraint: item.combined } : {}),
		});
	}
	const unusedLockEntries = Array.isArray(value.unusedLockEntries)
		? value.unusedLockEntries.filter((e): e is string => isNonEmptyString(e, 256))
		: [];
	const diagnosticCount = Array.isArray(value.diagnostics) ? value.diagnostics.length : 0;
	return {
		sourceRevision: value.sourceRevision,
		engine,
		engineInferred: value.engineInferred,
		lockState,
		lockEntries: Array.isArray(value.lockFile.entries) ? value.lockFile.entries.filter((entry): entry is { address: string; version: string } => isRecord(entry) && isNonEmptyString(entry.address, 256) && /^[a-z0-9.-]+\/[a-z0-9_-]+\/[a-z0-9_-]+$/i.test(entry.address) && isNonEmptyString(entry.version, 128)).map(entry => ({ address: entry.address.toLowerCase(), version: entry.version })) : [],
		providers,
		unusedLockEntries,
		diagnosticCount,
	};
}

// ============================================================================
// Stage 7: Guarded Child Module Drill-Down & Typed I/O Adapter
// ============================================================================

function parseChildModuleGraph(raw: unknown, architectureName: string): CanvasGraphSnapshot | null {
	if (
		!isRecord(raw) ||
		!isNonEmptyString(raw.workspaceId, 256) ||
		!isNonEmptyString(raw.architectureId, 256) ||
		!isSha256(raw.sourceRevision) ||
		(raw.status !== 'complete' && raw.status !== 'partial') ||
		!Array.isArray(raw.nodes) ||
		!Array.isArray(raw.edges) ||
		!Array.isArray(raw.diagnostics)
	) {
		return null;
	}
	const nodes: CanvasNodeSummary[] = [];
	for (const item of raw.nodes) {
		if (!isRecord(item) || !isNonEmptyString(item.id, 256) || !isNonEmptyString(item.kind, 64) || !isNonEmptyString(item.name, 256) || !isNonEmptyString(item.label, 512)) {
			continue;
		}
		const resourceType = isNonEmptyString(item.resourceType, 256) ? item.resourceType : null;
		nodes.push({
			id: item.id,
			kind: item.kind,
			resourceType,
			name: item.name,
			label: item.label,
			// Child module sources live in a sub-root; keep openSource disabled to preserve root source-navigation invariants.
			hasSource: false,
		});
	}
	const edges: CanvasEdgeSummary[] = [];
	for (const edge of raw.edges) {
		if (!isRecord(edge) || !isNonEmptyString(edge.kind, 64)) {
			continue;
		}
		const rawFrom = isNonEmptyString(edge.from, 256) ? edge.from : isNonEmptyString(edge.fromId, 256) ? edge.fromId : undefined;
		const rawTo = isNonEmptyString(edge.to, 256) ? edge.to : isNonEmptyString(edge.toId, 256) ? edge.toId : undefined;
		if (!rawFrom || !rawTo) {
			continue;
		}
		const kindLower = edge.kind.toLowerCase();
		if (kindLower === 'reference' || kindLower === 'explicit') {
			edges.push({ fromId: rawTo, toId: rawFrom, kind: edge.kind });
		} else {
			edges.push({ fromId: rawFrom, toId: rawTo, kind: edge.kind });
		}
	}
	const diagnostics: CanvasDiagnosticSummary[] = [];
	for (const diag of raw.diagnostics) {
		if (!isRecord(diag) || !isNonEmptyString(diag.code, 128) || !isNonEmptyString(diag.severity, 32) || !isSafeString(diag.message, 1024)) {
			continue;
		}
		const source = parseDiagnosticSource(diag.source);
		diagnostics.push({ code: diag.code, severity: diag.severity, message: diag.message, ...(source ? { source } : {}) });
	}
	return {
		workspaceId: raw.workspaceId,
		architectureId: raw.architectureId,
		architectureName,
		sourceRevision: raw.sourceRevision,
		status: raw.status,
		nodes,
		edges,
		diagnostics,
	};
}

export function parseModuleInspection(value: unknown, architectureName: string): CanvasModuleInspection | undefined {
	if (
		!isRecord(value) ||
		(value.status !== 'local' && value.status !== 'external') ||
		(value.sourceKind !== 'local' && value.sourceKind !== 'registry' && value.sourceKind !== 'git' && value.sourceKind !== 'remote') ||
		!isNonEmptyString(value.source, 256) ||
		!Array.isArray(value.modulePath) ||
		value.modulePath.length === 0 ||
		value.modulePath.length > 8
	) {
		return undefined;
	}
	const modulePath: string[] = [];
	for (const seg of value.modulePath) {
		if (!isNonEmptyString(seg, 128) || !/^[A-Za-z0-9_-]+$/.test(seg)) {
			return undefined;
		}
		modulePath.push(seg);
	}
	const passedInputs = Array.isArray(value.passedInputs)
		? value.passedInputs.filter((item): item is string => isNonEmptyString(item, 128))
		: [];
	const variables: CanvasModuleVariable[] = [];
	if (Array.isArray(value.variables)) {
		for (const item of value.variables) {
			if (!isRecord(item) || !isNonEmptyString(item.name, 128) || typeof item.required !== 'boolean' || typeof item.sensitive !== 'boolean' || typeof item.hasDefault !== 'boolean') {
				continue;
			}
			variables.push({
				name: item.name,
				...(isNonEmptyString(item.typeExpr, 256) ? { typeExpr: item.typeExpr } : {}),
				...(isNonEmptyString(item.description, 512) ? { description: item.description } : {}),
				required: item.required,
				sensitive: item.sensitive,
				hasDefault: item.hasDefault,
			});
		}
	}
	const outputs: CanvasModuleOutput[] = [];
	if (Array.isArray(value.outputs)) {
		for (const item of value.outputs) {
			if (!isRecord(item) || !isNonEmptyString(item.name, 128) || typeof item.sensitive !== 'boolean') {
				continue;
			}
			outputs.push({
				name: item.name,
				...(isNonEmptyString(item.description, 512) ? { description: item.description } : {}),
				sensitive: item.sensitive,
			});
		}
	}
	const childModules: CanvasChildModuleRef[] = [];
	if (Array.isArray(value.childModules)) {
		for (const item of value.childModules) {
			if (!isRecord(item) || !isNonEmptyString(item.name, 128) || !isNonEmptyString(item.source, 256) || typeof item.isLocal !== 'boolean') {
				continue;
			}
			childModules.push({
				name: item.name,
				source: item.source,
				isLocal: item.isLocal,
			});
		}
	}
	const moduleLabel = `${architectureName} / module.${modulePath.join('.')}`;
	const graph = value.status === 'local' ? parseChildModuleGraph(value.graph, moduleLabel) : null;
	const moduleRevision = isSha256(value.moduleRevision) ? value.moduleRevision : undefined;
	const directBindings: Array<NonNullable<CanvasModuleInspection['directBindings']>[number]> = [];
	const extended = value.inputUses !== undefined;
	if (extended && value.directBindings !== undefined) { return undefined; }
	const uses = extended ? value.inputUses : value.directBindings;
	if (uses !== undefined) {
		if (!graph || graph.sourceRevision !== moduleRevision || value.sourceKind !== 'local' ||
			graph.workspaceId !== value.workspaceId || graph.architectureId !== value.architectureId ||
			!isSha256(value.sourceRevision) || !Array.isArray(uses) || uses.length > 512 ||
			!Array.isArray(value.variables) || variables.length !== value.variables.length ||
			new Set(variables.map(item => item.name)).size !== variables.length) { return undefined; }
		const addresses = new Set(graph.nodes.filter(node => node.kind === 'resource').map(node => node.resourceType + '.' + node.name));
		if (extended) {
			for (const child of childModules) {
				if (graph.nodes.some(node => node.kind === 'module' && node.name === child.name)) {
					addresses.add('module.' + child.name);
				}
			}
		}
		for (const binding of uses) {
			if (!isRecord(binding) || !isNonEmptyString(binding.input, 128) || !isNonEmptyString(binding.address, 257) ||
				!isNonEmptyString(binding.path, 1031) || !/^[\w-]{1,128}(?:\.[\w-]{1,128}){0,7}$/.test(binding.path) ||
				!addresses.has(binding.address) || !variables.some(v => v.name === binding.input && !v.sensitive)) { return undefined; }
			const parts = binding.inputPath;
			const mode = binding.mode;
			const driver = binding.driver;
			const dynamic = mode === 'countInput' || mode === 'eachInput' || mode === 'lengthInput' || mode === 'setInput' || mode === 'mapInput' ||
				mode === 'enabledInput' || mode === 'projected' || mode === 'mapLength' || mode === 'uniqueLength';
			let projection: InstanceProjection | undefined;
			if (mode === 'projected') {
				const spec = binding.projection;
				if (!isRecord(spec) || Object.keys(spec).some(k => !['key', 'member', 'filter', 'suffix', 'separator', 'transform', 'conditions'].includes(k))) { return undefined; }
				const { key, member, filter, suffix, separator } = spec;
				const field = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z_][\w-]{0,127}$/.test(v) &&
					!['__proto__', 'constructor', 'prototype'].includes(v) && !isSensitiveProperty(v);
				if ((key !== 'index' && key !== 'value' && key !== 'field' && key !== 'count') ||
					(key === 'field' ? !field(member) : member !== undefined) || (filter !== undefined && !field(filter))) { return undefined; }
				projection = { key, ...(field(member) ? { member } : {}), ...(field(filter) ? { filter } : {}) };
				const { transform, conditions } = spec;
				if (transform !== undefined) {
					if (key !== 'field' || suffix !== undefined ||
						(transform !== 'lower' && transform !== 'upper' && transform !== 'trimspace')) { return undefined; }
					projection = { ...projection, transform };
				}
				if (conditions !== undefined) {
					if (filter !== undefined || !Array.isArray(conditions) || conditions.length > 31) { return undefined; }
					let depth = 0;
					for (const token of conditions) {
						if (token === '!' && depth >= 1) { continue; }
						if ((token === '&&' || token === '||') && depth >= 2) { depth--; continue; }
						if (!field(token)) { return undefined; }
						depth++;
					}
					if (depth !== 1) { return undefined; }
					projection = { ...projection, conditions: [...conditions] };
				}
				if (suffix !== undefined || separator !== undefined) {
					if (key !== 'field' || !field(suffix) || (separator !== '-' && separator !== '_')) { return undefined; }
					projection = { ...projection, suffix, separator };
				}
			} else if (binding.projection !== undefined) { return undefined; }
			if (dynamic ? !binding.address.startsWith('module.') || typeof driver !== 'string' ||
				!variables.some(v => v.name === driver && !v.sensitive) : driver !== undefined) { return undefined; }
			if (mode !== undefined && (!extended || (!dynamic && mode !== 'alias' && mode !== 'lookup' && mode !== 'expression' && mode !== 'counted'))) { return undefined; }
			const count = binding.count;
			if (mode === 'counted' ? !binding.address.startsWith('module.') || typeof count !== 'number' ||
				!Number.isInteger(count) || count < 1 || count > 32 : count !== undefined) { return undefined; }
			if ((mode === 'lookup' || mode === 'expression') && parts !== undefined) { return undefined; }
			if (parts !== undefined && (!Array.isArray(parts) || !parts.length || parts.length > 8 ||
				!parts.every(part => typeof part === 'number' ? extended && Number.isInteger(part) && part >= 0 && part <= 65535 : isNonEmptyString(part, 128) && /^[\w-]+$/.test(part)))) { return undefined; }
			directBindings.push({ input: binding.input, ...(projection ? { projection } : {}), ...(typeof driver === 'string' ? { driver } : {}), ...(typeof count === 'number' ? { count } : {}), ...(mode ? { mode } : {}), ...(parts ? { inputPath: [...parts] } : {}), address: binding.address, path: binding.path });
		}
	}

	return {
		modulePath,
		status: value.status,
		sourceKind: value.sourceKind,
		source: value.source,
		...(moduleRevision ? { moduleRevision } : {}),
		...(isSha256(value.parentRevision) ? { parentRevision: value.parentRevision } : {}),
		...(uses !== undefined && isSha256(value.sourceRevision) ? { directBindings, callerRevision: value.sourceRevision } : {}),
		passedInputs,
		variables,
		outputs,
		childModules,
		graph,
	};
}

// ============================================================================
// Stage 8: Schema Upgrade Impact Diff & Reproducible Export Readiness Adapters
// ============================================================================

export function parseSchemaDiffReport(value: unknown): CanvasSchemaDiffReport | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.provider, 256) ||
		!isNonEmptyString(value.fromVersion, 128) ||
		!isNonEmptyString(value.toVersion, 128) ||
		!Array.isArray(value.addedTypes) ||
		!Array.isArray(value.removedTypes) ||
		!Array.isArray(value.pathChanges) ||
		!Array.isArray(value.impactedArchitectureItems) ||
		typeof value.hasBreakingChanges !== 'boolean' ||
		typeof value.hasArchitectureBreakingChanges !== 'boolean' ||
		typeof value.truncated !== 'boolean'
	) {
		return undefined;
	}
	const impactedArchitectureItems: CanvasSchemaImpactedItem[] = [];
	for (const item of value.impactedArchitectureItems) {
		if (
			!isRecord(item) ||
			!isNonEmptyString(item.resourceAddress, 256) ||
			(item.kind !== 'resource' && item.kind !== 'dataSource') ||
			!isNonEmptyString(item.typeName, 256) ||
			typeof item.breaking !== 'boolean' ||
			!isNonEmptyString(item.summary, 512)
		) {
			continue;
		}
		impactedArchitectureItems.push({
			resourceAddress: item.resourceAddress,
			kind: item.kind,
			typeName: item.typeName,
			...(isNonEmptyString(item.path, 256) ? { path: item.path } : {}),
			breaking: item.breaking,
			summary: item.summary,
		});
	}
	return {
		provider: value.provider,
		fromVersion: value.fromVersion,
		toVersion: value.toVersion,
		addedTypeCount: value.addedTypes.length,
		removedTypeCount: value.removedTypes.length,
		pathChangeCount: value.pathChanges.length,
		impactedArchitectureItems,
		hasBreakingChanges: value.hasBreakingChanges,
		hasArchitectureBreakingChanges: value.hasArchitectureBreakingChanges,
		truncated: value.truncated,
	};
}

export function parseExportAuditReport(value: unknown): CanvasExportAuditReport | undefined {
	if (
		!isRecord(value) ||
		!isSha256(value.sourceRevision) ||
		(value.engine !== 'openTofu' && value.engine !== 'terraform') ||
		typeof value.engineInferred !== 'boolean' ||
		typeof value.reproducible !== 'boolean' ||
		!isRecord(value.lockFile) ||
		!Array.isArray(value.moduleProvenance) ||
		!Array.isArray(value.unresolvedReasons)
	) {
		return undefined;
	}
	const lockState = value.lockFile.state;
	if (lockState !== 'absent' && lockState !== 'valid' && lockState !== 'invalid' && lockState !== 'unreadable') {
		return undefined;
	}
	const lockEntryCount = Array.isArray(value.lockFile.entries) ? value.lockFile.entries.length : 0;
	const unresolvedReasonKinds: string[] = [];
	for (const reason of value.unresolvedReasons) {
		if (isRecord(reason) && isNonEmptyString(reason.kind, 64)) {
			unresolvedReasonKinds.push(reason.kind);
		}
	}
	return {
		sourceRevision: value.sourceRevision,
		engine: value.engine,
		engineInferred: value.engineInferred,
		reproducible: value.reproducible,
		lockState,
		lockEntryCount,
		moduleCount: value.moduleProvenance.length,
		unresolvedReasonKinds,
	};
}

// ============================================================================
// Stage 9A: Local Engine Discovery & Managed `validate -json` Adapters
// ============================================================================

export function parseDetectedEngines(value: unknown): readonly CanvasDetectedEngine[] {
	if (!isRecord(value) || !Array.isArray(value.engines)) {
		return [];
	}
	const engines: CanvasDetectedEngine[] = [];
	for (const entry of value.engines) {
		if (
			!isRecord(entry) ||
			(entry.engine !== 'openTofu' && entry.engine !== 'terraform') ||
			(entry.status !== 'available' && entry.status !== 'missing' && entry.status !== 'failed')
		) {
			continue;
		}
		engines.push({
			engine: entry.engine,
			status: entry.status,
			...(isNonEmptyString(entry.version, 64) ? { version: entry.version } : {}),
			...(isNonEmptyString(entry.platform, 64) ? { platform: entry.platform } : {}),
			...(isNonEmptyString(entry.message, 256) ? { message: entry.message } : {}),
		});
	}
	return engines;
}

export function parseEngineValidateReport(value: unknown): CanvasEngineValidateReport | undefined {
	if (
		!isRecord(value) ||
		!isSha256(value.sourceRevision) ||
		(value.engine !== 'openTofu' && value.engine !== 'terraform') ||
		!isNonEmptyString(value.engineVersion, 64) ||
		typeof value.engineInferred !== 'boolean' ||
		typeof value.valid !== 'boolean' ||
		typeof value.errorCount !== 'number' || !Number.isSafeInteger(value.errorCount) || value.errorCount < 0 ||
		typeof value.warningCount !== 'number' || !Number.isSafeInteger(value.warningCount) || value.warningCount < 0 ||
		typeof value.durationMs !== 'number' || !Number.isSafeInteger(value.durationMs) || value.durationMs < 0 ||
		!Array.isArray(value.diagnostics) ||
		typeof value.truncated !== 'boolean'
	) {
		return undefined;
	}
	const diagnostics: CanvasEngineValidateDiagnostic[] = [];
	for (const item of value.diagnostics) {
		if (
			!isRecord(item) ||
			(item.severity !== 'error' && item.severity !== 'warning') ||
			!isNonEmptyString(item.summary, 300)
		) {
			continue;
		}
		const line = typeof item.line === 'number' && Number.isSafeInteger(item.line) && item.line >= 1 ? item.line : undefined;
		const column = typeof item.column === 'number' && Number.isSafeInteger(item.column) && item.column >= 1 ? item.column : undefined;
		diagnostics.push({
			severity: item.severity,
			summary: item.summary,
			...(isNonEmptyString(item.detail, 600) ? { detail: item.detail } : {}),
			...(isNonEmptyString(item.address, 256) ? { address: item.address } : {}),
			...(isNonEmptyString(item.filename, 255) ? { filename: item.filename } : {}),
			...(line !== undefined ? { line } : {}),
			...(column !== undefined ? { column } : {}),
		});
	}
	return {
		sourceRevision: value.sourceRevision,
		engine: value.engine,
		engineVersion: value.engineVersion,
		engineInferred: value.engineInferred,
		valid: value.valid,
		errorCount: value.errorCount,
		warningCount: value.warningCount,
		durationMs: value.durationMs,
		diagnostics,
		truncated: value.truncated,
	};
}

const paletteProviders: Readonly<Record<string, CanvasCatalogueTypes['provider']>> = { azurerm: 'azure', azuread: 'azuread', aws: 'aws', google: 'gcp' };

/** The newest snapshot for each palette provider (azurerm, aws, google), keyed by Studio provider. */
export function newestPaletteSnapshots(snapshots: readonly CanvasCatalogueSnapshot[]): { readonly provider: CanvasCatalogueTypes['provider']; readonly snapshot: CanvasCatalogueSnapshot }[] {
	const best = new Map<CanvasCatalogueTypes['provider'], CanvasCatalogueSnapshot>();
	for (const snapshot of snapshots) {
		const segments = snapshot.address.toLowerCase().split('/');
		const provider = segments.length === 3 && segments[1] === 'hashicorp' ? paletteProviders[segments[2]] : undefined;
		if (!provider) {
			continue;
		}
		const current = best.get(provider);
		if (!current || compareSemverDescending(snapshot.version, current.version) < 0) {
			best.set(provider, snapshot);
		}
	}
	return [...best].map(([provider, snapshot]) => ({ provider, snapshot }));
}

/**
 * The schema snapshot the palette lists for each provider: the one the user chose in the version
 * picker when it is still downloaded, otherwise the newest. Also every downloaded version, newest first.
 * A provider set to 'bundled' gets no snapshot, so Studio shows its bundled catalogue.
 */
export function paletteSnapshots(snapshots: readonly CanvasCatalogueSnapshot[], preferred: Readonly<Partial<Record<string, string>>> = {}): { readonly provider: CanvasCatalogueTypes['provider']; readonly snapshot?: CanvasCatalogueSnapshot; readonly versions: readonly string[] }[] {
	const byProvider = new Map<CanvasCatalogueTypes['provider'], CanvasCatalogueSnapshot[]>();
	for (const snapshot of snapshots) {
		const segments = snapshot.address.toLowerCase().split('/');
		const provider = segments.length === 3 && segments[1] === 'hashicorp' ? paletteProviders[segments[2]] : undefined;
		if (provider) { byProvider.set(provider, [...(byProvider.get(provider) ?? []), snapshot]); }
	}
	return [...byProvider].map(([provider, list]) => {
		const sorted = [...list].sort((a, b) => compareSemverDescending(a.version, b.version));
		const versions = [...new Set(sorted.map(item => item.version))];
		const choice = preferred[provider];
		if (choice === 'bundled') { return { provider, versions }; }
		return { provider, snapshot: sorted.find(item => item.version === choice) ?? sorted[0], versions };
	});
}

/** Validates a `listCatalogueTypes` result into palette types (resources only, bounded). */
export function parseCatalogueTypes(value: unknown, provider: CanvasCatalogueTypes['provider'], version: string): CanvasCatalogueTypes | undefined {
	if (typeof value !== 'object' || value === null || !Array.isArray((value as { resources?: unknown }).resources)) {
		return undefined;
	}
	const resources = ((value as { resources: unknown[] }).resources)
		.filter((type): type is string => typeof type === 'string' && /^[a-z0-9_]{1,128}$/.test(type))
		.slice(0, 5000);
	const data = (value as { dataSources?: unknown }).dataSources;
	const config = (value as { configurationFields?: unknown }).configurationFields;
	const configurationFields = provider === 'azuread' && Array.isArray(config) ? config.filter((f): f is string => typeof f === 'string' && ['tenant_id','environment','use_cli','use_msi','use_oidc'].includes(f)) : undefined;
	return { provider, version, resources, ...(configurationFields ? { configurationFields } : {}), ...(Array.isArray(data) ? { dataSources: data.filter((item): item is string => typeof item === 'string' && /^[a-z0-9_]{1,128}$/.test(item)).slice(0, 5000) } : {}) };
}

/** Validates one type's `getCatalogueCoverage` result; at most 20 gaps are kept for display. */
export function parseFormCoverage(value: unknown): FormCoverage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const raw = value as { complete?: unknown; paths?: unknown; readOnly?: unknown; gaps?: unknown };
	const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
	if (typeof raw.complete !== 'boolean' || !count(raw.paths) || !count(raw.readOnly) || !Array.isArray(raw.gaps)) {
		return undefined;
	}
	const gaps = raw.gaps
		.filter((gap): gap is { path: string; reason: string } => typeof gap === 'object' && gap !== null && typeof (gap as { path?: unknown }).path === 'string' && typeof (gap as { reason?: unknown }).reason === 'string')
		.slice(0, 20)
		.map(gap => ({ path: gap.path.slice(0, 256), reason: gap.reason.slice(0, 512) }));
	return { complete: raw.complete, paths: raw.paths as number, readOnly: raw.readOnly as number, gaps };
}

/** Validates a `renderResourceDraft` result; anything malformed returns undefined. */
export function parseSchemaPreview(value: unknown, resourceId: string, providerVersion: string): CanvasSchemaPreview | undefined {
	if (!isRecord(value) || typeof value.hcl !== 'string' || value.hcl.length > 256 * 1024 || !Array.isArray(value.diagnostics)) {
		return undefined;
	}
	const diagnostics: { path: string; message: string; severity: 'error' | 'warning' }[] = [];
	for (const item of value.diagnostics.slice(0, 200)) {
		if (isRecord(item) && typeof item.path === 'string' && item.path.length <= 512 && isNonEmptyString(item.message, 1024) && (item.severity === 'error' || item.severity === 'warning')) {
			diagnostics.push({ path: item.path, message: item.message, severity: item.severity });
		}
	}
	return {
		resourceId,
		hcl: value.hcl,
		diagnostics,
		hasErrors: value.hasErrors === true || diagnostics.some(item => item.severity === 'error'),
		providerVersion,
	};
}

// ============================================================================
// Stage 9B: Guarded Local Engine Plan Capture (`runEnginePlan`) Adapters
// ============================================================================

const PLAN_ACTIONS: ReadonlySet<string> = new Set(['no-op', 'create', 'read', 'update', 'delete']);
const PLAN_ACTION_KINDS: ReadonlySet<string> = new Set<CanvasEnginePlanActionKind>(['create', 'update', 'replace', 'delete', 'read', 'import', 'no-op']);
const MAX_PLAN_RESOURCE_CHANGES = 500;
const MAX_PLAN_OUTPUT_CHANGES = 200;
const MAX_PLAN_CHANGED_PATHS = 64;
const MAX_PLAN_DIAGNOSTICS = 100;

function parsePlanSummary(value: unknown): CanvasEnginePlanSummary | undefined {
	if (
		!isRecord(value) ||
		!isNonNegativeInt(value.create) ||
		!isNonNegativeInt(value.update) ||
		!isNonNegativeInt(value.replace) ||
		!isNonNegativeInt(value.delete) ||
		!isNonNegativeInt(value.read) ||
		!isNonNegativeInt(value.noOp) ||
		!isNonNegativeInt(value.total)
	) {
		return undefined;
	}
	return {
		create: value.create,
		update: value.update,
		replace: value.replace,
		delete: value.delete,
		read: value.read,
		noOp: value.noOp,
		...(isNonNegativeInt(value.import) && value.import ? { import: value.import } : {}),
		total: value.total,
	};
}

function parsePlanActions(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return ['no-op'];
	}
	const out: string[] = [];
	for (const item of value.slice(0, 4)) {
		if (typeof item === 'string' && PLAN_ACTIONS.has(item)) {
			out.push(item);
		}
	}
	return out.length > 0 ? out : ['no-op'];
}

function parseValidateDiagnostics(raw: readonly unknown[], limit: number): CanvasEngineValidateDiagnostic[] {
	const diagnostics: CanvasEngineValidateDiagnostic[] = [];
	for (const item of raw.slice(0, limit)) {
		if (
			!isRecord(item) ||
			(item.severity !== 'error' && item.severity !== 'warning') ||
			!isNonEmptyString(item.summary, 300)
		) {
			continue;
		}
		const line = typeof item.line === 'number' && Number.isSafeInteger(item.line) && item.line >= 1 ? item.line : undefined;
		const column = typeof item.column === 'number' && Number.isSafeInteger(item.column) && item.column >= 1 ? item.column : undefined;
		diagnostics.push({
			severity: item.severity,
			summary: item.summary,
			...(isNonEmptyString(item.detail, 600) ? { detail: item.detail } : {}),
			...(isNonEmptyString(item.address, 256) ? { address: item.address } : {}),
			...(isNonEmptyString(item.filename, 255) ? { filename: item.filename } : {}),
			...(line !== undefined ? { line } : {}),
			...(column !== undefined ? { column } : {}),
		});
	}
	return diagnostics;
}

/**
 * Strictly parses a Rust Stage 9B `runEnginePlan` response, allowing only structural action
 * summaries, top-level changed attribute names, sensitivity booleans, and sanitized diagnostics.
 */
export function parseEnginePlanReport(value: unknown): CanvasEnginePlanReport | undefined {
	if (
		!isRecord(value) ||
		!isSha256(value.sourceRevision) ||
		(value.engine !== 'openTofu' && value.engine !== 'terraform') ||
		!isNonEmptyString(value.engineVersion, 64) ||
		typeof value.engineInferred !== 'boolean' ||
		(value.status !== 'planned' && value.status !== 'failed') ||
		typeof value.errored !== 'boolean' ||
		!isNonNegativeInt(value.durationMs) ||
		!Array.isArray(value.resourceChanges) ||
		!Array.isArray(value.outputChanges) ||
		!Array.isArray(value.diagnostics) ||
		typeof value.truncated !== 'boolean'
	) {
		return undefined;
	}
	const summary = parsePlanSummary(value.summary);
	if (!summary) {
		return undefined;
	}

	const resourceChanges: CanvasEnginePlanResourceChange[] = [];
	for (const item of value.resourceChanges.slice(0, MAX_PLAN_RESOURCE_CHANGES)) {
		if (
			!isRecord(item) ||
			!isNonEmptyString(item.address, 512) ||
			(item.mode !== 'managed' && item.mode !== 'data') ||
			!isNonEmptyString(item.typeName, 128) ||
			!isNonEmptyString(item.name, 128) ||
			typeof item.actionKind !== 'string' || !PLAN_ACTION_KINDS.has(item.actionKind) ||
			typeof item.hasSensitiveAttributes !== 'boolean'
		) {
			continue;
		}
		const changedAttributePaths: string[] = [];
		if (Array.isArray(item.changedAttributePaths)) {
			for (const path of item.changedAttributePaths.slice(0, MAX_PLAN_CHANGED_PATHS)) {
				if (isNonEmptyString(path, 128)) {
					changedAttributePaths.push(path);
				}
			}
		}
		resourceChanges.push({
			address: item.address,
			...(isNonEmptyString(item.moduleAddress, 512) ? { moduleAddress: item.moduleAddress } : {}),
			mode: item.mode,
			typeName: item.typeName,
			name: item.name,
			...(isNonEmptyString(item.providerName, 256) ? { providerName: item.providerName } : {}),
			actions: parsePlanActions(item.actions),
			actionKind: item.actionKind as CanvasEnginePlanActionKind,
			hasSensitiveAttributes: item.hasSensitiveAttributes,
			changedAttributePaths,
		});
	}

	const outputChanges: CanvasEnginePlanOutputChange[] = [];
	for (const item of value.outputChanges.slice(0, MAX_PLAN_OUTPUT_CHANGES)) {
		if (
			!isRecord(item) ||
			!isNonEmptyString(item.name, 128) ||
			typeof item.sensitive !== 'boolean'
		) {
			continue;
		}
		outputChanges.push({
			name: item.name,
			actions: parsePlanActions(item.actions),
			sensitive: item.sensitive,
		});
	}

	const planned = parsePlanned(value.planned);
	const diagnostics = parseValidateDiagnostics(value.diagnostics, MAX_PLAN_DIAGNOSTICS);
	const formatVersion = isNonEmptyString(value.formatVersion, 32) ? value.formatVersion : undefined;
	const cloudTargets: CanvasPlanCloudTarget[] = [];
	for (const item of Array.isArray(value.cloudTargets) ? value.cloudTargets.slice(0, 128) : []) {
		const alias = isRecord(item) && typeof item.alias === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(item.alias) ? item.alias : undefined;
		if (cloudTargets.length < 99 && isRecord(item) && (item.provider === 'azure' || item.provider === 'aws' || item.provider === 'google') && !cloudTargets.some(target => target.provider === item.provider && target.alias === alias)) {
			cloudTargets.push({
				provider: item.provider,
				...(alias ? { alias } : {}),
				...(isNonEmptyString(item.signedInAs, 128) ? { signedInAs: item.signedInAs } : {}),
				...(isNonEmptyString(item.targetName, 128) ? { targetName: item.targetName } : {}),
			});
		}
	}

	return {
		...(cloudTargets.length > 0 ? { cloudTargets } : {}),
		sourceRevision: value.sourceRevision,
		engine: value.engine,
		engineVersion: value.engineVersion,
		engineInferred: value.engineInferred,
		status: value.status,
		...(formatVersion ? { formatVersion } : {}),
		errored: value.errored,
		durationMs: value.durationMs,
		summary,
		resourceChanges,
		...(planned ? { planned } : {}),
		outputChanges,
		diagnostics,
		truncated: value.truncated || value.resourceChanges.length > MAX_PLAN_RESOURCE_CHANGES || value.outputChanges.length > MAX_PLAN_OUTPUT_CHANGES,
	};
}

/**
 * The plan stopped because the lock file has no selected version for a required provider.
 * A hash mismatch or an ordinary error does not match: those must not rewrite the lock.
 */
export function planNeedsInit(diagnostics: readonly { readonly summary: string; readonly detail?: string }[]): boolean {
	const text = diagnostics.map(item => `${item.summary}\n${item.detail ?? ''}`).join('\n').toLowerCase();
	const asksForInit = text.includes('tofu init') || text.includes('terraform init');
	return text.includes('no version is selected') || (asksForInit && text.includes('inconsistent dependency lock file'));
}

/** Formats a zero-secret structural plan report for the CloudForge Plan output channel. */
export function formatEnginePlanReportText(report: CanvasEnginePlanReport, architectureName: string): string {
	const engineLabel = report.engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
	const lines: string[] = [
		`CloudForge Local Plan (${architectureName})`,
		`Engine: ${engineLabel} ${report.engineVersion}${report.engineInferred ? ' (inferred)' : ''} · rev ${report.sourceRevision.slice(0, 8)} · ${report.durationMs} ms`,
		`Status: ${report.status === 'planned' ? (report.errored ? 'planned (errored)' : 'planned') : 'failed'} (${report.cloudTargets?.length ? 'with linked cloud accounts, read-only' : 'credential-free'}, -refresh=false -lock=false, zero workspace files written)`,
	];
	for (const target of report.cloudTargets ?? []) {
		const provider = target.provider === 'azure' ? 'Azure' : target.provider === 'aws' ? 'AWS' : 'Google Cloud';
		const alias = target.alias ? ` (${target.provider === 'azure' ? 'azurerm' : target.provider}.${target.alias})` : '';
		lines.push(`Cloud: ${provider}${alias}${target.targetName ? ` · ${target.targetName}` : ''}${target.signedInAs ? ` · signed in as ${target.signedInAs}` : ''}`);
	}
	if (report.status === 'planned') {
		const s = report.summary;
		lines.push(`Summary: +${s.create} create · ~${s.update} update · +/-${s.replace} replace · -${s.delete} delete · ${s.read} read · ${s.noOp} no-op${s.import ? ` · ${s.import} import` : ''} (${s.total} total)`);
		if (report.resourceChanges.length > 0) {
			lines.push('', 'Resource changes:');
			for (const rc of report.resourceChanges) {
				const attrs = rc.changedAttributePaths.length > 0 ? ` [${rc.changedAttributePaths.join(', ')}]` : '';
				const sens = rc.hasSensitiveAttributes ? ' (sensitive attributes redacted)' : '';
				lines.push(`  [${rc.actionKind}] ${rc.address}${attrs}${sens}`);
			}
		}
		if (report.outputChanges.length > 0) {
			lines.push('', 'Output changes:');
			for (const out of report.outputChanges) {
				const sens = out.sensitive ? ' (sensitive)' : '';
				lines.push(`  [${out.actions.join('/')}] output.${out.name}${sens}`);
			}
		}
	}
	if (report.diagnostics.length > 0) {
		lines.push('', 'Diagnostics:');
		for (const diag of report.diagnostics) {
			const loc = diag.filename ? ` (${diag.filename}${diag.line ? `:${diag.line}` : ''})` : '';
			lines.push(`  [${diag.severity}] ${diag.summary}${loc}${diag.detail ? ` — ${diag.detail}` : ''}`);
		}
	}
	if (report.truncated) {
		lines.push('', 'Note: Plan output exceeded service bounds and was truncated.');
	}
	return lines.join('\n') + '\n';
}

// ============================================================================
// Stage 10: Offline Provider Mirror, Offline Init, & Mirror Schema Extraction
// ============================================================================

function parseMirrorPackageKey(value: unknown): CanvasMirrorPackageKey | undefined {
	if (
		!isRecord(value) ||
		!isNonEmptyString(value.address, 256) ||
		!isNonEmptyString(value.version, 64) ||
		!isNonEmptyString(value.platform, 64)
	) {
		return undefined;
	}
	return {
		address: value.address,
		version: value.version,
		platform: value.platform,
	};
}

export function parseMirrorPackages(value: unknown): readonly CanvasMirrorPackageSummary[] {
	if (!isRecord(value) || !Array.isArray(value.packages)) {
		return [];
	}
	const out: CanvasMirrorPackageSummary[] = [];
	for (const item of value.packages.slice(0, 512)) {
		if (
			!isRecord(item) ||
			!isNonNegativeInt(item.sizeBytes) ||
			!isSha256(item.sha256) ||
			!isNonEmptyString(item.recordedAt, 64)
		) {
			continue;
		}
		const key = parseMirrorPackageKey(item.key);
		if (!key) {
			continue;
		}
		out.push({
			key,
			sizeBytes: item.sizeBytes,
			sha256: item.sha256,
			recordedAt: item.recordedAt,
			...(isNonEmptyString(item.publisher, 128) ? { publisher: item.publisher } : {}),
		});
	}
	return out;
}

export function parseOfflineMirrorReadiness(value: unknown): CanvasOfflineMirrorReadiness | undefined {
	if (
		!isRecord(value) ||
		!isSha256(value.sourceRevision) ||
		(value.engine !== 'openTofu' && value.engine !== 'terraform') ||
		typeof value.engineInferred !== 'boolean' ||
		(value.lockState !== 'absent' && value.lockState !== 'valid' && value.lockState !== 'invalid' && value.lockState !== 'unreadable') ||
		typeof value.isReady !== 'boolean' ||
		!Array.isArray(value.ready) ||
		!Array.isArray(value.missing) ||
		!Array.isArray(value.corrupted)
	) {
		return undefined;
	}
	const ready = value.ready.slice(0, 128).map(parseMirrorPackageKey).filter((k): k is CanvasMirrorPackageKey => k !== undefined);
	const missing = value.missing.slice(0, 128).map(parseMirrorPackageKey).filter((k): k is CanvasMirrorPackageKey => k !== undefined);
	const corrupted: CanvasCorruptedMirrorPackage[] = [];
	for (const item of value.corrupted.slice(0, 128)) {
		if (!isRecord(item) || !isNonEmptyString(item.reason, 256)) {
			continue;
		}
		const key = parseMirrorPackageKey(item.key);
		if (key) {
			corrupted.push({ key, reason: item.reason });
		}
	}
	return {
		sourceRevision: value.sourceRevision,
		engine: value.engine,
		engineInferred: value.engineInferred,
		lockState: value.lockState,
		isReady: value.isReady,
		ready,
		missing,
		corrupted,
	};
}

export function parseEngineInitOfflineReport(value: unknown): CanvasEngineInitOfflineReport | undefined {
	// Online `runEngineInit` from older services reports `ok` instead of `status`.
	if (isRecord(value) && value.status === undefined && typeof value.ok === 'boolean') {
		value = { ...value, status: value.ok ? 'initialized' : 'failed' };
	}
	if (
		!isRecord(value) ||
		!isSha256(value.sourceRevision) ||
		(value.engine !== 'openTofu' && value.engine !== 'terraform') ||
		!isNonEmptyString(value.engineVersion, 64) ||
		typeof value.engineInferred !== 'boolean' ||
		(value.status !== 'initialized' && value.status !== 'failed') ||
		typeof value.exitCode !== 'number' || !Number.isSafeInteger(value.exitCode) ||
		!isNonNegativeInt(value.durationMs) ||
		!isNonEmptyString(value.summary, 512)
	) {
		return undefined;
	}
	return {
		sourceRevision: value.sourceRevision,
		engine: value.engine,
		engineVersion: value.engineVersion,
		engineInferred: value.engineInferred,
		status: value.status,
		exitCode: value.exitCode,
		durationMs: value.durationMs,
		summary: value.summary,
		...(value.lockFileCreated === true ? { lockFileCreated: true } : {}),
	};
}
