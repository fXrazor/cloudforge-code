/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo } from 'react';
import { CircleCheck, TriangleAlert, CircleAlert, ChevronRight, ShieldCheck, Terminal, FileCode2, Crosshair, RotateCw, Sparkles } from 'lucide-react';
import type { Architecture } from './model.ts';
import { isStaleDiagnostic, type Diagnostic, type DiagnosticFix } from './diagnostics.ts';
import type { GuidanceAction, NextStepGuidance } from './nextStepGuidance.ts';
import { NextStepGuidanceCard } from './NextStepGuidanceCard.tsx';
import { Breakable } from './Breakable.tsx';
import { engineLabel, secondsText } from './deployCopy.ts';
import { fieldLabel } from './fieldLabel.ts';
import { ID_IN_NAME_FIELD } from './referenceRepairs.ts';
import type { HostDeployStateSummary, HostDeployTargetSummary, HostDependencyReport, HostEngineInitOfflineReport, HostEnginePlanReport, HostEngineValidateReport, HostExportAuditReport, HostOfflineMirrorReadiness, HostValidationRun } from './webviewBridge.ts';
import { resourceTitle } from './resourceNaming.ts';

export type IssueSeverityFilter = 'all' | 'error' | 'warning';

export interface IssuesHostContext {
	readonly isHosted: boolean;
	readonly hasWorkspace?: boolean;
	readonly sourceRevision?: string;
	readonly validationRun?: HostValidationRun | null;
	readonly engineReport?: HostEngineValidateReport | null;
	readonly enginePlanReport?: HostEnginePlanReport | null;
	readonly dependencyReport?: HostDependencyReport | null;
	readonly exportAuditReport?: HostExportAuditReport | null;
	readonly offlineMirrorReadiness?: HostOfflineMirrorReadiness | null;
	readonly engineInitReport?: HostEngineInitOfflineReport | null;
	readonly availableEngine?: 'openTofu' | 'terraform';
	/** Every engine detectEngines reported as available, including the one this plan uses. */
	readonly installedEngines?: readonly ('openTofu' | 'terraform')[];
	/** Engine picked for this architecture (Deploy tab); `auto` lets the service choose from the lock file. */
	readonly engineChoice?: 'auto' | 'openTofu' | 'terraform';
	readonly onSetEngineChoice?: (choice: 'auto' | 'openTofu' | 'terraform') => void;
	readonly validating?: boolean;
	readonly planning?: boolean;
	readonly initializingOffline?: boolean;
	readonly initializingProviders?: boolean;
	readonly isLinkedRepository?: boolean;
	readonly varFiles?: readonly string[];
	readonly autoVarFiles?: readonly string[];
	readonly selectedVarFile?: string;
	readonly deployEnvironment?: string;
	readonly deployTargetSummary?: HostDeployTargetSummary;
	readonly deployStateSummary?: HostDeployStateSummary;
	readonly onSelectVarFile?: (varFile: string | undefined) => void;
	readonly onOpenSourceFile?: (fileName: string, line?: number) => void;
	readonly onOpenCloudAccounts?: (provider?: 'azure' | 'aws' | 'google') => void;
	readonly onRunValidation?: () => void;
	readonly onRunEngineValidate?: () => void;
	/** Opens a diagnostic's reported Terraform file and line in the editor. */
	readonly onOpenLocation?: (finding: Diagnostic) => void;
	readonly onRunEnginePlan?: () => void;
	readonly onRunEngineInit?: () => void;
	readonly onRunEngineInitOffline?: () => void;
	readonly onFormatArchitecture?: () => void;
	readonly onExportPortableBundle?: () => void;
	readonly onUpgradeProvider?: () => void;
	/** Starts the guarded deploy: a real plan, then a native confirmation naming the account. */
	readonly onDeploy?: () => void;
	/** Starts the guarded destroy, confirmed the same way. */
	readonly onDestroy?: () => void;
	/** Local deterministic check counts (Studio findings), for deploy pre-flight. */
	readonly localErrors?: number;
	readonly localWarnings?: number;
}

const sourceBadgeLabel: Record<NonNullable<Diagnostic['source']>, string> = {
	cli: 'Engine check',
	validation: 'Project check',
	graph: 'Files',
	local: 'Design',
};

/** The inspector owns the sole vertical scroll area; every issue opens its source field. */
export function IssuesPanel({ architecture, findings, onReveal, onFix, host, guidance, onGuidanceAction, severityFilter = 'all', onSeverityFilterChange }: {
	architecture: Architecture;
	findings: Diagnostic[];
	onReveal: (finding: Diagnostic) => void;
	/** Applies the one-click fix of a finding that has one. */
	onFix?: (finding: Diagnostic, fix?: DiagnosticFix) => void;
	host?: IssuesHostContext;
	guidance?: NextStepGuidance;
	onGuidanceAction?: (action: GuidanceAction) => void;
	severityFilter?: IssueSeverityFilter;
	onSeverityFilterChange?: (filter: IssueSeverityFilter) => void;
}) {
	const resourceNameById = useMemo(
		() => new Map(architecture.resources.map(resource => [resource.id, resourceTitle(resource, architecture)])),
		[architecture.resources]
	);
	const grouped = useMemo(() => {
		const errors: Diagnostic[] = [];
		const warnings: Diagnostic[] = [];
		for (const item of findings) {
			if (item.severity === 'error') { errors.push(item); }
			else if (item.severity === 'warning') { warnings.push(item); }
		}
		return {
			errors,
			warnings,
			groups: [
				{ severity: 'error' as const, label: 'Errors', items: errors },
				{ severity: 'warning' as const, label: 'Warnings', items: warnings },
			],
		};
	}, [findings]);
	const visibleGroups = grouped.groups.filter(group => severityFilter === 'all' || group.severity === severityFilter);
	const visibleCount = visibleGroups.reduce((sum, group) => sum + group.items.length, 0);
	const hostBusy = !!(host?.validating || host?.planning || host?.initializingOffline);
	const engineName = host?.availableEngine ? engineLabel(host.availableEngine) : undefined;
	const older = (revision?: string) => revision && host?.sourceRevision && revision !== host.sourceRevision ? ' The files have changed since then, so check again.' : '';
	const summary = host?.engineReport
		? `${engineLabel(host.engineReport.engine)} ${host.engineReport.engineVersion} checked the files and ${host.engineReport.valid ? 'found no errors' : 'found problems'}. It took ${secondsText(host.engineReport.durationMs)}.${older(host.engineReport.sourceRevision)}`
		: host?.validationRun
			? `The project check ended: ${host.validationRun.outcome.replaceAll('_', ' ')} (${host.validationRun.coverage.replaceAll('_', ' ')} coverage).${older(host.validationRun.capturedRevision)}`
			: undefined;
	return <section className="issues-panel validation-panel"><h2>Issues</h2>{(host?.engineReport || host?.validationRun) && <p className="field-help">{summary}</p>}
		{host?.isHosted && <div className="issues-host-actions">
			{host.availableEngine && host.onRunEngineValidate && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title={host.hasWorkspace ? `${engineName} checks the saved files against the providers. Nothing is deployed` : 'Open this architecture in a CloudForge project to check it'} onClick={host.onRunEngineValidate}><Terminal size={14} aria-hidden="true" /><span>Check with {engineName}</span></button>}
			{host.onRunValidation && <button type="button" className="quiet-button" aria-busy={host.validating || undefined} disabled={hostBusy || !host.hasWorkspace} title={host.hasWorkspace ? 'CloudForge checks the saved files of this project' : 'Open this architecture in a CloudForge project to check it'} onClick={host.onRunValidation}><ShieldCheck size={14} aria-hidden="true" /><span>{host.validating ? 'Checking…' : 'Check project'}</span></button>}
			{host.availableEngine && host.onFormatArchitecture && <button type="button" className="quiet-button" disabled={hostBusy || !host.hasWorkspace} title={host.hasWorkspace ? 'Tidies the spacing and alignment of the .tf files' : 'Open this architecture in a CloudForge project to format its files'} onClick={host.onFormatArchitecture}><Sparkles size={14} aria-hidden="true" /><span>Format</span></button>}
		</div>}
		{guidance && <NextStepGuidanceCard guidance={guidance} onAction={onGuidanceAction} />}
		{onSeverityFilterChange && (
			<div className="issues-severity-tabs" role="tablist" aria-label="Filter issues by severity">
				<button type="button" role="tab" aria-selected={severityFilter === 'all'} className={severityFilter === 'all' ? 'is-active' : undefined} onClick={() => onSeverityFilterChange('all')}>
					All <span>{findings.length}</span>
				</button>
				<button type="button" role="tab" aria-selected={severityFilter === 'error'} className={'is-error-tab' + (severityFilter === 'error' ? ' is-active' : '')} onClick={() => onSeverityFilterChange('error')}>
					<CircleAlert size={12} aria-hidden="true" /> Errors <span>{grouped.errors.length}</span>
				</button>
				<button type="button" role="tab" aria-selected={severityFilter === 'warning'} className={'is-warning-tab' + (severityFilter === 'warning' ? ' is-active' : '')} onClick={() => onSeverityFilterChange('warning')}>
					<TriangleAlert size={12} aria-hidden="true" /> Warnings <span>{grouped.warnings.length}</span>
				</button>
			</div>
		)}
		{!visibleCount && <p className="issues-clear"><CircleCheck size={16}/>{severityFilter === 'error' ? 'No errors found.' : severityFilter === 'warning' ? 'No warnings found.' : host?.engineReport?.valid && !older(host.engineReport.sourceRevision) ? `No problems in the design, and ${engineLabel(host.engineReport.engine)} accepts the files.` : 'No problems found so far.'}</p>}
		{visibleGroups.map(group=>group.items.length?<div key={group.severity} className={'issues-group is-' + group.severity}><h3>{group.severity === 'error' ? <CircleAlert size={13} aria-hidden="true" /> : <TriangleAlert size={13} aria-hidden="true" />} {group.label} <span>{group.items.length}</span></h3>{byResource(group.items, resourceNameById).map(bucket=><div key={bucket.resourceId || 'architecture'} className="issues-resource" role="group" aria-label={bucket.name + ': ' + bucket.items.length + ' ' + (group.severity === 'error' ? 'error' : 'warning') + (bucket.items.length === 1 ? '' : 's')}><h4 title={bucket.name}><span><Breakable text={bucket.name}/></span><span className="issues-resource-count">{bucket.items.length}</span></h4>{bucket.items.map(item=><IssueEntry key={item.id} item={item} architecture={architecture} resourceNameById={resourceNameById} hostBusy={hostBusy} onReveal={onReveal} onFix={onFix} host={host}/>)}</div>)}</div>:null)}
	</section>;
}

/** Issues under one resource heading each, so every problem with a resource is read and fixed together. */
function byResource(items: readonly Diagnostic[], resourceNameById: ReadonlyMap<string, string>): { resourceId: string; name: string; items: Diagnostic[] }[] {
	const buckets = new Map<string, { resourceId: string; name: string; items: Diagnostic[] }>();
	for (const item of items) {
		const resourceId = item.targets?.[0]?.resourceId ?? item.resourceId ?? '';
		const name = resourceId ? resourceNameById.get(resourceId) ?? 'Missing resource' : 'Architecture';
		const bucket = buckets.get(resourceId) ?? { resourceId, name, items: [] };
		bucket.items.push(item);
		buckets.set(resourceId, bucket);
	}
	return [...buckets.values()].sort((a, b) => (a.resourceId ? 1 : 0) - (b.resourceId ? 1 : 0) || a.name.localeCompare(b.name));
}

/**
 * One diagnostic: the card reveals its (first) target; extra actions jump to each target of a
 * multi-resource finding, open the reported source line, or re-run the check when it is stale.
 */
function IssueEntry({item,architecture,resourceNameById,hostBusy,onReveal,onFix,host}:{onFix?:(finding:Diagnostic,fix?:DiagnosticFix)=>void;item:Diagnostic;architecture:Architecture;resourceNameById:ReadonlyMap<string,string>;hostBusy:boolean;onReveal:(finding:Diagnostic)=>void;host?:IssuesHostContext}) {
	const name=(id:string)=>resourceNameById.get(id);
	const stale=isStaleDiagnostic(item,architecture,host?.sourceRevision);
	const rerun=item.source==='cli'?host?.onRunEngineValidate:item.source==='validation'?host?.onRunValidation:undefined;
	const fixable=!!onFix&&item.code===ID_IN_NAME_FIELD;
	const fixes=onFix&&item.fixes||[];
	const targets=item.targets&&item.targets.length>1?item.targets:[];
	// The resource is the heading above; the card names the field the issue is about.
	const field=item.path?fieldLabel(item.path.split('.').at(-1)??item.path):undefined;
	const title=targets.length?targets.map(target=>name(target.resourceId)??'Missing resource').join(' and '):field??(item.resourceId?'Resource':'Architecture');
	const location=item.location?item.location.fileName+(item.location.line?':'+item.location.line:''):undefined;
	return <div className={'issue-entry is-'+item.severity+(stale?' stale':'')}>
		<button className={'issue-card '+item.severity} onClick={()=>onReveal(item)} aria-describedby={stale?item.id+'-stale':undefined}>{item.severity==='error'?<CircleAlert size={15}/>:<TriangleAlert size={15}/>}<span><strong>{title}</strong><span>{(field&&item.message===item.path+': Required value'?'A value is required':item.message).replace(/^Error:\s*(\w)/,(_,first:string)=>first.toUpperCase())}</span>{item.remediation && <small>{item.remediation}</small>}{((item.path?.includes('.')&&!targets.length)||(item.source&&item.source!=='local')||stale)&&<span className="issue-meta">{stale&&<em className="issue-source-tag issue-stale-tag" id={item.id+'-stale'}>Out of date</em>}{item.source&&item.source!=='local'&&<em className="issue-source-tag">{item.source==='cli'&&host?.engineReport?engineLabel(host.engineReport.engine)+' check':sourceBadgeLabel[item.source]}</em>}{item.path?.includes('.')&&!targets.length&&<code><Breakable text={item.path}/></code>}</span>}</span><ChevronRight size={14}/></button>
		{(fixable||fixes.length>0||targets.length>0||(location&&host?.onOpenLocation&&!stale)||(stale&&rerun))&&<div className="issue-actions">
			{fixable&&<button type="button" className="quiet-button" onClick={()=>onFix(item)}><Sparkles size={13}/><span>Use the name</span></button>}
			{fixes.map(fix=><button type="button" className="quiet-button" key={fix.label} onClick={()=>onFix?.(item,fix)}><Sparkles size={13}/><span>{fix.label}</span></button>)}
			{targets.map(target=><button type="button" className="quiet-button" key={target.resourceId} disabled={!name(target.resourceId)} onClick={()=>onReveal({...item,resourceId:target.resourceId,path:target.path,targets:undefined})}><Crosshair size={13}/><span>{name(target.resourceId)??'Missing resource'}{target.path?' · '+target.path:''}</span></button>)}
			{location&&host?.onOpenLocation&&!stale&&<button type="button" className="quiet-button" onClick={()=>host.onOpenLocation?.(item)}><FileCode2 size={13}/><span>Open {location}</span></button>}
			{stale&&rerun&&<button type="button" className="quiet-button" disabled={hostBusy} onClick={rerun}><RotateCw size={13}/><span>Check again</span></button>}
		</div>}
	</div>;
}

export function focusResourceField(root:ParentNode|null,path?:string) {
	if(!root||!path){return;}
	const element=root.querySelector<HTMLElement>('[data-field-path="'+CSS.escape(path)+'"]')??root.querySelector<HTMLElement>('[data-block-type="'+CSS.escape(path.split('.')[0])+'"]');
	if(!element){return;}
	for(let ancestor:HTMLElement|null=element;ancestor;ancestor=ancestor.parentElement){if(ancestor instanceof HTMLDetailsElement){ancestor.open=true;}}
	element.scrollIntoView({block:'center',behavior:'auto'});
	(element.querySelector<HTMLElement>('input,select,textarea,button')??element).focus({preventScroll:true});
	// A short outline shows which field the issue is about; the dot after its label stays until the issue is fixed.
	element.classList.remove('is-issue-target');
	void element.offsetWidth;
	element.classList.add('is-issue-target');
	window.setTimeout(()=>element.classList.remove('is-issue-target'),2400);
}
