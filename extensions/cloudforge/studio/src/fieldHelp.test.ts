/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import test from 'node:test';
import assert from 'node:assert/strict';
import { descriptionParts, fieldHelpLinks, helpTip, safeHttpsUrl } from './fieldHelp.ts';

test('safeHttpsUrl accepts only absolute https URLs', () => {
	assert.equal(safeHttpsUrl('https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/vpc'), 'https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/vpc');
	for (const bad of ['http://registry.terraform.io/x', 'javascript:alert(1)', 'data:text/html,x', '/relative/path', 'registry.terraform.io/x', '', undefined]) {
		assert.equal(safeHttpsUrl(bad as string | undefined), undefined, String(bad));
	}
});

test('fieldHelpLinks exposes validated docs and tutorial links', () => {
	const links = fieldHelpLinks({
		helpUrl: 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/resource_group#location',
		tutorialUrl: 'https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/region-zone',
	});
	assert.ok(links.docs?.startsWith('https://registry.terraform.io/'));
	assert.ok(links.tutorial?.startsWith('https://learn.microsoft.com/'));
});

test('fieldHelpLinks drops unsafe or missing links', () => {
	assert.deepEqual(fieldHelpLinks({ helpUrl: 'http://insecure.example/x', tutorialUrl: 'javascript:alert(1)' }), {});
	assert.deepEqual(fieldHelpLinks({}), {});
	assert.deepEqual(fieldHelpLinks(undefined), {});
});
test('help tips keep the first sentence and leave out examples and backticks', () => {
	assert.equal(helpTip('The scope at which the Role Assignment applies to, such as `/subscriptions/0b1f6471`, or `/providers/x`.'), 'The scope at which the Role Assignment applies to');
	assert.equal(helpTip('The type of the `principal_id`. It is necessary to set this.'), 'The type of the principal_id.');
	assert.equal(helpTip(''), undefined);
	assert.ok(helpTip('word '.repeat(80))!.length <= 141);
	assert.deepEqual(descriptionParts('Use `a`, or b.'), [{ text: 'Use ', code: false }, { text: 'a', code: true }, { text: ', or b.', code: false }]);
});
