/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileCode2, LockKeyhole, LogOut, TriangleAlert } from 'lucide-react';
import type { OutputsProvenanceSummary } from './variableProvenance.ts';

/**
 * Metadata-only Architecture Outputs panel (M6 T21).
 * Strictly separates (1) source-declared HCL output expressions, (2) sanitized plan output
 * changes from an existing preview, and (3) unavailable runtime/state output values.
 * Never evaluates expressions, never runs Terraform/OpenTofu, and never displays raw secrets.
 */
export function OutputsPanel({ provenance }: { readonly provenance: OutputsProvenanceSummary }) {
	const freshnessLabel = provenance.freshness === 'provisional-buffer'
		? 'Live unsaved buffer'
		: provenance.freshness === 'stale'
			? 'Stale (last-valid retained)'
			: provenance.diskRevisionShort
				? `Disk rev ${provenance.diskRevisionShort}`
				: 'In-memory preview';

	return (
		<section className="outputs-panel" aria-label="Architecture outputs metadata">
			<header className="outputs-panel-head">
				<div>
					<h2>Outputs <span className="faint">{provenance.declared.length}</span></h2>
					<span className="provenance-chip">{freshnessLabel}</span>
				</div>
				<p className="field-help" title={provenance.declaredBoundaryNote + ' ' + provenance.runtimeState.message}>What the code hands on after a deployment. Values are not shown here.</p>
			</header>

			<section className="outputs-section" aria-label="Declared HCL outputs">
				<h3><FileCode2 size={13} aria-hidden="true" /> In the code <span>{provenance.declared.length}</span></h3>
				{provenance.declared.length > 0 ? (
					<ul className="outputs-meta-list">
						{provenance.declared.map(item => (
							<li key={item.id} data-address={'output.' + item.name} tabIndex={-1}>
								<div className="outputs-meta-head">
									<LogOut size={12} aria-hidden="true" />
									<strong>{item.name}</strong>
									<span className="provenance-chip">{item.origin === 'source-declared' ? item.file : 'Studio draft'}</span>
									{item.sensitive && (
										<span className="provenance-chip is-warning">
											<LockKeyhole size={10} aria-hidden="true" /> sensitive
										</span>
									)}
								</div>
								<code className="outputs-meta-expr">{item.expression}</code>
								{item.description && <small>{item.description}</small>}
							</li>
						))}
					</ul>
				) : (
					<p className="field-help">None yet. Select a resource, then add one under Outputs.</p>
				)}
			</section>

			{provenance.planChanges && <section className="outputs-section" aria-label="Existing plan output changes">
				<h3>Changes in the last plan</h3>
					<div className="outputs-plan-card">
						<div className="outputs-meta-head">
							<strong>{provenance.planChanges.engineLabel}</strong>
							<code>rev {provenance.planChanges.sourceRevisionShort}</code>
							{provenance.planChanges.stale && (
								<span className="provenance-chip is-warning">
									<TriangleAlert size={10} aria-hidden="true" /> Stale
								</span>
							)}
						</div>
						<p className="field-help">{provenance.planChanges.boundaryNote}</p>
						{provenance.planChanges.items.length > 0 ? (
							<ul className="outputs-meta-list">
								{provenance.planChanges.items.map(item => (
									<li key={item.name}>
										<div className="outputs-meta-head">
											<code>output.{item.name}</code>
											<span className="provenance-chip">{item.actions.join('/')}</span>
											{item.sensitive && (
												<span className="provenance-chip is-warning">
													<LockKeyhole size={10} aria-hidden="true" /> sensitive (redacted)
												</span>
											)}
										</div>
									</li>
								))}
							</ul>
						) : (
							<p className="field-help">The plan changes no outputs.</p>
						)}
					</div>
			</section>}
		</section>
	);
}
