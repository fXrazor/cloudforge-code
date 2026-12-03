/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure Technical Graph relationship provenance classifier, freshness qualifier, secret-safe
// expression redactor, boundary copy helper, and deterministic node evidence list builder
// (M6 T18). Zero React/DOM imports.

import type { GraphCategory, GraphEdge, GraphEvidence, TechnicalGraphSnapshot } from './technicalGraph.ts';
import { isSensitiveConflictField } from './sourceConflicts.ts';

export type EdgeProvenanceClass = 'model-authored' | 'source-backed' | 'mixed' | 'unclassified';
export type EdgeFreshnessState = 'current' | 'draft-modified' | 'provisional-buffer' | 'stale-buffer' | 'preview';

export interface SanitizedGraphEvidence {
	readonly origin: GraphEvidence['origin'];
	readonly originLabel: string;
	readonly field: string;
	readonly expression?: string;
	readonly redacted: boolean;
	readonly meaning: string;
	readonly sourceKey?: string;
	readonly explicitDependsOn: boolean;
}

export interface EdgeProvenanceSummary {
	readonly provenanceClass: EdgeProvenanceClass;
	readonly provenanceLabel: string;
	readonly freshness: EdgeFreshnessState;
	readonly freshnessNote: string;
	readonly boundaryNote: string;
	readonly sourceRevisionShort?: string;
	readonly hasExplicitDependsOn: boolean;
	readonly evidence: readonly SanitizedGraphEvidence[];
}

export interface NodeRelationshipEvidenceItem {
	readonly edgeId: string;
	readonly direction: 'uses' | 'usedBy';
	readonly peerId: string;
	readonly peerLabel: string;
	readonly category: GraphCategory;
	readonly primaryField: string;
	readonly provenanceClass: EdgeProvenanceClass;
	readonly provenanceLabel: string;
	readonly membership: boolean;
	readonly ordering: boolean;
	readonly redacted: boolean;
}

export interface NodeRelationshipEvidenceList {
	readonly uses: readonly NodeRelationshipEvidenceItem[];
	readonly usedBy: readonly NodeRelationshipEvidenceItem[];
	readonly total: number;
}

export const REDACTED_EVIDENCE_EXPRESSION = '[Redacted sensitive expression]';

const PROVENANCE_LABELS: Readonly<Record<EdgeProvenanceClass, string>> = {
	'model-authored': 'Configured in Studio draft',
	'source-backed': 'Source-backed Terraform',
	'mixed': 'Studio + source',
	'unclassified': 'Unclassified source link',
};

const EVIDENCE_ORIGIN_LABELS: Readonly<Record<GraphEvidence['origin'], string>> = {
	service: 'Source graph',
	inherited: 'Inherited from configured parent',
	binding: 'Explicit binding',
};

export function isExplicitDependsOnField(field: string): boolean {
	const normalized = field.trim().toLowerCase();
	return normalized === 'depends_on' || normalized.endsWith('.depends_on');
}

export function sanitizeEvidenceExpression(field: string, expression?: string): { readonly text?: string; readonly redacted: boolean } {
	if (!expression) {
		return { text: undefined, redacted: false };
	}
	if (isSensitiveConflictField(field)) {
		return { text: REDACTED_EVIDENCE_EXPRESSION, redacted: true };
	}
	return { text: expression, redacted: false };
}

export function classifyEdgeProvenance(edge: Pick<GraphEdge, 'confidence' | 'category' | 'evidence'>): {
	readonly provenanceClass: EdgeProvenanceClass;
	readonly provenanceLabel: string;
} {
	const hasModelEvidence = edge.evidence.some(item => item.origin === 'inherited' || item.origin === 'binding');
	const hasServiceEvidence = edge.evidence.some(item => item.origin === 'service');

	let provenanceClass: EdgeProvenanceClass;
	if (hasModelEvidence && hasServiceEvidence) {
		provenanceClass = 'mixed';
	} else if (hasModelEvidence) {
		provenanceClass = 'model-authored';
	} else if (hasServiceEvidence) {
		provenanceClass = edge.confidence === 'unclassified' || edge.category === 'unclassified'
			? 'unclassified'
			: 'source-backed';
	} else if (edge.confidence === 'configured') {
		provenanceClass = 'model-authored';
	} else if (edge.confidence === 'source-graph' && edge.category !== 'unclassified') {
		provenanceClass = 'source-backed';
	} else {
		provenanceClass = 'unclassified';
	}

	return {
		provenanceClass,
		provenanceLabel: PROVENANCE_LABELS[provenanceClass],
	};
}

export function summarizeEdgeProvenance(
	edge: GraphEdge,
	options?: {
		readonly sourceRevision?: string;
		readonly draftModified?: boolean;
		readonly ephemeralSnapshotKey?: string;
		readonly liveBufferState?: 'live' | 'partial' | 'invalid-stale' | 'stale';
	},
): EdgeProvenanceSummary {
	const { provenanceClass, provenanceLabel } = classifyEdgeProvenance(edge);
	const trimmedRevision = options?.sourceRevision?.trim();
	const sourceRevisionShort = trimmedRevision ? trimmedRevision.slice(0, 8) : undefined;
	const trimmedSnapshotKey = options?.ephemeralSnapshotKey?.trim();
	const snapshotKeyShort = trimmedSnapshotKey ? trimmedSnapshotKey.slice(0, 8) : undefined;

	let freshness: EdgeFreshnessState;
	let freshnessNote: string;
	if (!sourceRevisionShort) {
		freshness = 'preview';
		freshnessNote = provenanceClass === 'model-authored'
			? 'In-memory Studio preview — not linked to a saved Terraform workspace.'
			: 'Preview graph — not linked to a saved Terraform workspace.';
	} else if (options?.liveBufferState === 'invalid-stale' || options?.liveBufferState === 'stale') {
		freshness = 'stale-buffer';
		freshnessNote = `Showing last valid projection (rev ${sourceRevisionShort}) — editor buffer has syntax errors or disk changed.`;
	} else if (options?.liveBufferState === 'live' || options?.liveBufferState === 'partial') {
		freshness = 'provisional-buffer';
		freshnessNote = snapshotKeyShort
			? `Provisional live unsaved buffer (snapshot ${snapshotKeyShort} over rev ${sourceRevisionShort}) — not saved to disk.`
			: `Provisional live unsaved buffer over rev ${sourceRevisionShort} — not saved to disk.`;
	} else if (options?.draftModified) {
		freshness = 'draft-modified';
		if (provenanceClass === 'model-authored') {
			freshnessNote = `Studio draft modified since rev ${sourceRevisionShort} — reflects unsaved canvas edits.`;
		} else if (provenanceClass === 'mixed') {
			freshnessNote = `Studio draft modified since rev ${sourceRevisionShort} — source evidence reflects last saved revision.`;
		} else {
			freshnessNote = `Draft modified since last save (rev ${sourceRevisionShort}) — source edges reflect last saved revision.`;
		}
	} else {
		freshness = 'current';
		freshnessNote = `Matches saved Terraform source (rev ${sourceRevisionShort}).`;
	}

	const evidence: SanitizedGraphEvidence[] = edge.evidence.map(item => {
		const sanitized = sanitizeEvidenceExpression(item.field, item.expression);
		return {
			origin: item.origin,
			originLabel: EVIDENCE_ORIGIN_LABELS[item.origin],
			field: item.field,
			expression: sanitized.text,
			redacted: sanitized.redacted,
			meaning: item.meaning,
			sourceKey: item.sourceKey,
			explicitDependsOn: isExplicitDependsOnField(item.field),
		};
	});

	const hasExplicitDependsOn = evidence.some(item => item.explicitDependsOn);
	const allExplicitDependsOn = hasExplicitDependsOn && evidence.every(item => item.explicitDependsOn);

	const boundaryNote = allExplicitDependsOn
		? 'Explicit depends_on ordering constraint only; not a value reference, observed network traffic, runtime health, or plan impact.'
		: hasExplicitDependsOn
			? 'Configured value reference and explicit depends_on ordering only; not observed network traffic, runtime health, or plan impact.'
			: 'Configured dependency evidence only; not observed network traffic, runtime health, or plan impact.';

	return {
		provenanceClass,
		provenanceLabel,
		freshness,
		freshnessNote,
		boundaryNote,
		sourceRevisionShort,
		hasExplicitDependsOn,
		evidence,
	};
}

function compareEvidenceItems(a: NodeRelationshipEvidenceItem, b: NodeRelationshipEvidenceItem): number {
	return a.peerLabel.localeCompare(b.peerLabel)
		|| a.primaryField.localeCompare(b.primaryField)
		|| a.edgeId.localeCompare(b.edgeId);
}

export function nodeRelationshipEvidenceList(
	snapshot: TechnicalGraphSnapshot,
	nodeId: string,
	options?: { readonly includeMembership?: boolean },
): NodeRelationshipEvidenceList {
	const includeMembership = options?.includeMembership ?? false;
	const labels = new Map(snapshot.nodes.map(node => [node.id, node.label]));
	const uses: NodeRelationshipEvidenceItem[] = [];
	const usedBy: NodeRelationshipEvidenceItem[] = [];

	for (const edge of snapshot.edges) {
		if (!includeMembership && edge.membership) {
			continue;
		}
		if (edge.target !== nodeId && edge.source !== nodeId) {
			continue;
		}
		const { provenanceClass, provenanceLabel } = classifyEdgeProvenance(edge);
		const primaryField = edge.evidence[0]?.field ?? edge.targetPort;
		const redacted = edge.evidence.some(item => sanitizeEvidenceExpression(item.field, item.expression).redacted);

		if (edge.target === nodeId) {
			uses.push({
				edgeId: edge.id,
				direction: 'uses',
				peerId: edge.source,
				peerLabel: labels.get(edge.source) ?? edge.source,
				category: edge.category,
				primaryField,
				provenanceClass,
				provenanceLabel,
				membership: edge.membership,
				ordering: edge.ordering,
				redacted,
			});
		}
		if (edge.source === nodeId) {
			usedBy.push({
				edgeId: edge.id,
				direction: 'usedBy',
				peerId: edge.target,
				peerLabel: labels.get(edge.target) ?? edge.target,
				category: edge.category,
				primaryField,
				provenanceClass,
				provenanceLabel,
				membership: edge.membership,
				ordering: edge.ordering,
				redacted,
			});
		}
	}

	uses.sort(compareEvidenceItems);
	usedBy.sort(compareEvidenceItems);

	return {
		uses,
		usedBy,
		total: uses.length + usedBy.length,
	};
}
