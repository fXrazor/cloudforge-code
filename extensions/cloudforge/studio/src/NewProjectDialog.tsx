/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { FileCode2, FolderInput, LayoutTemplate, LoaderCircle, PenLine, Square, X } from 'lucide-react';
import { architectureNameProblem } from './architectureName.ts';
import { STARTER_CLOUDS, type StarterCloud } from './quickSketch.ts';

export type ProjectStart = 'sketch' | 'blank' | 'template' | 'existing';

export interface ProjectSetupChoices {
	readonly name: string;
	readonly location: 'documents' | 'choose';
	readonly startFrom: ProjectStart;
	readonly cloud?: StarterCloud;
	readonly region?: string;
	readonly googleProject?: string;
}

const STARTS: readonly { readonly id: ProjectStart; readonly label: string; readonly detail: string; readonly icon: typeof Square }[] = [
	{ id: 'sketch', label: 'This sketch', detail: 'Your drawing becomes the first architecture.', icon: PenLine },
	{ id: 'blank', label: 'Blank canvas', detail: 'Start empty, optionally with a cloud set up.', icon: Square },
	{ id: 'template', label: 'A template', detail: 'Azure, AWS and Google Cloud starting points.', icon: LayoutTemplate },
	{ id: 'existing', label: 'Existing Terraform', detail: 'A folder, a repository or a .cloudforge.zip.', icon: FolderInput },
];

/** The folder the page will create, as a small aligned tree. */
export function folderTree(location: 'documents' | 'choose', folderName: string): string {
	const rows: [string, string][] = [
		[`${folderName}.code-workspace`, 'open this to come back'],
		['cloudforge.project.json', 'marks the folder as a project'],
		['architectures\\', 'your Terraform files and canvas layout'],
		['repositories\\', 'linked Terraform, read in place'],
	];
	const width = Math.max(...rows.map(([entry]) => entry.length)) + 2;
	return [`${location === 'documents' ? 'Documents\\CloudForge\\' : '<folder you pick>\\'}${folderName}\\`, ...rows.map(([entry, note]) => '  ' + entry.padEnd(width) + note)].join('\n');
}

/**
 * New project on one page: name, where it lives, what it starts from and, for a blank start, which
 * cloud. It shows the folder it will create and how work is kept, so nothing about saving is a guess.
 */
export function NewProjectDialog({ open, sketchName, sketchDetail, initialName, busy, error, onCreate, onClose }: {
	open: boolean;
	/** The open sketch, offered as the starting point when it has something on it. */
	sketchName?: string;
	/** What of the sketch becomes Terraform. */
	sketchDetail?: string;
	initialName?: string;
	busy: boolean;
	error: string;
	onCreate: (choices: ProjectSetupChoices) => void;
	onClose: () => void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	const nameInput = useRef<HTMLInputElement>(null);
	const [name, setName] = useState('');
	const [touched, setTouched] = useState(false);
	const [location, setLocation] = useState<'documents' | 'choose'>('documents');
	const [startFrom, setStartFrom] = useState<ProjectStart>('blank');
	const [cloud, setCloud] = useState<StarterCloud | ''>('');
	const [region, setRegion] = useState('');
	const [googleProject, setGoogleProject] = useState('');

	useEffect(() => {
		const element = dialog.current;
		if (!open) {
			if (element?.open) { element.close(); }
			return;
		}
		const previous = document.activeElement as HTMLElement | null;
		setName(initialName ?? '');
		setTouched(false);
		setStartFrom(sketchName ? 'sketch' : 'blank');
		if (element && !element.open) { element.showModal(); }
		requestAnimationFrame(() => { nameInput.current?.focus(); nameInput.current?.select(); });
		return () => {
			if (element?.open) { element.close(); }
			previous?.focus();
		};
	}, [open, sketchName, initialName]);

	const trimmed = name.trim();
	const problem = architectureNameProblem(trimmed) ?? (trimmed.length > 120 ? 'Use 120 characters or fewer.' : undefined);
	const starts = STARTS.filter(item => item.id !== 'sketch' || sketchName);
	const cloudInfo = STARTER_CLOUDS.find(item => item.id === cloud);
	const folderName = trimmed || 'Project name';
	const submit = () => {
		setTouched(true);
		if (problem || busy) {
			if (problem) { nameInput.current?.focus(); }
			return;
		}
		onCreate({
			name: trimmed,
			location,
			startFrom,
			...(startFrom === 'blank' && cloud ? { cloud, region: region.trim() || undefined, googleProject: googleProject.trim() || undefined } : {}),
		});
	};

	return <dialog
		ref={dialog}
		className="draft-save-dialog new-project-dialog"
		aria-labelledby="new-project-title"
		onCancel={event => { event.preventDefault(); if (!busy) { onClose(); } }}
	>
		<header className="draft-save-header">
			<div>
				<h2 id="new-project-title">New project</h2>
				<p>Everything for this project lives in one folder. You can copy or move the folder later.</p>
			</div>
			<button type="button" className="quiet-button" aria-label="Close new project" disabled={busy} onClick={onClose}><X size={16} /></button>
		</header>
		<form className="draft-save-body" onSubmit={event => { event.preventDefault(); submit(); }}>
			<label className="draft-save-filename">
				Project name
				<input
					ref={nameInput}
					value={name}
					maxLength={120}
					placeholder="For example: Shop platform"
					aria-invalid={touched && !!problem}
					aria-describedby="new-project-name-help"
					onChange={event => setName(event.target.value)}
					onBlur={() => setTouched(true)}
				/>
				<small id="new-project-name-help" className={touched && problem ? 'field-error' : 'field-note'}>{touched && problem ? problem : 'Also the folder name.'}</small>
			</label>

			<fieldset className="setup-group">
				<legend>Where it lives</legend>
				<label className="setup-radio"><input type="radio" name="project-location" checked={location === 'documents'} onChange={() => setLocation('documents')} /><span><strong>Documents › CloudForge</strong><small>Recommended. All your projects in one place.</small></span></label>
				<label className="setup-radio"><input type="radio" name="project-location" checked={location === 'choose'} onChange={() => setLocation('choose')} /><span><strong>Another folder</strong><small>You pick the folder when you press Create.</small></span></label>
				<pre className="setup-tree" aria-label="What CloudForge creates">{folderTree(location, folderName)}</pre>
			</fieldset>

			<fieldset className="setup-group">
				<legend>Start from</legend>
				<div className="setup-starts">
					{starts.map(item => {
						const Icon = item.icon;
						return <label key={item.id} className={'setup-start' + (startFrom === item.id ? ' is-selected' : '')}>
							<input type="radio" name="project-start" checked={startFrom === item.id} onChange={() => setStartFrom(item.id)} />
							<Icon size={16} aria-hidden="true" />
							<span><strong>{item.id === 'sketch' && sketchName ? `This sketch: ${sketchName}` : item.label}</strong><small>{item.id === 'sketch' && sketchDetail || item.detail}</small></span>
						</label>;
					})}
				</div>
			</fieldset>

			{startFrom === 'blank' && <fieldset className="setup-group">
				<legend>Cloud <span className="field-note">optional</span></legend>
				<div className="setup-cloud-row">
					<select aria-label="Cloud" value={cloud} onChange={event => setCloud(event.target.value as StarterCloud | '')}>
						<option value="">Decide later</option>
						{STARTER_CLOUDS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
					</select>
					{cloudInfo?.regionLabel && <input aria-label={cloudInfo.regionLabel} placeholder={cloudInfo.defaultRegion} value={region} onChange={event => setRegion(event.target.value)} />}
					{cloud === 'google' && <input aria-label="Google Cloud project id" placeholder="Project id (optional)" value={googleProject} onChange={event => setGoogleProject(event.target.value)} />}
				</div>
				{cloud && <small className="field-note"><FileCode2 size={12} aria-hidden="true" /> Adds versions.tf, providers.tf and variables.tf. No sign-in and no credentials are written.</small>}
			</fieldset>}

			<section className="setup-kept" aria-labelledby="new-project-kept">
				<h3 id="new-project-kept">How your work is kept</h3>
				<ul>
					<li>Canvas changes are written to the .tf files when you press <strong>Save to Terraform</strong>. Switch to Auto in the toolbar to save as you go.</li>
					<li>Saved files stay in this folder, so closing CloudForge loses nothing that was saved.</li>
					<li>Git is optional. Turn it on later from the Source Control view.</li>
				</ul>
			</section>
			{error && <div className="draft-save-alert is-error" role="alert">{error}</div>}
			<button type="submit" hidden aria-hidden="true" tabIndex={-1} />
		</form>
		<footer className="draft-save-footer">
			<button type="button" disabled={busy} onClick={onClose}>Cancel</button>
			<button type="button" className="primary-button" disabled={busy} onClick={submit}>{busy ? <><LoaderCircle size={14} className="spin" />Creating…</> : 'Create project'}</button>
		</footer>
	</dialog>;
}
