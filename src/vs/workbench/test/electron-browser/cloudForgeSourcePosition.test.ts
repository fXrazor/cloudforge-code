/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { isOptionalSourcePosition } from '../../electron-browser/cloudForgeSourcePosition.js';

suite('CloudForge source position', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('accepts a position left out by the extension, which arrives as null', () => {
		const [line, column] = JSON.parse(JSON.stringify([undefined, undefined]));
		assert.deepStrictEqual(
			[line, column, undefined, 1, 0, -1, 1.5, '1', {}].map(isOptionalSourcePosition),
			[true, true, true, true, false, false, false, false, false]
		);
	});
});
