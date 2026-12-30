/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// What the extension knows about the SSH keys the service makes: never the private half.
// No runtime `vscode` import, so `node --test` can load it directly.

export type SshKeyAlgorithm = 'ed25519' | 'rsa4096';
export const SSH_PUBLIC_KEY = /^(ssh-ed25519|ssh-rsa) [A-Za-z0-9+/]{40,4096}={0,2}( [\w.@-]{1,128})?$/;
/** The name of a key pair. The service uses it in a file name. */
export const SSH_KEY_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

export interface SshKey {
	readonly secretId: string;
	readonly name: string;
	readonly algorithm: SshKeyAlgorithm;
	readonly publicKey: string;
	/** False when a key pair of this name was there already. */
	readonly created: boolean;
}

/** Reads the answer of `createSshKey`. Only the fields above are taken over. */
export function parseSshKey(value: unknown): SshKey | undefined {
	const key = (value as { key?: Record<string, unknown> } | undefined)?.key;
	return typeof key === 'object' && key !== null && typeof key.secretId === 'string' && typeof key.name === 'string' &&
		(key.algorithm === 'ed25519' || key.algorithm === 'rsa4096') && typeof key.publicKey === 'string' && SSH_PUBLIC_KEY.test(key.publicKey)
		? { secretId: key.secretId, name: key.name, algorithm: key.algorithm, publicKey: key.publicKey, created: key.created === true }
		: undefined;
}

/** The two halves of a public key that matter: the comment at the end may differ. */
export const samePublicKey = (one: string, other: string): boolean => one.trim().split(/\s+/, 2).join(' ') === other.trim().split(/\s+/, 2).join(' ');

/**
 * The command that makes one key with the project script. A name that could change the command is refused.
 * The script prints the public key only. The private key goes to the .ssh folder, outside the project.
 */
export function sshScriptCommand(name: string, rsa: boolean, platform = process.platform): string | undefined {
	if (!SSH_KEY_NAME.test(name) || name.startsWith('TF_VAR_')) { return undefined; }
	if (platform === 'win32') {
		return `powershell -ExecutionPolicy Bypass -File scripts\\cloudforge-secrets.ps1 key ${name}${rsa ? ' -Rsa' : ''}`;
	}
	return `bash scripts/cloudforge-secrets.sh key ${name}${rsa ? ' --rsa' : ''}`;
}
