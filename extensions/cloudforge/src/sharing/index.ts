/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, extensions, l10n, window, type ExtensionContext } from 'vscode';
import type { ProjectController } from '../project/controller';
import { registerProjectPackages } from './projectPackage';
import { ShareController } from './shareController';
import { SharedLayouts, type LayoutTarget } from './sharedLayout';
import { repositoryFromLink } from './shareModel';

/** What sharing needs from the canvas; the extension host wires it to Studio. */
export interface SharingCanvas {
	savedLayout(target: LayoutTarget): Record<string, unknown> | undefined;
	replaceLayout(target: LayoutTarget, layout: Record<string, unknown>): Promise<boolean>;
	hasUnsaved(target: LayoutTarget): boolean;
	/** The project's own files are about to be shared at this address. */
	beforeShare(address: string): Promise<void>;
	/** The project keeps its canvas layouts in its own folder, also without Git. */
	keepsLayoutsInProject(): boolean;
}

export interface Sharing {
	readonly layouts: SharedLayouts;
	/** Where the open project is shared, when it is. */
	address(): string | undefined;
	openRepository(address: string): Promise<void>;
}

function architectureName(controller: ProjectController, arg: unknown): string | undefined {
	const id = typeof arg === 'string' ? arg : (arg as { id?: unknown; architecture?: { architectureId?: unknown } } | undefined)?.architecture?.architectureId ?? (arg as { id?: unknown } | undefined)?.id ?? controller.activeArchitectureId;
	return controller.current?.architectures.find(item => item.architectureId === id)?.displayName;
}

/** Sharing projects and architectures through GitHub or any Git host, and opening shared ones. */
export function activateSharing(context: ExtensionContext, controller: ProjectController, canvas: SharingCanvas): Sharing {
	const layouts = new SharedLayouts(context.workspaceState, {
		saved: target => canvas.savedLayout(target),
		replace: (target, layout) => canvas.replaceLayout(target, layout),
		hasUnsavedCanvas: target => canvas.hasUnsaved(target),
		folder: name => sharing.architectureFolder(name),
		isShared: () => sharing.isShared || canvas.keepsLayoutsInProject(),
	});
	const sharing: ShareController = new ShareController(context, {
		project: () => controller.current,
		projectFolder: () => controller.projectFolder(),
		openTarget: (target, title) => controller.openTarget(target, title),
		refreshProject: () => controller.refresh(),
		reopenCanvas: async architectureId => { await commands.executeCommand('cloudforge.openArchitectureCanvas', architectureId); },
		hasUnsavedCanvas: target => canvas.hasUnsaved(target),
		beforeShare: address => canvas.beforeShare(address),
		layouts,
	});
	context.subscriptions.push(
		layouts,
		sharing,
		...registerProjectPackages({
			project: () => controller.current,
			saved: () => sharing.savedToDisk(),
			openTarget: (target, title) => controller.openTarget(target, title),
		}),
		controller.onDidChange(() => void sharing.projectChanged()),
		commands.registerCommand('cloudforge.shareProject', () => sharing.show('project')),
		commands.registerCommand('cloudforge.openFromGit', (address?: unknown) => sharing.openRepository(typeof address === 'string' ? address : undefined)),
		commands.registerCommand('cloudforge.shareArchitecture', async (arg?: unknown) => {
			let name = architectureName(controller, arg);
			if (!name) {
				const names = (controller.current?.architectures ?? []).filter(item => item.source === 'local').map(item => item.displayName);
				name = names.length ? await window.showQuickPick(names, { title: l10n.t('Share an architecture'), placeHolder: l10n.t('Which architecture do you want to share?') }) : undefined;
				if (!names.length) {
					void window.showInformationMessage(l10n.t('Open a CloudForge project with an architecture first.'));
				}
			}
			if (name) {
				await sharing.shareArchitecture(name);
			}
		}),
		commands.registerCommand('cloudforge.showGitHistory', () => {
			// The built-in Git history names its views `gitlens.views.*`; Source Control is always there.
			const history = extensions.getExtension('cloudforge.git-history');
			return commands.executeCommand(history ? 'gitlens.showCommitsView' : 'workbench.view.scm');
		}),
		window.registerUriHandler({
			async handleUri(uri) {
				const address = repositoryFromLink(uri.path, uri.query);
				if (!address) {
					void window.showWarningMessage(l10n.t('That CloudForge link does not name a repository CloudForge can open.'));
					return;
				}
				const open = l10n.t('Open Project');
				const choice = await window.showInformationMessage(l10n.t('Open a shared project from this address?'), { modal: true, detail: l10n.t('{0}\n\nOnly continue if you know who sent you the link.', address) }, open);
				if (choice === open) {
					await sharing.openRepository(address);
				}
			},
		}),
	);
	void sharing.projectChanged();
	return { layouts, address: () => sharing.address, openRepository: address => sharing.openRepository(address) };
}
