/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Technical Graph "Globe" layout: the same snapshot the other layouts draw, placed by region.
 * Provider switch and region focus are presentation only. Two actions edit the project, both
 * through the graph's narrow edit gate: make a region the provider's default for new resources
 * (`setDefaultRegion`), and move the selected resource to the shown region (a region `update`,
 * offered only when its region is a plain value, so a reference such as a resource group's
 * location is never overwritten).
 */

import { memo, useMemo, useState } from 'react';
import type { Action, Architecture, Provider } from '../model.ts';
import { regionPatch } from '../regionMatch.ts';
import { resourceTitle } from '../resourceNaming.ts';
import type { GraphEdge, NodeOverlay, TechnicalGraphSnapshot } from '../technicalGraph.ts';
import { PROVIDER_NAMES, resolveRegion, type GlobeProvider } from './cloudRegions.ts';
import { DeploymentGlobe, type ProviderFilter } from './DeploymentGlobe.tsx';
import { buildGlobeModel, type GlobeResourceInput, type GlobeStatus } from './globeModel.ts';

const STUDIO_PROVIDER: Readonly<Record<GlobeProvider, Provider>> = { aws: 'aws', azure: 'azure', gcp: 'gcp' };
const PLAIN_REGION = /^[a-z0-9][a-z0-9 -]*$/i;

export interface TechnicalGlobeProps {
	readonly architecture: Architecture;
	readonly snapshot: TechnicalGraphSnapshot;
	readonly edges: readonly GraphEdge[];
	readonly overlays: Readonly<Record<string, NodeOverlay>>;
	readonly theme: 'light' | 'dark';
	readonly selectedId: string;
	readonly onSelect: (id: string) => void;
	readonly onOpenDetails: (id: string) => void;
	readonly onEdit: (action: Action) => void;
}

export const TechnicalGlobe = memo(function TechnicalGlobe({ architecture, snapshot, edges, overlays, theme, selectedId, onSelect, onOpenDetails, onEdit }: TechnicalGlobeProps) {
	const [provider, setProvider] = useState<ProviderFilter>('all');
	const [region, setRegion] = useState<string>();
	const resources: GlobeResourceInput[] = useMemo(() => snapshot.nodes.filter(node => !node.module).map(node => {
		const overlay = overlays[node.id];
		const status: GlobeStatus = overlay?.errors ? 'drift' : overlay?.plan && overlay.plan.action !== 'noOp' && overlay.plan.action !== 'read' ? 'planned' : 'configured';
		return {
			id: node.id, address: node.address, type: node.type, typeLabel: node.typeLabel, label: node.label, provider: node.provider,
			...(node.region.known ? { region: node.region.value } : {}), ...(node.zone ? { zone: node.zone } : {}),
			status, ...(overlay?.plan ? { action: overlay.plan.action } : {}),
		};
	}), [snapshot.nodes, overlays]);
	const links = useMemo(() => edges.filter(edge => !edge.membership).map(edge => ({ source: edge.source, target: edge.target })), [edges]);
	const model = useMemo(() => buildGlobeModel(resources, links), [resources, links]);
	const targets = useMemo(() => {
		const out: Partial<Record<GlobeProvider, string>> = {};
		for (const p of ['aws', 'azure', 'gcp'] as const) {
			const value = architecture.defaultRegions?.[STUDIO_PROVIDER[p]];
			const resolved = value ? resolveRegion(p, value) : undefined;
			if (resolved) { out[p] = resolved.region.code; }
		}
		return out;
	}, [architecture.defaultRegions]);
	const selectedResource = architecture.resources.find(resource => resource.id === selectedId);

	return <DeploymentGlobe model={model} theme={theme} provider={provider} onProvider={setProvider}
		selectedRegion={region} onSelectRegion={setRegion} selectedResource={selectedId} onSelectResource={onSelect} onOpenResource={onOpenDetails}
		targets={targets} panelInset={150}
		emptyTitle="No resources to place yet" emptyText="Resources appear here once they have a region. Pick a region below to set where new resources go."
		caption={<>Where this architecture deploys. Planned changes show after a Plan; double-click a resource to edit it.</>}
		regionActions={target => {
			const isDefault = targets[target.provider] === target.code;
			const value = target.provider === 'azure' ? target.name : target.code;
			const resourceProvider = selectedResource?.provider;
			const current = selectedResource ? (selectedResource.settings.location ?? selectedResource.settings.region ?? selectedResource.region ?? '') : '';
			const here = selectedResource ? resolveRegion(target.provider, current)?.region.code === target.code : false;
			const movable = !!selectedResource && resourceProvider === target.provider && !here && (!current || PLAIN_REGION.test(current)) && selectedResource.kind !== 'module';
			const attribute = selectedResource && Object.hasOwn(selectedResource.settings, 'location') ? 'location' as const : selectedResource && Object.hasOwn(selectedResource.settings, 'region') ? 'region' as const : undefined;
			return <>
				{isDefault ? <span className="is-current">Default region for new {PROVIDER_NAMES[target.provider]} resources</span>
					: <button type="button" onClick={() => onEdit({ type: 'setDefaultRegion', provider: STUDIO_PROVIDER[target.provider], region: value })} title={'New ' + PROVIDER_NAMES[target.provider] + ' resources start in ' + target.name}>Use as default {PROVIDER_NAMES[target.provider]} region</button>}
				{movable ? <button type="button" onClick={() => onEdit({ type: 'update', id: selectedResource!.id, patch: regionPatch(selectedResource!.settings, attribute, value) })} title={'Changes ' + resourceTitle(selectedResource!, architecture) + "'s region to " + target.name + '. Undo reverts it.'}>Move {resourceTitle(selectedResource!, architecture)} here</button> : null}
			</>;
		}} />;
});
