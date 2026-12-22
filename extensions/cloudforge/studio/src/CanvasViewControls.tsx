/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** One on/off setting: icon, name, switch. The whole row is the target. */
export function ViewToggle({ icon: Icon, label, hint, checked, onChange }: { icon: LucideIcon; label: string; hint?: string; checked: boolean; onChange: (next: boolean) => void }) {
	return <label className="view-row" title={hint}>
		<Icon size={16} aria-hidden="true"/><span>{label}</span>
		<input type="checkbox" role="switch" className="view-switch" checked={checked} onChange={event => onChange(event.target.checked)}/>
	</label>;
}

/** One pick-of-a-few setting, with every choice in view so it takes a single click. */
export function ViewChoice<T extends string>({ icon: Icon, label, value, options, onChange }: { icon: LucideIcon; label: string; value: T | undefined; options: readonly { value: T; label: string; icon: LucideIcon }[]; onChange: (next: T) => void }) {
	return <div className="view-row" role="radiogroup" aria-label={label}>
		<Icon size={16} aria-hidden="true"/><span>{label}</span>
		<div className="view-segments">{options.map(option => <label key={option.value} title={option.label}>
			<input type="radio" name={'canvas-view-' + label} aria-label={option.label} checked={value === option.value} onChange={() => onChange(option.value)} onClick={() => { if (value === undefined) { onChange(option.value); } }}/>
			<option.icon size={15} aria-hidden="true"/>
		</label>)}</div>
	</div>;
}

export function ViewSection({ title, children }: { title: string; children: ReactNode }) {
	return <section className="view-section" aria-label={title}><h3>{title}</h3>{children}</section>;
}
