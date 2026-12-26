/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Side bars and panel of a CloudForge project window, for the project file (`.cfproject`). Extensions can
// read and set the editor grid, but not which side bars are open, how wide they are and what they show.

import { Disposable } from '../../base/common/lifecycle.js';
import { CommandsRegistry, ICommandService } from '../../platform/commands/common/commands.js';
import type { ServicesAccessor } from '../../platform/instantiation/common/instantiation.js';
import { mainWindow } from '../../base/browser/window.js';
import { ViewContainerLocation } from '../common/views.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../common/contributions.js';
import { EditorGroupLayout, IEditorGroupsService } from '../services/editor/common/editorGroupsService.js';
import { isHorizontal, IWorkbenchLayoutService, Parts } from '../services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '../services/panecomposite/browser/panecomposite.js';

/** Registered by the built-in CloudForge extension while a project is open. */
const CHANGED_COMMAND = '_cloudforge.windowLayoutChanged';

interface CloudForgeWindowPart {
	readonly visible: boolean;
	readonly size?: number;
	readonly view?: string;
}

const parts = [
	{ key: 'sideBar', part: Parts.SIDEBAR_PART, location: ViewContainerLocation.Sidebar },
	{ key: 'secondarySideBar', part: Parts.AUXILIARYBAR_PART, location: ViewContainerLocation.AuxiliaryBar },
	{ key: 'panel', part: Parts.PANEL_PART, location: ViewContainerLocation.Panel },
] as const;

/** A panel at the bottom or top has a height that matters; everything else a width. */
function usesHeight(layoutService: IWorkbenchLayoutService, part: Parts): boolean {
	return part === Parts.PANEL_PART && isHorizontal(layoutService.getPanelPosition());
}

CommandsRegistry.registerCommand('_cloudforge.readWindowLayout', (accessor: ServicesAccessor): Record<string, CloudForgeWindowPart> | undefined => {
	const layoutService = accessor.get(IWorkbenchLayoutService);
	if (layoutService.isZenModeActive()) {
		return undefined; // zen mode hides everything for a moment; that is not how the project looks
	}
	const paneCompositeService = accessor.get(IPaneCompositePartService);
	const result: Record<string, CloudForgeWindowPart> = {};
	for (const { key, part, location } of parts) {
		const visible = layoutService.isVisible(part, mainWindow);
		if (!visible) {
			result[key] = { visible };
			continue;
		}
		const { width, height } = layoutService.getSize(part);
		const view = paneCompositeService.getActivePaneComposite(location)?.getId();
		result[key] = { visible, size: usesHeight(layoutService, part) ? height : width, ...(view ? { view } : {}) };
	}
	return result;
});

function isPart(value: unknown): value is CloudForgeWindowPart {
	const part = value as CloudForgeWindowPart | null;
	return typeof part === 'object' && typeof part?.visible === 'boolean'
		&& (part.size === undefined || Number.isFinite(part.size) && part.size > 0)
		&& (part.view === undefined || typeof part.view === 'string');
}

CommandsRegistry.registerCommand('_cloudforge.applyWindowLayout', async (accessor: ServicesAccessor, layout: unknown): Promise<void> => {
	const layoutService = accessor.get(IWorkbenchLayoutService);
	const paneCompositeService = accessor.get(IPaneCompositePartService);
	const wanted = (layout ?? {}) as Record<string, unknown>;
	for (const { key, part, location } of parts) {
		const state = wanted[key];
		if (!isPart(state)) {
			continue;
		}
		if (!state.visible) {
			layoutService.setPartHidden(true, part);
			continue;
		}
		// A view that is not here, or that this person moved elsewhere, leaves the part showing what it had.
		if (state.view) {
			await paneCompositeService.openPaneComposite(state.view, location, false);
		}
		layoutService.setPartHidden(false, part);
	}
	// Sizes last: showing or hiding one part resizes the others.
	const { width, height } = layoutService.mainContainerDimension;
	for (const { key, part } of parts) {
		const state = wanted[key];
		if (!isPart(state) || !state.visible || !state.size || !layoutService.isVisible(part, mainWindow)) {
			continue;
		}
		const current = layoutService.getSize(part);
		// The file can come from a larger screen: the editors keep at least half of this one.
		layoutService.setSize(part, usesHeight(layoutService, part)
			? { width: current.width, height: Math.min(state.size, Math.round(height / 2)) }
			: { width: Math.min(state.size, Math.round(width / 4)), height: current.height });
	}
});

// `vscode.getEditorLayout` and `vscode.setEditorLayout` use the window in front. That can be the CloudForge Agents
// window, and the columns of the project must not go there.
CommandsRegistry.registerCommand('_cloudforge.readEditorGrid', (accessor: ServicesAccessor): EditorGroupLayout => accessor.get(IEditorGroupsService).mainPart.getLayout());
CommandsRegistry.registerCommand('_cloudforge.applyEditorGrid', (accessor: ServicesAccessor, layout: EditorGroupLayout): void => {
	if (Array.isArray(layout?.groups)) {
		accessor.get(IEditorGroupsService).mainPart.applyLayout(layout);
	}
});

/** Tells the extension that a side bar or panel was opened, closed or shows another view. */
class CloudForgeWindowLayoutNotifier extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.cloudForgeWindowLayout';

	constructor(
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IPaneCompositePartService paneCompositeService: IPaneCompositePartService,
		@ICommandService commandService: ICommandService,
	) {
		super();
		const changed = () => {
			if (CommandsRegistry.getCommand(CHANGED_COMMAND)) {
				commandService.executeCommand(CHANGED_COMMAND).catch(() => undefined);
			}
		};
		this._register(layoutService.onDidChangePartVisibility(changed));
		this._register(paneCompositeService.onDidPaneCompositeOpen(changed));
	}
}

registerWorkbenchContribution2(CloudForgeWindowLayoutNotifier.ID, CloudForgeWindowLayoutNotifier, WorkbenchPhase.Eventually);
