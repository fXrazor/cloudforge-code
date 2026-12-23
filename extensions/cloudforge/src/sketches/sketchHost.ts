/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { commands, Disposable, l10n, Uri, window, type CustomDocument, type ExtensionContext } from 'vscode';
import type { CanvasSketchHost } from '../canvas/canvasPanel';
import type { CanvasSketchSummary } from '../canvas/protocol';
import { OpenSketch, type WithFileProblem } from './openSketch';
import { SKETCH_FILE_EXTENSION, sketchFileName, type SketchFileProblem } from './sketchFile';
import type { SketchRecord, SketchStore, SketchSummary } from './sketchStore';

const LAST_FOLDER_KEY = 'cloudforge.sketchFolder';

function storeFailure(reason: string): string {
	switch (reason) {
		case 'tooLarge': return l10n.t('This sketch is over 8 MB and could not be kept. Export it, or make it a project.');
		case 'full': return l10n.t('You have 200 sketches. Delete some to keep new ones.');
		case 'missing': return l10n.t('This sketch was deleted in another window. Draw something to keep it as a new sketch.');
		default: return l10n.t('CloudForge could not save this sketch on this computer.');
	}
}

function fileFailure(problem: SketchFileProblem, name: string): string {
	switch (problem) {
		case 'missing': return l10n.t('{0} was moved or deleted. Press Save sketch to choose a place.', name);
		case 'changed': return l10n.t('{0} was changed outside CloudForge. Press Save sketch to choose which to keep.', name);
		case 'newer': return l10n.t('{0} was made by a newer version of CloudForge. Update CloudForge to open it.', name);
		case 'invalid': return l10n.t('{0} is not a CloudForge sketch, or it is damaged.', name);
		case 'tooLarge': return l10n.t('{0} is too large to open as a sketch.', name);
		default: return l10n.t('CloudForge could not read or write {0}. Check that the folder is there and that you may change it.', name);
	}
}

const forCanvas = ({ fileHash: _fileHash, ...sketch }: SketchSummary): CanvasSketchSummary => sketch;

function opened(record: SketchRecord & WithFileProblem | undefined) {
	if (!record) {
		return undefined;
	}
	const { architecture, version: _version, fileProblem, ...sketch } = record;
	return { sketch: forCanvas(sketch), architecture, ...(fileProblem ? { message: fileFailure(fileProblem, basename(record.file ?? '')) } : {}) };
}

/** Quick sketches for the start canvas: kept on this computer, and in `.cfsketch` files wherever the person saves them. */
export function createSketchHost(context: ExtensionContext, store: SketchStore, open: OpenSketch): CanvasSketchHost {
	const askForFile = async (name: string, current: string | undefined): Promise<string | undefined> => {
		const documents = join(homedir(), 'Documents');
		const folder = [current && dirname(current), context.globalState.get<string>(LAST_FOLDER_KEY), join(documents, 'CloudForge'), documents].find(path => path && existsSync(path)) ?? homedir();
		const target = await window.showSaveDialog({
			title: l10n.t('Save Sketch'),
			saveLabel: l10n.t('Save Sketch'),
			defaultUri: Uri.file(join(folder, current ? basename(current) : sketchFileName(name))),
			filters: { [l10n.t('CloudForge Sketch')]: [SKETCH_FILE_EXTENSION.slice(1)] },
		});
		if (!target || target.scheme !== 'file') {
			return undefined;
		}
		void context.globalState.update(LAST_FOLDER_KEY, dirname(target.fsPath));
		return target.fsPath.toLowerCase().endsWith(SKETCH_FILE_EXTENSION) ? target.fsPath : target.fsPath + SKETCH_FILE_EXTENSION;
	};
	return {
		async list() {
			const [sketches, deleted] = await Promise.all([store.list(), store.list({ deleted: true })]);
			return { sketches: sketches.filter(sketch => !sketch.draft).slice(0, 50).map(forCanvas), deleted: deleted.slice(0, 50).map(forCanvas) };
		},
		async save(sketchId, architecture, options) {
			const { file, ...rest } = options ?? {};
			// Kept here first, so nothing is lost while the person picks a place.
			let result = await open.save(sketchId, architecture, rest);
			if (!result.ok) {
				return { ok: false, message: storeFailure(result.reason) };
			}
			const current = result.sketch.file;
			if (file === 'as' || file === 'save' && (!current || result.fileProblem)) {
				const target = await askForFile(result.sketch.name, current);
				if (!target) {
					return result.fileProblem && current ? { ok: false, message: fileFailure(result.fileProblem, basename(current)) } : { ok: true, sketch: forCanvas(result.sketch) };
				}
				result = await open.save(result.sketch.id, architecture, { key: rest.key, toFile: target });
				if (!result.ok) {
					return { ok: false, message: storeFailure(result.reason) };
				}
				if (result.fileProblem) {
					return { ok: false, message: fileFailure(result.fileProblem, basename(target)) };
				}
			}
			return result.fileProblem ? { ok: false, message: fileFailure(result.fileProblem, basename(current ?? '')) } : { ok: true, sketch: forCanvas(result.sketch) };
		},
		open: sketchId => open.load(sketchId).then(opened),
		current: () => open.current().then(opened),
		async rename(sketchId, name) {
			const result = await open.rename(sketchId, name);
			return result.ok ? forCanvas(result.sketch) : undefined;
		},
		async delete(sketchId) { await store.delete(sketchId); },
		async restore(sketchId) { await store.restore(sketchId); },
		close: () => open.close(),
	};
}

/** Opening a `.cfsketch` file: from a command, the start screen, the Explorer, or a double-click in Windows. */
export function registerSketchFiles(open: OpenSketch, show: (sketchId: string) => void): Disposable {
	const openFile = async (uri: Uri): Promise<void> => {
		const added = uri.scheme === 'file' ? await open.addFile(uri.fsPath) : 'io';
		if (typeof added === 'string') {
			void window.showErrorMessage(fileFailure(added, basename(uri.path)));
			return;
		}
		show(added.id);
	};
	return Disposable.from(
		commands.registerCommand('cloudforge.openSketch', async (uri?: unknown) => {
			const target = uri instanceof Uri ? uri : (await window.showOpenDialog({
				title: l10n.t('Open Sketch'),
				openLabel: l10n.t('Open Sketch'),
				canSelectMany: false,
				filters: { [l10n.t('CloudForge Sketch')]: [SKETCH_FILE_EXTENSION.slice(1)] },
			}))?.[0];
			if (target) {
				await openFile(target);
			}
		}),
		// The file has no editor of its own: its tab hands over to the Studio canvas and closes.
		window.registerCustomEditorProvider('cloudforge.sketchFile', {
			openCustomDocument: (uri): CustomDocument => ({ uri, dispose() { } }),
			async resolveCustomEditor(document, panel) {
				await openFile(document.uri);
				panel.dispose();
			},
		}),
	);
}
