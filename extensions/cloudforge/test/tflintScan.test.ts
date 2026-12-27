/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
	describeTflintSummary,
	MAX_TFLINT_FINDINGS,
	normalizeLintFindings,
	parseTflintReport,
	summariseTflint,
	tflintArgs,
} from '../src/lint/tflintScan.ts';
import { lintWithTflint, type TflintChildLike, type TflintSpawnLike } from '../src/lint/tflintRunner.ts';
import { findTflint, installedRulesets, tflintConfiguration } from '../src/lint/tflintSetup.ts';
import type { TrivyFinding } from '../src/templates/trivyScan.ts';

const SAMPLE_REPORT = {
	issues: [
		{
			rule: {
				name: 'azurerm_linux_virtual_machine_invalid_size',
				severity: 'error',
				link: 'https://github.com/terraform-linters/tflint-ruleset-azurerm/blob/main/docs/rules/vm.md',
			},
			message: '"Standard_BOGUS" is an invalid value as size',
			range: {
				filename: 'compute.tf',
				start: { line: 14, column: 10 },
				end: { line: 14, column: 26 },
			},
		},
		{
			rule: {
				name: 'terraform_unused_declarations',
				severity: 'warning',
				link: 'https://github.com/terraform-linters/tflint-ruleset-terraform/blob/main/docs/rules/unused.md',
			},
			message: 'variable "old_tag" is declared but not used',
			range: {
				filename: './variables.tf',
				start: { line: 3, column: 1 },
			},
		},
		{
			rule: {
				name: 'terraform_naming_convention',
				severity: 'notice',
			},
			message: 'resource name should use snake_case',
			range: {
				filename: 'main.tf',
				start: { line: 1, column: 1 },
			},
		},
	],
	errors: [
		{
			message: 'Invalid block definition',
			severity: 'error',
			range: {
				filename: 'broken.tf',
				start: { line: 8, column: 2 },
			},
		},
	],
};

function makeFakeSpawn(exitCode: number | null, stdoutText: string, emitError?: NodeJS.ErrnoException): TflintSpawnLike {
	return () => {
		const child = new EventEmitter() as EventEmitter & {
			stdout: EventEmitter;
			stderr: EventEmitter;
			kill: () => void;
		};
		child.stdout = new EventEmitter();
		child.stderr = new EventEmitter();
		child.kill = () => { };
		queueMicrotask(() => {
			if (emitError) {
				child.emit('error', emitError);
				return;
			}
			if (stdoutText) {
				child.stdout.emit('data', Buffer.from(stdoutText, 'utf8'));
			}
			child.emit('close', exitCode);
		});
		return child as unknown as TflintChildLike;
	};
}

test('tflintArgs requests JSON without color', () => {
	assert.deepEqual(tflintArgs(), ['--format=json', '--no-color']);
});

test('parseTflintReport parses issues and top-level errors strictly and normalizes paths', () => {
	const { findings, truncated } = parseTflintReport(SAMPLE_REPORT);
	assert.equal(truncated, false);
	assert.equal(findings.length, 4);

	assert.equal(findings[0].rule, 'azurerm_linux_virtual_machine_invalid_size');
	assert.equal(findings[0].severity, 'error');
	assert.equal(findings[0].file, 'compute.tf');
	assert.equal(findings[0].line, 14);
	assert.equal(findings[0].column, 10);
	assert.match(findings[0].url ?? '', /^https:\/\//);

	assert.equal(findings[1].severity, 'warning');
	assert.equal(findings[1].file, 'variables.tf');

	assert.equal(findings[2].severity, 'info');
	assert.equal(findings[3].rule, 'tflint.error');
	assert.equal(findings[3].severity, 'error');
	assert.equal(findings[3].file, 'broken.tf');

	const summary = summariseTflint(findings);
	assert.deepEqual(summary, { errors: 2, warnings: 1, info: 1, total: 4 });
	assert.equal(describeTflintSummary(summary), '2 errors, 1 warning, 1 notice');
});

test('parseTflintReport drops malformed entries, rejects path traversal, and caps at MAX_TFLINT_FINDINGS', () => {
	const { findings: filtered } = parseTflintReport({
		issues: [
			{ rule: { name: 'bad_path', severity: 'error' }, message: 'escape', range: { filename: '../secret.tf', start: { line: 1 } } },
			{ rule: { name: 'abs_path', severity: 'error' }, message: 'abs', range: { filename: 'C:\\Windows\\win.ini', start: { line: 1 } } },
			{ rule: { name: 'bad_sev', severity: 'critical' }, message: 'unknown sev', range: { filename: 'main.tf' } },
			{ rule: { name: 'valid_rule', severity: 'warning', link: 'javascript:alert(1)' }, message: 'ok', range: { filename: 'main.tf', start: { line: 5 } } },
		],
	});
	assert.equal(filtered.length, 1);
	assert.equal(filtered[0].rule, 'valid_rule');
	assert.equal(filtered[0].url, undefined);

	const many = Array.from({ length: MAX_TFLINT_FINDINGS + 10 }, (_, idx) => ({
		rule: { name: `rule_${idx}`, severity: 'warning' },
		message: `msg ${idx}`,
		range: { filename: 'main.tf', start: { line: idx + 1 } },
	}));
	const capped = parseTflintReport({ issues: many });
	assert.equal(capped.findings.length, MAX_TFLINT_FINDINGS);
	assert.equal(capped.truncated, true);
});

test('normalizeLintFindings applies approved Trivy CRITICAL/HIGH -> error and MEDIUM/LOW -> warning split alongside TFLint', () => {
	const tflintFindings = parseTflintReport(SAMPLE_REPORT).findings;
	const trivyFindings: TrivyFinding[] = [
		{ id: 'AVD-AZU-0001', title: 'Public blob', severity: 'CRITICAL', message: 'Disable public access', file: 'storage.tf', line: 12 },
		{ id: 'AVD-AZU-0002', title: 'Open NSG', severity: 'HIGH', message: 'Restrict CIDR', file: 'network.tf', line: 20 },
		{ id: 'AVD-AZU-0003', title: 'Missing log', severity: 'MEDIUM', message: 'Enable logs', file: 'storage.tf', line: 5 },
		{ id: 'AVD-AZU-0004', title: 'Low note', severity: 'LOW', message: 'Optional hardening', file: 'storage.tf', line: 9 },
		{ id: 'AVD-AZU-0005', title: 'Unknown', severity: 'UNKNOWN', message: 'Unclassified', file: 'storage.tf', line: 15 },
	];

	const combined = normalizeLintFindings(tflintFindings, trivyFindings);
	assert.equal(combined.counts.errors, 4);   // 2 TFLint errors + CRITICAL + HIGH
	assert.equal(combined.counts.warnings, 3); // 1 TFLint warning + MEDIUM + LOW
	assert.equal(combined.counts.info, 2);     // 1 TFLint notice + UNKNOWN
	assert.equal(combined.findings[0].severity, 'error');
	assert.ok(combined.findings.some(f => f.tool === 'tflint' && f.severity === 'error'));
	assert.ok(combined.findings.some(f => f.tool === 'trivy' && f.code === 'AVD-AZU-0001' && f.severity === 'error'));
	assert.ok(combined.findings.some(f => f.tool === 'trivy' && f.code === 'AVD-AZU-0003' && f.severity === 'warning'));
});

test('lintWithTflint handles exit 0, exit 2 (issues found), ENOENT unavailable, and bad JSON gracefully', async () => {
	const clean = await lintWithTflint('/tmp/arch', makeFakeSpawn(0, JSON.stringify({ issues: [], errors: [] })));
	assert.equal(clean.status, 'ok');
	assert.equal(clean.findings.length, 0);

	// TFLint returns exit code 2 when lint issues are present!
	const withIssues = await lintWithTflint('/tmp/arch', makeFakeSpawn(2, JSON.stringify(SAMPLE_REPORT)));
	assert.equal(withIssues.status, 'ok');
	assert.equal(withIssues.findings.length, 4);

	const enoent = Object.assign(new Error('not found'), { code: 'ENOENT' });
	const missing = await lintWithTflint('/tmp/arch', makeFakeSpawn(null, '', enoent));
	assert.equal(missing.status, 'unavailable');

	const badJson = await lintWithTflint('/tmp/arch', makeFakeSpawn(2, 'not valid json'));
	assert.equal(badJson.status, 'failed');
});

test('TFLint is found where winget puts it, also without a link, and before a restart', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tflint-'));
	const folder = path.join(root, 'Microsoft', 'WinGet', 'Packages', 'TerraformLinters.tflint_Microsoft.Winget.Source_8wekyb3d8bbwe');
	fs.mkdirSync(folder, { recursive: true });
	assert.equal(findTflint({ LocalAppData: root }, 'tflint.exe'), undefined);
	fs.writeFileSync(path.join(folder, 'tflint.exe'), '');
	assert.equal(findTflint({ LocalAppData: root }, 'tflint.exe'), path.join(folder, 'tflint.exe'));
	// A relative PATH entry would run a program from the project's own folder.
	assert.equal(findTflint({ Path: '.' + path.delimiter + 'bin' }, 'tflint.exe'), undefined);
});

test('the configuration names only the rulesets that are there, the newest of each', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tflint-'));
	for (const version of ['0.9.0', '0.33.0', 'junk']) {
		const folder = path.join(root, 'github.com', 'terraform-linters', 'tflint-ruleset-azurerm', version);
		fs.mkdirSync(folder, { recursive: true });
		fs.writeFileSync(path.join(folder, 'tflint-ruleset-azurerm' + (process.platform === 'win32' ? '.exe' : '')), '');
	}
	const { found, missing } = installedRulesets(root, ['azurerm', 'aws']);
	assert.deepEqual([found, missing], [{ azurerm: '0.33.0' }, ['aws']]);
	const text = tflintConfiguration(root, found);
	assert.match(text, /version = "0\.33\.0"/);
	assert.match(text, /azurerm_resources_missing_prevent_destroy/);
	assert.doesNotMatch(text, /"aws"/);
	assert.doesNotMatch(tflintConfiguration(undefined, {}), /azurerm|plugin_dir/);
	assert.match(tflintConfiguration('C:\\Users\\${x}', { aws: true }), /plugin_dir = "C:\\\\Users\\\\\$\$\{x\}"/);
});

test('an error that names a file is a finding, one that does not is the reason TFLint did not run', async () => {
	const inFile = { issues: [], errors: [{ message: 'There is no closing brace', severity: 'error', range: { filename: 'x.tf', start: { line: 1, column: 10 } } }] };
	const finding = await lintWithTflint('/tmp/arch', makeFakeSpawn(1, JSON.stringify(inFile)));
	assert.equal(finding.status === 'ok' && finding.findings[0].file, 'x.tf');
	const refused = await lintWithTflint('/tmp/arch', makeFakeSpawn(1, JSON.stringify({ issues: [], errors: [{ message: 'Plugin "google" not found', severity: 'error' }] })));
	assert.deepEqual(refused, { status: 'failed', message: 'Plugin "google" not found' });
});
