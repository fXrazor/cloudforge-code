import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { personalImport, customSource, inputLiteral, moduleBlock, parseReference } from '../src/modules/reference.ts';

const pins = JSON.parse(readFileSync(new URL('../studio/src/moduleCatalogue.json', import.meta.url), 'utf8'));
const personal = { name: 'network', sourceKind: 'Local', source: './modules/network', provider: 'aws', version: '' };

test('Workbench accepts catalogue pins, rejects arbitrary releases and malformed inputs', () => {
	for (const pin of pins) {
		const [source, version] = pin.typeName.split('@');
		const provider = source.endsWith('/aws') ? 'aws' : source.endsWith('/google') ? 'gcp' : 'azure';
		const ref = { ...personal, sourceKind: 'Registry', provider, source, version };
		assert.deepEqual(parseReference(ref, pins), ref);
		assert.equal(parseReference({ ...ref, version: 'latest' }, pins), undefined);
		assert.equal(parseReference(ref, []), undefined);
		assert.equal(parseReference({ ...ref, provider: provider === 'aws' ? 'azure' : 'aws' }, pins), undefined);
		assert.equal(parseReference({ ...ref, name: 'a"\n}' }, pins), undefined);
	}
	for (const v of [null, 1, {}, 'x', { ...personal, source: 'https://x' }]) {
		assert.equal(parseReference(v, pins), undefined);
	}
});

test('personal sources round trip without an invalid registry version attribute', () => {
	const source = customSource('Git', 'git::https://example.com/org/net.git', 'c'.repeat(40))!;
	const git = { ...personal, sourceKind: 'Git', source };
	for (const ref of [git, personal]) {
		const parsed = parseReference(ref, []);
		assert.deepEqual(parsed, ref);
		assert.equal(moduleBlock(parsed!, {}), 'module "network" {\n  source = "' + ref.source + '"\n}\n');
	}
	assert.equal(parseReference({ ...git, source: source + '&ref=main' }, []), undefined);
	assert.equal(parseReference({ ...git, source: source.replace('example', 'alice:token@example') }, []), undefined);
});

test('literal inputs escape templates and retain structured types', () => {
	assert.equal(inputLiteral('string', '${local.name}'), '"$${local.name}"');
	assert.equal(inputLiteral('bool', 'false'), 'false');
	assert.equal(inputLiteral('number', '1e999'), undefined);
	assert.equal(inputLiteral('list(map(string))', '{}'), undefined);
	assert.equal(inputLiteral('list(map(string))', '[{"name":"web"}]'), '[{"name":"web"}]');
});

test('a personal import accepts only pinned Git or explicit local paths without catalogue access', () => {
	for (const source of ['./modules/../escape', './.', '../private/..', '/absolute', './folder/file?ref=main']) {
		assert.equal(personalImport({ ...personal, source }), undefined);
	}
	assert.equal(personalImport({ ...personal, source: '../shared/network' })?.source, '../shared/network');
	assert.equal(customSource('Git', 'git::https://example.com/net.git', 'main'), undefined);
});

test('personal imports stay available without a standalone public view', () => {
	const { contributes } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
	assert.ok(!contributes.viewsContainers.activitybar.some((view: { id: string }) => view.id === 'cloudforge-modules'));
	assert.equal(contributes.views['cloudforge-modules'], undefined);
	assert.equal(contributes.views.cloudforge.find((view: { id: string }) => view.id === 'cloudforge.modules')?.visibility, 'collapsed');
	for (const command of ['cloudforge.openModuleLibrary', 'cloudforge.removeModuleSource']) {
		assert.ok(contributes.commands.some((entry: { command: string }) => entry.command === command));
	}
});

test('existing pinned references remain readable but cannot enter through personal import', () => {
	assert.ok(pins.length >= 10);
	for (const pin of pins) {
		const [source, version] = pin.typeName.split('@');
		const provider = source.endsWith('/google') ? 'gcp' : source.endsWith('/aws') ? 'aws' : 'azure';
		const ref = { name: 'existing', sourceKind: 'Registry', source, version, provider };
		assert.deepEqual(parseReference(ref, pins), ref);
		assert.equal(personalImport(ref), undefined);
	}
});
