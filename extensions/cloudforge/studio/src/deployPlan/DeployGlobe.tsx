/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Deployment Studio globe view: the plan's resources on the globe, by region and zone, with each
 * one's live status while the plan applies (planned → queued → deploying → deployed / failed).
 * Regions pulse while something in them deploys; cross-region dependencies animate as arcs.
 * Read-only: it only selects resources for the inspector, the same as the graph.
 */

import { memo, useEffect, useMemo, useState } from 'react';
import type { NodeStatus, PlanGraphPage } from '../../../src/deploy/deployPlanModel.ts';
import { resolveRegion } from '../globe/cloudRegions.ts';
import { DeploymentGlobe, type ProviderFilter } from '../globe/DeploymentGlobe.tsx';
import { buildGlobeModel, type GlobeResourceInput, type GlobeStatus } from '../globe/globeModel.ts';

const STATUS: Readonly<Record<NodeStatus, GlobeStatus>> = { planned: 'planned', queued: 'queued', applying: 'deploying', applied: 'active', errored: 'error', context: 'configured' };
const ACTION: Readonly<Record<string, string>> = { create: 'create', update: 'update', replace: 'replace', delete: 'destroy', context: 'unchanged' };

/** `module.a.aws_instance.web[0]` → `aws_instance`. */
function typeOf(address: string): string {
	const parts = address.replace(/\[[^\]]*\]/g, '').split('.');
	return parts.length >= 2 ? parts[parts.length - 2] : address;
}

function useVsCodeTheme(): 'light' | 'dark' {
	const read = () => typeof document !== 'undefined' && (document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light')) ? 'light' : 'dark';
	const [theme, setTheme] = useState<'light' | 'dark'>(read);
	useEffect(() => {
		const observer = new MutationObserver(() => setTheme(read()));
		observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, []);
	return theme;
}

export const DeployGlobe = memo(function DeployGlobe({ page, selected, onSelect }: { page: PlanGraphPage; selected: string; onSelect(id: string): void }) {
	const theme = useVsCodeTheme();
	const [provider, setProvider] = useState<ProviderFilter>('all');
	const [region, setRegion] = useState<string>();
	const graph = page.graph;
	const placements = page.placements;
	const resources: GlobeResourceInput[] = useMemo(() => {
		if (!graph) { return []; }
		const out: GlobeResourceInput[] = [];
		const seen = new Set<string>();
		const nodeByAddress = new Map(graph.nodes.filter(node => node.action !== 'group').map(node => [node.address, node]));
		const add = (address: string, action: string, status: NodeStatus, id: string) => {
			if (seen.has(address)) { return; }
			seen.add(address);
			const place = placements?.[address.replace(/\[[^\]]*\]/g, '')];
			const type = typeOf(address);
			out.push({ id, address, type, label: address.split('.').pop() ?? address, provider: type, ...(place?.region ? { region: place.region } : {}), ...(place?.zone ? { zone: place.zone } : {}), status: STATUS[status], action: ACTION[action] ?? action });
		};
		for (const op of graph.operations) { add(op.address, op.action, op.status, nodeByAddress.get(op.address)?.id ?? op.address); }
		for (const node of graph.nodes) { if (node.action === 'context') { add(node.address, 'context', 'context', node.id); } }
		return out;
	}, [graph, placements]);
	const links = useMemo(() => {
		if (!graph) { return []; }
		const byId = new Map(graph.nodes.map(node => [node.id, node]));
		return graph.edges.flatMap(edge => {
			const a = byId.get(edge.source); const b = byId.get(edge.target);
			return a && b && a.action !== 'group' && b.action !== 'group' ? [{ source: a.id, target: b.id }] : [];
		});
	}, [graph]);
	const model = useMemo(() => buildGlobeModel(resources, links), [resources, links]);
	const targets = useMemo(() => {
		const out: { aws?: string; gcp?: string } = {};
		const aws = page.accountRegions?.aws ? resolveRegion('aws', page.accountRegions.aws) : undefined;
		const gcp = page.accountRegions?.google ? resolveRegion('gcp', page.accountRegions.google) : undefined;
		if (aws) { out.aws = aws.region.code; }
		if (gcp) { out.gcp = gcp.region.code; }
		return out;
	}, [page.accountRegions]);
	const live = page.phase === 'running';
	const done = resources.filter(item => item.status === 'active').length;
	const failed = resources.filter(item => item.status === 'error').length;
	const changing = resources.filter(item => item.status !== 'configured').length;
	const caption = live ? <><b>Deploying</b> · {done} of {changing} done{failed ? ` · ${failed} failed` : ''}. Regions pulse while something in them is being created.</>
		: page.phase === 'finished' ? <>{done} of {changing} deployed{failed ? `, ${failed} failed` : ''}. Pins show each resource's last reported status.</>
			: <>Where this plan deploys. {placements ? 'Regions come from the saved files and the linked accounts.' : 'Reading regions from the saved files…'}</>;
	return <div className="dp-globe-host">
		<DeploymentGlobe model={model} theme={theme} colorBy="status" live={live} provider={provider} onProvider={setProvider}
			selectedRegion={region} onSelectRegion={setRegion} selectedResource={selected} onSelectResource={onSelect}
			targets={targets} caption={caption}
			emptyTitle={graph ? 'No planned changes to place' : 'No plan yet'} emptyText={graph ? 'This plan changes nothing that has a region.' : 'Plan a deployment to see where each resource goes.'} />
	</div>;
});
