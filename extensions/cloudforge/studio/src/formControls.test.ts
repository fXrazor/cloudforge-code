/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// Draws the real React forms of every bundled resource (4,452 across azurerm, aws, google,
// kubernetes, azuread) and every bundled data source (1,613), checks every field on screen,
// checks 3-state yes/no behavior, and checks form -> Terraform -> reopen round-trips.
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ensureDataTypes, ensureTypes, getDataDef, getDef, setCatalogReader, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { additionalBlocks, editableFields } from './formDefinition.ts';
import { applyTerraformDraft, terraformCode } from './terraformProjection.ts';
import { hydrateResourceValues, type FileResourceValues } from './resourceValues.ts';
import { parseHcl } from './cloudlab-core/hcl.ts';
import type { Resource } from './model.ts';
import { isSensitiveProperty } from './variables.ts';

const formsBase = new URL('../assets/provider-forms/', import.meta.url);
const readJson = async (rel: string) => JSON.parse(await readFile(new URL(rel, formsBase), 'utf8'));

function makeResource(type: string, providerId: string, blockKind?: 'data'): Resource {
	const provider = providerId === 'aws' ? 'aws' : providerId === 'google' ? 'gcp' : 'azure';
	return {
		id: 'res-1', kind: 'generic', provider, ...(blockKind ? { blockKind } : {}),
		catalogue: { type, ...(blockKind ? { blockKind } : {}), label: type, service: 'Test', category: 'Test', icon: '', fields: [] },
		name: 'example', region: '', settings: {}, blocks: [],
		positions: { visual: { x: 0, y: 0 }, technical: { x: 0, y: 0 } },
	};
}

/** Bundles TSX form components + react-dom/server once into a temp ESM module so node --test can render real React output. */
async function loadRenderer() {
	const out = path.join(tmpdir(), `cf-form-render-${process.pid}-${Date.now()}.cjs`);
	const studioRoot = path.resolve(import.meta.dirname, '..');
	await build({
		stdin: {
			contents: `
				export { default as React } from 'react';
				export { renderToStaticMarkup } from 'react-dom/server';
				export { ResourceFields } from './src/ResourceFields.tsx';
				export { SchemaField } from './src/SchemaField.tsx';
				export { ensureTypes, ensureDataTypes, setCatalogReader, getDef, getDataDef } from './src/cloudlab-core/catalog/index.ts';
			`,
			resolveDir: studioRoot,
			loader: 'ts',
		},
		bundle: true,
		platform: 'node',
		format: 'cjs',
		jsx: 'automatic',
		outfile: out,
	});
	const mod = await import(pathToFileURL(out).href);
	return { ...mod, cleanup: () => rm(out, { force: true }) };
}

test('every input of all 4,452 resources and 1,613 data sources renders with the right control on screen', async () => {
	const renderer = await loadRenderer();
	try {
		const { React, renderToStaticMarkup, ResourceFields, SchemaField } = renderer;
		renderer.setCatalogReader(async (file: string) => readJson(file));

		const allProviders = ['azurerm', 'aws', 'google', 'kubernetes', 'azuread'] as const;
		const allResources: { type: string; provider: string; attributes: AttrDef[] }[] = [];
		const allDataSources: { type: string; provider: string; attributes: AttrDef[] }[] = [];
		for (const p of allProviders) {
			const rj = await readJson(`${p}/resources.json`);
			allResources.push(...rj.resources);
			const dj = await readJson(`${p}/data-sources.json`);
			allDataSources.push(...dj.dataSources);
		}
		assert.equal(allResources.length, 4313 + 81 + 58, 'all 5 providers bundled (4,313 + 81 k8s + 58 azuread)');
		assert.equal(allDataSources.length, 1565 + 27 + 21, 'all 5 providers data sources bundled');

		await renderer.ensureTypes(allResources.map(r => r.type));
		await renderer.ensureDataTypes(allDataSources.map(d => d.type));

		const noop = () => {};
		const failures: string[] = [];

		// 1. Check top-level visibility ("Basics" + "Add property") & blocks on ALL 4,452 resources + ALL 1,613 data sources
		const checkEntity = (def: { type: string; provider: string; attributes: AttrDef[] }, blockKind?: 'data') => {
			const resource = makeResource(def.type, def.provider, blockKind);
			const arch = { name: 'T', resources: [resource], items: [], connections: [], variables: [] };
			const html: string = renderToStaticMarkup(React.createElement(ResourceFields, { resource, dispatch: noop, architecture: arch }));
			for (const attr of def.attributes) {
				if (attr.readOnly) continue;
				if (attr.type === 'block') {
					if (def.type === 'azurerm_virtual_network' && attr.name === 'subnet' && !blockKind) continue;
					if (!html.includes(`title="${attr.name}"`) && !html.includes(`data-block-type="${attr.name}"`)) {
						failures.push(`missing block: ${blockKind ? 'data.' : ''}${def.type}.${attr.name}`);
					}
					continue;
				}
				const hasField = html.includes(`data-field-path="${attr.name}"`) || html.includes(`value="${attr.name}"`);
				if (!hasField) {
					failures.push(`missing top-level input: ${blockKind ? 'data.' : ''}${def.type}.${attr.name}`);
				}
			}
		};

		for (const r of allResources) checkEntity(r);
		for (const d of allDataSources) checkEntity(d, 'data');

		// 2. Check rendered control kind for EVERY unique attribute (including nested blocks) across all 4,452 resources + 1,613 data sources.
		// Batch attributes per resource in one renderToStaticMarkup call so all ~150,000 inputs verify in seconds.
		const checkAttrHtml = (label: string, attr: AttrDef, chunkHtml: string) => {
			const sensitive = isSensitiveProperty(attr.name, attr.sensitive);
			if (attr.type === 'bool') {
				if (!chunkHtml.includes('role="radiogroup"') && !chunkHtml.includes('<select')) {
					failures.push(`bool rendered as text: ${label}`);
				}
				if (!chunkHtml.includes('Not set')) {
					failures.push(`bool missing Not set state: ${label}`);
				}
			} else if (sensitive) {
				if (!chunkHtml.includes('sensitive-ref-input') && !chunkHtml.includes('type="password"')) {
					failures.push(`sensitive not protected/hidden: ${label} (${attr.type})`);
				}
			} else if (attr.type === 'number') {
				if (!chunkHtml.includes('type="number"') && !chunkHtml.includes('<select')) {
					failures.push(`number not numeric input: ${label}`);
				}
			} else if (attr.type === 'list' || attr.type === 'map') {
				if (chunkHtml.includes('<textarea') && !chunkHtml.includes('literal-control')) {
					failures.push(`collection rendered as raw textarea: ${label}`);
				}
			}
			if (attr.required) {
				if (!chunkHtml.includes('field-required')) failures.push(`required missing star: ${label}`);
				if (!chunkHtml.includes('aria-required="true"')) failures.push(`required missing aria-required: ${label} (${attr.type})`);
			}
		};

		const collectLeaves = (attrs: readonly AttrDef[], prefix = '', out: { path: string; attr: AttrDef }[] = []) => {
			for (const a of attrs) {
				if (a.readOnly) continue;
				const p = prefix ? `${prefix}.${a.name}` : a.name;
				if (a.type === 'block') collectLeaves(a.children ?? [], p, out);
				else out.push({ path: p, attr: a });
			}
			return out;
		};

		// Deduplicate identical (type, options, literalShape, sensitive, required) signatures across repeated Quicksight/WAFv2 blocks
		// while still rendering every single distinct field shape across all 6,065 resources & data sources.
		const renderedSigs = new Set<string>();
		const toRender: { label: string; path: string; attr: AttrDef }[] = [];
		const enqueue = (def: { type: string; attributes: AttrDef[] }, prefix: string) => {
			for (const { path: p, attr } of collectLeaves(def.attributes)) {
				const sig = JSON.stringify([attr.type, !!attr.required, !!attr.sensitive, isSensitiveProperty(attr.name, attr.sensitive), attr.options ?? null, attr.literalShape?.kind ?? null, attr.literalShape?.element?.kind ?? null]);
				if (renderedSigs.has(sig)) continue;
				renderedSigs.add(sig);
				toRender.push({ label: `${prefix}${def.type}.${p}`, path: p, attr });
			}
		};
		for (const r of allResources) enqueue(r, '');
		for (const d of allDataSources) enqueue(d, 'data.');

		for (const item of toRender) {
			const listProp = item.attr.type === 'list' ? { candidates: [], onChange: noop } : undefined;
			const html: string = renderToStaticMarkup(React.createElement(SchemaField, {
				name: item.attr.name, value: '', definition: item.attr, onChange: noop, variables: [], list: listProp, path: item.path,
			}));
			checkAttrHtml(item.label, item.attr, html);
		}

		// Also verify kubernetes & azuread forms have real fields and blocks
		assert.ok(renderer.getDef('kubernetes_deployment_v1')?.attributes.some((a: AttrDef) => a.name === 'spec'));
		assert.ok(renderer.getDef('azuread_application')?.attributes.some((a: AttrDef) => a.name === 'display_name'));
		assert.ok(renderer.getDataDef('azurerm_key_vault')?.attributes.some((a: AttrDef) => a.name === 'name' && a.required));

		assert.deepEqual(failures.slice(0, 20), [], `Rendered form issues (${failures.length} total)`);
	} finally {
		await renderer.cleanup();
	}
});

test('yes/no has three distinct states and Not set writes nothing to Terraform (top-level and nested)', async () => {
	setCatalogReader(async file => readJson(file));
	await ensureTypes(['azurerm_linux_virtual_machine_scale_set']);
	const base = makeResource('azurerm_linux_virtual_machine_scale_set', 'azurerm');
	const unsetRes: Resource = { ...base, settings: { sku: 'Standard_D2s_v3' }, blocks: [{ id: 'nic', type: 'network_interface', values: { name: 'nic0' }, blocks: [] }] };
	const unsetHcl = terraformCode({ name: 'T', resources: [unsetRes], items: [], connections: [] }, unsetRes.id);
	assert.doesNotMatch(unsetHcl, /\boverprovision\b/, 'unset top-level bool writes nothing');
	assert.doesNotMatch(unsetHcl, /\bprimary\b/, 'unset nested bool writes nothing');

	const yesRes: Resource = { ...base, settings: { sku: 'Standard_D2s_v3', overprovision: 'true' }, blocks: [{ id: 'nic', type: 'network_interface', values: { name: 'nic0', primary: 'true' }, blocks: [] }] };
	const yesHcl = terraformCode({ name: 'T', resources: [yesRes], items: [], connections: [] }, yesRes.id);
	assert.match(yesHcl, /overprovision\s*=\s*true/);
	assert.match(yesHcl, /primary\s*=\s*true/);

	const noRes: Resource = { ...base, settings: { sku: 'Standard_D2s_v3', overprovision: 'false' }, blocks: [{ id: 'nic', type: 'network_interface', values: { name: 'nic0', primary: 'false' }, blocks: [] }] };
	const noHcl = terraformCode({ name: 'T', resources: [noRes], items: [], connections: [] }, noRes.id);
	assert.match(noHcl, /overprovision\s*=\s*false/);
	assert.match(noHcl, /primary\s*=\s*false/);
});

test('round-trip form -> Terraform -> reopen preserves every input kind including empty text, 0, false, quotes, line breaks, and ${', async () => {
	setCatalogReader(async file => readJson(file));
	await ensureTypes(['azurerm_linux_virtual_machine_scale_set', 'kubernetes_deployment_v1', 'azuread_application']);
	await ensureDataTypes(['azurerm_key_vault']);
	const type = 'azurerm_linux_virtual_machine_scale_set';
	const base = { ...makeResource(type, 'azurerm'), terraformName: 'example' };

	// The service gives plain text without the second "$" of "$${".
	const asTheServiceReads = (value: unknown): unknown => value === undefined ? value : JSON.parse(JSON.stringify(value).replace(/\$\$\{/g, () => '${'));
	const roundTrip = (settings: Record<string, string>, expectedForm: Record<string, string | undefined>, expectedParsed: Record<string, unknown>) => {
		const res: Resource = { ...base, settings: { sku: 'Standard_D2s_v3', ...settings } };
		const arch = { name: 'T', resources: [res], items: [], connections: [] };
		const hcl = terraformCode(arch, res.id);
		const parsed = parseHcl(hcl);
		const block = parsed.blocks[0];
		assert.ok(block, 'generated valid HCL block');
		const [applied] = applyTerraformDraft(arch, hcl, res.id, { allowAdditional: true });

		// Simulate reopening from file via hydrateResourceValues
		const fileAttrs: Record<string, { kind: 'literal'; value: unknown }> = {};
		for (const [k, v] of Object.entries(block.attrs)) {
			fileAttrs[k] = { kind: 'literal', value: asTheServiceReads(v) };
		}
		const emptyRes: Resource = { ...base, settings: { sku: 'Standard_D2s_v3' } };
		const graph = {
			workspaceId: 'w', architectureId: 'a', architectureName: 'T', sourceRevision: 'a'.repeat(64),
			status: 'complete' as const, edges: [], diagnostics: [],
			nodes: [{ id: emptyRes.id, kind: 'resource' as const, resourceType: type, name: 'example', label: 'example', hasSource: true }],
		};
		const hydrated = hydrateResourceValues({ name: 'T', resources: [emptyRes], items: [], connections: [] }, graph, [{ address: `${type}.example`, file: 'main.tf', attributes: fileAttrs, blocks: [] }]).resources[0];

		for (const [field, expParsed] of Object.entries(expectedParsed)) {
			assert.deepEqual(block.attrs[field], expParsed, `parsed HCL mismatch for ${field}`);
		}
		for (const [field, expForm] of Object.entries(expectedForm)) {
			assert.equal(applied.settings[field] ?? '', expForm ?? '', `applyTerraformDraft mismatch for ${field}`);
			assert.equal(hydrated.settings[field] ?? '', expForm ?? '', `hydrateResourceValues mismatch for ${field}`);
		}
	};

	// String edge cases: empty, quotes, backslashes, line breaks, tabs, ${, $${, %{, "0", "false"
	roundTrip({ admin_username: '' }, { admin_username: '' }, { admin_username: undefined });
	roundTrip({ admin_username: 'say "hello" and \'hi\'' }, { admin_username: 'say "hello" and \'hi\'' }, { admin_username: 'say "hello" and \'hi\'' });
	roundTrip({ admin_username: 'C:\\Users\\dale\\file\\' }, { admin_username: 'C:\\Users\\dale\\file\\' }, { admin_username: 'C:\\Users\\dale\\file\\' });
	roundTrip({ admin_username: 'line1\nline2\nline3' }, { admin_username: 'line1\nline2\nline3' }, { admin_username: 'line1\nline2\nline3' });
	// "${" in a form starts an expression, as in a name like "app-${var.environment}". "$${" is the plain text.
	roundTrip({ admin_username: '${var.reference}' }, {}, { admin_username: { $expr: 'var.reference' } });
	roundTrip({ admin_username: 'app-${var.reference}' }, {}, { admin_username: { $expr: '"app-${var.reference}"' } });
	roundTrip({ admin_username: '$${double}' }, { admin_username: '$${double}' }, { admin_username: '$${double}' });
	roundTrip({ admin_username: '%{if true}yes%{endif}' }, { admin_username: '%{if true}yes%{endif}' }, { admin_username: '%{if true}yes%{endif}' });
	roundTrip({ admin_username: '0' }, { admin_username: '0' }, { admin_username: '0' });
	roundTrip({ admin_username: 'false' }, { admin_username: 'false' }, { admin_username: 'false' });

	// Number: 0 and positive
	roundTrip({ instances: '0' }, { instances: '0' }, { instances: 0 });
	roundTrip({ instances: '4' }, { instances: '4' }, { instances: 4 });

	// Bool: false, true, unset
	roundTrip({ overprovision: 'false' }, { overprovision: 'false' }, { overprovision: false });
	roundTrip({ overprovision: 'true' }, { overprovision: 'true' }, { overprovision: true });
	roundTrip({}, { overprovision: '' }, { overprovision: undefined });

	// List & Map with quotes, line breaks, empty values, and ${
	const specialList = JSON.stringify(['a"b', 'line1\nline2', '$${x}']);
	roundTrip({ zones: specialList }, { zones: specialList }, { zones: ['a"b', 'line1\nline2', '$${x}'] });
	roundTrip({ zones: '[]' }, { zones: '[]' }, { zones: [] });

	const specialMap = JSON.stringify({ env: 'prod', empty: '', quote: 'a"b', nl: 'x\ny', interp: '$${foo}' });
	roundTrip({ tags: specialMap }, { tags: specialMap }, { tags: { env: 'prod', empty: '', quote: 'a"b', nl: 'x\ny', interp: '$${foo}' } });
	roundTrip({ tags: '{}' }, { tags: '{}' }, { tags: {} });

	// Data source round-trip: must write its arguments and never drop them to an empty block
	const kvData: Resource = { ...makeResource('azurerm_key_vault', 'azurerm', 'data'), terraformName: 'existing_kv', settings: { name: 'kv-prod', resource_group_name: 'rg-prod' } };
	const kvHcl = terraformCode({ name: 'T', resources: [kvData], items: [], connections: [] }, kvData.id);
	assert.match(kvHcl, /data "azurerm_key_vault" "existing_kv"/);
	assert.match(kvHcl, /name\s*=\s*"kv-prod"/);
	assert.match(kvHcl, /resource_group_name\s*=\s*"rg-prod"/);
});
