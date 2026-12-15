/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	availableOnlinePackages, catalogueIndexNeedsReload, createTemplateClient, describeProviderFit, parseOnlineTemplateDownload, parseOnlineTemplatePackagePage, parseTemplateCompatibility, parseTemplateDetails, parseTemplateImport, parseTemplateStorePath, shareInFlight,
	parseTemplateList, parseTemplateSummary, templateErrorMessage, type ServiceCall
} from '../src/templates/model.ts';

const AZ = 'registry.terraform.io/hashicorp/azurerm';

// Shapes as `service/src/templates/service.rs` serializes them.
const summary = {
	id: 'cloudforge.azure.hub-spoke', name: 'Azure hub and spoke', version: '1.0.0', summary: 'Hub VNet with two peered spokes.',
	templateType: 'architecture', providers: ['azure'], categories: ['networking'], difficulty: 'intermediate',
	certifications: ['az-104'], tags: ['hub-spoke'], lifecycle: 'experimental', publisher: 'CloudForge', license: 'MIT',
	resourceCount: 9, compatibility: { [AZ]: '~> 4.0' }, source: 'builtin', trust: 'official', availability: 'downloaded',
	hasLayout: true, hasParameters: false, highRiskFindings: 0
};

const page = {
	templates: [summary, { ...summary, id: 'BAD ID' }],
	total: 2, offset: 0,
	facets: { providers: { azure: 2 }, difficulties: { intermediate: 2 }, unknownFacet: { x: 1 } },
	sources: [
		{ id: 'builtin', name: 'Built-in', trust: 'official', templateCount: 12, offline: true, removable: false },
		{ id: 'local', name: 'Imported', trust: 'local', templateCount: 0, offline: true, removable: true }
	]
};

test('templateStorePath accepts only an absolute directory', () => {
	assert.deepEqual(parseTemplateStorePath({ path: 'C:\\Users\\dale\\AppData\\Local\\CloudForge\\service\\templates' }), { path: 'C:\\Users\\dale\\AppData\\Local\\CloudForge\\service\\templates' });
	assert.deepEqual(parseTemplateStorePath({ path: '/var/lib/cloudforge/templates' }), { path: '/var/lib/cloudforge/templates' });
	assert.equal(parseTemplateStorePath({ path: 'templates' }), undefined);
	assert.equal(parseTemplateStorePath({ path: 'C:\\CloudForge\\..\\Windows' }), undefined);
	assert.equal(parseTemplateStorePath({ path: '' }), undefined);
	assert.equal(parseTemplateStorePath({}), undefined);
});

test('parses a listTemplates page and drops malformed templates', () => {
	const parsed = parseTemplateList(page);
	assert.ok(parsed);
	assert.equal(parsed.templates.length, 1);
	assert.equal(parsed.templates[0].compatibility[AZ], '~> 4.0');
	assert.deepEqual(parsed.facets.providers, { azure: 2 });
	assert.equal('unknownFacet' in parsed.facets, false);
	assert.equal(parsed.sources[1].removable, true);
	assert.equal(parseTemplateList({ ...page, sources: 'x' }), undefined);
	assert.equal(parseTemplateList({ ...page, templates: 'x' }), undefined);
});

test('refuses summaries with unknown enums or bad versions', () => {
	assert.ok(parseTemplateSummary(summary));
	assert.equal(parseTemplateSummary({ ...summary, difficulty: 'expert' }), undefined);
	assert.equal(parseTemplateSummary({ ...summary, version: 'latest' }), undefined);
	assert.equal(parseTemplateSummary({ ...summary, trust: 'root' }), undefined);
	assert.equal(parseTemplateSummary({ ...summary, compatibility: { [AZ]: 4 } }), undefined);
	assert.equal(parseTemplateSummary({ ...summary, id: '../x' }), undefined);
});

const details = {
	summary, manifest: {}, archiveSha256: 'a'.repeat(64), readme: '# Hub and spoke',
	terraformFiles: [{ fileName: 'versions.tf', contents: 'terraform {}' }, { fileName: 'main.tf', contents: '' }],
	addresses: ['azurerm_resource_group.hub'], variables: ['location'], layout: { nodes: {} }, parameters: null,
	problems: [{ code: 'LICENSE_MISSING', severity: 'warning', message: 'No licence file.' }],
	findings: [{ code: 'MODULE_REMOTE_SOURCE', risk: 'notice', file: 'main.tf', line: 3, message: 'Remote module.' }],
	usable: true
};

test('parses template details and refuses unsafe file names', () => {
	const parsed = parseTemplateDetails(details);
	assert.ok(parsed);
	assert.equal(parsed.terraformFiles.length, 2);
	assert.equal(parsed.findings[0].line, 3);
	assert.equal('parameters' in parsed, false);
	assert.deepEqual(parsed.layout, { nodes: {} });
	assert.equal(parsed.changelog, undefined);
	assert.equal(parseTemplateDetails({ ...details, changelog: '# Changelog\n\n## 1.1.0\n\n- Added tags.\n' })?.changelog, '# Changelog\n\n## 1.1.0\n\n- Added tags.\n');
	assert.equal(parseTemplateDetails({ ...details, terraformFiles: [{ fileName: '../main.tf', contents: '' }] }), undefined);
	assert.equal(parseTemplateDetails({ ...details, archiveSha256: 'xyz' }), undefined);
	assert.equal(parseTemplateDetails({ ...details, findings: [{ code: 'X', risk: 'critical', file: 'a', message: '' }] }), undefined);
});

test('compatibility never reports compatible when a row conflicts', () => {
	const report = {
		templateId: summary.id, version: '1.0.0', workspaceId: 'w', architectureId: 'a', sourceRevision: 'b'.repeat(64),
		compatible: true, unknownResourceTypes: [], highRiskFindings: 0,
		providers: [{ provider: 'hashicorp/azurerm', templateConstraint: '~> 4.0', status: 'conflictWithLock', locked: '5.14.0' }]
	};
	const parsed = parseTemplateCompatibility(report);
	assert.ok(parsed);
	assert.equal(parsed.compatible, false);
	assert.equal(parsed.providers[0].locked, '5.14.0');
	assert.match(describeProviderFit(parsed.providers[0]), /needs ~> 4\.0, but this project is locked to 5\.14\.0/);
	assert.equal(parseTemplateCompatibility({ ...report, providers: [{ provider: 'x', status: 'maybe' }] }), undefined);
	assert.match(describeProviderFit({ provider: 'hashicorp/random', status: 'notInProject' }), /random: not used/);
});

test('parses both import outcomes', () => {
	const added = parseTemplateImport({ imported: true, outcome: 'added', templateId: 'example.team.net', version: '1.0.0', summary: { ...summary, id: 'example.team.net', source: 'local', trust: 'local' }, problems: [], findings: [] });
	assert.ok(added && added.imported && added.summary.source === 'local');
	const blocked = parseTemplateImport({ imported: false, reason: 'HIGH_RISK_NOT_ACCEPTED', templateId: 'example.team.net', version: '1.0.0', problems: [], findings: [{ code: 'PROVISIONER', risk: 'high', file: 'main.tf', message: 'Runs a command.' }] });
	assert.ok(blocked && !blocked.imported && blocked.findings[0].risk === 'high');
	assert.equal(parseTemplateImport({ imported: true, outcome: 'merged', templateId: 'example.team.net', version: '1.0.0', summary }), undefined);
});

test('client sends only documented params, validates ids, and maps faults to plain text', async () => {
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const replies: Record<string, unknown> = { listTemplates: page, listTemplateSources: { sources: page.sources }, removeCachedTemplate: { removed: true } };
	const call: ServiceCall = async <T>(method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === 'importTemplatePackageFile') {
			return { ok: false as const, error: { code: 'TEMPLATE_EXISTS' } };
		}
		return { ok: true as const, value: replies[method] as T };
	};
	const client = createTemplateClient(call);
	const listed = await client.list({ query: 'hub', providers: ['azure'], categories: [], sort: 'name' });
	assert.ok(listed.ok);
	assert.deepEqual(calls[0], { method: 'listTemplates', params: { query: 'hub', providers: ['azure'], sort: 'name' } });

	const bad = await client.details('../etc');
	assert.equal(bad.ok, false);
	assert.equal(calls.length, 1, 'invalid ids never reach the service');

	const imported = await client.importFile({ replace: true });
	assert.deepEqual(calls[1], { method: 'importTemplatePackageFile', params: { replace: true } });
	assert.ok(!imported.ok && imported.message === templateErrorMessage('TEMPLATE_EXISTS'));

	const sources = await client.sources();
	assert.ok(sources.ok && sources.value.length === 2);
	const removed = await client.remove('example.team.net', '1.0.0');
	assert.ok(removed.ok);

	// A reply that does not match the contract is a service error, not data.
	replies.listTemplates = { templates: 'nope' };
	const broken = await client.list();
	assert.ok(!broken.ok && broken.code === 'SERVICE_ERROR');
});

test('Q07: removeOnline routes to removeOnlineTemplatePackage, remove() to removeCachedTemplate', async () => {
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const call: ServiceCall = async <T>(method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		return { ok: true as const, value: { removed: true } as T };
	};
	const client = createTemplateClient(call);

	const online = await client.removeOnline('example.team.net', '1.0.0');
	assert.ok(online.ok);
	assert.deepEqual(calls[0], { method: 'removeOnlineTemplatePackage', params: { templateId: 'example.team.net', version: '1.0.0' } });

	const cached = await client.remove('example.team.net', '1.0.0');
	assert.ok(cached.ok);
	assert.deepEqual(calls[1], { method: 'removeCachedTemplate', params: { templateId: 'example.team.net', version: '1.0.0' } });

	// Invalid ids never reach the service.
	const bad = await client.removeOnline('../etc', '1.0.0');
	assert.equal(bad.ok, false);
	assert.equal(calls.length, 2, 'invalid ids never reach the service');
});

test('Q08: parseOnlineTemplatePackagePage keeps entries and skips malformed ones', () => {
	const page = parseOnlineTemplatePackagePage({
		packages: [
			{ templateId: 'example.team.net', version: '1.0.0', name: 'Hub', summary: 'A hub', availability: 'downloaded' },
			{ templateId: 'example.team.net', version: '2.0.0', name: 'Hub 2', summary: 'A newer hub', availability: 'notDownloaded' },
			{ templateId: '../bad', version: '1.0.0', name: 'Bad', summary: 'x', availability: 'downloaded' },
		],
		total: 2, offset: 0,
	});
	assert.ok(page);
	assert.equal(page.packages.length, 2, 'the malformed id is skipped');
	assert.equal(page.packages[1].availability, 'notDownloaded');
	assert.equal(parseOnlineTemplatePackagePage({ packages: 'nope', total: 0, offset: 0 }), undefined);
	const shelf = availableOnlinePackages(page);
	assert.equal(shelf.total, 1);
	assert.equal(shelf.packages[0].version, '2.0.0');
	assert.equal(availableOnlinePackages(undefined).total, 0);
	const report = { state: 'unchanged' as const, message: '', templateCount: 1, downloaded: 0, failed: [] };
	assert.equal(catalogueIndexNeedsReload(undefined), false);
	assert.equal(catalogueIndexNeedsReload(report), false);
	assert.equal(catalogueIndexNeedsReload({ ...report, state: 'updated' }), true);
	assert.equal(catalogueIndexNeedsReload({ ...report, downloaded: 1 }), true);
});

test('one catalogue download is shared until it settles', async () => {
	const flights = new Map<string, Promise<string>>();
	let started = 0;
	let release: (value: string) => void = () => undefined;
	const first = shareInFlight(flights, 'example.team.net@1.0.0', () => {
		started += 1;
		return new Promise(resolve => { release = resolve; });
	});
	const second = shareInFlight(flights, 'example.team.net@1.0.0', () => {
		started += 1;
		return Promise.resolve('other');
	});
	const other = shareInFlight(flights, 'example.team.net@2.0.0', () => {
		started += 1;
		return Promise.resolve('two');
	});
	assert.equal(first, second);
	assert.equal(started, 2);
	release('one');
	assert.equal(await first, 'one');
	assert.equal(await second, 'one');
	assert.equal(await other, 'two');
	const again = shareInFlight(flights, 'example.team.net@1.0.0', () => {
		started += 1;
		return Promise.resolve('retry');
	});
	assert.equal(await again, 'retry');
	assert.equal(started, 3);

	const failing = new Map<string, Promise<string>>();
	const rejected = shareInFlight(failing, 'bad', () => Promise.reject(new Error('offline')));
	await assert.rejects(rejected, /offline/);
	const retried = shareInFlight(failing, 'bad', () => Promise.resolve('back'));
	assert.equal(await retried, 'back');
});

test('Q09: parseOnlineTemplateDownload separates success from failure', () => {
	const ok = parseOnlineTemplateDownload({ templateId: 'example.team.net', version: '2.0.0', downloaded: true, outcome: 'downloaded' });
	assert.ok(ok && ok.downloaded && ok.outcome === 'downloaded');
	const fail = parseOnlineTemplateDownload({ templateId: 'example.team.net', version: '2.0.0', downloaded: false, code: 'PACKAGE_UNREACHABLE', message: 'offline' });
	assert.ok(fail && !fail.downloaded && fail.code === 'PACKAGE_UNREACHABLE');
	assert.equal(parseOnlineTemplateDownload({ templateId: 'example.team.net', version: '2.0.0', downloaded: true, outcome: 'bogus' }), undefined);
});

test('Q08/Q09: client routes listOnline and downloadOnline to the documented methods', async () => {
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	const call: ServiceCall = async <T>(method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		const value = method === 'listOnlineTemplatePackages'
			? { packages: [], total: 0, offset: 0 }
			: { templateId: 'example.team.net', version: '2.0.0', downloaded: true, outcome: 'unchanged' };
		return { ok: true as const, value: value as T };
	};
	const client = createTemplateClient(call);

	const listed = await client.listOnline({ limit: 50 });
	assert.ok(listed.ok);
	assert.deepEqual(calls[0], { method: 'listOnlineTemplatePackages', params: { limit: 50 } });

	const downloaded = await client.downloadOnline('example.team.net', '2.0.0');
	assert.ok(downloaded.ok);
	assert.deepEqual(calls[1], { method: 'downloadOnlineTemplatePackage', params: { templateId: 'example.team.net', version: '2.0.0' } });

	const bad = await client.downloadOnline('../etc', '2.0.0');
	assert.equal(bad.ok, false);
	assert.equal(calls.length, 2, 'invalid ids never reach the service');
});

test('save and export replies are parsed strictly', async () => {
	const { parseTemplateSave, parseTemplateExport } = await import('../src/templates/model.ts');
	assert.deepEqual(parseTemplateSave({ saved: true, outcome: 'added', templateId: 'mine.hub', version: '1.0.0', resourceCount: 3, problems: [], findings: [] }),
		{ saved: true, outcome: 'added', templateId: 'mine.hub', version: '1.0.0', resourceCount: 3, problems: [] });
	const refused = parseTemplateSave({ saved: false, reason: 'SECRET_IN_TERRAFORM', templateId: 'mine.hub', version: '1.0.0', problems: [], findings: [{ code: 'SENSITIVE_LITERAL', risk: 'notice', file: 'main.tf', line: 4, message: 'x' }] });
	assert.equal(refused?.saved, false);
	assert.equal(parseTemplateSave({ saved: false, reason: 'SOMETHING_ELSE', templateId: 'mine.hub', version: '1.0.0' }), undefined);
	const bytes = Buffer.from('PK\u0003\u0004 hello');
	const exported = parseTemplateExport({ templateId: 'mine.hub', version: '1.0.0', fileName: 'mine.hub-1.0.0.cftemplate.zip', sha256: 'a'.repeat(64), bytes: bytes.length, packageBase64: bytes.toString('base64') });
	assert.equal(exported?.fileName, 'mine.hub-1.0.0.cftemplate.zip');
	assert.deepEqual(Buffer.from(exported!.bytes), bytes);
	assert.equal(parseTemplateExport({ fileName: '../x.cftemplate.zip', sha256: 'a'.repeat(64), bytes: 1, packageBase64: 'AA==' }), undefined);
	assert.equal(parseTemplateExport({ fileName: 'x.cftemplate.zip', sha256: 'a'.repeat(64), bytes: 9, packageBase64: 'AA==' }), undefined);
});

test('library page messages for My Library actions are checked', async () => {
	const { parseLibraryMessage } = await import('../src/templates/libraryProtocol.ts');
	assert.deepEqual(parseLibraryMessage({ type: 'exportPackage', templateId: 'mine.hub', version: '1.0.0' }), { type: 'exportPackage', templateId: 'mine.hub', version: '1.0.0' });
	assert.deepEqual(parseLibraryMessage({ type: 'newVersion', templateId: 'mine.hub', version: '1.0.0' }), { type: 'newVersion', templateId: 'mine.hub', version: '1.0.0' });
	assert.equal(parseLibraryMessage({ type: 'editDetails', templateId: '../x', version: '1.0.0' }), undefined);
	assert.deepEqual(parseLibraryMessage({ type: 'createFromArchitecture' }), { type: 'createFromArchitecture' });
	assert.deepEqual(parseLibraryMessage({ type: 'downloadOnline', templateId: 'example.team.net', version: '2.0.0' }), { type: 'downloadOnline', templateId: 'example.team.net', version: '2.0.0' });
	assert.equal(parseLibraryMessage({ type: 'downloadOnline', templateId: '../etc', version: '2.0.0' }), undefined);
	assert.deepEqual(parseLibraryMessage({ type: 'openExternal', url: 'https://learn.microsoft.com/en-us/azure/architecture/' }), { type: 'openExternal', url: 'https://learn.microsoft.com/en-us/azure/architecture/' });
	assert.equal(parseLibraryMessage({ type: 'openExternal', url: 'http://example.com' }), undefined);
	assert.equal(parseLibraryMessage({ type: 'openExternal', url: 'javascript:alert(1)' }), undefined);
	assert.equal(parseLibraryMessage({ type: 'openExternal', url: 'https://user:pass@example.com' }), undefined);
});

test('parseTemplateDetails extracts safe HTTPS documentation references and drops unsafe URLs', async () => {
	const { parseTemplateDetails, isSafeDocsUrl } = await import('../src/templates/model.ts');
	assert.equal(isSafeDocsUrl('https://docs.aws.amazon.com/vpc/latest/userguide/'), true);
	assert.equal(isSafeDocsUrl('http://docs.aws.amazon.com/'), false);
	assert.equal(isSafeDocsUrl('file:///etc/passwd'), false);
	const details = parseTemplateDetails({
		summary: {
			id: 'cloudforge.azure.basic-vnet', name: 'Azure Basic VNet', version: '1.0.0', summary: 'VNet',
			templateType: 'component', providers: ['azure'], categories: ['networking'], difficulty: 'beginner',
			certifications: [], tags: ['vnet'], lifecycle: 'stable', publisher: 'CloudForge', license: 'MIT',
			resourceCount: 1, compatibility: { 'registry.terraform.io/hashicorp/azurerm': '~> 4.0' },
			source: 'builtin', trust: 'official', hasLayout: true, hasParameters: true, highRiskFindings: 0,
		},
		manifest: {
			'x-estimatedCost': 'Traffic only.',
			source: {
				references: [
					{ title: 'Azure VNet docs', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview', relationship: 'documentation' },
					{ title: 'Bad link', url: 'javascript:alert(1)' },
					{ title: 'Duplicate', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview' },
				],
			},
		},
		archiveSha256: 'a'.repeat(64),
		terraformFiles: [{ fileName: 'main.tf', contents: 'resource "azurerm_resource_group" "rg" {}' }],
		addresses: ['azurerm_resource_group.rg'],
		variables: [],
		problems: [],
		findings: [],
		usable: true,
	});
	assert.equal(details?.estimatedCost, 'Traffic only.');
	assert.deepEqual(details?.references, [
		{ title: 'Azure VNet docs', url: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview', relationship: 'documentation' },
	]);
});
