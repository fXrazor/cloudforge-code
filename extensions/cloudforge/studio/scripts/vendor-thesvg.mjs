#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Vendors the theSVG icon and logo library (https://github.com/GLINCKER/thesvg, MIT) into
 * `assets/icon-library/`. Usage, from a clean clone of theSVG:
 *
 *   git clone --depth 1 https://github.com/GLINCKER/thesvg.git <dir>
 *   node scripts/vendor-thesvg.mjs <dir>
 *
 * Only icons whose recorded licence allows redistribution are copied, and only their default
 * variant. SVG files are copied byte for byte (some licences, such as CC-BY-ND, forbid changes).
 * Every icon keeps its licence and source URL in `index.json`, and `ATTRIBUTION.md` lists the
 * icons whose licence asks for attribution. Re-run after updating the clone; the output is
 * rebuilt from scratch.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.argv[2];
if (!source || !existsSync(path.join(source, 'src/data/icons.json'))) {
	console.error('Usage: node scripts/vendor-thesvg.mjs <path to a theSVG clone>');
	process.exit(1);
}
const studio = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(studio, 'assets/icon-library');
const iconDir = path.join(out, 'thesvg');

/** Licences that allow redistribution in a commercial desktop app (unmodified, with notices). */
const allowedLicences = new Set([
	'CC0-1.0', 'MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense', 'Zlib', 'MPL-2.0',
	'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0', 'CC-BY-ND-2.0', 'CC-BY-ND-4.0', 'OFL-1.1',
]);
/** Licences whose terms ask for a credit line; listed in ATTRIBUTION.md. */
const attributionLicences = /^(CC-BY|Apache|MPL|OFL)/;
/** Sign-in button art, not logos; left out. */
const skippedCollections = new Set(['auth-badges']);

const collectionNames = {
	brands: 'Brands', aws: 'AWS', azure: 'Azure', gcp: 'Google Cloud', k8s: 'Kubernetes', community: 'Community', flags: 'Flags',
};

const registry = JSON.parse(readFileSync(path.join(source, 'src/data/icons.json'), 'utf8'));
let revision = 'unknown';
try { revision = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* Not a git checkout. */ }

rmSync(out, { recursive: true, force: true });
mkdirSync(iconDir, { recursive: true });

const icons = [];
const skipped = new Map();
let bytes = 0;
for (const entry of registry) {
	const reason = skippedCollections.has(entry.collection) ? 'collection ' + entry.collection : !allowedLicences.has(entry.license) ? 'licence ' + entry.license : '';
	if (reason) { skipped.set(reason, (skipped.get(reason) ?? 0) + 1); continue; }
	if (!/^[a-z0-9][a-z0-9-]*$/.test(entry.slug)) { skipped.set('unsafe slug', (skipped.get('unsafe slug') ?? 0) + 1); continue; }
	const variant = entry.variants?.default ?? entry.variants?.color;
	const file = variant && path.join(source, 'public', variant);
	if (!file || !existsSync(file) || !file.endsWith('.svg')) { skipped.set('missing file', (skipped.get('missing file') ?? 0) + 1); continue; }
	copyFileSync(file, path.join(iconDir, entry.slug + '.svg'));
	bytes += statSync(file).size;
	// Kubernetes community icons sit under their own collection; tag the CNCF/K8s brand marks too.
	const kubernetes = entry.collection === 'k8s' || /\b(kubernetes|k8s|k3s|helm)\b/i.test(entry.title + ' ' + entry.slug.replace(/-/g, ' '));
	const categories = [...new Set([...(entry.categories ?? []), ...(kubernetes ? ['Kubernetes'] : [])])];
	icons.push({
		slug: entry.slug,
		title: entry.title,
		...(entry.aliases?.length ? { aliases: entry.aliases } : {}),
		collection: entry.collection,
		categories,
		...(entry.hex ? { hex: entry.hex } : {}),
		license: entry.license,
		...(entry.url ? { url: entry.url } : {}),
		...(entry.collectionMeta?.type ? { kind: entry.collectionMeta.type } : {}),
	});
}
icons.sort((a, b) => a.title.localeCompare(b.title, 'en'));

const collections = Object.entries(collectionNames)
	.map(([id, label]) => ({ id, label, count: icons.filter(icon => icon.collection === id).length }))
	.filter(collection => collection.count);
const categoryCounts = new Map();
for (const icon of icons) { for (const category of icon.categories) { categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1); } }
const categories = [...categoryCounts].filter(([, count]) => count >= 5).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id, count]) => ({ id, count }));

writeFileSync(path.join(out, 'index.json'), JSON.stringify({
	source: 'https://github.com/GLINCKER/thesvg',
	revision,
	license: 'MIT (library); each icon keeps the licence in its `license` field',
	path: 'thesvg/<slug>.svg',
	collections,
	categories,
	icons,
}) + '\n');
copyFileSync(path.join(source, 'LICENSE'), path.join(out, 'LICENSE-theSVG.txt'));

const credited = icons.filter(icon => attributionLicences.test(icon.license));
writeFileSync(path.join(out, 'ATTRIBUTION.md'), [
	'# Icon & logo attribution',
	'',
	`Icons in \`thesvg/\` come from [theSVG](https://github.com/GLINCKER/thesvg) at revision \`${revision}\`, whose code and catalogue are MIT licensed (\`LICENSE-theSVG.txt\`). Each icon keeps the licence its publisher declared, recorded in \`index.json\`. Files are unmodified.`,
	'',
	'All brand names, logos and trademarks are the property of their owners. They are included to identify products and services in architecture diagrams, not to imply endorsement. Follow each brand\'s usage guidelines before using a logo outside a diagram.',
	'',
	'The following icons are used under licences that ask for attribution:',
	'',
	'| Icon | Licence | Source |',
	'| --- | --- | --- |',
	...credited.map(icon => `| ${icon.title.replace(/\|/g, '/')} (\`${icon.slug}\`) | ${icon.license} | ${icon.url ?? 'theSVG'} |`),
	'',
].join('\n'));

console.log(`Vendored ${icons.length} icons (${(bytes / 1e6).toFixed(1)} MB) from theSVG ${revision.slice(0, 12)}.`);
for (const [reason, count] of [...skipped].sort((a, b) => b[1] - a[1])) { console.log(`  skipped ${count}: ${reason}`); }
