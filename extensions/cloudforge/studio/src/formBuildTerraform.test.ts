import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { auditEntry, type FormBuildFinding } from './formBuildTerraform.ts';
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
