/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// What a window looks like when a project is open: side bars, the editor grid and its tabs. No runtime
// `vscode` import, so `node --test` can load it directly. Everything read from a file is checked here.

/** CloudForge pages that open again with the project, by the view type of their tab. */
export const LAYOUT_PAGES: Readonly<Record<string, { readonly viewType: string; readonly command: string }>> = {
	documents: { viewType: 'cloudforge.documentLibrary', command: 'cloudforge.documents.show' },
	templates: { viewType: 'cloudforge.templateLibrary', command: 'cloudforge.openTemplateLibrary' },
	providers: { viewType: 'cloudforge.providerLibrary', command: 'cloudforge.openProviderLibrary' },
	architectures: { viewType: 'cloudforge.projectGallery', command: 'cloudforge.openProjectGallery' },
	status: { viewType: 'cloudforge.projectStatus', command: 'cloudforge.openProjectStatus' },
	accounts: { viewType: 'cloudforge.cloudAccounts', command: 'cloudforge.openCloudAccounts' },
	costs: { viewType: 'cloudforge.finopsDashboard', command: 'cloudforge.finops.openDashboard' },
	learning: { viewType: 'cloudforge.learningStudio', command: 'cloudforge.openLearningStudio' },
	aiStudio: { viewType: 'cloudforge.aiStudioPanel', command: 'cloudforge.aiStudio.openInEditor' },
};

export const CANVAS_VIEW_TYPE = 'cloudforge.architectureCanvas';
/** Custom editors a file may ask for. Any other file opens the way it normally does. */
const CUSTOM_EDITORS: ReadonlySet<string> = new Set(['cloudforge.page']);

const MAX_GROUPS = 12;
const MAX_TABS = 60;
/** Each canvas reads its whole architecture, so a project never opens more than this many by itself. */
const MAX_CANVASES = 8;
const VIEW_ID = /^[\w.:-]{1,200}$/;

export type LayoutTab =
	/** A file in the project folder, relative to it with `/` separators. */
	| { readonly file: string; readonly editor?: string; readonly architecture?: undefined; readonly page?: undefined }
	| { readonly architecture: string; readonly file?: undefined; readonly page?: undefined }
	| { readonly page: string; readonly file?: undefined; readonly architecture?: undefined };

export interface LayoutGroup {
	readonly tabs: readonly LayoutTab[];
	/** Index in `tabs` of the tab in front. */
	readonly active?: number;
}

/** The editor grid as `vscode.setEditorLayout` takes it; sizes are fractions, so any screen can use them. */
export interface LayoutGridNode {
	readonly size?: number;
	readonly groups?: readonly LayoutGridNode[];
}
export interface LayoutGrid {
	readonly orientation: 0 | 1;
	readonly groups: readonly LayoutGridNode[];
}

export interface LayoutPart {
	readonly visible: boolean;
	/** Width of a side bar, height or width of the panel, in pixels. */
	readonly size?: number;
	readonly view?: string;
}

export interface WindowParts {
	readonly sideBar?: LayoutPart;
	readonly secondarySideBar?: LayoutPart;
	readonly panel?: LayoutPart;
}

export interface WindowLayout {
	readonly window?: WindowParts;
	readonly grid?: LayoutGrid;
	readonly groups: readonly LayoutGroup[];
	/** Index in `groups` of the group in use. */
	readonly activeGroup?: number;
	/** The architecture the project was working on. */
	readonly architecture?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIndex(value: unknown, length: number): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < length;
}

function isName(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
}

/** A path that cannot leave the project folder on Windows or anywhere else. */
export function isInsidePath(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 1024
		&& value.split('/').every(part => part.length > 0 && !/^[. ]+$/.test(part) && !/[<>:"\\|?*\u0000-\u001f]/.test(part));
}

function parseTab(value: unknown): LayoutTab | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	if (isInsidePath(value.file)) {
		return { file: value.file, ...(typeof value.editor === 'string' && CUSTOM_EDITORS.has(value.editor) ? { editor: value.editor } : {}) };
	}
	if (isName(value.architecture)) {
		return { architecture: value.architecture };
	}
	return typeof value.page === 'string' && Object.hasOwn(LAYOUT_PAGES, value.page) ? { page: value.page } : undefined;
}

function parseGridNodes(value: unknown, depth: number): LayoutGridNode[] | undefined {
	if (!Array.isArray(value) || !value.length || value.length > MAX_GROUPS || depth > 6) {
		return undefined;
	}
	const sizes = value.map(item => isRecord(item) && typeof item.size === 'number' && Number.isFinite(item.size) && item.size > 0 ? item.size : undefined);
	const total = sizes.every(size => size !== undefined) ? sizes.reduce((sum, size) => sum! + size!, 0) : undefined;
	const nodes: LayoutGridNode[] = [];
	for (const [index, item] of value.entries()) {
		if (!isRecord(item)) {
			return undefined;
		}
		const groups = item.groups === undefined ? undefined : parseGridNodes(item.groups, depth + 1);
		if (item.groups !== undefined && !groups) {
			return undefined;
		}
		nodes.push({
			...(total && value.length > 1 ? { size: Math.round(sizes[index]! / total * 1000) / 1000 } : {}),
			...(groups ? { groups } : {}),
		});
	}
	return nodes;
}

/** Reads a grid from the workbench or from a file, and turns its sizes into fractions. */
export function parseGrid(value: unknown): LayoutGrid | undefined {
	if (!isRecord(value) || (value.orientation !== 0 && value.orientation !== 1)) {
		return undefined;
	}
	const groups = parseGridNodes(value.groups, 0);
	return groups && countGroups(groups) <= MAX_GROUPS ? { orientation: value.orientation, groups } : undefined;
}

export function countGroups(nodes: readonly LayoutGridNode[]): number {
	return nodes.reduce((count, node) => count + (node.groups ? countGroups(node.groups) : 1), 0);
}

function parsePart(value: unknown): LayoutPart | undefined {
	if (!isRecord(value) || typeof value.visible !== 'boolean') {
		return undefined;
	}
	return {
		visible: value.visible,
		...(typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 50 && value.size <= 5000 ? { size: Math.round(value.size) } : {}),
		...(typeof value.view === 'string' && VIEW_ID.test(value.view) ? { view: value.view } : {}),
	};
}

export function parseWindowParts(value: unknown): WindowParts | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const sideBar = parsePart(value.sideBar);
	const secondarySideBar = parsePart(value.secondarySideBar);
	const panel = parsePart(value.panel);
	return sideBar || secondarySideBar || panel
		? { ...(sideBar ? { sideBar } : {}), ...(secondarySideBar ? { secondarySideBar } : {}), ...(panel ? { panel } : {}) }
		: undefined;
}

/** Reads a layout from a project file. Tabs and parts it does not know are left out, never guessed. */
export function parseWindowLayout(value: unknown): WindowLayout | undefined {
	if (!isRecord(value) || !Array.isArray(value.groups) || value.groups.length > MAX_GROUPS) {
		return undefined;
	}
	let tabsLeft = MAX_TABS;
	let canvasesLeft = MAX_CANVASES;
	const groups = value.groups.map((item): LayoutGroup => {
		const tabs: LayoutTab[] = [];
		let active: number | undefined;
		const given = isRecord(item) && Array.isArray(item.tabs) ? item.tabs : [];
		for (const [index, raw] of given.entries()) {
			const tab = parseTab(raw);
			if (!tab || tabsLeft <= 0 || tab.architecture !== undefined && canvasesLeft <= 0) {
				continue;
			}
			tabsLeft--;
			if (tab.architecture !== undefined) {
				canvasesLeft--;
			}
			if (isRecord(item) && item.active === index) {
				active = tabs.length;
			}
			tabs.push(tab);
		}
		return { tabs, ...(active !== undefined ? { active } : {}) };
	});
	const grid = parseGrid(value.grid);
	const parts = parseWindowParts(value.window);
	return {
		...(parts ? { window: parts } : {}),
		// A grid that does not match the groups would put tabs in the wrong place.
		...(grid && countGroups(grid.groups) === groups.length ? { grid } : {}),
		groups,
		...(isIndex(value.activeGroup, groups.length) ? { activeGroup: value.activeGroup } : {}),
		...(isName(value.architecture) ? { architecture: value.architecture } : {}),
	};
}

export interface OpenTab {
	readonly kind: 'file' | 'webview' | 'other';
	/** Relative to the project folder; undefined when the file is somewhere else. */
	readonly path?: string;
	readonly viewType?: string;
	readonly label: string;
	readonly active: boolean;
}

/** The view type of a webview tab. The workbench puts its own prefix in front of the extension's. */
export function isViewType(actual: string | undefined, wanted: string): boolean {
	return actual === wanted || actual?.endsWith('-' + wanted) === true;
}

/** Names a tab so it can be opened again, or undefined for one that cannot. */
export function describeTab(tab: OpenTab, canvasNames: ReadonlySet<string>): LayoutTab | undefined {
	if (tab.kind === 'file') {
		return isInsidePath(tab.path) ? parseTab({ file: tab.path, editor: tab.viewType }) : undefined;
	}
	if (tab.kind === 'webview') {
		if (isViewType(tab.viewType, CANVAS_VIEW_TYPE)) {
			// A dot in front marks unsaved canvas changes. The start canvas belongs to no architecture.
			const name = tab.label.replace(/^\u25CF /, '');
			return canvasNames.has(name) ? { architecture: name } : undefined;
		}
		const page = Object.keys(LAYOUT_PAGES).find(id => isViewType(tab.viewType, LAYOUT_PAGES[id].viewType));
		return page ? { page } : undefined;
	}
	return undefined;
}

/**
 * Describes the open tabs. `groups` are in the order of the grid, with the groups of detached windows
 * last; those tabs are kept in the last group of the main window.
 */
export function describeWindow(state: {
	readonly parts?: unknown;
	readonly grid?: unknown;
	readonly groups: readonly { readonly tabs: readonly OpenTab[]; readonly active: boolean }[];
	readonly canvasNames: ReadonlySet<string>;
	readonly architecture?: string;
}): WindowLayout {
	const grid = parseGrid(state.grid);
	const inMain = Math.min(grid ? countGroups(grid.groups) : state.groups.length, MAX_GROUPS);
	const groups: { tabs: LayoutTab[]; active?: number }[] = [];
	let activeGroup: number | undefined;
	for (const [index, group] of state.groups.entries()) {
		if (index < inMain) {
			groups.push({ tabs: [] });
		}
		const target = groups[groups.length - 1];
		if (!target) {
			break;
		}
		for (const tab of group.tabs) {
			const described = describeTab(tab, state.canvasNames);
			if (described) {
				if (tab.active && index < inMain) {
					target.active = target.tabs.length;
				}
				target.tabs.push(described);
			}
		}
		if (group.active) {
			activeGroup = groups.length - 1;
		}
	}
	return parseWindowLayout({ window: state.parts, grid, groups, activeGroup, architecture: state.architecture }) ?? { groups: [] };
}

export function sameTab(a: LayoutTab, b: LayoutTab): boolean {
	return a.file?.toLowerCase() === b.file?.toLowerCase() && a.architecture === b.architecture && a.page === b.page;
}
