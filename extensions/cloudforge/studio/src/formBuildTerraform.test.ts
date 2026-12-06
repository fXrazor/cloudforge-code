import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { auditEntry, filledTerraform, type FormBuildFinding } from './formBuildTerraform.ts';
import type { CatalogueEntry } from './model.ts';
import { ensureTypes, setCatalogReader } from './cloudlab-core/catalog/index.ts';

// Load the full provider-schema forms the app loads when a form opens (lists, nested blocks, min items).
setCatalogReader(async file => JSON.parse(readFileSync(new URL('../assets/provider-forms/' + file, import.meta.url), 'utf8')));
await ensureTypes(['azure.json', 'aws.json', 'gcp.json'].flatMap(file => (JSON.parse(readFileSync(new URL('../assets/catalogue/' + file, import.meta.url), 'utf8')) as { entries: CatalogueEntry[] }).entries.map(entry => entry.type)));

const catalogue = (file: string) => JSON.parse(readFileSync(new URL('../assets/catalogue/' + file, import.meta.url), 'utf8')) as { version: string; entries: CatalogueEntry[] };

test('Form Build Terraform: every Azure resource form writes no blanks, flags empty required fields and writes them once filled', () => {
	const { entries } = catalogue('azure.json');
	const findings: FormBuildFinding[] = entries.flatMap(entry => auditEntry(entry, 'azure'));
	const kinds = [...new Set(findings.map(item => item.kind))];
	const summary = kinds.map(kind => { const items = findings.filter(item => item.kind === kind); return kind + ': ' + items.length + ' (e.g. ' + items.slice(0, 5).map(item => item.type + (item.field ? '.' + item.field : '')).join(', ') + ')'; });
	assert.deepEqual(summary, []);
});

for (const [file, provider] of [['aws.json', 'aws'], ['gcp.json', 'gcp']] as const) {
	test('Form Build Terraform: every ' + provider + ' resource form writes no blanks, flags empty required fields and writes them once filled', () => {
		const { entries } = catalogue(file);
		const findings = entries.flatMap(entry => auditEntry(entry, provider));
		const kinds = [...new Set(findings.map(item => item.kind))];
		assert.deepEqual(kinds.map(kind => { const items = findings.filter(item => item.kind === kind); return kind + ': ' + items.length + ' (e.g. ' + items.slice(0, 5).map(item => item.type + (item.field ? '.' + item.field : '')).join(', ') + ')'; }), []);
	});
}

test('Form Build Terraform: name is written only where the provider has a configurable name, and sensitive inputs are declared', () => {
	for (const [file, provider] of [['azure.json', 'azure'], ['aws.json', 'aws'], ['gcp.json', 'gcp']] as const) {
		const { entries } = catalogue(file);
		const withoutName = entries.filter(entry => entry.fields.length && !entry.fields.some(field => field.name === 'name'));
		assert.ok(withoutName.length > 0, provider);
		const code = filledTerraform(withoutName, provider);
		const blocks = code.split(/\n(?=resource ")/).filter(block => block.startsWith('resource "'));
		const named = blocks.filter(block => /^  name\s*=/m.test(block)).map(block => block.split('"')[1]);
		const curated = new Set(entries.filter(entry => entry.curated).map(entry => entry.type));
		assert.deepEqual(named.filter(type => !curated.has(type)), [], provider + ' resources without a name argument');
		const declared = new Set([...code.matchAll(/^variable "([^"]+)"/gm)].map(match => match[1]));
		const used = [...new Set([...code.matchAll(/\bvar\.([A-Za-z_][A-Za-z0-9_-]*)/g)].map(match => match[1]))];
		assert.deepEqual(used.filter(name => !declared.has(name)), [], provider + ' undeclared inputs');
	}
});

test('A new resource starts with the blocks its provider requires (Application Gateway, CodeBuild)', async () => {
	const { formResource } = await import('./formBuildTerraform.ts');
	const find = (file: string, type: string) => catalogue(file).entries.find(entry => entry.type === type)!;
	const gateway = formResource(find('azure.json', 'azurerm_application_gateway'), 'azure');
	for (const type of ['frontend_port', 'frontend_ip_configuration', 'sku', 'backend_address_pool', 'gateway_ip_configuration']) { assert.ok(gateway.blocks.some(block => block.type === type), type); }
	const build = formResource(find('aws.json', 'aws_codebuild_project'), 'aws');
	for (const type of ['artifacts', 'environment', 'source']) { assert.ok(build.blocks.some(block => block.type === type), type); }
});

test('a list with allowed item values is checked per item', async () => {
	const { fieldIssue } = await import('./formDefinition.ts');
	const attribute = { name: 'protocols', type: 'list' as const, description: '', itemOptions: ['NFSV3', 'SMB'] };
	assert.equal(fieldIssue('["NFSV3","SMB"]', attribute), undefined);
	assert.match(fieldIssue('["NFS"]', attribute) ?? '', /Each item must be one of NFSV3, SMB/);
});
