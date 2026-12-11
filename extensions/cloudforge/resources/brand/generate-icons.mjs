/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Regenerates the CloudForge launcher / app icons from cloudforge-anvil-purple.svg.
// Needs @resvg/resvg-js (SVG -> PNG) and to-ico (PNG -> .ico). Install them once, e.g.:
//   npm i -D @resvg/resvg-js to-ico
// then run from the repo root:  node extensions/cloudforge/resources/brand/generate-icons.mjs
// Set ICONGEN_MODULES to a node_modules dir if the deps are installed elsewhere.
// On macOS, build resources/darwin/code.icns from the generated PNGs with iconutil (printed at the end).

import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const modules = process.env.ICONGEN_MODULES;
function load(name) {
	try {
		// Prefer a sibling node_modules (e.g. the repo root) so `npm i -D` at the root just works.
		return require(name);
	} catch (err) {
		if (modules) {
			return require(path.resolve(modules, name));
		}
		throw err;
	}
}

let Resvg, toIco;
try {
	({ Resvg } = load('@resvg/resvg-js'));
	toIco = load('to-ico');
} catch (err) {
	console.error('Missing build deps. Install them once:  npm i -D @resvg/resvg-js to-ico');
	console.error('(or set ICONGEN_MODULES to a node_modules dir that has them).');
	process.exit(1);
}

const brandDir = path.join(import.meta.dirname);
const repoRoot = path.resolve(brandDir, '..', '..', '..', '..');
const svg = await readFile(path.join(brandDir, 'cloudforge-anvil-purple.svg'), 'utf8');

function png(size) {
	const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
	return resvg.render().asPng();
}

async function writePng(rel, size) {
	const target = path.join(repoRoot, rel);
	await writeFile(target, png(size));
	console.log('wrote', rel, `(${size}x${size})`);
}

// Windows app icon (multi-size) + tiles.
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = icoSizes.map(size => png(size));
await writeFile(path.join(repoRoot, 'resources/win32/code.ico'), await toIco(icoPngs));
console.log('wrote resources/win32/code.ico (' + icoSizes.join(',') + ')');
await writePng('resources/win32/code_70x70.png', 70);
await writePng('resources/win32/code_150x150.png', 150);

// Linux app icon.
await writePng('resources/linux/code.png', 512);

// Server / web icons.
await writePng('resources/server/code-192.png', 192);
await writePng('resources/server/code-512.png', 512);
await writeFile(path.join(repoRoot, 'resources/server/favicon.ico'), await toIco([png(16), png(32), png(48)]));
console.log('wrote resources/server/favicon.ico (16,32,48)');

// macOS .icns must be built on macOS from the PNGs (iconutil). Emit the steps.
console.log('\nmacOS only — build code.icns from these PNGs with iconutil:');
console.log('  mkdir -p /tmp/cficon.iconset');
for (const s of [16, 32, 128, 256, 512]) {
	console.log(`  cp resources/server/code-${s === 16 || s === 32 ? 192 : 512}.png /tmp/cficon.iconset/icon_${s}x${s}.png  # render ${s} as needed`);
}
console.log('  iconutil -c icns /tmp/cficon.iconset -o resources/darwin/code.icns');
console.log('\nDone. Rebuild the product to pick up the new launcher icons.');