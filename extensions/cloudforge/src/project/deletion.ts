/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What the delete, restore and permanent-delete dialogs say, and the service results behind them.
// Pure TypeScript: no `vscode` import, so it runs under node:test.

const MAX_ITEMS = 256;

/** `previewArchitectureDelete`. */
export interface ArchitectureDeletePreview {
	readonly displayName: string;
	/** `link`: only the entry in the project goes; the Terraform files stay where they are. */
	readonly removes: 'files' | 'link';
	readonly fileCount: number;
	/** Resources in Terraform state, per environment. The name is empty for the only state. */
	readonly deployments: readonly { readonly name: string; readonly resources: number }[];
	readonly remoteState: boolean;
}

/** One entry of `listDeletedArchitectures`. */
export interface DeletedArchitecture {
	readonly deletedId: string;
	readonly displayName: string;
	readonly deletedMs: number;
	readonly fileCount: number;
	readonly deployedResources: number;
}

/** `previewProjectDelete`. */
export interface ProjectDeletePreview {
	readonly displayName: string;
	readonly architectureCount: number;
	readonly fileCount: number;
	readonly deployed: readonly { readonly displayName: string; readonly resources: number }[];
	readonly remoteState: boolean;
}

export interface DeleteQuestion {
	readonly message: string;
	readonly detail: string;
	/** Something is, or may be, deployed: a click is not enough, the name must be typed. */
	readonly typeName: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isName(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 255;
}

export function parseArchitectureDeletePreview(value: unknown, architectureId: string): ArchitectureDeletePreview | undefined {
	if (!isRecord(value) || value.architectureId !== architectureId || !isName(value.displayName) || (value.removes !== 'files' && value.removes !== 'link')
		|| !isCount(value.fileCount) || typeof value.remoteState !== 'boolean' || !Array.isArray(value.deployments) || value.deployments.length > MAX_ITEMS) {
		return undefined;
	}
	const deployments: { name: string; resources: number }[] = [];
	for (const item of value.deployments) {
		if (!isRecord(item) || typeof item.name !== 'string' || !isCount(item.resources)) {
			return undefined;
		}
		deployments.push({ name: item.name, resources: item.resources });
	}
	return { displayName: value.displayName, removes: value.removes, fileCount: value.fileCount, deployments, remoteState: value.remoteState };
}

export function parseDeletedArchitectures(value: unknown, workspaceId: string): DeletedArchitecture[] | undefined {
	if (!isRecord(value) || value.workspaceId !== workspaceId || !Array.isArray(value.deleted) || value.deleted.length > MAX_ITEMS) {
		return undefined;
	}
	return value.deleted.flatMap(item => isRecord(item) && typeof item.deletedId === 'string' && /^deleted-[0-9a-f]{16}$/.test(item.deletedId)
		&& isName(item.displayName) && isCount(item.deletedMs) && isCount(item.fileCount) && isCount(item.deployedResources)
		? [{ deletedId: item.deletedId, displayName: item.displayName, deletedMs: item.deletedMs, fileCount: item.fileCount, deployedResources: item.deployedResources }]
		: []);
}

export function parseProjectDeletePreview(value: unknown, workspaceId: string): ProjectDeletePreview | undefined {
	if (!isRecord(value) || value.workspaceId !== workspaceId || !isName(value.displayName) || !isCount(value.architectureCount) || !isCount(value.fileCount)
		|| typeof value.remoteState !== 'boolean' || !Array.isArray(value.deployed) || value.deployed.length > MAX_ITEMS * 2) {
		return undefined;
	}
	const deployed: { displayName: string; resources: number }[] = [];
	for (const item of value.deployed) {
		if (!isRecord(item) || !isName(item.displayName) || !isCount(item.resources)) {
			return undefined;
		}
		deployed.push({ displayName: item.displayName, resources: item.resources });
	}
	return { displayName: value.displayName, architectureCount: value.architectureCount, fileCount: value.fileCount, deployed, remoteState: value.remoteState };
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const files = (count: number): string => plural(count, 'file', 'files');
const resources = (count: number): string => plural(count, 'resource', 'resources');

const REMOTE_STATE = 'Its Terraform state is kept somewhere else, so CloudForge cannot tell whether anything is still deployed.';

/** The one question before an architecture is deleted, from the Explorer, the project list or the dashboard. */
export function architectureDeleteQuestion(preview: ArchitectureDeletePreview, canvasUnsaved: boolean, notes = 0): DeleteQuestion {
	const name = preview.displayName;
	if (preview.removes === 'link') {
		return {
			message: `Remove ${name} from this project?`,
			detail: 'Its Terraform files stay where they are. Only the entry in this CloudForge project is removed, and you can import the folder again.',
			typeName: false,
		};
	}
	const total = preview.deployments.reduce((sum, item) => sum + item.resources, 0);
	const lines: string[] = [];
	if (total > 0) {
		const named = preview.deployments.filter(item => item.name);
		const where = named.length ? ` (${preview.deployments.map(item => `${item.name || 'shared'}: ${item.resources}`).join(', ')})` : '';
		lines.push(`${resources(total)} ${total === 1 ? 'is' : 'are'} still deployed${where}. Deleting the architecture does not remove ${total === 1 ? 'it' : 'them'} from the cloud, and you may keep paying. To remove ${total === 1 ? 'it' : 'them'}, cancel and destroy the deployment first.`);
	} else if (preview.remoteState) {
		lines.push(REMOTE_STATE);
	}
	if (canvasUnsaved) {
		lines.push('The canvas has changes that are not saved to the Terraform files. They will be lost. Cancel and save first to keep them.');
	}
	lines.push(`Its ${files(preview.fileCount)} move to Deleted architectures, with its canvas and history, and its tabs close. You can restore it from there.`);
	lines.push(notes ? `${plural(notes, 'note is', 'notes are')} written on its canvas and ${notes === 1 ? 'goes' : 'go'} with it. Keep ${notes === 1 ? 'it' : 'them'} to make ${notes === 1 ? 'it a project page' : 'them project pages'} first. Its project pages stay in Documents.` : 'Its project pages stay in Documents.');
	return { message: `Delete ${name}?`, detail: lines.join('\n\n'), typeName: total > 0 };
}

/** The question before a deleted architecture is removed for good. */
export function discardQuestion(item: DeletedArchitecture): DeleteQuestion {
	const lines: string[] = [];
	if (item.deployedResources > 0) {
		lines.push(`Its state still lists ${resources(item.deployedResources)} as deployed. Without that state, Terraform can no longer manage or destroy ${item.deployedResources === 1 ? 'it' : 'them'}: you would have to do it by hand in the cloud portal.`);
	}
	lines.push(`This removes its ${files(item.fileCount)}, history, recovery snapshots, saved canvas and agent access from this PC. This cannot be undone.`);
	return { message: `Delete ${item.displayName} permanently?`, detail: lines.join('\n\n'), typeName: item.deployedResources > 0 };
}

export function projectDeleteQuestion(preview: ProjectDeletePreview): DeleteQuestion {
	const lines: string[] = [];
	if (preview.deployed.length > 0) {
		const listed = preview.deployed.slice(0, 8).map(item => `• ${item.displayName}: ${resources(item.resources)}`);
		if (preview.deployed.length > 8) {
			listed.push(`• and ${preview.deployed.length - 8} more`);
		}
		lines.push(`Still deployed:\n${listed.join('\n')}\nDeleting the project does not remove these from the cloud, and you may keep paying. Destroy them first.`);
	} else if (preview.remoteState) {
		lines.push('Some Terraform state is kept somewhere else, so CloudForge cannot tell whether anything is still deployed.');
	}
	lines.push(`This deletes the whole project folder: ${plural(preview.architectureCount, 'architecture', 'architectures')}, any deleted architectures still kept, and any repositories cloned into it. ${files(preview.fileCount)} in total.`);
	lines.push('Recycle Bin: you can put the folder back, and its history, stored secrets and cloud links still work.\nPermanently: those are removed too. This cannot be undone.');
	return { message: `Delete the project ${preview.displayName}?`, detail: lines.join('\n\n'), typeName: preview.deployed.length > 0 };
}

/** A free name for a restored architecture whose own name was taken meanwhile. */
export function restoredName(name: string, taken: readonly string[]): string {
	const used = new Set(taken.map(item => item.toLowerCase()));
	if (!used.has(name.toLowerCase())) {
		return name;
	}
	const base = `${name.slice(0, 200)} restored`;
	let candidate = base;
	for (let index = 2; used.has(candidate.toLowerCase()); index++) {
		candidate = `${base} ${index}`;
	}
	return candidate;
}

/**
 * Architectures that were in the project and are not any more. One that is back under the same name
 * (a replaced folder gets a new id) is not gone.
 */
export function goneArchitectures<T extends { readonly architectureId: string; readonly displayName: string }>(before: readonly T[], after: readonly T[]): T[] {
	const ids = new Set(after.map(item => item.architectureId));
	const names = new Set(after.map(item => item.displayName.toLowerCase()));
	return before.filter(item => !ids.has(item.architectureId) && !names.has(item.displayName.toLowerCase()));
}
