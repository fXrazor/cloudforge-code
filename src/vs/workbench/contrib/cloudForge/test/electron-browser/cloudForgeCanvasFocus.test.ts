/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mainWindow } from '../../../../../base/browser/window.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { toDisposable } from '../../../../../base/common/lifecycle.js';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { InMemoryStorageService } from '../../../../../platform/storage/common/storage.js';
import { CloudForgeCanvasFocus } from '../../electron-browser/cloudForgeCanvas.contribution.js';
import { IEditorGroup, IEditorGroupsService, IEditorPart } from '../../../../services/editor/common/editorGroupsService.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';

suite('CloudForge canvas focus mode', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup(options: { centered?: boolean; zen?: boolean; storage?: InMemoryStorageService } = {}) {
		const zenChanged = store.add(new Emitter<boolean>());
		const window = { zen: !!options.zen, centered: !!options.centered, tabs: true };
		const layoutService = new class extends mock<IWorkbenchLayoutService>() {
			override onDidChangeZenMode = zenChanged.event;
			override isZenModeActive() { return window.zen; }
			override toggleZenMode() { window.zen = !window.zen; zenChanged.fire(window.zen); }
			override isMainEditorLayoutCentered() { return window.centered; }
			override centerMainEditorLayout(active: boolean) { window.centered = active; }
		};
		const part = new class extends mock<IEditorPart>() {
			override windowId = mainWindow.vscodeWindowId;
			override enforcePartOptions() { window.tabs = false; return toDisposable(() => { window.tabs = true; }); }
		};
		const groupsService = new class extends mock<IEditorGroupsService>() {
			override onDidAddGroup = Event.None;
			override onDidRemoveGroup = Event.None;
			override onDidMoveGroup = Event.None;
			override mainPart = part;
			override getPart(): IEditorPart { return part; }
			override getGroups(): readonly IEditorGroup[] { return [new class extends mock<IEditorGroup>() { }]; }
		};
		const storage = options.storage ?? store.add(new InMemoryStorageService());
		const focus = store.add(new CloudForgeCanvasFocus(layoutService, groupsService, new class extends mock<IHostService>() { }, storage, new class extends mock<ICommandService>() { }));
		return { focus, window, layoutService, storage };
	}

	test('the Focus button and Zen Mode are one state', async () => {
		const { focus, window, layoutService } = setup();
		layoutService.toggleZenMode();
		const zenByCommand = focus.state;
		await focus.set(1, false);
		const leftByButton = { zen: window.zen, state: focus.state };
		await focus.set(1, true);
		const byButton = { ...window, state: focus.state };
		layoutService.toggleZenMode();
		assert.deepStrictEqual({ zenByCommand, leftByButton, byButton, leftByCommand: { ...window, state: focus.state } }, {
			zenByCommand: { zen: true, fromCanvas: false, columns: [1] },
			leftByButton: { zen: false, state: { zen: false, fromCanvas: false, columns: [] } },
			byButton: { zen: true, centered: false, tabs: false, state: { zen: true, fromCanvas: true, columns: [1] } },
			leftByCommand: { zen: false, centered: false, tabs: true, state: { zen: false, fromCanvas: false, columns: [] } },
		});
	});

	test('centered editors come back, also when the window was reloaded in between', async () => {
		const first = setup({ centered: true });
		await first.focus.set(1, true);
		const reloaded = setup({ zen: true, storage: first.storage });
		const restored = { ...reloaded.window };
		reloaded.layoutService.toggleZenMode();
		assert.deepStrictEqual({ restored, left: reloaded.window }, {
			restored: { zen: true, centered: false, tabs: false },
			left: { zen: false, centered: true, tabs: true },
		});
	});
});
