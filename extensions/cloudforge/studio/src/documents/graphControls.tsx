/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// The controls both graphs have in their settings.
import type { CSSProperties, ReactNode } from 'react';
import { ALL_NAMES } from './graphPainter.ts';

export const inPercent = (value: number) => Math.round(value * 100) + '%';
/** A slider with its value. A double click goes back to how it starts. */
export function GraphSlide({ label, range: [least, most, step], value, first, shown = inPercent, onChange }: { label: string; range: readonly [number, number, number]; value: number; first: number; shown?: (value: number) => string; onChange: (value: number) => void }) {
	return <label className="graph-slide"><span>{label}<output>{shown(value)}</output></span><input type="range" min={least} max={most} step={step} value={value} style={{ '--at': (value - least) / (most - least) } as CSSProperties} aria-valuetext={shown(value)} title="Double-click to go back to how it starts" onChange={event => onChange(Number(event.target.value))} onDoubleClick={() => onChange(first)}/></label>;
}
export const GraphCheck = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => <label className="graph-check"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)}/>{label}</label>;
/** A few choices beside each other, of which one is taken. */
export function GraphSegments<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (value: T) => void }) {
	return <div className="graph-segments" role="group" aria-label={label}><span>{label}</span><div>{options.map(([id, name]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>{name}</button>)}</div></div>;
}
export const GraphTitles = ({ names, onChange }: { names: number; onChange: (names: number) => void }) => <GraphSegments label="Titles" options={[[0, 'Off'], [1, 'Main'], [ALL_NAMES, 'All']]} value={names <= 0 ? 0 : names >= ALL_NAMES ? ALL_NAMES : 1} onChange={onChange}/>;
