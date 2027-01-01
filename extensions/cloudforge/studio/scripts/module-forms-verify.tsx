// Bundle this headless check with esbuild for Node, using the Studio JSX settings.
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResourceFields, type ResourceModuleInspectionProps } from '../src/ResourceFields.tsx';
import { ResourceWorkspace } from '../src/ResourceWorkspace.tsx';
import { sampleArchitecture } from '../src/fixture.ts';
import { inputKey, readyModules } from '../src/readyModules.ts';
import type { Resource } from '../src/model.ts';

Object.assign(globalThis, { innerWidth: 1440 });
const base = sampleArchitecture();
const item = readyModules.find(m => m.address === 'Azure/avm-res-managedidentity-userassignedidentity/azurerm')!;
const resource: Resource = { id: 'pilot', name: 'pilot', kind: 'module', provider: 'azure', region: '', blocks: [],
	positions: base.resources[0].positions, settings: { Source: item.address, Version: item.version, [inputKey('enable_telemetry')]: 'false' } };
const noop = () => {};
const architecture = { ...base, resources: [resource], connections: [] };
const before = JSON.stringify(architecture);
const props = { resource, architecture, dispatch: noop };
for (const form of [<ResourceFields {...props}/>, <ResourceWorkspace {...props} open formDispatch={noop} diagnostics={[]} onClose={noop} onNavigate={noop}/>]) {
	const markup = renderToStaticMarkup(form);
	assert.equal(markup.match(/data-field-path="location"/g)?.length, 1);
	assert.equal(markup.match(/data-field-path="name"/g)?.length, 1);
	assert.ok(markup.includes('location value mode'));
	assert.ok(markup.includes('data-state="false" aria-checked="true"'));
	assert.ok(!markup.includes('Choose a value'));
	assert.equal(JSON.stringify(architecture), before);
}
console.log('PASS: pinned module fields in both editors');

const local = { ...resource, settings: { Source: './network' } };
const flag = { name: 'enabled', typeExpr: 'bool', required: false, sensitive: false, hasDefault: true };
const moduleInspection: ResourceModuleInspectionProps = {
	loading: false, onInspect: noop, revision: 'parent',
	caller: { file: 'network.tf', address: 'module.pilot', blocks: [], attributes: {
		source: { kind: 'literal', value: './network' }, subnet: { kind: 'literal', value: 'existing-subnet' },
	} },
	inspection: {
		status: 'local', sourceKind: 'local', source: './network', modulePath: ['pilot'], callerRevision: 'parent',
		moduleRevision: 'child', childModules: [], outputs: [], passedInputs: ['subnet'],
		graph: { workspaceId: 'test', architectureId: 'network', architectureName: 'network', sourceRevision: 'child',
			nodes: [], edges: [], diagnostics: [], status: 'complete' },
		variables: [flag, { ...flag, name: 'credential', sensitive: true }, { ...flag, name: 'subnet',
			required: true, hasDefault: false, typeExpr: 'string', description: 'Network for this interface' }],
		directBindings: [
			{ address: 'azurerm_network_interface.nic', input: 'subnet', path: 'ip_configuration.subnet_id' },
			{ address: 'azurerm_network_interface.nic', input: 'enabled', path: 'accelerated_networking_enabled' },
		],
	},
};
const localProps = { ...props, resource: local, architecture: { ...architecture, resources: [local] }, moduleInspection };
for (const form of [<ResourceFields {...localProps}/>, <ResourceWorkspace {...localProps} open formDispatch={noop} diagnostics={[]} onClose={noop} onNavigate={noop}/>]) {
	const markup = renderToStaticMarkup(form);
	assert.equal(markup.match(/data-field-path="subnet"/g)?.length, 1);
	assert.ok(markup.includes('existing-subnet'));
	assert.ok(markup.includes('Network for this interface'));
	assert.ok(markup.indexOf('Required inputs') < markup.indexOf('Optional inputs'));
	assert.ok(markup.includes('data-state="unset" aria-checked="true"'));
	assert.ok(markup.includes('Uses the module default'));
	assert.ok(!markup.includes('credential value mode'));
	assert.ok(!markup.includes('Choose a value'));
}
console.log('PASS: inspected inputs, help, protected fields and inherited defaults in both editors');

const expression = { ...resource, settings: { ...resource.settings, [inputKey('name')]: '=upper(var.prefix)' } };
const configured = renderToStaticMarkup(<ResourceFields {...props} resource={expression}
	architecture={{ ...architecture, resources: [expression] }}/>);
assert.ok(configured.includes('upper(var.prefix)'));
const vpc = readyModules.find(m => m.address === 'terraform-aws-modules/vpc/aws')!;
const large: Resource = { ...resource, provider: 'aws', settings: { Source: vpc.address, Version: vpc.version } };
const folded = renderToStaticMarkup(<ResourceFields {...props} resource={large}
	architecture={{ ...architecture, resources: [large] }}/>);
assert.ok(folded.includes('Optional inputs'));
assert.ok(folded.includes('Find an input'));
assert.ok(!folded.includes('enable_dns_support value mode'));

const ordinary = base.resources.find(r => r.name === 'vm-application')!;
const vmProps = { resource: ordinary, architecture: base, dispatch: noop };
for (const form of [<ResourceFields {...vmProps}/>, <ResourceWorkspace {...vmProps} open formDispatch={noop} diagnostics={[]} onClose={noop} onNavigate={noop}/>]) {
	const markup = renderToStaticMarkup(form);
	assert.ok(markup.includes('schema-field-heading'));
	assert.ok(!markup.includes('Module address'));
	assert.ok(!markup.includes('Find an input'));
}
console.log('PASS: configured expression, deferred large module and native VM in both editors');
