/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Terraform and OpenTofu load these on every plan, so they are never offered as a choice. */
export function isAutoLoadedVarFile(name: string): boolean {
	const lower = name.toLowerCase();
	return lower === 'terraform.tfvars' || lower === 'terraform.tfvars.json' || lower.endsWith('.auto.tfvars') || lower.endsWith('.auto.tfvars.json');
}

/** Same rule as the deploy commands: a bare `.tfvars` / `.tfvars.json` file name in the architecture folder. */
export function isSafeVarFileName(name: string): boolean {
	return !name.startsWith('.') && !/[<>:"/\\|?*]/.test(name) && /\.tfvars(\.json)?$/i.test(name);
}

export interface VarFileChoice {
	/** `undefined` means "no extra variables file". */
	readonly file: string | undefined;
	readonly picked: boolean;
}

/**
 * The variables files a plan can add, in the order to offer them: "none" first, then the files
 * by name. The last file used for this architecture is marked, if it is still there. Returns an
 * empty list when there is nothing to choose, so the caller plans without asking.
 */
export function varFileChoices(files: readonly string[], lastUsed: string | undefined): readonly VarFileChoice[] {
	const extra = [...new Set(files.filter(name => isSafeVarFileName(name) && !isAutoLoadedVarFile(name)))]
		.sort((a, b) => a.localeCompare(b));
	if (!extra.length) {
		return [];
	}
	const remembered = lastUsed !== undefined && extra.includes(lastUsed) ? lastUsed : undefined;
	return [
		{ file: undefined, picked: remembered === undefined },
		...extra.map(file => ({ file, picked: file === remembered })),
	];
}
