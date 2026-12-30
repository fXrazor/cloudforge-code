/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// The project graph in a browser, with a made-up project. `?wide` shows it as a tab, `?dark` in the dark theme.
import { bridge } from '../documents/preview/bridge.ts';
import { createRoot } from 'react-dom/client';
import { firstChoice, fromGraphView, readProjectGraph, type ToGraphView } from '../../../src/projectGraph/projectGraphModel.ts';
import { post } from './host.ts';
import { ProjectGraphPage } from './ProjectGraphPage.tsx';

const names = ['Web shop', 'Payments', 'Data lake']; const wanted = new URLSearchParams(location.search);
function sample() {
	const nodes: Record<string, unknown>[] = []; const edges: [number, number][] = []; const add = (node: Record<string, unknown>) => nodes.push({ line: 1, ...node }) - 1; const points: Record<string, unknown>[][] = names.map(() => []); const groups: string[][] = [];
	names.forEach((name, architecture) => {
		const block = (address: string, group?: number, more: Record<string, unknown> = {}) => add({ id: `${architecture}/${address}`, kind: 'block', title: address, address, path: 'main.tf', architecture, ...(group === undefined ? {} : { group }), ...more });
		const changed = (what: string) => ({ changed: { at: '2026-12-27T10:27:00Z', who: architecture ? 'CloudForge Otter' : 'CloudForge Heron', what } }); const main = block('azurerm_resource_group.main', undefined, { shared: true });
		const hub = block('azurerm_virtual_network.hub', 0, changed('A larger range')); edges.push([hub, main]); const plan = block('azurerm_service_plan.main', 1, changed('Add the app')); edges.push([plan, main]);
		for (const tier of ['web', 'app', 'data', 'admin'].slice(0, 4 - architecture)) { const subnet = block(`azurerm_subnet.${tier}`, 0); const guard = block(`azurerm_network_security_group.${tier}`, 0); const tie = block(`azurerm_subnet_network_security_group_association.${tier}`, 0); edges.push([subnet, hub], [subnet, main], [guard, main], [tie, subnet], [tie, guard]); }
		for (const app of ['shop', 'api', 'jobs']) { const site = block(`azurerm_linux_web_app.${app}`, 1, changed('Add the app')); const watch = block(`azurerm_application_insights.${app}`, 1); edges.push([site, plan], [site, watch], [site, main], [watch, main]); }
		const store = block('azurerm_storage_account.logs'); edges.push([store, main]); const lost = block('azurerm_storage_container.old'); const region = add({ id: `${architecture}/variable.location`, kind: 'value', title: 'variable.location', address: 'variable.location', path: 'variables.tf', architecture }); edges.push([main, region]);
		const why = add({ id: `project:docs/decisions/${name}.md`, kind: 'page', title: `${name}: why it is built like this`, path: `docs/decisions/${name}.md` }); edges.push([why, hub], [why, plan]);
		const pages: [string, number][] = [['runbooks/Restart the web apps', plan], ['policies/Who may open a port', hub], ['incidents/Slow logs', store], ['apis/Orders', plan]]; for (const [path, about] of pages.slice(0, 4 - architecture)) { edges.push([add({ id: `project:docs/${path} ${name}.md`, kind: 'page', title: path.split('/')[1], path: `docs/${path} ${name}.md` }), about]); }
		groups.push(['azurerm_virtual_network.hub', 'azurerm_service_plan.main']);
		if (architecture === 1) { points[1].push({ kind: 'missing', text: 'azurerm_linux_web_app.api refers to azurerm_key_vault.main, which does not exist', about: [nodes.findIndex(node => node.id === '1/azurerm_linux_web_app.api')] }); }
		points[architecture].push({ kind: 'alone', text: '1 block is connected to nothing else here: azurerm_storage_container.old', about: [lost] }); if (!architecture) { points[0].push({ kind: 'oldPage', text: 'docs/decisions/Web shop.md was written before the last change of azurerm_virtual_network.hub, so check that it is still right', about: [why, hub] }, { kind: 'waiting', text: '2026-12-27 10:40 CloudForge Heron: Add a bastion (azurerm_bastion_host.main)', about: [] }, { kind: 'turnedDown', text: '2026-12-26 17:02 CloudForge Otter: One network for everything', about: [] }); }
		if (architecture === 1) { points[1].push({ kind: 'comment', text: 'main.tf:12: TODO: ask for a second region', about: [hub] }); }
	});
	const overview = add({ id: 'project:docs/Overview.md', kind: 'page', title: 'Overview', path: 'docs/Overview.md' }); nodes.forEach((node, at) => { if (node.kind === 'page' && at !== overview) { edges.push([overview, at]); } });
	return { stamp: '0123456789abcdef', leftOut: 0, nodes, edges, architectures: names.map((name, at) => ({ architectureId: `architecture-${at}`, name, groups: groups[at], points: points[at], ...(checks[at] ? { checks: checks[at] } : {}), atWork: at ? [] : ['CloudForge Heron: Adds the bastion, has azurerm_bastion_host.main'], done: ['2026-12-27 10:27 CloudForge Otter: A larger range (azurerm_virtual_network.hub)', '2026-12-27 10:12 CloudForge Otter: Add the app. Three web apps on one plan.'] })) };
}
/** What the service finds in the files. Nobody could check the third one. */
const checks = [
	[{ severity: 'warning', text: '`expiration_date` is not set, so this never ends.', path: 'secrets.tf', line: 4 }],
	[{ severity: 'error', text: 'This Terraform address is declared more than once. Remove the copy or give it a unique name.', path: 'shared.tf', line: 40 }]
];
/** What the desktop shows for the one that is open. */
const live = [
	{ architectureId: 'architecture-0', level: 'error', text: 'Address range 10.0.9.0/24 is outside the network 10.0.0.0/21.', path: 'main.tf', line: 31, address: 'azurerm_subnet.app', field: 'address_prefixes', resourceId: 'node-4' },
	{ architectureId: 'architecture-0', level: 'error', text: 'Reference to undeclared input variable: An input variable with the name "sku" has not been declared.', path: 'main.tf', line: 58, address: 'azurerm_service_plan.main', source: 'CloudForge (OpenTofu)', resourceId: 'node-9' },
	{ architectureId: 'architecture-0', level: 'warning', text: 'Every address may connect to port 22.', path: 'main.tf', line: 44, address: 'azurerm_network_security_group.admin', field: 'security_rule', resourceId: 'node-12' },
	{ architectureId: 'architecture-0', level: 'warning', text: 'Nothing uses this variable.', path: 'variables.tf', line: 1, address: 'variable.location' },
	{ architectureId: 'architecture-0', level: 'warning', text: 'The app has no health check, so a broken copy keeps getting visitors.', path: 'main.tf', line: 70, address: 'azurerm_linux_web_app.shop', field: 'site_config', resourceId: 'node-15' }
] as const;
const send = (message: ToGraphView) => window.postMessage(message, '*'); let choice = firstChoice;
bridge.receive = async raw => {
	const message = fromGraphView(raw); if (message?.type === 'choice') { choice = message.choice; return; } if (message?.type !== 'ready') { console.log(JSON.stringify(message)); return; }
	// A graph the service made can be put beside the preview, to see a real one.
	const real = wanted.has('real') ? await fetch(`${wanted.get('real') || 'project-graph'}.json`).then(answer => answer.json()) : sample(); const graph = readProjectGraph(real); send({ type: 'choice', choice }); send(graph ? { type: 'graph', graph, open: graph.architectures[0]?.architectureId } : { type: 'failed' }); if (!wanted.has('real')) { send({ type: 'checks', checks: live }); }
};
document.body.className = wanted.has('dark') ? 'vscode-dark' : 'vscode-light'; createRoot(document.getElementById('root')!).render(<ProjectGraphPage/>); post({ type: 'ready' });
