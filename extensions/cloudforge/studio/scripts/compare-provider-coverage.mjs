/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Provider coverage and schema-vs-form verification:
//   node scripts/compare-provider-coverage.mjs [--offline] [--write] [--schemas <capture-dir>]
// --write regenerates docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md (core tables).
// --schemas <dir> compares every bundled resource and data-source form against captured
// Terraform `providers schema -json` files (inputs, types, required, sensitive, outputs, help text)
// and exits non-zero on any schema mismatch.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { azureResources } from '../src/cloudlab-core/catalog/azure.ts';
import { awsResources } from '../src/cloudlab-core/catalog/aws.ts';
import { googleResources } from '../src/cloudlab-core/catalog/google.ts';
import { providerSchemaAttributes } from './provider-schema-definition.ts';

const base = new URL('../assets/provider-forms/', import.meta.url);
const offline = process.argv.includes('--offline');
const write = process.argv.includes('--write');
const schemasFlag = process.argv.indexOf('--schemas');
const schemasDir = schemasFlag >= 0 && process.argv[schemasFlag + 1] ? path.resolve(process.argv[schemasFlag + 1]) : undefined;
const semver = v => v.split('.').map(Number);
const cmp = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const providers = ['azurerm', 'aws', 'google', 'azuread', 'kubernetes'];
const latest = {};
for (const p of providers) {
	if (offline) { latest[p] = 'unknown (offline)'; continue; }
	try {
		const res = await fetch(`https://registry.terraform.io/v1/providers/hashicorp/${p}/versions`, { signal: AbortSignal.timeout(20000) });
		const j = await res.json();
		latest[p] = j.versions.map(v => v.version).sort(cmp).at(-1);
	} catch { latest[p] = 'unknown (fetch failed)'; }
}
const lists = { azurerm: azureResources, aws: awsResources, google: googleResources, azuread: [], kubernetes: [] };
let md = `# Provider Coverage Comparison — Terraform Registry vs CloudForge\n\n**Generated:** \`node scripts/compare-provider-coverage.mjs --write\` (core tables; batch narrative maintained by hand).\n\n| Provider | Captured schema | Latest registry | Resources | Data sources | Curated | Curated % |\n|---|---|---|---:|---:|---:|---:|\n`;
const serviceTables = {};
for (const p of providers) {
	const list = lists[p];
	const j = JSON.parse(readFileSync(new URL(p + '/resources.json', base), 'utf8'));
	const dsPath = fileURLToPath(new URL(p + '/data-sources.json', base));
	const dsCount = existsSync(dsPath) ? JSON.parse(readFileSync(dsPath, 'utf8')).dataSources.length : 0;
	md += `| ${p} | ${j.version} | ${latest[p]} | ${j.resources.length} | ${dsCount} | ${list.length} | ${(100 * list.length / j.resources.length).toFixed(1)}% |\n`;
	const curated = new Set(list.map(r => r.type)); const by = {};
	for (const r of j.resources) { const s = r.service || '?'; by[s] = by[s] || { t: 0, c: 0 }; by[s].t++; if (curated.has(r.type)) by[s].c++; }
	serviceTables[p] = Object.entries(by).sort((a, b) => b[1].t - a[1].t);
}
for (const [p, rows] of Object.entries(serviceTables)) {
	md += `\n### ${p}\n| Service | Curated | Generated |\n|---|---:|---:|\n`;
	for (const [s, v] of rows) md += `| ${s} | ${v.c} | ${v.t} |\n`;
}

function flattenInputs(attrs, prefix = '', out = new Map()) {
	for (const a of attrs ?? []) {
		if (a.readOnly) continue;
		const key = prefix ? `${prefix}.${a.name}` : a.name;
		if (a.type === 'block') {
			flattenInputs(a.children, key, out);
		} else {
			out.set(key, a);
		}
	}
	return out;
}

if (schemasDir) {
	const totals = {
		resources: 0, dataSources: 0, missingResources: 0, missingDataSources: 0,
		inputs: 0, missingInputs: 0, extraInputs: 0,
		bools: 0, wrongBools: 0, strings: 0, wrongStrings: 0, numbers: 0, wrongNumbers: 0,
		requiredDiff: 0, sensitiveMissing: 0, outputs: 0, missingOutputs: 0, missingHelp: 0,
	};
	const failures = [];
	for (const p of providers) {
		const resFile = JSON.parse(readFileSync(new URL(p + '/resources.json', base), 'utf8'));
		const dsPath = fileURLToPath(new URL(p + '/data-sources.json', base));
		const dsFile = existsSync(dsPath) ? JSON.parse(readFileSync(dsPath, 'utf8')) : { dataSources: [] };
		const schemaPath = path.join(schemasDir, `${p}-${resFile.version}`, 'schema.json');
		if (!existsSync(schemaPath)) {
			console.warn(`Skipping schema check for ${p}@${resFile.version}: ${schemaPath} not found`);
			continue;
		}
		const raw = JSON.parse(readFileSync(schemaPath, 'utf8'));
		const provSchema = raw.provider_schemas[`registry.terraform.io/hashicorp/${p}`];
		const compareGroup = (kind, schemaMap, formList) => {
			const byType = new Map(formList.map(item => [item.type, item]));
			for (const [type, entry] of Object.entries(schemaMap ?? {})) {
				if (kind === 'resource') totals.resources++; else totals.dataSources++;
				const form = byType.get(type);
				if (!form) {
					if (kind === 'resource') totals.missingResources++; else totals.missingDataSources++;
					failures.push(`missing ${kind}: ${type}`);
					continue;
				}
				const expected = flattenInputs(providerSchemaAttributes(entry.block, [], []));
				const actual = flattenInputs(form.attributes);
				for (const [key, exp] of expected) {
					totals.inputs++;
					if (exp.type === 'bool') totals.bools++;
					if (exp.type === 'string') totals.strings++;
					if (exp.type === 'number') totals.numbers++;
					const got = actual.get(key);
					if (!got) { totals.missingInputs++; failures.push(`missing input: ${kind} ${type}.${key}`); continue; }
					if (exp.type === 'bool' && got.type !== 'bool') { totals.wrongBools++; failures.push(`wrong bool: ${type}.${key} got ${got.type}`); }
					if (exp.type === 'string' && got.type !== 'string') { totals.wrongStrings++; failures.push(`wrong string: ${type}.${key} got ${got.type}`); }
					if (exp.type === 'number' && got.type !== 'number') { totals.wrongNumbers++; failures.push(`wrong number: ${type}.${key} got ${got.type}`); }
					if (Boolean(exp.required) !== Boolean(got.required)) { totals.requiredDiff++; failures.push(`required mismatch: ${type}.${key}`); }
					if (exp.sensitive && !got.sensitive) { totals.sensitiveMissing++; failures.push(`missing sensitive: ${type}.${key}`); }
					if (!got.description || !got.description.trim()) totals.missingHelp++;
				}
				for (const key of actual.keys()) {
					if (!expected.has(key)) { totals.extraInputs++; failures.push(`extra input: ${kind} ${type}.${key}`); }
				}
				const expectedOutputs = Object.entries(entry.block.attributes ?? {}).filter(([, a]) => !a.sensitive && !a.write_only).map(([n]) => n);
				const actualOutputs = new Set(form.exported ?? []);
				for (const name of expectedOutputs) {
					totals.outputs++;
					if (!actualOutputs.has(name)) { totals.missingOutputs++; failures.push(`missing output: ${kind} ${type}.${name}`); }
				}
			}
		};
		compareGroup('resource', provSchema.resource_schemas, resFile.resources);
		compareGroup('data', provSchema.data_source_schemas, dsFile.dataSources);
	}
	console.log('\nSchema verification summary:', JSON.stringify(totals, null, 2));
	if (failures.length) {
		console.error(`Found ${failures.length} schema mismatches (first 20):`);
		for (const f of failures.slice(0, 20)) console.error('  -', f);
		process.exit(1);
	}
}

if (write) {
	const target = new URL('../../../docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md', import.meta.url);
	writeFileSync(target, md);
	console.log('wrote', target.pathname);
} else if (!schemasDir) {
	console.log(md.split('\n').slice(0, 14).join('\n'));
	console.log('... (pass --write to regenerate docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md, or --schemas <capture-dir> to verify every input against captured provider schemas)');
}
