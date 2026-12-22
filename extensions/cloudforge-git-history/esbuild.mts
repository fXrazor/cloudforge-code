/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'node:path';
import { run } from '../esbuild-extension-common.mts';

const srcDir = path.join(import.meta.dirname, 'src');

run({
	platform: 'node',
	entryPoints: { extension: path.join(srcDir, 'extension.ts') },
	srcDir,
	outdir: path.join(import.meta.dirname, 'dist'),
	// Commands and log scopes are found by class and function name. Views set fields from their base
	// class's constructor, so fields must keep the es2019 order the code was written for.
	additionalOptions: { keepNames: true, target: ['es2019'] },
}, process.argv);
