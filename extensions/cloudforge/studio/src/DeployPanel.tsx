/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { planEditTargets } from './modulePlan.ts';
import type { Resource as PlanResource } from './model.ts';
import { Activity, AlertTriangle, CheckCircle2, ChevronRight, CloudDownload, FileDiff, GitCompareArrows, HardDriveDownload, ArrowUpCircle, Package, Rocket, Trash2, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Breakable } from './Breakable.tsx';
import { deployIntro, deployPreflightStatus, engineLabel, engineStatus, isPlanStale, planActionLabel, planSummaryLabel, secondsText, sortPlanChanges, type DeployEngineChoice, type DeployTone } from './deployCopy.ts';
import { isEnvironmentUndecided } from '../../src/deploy/environmentState.ts';
import { environmentName } from './environments.ts';
import type { IssuesHostContext } from './IssuesPanel.tsx';
import type { HostDeployStateSummary, HostDeploymentStage } from './webviewBridge.ts';

const stageNames: Record<HostDeploymentStage, string> = {
	planning: 'Planning', planFailed: 'Plan failed', noChanges: 'No changes', awaitingApproval: 'Awaiting approval', cancelled: 'Cancelled', planExpired: 'Plan expired',
	applying: 'Running', succeeded: 'Succeeded', failed: 'Failed', interrupted: 'Interrupted', lost: 'Outcome unknown',
};

function StatusIcon({ tone }: { tone: DeployTone }) {
	if (tone === 'ok') { return <CheckCircle2 size={14} aria-hidden="true" />; }
	if (tone === 'warn') { return <AlertTriangle size={14} aria-hidden="true" />; }
	return <XCircle size={14} aria-hidden="true" />;
}

function isAutoLoadedVarFile(file: string): boolean {
	const lower = file.toLowerCase();
	return lower === 'terraform.tfvars' || lower === 'terraform.tfvars.json' || lower.endsWith('.auto.tfvars') || lower.endsWith('.auto.tfvars.json');
}

function targetStatusLabel(status: 'verified' | 'localOnly' | 'unresolved'): string {
	return status === 'verified' ? 'Verified' : status === 'localOnly' ? 'No cloud account needed' : 'Not verified';
}

function isStateBlocked(summary: HostDeployStateSummary | undefined): boolean {
	if (!summary || isEnvironmentUndecided(summary)) { return false; }
	return summary.blockers.length > 0
		|| (summary.ownershipStatus !== 'new' && summary.ownershipStatus !== 'owned')
		|| summary.stateLabel === 'unavailable'
		|| summary.workspace === 'unresolved';
}

function stateStatusLabel(summary: HostDeployStateSummary): string {
	if (isEnvironmentUndecided(summary)) { return 'CloudForge asks which environment the deployed resources belong to when you plan'; }
	if (isStateBlocked(summary)) {
		if (summary.ownershipStatus === 'reconciliationRequired') { return 'The last run did not finish cleanly. Compare the state with the cloud first'; }
		if (summary.ownershipStatus === 'conflict') { return 'The state belongs to another architecture'; }
		if (summary.ownershipStatus === 'unattributed') { return 'State was found that CloudForge did not create'; }
		return 'The state cannot be used yet';
	}
	return summary.ownershipStatus === 'owned' ? 'Updates what is already deployed. Other environments are not touched' : 'Nothing is deployed yet. Starts a new state';
}

function lockFileText(lockState: string): string {
	return lockState === 'valid' ? 'Versions are fixed by the lock file.' : lockState === 'absent' ? 'No lock file yet. Get providers creates it.' : 'The lock file cannot be used. Get providers again.';
}

/** One row of the checks: an icon for the result, what was checked, and the result in words. */
function CheckRow({ tone, label, children }: { tone: DeployTone; label: string; children: ReactNode }) {
	return <li className={`deploy-check is-${tone}`}>
		<StatusIcon tone={tone} />
		<span className="deploy-check-label">{label}<span className="sr-only">{tone === 'ok' ? ', ready' : tone === 'warn' ? ', note' : ', blocked'}</span></span>
		<span className="deploy-check-text">{children}</span>
	</li>;
}

/** A finding or blocker: what is wrong first, then where. */
function Problem({ message, where, children }: { message: string; where?: string; children?: ReactNode }) {
	return <li className="deploy-problem">
		<span>{message}</span>
		{where && <code><Breakable text={where} /></code>}
		{children}
	</li>;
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
export function DeployPanel({ host, planEditor, deployment, onOpenDeploymentCentre, onShowIssues, cloudChanges, onShowChanges }: {
	planEditor?: { resources: readonly PlanResource[]; open: (id: string) => void; source: (id: string) => (() => void) | undefined; history?: () => void; changed: boolean };
	/** Opens the Issues tab, where the findings behind the Validation row are listed. */ onShowIssues?: () => void; host?: IssuesHostContext; cloudChanges?: ReactNode; /** Every change with its old and new value, in the Technical view. */ onShowChanges?: () => void; deployment?: { stage: HostDeploymentStage; destroy: boolean }; onOpenDeploymentCentre?: () => void }) {
	if (!host?.isHosted) {
		return <section className="issues-panel deploy-panel"><h2>Deploy</h2><p className="field-help">Open this architecture in a CloudForge project to deploy it.</p></section>;
	}
	const hostBusy = !!(host.validating || host.planning || host.initializingOffline || host.initializingProviders);
	const installed = host.installedEngines ?? (host.availableEngine ? [host.availableEngine] : []);
	const engineChoice: DeployEngineChoice = host.engineChoice ?? 'auto';
	const chosenMissing = engineChoice !== 'auto' && !installed.includes(engineChoice);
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
	const deployDisabled = hostBusy || !host.hasWorkspace || !host.availableEngine || deployBlockedByLinkedRepo || cliValidateFailed || stateBlocked;
	const localErrors = host.localErrors ?? 0;
	const localWarnings = host.localWarnings ?? 0;
	const preflight = deployPreflightStatus({
		hasWorkspace: !!host.hasWorkspace,
		hasEngine: !!host.availableEngine,
		isLinkedRepository: deployBlockedByLinkedRepo,
		cliValidateFailed,
		localErrors,
		localWarnings,
		stateBlocked,
		targetUnresolved,
	});
	const workspaceTone: DeployTone = deployBlockedByLinkedRepo || !host.hasWorkspace ? 'warn' : 'ok';
	const engineTone: DeployTone = host.availableEngine ? 'ok' : 'err';
	const stateTone: DeployTone = stateBlocked ? 'err' : isEnvironmentUndecided(stateSummary) || stateSummary?.ownershipStatus === 'owned' ? 'warn' : 'ok';
	const targetsTone: DeployTone = targetUnresolved ? 'err' : 'ok';
	const checksTone: DeployTone = cliValidateFailed ? 'err' : localErrors > 0 || localWarnings > 0 ? 'warn' : 'ok';
	const planStale = planEditor?.changed || isPlanStale(host.enginePlanReport?.sourceRevision, host.sourceRevision);

	const checkTones = [workspaceTone, engineTone, stateTone, targetsTone, checksTone];
	const blocked = checkTones.filter(tone => tone === 'err').length;
	const targetNames = [...new Set((targetSummary?.destinations ?? []).map(dest => dest.targetName).filter(Boolean))].join(', ');
	const problemCount = localErrors || localWarnings;
	const planReport = host.enginePlanReport;
	const editTarget = planEditor && planReport?.status === 'planned' && !planReport.errored &&
		planReport.sourceRevision === host.sourceRevision && !host.planning
		? planEditTargets(planEditor.resources) : undefined;

	return <section className="issues-panel deploy-panel" aria-busy={hostBusy}>
		<div className="deploy-header">
			<h2>Deploy</h2>
			<span className={`deploy-status-pill is-${preflight.tone}`}>
				<StatusIcon tone={preflight.tone} />
				<span>{preflight.label}</span>
			</span>
		</div>
		<p className="field-help">{deployIntro(host.availableEngine, installed, engineChoice)}</p>
		{deployBlockedByLinkedRepo && (
			<div className="deploy-callout is-warn" role="status">
				<AlertTriangle size={14} aria-hidden="true" />
				<span><strong>This is a linked repository.</strong> Copy the architecture into your project to deploy, destroy or download providers.</span>
			</div>
		)}
		{!host.availableEngine && (
			<div className="deploy-callout is-err" role="status">
				<XCircle size={14} aria-hidden="true" />
				{chosenMissing
					? <span><strong>{engineLabel(engineChoice as 'openTofu' | 'terraform')} was not found.</strong> Install it and add it to your PATH, or pick another engine below.</span>
					: <span><strong>OpenTofu or Terraform was not found.</strong> Install one of them and add it to your PATH, then open this architecture again.</span>}
			</div>
		)}
		{((host.onSetEngineChoice && (installed.length > 0 || engineChoice !== 'auto')) || (selectableVarFiles.length > 0 && host.onSelectVarFile)) && <div className="deploy-settings">
			{selectableVarFiles.length > 0 && host.onSelectVarFile && (
				<label className="deploy-varfile-picker">
					<span>Environment</span>
					<select
						aria-label="Environment"
						value={host.selectedVarFile ?? ''}
						disabled={hostBusy}
						onChange={event => host.onSelectVarFile?.(event.target.value || undefined)}
					>
						<option value="">No environment</option>
						{selectableVarFiles.map(file => <option key={file} value={file}>{environmentName(file)}</option>)}
					</select>
				</label>
			)}
			{host.onSetEngineChoice && (installed.length > 0 || engineChoice !== 'auto') && (
				<label className="deploy-varfile-picker">
					<span>Engine</span>
					<select
						aria-label="Engine"
						value={engineChoice}
						disabled={hostBusy}
						title="Which program plans and deploys this architecture. Automatic follows the lock file, and uses OpenTofu when there is none. After switching you may need to download the providers again."
						onChange={event => host.onSetEngineChoice?.(event.target.value as DeployEngineChoice)}
					>
						<option value="auto">Automatic</option>
						<option value="openTofu">OpenTofu{installed.includes('openTofu') ? '' : ' (not installed)'}</option>
						<option value="terraform">Terraform{installed.includes('terraform') ? '' : ' (not installed)'}</option>
					</select>
				</label>
			)}
		</div>}
		{autoVarFiles.length > 0 && (
			<p className="field-help deploy-auto-files">Values are also read from <code>{autoVarFiles.join(', ')}</code></p>
		)}
		{host.availableEngine && <div className="deploy-actions-stack">
			{host.onDeploy && <button type="button" className="primary-button deploy-main-action" disabled={deployDisabled} title={!host.hasWorkspace ? 'Open this architecture in a CloudForge project to deploy it' : deployBlockedByLinkedRepo ? 'Copy this architecture into your project to deploy it' : stateBlocked ? 'Fix the state problem below before you deploy' : cliValidateFailed ? 'Fix the validation errors before you deploy' : 'Plans with the linked account. You review and confirm before anything changes'} onClick={host.onDeploy}><Rocket size={15} aria-hidden="true" /><span>Deploy…</span></button>}
			<div className="deploy-secondary-actions">
				{host.onRunEnginePlan && <button type="button" className="quiet-button" aria-busy={host.planning || undefined} disabled={hostBusy || !host.hasWorkspace} title={host.hasWorkspace ? 'Shows what would change, without signing in to the cloud. Nothing is deployed' : 'Open this architecture in a CloudForge project to preview it'} onClick={host.onRunEnginePlan}><FileDiff size={14} aria-hidden="true" /><span>{host.planning ? 'Planning…' : 'Preview changes'}</span></button>}
				{host.onRunEngineInit && <button type="button" className="quiet-button" aria-busy={host.initializingProviders || undefined} disabled={hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo} title={deployBlockedByLinkedRepo ? 'Copy this architecture into your project to download its providers' : 'Downloads the providers this architecture needs. Asks first'} onClick={host.onRunEngineInit}><CloudDownload size={14} aria-hidden="true" /><span>{host.initializingProviders ? 'Downloading…' : 'Get providers'}</span></button>}
				{host.onDestroy && <button type="button" className="quiet-button deploy-danger-button" disabled={hostBusy || !host.hasWorkspace || deployBlockedByLinkedRepo || stateBlocked} title={deployBlockedByLinkedRepo ? 'Copy this architecture into your project to destroy it' : stateBlocked ? 'Fix the state problem below before you destroy' : 'Plans the removal of everything this architecture deployed. You review and confirm first'} onClick={host.onDestroy}><Trash2 size={14} aria-hidden="true" /><span>Destroy…</span></button>}
			</div>
			{deployment && onOpenDeploymentCentre && <button type="button" className="deploy-current-run" title="Open the latest deploy or destroy of this window" onClick={onOpenDeploymentCentre}><Activity size={14} aria-hidden="true" /><span>{deployment.destroy ? 'Latest destroy' : 'Latest deployment'}</span><strong>{stageNames[deployment.stage]}</strong><ChevronRight size={14} aria-hidden="true" /></button>}
		</div>}
		<details className="workspace-readiness-card" open>
			<summary><span className="deploy-card-title">Before you deploy</span><span className={`deploy-status-text${blocked ? ' is-err' : ''}`}>{blocked ? `${blocked} to fix` : `${checkTones.length} checked`}</span></summary>
			<div className="workspace-readiness-body">
				<ul className="deploy-check-list">
					<CheckRow tone={workspaceTone} label="Project">{deployBlockedByLinkedRepo ? 'Linked repository. Copy it into your project' : host.hasWorkspace ? (effectiveWorkspace ? <>In this project, environment <strong>{effectiveWorkspace}</strong></> : 'In this project') : 'Not part of a project yet'}</CheckRow>
					<CheckRow tone={engineTone} label="Engine">{engineStatus(host.availableEngine, engineChoice)}</CheckRow>
					<CheckRow tone={targetsTone} label="Cloud account">{targetSummary ? <>{targetStatusLabel(targetSummary.status)}{targetSummary.status === 'verified' && targetNames ? <>: <strong>{targetNames}</strong></> : ''}{targetUnresolved && targetSummary.blockers.length ? `. ${targetSummary.blockers.length} ${targetSummary.blockers.length === 1 ? 'problem' : 'problems'} below` : ''}</> : 'Checked when you plan'}</CheckRow>
					<CheckRow tone={stateTone} label="State">{stateSummary ? <>{stateStatusLabel(stateSummary)}<code><Breakable text={stateSummary.stateLabel} /></code></> : 'Checked when you plan'}</CheckRow>
					<CheckRow tone={checksTone} label="Validation">{cliValidateFailed ? `${engineLabel(host.engineReport!.engine)} found errors` : localErrors > 0 ? `${localErrors} ${localErrors === 1 ? 'error' : 'errors'} found` : localWarnings > 0 ? `${localWarnings} ${localWarnings === 1 ? 'warning' : 'warnings'}` : 'No problems found'}{onShowIssues && (cliValidateFailed || problemCount > 0) && <button type="button" className="deploy-text-link" onClick={onShowIssues}>Show issues</button>}</CheckRow>
				</ul>
				{stateSummary && stateSummary.blockers.length > 0 && (
					<ul className="deploy-problem-list">
						{stateSummary.blockers.map((blocker, idx) => <Problem key={`${blocker.code}-${idx}`} message={blocker.message} where={blocker.code} />)}
					</ul>
				)}
			</div>
		</details>
		{targetSummary && (targetSummary.destinations.length > 0 || targetSummary.blockers.length > 0) && (
			<details className="workspace-readiness-card" open={targetUnresolved}>
				<summary><span className="deploy-card-title">Where it deploys</span><span className={`deploy-status-text${targetUnresolved ? ' is-err' : ''}`}>{targetStatusLabel(targetSummary.status)}</span></summary>
				<div className="workspace-readiness-body">
					{targetSummary.blockers.length > 0 && (
						<ul className="deploy-problem-list">
							{targetSummary.blockers.map((blocker, idx) => {
								const cloud = cloudProviderOf(blocker.provider);
								const linkRelated = blocker.code === 'missingLink' || blocker.code === 'targetMismatch' || blocker.code === 'linkStoreUnavailable' || blocker.code === 'identityInputConflict';
								return (
									<Problem key={`${blocker.code}-${idx}`} message={blocker.message} where={blocker.sourceFile ? blocker.sourceFile + (blocker.sourceLine ? ':' + blocker.sourceLine : '') : blocker.code}>
										{((blocker.sourceFile && host.onOpenSourceFile) || ((cloud || linkRelated) && host.onOpenCloudAccounts)) && <span className="deploy-target-actions">
											{blocker.sourceFile && host.onOpenSourceFile && <button type="button" className="quiet-button" onClick={() => host.onOpenSourceFile?.(blocker.sourceFile!, blocker.sourceLine)}>Open file</button>}
											{(cloud || linkRelated) && host.onOpenCloudAccounts && <button type="button" className="quiet-button" onClick={() => host.onOpenCloudAccounts?.(cloud)}>Cloud accounts</button>}
										</span>}
									</Problem>
								);
							})}
						</ul>
					)}
					{targetSummary.destinations.length > 0 && (
						<ul className="deploy-target-list">
							{targetSummary.destinations.map((dest, idx) => {
								const label = (dest.providerType ?? dest.provider) + (dest.alias ? '.' + dest.alias : '');
								const details = [
									dest.targetName,
									dest.directoryOrRole,
									dest.locations.length ? dest.locations.join(', ') : undefined,
									dest.operationCount !== undefined ? `${dest.operationCount} ${dest.operationCount === 1 ? 'change' : 'changes'}` : undefined,
								].filter(Boolean).join(' · ');
								const cloud = cloudProviderOf(dest.providerType ?? dest.provider);
								return (
									<li key={`${label}-${idx}`} className="deploy-target">
										<span className="deploy-target-name"><code><Breakable text={label} /></code><span className={`deploy-status-text ${dest.status === 'unresolved' ? 'is-err' : 'is-ok'}`}>{targetStatusLabel(dest.status)}</span></span>
										{details && <span className="deploy-target-detail">{details}</span>}
										{/* A blocker above already offers the same buttons. */}
										{!(dest.status === 'unresolved' && targetSummary.blockers.length > 0) && ((dest.sourceFile && host.onOpenSourceFile) || (cloud && host.onOpenCloudAccounts)) && <span className="deploy-target-actions">
											{dest.sourceFile && host.onOpenSourceFile && <button type="button" className="quiet-button" onClick={() => host.onOpenSourceFile?.(dest.sourceFile!, dest.sourceLine)}>Open file</button>}
											{cloud && host.onOpenCloudAccounts && <button type="button" className="quiet-button" onClick={() => host.onOpenCloudAccounts?.(cloud)}>Cloud accounts</button>}
										</span>}
									</li>
								);
							})}
						</ul>
					)}
				</div>
			</details>
		)}
		{host.availableEngine && host.hasWorkspace && !deployBlockedByLinkedRepo && cloudChanges}
		{planReport && (
			<details className="workspace-readiness-card" open>
				<summary>
					<span className="deploy-card-title">Preview of changes</span>
					<span className={planReport.status !== 'planned' ? 'deploy-status-text is-err' : planStale ? 'deploy-status-text is-warn' : 'deploy-status-text'}>
						{planReport.status !== 'planned' ? 'Failed' : planStale ? 'Out of date' : planReport.summary.total === 0 ? planSummaryLabel(planReport.summary) : `${planReport.summary.total} ${planReport.summary.total === 1 ? 'change' : 'changes'}`}
					</span>
				</summary>
				<div className="workspace-readiness-body">
					{planStale && (
						<div className="deploy-callout is-warn" role="status">
							<AlertTriangle size={14} aria-hidden="true" />
							<span>This preview is out of date. You can keep editing. Save your changes and run Preview changes again.</span>
						</div>
					)}
					{planReport.status === 'planned' && planReport.summary.total > 0 && (
						<div className="deploy-plan-chips" aria-label="Planned resource changes">
							{([['create', planReport.summary.create], ['update', planReport.summary.update], ['replace', planReport.summary.replace], ['delete', planReport.summary.delete], ['import', planReport.summary.import ?? 0]] as const).filter(([, count]) => count > 0).map(([action, count]) =>
								<span key={action} className={`deploy-plan-chip is-${action}`}><strong>{count}</strong> to {planActionLabel(action).toLowerCase()}</span>)}
						</div>
					)}
					<p className="field-help">
						{planReport.status === 'planned'
							? planReport.summary.total === 0 && planReport.outputChanges.length === 0
								? 'The saved files match the state. Changes made in the cloud are not part of a preview.'
								: 'Compares your saved files with the state, without signing in to the cloud. Nothing is deployed.'
							: 'The plan stopped with these errors:'}
					</p>
					{planEditor && <div className="issues-host-actions">
						<p className="field-help">Edit the original settings, then preview again. Undo restores design edits. It cannot reverse a deployment.</p>
						{planEditor.history && <button type="button" className="quiet-button" onClick={planEditor.history}>Review edit history</button>}
					</div>}
					{planReport.diagnostics.length > 0 && (
						<ul className="deploy-problem-list">
							{planReport.diagnostics.map((diag, idx) => <Problem key={idx} message={diag.summary} where={diag.filename ? diag.filename + (diag.line ? ':' + diag.line : '') : undefined} />)}
						</ul>
					)}
					{onShowChanges && !!planReport.planned?.length && <div className="issues-host-actions"><button type="button" className="quiet-button" title="Shows the old and new value of every setting, resource by resource, in the Technical view" onClick={onShowChanges}><GitCompareArrows size={14}/><span>See old and new values</span></button></div>}
					{(planReport.resourceChanges.length > 0 || planReport.outputChanges.length > 0) && (
						<ul className="deploy-change-list">
							{sortPlanChanges(planReport.resourceChanges).map(rc => {
								const target = editTarget?.(rc);
								const source = target && planEditor?.source(target.id);
								return (
									<li key={rc.address} className={`is-${rc.actionKind}`}>
										<span className="deploy-change-action">{planActionLabel(rc.actionKind)}</span>
										<span className="deploy-change-text">
											<code><Breakable text={rc.address} /></code>
											{rc.actionKind !== 'create' && rc.changedAttributePaths.length > 0 && <small>Changes {rc.changedAttributePaths.slice(0, 4).join(', ')}{rc.changedAttributePaths.length > 4 ? ` and ${rc.changedAttributePaths.length - 4} more` : ''}</small>}
											{target && <span className="deploy-target-actions">
												<button type="button" className="quiet-button" aria-label={target.label + ' for ' + rc.address}
													onClick={() => planEditor?.open(target.id)}>{target.label}</button>
												{source && <button type="button" className="quiet-button" aria-label={'Edit Terraform for ' + rc.address}
													onClick={source}>Edit Terraform</button>}
											</span>}
											{rc.hasSensitiveAttributes && <small>Has secret values, which are not shown</small>}
										</span>
									</li>
								);
							})}
							{planReport.outputChanges.map(oc => (
								<li key={'output.' + oc.name}>
									<span className="deploy-change-action">Output</span>
									<span className="deploy-change-text"><code><Breakable text={oc.name} /></code>{oc.sensitive && <small>Secret value, not shown</small>}</span>
								</li>
							))}
						</ul>
					)}
					<p className="field-help deploy-fine-print">{engineLabel(planReport.engine)} {planReport.engineVersion}, took {secondsText(planReport.durationMs)}</p>
				</div>
			</details>
		)}
		{(host.dependencyReport || host.exportAuditReport || host.offlineMirrorReadiness) && (
			<details className="workspace-readiness-card">
				<summary><span className="deploy-card-title">Providers and export</span><span className="deploy-status-text">{host.exportAuditReport ? (host.exportAuditReport.reproducible ? 'Ready to export' : 'Needs attention') : host.offlineMirrorReadiness ? (host.offlineMirrorReadiness.isReady ? 'Works offline' : 'Not ready for offline') : host.dependencyReport ? lockFileText(host.dependencyReport.lockState) : ''}</span></summary>
				<div className="workspace-readiness-body">
					{host.dependencyReport && (
						<div className="readiness-group">
							<h3>Providers</h3>
							<p className="field-help">{lockFileText(host.dependencyReport.lockState)}</p>
							{host.dependencyReport.providers.length > 0 && (
								<ul className="readiness-list">
									{host.dependencyReport.providers.map(provider => (
										<li key={provider.display}>
											<code><Breakable text={provider.display} /></code>
											<span>{provider.lockedVersion ? provider.lockedVersion : provider.status}</span>
										</li>
									))}
								</ul>
							)}
						</div>
					)}
					{host.exportAuditReport && (
						<div className="readiness-group">
							<h3>Export</h3>
							<p className="field-help">{host.exportAuditReport.reproducible ? 'Another computer gets the same providers and modules from an export.' : 'An export may not give the same result on another computer yet.'}</p>
							{host.exportAuditReport.unresolvedReasonKinds.length > 0 && (
								<p className="field-help">Still open: {host.exportAuditReport.unresolvedReasonKinds.join(', ')}</p>
							)}
						</div>
					)}
					{host.offlineMirrorReadiness && (
						<div className="readiness-group">
							<h3>Offline use</h3>
							<p className="field-help">
								{host.offlineMirrorReadiness.isReady ? 'Every provider is stored on this computer.' : `${host.offlineMirrorReadiness.ready.length} stored on this computer, ${host.offlineMirrorReadiness.missing.length} missing.`}
								{host.offlineMirrorReadiness.corrupted.length > 0 ? ` ${host.offlineMirrorReadiness.corrupted.length} damaged.` : ''}
							</p>
							{host.availableEngine && host.onRunEngineInitOffline && host.offlineMirrorReadiness.isReady && (
								<div className="deploy-secondary-actions">
									<button type="button" className="quiet-button" aria-busy={host.initializingOffline || undefined} disabled={host.validating || host.planning || host.initializingOffline || !host.hasWorkspace} title="Sets up the architecture with only the providers stored on this computer" onClick={host.onRunEngineInitOffline}>
										<HardDriveDownload size={14} />
										<span>{host.initializingOffline ? 'Setting up…' : 'Set up offline'}</span>
									</button>
								</div>
							)}
							{host.engineInitReport && (
								<p className="field-help">{engineLabel(host.engineInitReport.engine)} {host.engineInitReport.engineVersion}, took {secondsText(host.engineInitReport.durationMs)}. {host.engineInitReport.summary}</p>
							)}
						</div>
					)}
					{(host.onUpgradeProvider || host.onExportPortableBundle) && (
						<div className="deploy-secondary-actions">
							{host.onUpgradeProvider && (host.dependencyReport?.providers.length ?? 0) > 0 && (
								<button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title="Shows what a newer provider version changes before you switch to it" onClick={host.onUpgradeProvider}>
									<ArrowUpCircle size={14} />
									<span>Upgrade provider…</span>
								</button>
							)}
							{host.onExportPortableBundle && (
								<button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title="Saves the Terraform files or the whole project as a ZIP or folder, without secrets" onClick={host.onExportPortableBundle}>
									<Package size={14} />
									<span>Export…</span>
								</button>
							)}
						</div>
					)}
				</div>
			</details>
		)}
	</section>;
}
