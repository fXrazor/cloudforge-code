/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { shardProviderForms } from './providerFormShards.ts';

const directory = import.meta.dirname;
const stageMedia = process.argv.includes('--stage-media');
/** `--production` builds the browser preview like the shipped webview, for performance checks. */
const production = process.argv.includes('--production');
const outdirFlagIndex = process.argv.indexOf('--outdir');
const explicitOutdir = outdirFlagIndex >= 0 ? process.argv[outdirFlagIndex + 1] : undefined;
const output = explicitOutdir
	? path.resolve(explicitOutdir)
	: stageMedia
		? path.resolve(directory, '..', 'media', 'studio')
		: path.join(directory, 'dist');

async function copyStudioAssets(targetDir: string, slimMonaco: boolean): Promise<void> {
	const srcAssets = path.join(directory, 'assets');
	const dstAssets = path.join(targetDir, 'assets');
	await mkdir(dstAssets, { recursive: true });
	if (!slimMonaco) {
		await cp(srcAssets, dstAssets, { recursive: true });
		return;
	}
	await cp(srcAssets, dstAssets, {
		recursive: true,
		filter: src => {
			const rel = path.relative(srcAssets, src).replace(/\\/g, '/');
			if (!rel || !rel.startsWith('monaco/')) {
				return true;
			}
			// Keep only Monaco loader, core base/editor bundles, and HCL language for Webview packaging.
			if (rel === 'monaco' || rel === 'monaco/vs' || rel === 'monaco/vs/loader.js') {
				return true;
			}
			if (rel.startsWith('monaco/vs/base') || rel.startsWith('monaco/vs/editor')) {
				return true;
			}
			if (rel === 'monaco/vs/basic-languages' || rel.startsWith('monaco/vs/basic-languages/hcl')) {
				return true;
			}
			return false;
		},
	});
}

if (stageMedia) {
	await rm(output, { recursive: true, force: true });
}
await mkdir(output, { recursive: true });
await cp(path.join(directory, 'src/moduleCatalogue.json'), path.join(output, 'moduleCatalogue.json'));
if (!stageMedia) {
	await cp(path.join(directory, 'index.html'), path.join(output, 'index.html'));
	await cp(path.join(directory, 'documents.html'), path.join(output, 'documents.html'));
	await cp(path.join(directory, 'project-graph.html'), path.join(output, 'project-graph.html'));
}
await copyStudioAssets(output, stageMedia);
// The shipped webview and the production preview fetch provider forms one service at a time.
if (stageMedia || production) {
	await shardProviderForms(path.join(output, 'assets'));
}
const build = await context({
	entryPoints: { modules: path.join(directory, 'src/moduleLibrary.tsx'), studio: path.join(directory, 'src/preview.tsx'), 'deploy-plan': path.join(directory, 'src/deployPlan/main.tsx'), documents: path.join(directory, 'src/documents/main.tsx'), 'project-graph': path.join(directory, 'src/projectGraph/main.tsx'), ...(stageMedia ? {} : { 'documents-preview': path.join(directory, 'src/documents/preview/preview.tsx'), 'project-graph-preview': path.join(directory, 'src/projectGraph/preview.tsx') }) },
	outdir: output,
	bundle: true,
	// The globe (three.js) loads as its own chunk the first time it opens.
	splitting: true,
	chunkNames: 'chunks/[name]-[hash]',
	format: 'esm',
	platform: 'browser',
	target: 'es2022',
	loader: { '.woff2': 'file' },
	sourcemap: !stageMedia,
	minify: stageMedia || production,
	// Explicit so the shipped webview never falls back to React's much slower development build.
	define: { 'process.env.NODE_ENV': JSON.stringify(stageMedia || production ? 'production' : 'development') },
	logLevel: 'info'
});
if (process.argv.includes('--serve')) {
	await build.watch();
	const server = await build.serve({ host: '127.0.0.1', port: 0, servedir: output });
	console.log('CloudForge Studio preview: http://127.0.0.1:' + server.port);
} else {
	await build.rebuild();
	await build.dispose();
}
