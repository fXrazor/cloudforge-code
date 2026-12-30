/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio entry points in the title bar. The built-in cloudforge extension sets
// `chat.disableAIFeatures` by default, which hides the Copilot chat controls; these items take their
// place and open CloudForge AI Studio (the `cloudforge.aiStudio.open` command the extension registers).
// When the user turns Copilot back on ("Choose AI Assistant"), both buttons show, so users keep the
// choice; `cloudforge.aiStudio.titleBar: false` hides ours. Extensions cannot contribute to the
// command center, so this lives in the workbench.

import { getZoomLevel } from '../../base/browser/browser.js';
import { mainWindow } from '../../base/browser/window.js';
import { Codicon } from '../../base/common/codicons.js';
import { Disposable, DisposableMap, DisposableStore, MutableDisposable } from '../../base/common/lifecycle.js';
import { localize } from '../../nls.js';
import { MenuId, MenuRegistry } from '../../platform/actions/common/actions.js';
import { ChatAIDisabledSettingId } from '../../platform/chat/common/chatSettings.js';
import { CommandsRegistry } from '../../platform/commands/common/commands.js';
import { ContextKeyExpr } from '../../platform/contextkey/common/contextkey.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../common/contributions.js';
import { WebviewInput } from '../contrib/webviewPanel/browser/webviewEditorInput.js';
import { IEditorGroup, IEditorGroupsService, IEditorPart } from '../services/editor/common/editorGroupsService.js';

const AI_STUDIO_COMMAND = 'cloudforge.aiStudio.open';
const aiFeaturesOff = ContextKeyExpr.has(`config.${ChatAIDisabledSettingId}`);
const shown = ContextKeyExpr.or(aiFeaturesOff, ContextKeyExpr.notEquals('config.cloudforge.aiStudio.titleBar', false));
const command = {
	id: AI_STUDIO_COMMAND,
	title: localize('cloudforge.aiStudio.open', "CloudForge AI Studio"),
	icon: Codicon.chatSparkle,
};

// Beside the search box, where the chat button sits in Code OSS.
MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
	command,
	when: shown,
	order: 10001,
});

// In the title bar when the command center is turned off.
MenuRegistry.appendMenuItem(MenuId.TitleBar, {
	command,
	group: 'navigation',
	when: ContextKeyExpr.and(shown, ContextKeyExpr.has('config.window.commandCenter').negate()),
	order: 1,
});

// CloudForge Agents has a window of its own, so it is in the title bar whatever assistant the chat uses.
MenuRegistry.appendMenuItem(MenuId.TitleBar, {
	command: {
		id: 'cloudforge.aiStudio.agents',
		title: localize('cloudforge.agents.open', "CloudForge Agents"),
		icon: Codicon.organization,
	},
	group: 'navigation',
	when: ContextKeyExpr.notEquals('config.cloudforge.aiStudio.titleBar', false),
	order: 2,
});

/** The agents' interface is written in 9 to 11 px text, so its window starts a step and a half larger than the main one. */
const AGENTS_ZOOM_STEPS = 1.5;

// Shows the active editor as a dialog over the window. Extensions cannot open one.
CommandsRegistry.registerCommand('_cloudforge.moveToDialog', async accessor => {
	const editorGroupsService = accessor.get(IEditorGroupsService);
	const group = editorGroupsService.activeGroup;
	const editor = group.activeEditor;
	if (!editor) {
		return;
	}
	const part = await editorGroupsService.createModalEditorPart();
	group.moveEditor(editor, part.activeGroup);
	part.activeGroup.focus();
});

// Moves the active editor to a window with room for several agents beside each other.
CommandsRegistry.registerCommand('_cloudforge.moveAgentsToWindow', async accessor => {
	const editorGroupsService = accessor.get(IEditorGroupsService);
	const group = editorGroupsService.activeGroup;
	const editor = group.activeEditor;
	if (!editor) {
		return;
	}
	const { availWidth, availHeight } = mainWindow.screen;
	const part = await editorGroupsService.createAuxiliaryEditorPart({
		bounds: { width: Math.round(availWidth * 0.8), height: Math.round(availHeight * 0.85) },
		zoomLevel: getZoomLevel(mainWindow) + AGENTS_ZOOM_STEPS,
	});
	group.moveEditor(editor, part.activeGroup);
	part.activeGroup.focus();
});

/**
 * CloudForge Agents has tabs of its own, one for each agent. While nothing else is in its window, the row above them
 * would hold a single tab with the window's name, so that row is a plain title with the buttons. The tabs come back when
 * a second editor is opened there.
 */
class AgentsWindowTitle extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.cloudForgeAgentsWindowTitle';

	constructor(@IEditorGroupsService editorGroupsService: IEditorGroupsService) {
		super();
		// A window that was open when CloudForge closed is there before this starts.
		for (const part of editorGroupsService.parts) {
			if (part !== editorGroupsService.mainPart) { this.watch(part); }
		}
		this._register(editorGroupsService.onDidCreateAuxiliaryEditorPart(part => this.watch(part)));
	}

	private watch(part: IEditorPart): void {
		const store = this._register(new DisposableStore());
		const plain = store.add(new MutableDisposable());
		const groups = store.add(new DisposableMap<number>());
		const update = () => {
			const editor = part.groups.length === 1 && part.groups[0].count === 1 ? part.groups[0].activeEditor : undefined;
			const alone = editor instanceof WebviewInput && editor.viewType.endsWith('cloudforge.agentsPanel');
			if (alone && !plain.value) {
				plain.value = part.enforcePartOptions({ showTabs: 'single' });
			} else if (!alone) {
				plain.clear();
			}
		};
		const add = (group: IEditorGroup) => groups.set(group.id, group.onDidModelChange(update));
		part.groups.forEach(add);
		store.add(part.onDidAddGroup(group => { add(group); update(); }));
		store.add(part.onDidRemoveGroup(group => { groups.deleteAndDispose(group.id); update(); }));
		store.add(part.onWillDispose(() => this._store.delete(store)));
		update();
	}
}
registerWorkbenchContribution2(AgentsWindowTitle.ID, AgentsWindowTitle, WorkbenchPhase.BlockRestore);
