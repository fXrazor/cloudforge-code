/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { describeTrivySummary, MAX_TRIVY_FINDINGS, parseTrivyReport, sortTrivyFindings, summariseTrivy, trivyConfigArgs, type TrivyFinding } from '../src/templates/trivyScan.ts';
import { scanWithTrivy, type ChildLike, type SpawnLike } from '../src/templates/trivyRunner.ts';

const REPORT = {
	SchemaVersion: 2,
	Results: [
		{
			Target: 'main.tf',
			Class: 'config',
			Type: 'terraform',
			Misconfigurations: [
				{
					ID: 'AVD-AWS-0001', Title: 'S3 bucket is public', Message: 'Bucket should not be public',
					Severity: 'HIGH', PrimaryURL: 'https://avd.aquasec.com/avd-aws-0001',
					CauseMetadata: { Resource: 'aws_s3_bucket.example', StartLine: 10, EndLine: 15 },
				},
				{
					ID: 'AVD-AZURE-0002', Title: 'Storage allows open', Description: 'Network rules should deny by default',
					Severity: 'MEDIUM', CauseMetadata: { Resource: 'azurerm_storage_account.sa', StartLine: 3 },
				},
			],
		},
	],
};

test('trivy config args ask for JSON on stdout', () => {
	assert.deepEqual(trivyConfigArgs('/tmp/arch'), ['config', '--quiet', '--format', 'json', '/tmp/arch']);
});

test('the Trivy report is parsed strictly into findings', () => {
	const { findings, truncated } = parseTrivyReport(REPORT);
	assert.equal(truncated, false);
	assert.equal(findings.length, 2);
	const first = findings[0] as TrivyFinding;
	assert.equal(first.id, 'AVD-AWS-0001');
	assert.equal(first.severity, 'HIGH');
	assert.equal(first.file, 'main.tf');
	assert.equal(first.line, 10);
	assert.equal(first.resource, 'aws_s3_bucket.example');
	assert.equal(first.url, 'https://avd.aquasec.com/avd-aws-0001');
	// Description is used when Message is absent.
	assert.equal(findings[1].message, 'Network rules should deny by default');
	assert.equal(findings[1].line, 3);
});

test('malformed entries are dropped, not trusted', () => {
	const { findings } = parseTrivyReport({
		Results: [
			{ Target: 'main.tf', Misconfigurations: [
				{ Title: 'no id', Severity: 'HIGH' },
				{ ID: 'X', Title: 'bad severity', Severity: 'NOPE' },
				{ ID: 'AVD-OK', Title: 'good', Severity: 'LOW' },
				'not an object',
			] },
			{ NotAResult: true },
		],
	});
	assert.equal(findings.length, 1);
	assert.equal(findings[0].id, 'AVD-OK');
	assert.equal(findings[0].file, 'main.tf');
});

test('a non-report returns no findings', () => {
	assert.deepEqual(parseTrivyReport(null), { findings: [], truncated: false });
	assert.deepEqual(parseTrivyReport({ Results: 'nope' }), { findings: [], truncated: false });
});

test('the report is capped at MAX_TRIVY_FINDINGS', () => {
	const many = Array.from({ length: MAX_TRIVY_FINDINGS + 5 }, (_, i) => ({ ID: 'A' + i, Title: 't', Severity: 'LOW' }));
	const { findings, truncated } = parseTrivyReport({ Results: [{ Target: 'x.tf', Misconfigurations: many }] });
	assert.equal(findings.length, MAX_TRIVY_FINDINGS);
	assert.equal(truncated, true);
});

test('the summary counts severities and reads as a short line', () => {
	const summary = summariseTrivy(parseTrivyReport(REPORT).findings);
	assert.deepEqual(summary, { critical: 0, high: 1, medium: 1, low: 0, unknown: 0, total: 2 });
	assert.equal(describeTrivySummary(summary), '1 high, 1 medium');
	assert.equal(describeTrivySummary(summariseTrivy([])), 'No issues found');
});

test('findings sort worst-first, stable within a severity', () => {
	const mk = (id: string, severity: TrivyFinding['severity']): TrivyFinding => ({ id, title: id, severity, message: '', file: 'main.tf' });
	const sorted = sortTrivyFindings([mk('low1', 'LOW'), mk('high1', 'HIGH'), mk('crit1', 'CRITICAL'), mk('low2', 'LOW'), mk('med1', 'MEDIUM'), mk('high2', 'HIGH')]);
	assert.deepEqual(sorted.map(f => f.id), ['crit1', 'high1', 'high2', 'med1', 'low1', 'low2']);
});

// A fake child process for the runner tests.
function fakeChild(): { child: ChildLike; stdout: EventEmitter; stderr: EventEmitter; emitClose: (code: number | null) => void; emitError: (error: NodeJS.ErrnoException) => void } {
	const stdout = new EventEmitter();
	const stderr = new EventEmitter();
	const child = new EventEmitter() as unknown as ChildLike & EventEmitter;
	(child as unknown as { stdout: EventEmitter }).stdout = stdout;
	(child as unknown as { stderr: EventEmitter }).stderr = stderr;
	(child as unknown as { kill: () => void }).kill = () => { /* ignore */ };
	return {
		child, stdout, stderr,
		emitClose: code => (child as unknown as EventEmitter).emit('close', code),
		emitError: error => (child as unknown as EventEmitter).emit('error', error),
	};
}

function spawnReturning(fake: ChildLike): SpawnLike {
	return () => fake;
}

test('the runner parses findings on a clean exit', async () => {
	const f = fakeChild();
	const promise = scanWithTrivy('/arch', spawnReturning(f.child));
	f.stdout.emit('data', Buffer.from(JSON.stringify(REPORT)));
	f.emitClose(0);
	const result = await promise;
	assert.equal(result.status, 'ok');
	assert.equal(result.status === 'ok' ? result.findings.length : 0, 2);
});

test('the runner reports unavailable when Trivy is not installed', async () => {
	const f = fakeChild();
	const promise = scanWithTrivy('/arch', spawnReturning(f.child));
	f.emitError(Object.assign(new Error('spawn failed'), { code: 'ENOENT' }));
	const result = await promise;
	assert.equal(result.status, 'unavailable');
});

test('the runner reports failed on a non-zero exit', async () => {
	const f = fakeChild();
	const promise = scanWithTrivy('/arch', spawnReturning(f.child));
	f.stderr.emit('data', Buffer.from('boom'));
	f.emitClose(2);
	const result = await promise;
	assert.equal(result.status, 'failed');
	assert.match(result.status === 'failed' ? result.message : '', /boom/);
});

test('the runner reports failed on unparseable output', async () => {
	const f = fakeChild();
	const promise = scanWithTrivy('/arch', spawnReturning(f.child));
	f.stdout.emit('data', Buffer.from('not json'));
	f.emitClose(0);
	const result = await promise;
	assert.equal(result.status, 'failed');
});