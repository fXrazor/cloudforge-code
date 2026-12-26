/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
import { History, RotateCcw, TriangleAlert, X } from 'lucide-react';
import type { StudioHostBridge, StudioRestorePlan, StudioRestoreScope } from './webviewBridge.ts';

const scopes = [
	['full', 'Everything', 'Code, files and canvas layout'],
	['code', 'Code only', 'Terraform files; the canvas layout stays'],
	['canvas', 'Canvas only', 'Positions and drawings; no file is written'],
	['files', 'Chosen files', 'Only the files you tick'],
] as const;
let nextRequestId = 0;

export function StudioRestoreDialog({ bridge, revisionId, onClose }: { bridge: StudioHostBridge; revisionId: string; onClose: () => void }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const requestId = useRef(0);
	const [scope, setScope] = useState<StudioRestoreScope>('full');
	const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
	const [choices, setChoices] = useState<readonly string[]>([]);
	const [plan, setPlan] = useState<StudioRestorePlan>();
	const [error, setError] = useState('');
	const [applying, setApplying] = useState(false);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		const node = dialog.current;
		const focused = document.activeElement as HTMLElement | null;
		node?.showModal();
		return () => { node?.close(); focused?.focus(); };
	}, []);
	useEffect(() => bridge.subscribe(message => {
		if (message.type === 'studioRestorePlan' && message.requestId === requestId.current) {
			if (message.result.choices) { setChoices(message.result.choices); }
			setError(message.result.error ?? '');
			setPlan(message.result.plan);
		} else if (message.type === 'studioRestoreApplied' && message.requestId === requestId.current) {
			if (message.ok) { onClose(); }
			else { setApplying(false); setPlan(undefined); setError('Restore could not be applied. Check the notification and refresh the plan.'); }
		}
	}), [bridge, onClose]);
	useEffect(() => {
		setPlan(undefined);
		setError('');
		requestId.current = ++nextRequestId;
		bridge.post({ type: 'requestStudioRestore', requestId: requestId.current, revisionId, scope, files: selectedFiles });
	}, [bridge, revisionId, scope, selectedFiles, attempt]);
	const ops = plan?.fileOperations ?? [];
	const deletes = ops.filter(file => file.op === 'delete').length;
	const busy = applying;
	return <dialog ref={dialog} className="draft-save-dialog studio-restore-dialog" aria-labelledby="studio-restore-heading" onCancel={event => { event.preventDefault(); if (!applying) { onClose(); } }}>
		<header className="draft-save-header">
			<div>
				<h2 id="studio-restore-heading"><History size={16} aria-hidden="true" /><span>{plan ? <>Restore <q>{plan.targetLabel}</q></> : 'Restore revision'}</span></h2>
				<p>Puts this project back to an earlier revision on this computer. Terraform is never run and nothing is deployed.</p>
			</div>
			<button type="button" className="quiet-button" aria-label="Close restore" disabled={busy} onClick={onClose}><X size={16} /></button>
		</header>
		<div className="draft-save-body">
			<fieldset className="srd-scopes" disabled={busy}>
				<legend>What to restore</legend>
				{scopes.map(([value, label, hint]) => <label key={value} className={scope === value ? 'is-selected' : undefined}>
					<input type="radio" name="studio-restore-scope" checked={scope === value} onChange={() => { requestId.current = 0; setPlan(undefined); setScope(value); }} />
					<strong>{label}</strong><span>{hint}</span>
				</label>)}
			</fieldset>
			{scope === 'files' && <fieldset className="srd-files" disabled={busy}>
				<legend>Files to restore</legend>
				{choices.map(file => <label key={file}><input type="checkbox" checked={selectedFiles.includes(file)} onChange={event => {
					requestId.current = 0;
					setPlan(undefined);
					setSelectedFiles(current => event.target.checked ? [...current, file] : current.filter(name => name !== file));
				}} /><code>{file}</code></label>)}
			</fieldset>}
			{error ? <div className="draft-save-alert" role="alert"><TriangleAlert size={15} /><div><strong>Could not plan this restore</strong><span>{error}</span><button type="button" className="quiet-button" onClick={() => setAttempt(value => value + 1)}>Refresh plan</button></div></div>
				: !plan ? <p className="srd-status" role="status">{scope === 'files' && !selectedFiles.length ? 'Tick the files to restore.' : 'Working out what this restore would change…'}</p>
					: <>
						<p className="srd-sentence">{plan.sentence}</p>
						{deletes > 0 && <div className="draft-save-alert srd-warn" role="note"><TriangleAlert size={15} /><div><strong>{deletes} {deletes === 1 ? 'file is' : 'files are'} removed</strong><span>These files did not exist in this revision. They are kept in the checkpoint, so Undo restore brings them back.</span></div></div>}
						{plan.findings.map((finding, index) => <div key={index} className={`draft-save-alert ${finding.severity === 'blocking' ? '' : 'srd-warn'}`} role={finding.severity === 'blocking' ? 'alert' : 'note'}><TriangleAlert size={15} /><div><span>{finding.message}{finding.address ? ` (${finding.address})` : ''}{finding.file ? ` · ${finding.file}` : ''}</span></div></div>)}
						{ops.length > 0 && <section className="srd-section" aria-label="Files this changes">
							<h3>Files this changes <span>{ops.length}</span></h3>
							<ul className="srd-files-list">{ops.map(file => <li key={file.name}>
								<span className={`srd-op srd-op-${file.op}`}>{file.op === 'create' ? 'Add' : file.op === 'replace' ? 'Rewrite' : 'Remove'}</span>
								<code title={file.name}>{file.name}</code>
								<span className="srd-lines">{file.addedLines > 0 && <ins>+{file.addedLines}</ins>}{file.removedLines > 0 && <del>−{file.removedLines}</del>}</span>
								{file.op !== 'delete' ? <button type="button" className="quiet-button" disabled={busy} onClick={() => bridge.post({ type: 'compareHistoryFile', fileName: file.name, stepId: revisionId })}>Compare</button> : <span />}
							</li>)}</ul>
						</section>}
						{plan.resourceChanges.length > 0 && <details className="srd-section" open={plan.resourceChanges.length <= 12}>
							<summary><h3>Resources this changes <span>{plan.resourceChanges.length}</span></h3></summary>
							<ul className="srd-resources">{plan.resourceChanges.map(resource => <li key={resource.address}><span className="srd-change">{resource.change}</span><code>{resource.address}</code></li>)}</ul>
						</details>}
					</>}
		</div>
		<footer className="draft-save-footer">
			<button type="button" className="quiet-button" disabled={busy} onClick={onClose}>Cancel</button>
			<button type="button" className="primary-button" aria-busy={applying || undefined} disabled={!plan || plan.blocked || busy} onClick={() => {
				if (!plan) { return; }
				setApplying(true);
				bridge.post({ type: 'applyStudioRestore', requestId: requestId.current, planToken: plan.planToken });
			}}><RotateCcw size={14} aria-hidden="true" />{applying ? 'Restoring…' : plan?.blocked ? 'Cannot restore' : 'Restore now'}</button>
		</footer>
	</dialog>;
}
