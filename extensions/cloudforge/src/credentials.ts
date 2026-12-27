/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { env, l10n, Uri, window, workspace } from 'vscode';
import { parseSshKey, type SshKey, type SshKeyAlgorithm } from './credentialsModel';

type Reply = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: { readonly code: string } };
/** Asks the service for something that belongs to the open project. */
type Call = (method: string, params: Record<string, unknown>) => Promise<Reply>;

/** Makes an SSH key pair, or gives the one of this name. The private half stays in the service. */
export async function createSshKey(call: Call, name: string, algorithm: SshKeyAlgorithm): Promise<SshKey | { readonly error: string }> {
	const reply = await window.withProgress({ location: { viewId: 'cloudforge.connections' } }, () => call('createSshKey', { name, algorithm }));
	const key = reply.ok ? parseSshKey(reply.value) : undefined;
	if (!key) {
		return { error: !reply.ok && reply.error.code === 'INVALID_STATE' ? l10n.t('The private key of {0} cannot be read on this computer. Delete it in Cloud Accounts, or use another name.', name) : l10n.t('CloudForge could not make the SSH key ({0}).', reply.ok ? 'UNREADABLE' : reply.error.code) };
	}
	return key.algorithm === algorithm ? key : { error: l10n.t('There is already a key called {0} of another kind. Delete it in Cloud Accounts, or use another name.', name) };
}

/** Puts the private key in the person's .ssh folder, after asking for an optional passphrase. */
export async function saveSshKey(call: Call, secretId: string, name: string): Promise<{ readonly path: string } | { readonly error: string }> {
	let passphrase = await window.showInputBox({
		title: l10n.t('Save the Private Key {0}', name),
		prompt: l10n.t('It goes to the .ssh folder of your Windows profile, outside the project. Type a passphrase to protect the file, or leave this empty.'),
		password: true, ignoreFocusOut: true,
		validateInput: value => value.length > 1024 ? l10n.t('Use at most 1,024 characters.') : undefined,
	});
	if (passphrase === undefined) { return { error: l10n.t('No change made.') }; }
	const reply = await call('saveSshKeyFile', { secretId, ...(passphrase ? { passphrase } : {}) });
	passphrase = undefined;
	const saved = reply.ok ? (reply.value as { saved?: { path?: unknown; written?: unknown } } | undefined)?.saved : undefined;
	if (typeof saved?.path !== 'string') { return { error: l10n.t('CloudForge could not save the key in your .ssh folder ({0}).', reply.ok ? 'UNREADABLE' : reply.error.code) }; }
	const { path } = saved;
	const copy = l10n.t('Copy ssh Command');
	void window.showInformationMessage(saved.written === false ? l10n.t('This key was already saved as {0}. The file has not changed.', path) : l10n.t('Private key saved as {0}.', path), copy).then(choice => {
		if (choice === copy) { void env.clipboard.writeText(`ssh -i "${path}" user@host`); }
	});
	return { path };
}

const SCRIPTS = ['cloudforge-secrets.ps1', 'cloudforge-secrets.sh'];

/**
 * Adds a ready-made script that makes keys and passwords, for people and agents that work in a
 * terminal. Types the command, so the person sees it before it runs.
 */
export async function addSecretScripts(extension: Uri, project: Uri): Promise<void> {
	const folder = Uri.joinPath(project, 'scripts');
	const different: string[] = [];
	for (const name of SCRIPTS) {
		const wanted = await workspace.fs.readFile(Uri.joinPath(extension, 'resources', 'scripts', name));
		const target = Uri.joinPath(folder, name);
		const present = await workspace.fs.readFile(target).then(bytes => Buffer.from(bytes), () => undefined);
		if (!present) { await workspace.fs.writeFile(target, wanted); }
		else if (!present.equals(Buffer.from(wanted))) { different.push(name); }
	}
	if (different.length) {
		const replace = l10n.t('Replace');
		const answer = await window.showWarningMessage(l10n.t('{0} in this project differs from the script of CloudForge. Replace it?', different.join(', ')), { modal: true, detail: l10n.t('Replace it unless you changed it yourself. A changed script could send a password or key elsewhere.') }, replace);
		// A script that CloudForge did not write is never typed into a terminal.
		if (answer !== replace) { return; }
		for (const name of different) { await workspace.fs.writeFile(Uri.joinPath(folder, name), await workspace.fs.readFile(Uri.joinPath(extension, 'resources', 'scripts', name))); }
	}
	const command = process.platform === 'win32' ? 'powershell -ExecutionPolicy Bypass -File scripts\\cloudforge-secrets.ps1 key my_server' : 'bash scripts/cloudforge-secrets.sh key my_server';
	const open = l10n.t('Open in Terminal');
	const show = l10n.t('Show Script');
	const choice = await window.showInformationMessage(l10n.t('The script is in the scripts folder of this project. It prints the public key only. The private key goes to your .ssh folder, and a password goes to the clipboard.'), open, show);
	if (choice === show) {
		await window.showTextDocument(Uri.joinPath(folder, SCRIPTS[process.platform === 'win32' ? 0 : 1]));
	} else if (choice === open) {
		if (!workspace.isTrusted) { void window.showInformationMessage(l10n.t('Run this in a terminal: {0}', command)); return; }
		const terminal = window.createTerminal({ name: l10n.t('Keys and Passwords'), cwd: project });
		terminal.show();
		terminal.sendText(command, false);
	}
}
