import React from 'react';
(React as any).useSyncExternalStore = (_s: unknown, g: () => unknown) => g();
import { renderToString } from 'react-dom/server';
async function main() {
	const { ResourceFields } = await import('./src/ResourceFields.tsx');
	const { projectGraphSnapshotToArchitecture } = await import('./src/serviceAdapter.ts');
	const { hydrateResourceValues } = await import('./src/resourceValues.ts');
	const { ensureTypes } = await import('./src/cloudlab-core/catalog/index.ts');
	await ensureTypes(['azurerm_linux_virtual_machine', 'azurerm_network_interface']);
	const graph = { workspaceId: 'ws', architectureId: 'arch', architectureName: 'T', sourceRevision: 'a'.repeat(64), status: 'complete' as const, edges: [], diagnostics: [], nodes: [
		{ id: 'nic', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'nic1', label: 'nic1', hasSource: true },
		{ id: 'nic2', kind: 'resource', resourceType: 'azurerm_network_interface', name: 'nic2', label: 'nic2', hasSource: true },
		{ id: 'vm', kind: 'resource', resourceType: 'azurerm_linux_virtual_machine', name: 'vm1', label: 'vm1', hasSource: true },
	]};
	const projected = projectGraphSnapshotToArchitecture(graph as never).architecture;
	const arch = hydrateResourceValues(projected, graph as never, [{ address: 'azurerm_linux_virtual_machine.vm1', file: 'main.tf', attributes: { network_interface_ids: { kind: 'expression', text: '[azurerm_network_interface.nic1.id]' } }, blocks: [] } as never]);
	const vm = arch.resources.find(r => r.id === 'vm')!;
	const html = renderToString(<ResourceFields resource={vm} architecture={arch} dispatch={() => undefined} />);
	for (const n of ['Basics', 'Connections', 'Choose resource reference', 'aria-pressed="true">Value', 'Add reference entry', 'azurerm_network_interface.nic1.id']) console.log(n, '->', html.includes(n));
	const vi = html.indexOf('aria-label="network_interface_ids value mode"');
	console.log('VALUE/MODE CTX:', html.slice(vi, vi + 500).replace(/<svg[\s\S]*?<\/svg>/g, '[icon]'));
}
void main();
