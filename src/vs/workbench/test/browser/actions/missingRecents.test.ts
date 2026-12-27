/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { FileOperationError, FileOperationResult, IFileStatWithPartialMetadata } from '../../../../platform/files/common/files.js';
import { findMissingRecents } from '../../../browser/actions/missingRecents.js';

suite('Missing recents', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('reports only local entries that are gone for certain', async () => {
		const there = URI.file('/there'), gone = URI.file('/gone/gone.code-workspace'), locked = URI.file('/locked'), slow = URI.file('/slow');
		const remote = URI.parse('vscode-remote://wsl+ubuntu/gone');
		const asked: string[] = [];
		const stat = async (resource: URI): Promise<IFileStatWithPartialMetadata> => {
			asked.push(resource.path);
			switch (resource.path) {
				case gone.path: throw new FileOperationError('gone', FileOperationResult.FILE_NOT_FOUND);
				case locked.path: throw new FileOperationError('locked', FileOperationResult.FILE_PERMISSION_DENIED);
				case slow.path: return new Promise(() => { });
				default: return { resource, name: '', isFile: true, isDirectory: false, isSymbolicLink: false } as IFileStatWithPartialMetadata;
			}
		};
		const missing = await findMissingRecents({ stat }, [there, gone, locked, slow, remote], 20);
		assert.deepStrictEqual({ missing: [...missing].map(uri => uri.path), asked }, { missing: [gone.path], asked: [there.path, gone.path, locked.path, slow.path] });
	});
});
