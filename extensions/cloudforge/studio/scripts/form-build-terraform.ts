/*---------------------------------------------------------------------------------------------
 *  Form Build Terraform, provider half. Writes the Terraform every catalogue resource form produces
 *  when its required fields are filled, then runs `validate -json` with the real provider and groups
 *  the diagnostics by resource type. No credentials, no plan, no apply: validate never calls the cloud.
 *
 *  Usage (Windows or Linux, OpenTofu or Terraform installed):
 *    node scripts/form-build-terraform.ts --engine "C:\path\tofu.exe" [--provider azure|aws|gcp] [--types azurerm_virtual_network,azurerm_subnet]
 *  Output: output/form-build-terraform/<provider>/{main.tf,validate.json,report.md,report.json}
 *--------------------------------------------------------------------------------------------*/
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { filledTerraform } from '../src/formBuildTerraform.ts';
import { ensureTypes, setCatalogReader } from '../src/cloudlab-core/catalog/index.ts';
import type { CatalogueEntry, Provider } from '../src/model.ts';

const args = process.argv.slice(2);
const option = (name: string) => { const index = args.indexOf('--' + name); return index >= 0 ? args[index + 1] : undefined; };
const engine = option('engine');
const provider = (option('provider') ?? 'azure') as Provider;
const only = option('types')?.split(',').map(item => item.trim()).filter(Boolean);
if (!engine) { console.error('usage: node scripts/form-build-terraform.ts --engine <tofu or terraform path> [--provider azure|aws|gcp] [--types a,b]'); process.exit(2); }
const files: Record<string, { file: string; source: string; local: string; block: string }> = {
	azure: { file: 'azure.json', source: 'hashicorp/azurerm', local: 'azurerm', block: 'provider "azurerm" {\n  features {}\n}\n' },
	aws: { file: 'aws.json', source: 'hashicorp/aws', local: 'aws', block: 'provider "aws" {\n  region = "eu-west-2"\n}\n' },
	gcp: { file: 'gcp.json', source: 'hashicorp/google', local: 'google', block: 'provider "google" {\n  project = "fbt-project"\n  region  = "europe-west2"\n}\n' },
};
const spec = files[provider];
const catalogue = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../assets/catalogue', spec.file), 'utf8')) as { version: string; entries: CatalogueEntry[] };
const entries = catalogue.entries.filter(entry => !only || only.includes(entry.type));
const root = path.resolve(import.meta.dirname, '../output/form-build-terraform', provider);
fs.mkdirSync(root, { recursive: true });
const header = `terraform {\n  required_providers {\n    ${spec.local} = {\n      source  = "${spec.source}"\n      version = "${catalogue.version}"\n    }\n  }\n}\n\n${spec.block}\n`;
// Load the full provider-schema forms the app loads on demand (lists, nested blocks), so the check measures what users see.
setCatalogReader(async file => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../assets/provider-forms', file), 'utf8')));
await ensureTypes(entries.map(entry => entry.type));
fs.writeFileSync(path.join(root, 'main.tf'), header + filledTerraform(entries, provider));
const env = { ...process.env, TF_IN_AUTOMATION: '1', TF_INPUT: '0', CHECKPOINT_DISABLE: '1' };
const run = (command: string[]) => spawnSync(engine, command, { cwd: root, env, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
console.log('init (' + spec.source + ' ' + catalogue.version + ') …');
const init = run(['init', '-input=false', '-backend=false', '-no-color']);
if (init.status !== 0) { console.error(init.stderr || init.stdout); process.exit(1); }
console.log('validate ' + entries.length + ' resource forms …');
const validate = run(['validate', '-json', '-no-color']);
fs.writeFileSync(path.join(root, 'validate.json'), validate.stdout);
const result = JSON.parse(validate.stdout) as { valid: boolean; diagnostics: { severity: string; summary: string; detail?: string; address?: string; range?: { start: { line: number } } }[] };
// Map each diagnostic back to its resource type by the line it points at.
const code = fs.readFileSync(path.join(root, 'main.tf'), 'utf8').split('\n');
const typeAt = (line?: number) => { for (let index = (line ?? 1) - 1; index >= 0; index--) { const match = /^resource "([^"]+)"/.exec(code[index] ?? ''); if (match) { return match[1]; } } return '(provider)'; };
const structural = /Missing required argument|Insufficient .* blocks|Invalid combination of arguments|Conflicting configuration arguments|Unsupported argument|Unsupported block type|Too many .* blocks/;
const rows = result.diagnostics.map(item => ({ type: typeAt(item.range?.start.line), severity: item.severity, kind: structural.test(item.summary) ? 'form' : 'value', summary: item.summary, detail: (item.detail ?? '').replace(/\s+/g, ' ').slice(0, 240) }));
fs.writeFileSync(path.join(root, 'report.json'), JSON.stringify({ provider: spec.source, version: catalogue.version, resources: entries.length, diagnostics: rows }, null, 2));
const byType = new Map<string, typeof rows>(); for (const row of rows) { byType.set(row.type, [...byType.get(row.type) ?? [], row]); }
const form = rows.filter(row => row.kind === 'form');
const lines = [
	'# Form Build Terraform: ' + spec.source + ' ' + catalogue.version, '',
	entries.length + ' resource forms validated. ' + (entries.length - byType.size) + ' passed. ' + byType.size + ' had diagnostics: ' + form.length + ' form-structure problems (missing or one-of arguments, blocks), ' + (rows.length - form.length) + ' value problems (placeholders the provider rejects).', '',
	'## Form-structure problems (fix in Studio)', '', '| Resource type | Problem | Detail |', '| --- | --- | --- |',
	...form.map(row => '| ' + row.type + ' | ' + row.summary + ' | ' + row.detail.replaceAll('|', '/') + ' |'), '',
	'## Value problems (placeholder values; may need field validation in Studio)', '', '| Resource type | Problem | Detail |', '| --- | --- | --- |',
	...rows.filter(row => row.kind === 'value').map(row => '| ' + row.type + ' | ' + row.summary + ' | ' + row.detail.replaceAll('|', '/') + ' |'),
];
fs.writeFileSync(path.join(root, 'report.md'), lines.join('\n'));
console.log(lines[2]); console.log('report: ' + path.join(root, 'report.md'));

