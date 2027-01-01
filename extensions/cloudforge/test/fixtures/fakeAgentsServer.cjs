/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Stands in for Orca's server in agents.test.ts: the same start line, runtime file, local pipe and clean end.
const { createServer } = require('node:net');
const { appendFileSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const dir = process.env.ORCA_USER_DATA;
const endpoint = process.platform === 'win32' ? `\\\\.\\pipe\\cf-agents-${process.pid}` : path.join(dir, 's.sock');
if (process.env.FAKE_AGENTS_FAIL) { console.error('The port is taken.'); process.exit(3); }
// One server for each data folder, as Orca has it.
const lock = path.join(dir, 'lock');
try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { console.error('wb [OrcadInstanceLockError]: Another orcad already owns the data root.'); process.exit(1); }
process.once('exit', () => { rmSync(lock, { force: true }); if (process.platform !== 'win32') { rmSync(endpoint, { force: true }); } });
writeFileSync(path.join(dir, 'environment.json'), JSON.stringify(process.env));
const servers = new Map();
const groups = [];
let next = 1;
const answers = {
	'status.get': () => ({}),
	'settings.get': () => ({ settings: process.env.FAKE_AGENTS_SETTINGS ? JSON.parse(process.env.FAKE_AGENTS_SETTINGS) : {} }),
	'repo.add': p => ({ repo: { id: 'repo:' + p.path } }),
	'projectGroup.list': () => ({ groups }),
	'projectGroup.create': p => { groups.push({ id: 'group:' + p.name, name: p.name }); return { group: groups.at(-1) }; },
	'worktree.list': () => ({ worktrees: [{ id: 'tree', repoId: 'repo:' + path.join(dir, '..', 'hub') }, { id: 'other', repoId: 'repo:other', path: 'C:\\other' }] }),
	'mcpServers.list': () => ({ servers: [...servers].map(([id, name]) => ({ id, name })) }),
	'mcpServers.add': p => {
		if ([...servers.values()].includes(p.config.name)) { throw new Error('This host already has a server named ' + p.config.name); }
		const id = 'mcp' + next++;
		servers.set(id, p.config.name);
		return { server: { id } };
	},
	'mcpServers.remove': p => { servers.delete(p.id); return {}; },
	'pairing.createOffer': () => ({ webClientUrl: 'http://127.0.0.1:4100/web-index.html#pairing=again' })
};
createServer(socket => {
	socket.setEncoding('utf8').on('data', line => {
		const { id, method, params, authToken } = JSON.parse(line);
		appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify([method, params]) + '\n');
		try {
			if (authToken !== 'token') { throw new Error('unauthorized'); }
			socket.write(JSON.stringify({ _keepalive: true }) + '\n' + JSON.stringify({ id, ok: true, result: (answers[method] ?? (() => ({})))(params) }) + '\n');
		} catch (error) {
			socket.write(JSON.stringify({ id, ok: false, error: { message: error.message } }) + '\n');
		}
	});
}).listen(endpoint, () => {
	writeFileSync(path.join(dir, 'orca-runtime.json'), JSON.stringify({ authToken: 'token', pid: process.pid, transports: [{ kind: 'unix', endpoint }, { kind: 'websocket', endpoint: 'ws://127.0.0.1:4100' }] }));
	console.log('starting');
	console.log(JSON.stringify({ type: 'orca_server_ready', pairing: { webClientUrl: 'http://127.0.0.1:4100/web-index.html#pairing=first' } }));
});
process.once('disconnect', () => process.exit(0));
