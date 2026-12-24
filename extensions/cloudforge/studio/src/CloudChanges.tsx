/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useInternalNodes, useViewport, ViewportPortal } from '@xyflow/react';
import { AlertTriangle, Cloud, GitCompareArrows, RefreshCw, Rocket } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CloudDriftView, DriftResource, DriftSetting } from '../../src/deploy/cloudDrift.ts';
import { driftBlockText, driftDecision, driftedResource, driftMarks, driftValueText, ignoreCloudValue, ignorePath, keepCloudValue, openSettings } from './cloudDrift.ts';
import { resourceDefinition } from './fixture.ts';
import { schemaKey, type LiveSchemaMap } from './liveSchema.ts';
import type { Action, Architecture } from './model.ts';
import { resourceTitle } from './resourceNaming.ts';

export interface CloudChangesProps {
	readonly architecture: Architecture;
	readonly drift: CloudDriftView | undefined;
	readonly schemas: LiveSchemaMap;
	readonly dispatch: (action: Action) => void;
	readonly onCheck: () => void;
	/** Selects the resource and moves the canvas to it. */
	readonly onReveal: (id: string) => void;
	/** Opens the resource's form. */
	readonly onEdit: (id: string) => void;
	/** The ordinary deployment: a plan, a review and an approval. */
	readonly onDeploy: () => void;
	/** Every change with its old and new value, in the Technical view. */
	readonly onShowChanges?: () => void;
}

const settingName = (setting: DriftSetting) => setting.path.join('.');

function SettingValues({ setting }: { setting: DriftSetting }) {
	if (setting.without) { return <span className="cloud-change-values">{setting.without === 'secret' ? 'changed, a secret is not shown' : 'changed, too long to show'}</span>; }
	if (setting.added || setting.removed) {
		return <span className="cloud-change-values is-blocks">
			{setting.added?.map((block, index) => <span key={'+' + index} className="is-added">Added: {driftBlockText(block)}</span>)}
			{setting.removed?.map((block, index) => <span key={'-' + index} className="is-removed">Removed: {driftBlockText(block)}</span>)}
		</span>;
	}
	return <span className="cloud-change-values"><del>{driftValueText(setting.before)}</del> <ins>{driftValueText(setting.after)}</ins></span>;
}

export type CloudDecisionProps = Pick<CloudChangesProps, 'architecture' | 'schemas' | 'dispatch' | 'onEdit'>;

/** The choice about one setting that somebody changed in the cloud, or what was chosen. */
export function CloudDecision({ setting, resource, architecture, schemas, dispatch, onEdit }: CloudDecisionProps & { setting: DriftSetting; resource: DriftResource }) {
	const [reason, setReason] = useState('');
	const decision = driftDecision(architecture, resource.address, setting);
	const found = driftedResource(architecture, resource.address)?.resource;
	const keep = () => {
		const resources = keepCloudValue(architecture, resource.address, setting, found && schemas[schemaKey(resource.typeName, found.blockKind)]);
		if (typeof resources === 'string') { setReason(resources); return; }
		setReason('');
		dispatch({ type: 'applyResourceCode', resources });
	};
	const ignore = () => {
		const change = ignoreCloudValue(architecture, resource.address, setting);
		if (change) { dispatch({ type: 'update', id: change.id, patch: { meta: change.meta } }); }
	};
	return <>
		{decision !== 'open' ? <span className="cloud-change-decided">{decision === 'kept' ? 'Your design has the cloud’s value.' : 'Terraform leaves this to the cloud.'}</span>
			: <span className="deploy-target-actions">
				{setting.after !== undefined ? <button type="button" className="quiet-button" title="Write the cloud's value into the design" onClick={keep}>Keep</button>
					: found && <button type="button" className="quiet-button" title="To keep this one, make the same change in the form" onClick={() => onEdit(found.id)}>Open the form</button>}
				{found && <button type="button" className="quiet-button" title={'Let Terraform ignore changes to ' + ignorePath(found, setting)} onClick={ignore}>Ignore</button>}
			</span>}
		{reason && decision === 'open' && <span className="cloud-change-reason" role="status">{reason}</span>}
	</>;
}

/** What to do with a resource that somebody deleted in the cloud: take it out of the design as well. */
export function CloudDeletion({ resource, architecture, dispatch }: Pick<CloudChangesProps, 'architecture' | 'dispatch'> & { resource: DriftResource }) {
	const found = driftedResource(architecture, resource.address);
	return found && !found.repeated && resource.putBack === 'create' ? <span className="deploy-target-actions">
		<button type="button" className="quiet-button" title="Take it out of the design as well. Undo brings it back." onClick={() => dispatch({ type: 'delete', id: found.resource.id })}>Remove from the design</button>
	</span> : null;
}

function ChangedResource({ resource, ...props }: CloudChangesProps & { resource: DriftResource }) {
	const { architecture, dispatch, onReveal } = props;
	const found = driftedResource(architecture, resource.address);
	const definition = found && resourceDefinition(found.resource);
	return <li className="cloud-change">
		<div className="cloud-change-title">
			{definition && <img src={'./assets/' + definition.icon} alt=""/>}
			{found ? <button type="button" className="cloud-change-name" title="Show on the canvas" onClick={() => onReveal(found.resource.id)}>{resourceTitle(found.resource, architecture)}</button> : <strong>{resource.name}</strong>}
			<code>{resource.address}</code>
		</div>
		{resource.change === 'deleted' ? <>
			<p className="field-help">{resource.putBack === 'create' ? 'Somebody deleted this in the cloud. The next deployment creates it again.' : 'Somebody deleted this in the cloud, and your files no longer have it either.'}</p>
			<CloudDeletion resource={resource} architecture={architecture} dispatch={dispatch}/>
		</> : <>
			<ul>{resource.settings.filter(setting => setting.undone).map(setting => <li key={settingName(setting)} className="cloud-change-setting">
				<code>{settingName(setting)}</code>
				<SettingValues setting={setting}/>
				<CloudDecision {...props} setting={setting} resource={resource}/>
			</li>)}</ul>
			{resource.putBack === 'replace' && openSettings(architecture, resource).length > 0 && <p className="field-help cloud-change-replace"><AlertTriangle size={13} aria-hidden="true"/>Putting this back deletes the resource and builds it again.</p>}
		</>}
	</li>;
}

/** What somebody changed in the cloud portal since the last deployment, with a choice for every change. */
export function CloudChanges(props: CloudChangesProps) {
	const { architecture, drift, onCheck, onDeploy, onShowChanges } = props;
	const checking = drift?.stage === 'checking';
	const resources = drift?.stage === 'checked' ? drift.resources : [];
	// A deletion that the design followed is settled: the resource is on neither side.
	const listed = resources.filter(resource => resource.change === 'deleted' ? resource.putBack !== 'create' || driftedResource(architecture, resource.address) || resource.address.startsWith('module.') : resource.settings.some(setting => setting.undone));
	const open = listed.reduce((count, resource) => count + (resource.change === 'deleted' ? resource.putBack === 'create' ? 1 : 0 : openSettings(architecture, resource).length), 0);
	const details = resources.flatMap(resource => resource.settings.filter(setting => !setting.undone).map(setting => ({ address: resource.address, setting })));
	const status = checking ? 'Checking…' : !drift ? 'Not checked' : drift.stage === 'failed' ? 'No answer' : open ? open + ' to decide' : listed.length ? 'All decided' : 'No changes';
	return <details className="workspace-readiness-card cloud-changes" open>
		<summary><span className="deploy-card-title">Changes made in the cloud</span><span className={'deploy-status-text' + (open ? ' is-warn' : drift?.stage === 'checked' ? ' is-ok' : drift?.stage === 'failed' ? ' is-err' : '')} role="status">{status}</span></summary>
		<div className="workspace-readiness-body">
			{!drift && <p className="field-help">Compares your saved files with the cloud: what somebody changed or deleted there since the last deployment, and what the next deployment changes. It only reads.</p>}
			{drift?.stage === 'failed' && <p className="field-help">{drift.message}</p>}
			{drift?.stage === 'checked' && !listed.length && <p className="field-help">{drift.neverDeployed ? 'Nothing has been deployed yet, so nobody can have changed it.' : <>The cloud matches your last deployment{drift.environment ? ' of ' + drift.environment : ''}.</>}</p>}
			{listed.length > 0 && <>
				<ul className="cloud-change-list">{listed.map(resource => <ChangedResource key={resource.address} resource={resource} {...props}/>)}</ul>
				{drift?.truncated && <p className="field-help">There are more changes than fit here. Decide on these first, then check again.</p>}
				<p className="field-help">{open ? 'Keep writes the cloud’s value into your design. Ignore tells Terraform to leave that setting alone. A deployment puts back everything you leave open.' : 'Save the design to write your choices to the Terraform files.'}</p>
			</>}
			{details.length > 0 && <details className="cloud-change-details">
				<summary>{details.length === 1 ? '1 other detail' : details.length + ' other details'} that a deployment leaves alone</summary>
				<ul>{details.map(({ address, setting }) => <li key={address + ' ' + settingName(setting)} className="cloud-change-setting"><code>{address + '.' + settingName(setting)}</code><SettingValues setting={setting}/></li>)}</ul>
			</details>}
			<div className="issues-host-actions">
				<button type="button" className="quiet-button" disabled={checking} onClick={onCheck}><RefreshCw size={14} className={checking ? 'spin' : undefined}/><span>{checking ? 'Checking the cloud…' : drift ? 'Check again' : 'Check the cloud'}</span></button>
				{!!drift?.planned?.length && onShowChanges && <button type="button" className="quiet-button" title="Shows the old and new value of every setting, resource by resource, in the Technical view" onClick={onShowChanges}><GitCompareArrows size={14}/><span>See all {drift.planned.length === 1 ? 'changes' : drift.planned.length + ' changes'}</span></button>}
				{open > 0 && <button type="button" className="quiet-button" title="Plans a deployment of your saved files. You review and approve it first." onClick={onDeploy}><Rocket size={14}/><span>Put back with a deployment…</span></button>}
			</div>
			{drift?.stage === 'checked' && <p className="field-help">Resources that somebody added by hand are not found by this check.</p>}
		</div>
	</details>;
}

/** An outline and a label around every resource with a change in the cloud that nobody decided on yet. */
export function CloudChangeMarks({ architecture, drift, onOpen }: { architecture: Architecture; drift: CloudDriftView | undefined; onOpen: () => void }) {
	const { zoom } = useViewport();
	const marks = useMemo(() => driftMarks(architecture, drift), [architecture, drift]);
	const nodes = useInternalNodes(useMemo(() => [...marks.keys()], [marks]));
	return <ViewportPortal>{nodes.map(node => {
		const change = node && marks.get(node.id); const width = node?.measured.width; const height = node?.measured.height;
		if (!node || !change || !width || !height) { return null; }
		const { x, y } = node.internals.positionAbsolute; const gap = 6 / zoom;
		const label = change === 'deleted' ? 'Deleted in the cloud' : 'Changed in the cloud';
		return <div key={node.id} className={'cloud-change-mark is-' + change} style={{ transform: `translate(${x - gap}px, ${y - gap}px)`, width: width + 2 * gap, height: height + 2 * gap, borderWidth: 2 / zoom, borderRadius: 8 / zoom }}>
			<button type="button" className="nodrag nopan" aria-label={label + '. Show what changed'} title={label + '. Show what changed'} style={{ transform: `scale(${1 / zoom}) translateY(-100%)` }} onClick={onOpen}><Cloud size={11} aria-hidden="true"/>{width * zoom >= 120 && label}</button>
		</div>;
	})}</ViewportPortal>;
}
