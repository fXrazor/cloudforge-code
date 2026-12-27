/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BundleReadError, bundleArchitectureName, readProjectBundle, readTerraformZipArchive } from '../src/project/projectBundle.ts';
import { buildProjectBundle } from '../studio/src/projectBundle.ts';
import { sampleArchitecture } from '../studio/src/fixture.ts';
import { readZip, writeZip } from '../studio/src/zipArchive.ts';

const limits = { maxEntries: 64, maxEntryBytes: 1 << 22, maxTotalBytes: 1 << 24 };

test('extension reads a Studio-exported bundle into starter files and the canvas model', async () => {
	const built = await buildProjectBundle({ architecture: sampleArchitecture(), source: { mode: 'sample' } });
	const bundle = readProjectBundle(Buffer.from(built.bytes));
	assert.equal(bundle.name, 'Production network');
	const names = bundle.terraformFiles.map(file => file.fileName);
	assert.ok(names.includes('main.tf'));
	assert.ok(names.every(name => /\.(tf|tf\.json|tfvars)$/.test(name) && !name.includes('/')));
	assert.ok(bundle.skippedFiles.some(name => name.includes('/') || name.startsWith('.')), 'nested and dot files are reported, not created');
	assert.ok(names.length <= 16);
	assert.deepEqual(bundle.warnings, []);
	assert.equal((bundle.architecture as { resources: unknown[] }).resources.length, sampleArchitecture().resources.length);
});

test('extension bundle reader rejects tampered Terraform and non-bundles', async () => {
	const built = await buildProjectBundle({ architecture: sampleArchitecture(), source: { mode: 'sample' } });
	const entries = await readZip(built.bytes, limits);
	const tampered = entries.map(entry => entry.path === 'terraform/main.tf' ? { ...entry, data: new TextEncoder().encode('resource "x" "y" {}\n') } : entry);
	const tamperedBytes = await writeZip(tampered);
	assert.throws(() => readProjectBundle(Buffer.from(tamperedBytes)), /manifest digest/);
	assert.throws(() => readProjectBundle(Buffer.from('not a zip')), /not a ZIP/);
	const other = await writeZip([{ path: 'readme.txt', data: new TextEncoder().encode('hi') }]);
	assert.throws(() => readProjectBundle(Buffer.from(other)), /not a CloudForge project bundle/);
});

test('bundle architecture names are folder-safe and unique', () => {
	assert.equal(bundleArchitectureName('Production network', new Set()), 'production-network');
	assert.equal(bundleArchitectureName('Production network', new Set(['production-network'])), 'production-network-2');
	assert.equal(bundleArchitectureName('../..', new Set()), 'imported');
});

test('readTerraformZipArchive extracts Brainboard-style ZIP with wrapper folder, nested modules, tfvars separation, and skips state/secrets/metadata', async () => {
	const enc = (s: string) => new TextEncoder().encode(s);
	const zipBytes = await writeZip([
		{ path: 'brainboard-prod/main.tf', data: enc('resource "aws_vpc" "main" { cidr_block = "10.0.0.0/16" }\n') },
		{ path: 'brainboard-prod/modules/vpc/main.tf', data: enc('variable "cidr" {}\n') },
		{ path: 'brainboard-prod/user_data.tftpl', data: enc('#!/bin/bash\necho hello\n') },
		{ path: 'brainboard-prod/prod.tfvars', data: enc('env = "prod"\n') },
		{ path: 'brainboard-prod/terraform.tfstate', data: enc('{"version": 4}\n') },
		{ path: 'brainboard-prod/.git/config', data: enc('[core]\n') },
		{ path: 'brainboard-prod/.env', data: enc('SECRET=1\n') },
		{ path: 'brainboard-prod/brainboard.json', data: enc('{"canvas": true}\n') },
	]);
	const parsed = readTerraformZipArchive(zipBytes, 'download.zip');
	assert.equal(parsed.kind, 'terraform-zip');
	assert.equal(parsed.suggestedName, 'brainboard-prod');
	assert.deepEqual(
		parsed.files.map(f => f.relativePath),
		['main.tf', 'modules/vpc/main.tf', 'user_data.tftpl']
	);
	assert.deepEqual(parsed.tfvarsFiles.map(f => f.relativePath), ['prod.tfvars']);
	assert.equal(parsed.skippedCount, 4);
	assert.equal(parsed.work, undefined);
	// The record of who built what comes along with a ZIP from CloudForge. Nothing else in that folder does.
	const own = readTerraformZipArchive(await writeZip([
		{ path: 'main.tf', data: enc('resource "aws_vpc" "main" {}\n') },
		{ path: '.cloudforge/work.jsonl', data: enc('{"title":"Add the hub"}\n') }, { path: '.cloudforge/view.json', data: enc('{}') }
	]), 'hub.zip');
	assert.ok(own.kind === 'terraform-zip');
	assert.deepEqual([own.work, own.files.map(f => f.relativePath), own.skippedCount], ['{"title":"Add the hub"}\n', ['main.tf'], 1]);
});

test('readTerraformZipArchive recognizes CloudForge project bundles and rejects Zip-Slip or non-Terraform ZIPs', async () => {
	const built = await buildProjectBundle({ architecture: sampleArchitecture(), source: { mode: 'sample' } });
	const bundleParsed = readTerraformZipArchive(built.bytes, 'prod.cloudforge.zip');
	assert.equal(bundleParsed.kind, 'cloudforge-bundle');
	assert.equal(bundleParsed.bundle.name, 'Production network');

	const enc = (s: string) => new TextEncoder().encode(s);
	// Patch a valid ZIP's filename bytes (`xx/evil.tf` -> `../evil.tf`) to simulate a malicious Zip-Slip archive.
	const baseZip = Buffer.from(await writeZip([
		{ path: 'xx/evil.tf', data: enc('resource "null_resource" "x" {}\n') },
	]));
	const marker = Buffer.from('xx/evil.tf', 'utf8');
	const traversal = Buffer.from('../evil.tf', 'utf8');
	let offset = baseZip.indexOf(marker);
	while (offset !== -1) {
		traversal.copy(baseZip, offset);
		offset = baseZip.indexOf(marker, offset + traversal.length);
	}
	assert.throws(() => readTerraformZipArchive(baseZip, 'evil.zip'), err => err instanceof BundleReadError && /unsafe path/i.test(err.message));

	const noTf = await writeZip([
		{ path: 'notes/readme.md', data: enc('# hello\n') },
	]);
	assert.throws(() => readTerraformZipArchive(noTf, 'docs.zip'), err => err instanceof BundleReadError && /does not contain any Terraform/i.test(err.message));
});
