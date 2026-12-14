/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Curated catalogue audit: resource/attribute counts, A1 metadata coverage, and
// reference integrity (refTypes / refAttr / parents / inherit). Exits 1 on broken refs.
//   node scripts/audit-catalogue.mjs
import { azureResources } from '../src/cloudlab-core/catalog/azure.ts';
import { awsResources } from '../src/cloudlab-core/catalog/aws.ts';
import { googleResources } from '../src/cloudlab-core/catalog/google.ts';

const META = ['helpUrl', 'tutorialUrl', 'riskGuidance', 'provider', 'versionApplicability', 'sensitivity', 'sourceProvenance', 'verificationDate', 'placeholder'];
const flat = (attrs, prefix = '', out = []) => { for (const a of attrs || []) { out.push({ ...a, _path: prefix + a.name }); if (a.children) flat(a.children, prefix + a.name + '.', out); } return out; };
const lists = [['azurerm', azureResources], ['aws', awsResources], ['google', googleResources]];
const curatedTypes = new Set(lists.flatMap(([, l]) => l.map(r => r.type)));
const byType = new Map(lists.flatMap(([, l]) => l.map(r => [r.type, r])));
let total = 0; const missing = Object.fromEntries(META.map(m => [m, 0]));
const broken = [];
for (const [provider, list] of lists) {
  let attrs = 0;
  for (const r of list) {
    const flatAttrs = flat(r.attributes); attrs += flatAttrs.length;
    for (const a of flatAttrs) {
      for (const m of META) if (!a[m]) missing[m]++;
      for (const t of a.refTypes || []) {
        if (!curatedTypes.has(t)) broken.push(`${r.type}.${a._path} -> ${t} (not curated)`);
        else if (a.refAttr && !byType.get(t).exported.includes(a.refAttr)) broken.push(`${r.type}.${a._path} -> ${t}.${a.refAttr} not exported`);
      }
    }
    for (const p of r.parents || []) if (!curatedTypes.has(p)) broken.push(`${r.type} parent ${p} not curated`);
    for (const inh of r.inherit || []) {
      if (!curatedTypes.has(inh.fromType)) broken.push(`${r.type}.inherit.${inh.attr} fromType ${inh.fromType} not curated`);
      else if (!byType.get(inh.fromType).exported.includes(inh.fromAttr)) broken.push(`${r.type}.inherit.${inh.attr} <- ${inh.fromType}.${inh.fromAttr} not exported`);
    }
  }
  total += attrs;
  console.log(`${provider}: ${list.length} resources, ${attrs} attributes`);
}
console.log(`TOTAL curated=${curatedTypes.size} attributes=${total}`);
for (const m of META) console.log(`  ${m}: present ${total - missing[m]}/${total} (${(100 * (total - missing[m]) / total).toFixed(1)}%)`);
console.log(`broken references: ${broken.length}`);
broken.forEach(s => console.log('  ' + s));
if (broken.length) process.exitCode = 1;
