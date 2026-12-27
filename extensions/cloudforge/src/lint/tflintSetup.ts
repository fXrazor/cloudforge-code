/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Where TFLint and its cloud rules are, and the configuration CloudForge runs it with.
// The service does the same for agents (service/src/lint.rs in cloudforge-backend): keep both in step.
// CloudForge does not ship TFLint: a part of it is under the Business Source License.

import * as fs from 'node:fs';
import * as path from 'node:path';

export const TFLINT_WINGET_ID = 'TerraformLinters.tflint';
export const TFLINT_PAGE = 'https://github.com/terraform-linters/tflint';

/** The rules for each cloud, in the versions that a set-up fetches. A newer one that is there is used. */
export const TFLINT_RULESETS: Readonly<Record<string, string>> = { azurerm: '0.33.0', aws: '0.50.0', google: '0.41.0' };

/** Good advice for a repository, but noise on every design. */
const NOISE = ['terraform_required_version', 'azurerm_resources_missing_prevent_destroy', 'azurerm_app_service_missing_auto_heal_setting'];

type Environment = Readonly<Record<string, string | undefined>>;

function list(folder: string): string[] {
	try { return fs.readdirSync(folder); } catch { return []; }
}

function isFile(file: string): boolean {
	try { return fs.statSync(file).isFile(); } catch { return false; }
}

function folderOf(environment: Environment, name: string): string | undefined {
	const key = Object.keys(environment).find(item => item.toLowerCase() === name.toLowerCase());
	const value = key ? environment[key] : undefined;
	return value && path.isAbsolute(value) ? value : undefined;
}

/** The program, on PATH or where the usual installers put it. A fresh install is not on PATH until a restart. */
export function findTflint(environment: Environment = process.env, exe = process.platform === 'win32' ? 'tflint.exe' : 'tflint'): string | undefined {
	const pathKey = Object.keys(environment).find(item => item.toLowerCase() === 'path');
	const folders = (pathKey ? environment[pathKey] ?? '' : '').split(path.delimiter).filter(folder => path.isAbsolute(folder));
	const local = folderOf(environment, 'LOCALAPPDATA');
	if (local) {
		const winget = path.join(local, 'Microsoft', 'WinGet');
		folders.push(path.join(winget, 'Links'));
		// Without the right to make links, winget leaves the program in its own folder only.
		const packages = path.join(winget, 'Packages');
		folders.push(...list(packages).filter(name => name.toLowerCase().startsWith(TFLINT_WINGET_ID.toLowerCase() + '_')).map(name => path.join(packages, name)));
		folders.push(path.join(local, 'Programs', 'tflint'));
	}
	const more: readonly [string, ...string[]][] = [['ProgramFiles', 'tflint'], ['ProgramW6432', 'tflint'], ['ProgramData', 'chocolatey', 'bin'], ['USERPROFILE', 'scoop', 'shims']];
	for (const [name, ...rest] of more) {
		const folder = folderOf(environment, name);
		if (folder) { folders.push(path.join(folder, ...rest)); }
	}
	return folders.map(folder => path.join(folder, exe)).find(isFile);
}

export function tflintPluginFolder(environment: Environment = process.env): string | undefined {
	const home = folderOf(environment, 'USERPROFILE') ?? folderOf(environment, 'HOME');
	return home && path.join(home, '.tflint.d', 'plugins');
}

function newestFirst(a: string, b: string): number {
	const [x, y] = [a, b].map(version => version.split('.').map(Number));
	return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
}

/** `true` for a ruleset put there by hand, else the newest version that `tflint --init` fetched. */
export function installedRuleset(folder: string, name: string, suffix = process.platform === 'win32' ? '.exe' : ''): string | true | undefined {
	const file = 'tflint-ruleset-' + name + suffix;
	if (isFile(path.join(folder, file))) { return true; }
	const versions = path.join(folder, 'github.com', 'terraform-linters', 'tflint-ruleset-' + name);
	return list(versions).filter(version => /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) && isFile(path.join(versions, version, file))).sort(newestFirst)[0];
}

/** Text in HCL, where `${` and `%{` would start a template. */
const quoted = (text: string) => JSON.stringify(text).replace(/([$%])\{/g, (_, sign: string) => sign + sign + '{');

/** The configuration for a run: Terraform's own rules, and those of each cloud in `rulesets`. */
export function tflintConfiguration(folder: string | undefined, rulesets: Readonly<Record<string, string | true>>): string {
	const names = folder ? Object.keys(rulesets) : [];
	const parts: string[] = [];
	if (folder && names.length) { parts.push('config {\n  plugin_dir = ' + quoted(folder) + '\n}'); }
	parts.push('plugin "terraform" {\n  enabled = true\n  preset  = "recommended"\n}');
	for (const name of names) {
		const version = rulesets[name];
		const from = version === true ? '' : '  version = "' + version + '"\n  source  = "github.com/terraform-linters/tflint-ruleset-' + name + '"\n';
		parts.push('plugin "' + name + '" {\n  enabled = true\n' + from + '}');
	}
	for (const rule of NOISE) {
		// A rule of a ruleset that is not loaded would be an error.
		if (rule.startsWith('terraform_') || names.some(name => rule.startsWith(name + '_'))) { parts.push('rule "' + rule + '" {\n  enabled = false\n}'); }
	}
	return parts.join('\n') + '\n';
}

/** The rulesets that are there and those that are not, for the given clouds. */
export function installedRulesets(folder: string | undefined, providers: readonly string[] = Object.keys(TFLINT_RULESETS)): { readonly found: Record<string, string | true>; readonly missing: readonly string[] } {
	const found: Record<string, string | true> = {};
	const missing: string[] = [];
	for (const name of providers.filter(item => Object.hasOwn(TFLINT_RULESETS, item))) {
		const version = folder && installedRuleset(folder, name);
		if (version) { found[name] = version; } else { missing.push(name); }
	}
	return { found, missing };
}
