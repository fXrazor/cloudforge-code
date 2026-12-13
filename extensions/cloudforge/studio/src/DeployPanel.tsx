/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Activity, FileDiff, HardDriveDownload, ArrowUpCircle, Package, Rocket, Trash2, CloudDownload } from 'lucide-react';
import { deployIntro, engineLabel } from './deployCopy.ts';
import type { IssuesHostContext } from './IssuesPanel.tsx';
import type { HostDeploymentStage } from './webviewBridge.ts';

const stageNames: Record<HostDeploymentStage, string> = {
	planning: 'Planning', planFailed: 'Plan failed', noChanges: 'No changes', awaitingApproval: 'Awaiting approval', cancelled: 'Cancelled', planExpired: 'Plan expired',
	applying: 'Running', succeeded: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', lost: 'Outcome unknown',
};

/**
 * Deployment options: preview plan, deploy and destroy (each confirmed natively by the host
 * with the account named), provider readiness, offline init, provider upgrade and bundle export.
 * Issues stay in the Issues tab.
 */
export function DeployPanel({ host, deployment, onOpenDeploymentCentre }: { host?: IssuesHostContext; deployment?: { stage: HostDeploymentStage; destroy: boolean }; onOpenDeploymentCentre?: () => void }) {
	if (!host?.isHosted) {
		return <section className="issues-panel deploy-panel"><h2>Deploy</h2><p className="field-help">Open this architecture in a CloudForge project to deploy it.</p></section>;
	}
	const hostBusy = !!(host.validating || host.planning || host.initializingOffline || host.initializingProviders);
	const engineName = host.availableEngine ? engineLabel(host.availableEngine) : undefined;
	const cliValidateFailed = !!(host.engineReport && !host.engineReport.valid);
	const deployBlockedByLinkedRepo = !!host.isLinkedRepository;
	const deployDisabled = hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo || cliValidateFailed;
	return <section className="issues-panel deploy-panel"><h2>Deploy</h2>
		<p className="field-help">{deployIntro(host.availableEngine, host.installedEngines ?? (host.availableEngine ? [host.availableEngine] : []))}</p>
		{deployBlockedByLinkedRepo && (
			<p className="field-help">
				<strong>Linked repository:</strong> Copy this architecture into your project to deploy.
			</p>
		)}
		<details className="workspace-readiness-card" open>
			<summary>Pre-flight<span>{deployBlockedByLinkedRepo ? 'Copy to project' : cliValidateFailed ? 'Validate failed' : (host.localErrors ?? 0) > 0 ? host.localErrors + ' advisory' : 'Ready'}</span></summary>
			<div className="workspace-readiness-body">
				<ul className="readiness-list">
					<li><code>Workspace</code><span>{deployBlockedByLinkedRepo ? 'Linked repository — copy this architecture into your project to deploy' : host.hasWorkspace ? 'Linked' : 'Not linked — open this architecture in a CloudForge Project'}</span></li>
					<li><code>Engine</code><span>{host.availableEngine ? engineLabel(host.availableEngine) + ' available' : 'No Terraform/OpenTofu engine detected'}</span></li>
					<li><code>Checks</code><span>{cliValidateFailed ? 'CLI validate failed — fix errors before deploying' : (host.localErrors ?? 0) > 0 ? host.localErrors + ' local check findings (advisory — review before deploying)' : (host.localWarnings ?? 0) > 0 ? host.localWarnings + ' warnings (advisory)' : 'Clear'}</span></li>
				</ul>
			</div>
		</details>
		{host.varFiles && host.varFiles.length > 0 && host.onSelectVarFile && (
			<label className="deploy-varfile-picker">
				<span>Variable file (.tfvars)</span>
				<select
					aria-label="Variable file (.tfvars)"
					value={host.selectedVarFile ?? ''}
					disabled={hostBusy}
					onChange={event => host.onSelectVarFile?.(event.target.value || undefined)}
				>
					<option value="">None (default)</option>
					{host.varFiles.map(file => <option key={file} value={file}>{file}</option>)}
				</select>
			</label>
		)}
		{host.availableEngine && <div className="issues-host-actions deploy-primary-actions">
			{host.onDeploy && <button type="button" className="primary-button" disabled={deployDisabled} title={!host.hasWorkspace ? 'Open an architecture in CloudForge Project to deploy' : deployBlockedByLinkedRepo ? 'Copy this architecture into your project to deploy' : cliValidateFailed ? 'Fix CLI validation errors before deploying' : 'Plan with the linked account, review, then confirm to deploy'} onClick={host.onDeploy}><Rocket size={14} /><span>Deploy…</span></button>}
			{deployment && onOpenDeploymentCentre && <button type="button" className="quiet-button" title="Open the Deployment Centre for this window's latest deploy or destroy" onClick={onOpenDeploymentCentre}><Activity size={14} /><span>{(deployment.destroy ? 'Destroy: ' : 'Deployment: ') + stageNames[deployment.stage]}</span></button>}
			{host.onDestroy && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo} title={deployBlockedByLinkedRepo ? 'Copy this architecture into your project to destroy' : 'Plan a destroy of everything in this architecture\'s state, review, then confirm'} onClick={host.onDestroy}><Trash2 size={14} /><span>Destroy…</span></button>}
			{host.availableEngine && host.onRunEnginePlan && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title={host.hasWorkspace ? 'Preview changes with a local, credential-free plan (-refresh=false). Nothing is deployed.' : 'Open an architecture in CloudForge Project to plan'} onClick={host.onRunEnginePlan}><FileDiff size={14} /><span>{host.planning ? 'Planning…' : (engineName ? engineName + ' preview plan' : 'Preview plan')}</span></button>}
			{host.availableEngine && host.onRunEngineInit && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo} title={deployBlockedByLinkedRepo ? 'Copy this architecture into your project to initialize providers' : 'Download required providers from the registry (asks for confirmation first)'} onClick={host.onRunEngineInit}><CloudDownload size={14} /><span>{host.initializingProviders ? 'Initializing…' : 'Init Providers'}</span></button>}
		</div>}
		{host?.isHosted && host.enginePlanReport && (
			<details className="workspace-readiness-card" open>
				<summary>
					{(host.enginePlanReport.engine === 'openTofu' ? 'OpenTofu ' : 'Terraform ') + host.enginePlanReport.engineVersion + ' plan'}
					<span>{host.enginePlanReport.status === 'planned' ? '+' + host.enginePlanReport.summary.create + ' ~' + host.enginePlanReport.summary.update + ' ±' + host.enginePlanReport.summary.replace + ' -' + host.enginePlanReport.summary.delete : 'Failed'}</span>
				</summary>
				<div className="workspace-readiness-body">
					<p className="field-help">
						{host.enginePlanReport.status === 'planned'
							? `Local credential-free plan (-refresh=false) finished in ${host.enginePlanReport.durationMs} ms (${host.enginePlanReport.summary.total} resource changes, ${host.enginePlanReport.outputChanges.length} output changes; literal values stripped).`
							: `Local CLI plan exited with diagnostics in ${host.enginePlanReport.durationMs} ms.`}
					</p>
					{host.enginePlanReport.resourceChanges.length > 0 && (
						<ul className="readiness-list">
							{host.enginePlanReport.resourceChanges.map(rc => (
								<li key={rc.address}>
									<code>{rc.address}</code>
									<span>{rc.actionKind}{rc.hasSensitiveAttributes ? ' · sensitive' : ''}{rc.changedAttributePaths.length > 0 ? ' · ' + rc.changedAttributePaths.slice(0, 4).join(', ') : ''}</span>
								</li>
							))}
						</ul>
					)}
					{host.enginePlanReport.outputChanges.length > 0 && (
						<ul className="readiness-list">
							{host.enginePlanReport.outputChanges.map(oc => (
								<li key={oc.name}>
									<code>output.{oc.name}</code>
									<span>{oc.actions.join('/')}{oc.sensitive ? ' · sensitive' : ''}</span>
								</li>
							))}
						</ul>
					)}
					{host.enginePlanReport.diagnostics.length > 0 && (
						<ul className="readiness-list">
							{host.enginePlanReport.diagnostics.map((diag, idx) => (
								<li key={idx}>
									<code>{diag.filename ? diag.filename + (diag.line ? ':' + diag.line : '') : diag.severity}</code>
									<span>{diag.summary}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			</details>
		)}
		{host?.isHosted && (host.dependencyReport || host.exportAuditReport || host.offlineMirrorReadiness) && (
			<details className="workspace-readiness-card">
				<summary>Workspace readiness<span>{host.exportAuditReport ? (host.exportAuditReport.reproducible ? 'Reproducible' : 'Action needed') : host.offlineMirrorReadiness ? (host.offlineMirrorReadiness.isReady ? 'Offline ready' : 'Mirror incomplete') : host.dependencyReport?.lockState}</span></summary>
				<div className="workspace-readiness-body">
					{host.dependencyReport && (
						<div className="readiness-group">
							<p className="field-help">Engine: <code>{host.dependencyReport.engine}</code> · Lockfile: <code>{host.dependencyReport.lockState}</code></p>
							{host.dependencyReport.providers.length > 0 && (
								<ul className="readiness-list">
									{host.dependencyReport.providers.map(provider => (
										<li key={provider.display}>
											<code>{provider.display}</code>
											<span>{provider.lockedVersion ? 'v' + provider.lockedVersion : provider.status}</span>
										</li>
									))}
								</ul>
							)}
						</div>
					)}
					{host.exportAuditReport && (
						<div className="readiness-group">
							<p className="field-help">Export audit: <strong>{host.exportAuditReport.reproducible ? 'Reproducible' : 'Not yet reproducible'}</strong> · {host.exportAuditReport.lockEntryCount} lock entries · {host.exportAuditReport.moduleCount} modules</p>
							{host.exportAuditReport.unresolvedReasonKinds.length > 0 && (
								<p className="field-help">Unresolved: {host.exportAuditReport.unresolvedReasonKinds.join(', ')}</p>
							)}
						</div>
					)}
					{host.offlineMirrorReadiness && (
						<div className="readiness-group">
							<p className="field-help">
								Offline mirror: <strong>{host.offlineMirrorReadiness.isReady ? 'Offline ready' : `${host.offlineMirrorReadiness.missing.length} missing`}</strong>
								{' · '}{host.offlineMirrorReadiness.ready.length} ready
								{host.offlineMirrorReadiness.corrupted.length > 0 ? ` · ${host.offlineMirrorReadiness.corrupted.length} corrupted` : ''}
								{' · '}lock <code>{host.offlineMirrorReadiness.lockState}</code>
							</p>
							{host.availableEngine && host.onRunEngineInitOffline && host.offlineMirrorReadiness.isReady && (
								<div className="issues-host-actions">
									<button type="button" className="quiet-button" disabled={host.validating || host.planning || host.initializingOffline || !host.hasWorkspace} title="Run init -backend=false -lockfile=readonly strictly from the local provider mirror" onClick={host.onRunEngineInitOffline}>
										<HardDriveDownload size={14} />
										<span>{host.initializingOffline ? 'Initializing offline…' : 'Offline init'}</span>
									</button>
								</div>
							)}
							{host.engineInitReport && (
								<p className="field-help">
									{(host.engineInitReport.engine === 'openTofu' ? 'OpenTofu ' : 'Terraform ') + host.engineInitReport.engineVersion} offline init: <strong>{host.engineInitReport.status}</strong> ({host.engineInitReport.durationMs} ms) — {host.engineInitReport.summary}
								</p>
							)}
						</div>
					)}
					{(host.onUpgradeProvider || host.onExportPortableBundle) && (
						<div className="issues-host-actions">
							{host.onUpgradeProvider && (host.dependencyReport?.providers.length ?? 0) > 0 && (
								<button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title="Preview and safely upgrade a Terraform provider constraint" onClick={host.onUpgradeProvider}>
									<ArrowUpCircle size={14} />
									<span>Upgrade provider…</span>
								</button>
							)}
							{host.onExportPortableBundle && (
								<button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title="Export a secret-free portable Terraform/OpenTofu ZIP archive, CloudForge Project ZIP, or folder" onClick={host.onExportPortableBundle}>
									<Package size={14} />
									<span>Portable export…</span>
								</button>
							)}
						</div>
					)}
				</div>
			</details>
		)}
	</section>;
}
