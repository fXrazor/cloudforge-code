/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Turns a production browser build into a page that can be published as a few dozen files:
//   node build.ts --production --outdir <built>
//   node scripts/pack-web-preview.ts <built> <page>
// Icons, catalogues and provider forms go into JSON packs that web-preview-files.js reads back.
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [built, page] = process.argv.slice(2);
if (!built || !page) { throw new Error('Usage: node scripts/pack-web-preview.ts <built> <page>'); }
const packSize = 3_000_000;
/** A published file may not be larger than 32 MB; the largest provider forms are. */
const partSize = 16_000_000;
const packed = /^assets\/(?:.*\.svg|catalogue\/.*\.json|provider-forms\/.*\.json|icon-library\/index\.json|provider-intelligence\.json)$/;
/** The preview edits Terraform and JSON only, so the other languages and translations stay out. */
const monaco = /^assets\/monaco\/(?:LICENSE\.txt|vs\/(?:loader\.js|editor\/.*|base\/.*|language\/json\/.*|basic-languages\/hcl\/.*))$/;

await rm(page, { recursive: true, force: true });
await mkdir(path.join(page, 'packs'), { recursive: true });
const all = (await readdir(built, { recursive: true })).map(name => name.replaceAll('\\', '/')).sort();
const packs: string[] = []; const files: Record<string, number | number[]> = {};
let open: Record<string, string> = {}; let size = 0; let group = '';
const close = async () => {
	if (!size) { return; }
	const name = 'packs/' + packs.length + '.json';
	await writeFile(path.join(page, name), JSON.stringify(open)); packs.push(name); open = {}; size = 0;
};
for (const name of all) {
	const from = path.join(built, name);
	if (!(await stat(from)).isFile() || name.endsWith('.map') || /^(?:deploy-plan|documents|documents-preview)\./.test(name) || name === 'index.html' || /^assets\/(?:fonts\/)?[^/]*\.woff2$/.test(name)) { continue; }
	if (name.startsWith('assets/monaco/') && !monaco.test(name)) { continue; }
	if (!packed.test(name)) { await mkdir(path.dirname(path.join(page, name)), { recursive: true }); await cp(from, path.join(page, name)); continue; }
	const text = await readFile(from, 'utf8'); const owner = name.split('/').slice(0, 3).join('/').replace(/[^/]*\.(svg|json)$/, '');
	if (text.length > partSize) {
		await close(); const parts: number[] = [];
		for (let at = 0; at < text.length; at += partSize) { parts.push(packs.length); open[name] = text.slice(at, at + partSize); size = 1; await close(); }
		files[name] = parts; continue;
	}
	if (size && (owner !== group || size + text.length > packSize)) { await close(); }
	group = owner; open[name] = text; size += text.length; files[name] = packs.length;
}
await close();
await writeFile(path.join(page, 'packs/index.json'), JSON.stringify({ packs, files }));
await cp(path.join(import.meta.dirname, 'web-preview-files.js'), path.join(page, 'web-preview-files.js'));
const html = await readFile(path.join(built, 'index.html'), 'utf8');
await writeFile(path.join(page, 'index.html'), html
	.replace(/<title>.*?<\/title>/, '<title>CloudForge Studio preview</title>\n  <meta name="claude:search" content="A working browser preview of an infrastructure diagram editor. People draw cloud architectures, mind maps, flowcharts and documentation pages on an endless canvas, in light or dark, in the manner of a whiteboard app.">')
	.replace('./studio.js"', './web-preview-files.js"'));
