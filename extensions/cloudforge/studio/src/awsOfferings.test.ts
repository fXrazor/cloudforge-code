import test from 'node:test';
import assert from 'node:assert/strict';
import {
	awsEksVersionSupportWarning,
	awsEksVersionsStatusNotice,
	awsInstanceTypesStatusNotice,
	filterAwsInstanceTypes,
	isAwsEc2InstanceTypeResource,
	normalizeAwsRegion,
} from './awsOfferings.ts';

test('normalizeAwsRegion validates AWS region format and rejects metacharacters', () => {
	assert.equal(normalizeAwsRegion(' US-East-1 '), 'us-east-1');
	assert.equal(normalizeAwsRegion('us-gov-west-1'), 'us-gov-west-1');
	assert.equal(normalizeAwsRegion('eastus'), '');
	assert.equal(normalizeAwsRegion('us-east-1; whoami'), '');
	assert.equal(normalizeAwsRegion('us--east-1'), '');
});

test('filterAwsInstanceTypes matches name and family and caps results', () => {
	const items = [
		{ name: 'm6i.large', family: 'm6i', zones: ['us-east-1a', 'us-east-1b'] },
		{ name: 't3.micro', family: 't3', zones: ['us-east-1a'] },
		{ name: 't3.small', family: 't3', zones: ['us-east-1a'] },
	];
	assert.equal(isAwsEc2InstanceTypeResource('aws_instance'), true);
	assert.equal(isAwsEc2InstanceTypeResource('aws_launch_template'), true);
	assert.equal(isAwsEc2InstanceTypeResource('aws_s3_bucket'), false);
	assert.deepEqual(filterAwsInstanceTypes(items, 't3').map(i => i.name), ['t3.micro', 't3.small']);
	assert.deepEqual(filterAwsInstanceTypes(items, '', 2).map(i => i.name), ['m6i.large', 't3.micro']);
});

test('AWS status notices and EKS extended-support warnings are honest and non-blocking', () => {
	assert.match(
		awsInstanceTypesStatusNotice({
			status: 'ok',
			region: 'us-east-1',
			refreshedAt: '2026-12-07T00:00:00Z',
			instanceTypes: [{ name: 't3.micro', family: 't3', zones: ['us-east-1a'] }],
			truncated: false,
		}) ?? '',
		/session-only · does not guarantee deployment capacity/,
	);
	const eksPayload = {
		status: 'ok' as const,
		region: 'us-east-1',
		refreshedAt: '2026-12-07T00:00:00Z',
		versions: [
			{ version: '1.32', status: 'STANDARD_SUPPORT', isDefault: true, defaultPlatformVersion: 'eks.1' },
			{ version: '1.29', status: 'EXTENDED_SUPPORT', isDefault: false },
		],
		truncated: false,
	};
	assert.match(awsEksVersionsStatusNotice(eksPayload) ?? '', /2 EKS versions/);
	assert.equal(awsEksVersionSupportWarning(eksPayload, '1.32'), undefined);
	assert.match(awsEksVersionSupportWarning(eksPayload, '1.29') ?? '', /Extended Support/);
});
