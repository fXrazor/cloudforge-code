/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { Promises } from '../../../../base/node/pfs.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../base/test/node/testUtils.js';
import { resolveCloudForgeProjectFile } from '../../electron-main/cloudForgeProjectFile.js';

suite('CloudForge project file', () => {

	let folder: string;

	setup(async () => {
		folder = getRandomTestPath(tmpdir(), 'vsctests', 'cloudforgeprojectfile');
		await fs.promises.mkdir(folder, { recursive: true });
	});

	teardown(() => Promises.rm(folder));

	async function write(files: Record<string, string>): Promise<string> {
		for (const [name, text] of Object.entries(files)) {
			await fs.promises.writeFile(join(folder, name), text);
		}
		return join(folder, 'Shop.cfproject');
	}

	test('opens the workspace it names', async () => {
		const file = await write({ 'cloudforge.project.json': '{}', 'Shop.code-workspace': '{}', 'Other.code-workspace': '{}', 'Shop.cfproject': '{"workspace":"Shop.code-workspace"}' });
		assert.strictEqual(await resolveCloudForgeProjectFile(file), join(folder, 'Shop.code-workspace'));
	});

	test('opens the only workspace after a rename, or the folder when there is none, also when the file is damaged', async () => {
		const file = await write({ 'cloudforge.project.json': '{}', 'Shop.cfproject': 'not json' });
		assert.strictEqual(await resolveCloudForgeProjectFile(file), folder);
		await write({ 'Renamed.code-workspace': '{}' });
		assert.strictEqual(await resolveCloudForgeProjectFile(file), join(folder, 'Renamed.code-workspace'));
	});

	test('never follows a path out of its folder', async () => {
		for (const name of ['../Shop.code-workspace', '..\\\\Shop.code-workspace', 'C:Shop.code-workspace', 'Shop.exe']) {
			const file = await write({ 'cloudforge.project.json': '{}', 'Shop.cfproject': `{"workspace":"${name}"}` });
			assert.strictEqual(await resolveCloudForgeProjectFile(file), folder);
		}
	});

	test('leaves other files, and a project file without its project, alone', async () => {
		const file = await write({ 'Shop.cfproject': '{"workspace":"Shop.code-workspace"}', 'Shop.code-workspace': '{}' });
		assert.strictEqual(await resolveCloudForgeProjectFile(file), undefined);
		await write({ 'cloudforge.project.json': '{}' });
		assert.strictEqual(await resolveCloudForgeProjectFile(join(folder, 'cloudforge.project.json')), undefined);
	});

	ensureNoDisposablesAreLeakedInTestSuite();
});
