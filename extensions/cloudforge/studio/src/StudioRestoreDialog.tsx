/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useRef, useState } from 'react';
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
		if (scope !== 'files' || selectedFiles.length) {
			bridge.post({ type: 'requestStudioRestore', requestId: requestId.current, revisionId, scope, files: selectedFiles });
		}
	}, [bridge, revisionId, scope, selectedFiles, attempt]);
	return <dialog ref={dialog} className="draft-save-dialog studio-restore-dialog" aria-labelledby="studio-restore-heading" onCancel={event => { event.preventDefault(); if (!applying) { onClose(); } }}>
		<h2 id="studio-restore-heading">{plan ? `Restore ${plan.targetLabel}` : 'Restore revision'}</h2>
		<fieldset disabled={applying}>
			<legend>What to restore</legend>
			{scopes.map(([value, label, hint]) => <label key={value}><input type="radio" name="studio-restore-scope" checked={scope === value} onChange={() => { requestId.current = 0; setPlan(undefined); setScope(value); }} /><strong>{label}</strong><span>{hint}</span></label>)}
			{scope === 'files' && choices.map(file => <label className="studio-restore-file" key={file}><input type="checkbox" checked={selectedFiles.includes(file)} onChange={event => {
				requestId.current = 0;
				setPlan(undefined);
				setSelectedFiles(current => event.target.checked ? [...current, file] : current.filter(name => name !== file));
			}} />{file}</label>)}
		</fieldset>
		{error ? <p role="alert">{error} <button type="button" className="quiet-button" onClick={() => setAttempt(value => value + 1)}>Refresh plan</button></p>
			: !plan ? <p role="status">{scope === 'files' && !selectedFiles.length ? 'Tick the files to restore.' : 'Working out what this restore would change…'}</p>
				: <>
					<p>{plan.sentence}</p>
					{plan.fileOperations.length > 0 && <details open><summary>Files this changes ({plan.fileOperations.length})</summary><ul>{plan.fileOperations.map(file => <li key={file.name}>
						<strong>{file.op}</strong> <code>{file.name}</code>{file.addedLines || file.removedLines ? ` +${file.addedLines} −${file.removedLines}` : ''}
						{file.op !== 'delete' && <button type="button" className="quiet-button" disabled={applying} onClick={() => bridge.post({ type: 'compareHistoryFile', fileName: file.name, stepId: revisionId })}>Compare</button>}
					</li>)}</ul></details>}
					{plan.resourceChanges.length > 0 && <details open={plan.resourceChanges.length <= 12}><summary>Resources this changes ({plan.resourceChanges.length})</summary><ul>{plan.resourceChanges.map(resource => <li key={resource.address}>{resource.change} <code>{resource.address}</code></li>)}</ul></details>}
					{plan.findings.map((finding, index) => <p key={index} role={finding.severity === 'blocking' ? 'alert' : undefined}>{finding.message}{finding.address ? ` (${finding.address})` : ''}{finding.file ? ` — ${finding.file}` : ''}</p>)}
				</>}
		<p>Your current files are saved as a checkpoint before the restore. Terraform is never run.</p>
		<div className="studio-restore-actions">
			<button type="button" className="quiet-button" disabled={applying} onClick={onClose}>Cancel</button>
			<button type="button" className="primary-button" disabled={!plan || plan.blocked || applying} onClick={() => {
				if (!plan) { return; }
				setApplying(true);
				bridge.post({ type: 'applyStudioRestore', requestId: requestId.current, planToken: plan.planToken });
			}}>{applying ? 'Restoring…' : plan?.blocked ? 'Cannot restore' : 'Restore now'}</button>
		</div>
	</dialog>;
}
