/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Environments: the same design with different values. Each one is a `<name>.tfvars` file that a plan can add on top of
// what every plan loads (defaults, terraform.tfvars and *.auto.tfvars). This works out what each environment ends up with.
// Zero React/DOM imports; tested directly in Node.

import type { InputFile, InputReply } from './inputFiles.ts';
import { hclValue, isSensitiveProperty, type VariableDefinition, type VariableValue } from './variables.ts';

export const sharedFile = 'terraform.tfvars';
export type EnvironmentValues = Readonly<Record<string, Readonly<Record<string, VariableValue>>>>;
export type EnvironmentCell =
	| { readonly from: 'own'; readonly value?: VariableValue; /** In the file, but not a plain value Studio can read. */ readonly unread?: true }
	| { readonly from: 'shared' | 'default'; readonly value?: VariableValue; readonly file?: string; readonly unread?: true }
	| { readonly from: 'missing' };
export interface EnvironmentRow { readonly variable: VariableDefinition; /** Secrets are kept elsewhere, and nested values are edited in code. */ readonly locked?: 'secret' | 'complex'; readonly shared: EnvironmentCell; readonly cells: Readonly<Record<string, EnvironmentCell>>; readonly differs: boolean }

export const isSecretInput = (variable: VariableDefinition, stored: readonly string[] = []) => !!variable.sensitive || stored.includes(variable.name) || isSensitiveProperty(variable.name);
export const environmentName = (file: string) => file.replace(/\.tfvars(\.json)?$/, '');
export const environmentFiles = (files: readonly InputFile[]) => files.filter(item => !item.autoLoaded).map(item => item.file).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
const order = (file: string) => { const at = [/^(?:dev|development|local)\b/i, /^(?:test|qa|int)/i, /^(?:stag|uat|preprod|pre-prod)/i, /^(?:prod|production|live)\b/i].findIndex(match => match.test(file)); return at < 0 ? 9 : at; };

/** The file for a new environment, or what is wrong with its name. */
export function environmentFile(name: string, files: readonly string[]): { readonly file: string } | { readonly problem: string } {
	const wanted = environmentName(name.trim()).replace(/\s+/g, '-'); const file = wanted + '.tfvars';
	if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,60}$/.test(wanted)) { return { problem: 'Use letters, digits, dashes and underscores, such as dev or prod-eu.' }; }
	if (/^terraform$|\.auto$/i.test(wanted)) { return { problem: 'Terraform loads that file for every environment. Choose another name.' }; }
	if (/^default$/i.test(wanted)) { return { problem: 'Terraform keeps the name default for the shared state. Choose another name.' }; }
	return files.some(item => item.toLowerCase() === file.toLowerCase()) ? { problem: wanted + ' is already there.' } : { file };
}

/** The file every plan loads that decides this input: Terraform reads terraform.tfvars first and *.auto.tfvars after it, in name order. */
export function sharedSource(files: readonly InputFile[], name: string): string | undefined {
	const loaded = files.filter(item => item.autoLoaded && item.names.includes(name)).map(item => item.file); const rank = (file: string) => file === sharedFile ? 0 : file === sharedFile + '.json' ? 1 : 2;
	return loaded.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1)).at(-1);
}

export function environmentTable(variables: readonly VariableDefinition[], files: readonly InputFile[], values: EnvironmentValues, columns: readonly string[], stored: readonly string[] = []): EnvironmentRow[] {
	const read = (file: string, name: string) => { const value = values[file]?.[name]; return value === undefined ? { unread: true as const } : { value }; };
	return [...variables].sort((a, b) => a.name.localeCompare(b.name)).map(variable => {
		const { name } = variable; const locked = isSecretInput(variable, stored) ? 'secret' as const : variable.type === 'object' || variable.type === 'any' ? 'complex' as const : undefined;
		const file = sharedSource(files, name); const shared: EnvironmentCell = file ? { from: 'shared', file, ...read(file, name) } : variable.defaultValue !== undefined ? { from: 'default', value: variable.defaultValue } : { from: 'missing' };
		const cells = Object.fromEntries(columns.map(column => [column, files.some(item => item.file === column && item.names.includes(name)) ? { from: 'own' as const, ...read(column, name) } : shared]));
		return { variable, ...(locked ? { locked } : {}), shared, cells, differs: new Set(Object.values(cells).map(cellText)).size > 1 };
	});
}

/** What is deployed in one environment. `undefined` when the engine does not know, such as with a remote backend. */
export function environmentStatus(states: InputReply['environments'], file: string): { readonly undecided: boolean; readonly resources: number } | undefined {
	if (!states) { return undefined; }
	const name = environmentName(file).toLowerCase(); const state = states.environments.find(item => item.name.toLowerCase() === name);
	return { undecided: state ? state.undecided : states.shared.resources > 0 && !states.shared.environment, resources: state?.resources ?? 0 };
}
/** Environments that still have resources deployed although their variables file is gone. */
export const deployedWithoutFile = (states: InputReply['environments']) => states?.environments.filter(item => !item.hasFile && item.resources > 0) ?? [];
export const resourcesText = (count: number) => count === 0 ? 'not deployed' : count === 1 ? '1 deployed' : count + ' deployed';

export function cellText(cell: EnvironmentCell): string { return cell.from === 'missing' ? '' : cell.unread || cell.value === undefined ? 'Set in code' : typeof cell.value === 'string' ? cell.value || '""' : hclValue(cell.value); }
/** Inputs that a plan of this environment would stop and ask for. Secrets are not counted: a file never holds them. */
export const missingIn = (rows: readonly EnvironmentRow[], column: string) => rows.filter(row => row.locked !== 'secret' && (row.cells[column] ?? row.shared).from === 'missing').map(row => row.variable.name);
/** The values that a copy of an environment starts with: its own ones, so what is shared stays shared. */
export const ownValues = (rows: readonly EnvironmentRow[], column: string): Record<string, VariableValue> => Object.fromEntries(rows.flatMap(row => { const cell = row.cells[column]; return !row.locked && cell?.from === 'own' && cell.value !== undefined && cell.value !== null ? [[row.variable.name, cell.value]] : []; }));
