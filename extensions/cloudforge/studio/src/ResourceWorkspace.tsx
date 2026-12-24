import { schemaKey } from './liveSchema.ts';
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { ExistingCloudProps } from './ExistingCloudResourcePicker.tsx';
import { endpointElementId, type DesignEndpoint } from './connectionEndpoints.ts';
import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowLeft, Code2, PanelRight, Variable, X, SlidersHorizontal, CircleCheck, TriangleAlert, Layers, ChevronRight, CircleHelp, FileCode2 } from 'lucide-react';
import type { Action, Architecture, Resource } from './model.ts';
import { providerNames, resourceDefinition } from './fixture.ts';
import { ResourceFields, type AwsAzOfferingsProps, type AwsEksOfferingsProps, type AwsInstanceTypeOfferingsProps, type AwsRdsOfferingsProps, type AzureAksOfferingsProps, type AzureDiskOfferingsProps, type AzurePostgresOfferingsProps, type AzureStorageOfferingsProps, type AzureVmImageOfferingsProps, type AzureVmOfferingsProps, type GcpGkeOfferingsProps, type GcpMachineTypeOfferingsProps, type GcpSqlOfferingsProps, type GcpZoneOfferingsProps, type LiveInventoryOfferingsProps, type ResourceModuleInspectionProps } from './ResourceFields.tsx';
import { FullFormContext } from './FieldEditorDialog.tsx';
import { CodePanel } from './CodePanel.tsx';
import { VariablePanel } from './VariablePanel.tsx';
import type { Diagnostic } from './diagnostics.ts';
import { visualParentId } from './resourceHierarchy.ts';
import { RelationshipContext } from './RelationshipContext.tsx';
import { focusResourceField } from './IssuesPanel.tsx';
import { PaneResizeHandle } from './PaneResizeHandle.tsx';
import type { LiveSchemaMap } from './liveSchema.ts';
import type { HostCloudRegionsPayload } from './webviewBridge.ts';
import type { RevealCode } from './CodeEditor.tsx';
import type { ResourceDraft, SchemaPreview } from './resourceDraft.ts';
import type { GuidanceAction, NextStepGuidance } from './nextStepGuidance.ts';
import { NextStepGuidanceCard } from './NextStepGuidanceCard.tsx';
import type { VariableProvenanceSummary } from './variableProvenance.ts';
import { resourceTitle } from './resourceNaming.ts';

/** One resource, one form and one architecture; code and context are computed projections. */
export function ResourceWorkspace({ resource, architecture, dispatch, formDispatch, open, onClose, onNavigate, liveSchemas, cloudRegions, azureVmOfferings, azureAksOfferings, azureDiskOfferings, azureVmImageOfferings, awsInstanceTypeOfferings, awsEksOfferings, gcpMachineTypeOfferings, gcpGkeOfferings, azurePostgresOfferings, awsRdsOfferings, gcpSqlOfferings, azureStorageOfferings, awsAzOfferings, gcpZoneOfferings, liveInventoryOfferings, existingCloud, moduleInspection, diagnostics, hasSource, onOpenSource, onSaveFile, schemaPreview, onRequestSchemaPreview, guidance, onGuidanceAction, variableProvenance, onAutoApply, saveFeedback, onOpenTerraform }: {
	resource: Resource; architecture: Architecture; dispatch: Dispatch<Action>; formDispatch: Dispatch<Action>; open: boolean;
	onClose: () => void; onNavigate: (id: string) => void;
	liveSchemas?: LiveSchemaMap; cloudRegions?: Readonly<Partial<Record<'azure' | 'aws' | 'google', HostCloudRegionsPayload>>>; azureVmOfferings?: AzureVmOfferingsProps; azureAksOfferings?: AzureAksOfferingsProps; azureDiskOfferings?: AzureDiskOfferingsProps; azureVmImageOfferings?: AzureVmImageOfferingsProps; awsInstanceTypeOfferings?: AwsInstanceTypeOfferingsProps; awsEksOfferings?: AwsEksOfferingsProps; gcpMachineTypeOfferings?: GcpMachineTypeOfferingsProps; gcpGkeOfferings?: GcpGkeOfferingsProps; azurePostgresOfferings?: AzurePostgresOfferingsProps; awsRdsOfferings?: AwsRdsOfferingsProps; gcpSqlOfferings?: GcpSqlOfferingsProps; azureStorageOfferings?: AzureStorageOfferingsProps; awsAzOfferings?: AwsAzOfferingsProps; gcpZoneOfferings?: GcpZoneOfferingsProps; liveInventoryOfferings?: LiveInventoryOfferingsProps; existingCloud?: ExistingCloudProps; moduleInspection?: ResourceModuleInspectionProps; diagnostics: readonly Diagnostic[]; hasSource?: boolean; onOpenSource?: () => void; onSaveFile?: (fileName: string) => void;
	schemaPreview?: SchemaPreview | null; onRequestSchemaPreview?: (resourceId: string, draft: ResourceDraft) => void;
	guidance?: NextStepGuidance; onGuidanceAction?: (action: GuidanceAction) => void;
	variableProvenance?: VariableProvenanceSummary;
	onAutoApply?: (architecture: Architecture, fileName: string, resourceId?: string) => void;
	saveFeedback?: ReactNode;
	onOpenTerraform?: (fileName: string) => void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const backdropPress = useRef(false);
	const variablesTab = useRef<HTMLButtonElement>(null);
	const [contextTab, setContextTab] = useState('links');
	const [mobileTab, setMobileTab] = useState('parameters');
	const [codeOpen, setCodeOpen] = useState(true);
	const [contextOpen, setContextOpen] = useState(true);
	const [codeWidth, setCodeWidth] = useState(630);
	const [reveal, setReveal] = useState<RevealCode>();
	function configureTerraform(query?: string) { setCodeOpen(true); setMobileTab('code'); setReveal(previous=>({id:(previous?.id??0)+1,query})); }
	useEffect(() => {
		const element = dialog.current;
		if (!open) { if (element?.open) { element.close(); } return; }
		const previous = document.activeElement as HTMLElement | null;
		backdropPress.current = false;
		if (element && !element.open) { element.showModal(); }
		return () => { if (element?.open) { element.close(); } previous?.focus(); };
	}, [open]);
	const metadata = resourceDefinition(resource);
	const incoming = architecture.connections.filter(link => !link.origin && endpointElementId(link.target) === resource.id);
	const outgoing = architecture.connections.filter(link => !link.origin && endpointElementId(link.source) === resource.id);
	const issues = diagnostics.filter(item => item.resourceId === resource.id);
	const errorIssues = issues.filter(item => item.severity === 'error');
	const warningIssues = issues.filter(item => item.severity === 'warning');
	function handleResourceGuidanceAction(action: GuidanceAction) {
		if (action.kind === 'focus-parameters') {
			setMobileTab('parameters');
			requestAnimationFrame(() => focusResourceField(dialog.current?.querySelector('.workspace-parameters') ?? null, action.fieldPath));
			return;
		}
		if (action.kind === 'focus-code') {
			configureTerraform();
			return;
		}
		if (action.kind === 'open-source' && onOpenSource) {
			onOpenSource();
			return;
		}
		onGuidanceAction?.(action);
	}
	const children = architecture.resources.filter(item => visualParentId(item) === resource.id);
	const boundIds = new Set(Object.values(resource.fieldBindings ?? {}).map(binding => binding.variableId));
	function linkedElement(endpoint: DesignEndpoint | string) {
		const id = endpointElementId(endpoint);
		if (!id) { return <span className="field-help">Loose canvas endpoint</span>; }
		const linked = architecture.resources.find(item => item.id === id);
		const drawing = architecture.items.find(item => item.id === id);
		return linked ? <button className="workspace-link" onClick={() => onNavigate(id)}><img src={'./assets/' + resourceDefinition(linked).icon} alt="" /><span><strong>{resourceTitle(linked, architecture)}</strong><small>{resourceDefinition(linked).label}</small></span><ChevronRight size={14} /></button> : <div className="workspace-link"><span>{drawing?.text || 'Drawing'}<small>Visual annotation</small></span></div>;
	}
	function outsideDialog(x: number, y: number) {
		const bounds = dialog.current?.getBoundingClientRect();
		return !!bounds && (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom);
	}
	function showContext(tab: string) { setContextOpen(true); setContextTab(tab); setMobileTab('context'); }
	return <dialog ref={dialog} className={'resource-workspace mobile-tab-' + mobileTab + (!codeOpen ? ' workspace-code-closed' : '') + (!contextOpen ? ' workspace-context-closed' : '')}
		style={{ '--workspace-code-width': codeWidth + 'px' } as CSSProperties}
		onCancel={event => { event.preventDefault(); onClose(); }} aria-labelledby="resource-workspace-title" aria-describedby="resource-workspace-description"
		onPointerDown={event => { backdropPress.current = event.button === 0 && event.target === event.currentTarget && outsideDialog(event.clientX, event.clientY); }}
		onPointerUp={event => { const dismiss = backdropPress.current && event.target === event.currentTarget && outsideDialog(event.clientX, event.clientY); backdropPress.current = false; if (dismiss) { onClose(); } }}
		onPointerCancel={() => { backdropPress.current = false; }}>
		<header className="workspace-header">
			<button type="button" className="quiet-button workspace-back" onClick={onClose}><ArrowLeft size={16} /><span>Back to canvas</span></button>
			<div className="workspace-identity"><img src={'./assets/' + metadata.icon} alt="" /><div><h2 id="resource-workspace-title">{resourceTitle(resource, architecture)}</h2><span>{providerNames[resource.provider]} · {metadata.label}</span></div></div>
			<button className={'workspace-check-summary' + (errorIssues.length ? ' has-errors' : warningIssues.length ? ' has-findings' : '')} onClick={() => showContext('checks')} aria-label="Review local resource checks">
				{errorIssues.length || warningIssues.length ? <TriangleAlert size={14} /> : <CircleCheck size={14} />}
				<span>
					{errorIssues.length && warningIssues.length
						? `${errorIssues.length} ${errorIssues.length === 1 ? 'error' : 'errors'} · ${warningIssues.length} ${warningIssues.length === 1 ? 'warning' : 'warnings'}`
						: errorIssues.length
							? `${errorIssues.length} ${errorIssues.length === 1 ? 'error' : 'errors'}`
							: warningIssues.length
								? `${warningIssues.length} ${warningIssues.length === 1 ? 'warning' : 'warnings'}`
								: 'Local checks clear'}
				</span>
			</button>
			<div className="workspace-layout-actions">
				{hasSource && onOpenSource && <button type="button" title="Open Terraform source in editor" aria-label="Open Terraform source" onClick={onOpenSource}><FileCode2 size={16} /></button>}
				<button type="button" title={codeOpen ? 'Hide Terraform pane' : 'Show Terraform pane'} aria-label="Toggle Terraform pane" aria-pressed={codeOpen} onClick={() => setCodeOpen(value => !value)}><Code2 size={16} /></button>
				<button type="button" title={contextOpen ? 'Hide resource context' : 'Show resource context'} aria-label="Toggle node context" aria-pressed={contextOpen} onClick={() => setContextOpen(value => !value)}><PanelRight size={16} /></button>
			</div>
			<button type="button" className="workspace-close" aria-label="Close resource details" title="Close resource details (Escape)" onClick={onClose}><X size={18} /></button>
		</header>
		{saveFeedback}
		<p className="sr-only" id="resource-workspace-description">Edit this resource's Terraform and parameters. Close with Escape, the close button, or the background. Closing preserves edits and unapplied code.</p>
		<div className="workspace-mobile-tabs" role="group" aria-label="Node details view">{['code', 'parameters', 'context'].map(tab => <button key={tab} aria-pressed={mobileTab === tab} onClick={() => { setMobileTab(tab); if (tab === 'code') { setCodeOpen(true); } if (tab === 'context') { setContextOpen(true); } }}>{tab === 'code' ? 'Terraform' : tab === 'parameters' ? 'Parameters' : 'Context'}</button>)}</div>
		<div className="workspace-columns">
			<section className="workspace-code" aria-label="Node Terraform pane"><CodePanel resource={resource} architecture={architecture} dispatch={dispatch} compact hidden={!open || !codeOpen} hasSource={hasSource} onOpenSource={onOpenSource} onSaveFile={onSaveFile} liveSchema={liveSchemas?.[schemaKey(metadata.type, resource.blockKind)]} schemaPreview={schemaPreview} onRequestSchemaPreview={onRequestSchemaPreview} reveal={reveal} onAutoApply={onAutoApply}/><PaneResizeHandle side="workspace-code" width={codeWidth} minimum={280} onCommit={setCodeWidth} /></section>
			<section className="workspace-parameters" aria-label="Node parameters">
				<div className="workspace-pane-heading"><SlidersHorizontal size={17} /><div><h3>Parameters</h3></div><button type="button" className="quiet-button" onClick={() => configureTerraform()}><Code2 size={14} aria-hidden="true" />Review Terraform</button></div>
				<FullFormContext.Provider value={true}><ResourceFields resource={resource} architecture={architecture} dispatch={formDispatch} compactMetadata liveSchemas={liveSchemas} cloudRegions={cloudRegions} azureVmOfferings={azureVmOfferings} azureAksOfferings={azureAksOfferings} azureDiskOfferings={azureDiskOfferings} azureVmImageOfferings={azureVmImageOfferings} awsInstanceTypeOfferings={awsInstanceTypeOfferings} awsEksOfferings={awsEksOfferings} gcpMachineTypeOfferings={gcpMachineTypeOfferings} gcpGkeOfferings={gcpGkeOfferings} azurePostgresOfferings={azurePostgresOfferings} awsRdsOfferings={awsRdsOfferings} gcpSqlOfferings={gcpSqlOfferings} azureStorageOfferings={azureStorageOfferings} awsAzOfferings={awsAzOfferings} gcpZoneOfferings={gcpZoneOfferings} liveInventoryOfferings={liveInventoryOfferings} existingCloud={existingCloud} moduleInspection={moduleInspection} hasSource={hasSource} onOpenSource={onOpenSource} onRevealResource={onNavigate} onConfigureTerraform={configureTerraform} onManageVariables={() => { showContext('variables'); requestAnimationFrame(() => variablesTab.current?.focus()); }} /></FullFormContext.Provider>
			</section>
			<aside className="workspace-context" aria-label="Node context"><Tabs.Root className="workspace-context-root" value={contextTab} onValueChange={setContextTab}>
				<Tabs.List className="workspace-context-tabs" aria-label="Node context tabs"><Tabs.Trigger value="links">Connections</Tabs.Trigger><Tabs.Trigger value="variables" ref={variablesTab}>Variables</Tabs.Trigger><Tabs.Trigger value="checks">Checks{issues.length ? <span className="workspace-tab-count">{issues.length}</span> : null}</Tabs.Trigger></Tabs.List>
				<Tabs.Content value="links">
					{children.length > 0 && <section className="workspace-context-section"><h3><Layers size={14} />Diagram contents <span>{children.length}</span></h3><p className="field-help">Visual nesting. Fields below explain ownership and attachments.</p>{children.map(child => <div key={child.id}>{linkedElement(child.id)}</div>)}</section>}
					<RelationshipContext architecture={architecture} resource={resource} onNavigate={onNavigate}/>
					{incoming.length + outgoing.length > 0 && <section className="workspace-context-section"><h3>Design links <span>{incoming.length + outgoing.length}</span></h3>{incoming.map(link => <div key={link.id} className="workspace-direction"><small>Incoming</small>{linkedElement(link.source)}</div>)}{outgoing.map(link => <div key={link.id} className="workspace-direction"><small>Outgoing</small>{linkedElement(link.target)}</div>)}<p className="field-help">Design links describe the diagram. Inherited and resource references create Terraform dependencies.</p></section>}
					{!!boundIds.size && <section className="workspace-context-section"><h3>Bound inputs</h3>{architecture.variables?.filter(variable => boundIds.has(variable.id)).map(variable => <button className="bound-input" key={variable.id} onClick={() => showContext('variables')}><Variable size={14} /><span>{variable.name}</span><small>{variable.type}</small><ChevronRight size={13} /></button>)}</section>}
					<details className="workspace-context-guide"><summary><CircleHelp size={14} />Understand connections</summary><p>A container can supply values such as location to its children. A variable supplies a reusable input. Design links help explain your diagram.</p></details>
				</Tabs.Content>
				<Tabs.Content value="variables" forceMount hidden={contextTab !== 'variables'}><VariablePanel onNavigate={onNavigate} architecture={architecture} dispatch={formDispatch} code={false} azureRegions={cloudRegions?.azure} selectedIds={[resource.id]} provenance={variableProvenance} onOpenTerraform={onOpenTerraform} /></Tabs.Content>
				<Tabs.Content value="checks">
					{guidance && <NextStepGuidanceCard guidance={guidance} onAction={handleResourceGuidanceAction} />}
					<h3>Local configuration checks</h3>
					{issues.length ? <ul className="workspace-issues">{issues.map(issue => <li key={issue.id} className={'is-' + issue.severity}><button className="workspace-issue-link" onClick={() => { setMobileTab('parameters'); requestAnimationFrame(() => focusResourceField(dialog.current?.querySelector('.workspace-parameters') ?? null, issue.path)); }}><TriangleAlert size={14} /><span>{issue.message}</span><ChevronRight size={13} /></button></li>)}</ul> : <p className="local-check-clear"><CircleCheck size={17} />No issues found by local checks.</p>}
					<p className="context-boundary">These checks use the resource catalogue. Terraform and cloud provider validation have not run.</p>
					<details className="workspace-context-guide"><summary>Cost estimate</summary><p>Not estimated. A pricing service is not connected.</p></details>
				</Tabs.Content>
			</Tabs.Root></aside>
		</div>
	</dialog>;
}
