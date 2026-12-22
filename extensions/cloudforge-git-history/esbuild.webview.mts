/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'node:path';
import { run } from '../esbuild-webview-common.mts';

const srcDir = path.join(import.meta.dirname, 'src', 'webviews', 'apps');

run({
	entryPoints: { rebase: path.join(srcDir, 'rebase', 'rebase.ts') },
	srcDir,
	outdir: path.join(import.meta.dirname, 'media'),
	additionalOptions: { loader: { '.ttf': 'dataurl' } },
}, process.argv);
