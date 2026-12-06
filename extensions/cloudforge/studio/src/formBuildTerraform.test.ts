import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { auditEntry, filledTerraform, type FormBuildFinding } from './formBuildTerraform.ts';
import type { CatalogueEntry } from './model.ts';

const catalogue = (file: string) => JSON.parse(readFileSync(new URL('../assets/catalogue/' + file, import.meta.url), 'utf8')) as { version: string; entries: CatalogueEntry[] };

test('Form Build Terraform: every Azure resource form writes no blanks, flags empty required fields and writes them once filled', () => {
	const { entries } = catalogue('azure.json');
	const findings: FormBuildFinding[] = entries.flatMap(entry => auditEntry(entry, 'azure')).filter(item => item.kind !== 'needs-required-block');
	const kinds = [...new Set(findings.map(item => item.kind))];
	const summary = kinds.map(kind => { const items = findings.filter(item => item.kind === kind); return kind + ': ' + items.length + ' (e.g. ' + items.slice(0, 5).map(item => item.type + (item.field ? '.' + item.field : '')).join(', ') + ')'; });
	assert.deepEqual(summary, []);
});

for (const [file, provider] of [['aws.json', 'aws'], ['gcp.json', 'gcp']] as const) {
	test('Form Build Terraform: every ' + provider + ' resource form writes no blanks, flags empty required fields and writes them once filled', () => {
		const { entries } = catalogue(file);
		const findings = entries.flatMap(entry => auditEntry(entry, provider)).filter(item => item.kind !== 'needs-required-block');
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
