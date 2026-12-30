/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Ties the CloudForge canvas to the workbench's own functions, so that a menu, a shortcut and a button on the
// canvas do the same thing and show the same state: Zen Mode, the Edit menu, File > Save and where a view is.
// The canvas is a webview of the built-in CloudForge extension, which cannot see or change these by itself.

import { isFullscreen, onDidChangeFullscreen } from '../../../../base/browser/browser.js';
import { getActiveElement, getWindowById, isKeyboardEvent } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Event } from '../../../../base/common/event.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { equals } from '../../../../base/common/objects.js';
import { URI } from '../../../../base/common/uri.js';
import { MultiCommand, RedoCommand, SelectAllCommand, UndoCommand } from '../../../../editor/browser/editorExtensions.js';
import { CopyAction, CutAction, PasteAction } from '../../../../editor/contrib/clipboard/browser/clipboard.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { getWorkbenchContribution, IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../common/views.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { GroupsOrder, IEditorGroup, IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';

const CANVAS_VIEW_TYPE = 'mainThreadWebview-cloudforge.architectureCanvas';

// Registered by the built-in CloudForge extension.
const FOCUS_CHANGED_COMMAND = '_cloudforge.focusModeChanged';
const CANVAS_EDIT_COMMAND = '_cloudforge.canvasEdit';
const CANVAS_SAVE_COMMAND = '_cloudforge.canvasSave';

function activeCanvas(editorService: IEditorService): WebviewInput | undefined {
	const editor = editorService.activeEditor;
	return editor instanceof WebviewInput && editor.viewType === CANVAS_VIEW_TYPE ? editor : undefined;
}

// --- Focus mode is Zen Mode

export interface CloudForgeFocusState {
	/** Zen Mode of the main window, however it was turned on. */
	readonly zen: boolean;
	/** Turned on from the canvas, which also hides the tabs and uses the full width. */
	readonly fromCanvas: boolean;
	/** The editor columns, counted from 1, that have their whole window: Zen Mode, or a full screen window of their own. */
	readonly columns: readonly number[];
}

/** Set while the canvas has Zen Mode; the value says whether the editors were centered before. */
const CANVAS_FOCUS_KEY = 'cloudforge.canvasFocusMode';

export class CloudForgeCanvasFocus extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.cloudForgeCanvasFocus';

	private readonly hiddenTabs = this._register(new MutableDisposable());
	private fromCanvas = false;
	private wasCentered = false;
	private told: CloudForgeFocusState | undefined;

	constructor(
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IHostService private readonly hostService: IHostService,
		@IStorageService private readonly storageService: IStorageService,
		@ICommandService private readonly commandService: ICommandService,
	) {
		super();

		// Zen Mode comes back after a reload, and so does what the canvas added to it.
		const kept = this.storageService.get(CANVAS_FOCUS_KEY, StorageScope.WORKSPACE);
		if (kept !== undefined) {
			this.fromCanvas = true;
			this.wasCentered = kept === 'centered';
			if (this.layoutService.isZenModeActive()) {
				this.useWholeWindow();
			} else {
				this.leave();
			}
		}

		this._register(this.layoutService.onDidChangeZenMode(active => {
			if (!active) {
				this.leave();
			}
			this.tell();
		}));
		this._register(Event.any<unknown>(
			onDidChangeFullscreen,
			this.editorGroupsService.onDidAddGroup,
			this.editorGroupsService.onDidRemoveGroup,
			this.editorGroupsService.onDidMoveGroup,
		)(() => this.tell()));
	}

	get state(): CloudForgeFocusState {
		const zen = this.layoutService.isZenModeActive();
		const columns = this.editorGroupsService.getGroups(GroupsOrder.GRID_APPEARANCE).flatMap((group, index) => {
			const ownWindow = this.ownWindow(group);
			return (ownWindow ? isFullscreen(ownWindow) : zen) ? [index + 1] : [];
		});
		return { zen, fromCanvas: zen && this.fromCanvas, columns };
	}

	/** Turns focus mode on or off for the window that shows this column. Without a column that is the main window. */
	async set(column: number | undefined, active: boolean): Promise<void> {
		const group = column === undefined ? undefined : this.editorGroupsService.getGroups(GroupsOrder.GRID_APPEARANCE)[column - 1];
		const ownWindow = group && this.ownWindow(group);
		if (ownWindow) {
			if (isFullscreen(ownWindow) !== active) {
				await this.hostService.toggleFullScreen(ownWindow);
			}
			return;
		}
		if (this.layoutService.isZenModeActive() === active) {
			return;
		}
		if (active) {
			this.fromCanvas = true;
			this.wasCentered = this.layoutService.isMainEditorLayoutCentered();
			this.storageService.store(CANVAS_FOCUS_KEY, this.wasCentered ? 'centered' : 'wide', StorageScope.WORKSPACE, StorageTarget.MACHINE);
		}
		this.layoutService.toggleZenMode();
		if (active) {
			this.useWholeWindow();
		}
	}

	/** After Zen Mode has set its own tabs and centering, so that the settings of Zen Mode stay as they are. */
	private useWholeWindow(): void {
		this.hiddenTabs.value = this.editorGroupsService.mainPart.enforcePartOptions({ showTabs: 'none' });
		this.layoutService.centerMainEditorLayout(false);
	}

	private leave(): void {
		if (!this.fromCanvas) {
			return;
		}
		this.fromCanvas = false;
		this.hiddenTabs.clear();
		this.storageService.remove(CANVAS_FOCUS_KEY, StorageScope.WORKSPACE);
		if (this.wasCentered) {
			this.layoutService.centerMainEditorLayout(true);
		}
	}

	private ownWindow(group: IEditorGroup): Window | undefined {
		const { windowId } = this.editorGroupsService.getPart(group);
		return windowId === mainWindow.vscodeWindowId ? undefined : getWindowById(windowId)?.window;
	}

	private tell(): void {
		const state = this.state;
		if (!equals(state, this.told) && CommandsRegistry.getCommand(FOCUS_CHANGED_COMMAND)) {
			this.told = state;
			this.commandService.executeCommand(FOCUS_CHANGED_COMMAND, state).catch(() => undefined);
		}
	}
}

registerWorkbenchContribution2(CloudForgeCanvasFocus.ID, CloudForgeCanvasFocus, WorkbenchPhase.AfterRestored);

CommandsRegistry.registerCommand('_cloudforge.readFocusMode', (): CloudForgeFocusState => getWorkbenchContribution<CloudForgeCanvasFocus>(CloudForgeCanvasFocus.ID).state);
CommandsRegistry.registerCommand('_cloudforge.setFocusMode', async (_accessor: ServicesAccessor, column: unknown, active: unknown): Promise<CloudForgeFocusState> => {
	const focus = getWorkbenchContribution<CloudForgeCanvasFocus>(CloudForgeCanvasFocus.ID);
	await focus.set(typeof column === 'number' ? column : undefined, active === true);
	return focus.state;
});

// --- Edit menu

// Undo, copy and the like from a menu reach a webview as `document.execCommand`, which only works on text. On the
// canvas they do what their shortcut does there. A shortcut arrives here only when the page had no use for it, which
// means that it is about text.
function isShortcut(): boolean {
	const event = mainWindow.event; // the event that is being handled now
	return isKeyboardEvent(event) && (event.ctrlKey || event.metaKey || event.shiftKey);
}

function overrideMenuCommandForCanvas(command: MultiCommand | undefined, edit: string): void {
	command?.addImplementation(101 /* just before the one for all webviews */, 'cloudforge-canvas', accessor => {
		const commandService = accessor.get(ICommandService);
		const canvas = activeCanvas(accessor.get(IEditorService));
		if (!canvas || isShortcut() || !CommandsRegistry.getCommand(CANVAS_EDIT_COMMAND)) {
			return false;
		}
		// The menu had the focus. When it closes, the focus can be nowhere; in a text box elsewhere the command is for that.
		const focused = getActiveElement();
		if (!canvas.webview.isFocused && focused && focused !== focused.ownerDocument.body && !focused.classList.contains('action-menu-item')) {
			return false;
		}
		canvas.webview.focus();
		return commandService.executeCommand(CANVAS_EDIT_COMMAND, edit).then(() => undefined);
	});
}

overrideMenuCommandForCanvas(UndoCommand, 'undo');
overrideMenuCommandForCanvas(RedoCommand, 'redo');
overrideMenuCommandForCanvas(SelectAllCommand, 'selectAll');
overrideMenuCommandForCanvas(CopyAction, 'copy');
overrideMenuCommandForCanvas(CutAction, 'cut');
overrideMenuCommandForCanvas(PasteAction, 'paste');

// --- File > Save

const SAVE_COMMAND = 'workbench.action.files.save';
const saveFile = CommandsRegistry.getCommand(SAVE_COMMAND)?.handler;

/** From the menu of a tab or a file, Save names what to save. */
function namesAnEditor(arg: unknown): boolean {
	return URI.isUri(arg) || typeof (arg as { groupId?: unknown } | undefined)?.groupId === 'number';
}

if (saveFile) {
	CommandsRegistry.registerCommand(SAVE_COMMAND, async (accessor: ServicesAccessor, ...args: unknown[]): Promise<void> => {
		if (!activeCanvas(accessor.get(IEditorService)) || args.some(namesAnEditor) || !CommandsRegistry.getCommand(CANVAS_SAVE_COMMAND)) {
			return saveFile(accessor, ...args);
		}
		const instantiationService = accessor.get(IInstantiationService);
		if (!await accessor.get(ICommandService).executeCommand<boolean>(CANVAS_SAVE_COMMAND)) {
			await instantiationService.invokeFunction(saveFile, ...args);
		}
	});
}

// --- Where a view is

const sides = new Map<ViewContainerLocation | null, string>([
	[ViewContainerLocation.Sidebar, 'left'],
	[ViewContainerLocation.AuxiliaryBar, 'right'],
	[ViewContainerLocation.Panel, 'bottom'],
]);

/** Views can be dragged anywhere, which their extension is not told. */
CommandsRegistry.registerCommand('_cloudforge.viewSide', (accessor: ServicesAccessor, viewId: unknown): string | undefined =>
	typeof viewId === 'string' ? sides.get(accessor.get(IViewDescriptorService).getViewLocationById(viewId)) : undefined);
