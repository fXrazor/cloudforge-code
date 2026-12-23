/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectStarterFiles, sketchAge, sketchContents, sketchSavedLabel } from './quickSketch.ts';

test('sketch ages read naturally', () => {
	const now = new Date(2026, 11, 8, 20, 41).getTime();
	assert.equal(sketchAge(now - 10_000, now), 'just now');
	assert.equal(sketchAge(now - 5 * 60_000, now), '5 min ago');
	assert.equal(sketchAge(now - 3 * 3_600_000, now), '3 h ago');
	assert.equal(sketchAge(now - 30 * 3_600_000, now), 'yesterday');
	assert.equal(sketchAge(new Date(2026, 10, 2).getTime(), now), '2 Nov');
});

test('sketch contents and saved label', () => {
	assert.equal(sketchContents({ resources: 1, drawings: 2 }), '1 resource · 2 drawings');
	assert.equal(sketchContents({ resources: 0, drawings: 0 }), 'Empty');
	assert.equal(sketchSavedLabel(undefined), 'Not saved yet');
	assert.equal(sketchSavedLabel(1, true), 'Not saved');
	assert.equal(sketchSavedLabel(new Date(2026, 11, 8, 9, 5).getTime()), 'Saved on this computer 09:05');
});

test('Azure starter declares the provider once and writes no credentials', () => {
	const files = projectStarterFiles('azure');
	assert.deepEqual(files.map(file => file.fileName), ['versions.tf', 'providers.tf', 'variables.tf', 'main.tf']);
	const text = files.map(file => file.contents).join('\n');
	assert.equal(text.match(/required_providers/g)?.length, 1);
	assert.match(text, /source {2}= "hashicorp\/azurerm"/);
	assert.match(text, /features \{\}/);
	assert.match(text, /variable "azure_subscription_id"/);
	assert.doesNotMatch(text, /client_secret|access_key|password/);
});

test('AWS and Google starters carry the chosen region', () => {
	const aws = projectStarterFiles('aws', { region: ' us-east-1 ' }).find(file => file.fileName === 'variables.tf')!;
	assert.match(aws.contents, /default {5}= "us-east-1"/);
	const google = projectStarterFiles('google', { googleProject: 'shop-prod' }).map(file => file.contents).join('\n');
	assert.match(google, /project = var.google_project/);
	assert.match(google, /default {5}= "shop-prod"/);
	assert.match(google, /default {5}= "europe-west2"/);
});

test('the status names the file a sketch is saved in', () => {
	assert.match(sketchSavedLabel(0, false, 'C:\\Work\\Shop.cfsketch'), /^Saved to Shop\.cfsketch \d\d:\d\d$/);
	assert.match(sketchSavedLabel(0, false, '/home/me/Shop.cfsketch'), /^Saved to Shop\.cfsketch /);
	assert.equal(sketchSavedLabel(0, true), 'Not saved');
});
