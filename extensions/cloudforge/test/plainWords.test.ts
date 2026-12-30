/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksInWords, copiesInWords, explainTemplate, explanationPage, withNewBlocks } from '../src/learning/plainWords/explainDesign.ts';
import { AWS_WORDS } from '../src/learning/plainWords/awsWords.ts';
import { AZURE_WORDS } from '../src/learning/plainWords/azureWords.ts';
import { GOOGLE_WORDS, KUBERNETES_WORDS } from '../src/learning/plainWords/googleWords.ts';
import { nameOfType, officialPage, officialPageTypes, PARTS, plainWords, plainWordTypes, terraformPage } from '../src/learning/plainWords/plainWords.ts';
import { parseTemplateLearning } from '../src/learning/templateLearning.ts';

const files = [{
	fileName: 'main.tf', contents: `
data "azurerm_client_config" "current" {}
resource "azurerm_linux_web_app" "site" {
  for_each = var.sites
  name     = "app-\${each.key}"
}
resource "azurerm_virtual_network_peering" "app" {}
resource "azurerm_resource_group_policy_assignment" "https" { count = var.enforce ? 1 : 0 }
resource "azurerm_brand_new" "a" {}
module "network" { source = "x" }
`}, { fileName: 'notes.md', contents: 'resource "aws_vpc" "no" {}' }];

test('every line of the dictionary is complete and no type is there twice', () => {
	const lines = [AZURE_WORDS, AWS_WORDS, GOOGLE_WORDS, KUBERNETES_WORDS].join('\n').split('\n').filter(line => line.trim());
	for (const line of lines) {
		const [type, name, what, part, ...rest] = line.split(' | ');
		assert.ok(name && what?.endsWith('.') && Object.hasOwn(PARTS, part) && rest.length <= 1, line);
		assert.ok(what.length <= 180, `keep it short: ${type}`);
	}
	assert.equal(plainWordTypes().length, lines.length);
});

test('a type is found, also under another version, and one without words still has a name', () => {
	assert.equal(plainWords('azurerm_subnet')?.name, 'Subnet'); assert.equal(plainWords('kubernetes_deployment')?.name, 'Deployment'); assert.equal(plainWords('azurerm_brand_new'), undefined);
	assert.match(plainWords('azurerm_resource_group_policy_assignment')!.need, /^Not to run.*only lose the check\.$/); assert.equal(nameOfType('azurerm_redis_cache'), 'Redis cache');
});

test('every kind of block has an official page, except the ones that only ask who you are', () => {
	assert.deepEqual(plainWordTypes().filter(type => !officialPage(type)).sort(), ['archive_file', 'azuread_client_config', 'azurerm_client_config']);
	assert.deepEqual(officialPageTypes().filter(type => !plainWords(type)), []);
	for (const type of officialPageTypes()) {
		const page = officialPage(type)!;
		assert.ok(page.title && page.source, `${type}: a title, and a source we know`); assert.match(page.url, /^https:\/\/[^\s|()]+$/); assert.ok(!page.quote || /[.…]$/.test(page.quote), type);
	}
	assert.equal(officialPage('kubernetes_deployment')?.source, 'Kubernetes documentation'); assert.equal(officialPage('azurerm_brand_new'), undefined);
});

test('the Terraform page follows the kind, the provider and its version', () => {
	assert.equal(terraformPage('azurerm_subnet'), 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/subnet');
	assert.equal(terraformPage('aws_vpc', { data: true, version: '6.73.1' }), 'https://registry.terraform.io/providers/hashicorp/aws/6.73.1/docs/data-sources/vpc');
	assert.equal(terraformPage('cloudflare_zone', { source: 'registry.terraform.io/cloudflare/cloudflare', version: '~> 5' }), 'https://registry.terraform.io/providers/cloudflare/cloudflare/latest/docs/resources/zone');
	assert.equal(terraformPage('cloudflare_zone'), undefined);
});

test('copies are explained by what makes them', () => {
	const words = (entries: Record<string, string>) => copiesInWords(new Map(Object.entries(entries)));
	assert.equal(words({}), undefined); assert.equal(words({ count: '1' }), undefined); assert.equal(words({ count: '3' }), '3 copies of the same block.'); assert.match(words({ count: '0' })!, /none/);
	assert.match(words({ count: 'var.on ? 1 : 0' })!, /Only made when the setting `on`/); assert.match(words({ for_each: 'var.sites' })!, /each entry in the setting `sites`/);
	assert.equal(words({ for_each: 'toset(["app", "api"])' }), 'One copy for each of: `app`, `api`.'); assert.equal(words({ for_each: 'local.hosts' }), 'One copy for each item in a list.');
});

test('blocks are sorted by the part they play, with why they are here', () => {
	const text = blocksInWords(files, { notes: { 'azurerm_linux_web_app.site': 'Your sites | both.\n\nMore.' }, links: true });
	assert.deepEqual(text.match(/^### .*/gm), ['### The main parts', '### Links between parts', '### Protection', '### Only looked up', '### Not explained yet', '### Ready-made packages']);
	assert.match(text, /5 blocks of 5 kinds/); assert.match(text, /\*\*×2\*\*/);
	assert.match(text, /\[site\]\(#azurerm_linux_web_app\.site\): Your sites \\\| both\. One copy for each entry in the setting `sites`\. \|/);
	assert.match(text, /“Azure App Service is a platform [^|]*\[Overview of Azure App Service\]\(https:\/\/learn\.microsoft\.com[^)]*\), Microsoft Learn · \[Terraform settings\]\(https:\/\/registry[^)]*linux_web_app\)/);
	assert.doesNotMatch(text, /VPC/); assert.match(text, /\*\*Brand new\*\*/);
});

test('a template has its story first, and one without notes still has its blocks', () => {
	const learning = parseTemplateLearning({ plain: { like: 'An office.', steps: ['One.', 'Two.'] }, notes: {}, decisions: [{ title: 'Why', detail: 'Because.' }] });
	assert.deepEqual(explainTemplate('Two sites.', files, learning).match(/^## .*/gm), ['## What happens', '## Why it is built this way', '## The blocks']);
	assert.match(explainTemplate('Two sites.', files), /^Two sites\.\n\n## The blocks\n/); assert.equal(parseTemplateLearning({})?.plain, undefined);
});

test('an update writes only the blocks again', () => {
	const page = explanationPage('shop', files, {}).replace('Write what you want', 'Ask Ann. Write what you want');
	const next = withNewBlocks('My first line.\n\n' + page, [{ fileName: 'main.tf', contents: 'resource "aws_vpc" "main" {}' }], {})!;
	assert.match(next, /^My first line\./); assert.match(next, /1 block of 1 kind\./); assert.doesNotMatch(next, /web_app/); assert.match(next, /## My notes\nAsk Ann\./);
	assert.equal(withNewBlocks(next, [{ fileName: 'main.tf', contents: 'resource "aws_vpc" "main" {}' }], {}), next, 'the same design changes nothing');
	assert.equal(withNewBlocks('# Mine', files, {}), undefined);
});
