/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
	buildGuardedTerminalBanner,
	buildGuardedTerminalEnv,
	cloudTerminalDisplayName,
	isForbiddenSecretEnvKey,
	isProductionLabel,
	isProductionTerminalPrep,
	parseCloudTerminalPrep,
} from '../src/cloudTerminal.ts';

test('parseCloudTerminalPrep strips any secret/credential env keys and rejects unsafe sign-in commands', () => {
	const parsed = parseCloudTerminalPrep({
		status: 'ready',
		provider: 'aws',
		intent: 'signIn',
		cliDir: 'C:\\Program Files\\Amazon\\AWSCLIV2',
		env: {
			AWS_PROFILE: 'prod-admin',
			AWS_DEFAULT_REGION: 'us-east-1',
			AWS_PAGER: '',
			AWS_SECRET_ACCESS_KEY: 'must-never-pass',
			ARM_CLIENT_SECRET: 'must-never-pass',
			GOOGLE_APPLICATION_CREDENTIALS: 'C:\\secret.json',
			MY_CUSTOM_TOKEN: 'must-never-pass',
		},
		signInCommand: 'aws sso login --profile prod-admin',
		contextSummary: "Linked AWS profile 'prod-admin' (us-east-1)",
		securityNotice: 'Interactive CLI sign-in only. Stored CloudForge keys are never exported to terminals.',
	});
	assert.ok(parsed);
	assert.deepEqual(parsed.env, {
		AWS_PROFILE: 'prod-admin',
		AWS_DEFAULT_REGION: 'us-east-1',
		AWS_PAGER: '',
	});
	const env = buildGuardedTerminalEnv(parsed, 'C:\\Windows\\System32');
	assert.equal(env.PATH, 'C:\\Program Files\\Amazon\\AWSCLIV2;C:\\Windows\\System32');
	assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
	assert.equal(cloudTerminalDisplayName('aws'), 'CloudForge · AWS CLI');
	assert.match(buildGuardedTerminalBanner(parsed), /never exported/);
	assert.equal(isProductionTerminalPrep(parsed), true);
	assert.match(buildGuardedTerminalBanner(parsed), /PRODUCTION ACCOUNT LINKED/);

	assert.equal(isProductionLabel('Production Sub'), true);
	assert.equal(isProductionLabel('aws-prd-admin'), true);
	assert.equal(isProductionLabel('nonprod-sub'), false);
	assert.equal(isProductionLabel('pre-prod-east'), false);
	assert.equal(isProductionLabel('dev-sandbox'), false);

	assert.equal(isForbiddenSecretEnvKey('AWS_SECRET_ACCESS_KEY'), true);
	assert.equal(isForbiddenSecretEnvKey('ARM_CLIENT_SECRET'), true);
	assert.equal(isForbiddenSecretEnvKey('GOOGLE_APPLICATION_CREDENTIALS'), true);
	assert.equal(isForbiddenSecretEnvKey('AWS_PROFILE'), false);

	// Rejects shell injection in signInCommand
	assert.equal(parseCloudTerminalPrep({
		status: 'ready',
		provider: 'azure',
		intent: 'signIn',
		env: {},
		signInCommand: 'az login && calc.exe',
		contextSummary: 'Test',
		securityNotice: 'Test',
	}), undefined);
});

test('workbench bridge allowlists every Electron-main CloudForge service method', () => {
	const channelSrc = readFileSync(new URL('../../../src/vs/code/electron-main/cloudForgeServiceChannel.ts', import.meta.url), 'utf8');
	const contribSrc = readFileSync(new URL('../../../src/vs/workbench/electron-browser/cloudForgeService.contribution.ts', import.meta.url), 'utf8');
	const match = /const cloudForgeMethods[^=]*=\s*new Set[^(]*\(\[([\s\S]*?)\]\);/.exec(channelSrc);
	assert.ok(match, 'cloudForgeMethods set not found in cloudForgeServiceChannel.ts');
	const methods = [...match[1].matchAll(/'([^']+)'/g)].map(entry => entry[1]);
	assert.ok(methods.length > 50, 'expected full CloudForge method allowlist');
	const missing = methods.filter(name => !contribSrc.includes(`'${name}'`));
	assert.deepEqual(missing, [], `Methods missing from cloudForgeService.contribution.ts: ${missing.join(', ')}`);
});
