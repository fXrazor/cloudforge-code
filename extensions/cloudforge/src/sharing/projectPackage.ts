/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, env, l10n, ProgressLocation, Uri, window, type CustomDocument, type Disposable, type QuickPickItem } from 'vscode';
import type { ProjectResult } from '../project/model';
import { callProjectService, projectErrorMessage } from '../project/service';
import { askSecret } from '../secretInput';
import { cleanPassword, firstNames, MIN_PASSWORD, newPassword, parseOpened, parsePreview, parseSaved, passwordProblem, sizeText, type Names, type OpenedPackage, type PackagePreview } from './packageModel';

export interface PackageHost {
	project(): ProjectResult | undefined;
	/** Everything of the project is on disk. False when the person stopped; an error says what is not saved. */
	saved(): Promise<boolean>;
	openTarget(target: Uri, title: string): Promise<boolean>;
}

type Part = 'secrets' | 'values' | 'state';

function errorText(code: string): string {
	switch (code) {
		case 'WRONG_PASSWORD': return l10n.t('That password does not open this package. Check it with the person who sent you the file.');
		case 'PACKAGE_DAMAGED': return l10n.t('This is not a CloudForge package, or the file is damaged. Ask for it again.');
		case 'UNSUPPORTED_FORMAT': return l10n.t('This package was made by a newer version of CloudForge. Update CloudForge to open it.');
		case 'SECRET_UNREADABLE': return l10n.t('A saved secret of this project cannot be read on this computer. Enter its value again in Cloud Accounts, or leave the saved secrets out.');
		case 'FILE_IN_USE': return l10n.t('A file of this project could not be read. Close programs that use it and try again.');
		case 'DISK_FULL': return l10n.t('There is not enough space on that drive.');
		case 'LIMIT_EXCEEDED': return l10n.t('This project is too large for one package. The limit is 1 GB, 20,000 files and 256 MB for one file.');
		case 'SCOPE_DENIED': return l10n.t('Choose a folder on a drive of this computer. Network folders are not supported.');
		default: return projectErrorMessage(code);
	}
}

function named(list: Names): string {
	const { shown, more } = firstNames(list);
	return more > 0 ? l10n.t('{0} and {1} more', shown, more) : shown;
}

/** A whole project as one encrypted file with a password, and opening one. The service does the work. */
export function registerProjectPackages(host: PackageHost): Disposable[] {
	let busy = false;
	const once = async (work: () => Promise<void>) => {
		if (busy) {
			void window.showInformationMessage(l10n.t('CloudForge is still working on a package.'));
			return;
		}
		busy = true;
		try {
			await work();
		} catch (error) {
			void window.showErrorMessage(error instanceof Error ? error.message : String(error));
		} finally {
			busy = false;
		}
	};
	return [
		commands.registerCommand('cloudforge.saveProtectedPackage', () => once(() => savePackage(host))),
		commands.registerCommand('cloudforge.openProtectedPackage', (uri?: unknown) => once(() => openPackage(host, uri instanceof Uri ? uri : undefined))),
		// A double-clicked package has no editor of its own: its tab hands over and closes.
		window.registerCustomEditorProvider('cloudforge.projectPackage', {
			openCustomDocument: (uri): CustomDocument => ({ uri, dispose() { } }),
			resolveCustomEditor: (document, panel) => {
				panel.dispose();
				void once(() => openPackage(host, document.uri));
			},
		}),
	];
}

// ----- Saving -----

async function savePackage(host: PackageHost): Promise<void> {
	const project = host.project();
	if (!project) {
		void window.showInformationMessage(l10n.t('Open a CloudForge project first.'));
		return;
	}
	if (!await host.saved()) {
		return;
	}
	const { workspaceId } = project;
	const looked = await callProjectService('previewProjectPackage', { workspaceId });
	const preview = looked.ok ? parsePreview(looked.value) : undefined;
	if (!preview) {
		void window.showErrorMessage(errorText(looked.ok ? 'SERVICE_ERROR' : looked.code));
		return;
	}
	const parts = await chooseParts(preview);
	const password = parts && await choosePassword(preview.displayName);
	if (!parts || !password) {
		return;
	}
	const result = await window.withProgress({ location: ProgressLocation.Notification, title: l10n.t('Saving {0} as a protected package…', preview.displayName) }, () => callProjectService('saveProjectPackage', {
		workspaceId, suggestedName: preview.displayName, password: password.text,
		includeSecrets: parts.has('secrets'), includeValues: parts.has('values'), includeState: parts.has('state'),
	}));
	if (!result.ok) {
		if (result.code !== 'CANCELLED') {
			void window.showErrorMessage(errorText(result.code));
		}
		return;
	}
	const saved = parseSaved(result.value);
	if (!saved) {
		void window.showErrorMessage(errorText('SERVICE_ERROR'));
		return;
	}
	const notes = [
		...(password.made ? [l10n.t('Password: {0}', password.text)] : []),
		l10n.t('The project on this computer stays open and unlocked. The password protects the saved file.'),
		l10n.t('CloudForge does not keep the password. Without it, nobody can open the file.'),
		l10n.t('Send the password another way than the file, for example by phone.'),
		...(parts.has('state') ? [l10n.t('From now on, let only one person deploy. Two copies of the state do not know about each other.')] : []),
		...(preview.externalRepositories.count ? [l10n.t('Not inside, because they are outside the project folder: {0}.', named(preview.externalRepositories))] : []),
		...(saved.skipped.count ? [l10n.t('Left out, because they are links or have names Windows does not allow: {0}.', named(saved.skipped))] : []),
	];
	const copy = l10n.t('Copy Password');
	const show = l10n.t('Show in Folder');
	const actions = password.made ? [copy, show] : [show];
	// Copying keeps the message open, so the file can still be shown.
	for (let choice: string | undefined = copy; choice === copy;) {
		choice = await window.showInformationMessage(l10n.t('{0} is saved ({1}).', saved.fileName, sizeText(saved.sizeBytes)), { modal: true, detail: notes.join('\n\n') }, ...actions);
		if (choice === copy) {
			await env.clipboard.writeText(password.text);
		} else if (choice === show) {
			await commands.executeCommand('revealFileInOS', Uri.parse(saved.file));
		}
	}
}

/** Which of the private parts go in. The project itself always does. */
async function chooseParts(preview: PackagePreview): Promise<ReadonlySet<Part> | undefined> {
	const all: readonly (QuickPickItem & { readonly part: Part; readonly list: Names })[] = [
		{ part: 'secrets', list: preview.secrets, label: l10n.t('Saved secrets'), description: named(preview.secrets), detail: l10n.t('Passwords and keys from Cloud Accounts. They are saved on the other computer when the package is opened.') },
		{ part: 'values', list: preview.values, label: l10n.t('Variable values and key files'), description: named(preview.values), detail: l10n.t('.tfvars and .env files, private keys and certificates. Environments need their .tfvars file.') },
		{ part: 'state', list: preview.state, label: l10n.t('Terraform state'), description: named(preview.state), detail: l10n.t('What is deployed. Without it, Terraform on the other computer would create everything again.') },
	];
	const items = all.filter(item => item.list.count > 0).map(item => ({ ...item, picked: true }));
	if (!items.length) {
		return new Set();
	}
	const picked = await window.showQuickPick(items, {
		canPickMany: true, ignoreFocusOut: true,
		title: l10n.t('Save {0} as a Protected Package', preview.displayName),
		placeHolder: l10n.t('What else goes in? Everything is encrypted. Keys of cloud accounts are never included.'),
	});
	return picked && new Set(picked.map(item => item.part));
}

async function choosePassword(name: string): Promise<{ readonly text: string; readonly made: boolean } | undefined> {
	const title = l10n.t('Password for {0}', name);
	const how = await window.showQuickPick([
		{ label: `$(key) ${l10n.t('Make a strong password for me')}`, detail: l10n.t('You see it once, when the package is saved'), made: true },
		{ label: `$(edit) ${l10n.t('Type my own password')}`, detail: l10n.t('At least {0} characters. A few unrelated words work well', MIN_PASSWORD), made: false },
	], { title, placeHolder: l10n.t('Anyone with the file and this password can open the project'), ignoreFocusOut: true });
	if (!how) {
		return undefined;
	}
	if (how.made) {
		return { text: newPassword(), made: true };
	}
	for (let hint = l10n.t('At least {0} characters', MIN_PASSWORD); ;) {
		const first = await askSecret(title, hint);
		if (first === undefined) {
			return undefined;
		}
		const problem = passwordProblem(first);
		if (problem) {
			hint = problem === 'simple' ? l10n.t('Use more different characters') : problem === 'long' ? l10n.t('That password is too long') : l10n.t('Too short: use at least {0} characters', MIN_PASSWORD);
			continue;
		}
		const second = await askSecret(title, l10n.t('Type the password again'));
		if (second === undefined) {
			return undefined;
		}
		if (cleanPassword(first) === cleanPassword(second)) {
			return { text: cleanPassword(first), made: false };
		}
		hint = l10n.t('The two passwords were different. Type the password');
	}
}

// ----- Opening -----

async function openPackage(host: PackageHost, near?: Uri): Promise<void> {
	const chosen = await callProjectService('chooseProjectPackage', near?.scheme === 'file' ? { near: near.fsPath } : {});
	if (!chosen.ok) {
		if (chosen.code !== 'CANCELLED') {
			void window.showErrorMessage(errorText(chosen.code));
		}
		return;
	}
	const fileName = (chosen.value as { fileName?: unknown } | undefined)?.fileName;
	const title = l10n.t('Open {0}', typeof fileName === 'string' ? fileName : l10n.t('Protected Package'));
	const where = await window.showQuickPick([
		{ label: `$(home) ${l10n.t('In Documents\\CloudForge')}`, description: l10n.t('With your other projects'), location: 'documents' },
		{ label: `$(folder-opened) ${l10n.t('Choose a folder…')}`, location: 'choose' },
	], { title, placeHolder: l10n.t('Where should the project go? It gets a folder of its own. Only open packages from people you know.'), ignoreFocusOut: true });
	if (!where) {
		return;
	}
	const opened = await unlock(title, where.location);
	if (!opened) {
		return;
	}
	if (opened.secretsNotSaved.length) {
		await window.showWarningMessage(l10n.t('Some secrets could not be saved on this computer.'), { modal: true, detail: l10n.t('Ask for these values and enter them in Cloud Accounts: {0}.', opened.secretsNotSaved.join(', ')) });
	}
	if (!await host.openTarget(Uri.parse(opened.workspaceFile), l10n.t('Open {0}', opened.displayName))) {
		void window.showInformationMessage(l10n.t('{0} is ready in the folder {1}. Open it when you like.', opened.displayName, opened.folderName));
	}
}

/** Asks for the password until it fits, or the person stops. */
async function unlock(title: string, location: string): Promise<OpenedPackage | undefined> {
	for (let hint = l10n.t('The password of this package'); ;) {
		const typed = await askSecret(title, hint);
		if (typed === undefined) {
			return undefined;
		}
		const password = cleanPassword(typed);
		// Every package has a password of at least this length, so a shorter one is a typing mistake.
		if ([...password].length < MIN_PASSWORD) {
			hint = errorText('WRONG_PASSWORD');
			continue;
		}
		const result = await window.withProgress({ location: ProgressLocation.Notification, title: l10n.t('Opening the package…') }, () => callProjectService('openProjectPackage', { password, location }));
		if (result.ok) {
			const opened = parseOpened(result.value);
			if (!opened) {
				void window.showErrorMessage(errorText('SERVICE_ERROR'));
			}
			return opened;
		}
		if (result.code !== 'WRONG_PASSWORD') {
			if (result.code !== 'CANCELLED') {
				void window.showErrorMessage(errorText(result.code));
			}
			return undefined;
		}
		hint = errorText(result.code);
	}
}
