/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * What to do about a change that someone made in the cloud: take it over in the design, or stop
 * managing that setting. Putting the cloud back is an ordinary deployment. Both choices change the
 * design only, so they are saved, reviewed and undone like any other edit.
 */
import type { CloudDriftView, DriftBlock, DriftResource, DriftSetting, DriftValue } from '../../src/deploy/cloudDrift.ts';
import { terraformValueText, writeBlock } from './additionalTerraform.ts';
import { getDef } from './cloudlab-core/catalog/index.ts';
import { parseHcl, type HclBlock } from './cloudlab-core/hcl.ts';
import { isExpr, isRef, type Value } from './cloudlab-core/model.ts';
import { tidyMeta } from './metaArguments.ts';
import type { Architecture, Resource } from './model.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { applyTerraformDraft, terraformCode } from './terraformProjection.ts';
import type { HostFormSchema } from './liveSchema.ts';

/** The resource on the canvas, and whether the address is one of several made with count or for_each. */
export function driftedResource(architecture: Architecture, address: string): { readonly resource: Resource; readonly repeated: boolean } | undefined {
	const plain = address.replace(/\[(?:\d+|"[^"]*")\]$/, '');
	const resource = architecture.resources.find(item => resourceIdentity(item) === plain);
	return resource && { resource, repeated: plain !== address };
}

const isMap = (value: Value | undefined): value is Record<string, Value> => typeof value === 'object' && value !== null && !Array.isArray(value) && !isExpr(value) && !isRef(value);
const empty = (value: DriftValue | Value | undefined): boolean => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
const same = (a: Value | undefined, b: DriftValue | undefined): boolean => (empty(a) && empty(b)) || JSON.stringify(a) === JSON.stringify(b);

interface Place { readonly value: Value | undefined; set(value: DriftValue): void }

/** Where a setting is written in the resource's Terraform, or why it cannot be changed from here. */
function place(block: HclBlock, path: readonly string[]): Place | string {
	const [name, ...rest] = path;
	const written = block.attrs[name];
	if (isExpr(written) || isRef(written)) { return name + ' comes from ' + terraformValueText(written) + '. Change it there.'; }
	const children = block.blocks.filter(child => child.type === name);
	if (rest.length && children.length) { return children.length === 1 ? place(children[0], rest) : 'There are several ' + name + ' blocks. Change the right one in the form.'; }
	const write = (into: Record<string, Value>, key: string): Place => ({
		value: into[key],
		set: value => { if (empty(value)) { delete into[key]; } else { into[key] = structuredClone(value) as Value; } },
	});
	if (!rest.length) { return write(block.attrs, name); }
	if (rest.length > 1 || (written === undefined && getDef(block.labels[0])?.attributes.some(item => item.name === name && item.type === 'block'))) { return 'Add ' + name + ' in the form.'; }
	const map = written ?? {};
	if (!isMap(map)) { return 'Change ' + name + ' in the form.'; }
	const entry = map[rest[0]];
	if (isExpr(entry) || isRef(entry)) { return path.join('.') + ' comes from ' + terraformValueText(entry) + '. Change it there.'; }
	return { value: entry, set: value => { write(map, rest[0]).set(value); block.attrs[name] = map; } };
}

const written = (architecture: Architecture, resource: Resource): HclBlock => parseHcl(terraformCode(architecture, resource.id)).blocks[0];

/** Only for reading. An edit replaces the resource, so its own values cannot change under the same object. */
const readBlocks = new WeakMap<Resource, HclBlock>();
function readBlock(architecture: Architecture, resource: Resource): HclBlock {
	const block = readBlocks.get(resource) ?? written(architecture, resource);
	readBlocks.set(resource, block);
	return block;
}

/** `ignore_changes` cannot point inside a set of blocks, so a block is ignored as a whole. */
export function ignorePath(resource: Resource, setting: DriftSetting): string {
	const [name, key] = setting.path;
	const isBlock = getDefType(resource, name) === 'block';
	return key === undefined || isBlock || setting.path.length > 2 ? name : name + '[' + JSON.stringify(key) + ']';
}

const getDefType = (resource: Resource, name: string): string | undefined =>
	resource.blocks.some(block => block.type === name) ? 'block' : getDef(resourceIdentity(resource).split('.')[0])?.attributes.find(item => item.name === name)?.type;

export type DriftDecision = 'open' | 'kept' | 'ignored';

/** Read from the design itself, so undo and edits elsewhere count too. */
export function driftDecision(architecture: Architecture, address: string, setting: DriftSetting): DriftDecision {
	const found = driftedResource(architecture, address);
	if (!found) { return 'open'; }
	const ignored = found.resource.meta?.lifecycle?.ignoreChanges ?? [];
	if (ignored.includes(setting.path[0]) || ignored.includes(ignorePath(found.resource, setting))) { return 'ignored'; }
	if (found.repeated || setting.after === undefined || setting.without) { return 'open'; }
	try {
		const at = place(readBlock(architecture, found.resource), setting.path);
		return typeof at !== 'string' && same(at.value, setting.after) ? 'kept' : 'open';
	} catch { return 'open'; }
}

/** The resource with the cloud's value in it, or why that has to be done by hand. */
export function keepCloudValue(architecture: Architecture, address: string, setting: DriftSetting, schema?: HostFormSchema): Resource[] | string {
	const found = driftedResource(architecture, address);
	if (!found) { return address.startsWith('module.') ? 'This is inside a module. Change the module.' : 'This is not on the canvas.'; }
	if (found.repeated) { return 'This is one of several made with count or for_each. Change it in the files.'; }
	if (setting.after === undefined) { return 'Change ' + setting.path[0] + ' in the form.'; }
	try {
		const block = written(architecture, found.resource);
		const at = place(block, setting.path);
		if (typeof at === 'string') { return at; }
		if (setting.undone && empty(at.value) && !empty(setting.before)) { return 'The design does not show how ' + setting.path.join('.') + ' is set. Change it in the files.'; }
		at.set(setting.after);
		return applyTerraformDraft(architecture, writeBlock(block) + '\n', found.resource.id, { allowAdditional: true, ...(schema ? { schema } : {}) });
	} catch { return 'Change ' + setting.path.join('.') + ' in the form.'; }
}

/** The change that makes Terraform leave this setting to the cloud. */
export function ignoreCloudValue(architecture: Architecture, address: string, setting: DriftSetting): { readonly id: string; readonly meta: Resource['meta'] } | undefined {
	const resource = driftedResource(architecture, address)?.resource;
	if (!resource) { return undefined; }
	const ignoreChanges = [...resource.meta?.lifecycle?.ignoreChanges ?? []];
	const path = ignorePath(resource, setting);
	if (!ignoreChanges.includes(path)) { ignoreChanges.push(path); }
	return { id: resource.id, meta: tidyMeta({ ...resource.meta, lifecycle: { ...resource.meta?.lifecycle, ignoreChanges } }) };
}

/** What is still open about a resource: a deletion, or settings nobody decided on yet. */
export function openSettings(architecture: Architecture, resource: DriftResource): readonly DriftSetting[] {
	return resource.settings.filter(setting => setting.undone && driftDecision(architecture, resource.address, setting) === 'open');
}

/** The mark on the canvas, by element id. It goes when everything about the resource is decided. */
export function driftMarks(architecture: Architecture, drift: CloudDriftView | undefined): ReadonlyMap<string, DriftResource['change']> {
	const marks = new Map<string, DriftResource['change']>();
	for (const resource of drift?.stage === 'checked' ? drift.resources : []) {
		const found = driftedResource(architecture, resource.address);
		const open = resource.change === 'deleted' ? resource.putBack === 'create' : openSettings(architecture, resource).length > 0;
		if (found && open && marks.get(found.resource.id) !== 'deleted') { marks.set(found.resource.id, resource.change); }
	}
	return marks;
}

export function driftValueText(value: DriftValue | undefined): string {
	if (empty(value)) { return 'not set'; }
	return Array.isArray(value) ? value.map(item => String(item)).join(', ') : String(value);
}

/** A firewall rule or other block on one line: `from_port 22, to_port 22, protocol tcp`. */
export function driftBlockText(block: DriftBlock): string {
	return Object.entries(block).filter(([, value]) => value !== false && value !== 0).map(([name, value]) => name + ' ' + driftValueText(value)).join(', ');
}
