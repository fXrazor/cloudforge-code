/*---------------------------------------------------------------------------------------------
 *  Form Build Terraform, provider half. Writes the Terraform every catalogue resource form produces
 *  when its required fields are filled, then runs `validate -json` with the real provider and groups
 *  the diagnostics by resource type. No credentials, no plan, no apply: validate never calls the cloud.
 *
 *  Usage (Windows or Linux, OpenTofu or Terraform installed):
 *    node scripts/form-build-terraform.ts --engine "C:\path\tofu.exe" [--provider azure|aws|gcp] [--types azurerm_virtual_network,azurerm_subnet] [--learn-rules]
 *  --learn-rules: read pick-one groups from validate, add them to src/providerRules.data.ts, re-validate until none are new (max 10 rounds).
 *  Output: output/form-build-terraform/<provider>/{main.tf,validate.json,report.md,report.json}
 *--------------------------------------------------------------------------------------------*/
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { filledTerraform } from '../src/formBuildTerraform.ts';
import { ensureTypes, refreshEnhancedDefinitions, setCatalogReader } from '../src/cloudlab-core/catalog/index.ts';
import { providerRuleData } from '../src/providerRules.data.ts';
import { argumentPathAt, mergeOneOf, mergeValue, parseOneOfDiagnostic, parseRetiredDiagnostic, parseValueDiagnostic, type OneOfRule, type ProviderRuleSet, type ValueRule } from '../src/providerRules.ts';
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
const env = { ...process.env, TF_IN_AUTOMATION: '1', TF_INPUT: '0', CHECKPOINT_DISABLE: '1' };
const run = (command: string[]) => spawnSync(engine, command, { cwd: root, env, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
type Diagnostic = { severity: string; summary: string; detail?: string; address?: string; range?: { start: { line: number } } };
let result: { valid: boolean; diagnostics: Diagnostic[] } = { valid: true, diagnostics: [] };
let code: string[] = [];
const typeAt = (line?: number) => { for (let index = (line ?? 1) - 1; index >= 0; index--) { const match = /^resource "([^"]+)"/.exec(code[index] ?? ''); if (match) { return match[1]; } } return '(provider)'; };
const learn = args.includes('--learn-rules');
let rules = providerRuleData.find(set => set.provider === spec.source && set.version === catalogue.version);
if (learn && !rules) { rules = { provider: spec.source, version: catalogue.version, oneOf: {} }; (providerRuleData as ProviderRuleSet[]).push(rules); }
let learnt = 0;
for (let round = 1; round <= (learn ? 10 : 1); round++) {
	fs.writeFileSync(path.join(root, 'main.tf'), header + filledTerraform(entries, provider));
	if (round === 1) {
		console.log('init (' + spec.source + ' ' + catalogue.version + ') …');
		const init = run(['init', '-input=false', '-backend=false', '-no-color']);
		if (init.status !== 0) { console.error(init.stderr || init.stdout); process.exit(1); }
	}
	console.log('validate ' + entries.length + ' resource forms' + (learn ? ' (round ' + round + ')' : '') + ' …');
	const validate = run(['validate', '-json', '-no-color']);
	fs.writeFileSync(path.join(root, 'validate.json'), validate.stdout);
	result = JSON.parse(validate.stdout);
	code = fs.readFileSync(path.join(root, 'main.tf'), 'utf8').split('\n');
	// A syntax error stops validate before it checks anything: never count that as a pass.
	const syntax = result.diagnostics.filter(item => /Invalid character|Argument or block definition required|Invalid argument name|Invalid block definition|Missing newline|Invalid expression|Unclosed/.test(item.summary));
	// A provider crash ("Plugin did not respond") leaves every later resource unchecked: never count that as a pass either.
	const crashed = result.diagnostics.filter(item => /Plugin did not respond/.test(item.summary));
	if (crashed.length) { console.error('The provider crashed during validate: ' + crashed.length + ' resources were left unchecked, starting at ' + typeAt(crashed[0].range?.start.line) + ' (not necessarily the cause). Re-run with TF_LOG=ERROR to find the panic and the resource that caused it, then seed that value in src/providerRules.data.ts.'); process.exit(1); }
	if (syntax.length) { console.error('main.tf has HCL syntax errors, so validate checked nothing:'); for (const item of syntax.slice(0, 10)) { console.error('  ' + typeAt(item.range?.start.line) + ': ' + item.summary + ' ' + (item.detail ?? '')); } process.exit(1); }
	if (!learn || !rules) { break; }
	let added = 0;
	for (const item of result.diagnostics) {
		const type = typeAt(item.range?.start.line);
		if (!type.startsWith(spec.local + '_')) { continue; }
		const retired = parseRetiredDiagnostic(item.summary, item.detail ?? '');
		if (retired !== undefined) { const list = ((rules as { retired?: Record<string, string> }).retired ??= {}); if (!(type in list)) { list[type] = retired; added++; } continue; }
		const rule = parseOneOfDiagnostic(item.summary, item.summary + '\n' + (item.detail ?? ''));
		if (rule && mergeOneOf(rules.oneOf as Record<string, OneOfRule[]>, type, rule)) { added++; continue; }
		const value = parseValueDiagnostic(item.summary, item.detail ?? '');
		const argument = item.range ? argumentPathAt(code, item.range.start.line) : undefined;
		if (value && argument) { const values = ((rules as { values?: Record<string, Record<string, ValueRule>> }).values ??= {}); if (mergeValue(values, type, argument, value)) { added++; } }
	}
	if (added) { refreshEnhancedDefinitions(); }
	learnt += added;
	console.log('  ' + added + ' new pick-one groups and value rules');
	if (!added) { break; }
}
if (learn && rules) {
	const file = path.join(import.meta.dirname, '../src/providerRules.data.ts');
	const text = fs.readFileSync(file, 'utf8');
	const headerEnd = text.indexOf('export const providerRuleData');
	const sets = providerRuleData.map(set => '\t{ provider: ' + JSON.stringify(set.provider).replaceAll('"', "'") + ', version: \'' + set.version + '\', oneOf: {\n' + Object.keys(set.oneOf).sort().map(type => '\t\t' + type + ': [' + set.oneOf[type].map(rule => '{ members: [' + rule.members.map(member => "'" + member + "'").join(', ') + '], exactly: ' + rule.exactly + (rule.together ? ', together: true' : '') + ' }').join(', ') + '],\n').join('') + '\t}' + (set.values && Object.keys(set.values).length ? ', values: {\n' + Object.keys(set.values).sort().map(type => '\t\t' + type + ': ' + JSON.stringify(set.values![type]) + ',\n').join('') + '\t}' : '') + (set.retired && Object.keys(set.retired).length ? ', retired: {\n' + Object.keys(set.retired).sort().map(type => '\t\t' + type + ': ' + JSON.stringify(set.retired![type]) + ',\n').join('') + '\t}' : '') + ' },\n').join('');
	fs.writeFileSync(file, text.slice(0, headerEnd) + 'export const providerRuleData: readonly ProviderRuleSet[] = [\n' + sets + '];\n');
	console.log(learnt + ' pick-one groups and value rules added to src/providerRules.data.ts');
}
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

