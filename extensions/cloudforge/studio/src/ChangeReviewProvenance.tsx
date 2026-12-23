/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Breakable } from './Breakable.tsx';
import { FileCheck2, LockKeyhole, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ChangeReviewSummary, ReviewChangeItem } from './changeReview.ts';

function changeOriginLabel(item: ReviewChangeItem): string {
	if (item.origin === 'structured-expression') {
		switch (item.expressionKind) {
			case 'varRef': return 'Structured · varRef';
			case 'resourceAttrRef': return 'Structured · resourceRef';
			case 'stringTemplate': return 'Structured · template';
			default: return 'Structured expression';
		}
	}
	return item.origin === 'raw-extra' ? 'Raw HCL' : 'Guided form';
}

export interface ChangeReviewProvenanceProps {
	readonly review: ChangeReviewSummary;
	readonly onRefreshPreview: () => void;
	readonly onReviewConflicts?: () => void;
}

/**
 * Source-provenance and preserved-unsupported-HCL summary rendered inside `DraftSaveDialog`
 * and `SaveAllDialog` (M4 T12 + M6 T22). Strictly read-only; never mutates state or runs tools.
 */
export function ChangeReviewProvenance({
	review,
	onRefreshPreview,
	onReviewConflicts,
}: ChangeReviewProvenanceProps) {
	const { readiness } = review;

	return (
		<section className="change-review-provenance" aria-label="Source provenance and change review">
			<div className="change-review-meta">
				{review.diskRevisionShort && (
					<span className="change-review-badge">
						<ShieldCheck size={12} aria-hidden="true" />
						<span>Disk rev <code>{review.diskRevisionShort}</code></span>
					</span>
				)}
				{review.previewRevisionShort && (
					<span className={'change-review-badge' + (review.previewMatchesDisk ? '' : ' is-stale')}>
						<span>Preview rev <code>{review.previewRevisionShort}</code>{review.previewMatchesDisk ? '' : ' · Stale'}</span>
					</span>
				)}
				<span className={'change-review-badge' + (review.bufferStatus === 'invalid-stale' || review.bufferStatus === 'stale' ? ' is-stale' : '')}>
					<span>{review.bufferStatusLabel}</span>
				</span>
				{review.omittedFileCount > 0 && (
					<span className="change-review-badge is-stale">
						<span>{review.omittedFileCount} omitted buffer{review.omittedFileCount === 1 ? '' : 's'}</span>
					</span>
				)}
			</div>

			<p className="change-review-note">{review.nonExecutionNote}</p>

			{readiness.blockMessage && (
				<div className="draft-save-alert is-error change-review-block" role="alert">
					<ShieldAlert size={15} aria-hidden="true" />
					<div>
						<strong>{readiness.blockCode}</strong>
						<span>{readiness.blockMessage}</span>
					</div>
					{readiness.recoveryAction === 'review-conflicts' && onReviewConflicts && (
						<button type="button" className="quiet-button" onClick={onReviewConflicts}>
							Review conflicts
						</button>
					)}
					{readiness.recoveryAction === 'refresh-preview' && (
						<button type="button" className="quiet-button" onClick={onRefreshPreview}>
							Refresh preview
						</button>
					)}
				</div>
			)}

			{review.changes.length > 0 && (
				<details className="change-review-details" open={review.changes.length <= 6}>
					<summary>
						<span>Studio edits to reconcile ({review.changes.length})</span>
						{review.hasSensitiveChanges && (
							<span className="change-review-sensitive-tag">
								<LockKeyhole size={11} aria-hidden="true" /> Sensitive values redacted
							</span>
						)}
					</summary>
					<ul className="change-review-list" aria-label="Studio edits to reconcile">
						{review.changes.map(item => (
							<li key={item.id}>
								<div className="change-review-row-head">
									<code><Breakable text={item.resourceAddress + '.' + item.fieldPath}/></code>
									<span className={'change-review-origin is-' + item.origin}>{changeOriginLabel(item)}</span>
									<span className="change-review-file">{item.fileName}</span>
								</div>
								{(item.before !== undefined || item.after !== undefined) && (
									<div className="change-review-values">
										{item.before !== undefined && <span>from <code><Breakable text={item.before}/></code></span>}
										{item.after !== undefined && <span>to <code><Breakable text={item.after}/></code></span>}
									</div>
								)}
							</li>
						))}
					</ul>
				</details>
			)}

			{review.preservedUnsupported.length > 0 && (
				<details className="change-review-details">
					<summary>
						<span>
							<FileCheck2 size={12} aria-hidden="true" /> Preserved unsupported HCL ({review.preservedUnsupported.length} kept untouched)
						</span>
					</summary>
					<ul className="change-review-list" aria-label="Preserved unsupported Terraform constructs">
						{review.preservedUnsupported.map(item => (
							<li key={item.id}>
								<div className="change-review-row-head">
									<code><Breakable text={item.resourceAddress + '.' + item.construct}/></code>
									<span className="change-review-origin is-preserved">Kept untouched ({item.kind})</span>
									<span className="change-review-file">{item.fileName}</span>
								</div>
								<small>{item.note}</small>
							</li>
						))}
					</ul>
				</details>
			)}

			{review.diagnosticGroups.length > 0 && (
				<details className="change-review-details">
					<summary>
						<span>Checks &amp; evidence by origin ({review.diagnosticGroups.length})</span>
					</summary>
					<div className="change-review-groups">
						{review.diagnosticGroups.map(group => (
							<div key={group.origin} className="change-review-group">
								<div className="change-review-row-head">
									<strong>{group.label}</strong>
									{group.sourceRevision && <code>rev {group.sourceRevision.slice(0, 8)}</code>}
									{group.stale && <span className="change-review-badge is-stale">Stale</span>}
								</div>
								<p><Breakable text={group.summary}/></p>
								<small>{group.boundaryNote}</small>
								{group.items.length > 0 && (
									<ul className="change-review-diag-items">
										{group.items.map(diag => (
											<li key={diag.id}>
												<TriangleAlert size={11} aria-hidden="true" />
												<span>
													{diag.location ? <><code><Breakable text={diag.location}/></code> · </> : null}
													<Breakable text={diag.message}/>
												</span>
											</li>
										))}
									</ul>
								)}
							</div>
						))}
					</div>
				</details>
			)}
		</section>
	);
}
