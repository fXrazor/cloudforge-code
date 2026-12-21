/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const result = await build({
	stdin: {
		resolveDir: fileURLToPath(new URL('../src/', import.meta.url)),
		loader: 'tsx',
		contents: `
			import { createRoot } from 'react-dom/client';
			import { VmSkuPicker } from './VmSkuPicker.tsx';
			const payload = { location: 'eastus2', skus: ['Standard_B2s','Standard_D2s_v5'].map(name => ({ name, zones: [] })) };
			createRoot(document.querySelector('main')).render(<VmSkuPicker payload={payload} value="" onSelect={value => document.querySelector('output').append(value)} />);
		`
	},
	bundle: true, write: false, jsx: 'automatic'
});
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
try {
	const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
	page.setDefaultTimeout(3000);
	await page.setContent('<main class="studio"></main><button>Outside</button><output></output>');
	await page.addScriptTag({ content: result.outputFiles[0].text });
	const trigger = page.getByRole('button', { name: 'Choose VM size in eastus2' });
	const dialog = page.getByRole('dialog');
	const closed = async () => {
		await dialog.waitFor({ state: 'hidden' });
		await page.waitForFunction(() => document.activeElement?.textContent === 'Choose VM size in eastus2');
	};
	await trigger.click();
	await page.getByText('Standard_B2s').click();
	await closed();
	assert.equal(await page.locator('output').textContent(), 'Standard_B2s');
	await trigger.press('Enter');
	await page.getByRole('searchbox').fill('D2s');
	await page.keyboard.press('Tab');
	await page.keyboard.press('Enter');
	await closed();
	for (let i = 0; i < 3; i++) {
		await trigger.click();
		await dialog.waitFor();
		await page.keyboard.press('Escape');
		await closed();
	}
	await trigger.click();
	await dialog.waitFor();
	await page.getByText('Outside').click();
	await dialog.waitFor({ state: 'hidden' });
	assert.equal(await page.locator('output').textContent(), 'Standard_B2sStandard_D2s_v5');
} finally {
	await browser.close();
}
