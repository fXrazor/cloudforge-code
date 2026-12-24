/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArrowRight, Compass, Info, TriangleAlert } from 'lucide-react';
import type { GuidanceAction, GuidanceEvidenceClass, GuidanceFreshness, NextStepGuidance } from './nextStepGuidance.ts';

const EVIDENCE_LABELS: Record<GuidanceEvidenceClass, string> = {
	'source-fact': 'From the files',
	'schema-fact': 'From the provider',
	'local-check': 'Design check',
	'engine-result': 'Engine check',
	'unavailable': 'Unavailable',
};

const FRESHNESS_LABELS: Record<GuidanceFreshness, string> = {
	'current': 'Up to date',
	'provisional-buffer': 'Not saved yet',
	'stale': 'Out of date',
	'unavailable': 'Unavailable',
};

export interface NextStepGuidanceCardProps {
	readonly guidance: NextStepGuidance;
	readonly onAction?: (action: GuidanceAction) => void;
}

/**
 * Contextual, read-only Source-Backed Next-Step Guidance card (M6 T17).
 * Shows exact evidence class, freshness, source identity, and what the evidence does NOT establish.
 */
export function NextStepGuidanceCard({ guidance, onAction }: NextStepGuidanceCardProps) {
	const toneClass = guidance.freshness === 'stale' || guidance.freshness === 'unavailable'
		? ' is-stale'
		: guidance.freshness === 'provisional-buffer'
			? ' is-provisional'
			: '';

	return (
		<section className={'guidance-card' + toneClass} aria-label="Source-backed next step">
			<h4>{guidance.title}</h4>
			<p className="guidance-why">{guidance.why}</p>
			<small className="guidance-boundary">{guidance.doesNotEstablish}</small>
			{guidance.action && onAction && (
				<div className="guidance-actions">
					<button type="button" className="quiet-button" onClick={() => onAction(guidance.action!)}>
						<span>{guidance.action.label}</span>
						<ArrowRight size={13} aria-hidden="true" />
					</button>
				</div>
			)}
			<div className="guidance-meta">
				<span className="guidance-badge is-evidence">
					{guidance.freshness === 'stale'
						? <TriangleAlert size={11} aria-hidden="true" />
						: guidance.evidenceClass === 'unavailable'
							? <Info size={11} aria-hidden="true" />
							: <Compass size={11} aria-hidden="true" />}
					<span>{EVIDENCE_LABELS[guidance.evidenceClass]}</span>
				</span>
				<span className={'guidance-badge is-freshness-' + guidance.freshness}>
					{FRESHNESS_LABELS[guidance.freshness]}
				</span>
				<code className="guidance-source-id">{guidance.sourceIdentity}</code>
			</div>
		</section>
	);
}
