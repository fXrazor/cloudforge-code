/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useRef } from 'react';
import { Check, ChevronDown, Download, PackageCheck } from 'lucide-react';

export interface ProviderVersionPickerProps {
	readonly providerName: string;
	/** Version of the catalogue bundled with CloudForge. */
	readonly bundledVersion?: string;
	/** Downloaded schema versions, newest first. */
	readonly downloaded: readonly string[];
	/** Version the palette lists now; undefined while the bundled catalogue is used. */
	readonly active?: string;
	/** Versions of the live form schemas loaded for this architecture (from its lock file). */
	readonly formVersions: readonly string[];
	/** null: newest download; 'bundled': the bundled catalogue; otherwise a downloaded version. Absent outside the desktop app. */
	readonly onPick?: (version: string | null) => void;
	readonly onUpgrade?: () => void;
	readonly onOpenLibrary?: () => void;
}

/**
 * The palette's provider version: which schema the resource list comes from, plus the two actions
 * that change versions for real (the architecture's required version, and downloading another one).
 */
export function ProviderVersionPicker({ providerName, bundledVersion, downloaded, active, formVersions, onPick, onUpgrade, onOpenLibrary }: ProviderVersionPickerProps) {
	const details = useRef<HTMLDetailsElement>(null);
	const shown = active ?? bundledVersion;
	const close = () => { if (details.current) { details.current.open = false; } };
	const pick = (version: string | null) => { onPick?.(version); close(); };
	const option = (key: string, version: string, note: string, selected: boolean, value: string | null) => <li key={key}>
		<button type="button" role="menuitemradio" aria-checked={selected} disabled={!onPick && !selected} onClick={() => pick(value)}>
			<span className="provider-version-mark">{selected && <Check size={13} aria-hidden="true"/>}</span>
			<span className="provider-version-name">{version}</span>
			<span className="provider-version-note">{note}</span>
		</button>
	</li>;
	return <details className="provider-schema" ref={details}>
		<summary aria-label={providerName + ' provider version: ' + (shown ?? 'loading')}>{shown ? 'v' + shown : '…'}<ChevronDown size={12} aria-hidden="true"/></summary>
		<div className="provider-version-menu">
			<strong>Resource types from</strong>
			<ul role="menu" aria-label={providerName + ' schema version'}>
				{downloaded.map((version, index) => option('d' + version, version, index === 0 ? 'Downloaded · newest' : 'Downloaded', active === version, index === 0 ? null : version))}
				{bundledVersion && option('bundled', bundledVersion, 'Bundled with CloudForge', active === undefined, 'bundled')}
			</ul>
			<p>Changes which resources you can add from this list. Forms follow the version this architecture locks{formVersions.length ? ' (' + formVersions.join(', ') + ')' : ''}.</p>
			{(onUpgrade || onOpenLibrary) && <div className="provider-version-actions">
				{onUpgrade && <button type="button" className="quiet-button" onClick={() => { close(); onUpgrade(); }}><PackageCheck size={13} aria-hidden="true"/>Change this architecture's version…</button>}
				{onOpenLibrary && <button type="button" className="quiet-button" onClick={() => { close(); onOpenLibrary(); }}><Download size={13} aria-hidden="true"/>Download another version…</button>}
			</div>}
		</div>
	</details>;
}
