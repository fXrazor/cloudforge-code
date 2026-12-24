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

import { Codicon } from '../../base/common/codicons.js';
import { localize } from '../../nls.js';
import { MenuId, MenuRegistry } from '../../platform/actions/common/actions.js';
import { ChatAIDisabledSettingId } from '../../platform/chat/common/chatSettings.js';
import { ContextKeyExpr } from '../../platform/contextkey/common/contextkey.js';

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
