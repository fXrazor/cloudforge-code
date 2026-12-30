/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// The colours of the project graph. Each one can be told apart on a light and on a dark page (3:1 or more on both), and
// none is close to the red of the chosen item. Pages and files are sheets of paper and notes are squares, so that a colour never says it alone.
import { shortName, type GraphChoice, type GraphItem, type ProjectGraph } from '../../../src/projectGraph/projectGraphModel.ts';
import type { Checks } from '../../../src/projectGraph/checks.ts';
import { typeAt } from '../../../src/documents/pageTypes.ts';
import type { Glyph } from '../documents/graphGlyphs.ts';
import { markColours, type Look } from '../documents/graphPainter.ts';
import { inferLayerFromType, type InfrastructureLayer } from '../providerKnowledge.ts';

const grey = '#8a92a3'; const palette = ['#ea7317', '#0e9f8e', '#3b82f6', '#8b5cf6', '#b7860b', '#3f9b4f', '#0891b2', '#c050d0', '#a0714f', '#6b7fd7'];
const page: Look = { label: 'Page', colour: '#b7860b', sheet: true, glyph: 'page' };
const pageGlyphs: Readonly<Record<string, Glyph>> = { decision: 'decision', runbook: 'runbook', incident: 'incident', work: 'work', meeting: 'meeting', daily: 'daily', concept: 'idea', permanent: 'idea', fleeting: 'idea', api: 'api', slo: 'monitoring', policy: 'security' };
/** All pages have one colour. The sign says which type a page is. */
const pageLook = (item: GraphItem): Look => { const glyph = pageGlyphs[typeAt(item.path)?.id ?? '']; return glyph ? { ...page, glyph } : page; };
const written: Partial<Record<GraphItem['kind'], Look>> = { note: { label: 'Note on the canvas', colour: '#a0714f', square: true, glyph: 'note' }, text: { label: 'File', colour: grey, sheet: true, glyph: 'file' }, value: { label: 'Variable or output', colour: '#7c8a2f' } };
const services: Record<InfrastructureLayer, Look> = {
	network: { label: 'Network', colour: '#3b82f6', glyph: 'network' }, compute: { label: 'Compute', colour: '#ea7317', glyph: 'compute' }, application: { label: 'Apps and messaging', colour: '#dd6b55', glyph: 'app' }, data: { label: 'Data and storage', colour: '#0e9f8e', glyph: 'data' },
	security: { label: 'Security', colour: '#8b5cf6', glyph: 'security' }, identity: { label: 'Identity', colour: '#c050d0', glyph: 'identity' }, monitoring: { label: 'Monitoring', colour: '#3f9b4f', glyph: 'monitoring' }, scope: { label: 'Resource group or account', colour: grey, glyph: 'group' }, unknown: { label: 'Other', colour: '#6b7fd7' }
};
const writtenLook = (item: GraphItem) => item.kind === 'page' || item.kind === 'section' ? pageLook(item) : written[item.kind];
const typeOf = (item: GraphItem) => item.title.replace(/^data\./, '').split('.')[0];

export function itemLooks(graph: ProjectGraph, choice: GraphChoice, checks?: Checks): (at: number) => Look {
	// The sign says what kind it is, whatever the colours stand for.
	const shape = (item: GraphItem) => { const own = writtenLook(item); const glyph = own ? own.glyph : item.title.startsWith('module.') ? 'module' as const : services[inferLayerFromType(typeOf(item))].glyph; return { ...(own?.square ? { square: true } : {}), ...(own?.sheet ? { sheet: true } : {}), ...(glyph ? { glyph } : {}) }; };
	if (choice.colours === 'kind' || choice.colours === 'service') {
		return at => {
			const item = graph.items[at]; const own = writtenLook(item); if (own) { return own; } if (item.title.startsWith('module.')) { return { label: 'Module', colour: '#0891b2', glyph: 'module' }; }
			return choice.colours === 'service' ? services[inferLayerFromType(typeOf(item))] : item.title.startsWith('data.') ? { label: 'Read from the cloud', colour: '#0e9f8e', ...shape(item) } : { label: 'Resource', colour: '#3b82f6', ...shape(item) };
		};
	}
	if (choice.colours === 'open') {
		const about = new Set(graph.architectures.flatMap(item => item.points).filter(point => point.kind !== 'turnedDown').flatMap(point => point.about));
		return at => about.has(at) ? { label: 'Something is open', colour: '#ea7317', ...shape(graph.items[at]) } : { label: 'Nothing open', colour: grey, ...shape(graph.items[at]) };
	}
	if (choice.colours === 'checks') {
		const names = { error: 'Has an error', warning: 'Has a warning' }; const unchecked = new Set(checks?.unchecked);
		return at => { const item = graph.items[at]; const level = checks?.worst.get(at); return level ? { label: names[level], colour: markColours[level], ...shape(item) } : { label: item.architecture !== undefined && unchecked.has(item.architecture) ? 'Not checked' : 'Nothing found', colour: item.architecture !== undefined && unchecked.has(item.architecture) ? '#6b7fd7' : grey, ...shape(item) }; };
	}
	const label = (item: GraphItem): string | undefined => {
		const own = item.architecture === undefined ? undefined : graph.architectures[item.architecture];
		if (choice.colours === 'architecture') { return own?.name; }
		if (choice.colours === 'agent') { return item.changed?.who; }
		const centre = item.group === undefined ? undefined : own?.groups[item.group]; if (!centre) { return undefined; }
		const name = shortName({ kind: 'block', title: centre }); return graph.architectures.length > 1 && !choice.architecture ? `${own!.name}: ${name}` : name;
	};
	const counts = new Map<string, number>(); for (const item of graph.items) { const name = label(item); if (name) { counts.set(name, (counts.get(name) ?? 0) + 1); } }
	const colours = new Map([...counts].sort(([a, one], [b, two]) => two - one || a.localeCompare(b)).slice(0, palette.length).map(([name], place) => [name, palette[place]])); const other = { architecture: 'Whole project', part: 'In no part', agent: 'Not known' }[choice.colours];
	return at => { const item = graph.items[at]; const name = label(item); const colour = name && colours.get(name); return colour ? { label: name, colour, ...shape(item) } : { label: name ? 'Others' : other, colour: grey, ...shape(item) }; };
}
