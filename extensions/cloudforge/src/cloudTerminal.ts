/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure, zero-vscode-dependency parser and defense-in-depth sanitizer for Rust `prepareCloudTerminal`.
// Enforces that NO secret, token, key, or credential file env var can ever reach a VS Code terminal.

import type { CloudProvider } from './sidePanel/model';

export type CloudTerminalIntent = 'shell' | 'signIn';

export interface CloudTerminalPrep {
	readonly status: 'ready' | 'cliMissing';
	readonly detail?: string;
	readonly provider: CloudProvider;
	readonly intent: CloudTerminalIntent;
	readonly cliDir?: string;
	readonly env: Readonly<Record<string, string>>;
	readonly signInCommand: string;
	readonly contextSummary: string;
	readonly securityNotice: string;
}

const VALID_PROVIDERS = new Set<string>(['azure', 'aws', 'google']);
const VALID_INTENTS = new Set<string>(['shell', 'signIn']);

/** Defense-in-depth allowlist of non-secret env vars permitted in a Guarded Cloud Terminal. */
const ALLOWED_TERMINAL_ENV_KEYS = new Set<string>([
	'AZURE_CORE_COLLECT_TELEMETRY',
	'AWS_PAGER',
	'AWS_PROFILE',
	'AWS_DEFAULT_REGION',
	'CLOUDSDK_COMPONENT_MANAGER_DISABLE_UPDATE_CHECK',
	'CLOUDSDK_CORE_PROJECT',
]);

/** Safe fixed sign-in command patterns accepted from the Rust service. */
const SAFE_SIGN_IN_COMMAND = /^(?:az login|aws sso login(?: --profile [A-Za-z0-9_.-]{1,64})?|gcloud auth login)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, max: number): string | undefined {
	if (typeof value !== 'string') { return undefined; }
	const trimmed = value.trim();
	return trimmed.length > 0 && trimmed.length <= max && !/[\u0000-\u001f\u007f]/.test(trimmed) ? trimmed : undefined;
}

export function isForbiddenSecretEnvKey(key: string): boolean {
	const upper = key.trim().toUpperCase();
	return (
		upper.includes('SECRET') ||
		upper.includes('TOKEN') ||
		upper.includes('KEY') ||
		upper.includes('PASSWORD') ||
		upper.includes('PASSWD') ||
		upper.includes('CREDENTIAL') ||
		upper.includes('AUTH') ||
		!ALLOWED_TERMINAL_ENV_KEYS.has(upper)
	);
}

export function parseCloudTerminalPrep(value: unknown): CloudTerminalPrep | undefined {
	if (!isRecord(value)) { return undefined; }
	if (value.status !== 'ready' && value.status !== 'cliMissing') { return undefined; }
	if (typeof value.provider !== 'string' || !VALID_PROVIDERS.has(value.provider)) { return undefined; }
	if (typeof value.intent !== 'string' || !VALID_INTENTS.has(value.intent)) { return undefined; }
	const signInCommand = boundedString(value.signInCommand, 128);
	if (!signInCommand || !SAFE_SIGN_IN_COMMAND.test(signInCommand)) { return undefined; }
	const contextSummary = boundedString(value.contextSummary, 256);
	const securityNotice = boundedString(value.securityNotice, 256);
	if (!contextSummary || !securityNotice) { return undefined; }

	const env: Record<string, string> = {};
	if (isRecord(value.env)) {
		for (const [key, rawVal] of Object.entries(value.env)) {
			if (isForbiddenSecretEnvKey(key)) { continue; }
			if (typeof rawVal === 'string' && rawVal.length <= 128 && !/[\u0000-\u001f\u007f]/.test(rawVal)) {
				env[key] = rawVal;
			}
		}
	}

	const cliDir = typeof value.cliDir === 'string' && /^[a-zA-Z]:\\/.test(value.cliDir) && value.cliDir.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value.cliDir)
		? value.cliDir
		: undefined;

	return {
		status: value.status,
		...(boundedString(value.detail, 256) ? { detail: boundedString(value.detail, 256) } : {}),
		provider: value.provider as CloudProvider,
		intent: value.intent as CloudTerminalIntent,
		...(cliDir ? { cliDir } : {}),
		env,
		signInCommand,
		contextSummary,
		securityNotice,
	};
}

export function cloudTerminalDisplayName(provider: CloudProvider): string {
	switch (provider) {
		case 'azure': return 'CloudForge · Azure CLI';
		case 'aws': return 'CloudForge · AWS CLI';
		case 'google': return 'CloudForge · Google Cloud CLI';
	}
}

export function buildGuardedTerminalEnv(prep: CloudTerminalPrep, basePath: string | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(prep.env)) {
		if (!isForbiddenSecretEnvKey(k)) {
			out[k] = v;
		}
	}
	if (prep.cliDir) {
		out.PATH = basePath ? `${prep.cliDir};${basePath}` : prep.cliDir;
	}
	return out;
}

const NON_PROD_PATTERN = /\b(?:non[-_]?prod|pre[-_]?prod|npd)\b/i;
const PROD_PATTERN = /(?:^|[^a-z0-9])(?:prod|production|prd|live)(?:$|[^a-z0-9])/i;

/** Returns true when a non-secret account label, profile, or project summary indicates Production. */
export function isProductionLabel(text: string | undefined): boolean {
	if (!text) { return false; }
	const cleaned = text.replace(NON_PROD_PATTERN, '');
	return PROD_PATTERN.test(cleaned);
}

export function isProductionTerminalPrep(prep: CloudTerminalPrep): boolean {
	return (
		isProductionLabel(prep.contextSummary) ||
		isProductionLabel(prep.env.AWS_PROFILE) ||
		isProductionLabel(prep.env.CLOUDSDK_CORE_PROJECT)
	);
}

export function buildGuardedTerminalBanner(prep: CloudTerminalPrep): string {
	const prodHeader = isProductionTerminalPrep(prep)
		? '⚠ PRODUCTION ACCOUNT LINKED — verify every command before running.\r\n'
		: '';
	return `${prodHeader}${prep.contextSummary}\r\n${prep.securityNotice}`;
}
