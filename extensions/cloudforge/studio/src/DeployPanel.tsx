/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Activity, FileDiff, HardDriveDownload, ArrowUpCircle, Package, Rocket, Trash2, CloudDownload } from 'lucide-react';
import { deployIntro, engineLabel } from './deployCopy.ts';
import type { IssuesHostContext } from './IssuesPanel.tsx';
import type { HostDeployStateSummary, HostDeploymentStage } from './webviewBridge.ts';

const stageNames: Record<HostDeploymentStage, string> = {
	planning: 'Planning', planFailed: 'Plan failed', noChanges: 'No changes', awaitingApproval: 'Awaiting approval', cancelled: 'Cancelled', planExpired: 'Plan expired',
	applying: 'Running', succeeded: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', lost: 'Outcome unknown',
};

function isAutoLoadedVarFile(file: string): boolean {
	const lower = file.toLowerCase();
	return lower === 'terraform.tfvars' || lower === 'terraform.tfvars.json' || lower.endsWith('.auto.tfvars') || lower.endsWith('.auto.tfvars.json');
}

function targetStatusLabel(status: 'verified' | 'localOnly' | 'unresolved'): string {
	return status === 'verified' ? 'Verified' : status === 'localOnly' ? 'Local-only' : 'Unresolved';
}

function isStateBlocked(summary: HostDeployStateSummary | undefined): boolean {
	if (!summary) { return false; }
	return summary.blockers.length > 0
		|| (summary.ownershipStatus !== 'new' && summary.ownershipStatus !== 'owned')
		|| summary.stateLabel === 'unavailable'
		|| summary.workspace === 'unresolved';
}

function stateStatusLabel(summary: HostDeployStateSummary): string {
	if (isStateBlocked(summary)) {
		if (summary.ownershipStatus === 'reconciliationRequired') { return 'Reconciliation required'; }
		if (summary.ownershipStatus === 'conflict') { return 'Ownership conflict'; }
		if (summary.ownershipStatus === 'unattributed') { return 'Unattributed state'; }
		return 'Blocked';
	}
	return summary.ownershipStatus === 'owned' ? 'Reuses existing state' : 'New local state';
}

function cloudProviderOf(provider?: string): 'azure' | 'aws' | 'google' | undefined {
	const value = (provider ?? '').toLowerCase();
	if (value === 'azure' || value === 'azurerm' || value === 'azapi' || value === 'azuread') { return 'azure'; }
	if (value === 'aws' || value === 'awscc') { return 'aws'; }
	if (value === 'google' || value === 'google-beta') { return 'google'; }
	return undefined;
}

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
	const targetSummary = host.deployTargetSummary;
	const targetUnresolved = targetSummary?.status === 'unresolved';
	const stateSummary = host.deployStateSummary;
	const stateBlocked = isStateBlocked(stateSummary);
	const effectiveWorkspace = (stateSummary?.workspace && stateSummary.workspace !== 'unresolved' ? stateSummary.workspace : undefined) ?? host.deployEnvironment;
	const autoVarFiles = host.autoVarFiles ?? (host.varFiles ?? []).filter(isAutoLoadedVarFile);
	const autoSet = new Set(autoVarFiles);
	const selectableVarFiles = (host.varFiles ?? []).filter(file => !autoSet.has(file));
	const deployDisabled = hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo || cliValidateFailed || stateBlocked;
	return <section className="issues-panel deploy-panel"><h2>Deploy</h2>
		<p className="field-help">{deployIntro(host.availableEngine, host.installedEngines ?? (host.availableEngine ? [host.availableEngine] : []))}</p>
		{deployBlockedByLinkedRepo && (
			<p className="field-help">
				<strong>Linked repository:</strong> Copy this architecture into your project to deploy.
			</p>
		)}
		<details className="workspace-readiness-card" open>
			<summary>Pre-flight<span>{deployBlockedByLinkedRepo ? 'Copy to project' : stateBlocked ? 'State blocked' : targetUnresolved ? 'Unresolved' : cliValidateFailed ? 'Validate failed' : (host.localErrors ?? 0) > 0 ? host.localErrors + ' advisory' : 'Ready'}</span></summary>
			<div className="workspace-readiness-body">
				<ul className="readiness-list">
					<li><code>Workspace</code><span>{deployBlockedByLinkedRepo ? 'Linked repository — copy this architecture into your project to deploy' : host.hasWorkspace ? (effectiveWorkspace ? `Linked · ${effectiveWorkspace} (engine workspace; Studio environment label has no authority)` : 'Linked') : 'Not linked — open this architecture in a CloudForge Project'}</span></li>
					<li><code>Engine</code><span>{host.availableEngine ? engineLabel(host.availableEngine) + ' available' : 'No Terraform/OpenTofu engine detected'}</span></li>
					<li><code>State</code><span>{stateSummary ? `${stateSummary.stateLabel} · ${stateStatusLabel(stateSummary)}${stateSummary.ownershipStatus === 'owned' && !stateBlocked ? ' — changing .tfvars updates this deployment rather than creating an isolated deployment' : ''}` : 'Local state check runs before plan'}</span></li>
					<li><code>Targets</code><span>{targetSummary ? targetStatusLabel(targetSummary.status) + (targetSummary.status === 'localOnly' ? ' (no cloud providers)' : targetSummary.blockers.length ? ` · ${targetSummary.blockers.length} blocker${targetSummary.blockers.length === 1 ? '' : 's'}` : ` · ${targetSummary.destinations.length} destination${targetSummary.destinations.length === 1 ? '' : 's'}`) : 'Verification runs before plan'}</span></li>
					<li><code>Checks</code><span>{cliValidateFailed ? 'CLI validate failed — fix errors before deploying' : (host.localErrors ?? 0) > 0 ? host.localErrors + ' local check findings (advisory — review before deploying)' : (host.localWarnings ?? 0) > 0 ? host.localWarnings + ' warnings (advisory)' : 'Clear'}</span></li>
				</ul>
				{stateSummary && stateSummary.blockers.length > 0 && (
					<ul className="readiness-list">
						{stateSummary.blockers.map((blocker, idx) => (
							<li key={`${blocker.code}-${idx}`}>
								<code>{blocker.code}</code>
								<span>{blocker.message}</span>
							</li>
						))}
					</ul>
				)}
			</div>
		</details>
		{targetSummary && (targetSummary.destinations.length > 0 || targetSummary.blockers.length > 0) && (
			<details className="workspace-readiness-card" open={targetUnresolved}>
				<summary>Deployment targets<span>{targetStatusLabel(targetSummary.status)}</span></summary>
				<div className="workspace-readiness-body">
					{targetSummary.destinations.length > 0 && (
						<ul className="readiness-list">
							{targetSummary.destinations.map((dest, idx) => {
								const label = (dest.providerType ?? dest.provider) + (dest.alias ? '.' + dest.alias : ' (default)');
								const details = [
									targetStatusLabel(dest.status),
									dest.targetName,
									dest.directoryOrRole,
									dest.locations.length ? dest.locations.join(', ') : undefined,
									dest.operationCount !== undefined ? `${dest.operationCount} op${dest.operationCount === 1 ? '' : 's'}` : undefined,
								].filter(Boolean).join(' · ');
								const cloud = cloudProviderOf(dest.providerType ?? dest.provider);
								return (
									<li key={`${label}-${idx}`}>
										<code>{label}</code>
										<span>
											{details}
											{dest.sourceFile && host.onOpenSourceFile && (
												<> · <button type="button" className="quiet-button" onClick={() => host.onOpenSourceFile?.(dest.sourceFile!, dest.sourceLine)}>Open file</button></>
											)}
											{cloud && host.onOpenCloudAccounts && (
												<> · <button type="button" className="quiet-button" onClick={() => host.onOpenCloudAccounts?.(cloud)}>Open Cloud Accounts</button></>
											)}
										</span>
									</li>
								);
							})}
						</ul>
					)}
					{targetSummary.blockers.length > 0 && (
						<ul className="readiness-list">
							{targetSummary.blockers.map((blocker, idx) => {
								const cloud = cloudProviderOf(blocker.provider);
								const linkRelated = blocker.code === 'missingLink' || blocker.code === 'targetMismatch' || blocker.code === 'linkStoreUnavailable' || blocker.code === 'identityInputConflict';
								return (
									<li key={`${blocker.code}-${idx}`}>
										<code>{blocker.sourceFile ? blocker.sourceFile + (blocker.sourceLine ? ':' + blocker.sourceLine : '') : blocker.code}</code>
										<span>
											{blocker.message}
											{blocker.sourceFile && host.onOpenSourceFile && (
												<> · <button type="button" className="quiet-button" onClick={() => host.onOpenSourceFile?.(blocker.sourceFile!, blocker.sourceLine)}>Open file</button></>
											)}
											{(cloud || linkRelated) && host.onOpenCloudAccounts && (
												<> · <button type="button" className="quiet-button" onClick={() => host.onOpenCloudAccounts?.(cloud)}>Open Cloud Accounts</button></>
											)}
										</span>
									</li>
								);
							})}
						</ul>
					)}
				</div>
			</details>
		)}
		{autoVarFiles.length > 0 && (
			<p className="field-help">Auto-loaded inputs: <code>{autoVarFiles.join(', ')}</code></p>
		)}
		{selectableVarFiles.length > 0 && host.onSelectVarFile && (
			<label className="deploy-varfile-picker">
				<span>Variable file (-var-file)</span>
				<select
					aria-label="Variable file (-var-file)"
					value={host.selectedVarFile ?? ''}
					disabled={hostBusy}
					onChange={event => host.onSelectVarFile?.(event.target.value || undefined)}
				>
					<option value="">None (automatic inputs only)</option>
					{selectableVarFiles.map(file => <option key={file} value={file}>{file}</option>)}
				</select>
			</label>
		)}
		{host.availableEngine && <div className="issues-host-actions deploy-primary-actions">
			{host.onDeploy && <button type="button" className="primary-button" disabled={deployDisabled} title={!host.hasWorkspace ? 'Open an architecture in CloudForge Project to deploy' : deployBlockedByLinkedRepo ? 'Copy this architecture into your project to deploy' : stateBlocked ? 'Resolve local state safety blockers before deploying' : cliValidateFailed ? 'Fix CLI validation errors before deploying' : 'Plan with the linked account, review, then confirm to deploy'} onClick={host.onDeploy}><Rocket size={14} /><span>Deploy…</span></button>}
			{deployment && onOpenDeploymentCentre && <button type="button" className="quiet-button" title="Open the Deployment Centre for this window's latest deploy or destroy" onClick={onOpenDeploymentCentre}><Activity size={14} /><span>{(deployment.destroy ? 'Destroy: ' : 'Deployment: ') + stageNames[deployment.stage]}</span></button>}
			{host.onDestroy && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo || stateBlocked} title={deployBlockedByLinkedRepo ? 'Copy this architecture into your project to destroy' : stateBlocked ? 'Resolve local state safety blockers before destroying' : 'Plan a destroy of everything in this architecture\'s state, review, then confirm'} onClick={host.onDestroy}><Trash2 size={14} /><span>Destroy…</span></button>}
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
