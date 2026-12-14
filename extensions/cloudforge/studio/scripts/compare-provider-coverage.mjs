/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Massive provider comparison: Terraform Registry latest versions vs local generated
// schema captures vs the curated catalogue, per service.
//   node scripts/compare-provider-coverage.mjs [--offline] [--write]
// --write regenerates docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md (core tables;
// curated-batch narrative sections are maintained by hand in that document).
import { readFileSync, writeFileSync } from 'node:fs';
import { azureResources } from '../src/cloudlab-core/catalog/azure.ts';
import { awsResources } from '../src/cloudlab-core/catalog/aws.ts';
import { googleResources } from '../src/cloudlab-core/catalog/google.ts';

const base = new URL('../assets/provider-forms/', import.meta.url);
const offline = process.argv.includes('--offline');
const write = process.argv.includes('--write');
const semver = v => v.split('.').map(Number);
const cmp = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const latest = {};
for (const p of ['azurerm', 'aws', 'google']) {
  if (offline) { latest[p] = 'unknown (offline)'; continue; }
  try {
    const res = await fetch(`https://registry.terraform.io/v1/providers/hashicorp/${p}/versions`, { signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    latest[p] = j.versions.map(v => v.version).sort(cmp).at(-1);
  } catch { latest[p] = 'unknown (fetch failed)'; }
}
const lists = { azurerm: azureResources, aws: awsResources, google: googleResources };
let md = `# Provider Coverage Comparison — Terraform Registry vs CloudForge\n\n**Generated:** \`node scripts/compare-provider-coverage.mjs --write\` (core tables; batch narrative maintained by hand).\n\n| Provider | Captured schema | Latest registry | Generated resources | Curated | Curated % |\n|---|---|---|---:|---:|---:|\n`;
const serviceTables = {};
for (const [p, list] of Object.entries(lists)) {
  const j = JSON.parse(readFileSync(new URL(p + '/resources.json', base), 'utf8'));
  md += `| ${p} | ${j.version} | ${latest[p]} | ${j.resources.length} | ${list.length} | ${(100 * list.length / j.resources.length).toFixed(1)}% |\n`;
  const curated = new Set(list.map(r => r.type)); const by = {};
  for (const r of j.resources) { const s = r.service || '?'; by[s] = by[s] || { t: 0, c: 0 }; by[s].t++; if (curated.has(r.type)) by[s].c++; }
  serviceTables[p] = Object.entries(by).sort((a, b) => b[1].t - a[1].t);
}
for (const [p, rows] of Object.entries(serviceTables)) {
  md += `\n### ${p}\n| Service | Curated | Generated |\n|---|---:|---:|\n`;
  for (const [s, v] of rows) md += `| ${s} | ${v.c} | ${v.t} |\n`;
}
if (write) {
  const target = new URL('../../../docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md', import.meta.url);
  writeFileSync(target, md);
  console.log('wrote', target.pathname);
} else {
  console.log(md.split('\n').slice(0, 12).join('\n'));
  console.log('... (pass --write to regenerate docs/cloudforge/PROVIDER-COVERAGE-COMPARISON.md)');
}
