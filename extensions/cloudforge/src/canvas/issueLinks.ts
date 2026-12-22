/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Ties a Problems row to the resource (and form field) it is about, so a click on the row's code
 * opens the Studio form at that field. Pure: no `vscode` import, so the tests run in plain Node.
 */

export const SHOW_ISSUE_COMMAND = 'cloudforge.showIssueInStudio';

/** What a Problems row needs to know about the canvas node it refers to. */
export interface IssueNode {
	readonly id: string;
	readonly resourceType: string | null;
	readonly name: string;
	readonly sourceFile?: string;
	readonly sourceLine?: number;
}

/** The arguments of {@link SHOW_ISSUE_COMMAND}. */
export interface IssueTarget {
	readonly architectureId: string;
	readonly resourceId: string;
	readonly fieldPath?: string;
}

const MAX_ID = 512;
const MAX_PATH = 256;

/** The Terraform address shown for a node: `azurerm_subnet.app`, or the name of a non-resource node. */
export function issueAddress(node: IssueNode): string {
	return node.resourceType ? `${node.resourceType}.${node.name}` : node.name;
}

/** The code text on a Problems row: the address, then the field when the check names one. */
export function issueCodeLabel(node: IssueNode, fieldPath?: string): string {
	return fieldPath ? `${issueAddress(node)} › ${fieldPath}` : issueAddress(node);
}

/** The `command:` link (as a string) that opens the Studio form for an issue. */
export function issueCommandLink(target: IssueTarget): string {
	const args = target.fieldPath ? [target.architectureId, target.resourceId, target.fieldPath] : [target.architectureId, target.resourceId];
	return `command:${SHOW_ISSUE_COMMAND}?${encodeURIComponent(JSON.stringify(args))}`;
}

/** Reads the command's arguments back; anything malformed is refused. */
export function parseIssueTarget(args: readonly unknown[]): IssueTarget | undefined {
	const [architectureId, resourceId, fieldPath] = args;
	if (typeof architectureId !== 'string' || !architectureId || architectureId.length > MAX_ID
		|| typeof resourceId !== 'string' || !resourceId || resourceId.length > MAX_ID) {
		return undefined;
	}
	if (fieldPath !== undefined && (typeof fieldPath !== 'string' || !fieldPath || fieldPath.length > MAX_PATH)) {
		return undefined;
	}
	return fieldPath ? { architectureId, resourceId, fieldPath } : { architectureId, resourceId };
}

/** The node an engine diagnostic names by its Terraform address (`azurerm_subnet.app`, `module.x...` is not matched). */
export function nodeForAddress<T extends IssueNode>(nodes: readonly T[], address: string | undefined): T | undefined {
	if (!address) {
		return undefined;
	}
	// `azurerm_subnet.app[0]` and `azurerm_subnet.app["a"]` belong to the same block.
	const bare = address.replace(/\[[^\]]*\]$/, '');
	return nodes.find(node => node.resourceType !== null && issueAddress(node) === bare);
}

/**
 * The node whose block contains a reported file and line: the last node in that file that starts
 * on or before the line. A line before every block (a provider block, say) has no node.
 */
export function nodeForLocation<T extends IssueNode>(nodes: readonly T[], file: string | undefined, line: number | undefined): T | undefined {
	if (!file || typeof line !== 'number' || line < 1) {
		return undefined;
	}
	const normal = (value: string) => value.replace(/\\/g, '/').replace(/^\.\//, '');
	const wanted = normal(file);
	let best: T | undefined;
	for (const node of nodes) {
		if (!node.sourceFile || !node.sourceLine || normal(node.sourceFile) !== wanted || node.sourceLine > line) {
			continue;
		}
		if (!best || (best.sourceLine ?? 0) < node.sourceLine) {
			best = node;
		}
	}
	return best;
}

/**
 * The file that carries the Problems row of a resource which is not saved yet: the file it will be saved to when that
 * is there already, else `main.tf`, else the first file of the architecture.
 */
export function draftIssueFile(wanted: string | undefined, files: Iterable<string | undefined>): string {
	const known = [...new Set([...files].filter((file): file is string => !!file))].sort();
	const find = (name: string | undefined) => name === undefined ? undefined : known.find(file => file.toLowerCase() === name.toLowerCase());
	return find(wanted) ?? find('main.tf') ?? known[0] ?? 'main.tf';
}
