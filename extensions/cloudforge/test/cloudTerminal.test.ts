/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	buildGuardedTerminalBanner,
	buildGuardedTerminalEnv,
	cloudTerminalDisplayName,
	isForbiddenSecretEnvKey,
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
