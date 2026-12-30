/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../base/common/async.js';
import { URI } from '../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { DriveProbe } from '../../common/driveProbe.js';
import { answerAtStart } from '../../node/startAnswer.js';

suite('answerAtStart', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const onDrive = (path: string) => URI.from({ scheme: 'file', path });
	const never = () => new Promise<never>(() => { });
	const works = { stat: async () => undefined };

	test('gives the result of a file that answers', async () => {
		assert.deepStrictEqual(await answerAtStart(onDrive('/c:/shop'), async () => 'open', 20, new DriveProbe(), works), { value: 'open' });
	});

	test('a deleted project answers at once, so it does not wait for the limit', async () => {
		const missing = { stat: async () => { throw new Error('ENOENT'); } };
		assert.deepStrictEqual(await answerAtStart(onDrive('/c:/gone'), async () => undefined, 60_000, new DriveProbe(), missing), { value: undefined });
	});

	test('a drive that never answers is asked once and its files are not read', async () => {
		let asked = 0;
		let read = 0;
		const probe = new DriveProbe();
		const hangs = { stat: () => { asked++; return never(); } };
		const answers = await Promise.all(['/z:/a', '/z:/b', '/z:/c'].map(path => answerAtStart(onDrive(path), async () => ++read, 20, probe, hangs)));
		assert.deepStrictEqual({ answers, asked, read }, { answers: [undefined, undefined, undefined], asked: 1, read: 0 });
	});

	test('a file that never answers on a drive that does is given up', async () => {
		assert.strictEqual(await answerAtStart(onDrive('/c:/cloud-only'), never, 20, new DriveProbe(), works), undefined);
	});

	test('a network computer that answers has time for a question to the person', async () => {
		assert.deepStrictEqual(await answerAtStart(URI.from({ scheme: 'file', authority: 'server', path: '/share' }), async () => { await timeout(40); return 'allowed'; }, 10, new DriveProbe(), works), { value: 'allowed' });
	});
});
