/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import {
	architectureForFile,
	describeImportCopies,
	findingSummary,
	parseImportCopies,
	parseCreatedProject,
	parseGitInstall,
	parseInspection,
	parseProjectResult,
	repositoryFolderName,
	architectureMarkerName,
	carryArchitectureId,
	linkedArchitectureId,
	localArchitectureFolder,
	matchingArchitectureFolder,
	selectDefaultArchitecture,
	suggestArchitectureName,
	validateCloneUrl,
} from '../src/project/model.ts';

/** The canonical Stage 2 fixtures live in the sibling CloudForge Backend checkout. */
function fixtureDirectory(): string | undefined {
	const fromEnvironment = process.env.CLOUDFORGE_REPO;
	if (fromEnvironment) {
		return join(fromEnvironment, 'docs', 'protocol', 'fixtures', 'stage2');
	}
	for (let directory = resolve(import.meta.dirname); dirname(directory) !== directory; directory = dirname(directory)) {
		const candidate = join(dirname(directory), 'CloudForge-Backend', 'docs', 'protocol', 'fixtures', 'stage2');
		if (existsSync(candidate)) {
			return candidate;
		}
	}
	return undefined;
}

const sample: Record<string, string> = { workspaceId: 'workspace-' + 'a'.repeat(32), workspaceId2: 'workspace-' + 'b'.repeat(32), sha256: 'c'.repeat(64), gitVersion: 'git version 2.47.1.windows.1' };

function fill(value: unknown): unknown {
	if (typeof value === 'string' && value.startsWith('$')) {
		const name = /^\$([A-Za-z0-9]+)/.exec(value)![1];
		return sample[name] + value.slice(name.length + 1);
	}
	if (Array.isArray(value)) {
		return value.map(fill);
	}
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item)]));
	}
	return value;
}

const parsers: Record<string, (value: unknown) => unknown> = {
	openProject: parseProjectResult,
	grantProject: parseProjectResult,
	importRepository: parseProjectResult,
	removeRepository: parseProjectResult,
	inspectRepository: parseInspection,
	installGit: parseGitInstall,
};

test('every Stage 2 fixture result parses', { skip: fixtureDirectory() === undefined && 'CloudForge Backend checkout not found; set CLOUDFORGE_REPO' }, () => {
	const directory = fixtureDirectory()!;
	let checked = 0;
	for (const file of readdirSync(directory).filter(name => name.endsWith('.json'))) {
		const fixture = JSON.parse(readFileSync(join(directory, file), 'utf8'));
		for (const exchange of fixture.exchanges) {
			const parse = parsers[exchange.request?.method];
			if (!parse || !exchange.response.result) {
				continue;
			}
			assert.ok(parse(fill(exchange.response.result)), `${file}: ${exchange.request.method} result did not parse`);
			checked++;
		}
	}
	assert.ok(checked >= 15, `only ${checked} results checked`);
});

test('project results keep repository and architecture links and folder indexes', () => {
	const result = parseProjectResult({
		workspaceId: sample.workspaceId, kind: 'project', displayName: 'Contoso', hasWorkspaceFile: true,
		repositories: [
			{ repositoryId: 'r1', displayName: 'infra', location: 'project', status: 'available', workspaceFolderIndex: 1, remote: 'https://github.com/contoso/infra.git' },
			{ repositoryId: 'r2', displayName: 'old', location: 'external', status: 'missing' },
		],
		architectures: [
			{ architectureId: 'a1', displayName: 'Sandbox', source: 'local' },
			{ architectureId: 'a2', displayName: 'Hub', source: 'repository', repositoryId: 'r1' },
		],
		unimportedFolders: [{ workspaceFolderIndex: 2 }],
		importedArchitectureIds: ['a2'],
	});
	assert.deepEqual(result?.repositories.map(repository => repository.workspaceFolderIndex), [1, undefined]);
	assert.deepEqual(result?.unimportedFolders, [2]);
	assert.deepEqual(result?.importedArchitectureIds, ['a2']);
});

test('project results with unsafe or inconsistent data are refused', () => {
	const base = (): any => ({
		workspaceId: sample.workspaceId, kind: 'project', displayName: 'Contoso', hasWorkspaceFile: true,
		repositories: [{ repositoryId: 'r1', displayName: 'infra', location: 'project', status: 'available', workspaceFolderIndex: 1 }],
		architectures: [{ architectureId: 'a1', displayName: 'Hub', source: 'repository', repositoryId: 'r1' }],
		unimportedFolders: [],
	});
	const cases: Record<string, (value: any) => void> = {
		credentialRemote: value => { value.repositories[0].remote = 'https://user:token@github.com/x.git'; },
		indexOnMissingRepository: value => { value.repositories[0].status = 'missing'; },
		availableWithoutIndex: value => { delete value.repositories[0].workspaceFolderIndex; },
		unknownRepositoryLink: value => { value.architectures[0].repositoryId = 'r9'; },
		localWithRepository: value => { value.architectures[0].source = 'local'; },
		importedUnknownArchitecture: value => { value.importedArchitectureIds = ['a9']; },
		negativeFolderIndex: value => { value.unimportedFolders = [{ workspaceFolderIndex: -1 }]; },
		stage1Shape: value => { value.kind = 'terraform'; },
	};
	assert.ok(parseProjectResult(base()));
	for (const [name, mutate] of Object.entries(cases)) {
		const value = base();
		mutate(value);
		assert.equal(parseProjectResult(value), undefined, name);
	}
});

test('inspections refuse findings that carry values or unsafe paths', () => {
	const inspection = (value: unknown) => parseInspection({
		inspectionId: 'i1', displayName: 'platform-infra', truncated: false,
		terraformRoots: [{ candidateId: 'root-1', displayName: 'hub', rootPath: ['envs', 'hub'], imported: false }],
		findings: [value],
	});
	assert.ok(inspection({ code: 'SENSITIVE_LITERAL', file: 'envs/hub/main.tf', line: 7 }));
	assert.equal(inspection({ code: 'SENSITIVE_LITERAL', file: 'envs/hub/main.tf', line: 7, value: 'sentinel' }), undefined);
	assert.equal(inspection({ code: 'TFVARS_FILE', file: '../outside.tfvars' }), undefined);
	assert.equal(inspection({ code: 'TFVARS_FILE', file: 'C:\\repo\\x.tfvars' }), undefined);
	assert.equal(inspection({ code: 'UNKNOWN', file: 'a.tf' }), undefined);
	assert.equal(findingSummary({ code: 'SENSITIVE_LITERAL', file: 'envs/hub/main.tf', line: 7 }), 'envs/hub/main.tf:7: a secret-like attribute is set to a literal value');
});

test('created projects need a file URI and a workspace file name', () => {
	assert.ok(parseCreatedProject({ folderName: 'Contoso', workspaceFileName: 'Contoso.code-workspace', workspaceFile: 'file:///c%3A/p/Contoso/Contoso.code-workspace' }));
	assert.equal(parseCreatedProject({ folderName: 'Contoso', workspaceFileName: 'Contoso.json', workspaceFile: 'file:///c%3A/p/Contoso.json' }), undefined);
	assert.equal(parseCreatedProject({ folderName: '..', workspaceFileName: 'a.code-workspace', workspaceFile: 'file:///x' }), undefined);
	assert.equal(parseCreatedProject({ folderName: 'Contoso', workspaceFileName: 'Contoso.code-workspace', workspaceFile: 'https://example.com/x' }), undefined);
});

test('clone URLs accept remote forms and refuse local or unsupported ones', () => {
	for (const url of ['https://github.com/contoso/infra.git', 'https://gitlab.contoso.local/group/sub/repo', 'http://git.local/repo', 'ssh://git@bitbucket.org/team/repo.git', 'git@github.com:contoso/infra.git']) {
		assert.equal(validateCloneUrl(url), undefined, url);
	}
	for (const [url, reason] of [['', 'empty'], ['file:///C:/repo', 'scheme'], ['C:\\repos\\infra', 'invalid'], ['ftp://example.com/repo', 'scheme'], ['https://github.com/', 'invalid'], ['https://exa mple.com/repo', 'invalid'], ['https://', 'invalid']]) {
		assert.equal(validateCloneUrl(url), reason, url);
	}
	assert.equal(repositoryFolderName('https://github.com/contoso/infra.git'), 'infra');
	assert.equal(repositoryFolderName('git@github.com:contoso/platform-infra.git/'), 'platform-infra');
	assert.equal(repositoryFolderName('https://example.com/CON'), 'CON');
});

test('suggested architecture names avoid existing names', () => {
	const hub = { candidateId: 'root-1', displayName: 'hub', rootPath: ['envs', 'hub'], imported: false };
	const top = { candidateId: 'root-2', displayName: 'infra', rootPath: [], imported: false };
	assert.equal(suggestArchitectureName(hub, 'infra', new Set()), 'envs hub');
	assert.equal(suggestArchitectureName(hub, 'infra', new Set(['envs hub', 'envs hub 2'])), 'envs hub 3');
	assert.equal(suggestArchitectureName(top, 'platform-infra', new Set(['sandbox'])), 'platform-infra');
});

test('git install results are typed', () => {
	assert.deepEqual(parseGitInstall({ status: 'installed', gitVersion: 'git version 2.47.1' }), { status: 'installed', gitVersion: 'git version 2.47.1' });
	assert.deepEqual(parseGitInstall({ status: 'wingetMissing' }), { status: 'wingetMissing' });
	assert.equal(parseGitInstall({ status: 'installed', gitVersion: 'rm -rf' }), undefined);
	assert.equal(parseGitInstall({ status: 'done' }), undefined);
});

test('local architecture folder comes from sourceRoot and ignores other roots', () => {
	assert.equal(localArchitectureFolder(['architectures', 'one']), 'one');
	assert.equal(localArchitectureFolder(['architectures', 'ProjectTest22']), 'ProjectTest22');
	assert.equal(localArchitectureFolder(['aws']), undefined);
	assert.equal(localArchitectureFolder(['architectures', '..']), undefined);
	assert.equal(localArchitectureFolder(['architectures', 'one', 'extra']), undefined);
	assert.equal(localArchitectureFolder('architectures/one'), undefined);
});

test('architecture marker name is the formatVersion 1 name field', () => {
	assert.equal(architectureMarkerName({ formatVersion: 1, name: 'ProjectTest22' }), 'ProjectTest22');
	assert.equal(architectureMarkerName({ formatVersion: 1, name: 'ProjectTest22', extra: true }), 'ProjectTest22');
	assert.equal(architectureMarkerName({ formatVersion: 2, name: 'ProjectTest22' }), undefined);
	assert.equal(architectureMarkerName({ formatVersion: 1, name: '..' }), undefined);
	assert.equal(architectureMarkerName({ name: 'ProjectTest22' }), undefined);
	assert.equal(architectureMarkerName(null), undefined);
});

test('matchingArchitectureFolder uses the marker name, not the display name as a path', () => {
	const renamed = [
		{ folder: 'sandbox', markerName: 'ProjectTest22' },
		{ folder: 'other', markerName: 'Other' },
	];
	assert.equal(matchingArchitectureFolder('ProjectTest22', 'sandbox', renamed), 'sandbox');
	assert.equal(matchingArchitectureFolder('ProjectTest22', undefined, renamed), 'sandbox');
	assert.equal(matchingArchitectureFolder('ProjectTest22', 'missing', renamed), 'sandbox');
	assert.equal(matchingArchitectureFolder('ProjectTest22', undefined, [
		{ folder: 'ProjectTest22', markerName: 'ProjectTest22' },
	]), 'ProjectTest22');
	assert.equal(matchingArchitectureFolder('ProjectTest22', 'decoy', [
		{ folder: 'decoy', markerName: 'Something else' },
		{ folder: 'sandbox', markerName: 'ProjectTest22' },
	]), 'sandbox');
	assert.equal(matchingArchitectureFolder('ProjectTest22', undefined, [
		{ folder: 'a', markerName: 'ProjectTest22' },
		{ folder: 'b', markerName: 'ProjectTest22' },
	]), undefined);
	assert.equal(matchingArchitectureFolder('ProjectTest22', '..', [
		{ folder: '..', markerName: 'ProjectTest22' },
	]), undefined);
	assert.equal(matchingArchitectureFolder('ProjectTest22', 'sandbox', []), undefined);
});

test('linkedArchitectureId prefers the open canvas, then the architecture the project remembers', () => {
	const architectures = [{ architectureId: 'a' }, { architectureId: 'b' }];
	assert.equal(linkedArchitectureId(architectures, 'a', 'b'), 'b');
	assert.equal(linkedArchitectureId(architectures, 'a', undefined), 'a');
	assert.equal(linkedArchitectureId(architectures, undefined, 'b'), 'b');
	assert.equal(linkedArchitectureId(architectures, 'missing', 'b'), 'b');
	assert.equal(linkedArchitectureId(architectures, 'gone', 'also-gone'), undefined);
	assert.equal(linkedArchitectureId([], 'a', 'b'), undefined);
});

test('carryArchitectureId follows an architecture to its new id by name after a reconnect', () => {
	const before = [{ architectureId: 'w1-architecture-1', displayName: 'Hub' }, { architectureId: 'w1-architecture-2', displayName: 'Spoke' }];
	const after = [{ architectureId: 'w2-architecture-1', displayName: 'Hub' }, { architectureId: 'w2-architecture-2', displayName: 'Spoke' }];
	assert.deepEqual([
		carryArchitectureId(before, after, 'w1-architecture-2'),
		carryArchitectureId(after, after, 'w2-architecture-1'),
		carryArchitectureId(before, after, undefined),
		carryArchitectureId(before, after, 'unknown'),
		carryArchitectureId(before, [...after, { architectureId: 'w2-architecture-3', displayName: 'Spoke' }], 'w1-architecture-2'),
	], ['w2-architecture-2', 'w2-architecture-1', undefined, undefined, undefined]);
});

test('selectDefaultArchitecture prefers remembered available architecture and skips unavailable repos', () => {
	const project = parseProjectResult({
		workspaceId: 'w1',
		kind: 'project',
		displayName: 'Contoso',
		hasWorkspaceFile: true,
		repositories: [
			{ repositoryId: 'r-missing', displayName: 'old-repo', location: 'project', status: 'missing' },
			{ repositoryId: 'r-ok', displayName: 'infra', location: 'project', status: 'available', workspaceFolderIndex: 1 },
		],
		architectures: [
			{ architectureId: 'a-missing', displayName: 'Gone', source: 'repository', repositoryId: 'r-missing' },
			{ architectureId: 'a-local', displayName: 'Sandbox', source: 'local' },
			{ architectureId: 'a-hub', displayName: 'Hub Network', source: 'repository', repositoryId: 'r-ok' },
		],
		unimportedFolders: [],
	})!;

	// Falls back to first available (skipping missing repo architecture).
	assert.equal(selectDefaultArchitecture(project)?.architectureId, 'a-local');
	// Remembers previously opened architecture case-insensitively across grant ID changes.
	assert.equal(selectDefaultArchitecture(project, 'hub network')?.architectureId, 'a-hub');
	// Ignores remembered architecture whose repo is currently unavailable.
	assert.equal(selectDefaultArchitecture(project, 'Gone')?.architectureId, 'a-local');
	// Empty project returns undefined.
	const empty = parseProjectResult({
		workspaceId: 'w2',
		kind: 'project',
		displayName: 'Empty',
		hasWorkspaceFile: true,
		repositories: [],
		architectures: [],
		unimportedFolders: [],
	})!;
	assert.equal(selectDefaultArchitecture(empty), undefined);
});

test('import copies report what was copied, left behind and missing', () => {
	const reports = parseImportCopies({
		copies: [
			{
				architectureId: 'workspace-1-architecture-3', copiedFiles: 4,
				skipped: [{ path: 'terraform.tfstate', reason: 'state' }, { path: 'prod.tfvars', reason: 'tfvars' }, { path: '.terraform', reason: 'hidden' }, { path: 'x', reason: 'bogus' }],
				outsideModuleSources: ['main.tf', 'bad\u0000name'],
			},
			{ architectureId: 'a\u0000b', copiedFiles: 1 },
			{ architectureId: 'workspace-1-architecture-4', copiedFiles: -1 },
		],
	});
	assert.deepStrictEqual(reports, [{
		architectureId: 'workspace-1-architecture-3', copiedFiles: 4,
		skippedReasons: ['state', 'tfvars', 'hidden'], outsideModuleSources: ['main.tf'],
	}]);
	const outcome = describeImportCopies(reports);
	assert.equal(outcome.info, 'Copied 4 files into the project. State files stayed in the repository and were not copied. .tfvars files were left out.');
	assert.match(outcome.warning ?? '', /Module sources in main\.tf point outside the copied folder/);
	assert.deepStrictEqual(parseImportCopies({}), []);
	assert.deepStrictEqual(describeImportCopies([{ architectureId: 'a', copiedFiles: 1, skippedReasons: [], outsideModuleSources: [] }]), { info: 'Copied 1 file into the project.' });
});

test('architectureForFile finds the architecture whose folder holds the file, not the open one', () => {
	const local = (architectureId: string, displayName: string) => ({ architectureId, displayName, source: 'local' as const });
	const linked = (architectureId: string, repositoryId: string) => ({ architectureId, displayName: architectureId, source: 'repository' as const, repositoryId });
	const repository = (repositoryId: string, workspaceFolderIndex: number) => ({ repositoryId, displayName: repositoryId, location: 'external' as const, status: 'available' as const, workspaceFolderIndex });
	const project = {
		architectures: [local('vm', 'linux-vm'), local('one', 'Project One Architecture 1'), linked('net', 'r1'), linked('a', 'r2'), linked('b', 'r2')],
		repositories: [repository('r1', 1), repository('r2', 2)],
	};
	const folders = ['E:\\Work\\architectures\\Test', 'E:\\repos\\net', 'E:\\repos\\pair'];
	const find = (file: string) => architectureForFile(file, project, folders[0], index => folders[index])?.architectureId;

	assert.equal(find('E:\\Work\\architectures\\Test\\architectures\\Project One Architecture 1\\providers.tf'), 'one');
	assert.equal(find('e:\\work\\architectures\\test\\Architectures\\linux-vm\\modules\\disk\\main.tf'), 'vm');
	assert.equal(find('E:\\repos\\net\\infra\\main.tf'), 'net');
	// Two architectures share this repository, so the path alone cannot tell.
	assert.equal(find('E:\\repos\\pair\\main.tf'), undefined);
	assert.equal(find('E:\\repos\\network\\main.tf'), undefined);
	assert.equal(find('E:\\Work\\architectures\\Test\\architectures\\gone\\main.tf'), undefined);
	assert.equal(find('E:\\Elsewhere\\architectures\\linux-vm\\main.tf'), undefined);
	assert.equal(architectureForFile('/p/architectures/linux-vm/main.tf', project, '/p', () => undefined)?.architectureId, 'vm');
	assert.equal(architectureForFile('/p/architectures/linux-vm/main.tf', project, undefined, () => undefined), undefined);
});

test('adopted Terraform files belong only to their exact service-reported root after reopen', () => {
	const parse = (root: string[]) => parseProjectResult({
		workspaceId: 'w1', kind: 'project', displayName: 'demo', hasWorkspaceFile: true, repositories: [], unimportedFolders: [],
		architectures: [
			{ architectureId: 'a1', displayName: 'main', source: 'local', adoptedRoot: [] },
			{ architectureId: 'a2', displayName: 'prod', source: 'local', adoptedRoot: root }
		]
	});
	const project = parse(['env', 'prod'])!;
	const owner = (relative: string) => architectureForFile('/demo/' + relative, project, '/demo', () => undefined)?.architectureId;
	assert.equal(owner('main.tf'), 'a1');
	assert.equal(owner('env/Prod/providers.tf'), 'a2');
	assert.equal(owner('env/dev/main.tf'), undefined);
	assert.equal(owner('env/prod/modules/child/main.tf'), undefined);
	assert.equal(owner('architectures/prod/main.tf'), undefined);
	assert.equal(parse(['..']), undefined);
});
