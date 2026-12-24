/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FileCode2, Info, LockKeyhole, LogOut, TriangleAlert } from 'lucide-react';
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
				<p className="field-help">{provenance.declaredBoundaryNote}</p>
			</header>

			<section className="outputs-section" aria-label="Declared HCL outputs">
				<h3><FileCode2 size={13} aria-hidden="true" /> Declared HCL outputs <span>{provenance.declared.length}</span></h3>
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
								<small className="outputs-meta-note">Declared expression · runtime value unavailable</small>
							</li>
						))}
					</ul>
				) : (
					<p className="field-help">No output blocks declared in this architecture. Select a resource to add an output declaration.</p>
				)}
			</section>

			<section className="outputs-section" aria-label="Existing plan output changes">
				<h3>Plan preview output changes</h3>
				{provenance.planChanges ? (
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
							<p className="field-help">Existing plan preview reported no output changes.</p>
						)}
					</div>
				) : (
					<p className="field-help">No plan preview evidence loaded. Existing plan output changes appear here as sanitized metadata only.</p>
				)}
			</section>

			<section className="outputs-section outputs-runtime-boundary" aria-label="Runtime and state outputs boundary">
				<h3><Info size={13} aria-hidden="true" /> Runtime &amp; state outputs</h3>
				<span className="provenance-chip is-warning">Unavailable in Studio</span>
				<p className="field-help">{provenance.runtimeState.message}</p>
			</section>
		</section>
	);
}
