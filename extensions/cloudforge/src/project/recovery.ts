/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Projects whose folder is gone, as the service finds them in the history it kept.
// Pure TypeScript: no `vscode` import, so it runs under node:test.

import { dirname } from 'node:path/win32';

const MAX_ITEMS = 200;

export interface LostArchitecture {
	readonly historyId: string;
	/** Unknown for some histories from before CloudForge kept the name with them. */
	readonly displayName?: string;
	readonly lastChangedMs: number;
	readonly resourceCount: number;
	readonly fileCount: number;
	readonly hasCanvas: boolean;
	readonly resourceTypes: readonly string[];
}

/** One entry of `listLostProjects`. Architectures of unknown projects share one entry without a name and path. */
export interface LostProject {
	readonly displayName?: string;
	readonly path?: string;
	/** Its drive is not connected, so the project may still be there. */
	readonly driveMissing: boolean;
	readonly architectures: readonly LostArchitecture[];
}

/** What the reopened window still has to do for a project that was just recovered. */
export interface PendingRecovery {
	readonly workspaceFile: string;
	readonly createdAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const text = (value: unknown): string | undefined => typeof value === 'string' && value.length > 0 && value.length <= 1024 ? value : undefined;

function parseArchitecture(value: unknown): LostArchitecture[] {
	if (!isRecord(value) || typeof value.historyId !== 'string' || !/^[0-9a-f]{32}$/.test(value.historyId) || !isCount(value.lastChangedMs) || !isCount(value.resourceCount) || !isCount(value.fileCount)) {
		return [];
	}
	const displayName = text(value.displayName);
	return [{
		historyId: value.historyId, lastChangedMs: value.lastChangedMs, resourceCount: value.resourceCount, fileCount: value.fileCount, hasCanvas: value.hasCanvas === true,
		resourceTypes: Array.isArray(value.resourceTypes) ? value.resourceTypes.flatMap(item => text(item) ?? []) : [],
		...(displayName ? { displayName } : {}),
	}];
}

export function parseLostProjects(value: unknown): LostProject[] | undefined {
	if (!isRecord(value) || !Array.isArray(value.projects) || value.projects.length > MAX_ITEMS) {
		return undefined;
	}
	return value.projects.flatMap(item => {
		const architectures = isRecord(item) && Array.isArray(item.architectures) ? item.architectures.flatMap(parseArchitecture) : [];
		if (!isRecord(item) || !architectures.length) {
			return [];
		}
		const displayName = text(item.displayName), path = text(item.path);
		return [{ driveMissing: item.driveMissing === true, architectures, ...(displayName ? { displayName } : {}), ...(path ? { path } : {}) }];
	});
}

/** The lost project that was at `path`: its folder, or its workspace file. */
export function lostProjectAt(projects: readonly LostProject[], path: string): LostProject | undefined {
	const folder = (path.toLowerCase().endsWith('.code-workspace') ? dirname(path) : path).toLowerCase();
	return projects.find(project => project.path?.toLowerCase() === folder);
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export function describeLost(architecture: LostArchitecture): string {
	const types = architecture.resourceTypes.length ? ` (${architecture.resourceTypes.join(', ')})` : '';
	return `${plural(architecture.resourceCount, 'resource', 'resources')}${types}, ${plural(architecture.fileCount, 'file', 'files')}${architecture.hasCanvas ? ', with its canvas' : ''}`;
}

/** Before recovering: what comes back, and above all what does not. */
export function recoverQuestion(name: string, architectures: number, driveMissing: boolean): { readonly message: string; readonly detail: string } {
	const lines = [
		`${plural(architectures, 'architecture comes', 'architectures come')} back as last recorded in history: the Terraform files, the canvas and the history itself.`,
		'Not kept: Terraform state, variable values, saved secrets, modules in subfolders and documents. If something of this project is still running in the cloud, import it before you deploy, or Terraform will try to create it a second time.',
	];
	if (driveMissing) {
		lines.push('The drive of this project is not connected. If the project may still be on it, connect the drive and open it there instead.');
	} else {
		lines.push('If the folder is still in the Windows Recycle Bin, restore it there instead: that brings everything back.');
	}
	return { message: `Recover ${name}?`, detail: lines.join('\n\n') };
}

/** Whether the project now open is the one that was just recovered. */
export function isPendingRecovery(value: unknown, workspaceFile: string | undefined, now: number, lifetimeMs: number): value is PendingRecovery {
	return isRecord(value) && typeof value.workspaceFile === 'string' && isCount(value.createdAt) && now >= value.createdAt && now - value.createdAt < lifetimeMs && value.workspaceFile === workspaceFile;
}
