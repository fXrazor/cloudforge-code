// Headless, opt-in check. Pass an absolute service executable and the pinned backend commit.
// No providers or Terraform processes are launched. The service only sees the temporary project.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { parseModuleInspection } from '../../src/canvas/serviceAdapters.ts';
import { withExtraFieldValue } from '../src/additionalTerraform.ts';
import { affectedResources, inputAccess, inputDecision, inputPatch, inspectedBaseline, reviewUses } from '../src/localInputs.ts';
import { createHistory, historyReducer } from '../src/model.ts';
import { hydrateResourceValues, parseResourceValues } from '../src/resourceValues.ts';
import { adoptSavedFiles, changedFilePayloads, planSaveAllBatch, projectGraphSnapshotToArchitecture } from '../src/serviceAdapter.ts';

const [executable, commit] = process.argv.slice(2);
assert.ok(executable && isAbsolute(executable) && /^[0-9a-f]{40}$/.test(commit) && !/^0+$/.test(commit),
	'Usage: node module-service-verify.mjs <absolute-service-path> <40-character-service-commit>');

const root = mkdtempSync(join(tmpdir(), 'cloudforge-module-'));
const project = join(root, 'project');
const compute = join(project, 'compute.tf');
const network = join(project, 'network.tf');
const source = join(project, 'fleet', 'main.tf');
const vm = 'variable "prefix" { default = "team" }\r\nresource "azurerm_linux_virtual_machine" "vm" {\r\n  name = lower(var.prefix) # preserve expression\r\n}\r\n';
const caller = 'module "fleet" {\n  source = "./fleet"\n  subnet = "subnet-old"\n  location = "eastus" # preserve argument\n}\n';
const changedCaller = caller.replace('eastus', 'westus').replace('subnet-old', 'subnet-new');
const child = `variable "location" { type = string }
variable "subnet" { type = string }
resource "azurerm_network_interface" "nic" {
  ip_configuration {
    name = "primary"
    subnet_id = var.subnet
  }
}
variable "credential" {
  type = string
  sensitive = true
  default = null
}
resource "azurerm_resource_group" "rg" {
  name = "pilot"
  location = var.location
}
resource "azurerm_virtual_network" "net" {
  name = upper(var.location)
  location = var.location
  resource_group_name = azurerm_resource_group.rg.name
  address_space = ["10.0.0.0/16"]
}
output "network_id" { value = azurerm_virtual_network.net.id }
`;

async function verify(call) {
	const init = await call('initialize', { supportedProtocolVersions: [1], expectedServiceCommit: commit });
	assert.equal(init.serviceCommit, commit);
	assert.equal(init.protocolVersion, 1);
	let baseline, history, firstInspection, lastBatch, target;
	for (const step of ['open', 'save', 'undo', 'redo']) {
		const opened = await call('openWorkspace', { rootPath: project });
		const ids = { workspaceId: opened.workspaceId, architectureId: opened.architectures[0].architectureId };
		const graph = await call('readArchitecture', ids);
		target = { ...ids, expectedSourceRevision: graph.sourceRevision };
		const values = parseResourceValues(await call('readResourceValues', ids));
		assert.equal(values.sourceRevision, graph.sourceRevision);
		const inspection = parseModuleInspection(await call('readModule', { ...target, modulePath: ['fleet'] }), 'pilot');
		assert.ok(inspection?.directBindings, 'The pinned service must provide inspected field mappings');
		assert.equal(inspection.callerRevision, graph.sourceRevision);
		assert.equal(inspection.moduleRevision, inspection.graph.sourceRevision);
		assert.equal(inspection.outputs[0].name, 'network_id');
		const updated = step === 'save' || step === 'redo';
		assert.equal(readFileSync(compute, 'utf8'), updated ? vm.replace('lower(', 'upper(') : vm);
		assert.equal(readFileSync(network, 'utf8'), updated ? changedCaller : caller);
		assert.equal(readFileSync(source, 'utf8'), child);

		// The extension copies file provenance from the service graph onto each Studio node.
		const snapshot = { ...graph, architectureName: 'pilot', nodes: graph.nodes.map(node => ({
			...node, sourceFile: node.source.file, sourceLine: node.source.line, hasSource: true,
		})) };
		const projected = projectGraphSnapshotToArchitecture(snapshot, { previousArchitecture: baseline }).architecture;
		const hydrated = hydrateResourceValues(projected, snapshot, values.resources, values.variables);
		const next = inspectedBaseline(hydrated, { fleet: { inspection, loading: false } }, graph.sourceRevision, values.resources);
		const mod = next.resources.find(r => r.kind === 'module');
		const file = values.resources.find(row => row.address === 'module.fleet');
		const location = inspection.variables.find(field => field.name === 'location');
		assert.equal(file.attributes.location.value, updated ? 'westus' : 'eastus');
		assert.equal(mod.localModuleEdits.values.location, file.attributes.location.value);
		assert.equal(inputAccess(mod, inspection, graph.sourceRevision, file, location), undefined);
		assert.ok(inputAccess(mod, inspection, graph.sourceRevision, file, inspection.variables.find(field => field.name === 'credential')));
		const subnet = inspection.variables.find(field => field.name === 'subnet');
		assert.equal(inputAccess(mod, inspection, graph.sourceRevision, file, subnet), undefined);
		const subnetUses = reviewUses(inspection, subnet.name);
		assert.deepEqual(affectedResources(subnetUses), ['azurerm_network_interface.nic']);
		assert.equal(subnetUses[0].path, 'ip_configuration.subnet_id');
		assert.equal(inputDecision(subnet, subnetUses, 'subnet-new').commit, true);
		const uses = reviewUses(inspection, location.name);
		assert.ok(uses.some(use => use.path === 'name' && use.mode === 'expression'));
		assert.equal(uses.filter(use => use.path === 'location').length, 2);
		assert.deepEqual(affectedResources(uses), ['azurerm_resource_group.rg', 'azurerm_virtual_network.net']);
		assert.equal(inputDecision(location, uses, 'westus', false).commit, false);
		assert.equal(inputDecision(location, uses, 'westus', true).commit, true);

		if (step === 'open') {
			firstInspection = inspection;
			history = createHistory(next);
			const machine = next.resources.find(r => r.terraformName === 'vm');
			const terraformExtras = withExtraFieldValue(machine, { kind: 'name' }, 'upper(var.prefix)');
			history = historyReducer(history, { type: 'update', id: machine.id, patch: { terraformExtras } });
			history = historyReducer(history, { type: 'update', id: mod.id, patch: inputPatch(mod, location.name, 'westus') });
			const current = history.present.resources.find(r => r.id === mod.id);
			history = historyReducer(history, { type: 'update', id: mod.id, patch: inputPatch(current, subnet.name, 'subnet-new') });
		} else {
			assert.equal(inspection.moduleRevision, firstInspection.moduleRevision);
			if (updated) {
				assert.ok(inputAccess(mod, firstInspection, graph.sourceRevision, file, firstInspection.variables.find(f => f.name === 'location')));
			}
			history = historyReducer(history, { type: 'rebase', base: baseline, architecture: next, preserveConflicts: true });
			assert.deepEqual(changedFilePayloads(history.present, snapshot, next), []);
			if (step === 'redo') { break; }
			const type = step === 'save' ? 'undo' : 'redo';
			history = historyReducer(history, { type });
			const first = changedFilePayloads(history.present, snapshot, next);
			assert.deepEqual(first.map(file => file.fileName), [type === 'undo' ? 'network.tf' : 'compute.tf']);
			if (type === 'undo') {
				assert.match(first[0].contents, /subnet\s*=\s*"subnet-old"/);
				assert.match(first[0].contents, /location\s*=\s*"westus"/);
			}
			history = historyReducer(history, { type });
			history = historyReducer(history, { type });
		}
		lastBatch = planSaveAllBatch(changedFilePayloads(history.present, snapshot, next), []).batchFiles;
		const names = lastBatch.map(f => f.fileName).sort();
		assert.deepEqual(names, ['compute.tf', 'network.tf']);
		const { previewToken } = await call('previewFocusedSaveBatch', { ...target, files: lastBatch });
		await call('applyFocusedSaveBatch', { ...target, previewToken });
		baseline = adoptSavedFiles(next, history.present, new Set(names));
	}
	console.log('PASS: NIC subnet, shared input, protected field, save, reopen, Undo and Redo');
	const files = lastBatch.map(file => ({ ...file, contents: file.baseContents, baseContents: file.contents }));
	const { previewToken } = await call('previewFocusedSaveBatch', { ...target, files });
	const concurrent = changedCaller.replace('westus', 'centralus');
	writeFileSync(network, concurrent);
	await assert.rejects(call('applyFocusedSaveBatch', { ...target, previewToken }), { message: 'STALE_SOURCE' });
	assert.equal(readFileSync(network, 'utf8'), concurrent);
	assert.equal(readFileSync(compute, 'utf8'), vm.replace('lower(', 'upper('));
	assert.equal(readFileSync(source, 'utf8'), child);
	console.log('PASS: concurrent change stopped both writes');
}

// One framed JSON-RPC request at a time. Only this fixture's child is stopped on timeout.
async function run() {
	mkdirSync(join(project, 'fleet'), { recursive: true });
	writeFileSync(compute, vm);
	writeFileSync(network, caller);
	writeFileSync(source, child);
	const service = spawn(executable, [], {
		windowsHide: true, cwd: root, stdio: ['pipe', 'pipe', 'inherit'],
		env: { SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root, LOCALAPPDATA: root, APPDATA: root,
			CLOUDFORGE_SERVICE_DATA_DIR: join(root, 'data') },
	});
	const stopped = new Promise(resolve => service.once('close', resolve));
	const timer = setTimeout(() => service.kill(), 30000);
	const stream = service.stdout[Symbol.asyncIterator]();
	let sequence = 0;
	let pending = Buffer.alloc(0);
	async function receive() {
		const chunk = await stream.next();
		assert.ok(!chunk.done, 'Service stopped before replying');
		pending = Buffer.concat([pending, chunk.value]);
		assert.ok(pending.length <= 1024 * 1024);
	}
	try {
		await once(service, 'spawn');
		await verify(async (method, params) => {
			const id = String(++sequence);
			const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
			service.stdin.write('Content-Length: ' + body.length + '\r\n\r\n');
			service.stdin.write(body);
			while (!pending.includes('\r\n\r\n')) { await receive(); }
			const split = pending.indexOf('\r\n\r\n');
			const length = Number(/^Content-Length: (\d+)$/.exec(pending.toString('ascii', 0, split))?.[1]);
			assert.ok(Number.isSafeInteger(length) && length > 0 && length < 1024 * 1024);
			const end = split + 4 + length;
			while (pending.length < end) { await receive(); }
			const reply = JSON.parse(pending.toString('utf8', split + 4, end));
			pending = pending.subarray(end);
			assert.equal(reply.id, id);
			if (reply.error) { throw new Error(reply.error.data?.kind ?? reply.error.message); }
			return reply.result;
		});
	} finally {
		service.stdin.end();
		try { await stopped; } finally { clearTimeout(timer); }
	}
}

try {
	await run();
} finally {
	rmSync(root, { recursive: true, force: true });
}
