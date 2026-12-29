/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The list of projects with their architectures, in CloudForge Agents and in the AI chat. Pure, tested with `node --test`.

import { escapeHtml } from '../agent/agentModel.ts';
import { folderOf, type ProjectPlace } from '../project/places.ts';

/** Everything the person can go to. */
export interface Places {
	/** The project open in this window. */
	readonly project?: { readonly name: string; readonly folder?: string; readonly architectures: readonly { readonly id: string; readonly name: string; readonly available: boolean }[] };
	/** The architecture on the canvas. */
	readonly open?: string;
	readonly others: readonly ProjectPlace[];
}

/** What the person chose in the list. */
export type Place =
	| { readonly kind: 'architecture'; readonly id: string }
	| { readonly kind: 'project'; readonly target: string; readonly architecture?: string }
	| { readonly kind: 'newArchitecture' | 'newProject' | 'findProject' };

const option = (place: Place, label: string, attributes = '') => `<option value="${escapeHtml(JSON.stringify(place))}"${attributes}>${escapeHtml(label)}</option>`;
const group = (label: string, options: readonly string[]) => options.length ? `<optgroup label="${escapeHtml(label)}">${options.join('')}</optgroup>` : '';

/** One list: each project with its architectures under it. */
export function renderPlaces(places: Places): string {
	const { project, open, others } = places;
	const known = project?.architectures.some(a => a.id === open);
	return `<select class="place" data-place aria-label="Project and architecture" title="Project and architecture">${known ? '' : '<option value="" selected disabled>Choose an architecture</option>'}${
		project ? group(project.name, [
			...project.architectures.map(a => option({ kind: 'architecture', id: a.id }, a.name, a.id === open ? ' selected' : a.available ? '' : ' disabled')),
			option({ kind: 'newArchitecture' }, 'New architecture…')
		]) : ''}${
		others.map(other => group(other.name, other.architectures.length
			? other.architectures.map(name => option({ kind: 'project', target: other.target, architecture: name }, name))
			: [option({ kind: 'project', target: other.target }, 'Open this project')])).join('')}${
		group('Projects', [option({ kind: 'findProject' }, 'Open another project…'), option({ kind: 'newProject' }, 'New project…')])}</select>`;
}

/** Reads a choice back from the page. Only what the list offers counts. */
export function chosenPlace(value: unknown, places: Places): Place | undefined {
	let place: Place;
	try { place = JSON.parse(String(value)) as Place; } catch { return undefined; }
	switch (place?.kind) {
		case 'architecture':
			return places.project?.architectures.some(a => a.id === place.id && a.available) ? place : undefined;
		case 'project': {
			const other = places.others.find(o => o.target === place.target);
			return other && (place.architecture === undefined || other.architectures.includes(place.architecture)) ? place : undefined;
		}
		case 'newArchitecture': case 'newProject': case 'findProject':
			return place;
	}
	return undefined;
}

/** The architecture of the open project that keeps its files in this folder. */
export function placeOfFolder(folder: string, { project }: Places): Place | undefined {
	const plain = (value: string) => value.replaceAll('\\', '/').toLowerCase();
	const found = project?.folder && project.architectures.find(a => a.available && plain(folder) === plain(`${project.folder}/architectures/${a.name}`));
	return found ? { kind: 'architecture', id: found.id } : undefined;
}

/** The architecture that keeps its files in this folder, in the open project or in one opened before, with what it is called. */
export function placeNear(folder: string, places: Places): { readonly place: Place; readonly architecture: string; readonly project: string } | undefined {
	const here = placeOfFolder(folder, places);
	if (here?.kind === 'architecture') {
		return { place: here, architecture: places.project!.architectures.find(a => a.id === here.id)!.name, project: places.project!.name };
	}
	const plain = (value: string) => value.replaceAll('\\', '/').toLowerCase();
	for (const other of places.others) {
		const architecture = other.architectures.find(name => plain(folder) === plain(`${folderOf(other.target)}/architectures/${name}`));
		if (architecture) { return { place: { kind: 'project', target: other.target, architecture }, architecture, project: other.name }; }
	}
	return undefined;
}

export const PLACES_CSS = `
select.place { min-width: 0; max-width: 100%; font: inherit; padding: 3px 6px; border: 1px solid var(--vscode-dropdown-border, transparent); border-radius: 6px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); text-overflow: ellipsis; }
select.place:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
`;

/** In the page's script, where \`vscode\` is known: sends a choice, and shows the open architecture again when nothing came of it. */
export const PLACES_SCRIPT = `
	document.body.addEventListener('change', e => {
		if (!(e.target instanceof HTMLSelectElement) || !e.target.matches('[data-place]')) { return; }
		e.target.disabled = true;
		vscode.postMessage({ type: 'place', value: e.target.value });
	});
	window.addEventListener('message', e => {
		const list = e.data && e.data.type === 'placed' && document.querySelector('[data-place]');
		if (!list) { return; }
		list.disabled = false;
		list.selectedIndex = [...list.options].findIndex(o => o.defaultSelected);
	});
`;
