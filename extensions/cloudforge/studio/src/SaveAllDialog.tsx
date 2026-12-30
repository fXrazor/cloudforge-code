/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Loading } from './Loading.tsx';
import { Breakable } from './Breakable.tsx';
import { useEffect, useRef } from 'react';
import { FileCode2, FilePlus2, Save, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import type { HostDraftSaveError, HostSaveAllPreview } from './webviewBridge.ts';
import type { ProjectFileAddition } from './projectFiles.ts';
import { describeMerge, describeSaveFinding } from './draftSaveMerge.ts';
import type { ChangeReviewSummary } from './changeReview.ts';
import { ChangeReviewProvenance } from './ChangeReviewProvenance.tsx';

export interface SaveAllDialogProps {
	readonly open: boolean;
	readonly recovery?: readonly { readonly fileName: string; readonly contents: string }[];
	/** The files the canvas changed, in the order they were sent (project files are listed separately). */
	readonly fileNames: readonly string[];
	/** Files exceeding the 16-file guarded batch limit that remain pending for a follow-up Save batch. */
	readonly deferredFileNames?: readonly string[];
	readonly busy: boolean;
	readonly preview: HostSaveAllPreview | null;
	readonly error: HostDraftSaveError | null;
	readonly review?: ChangeReviewSummary;
	readonly onRefreshPreview: () => void;
	readonly onReviewConflicts?: () => void;
	/** Opens the single-file save for one file, for a closer look or a different target. */
	readonly onReviewFile: (fileName: string) => void;
	readonly onApply: () => void;
	readonly onClose: () => void;
	/** Project files (versions, providers, variables, outputs) the architecture is missing. */
	readonly projectFiles?: readonly ProjectFileAddition[];
	readonly includeProjectFiles?: boolean;
	readonly onToggleProjectFiles?: (include: boolean) => void;
}

const blockLabel = (key: string) => key === 'terraform' ? 'terraform block' : key.replace('.', ' ');

/**
 * Saves every Terraform file the canvas changed in one step. Rust merges each file into the file
 * on disk (focused, three-way) and holds the results under one preview token; Apply writes them
 * all, or none if the source changed meanwhile.
 */
export function SaveAllDialog({ open, recovery, fileNames, deferredFileNames = [], busy, preview, error, review, onRefreshPreview, onReviewConflicts, onReviewFile, onApply, onClose, projectFiles = [], includeProjectFiles = false, onToggleProjectFiles }: SaveAllDialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const backdropPress = useRef(false);

	useEffect(() => {
		const element = dialog.current;
		if (!open) {
			if (element?.open) {
				element.close();
			}
			return;
		}
		const previous = document.activeElement as HTMLElement | null;
		backdropPress.current = false;
		if (element && !element.open) {
			element.showModal();
		}
		return () => {
			if (element?.open) {
				element.close();
			}
			previous?.focus();
		};
	}, [open]);

	function outsideDialog(x: number, y: number) {
		const bounds = dialog.current?.getBoundingClientRect();
		return !!bounds && (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom);
	}

	const changed = preview?.files.filter(file => file.changed) ?? [];
	const canvasFileCount = fileNames.length;
	const nothingOnDisk = !!preview && changed.length === 0;
	const findings = preview?.files.reduce((count, file) => count + file.findings.length, 0) ?? 0;

	return (
		<dialog
			ref={dialog}
			className="draft-save-dialog save-all-dialog"
			aria-labelledby="save-all-title"
			onCancel={event => {
				event.preventDefault();
				onClose();
			}}
			onPointerDown={event => {
				backdropPress.current = event.button === 0 && event.target === event.currentTarget && outsideDialog(event.clientX, event.clientY);
			}}
			onPointerUp={event => {
				const dismiss = backdropPress.current && event.target === event.currentTarget && outsideDialog(event.clientX, event.clientY);
				backdropPress.current = false;
				if (dismiss) {
					onClose();
				}
			}}
			onPointerCancel={() => {
				backdropPress.current = false;
			}}
		>
			<header className="draft-save-header">
				<div>
					<h2 id="save-all-title">{recovery ? 'Recover unsaved changes' : 'Save canvas changes'}</h2>
					<p>{nothingOnDisk ? 'These files already match the canvas. Nothing will be written.' : <>{canvasFileCount ? `${canvasFileCount} Terraform file${canvasFileCount === 1 ? '' : 's'} changed on the canvas. ` : ''}Each file is merged into the file on disk; comments and fields the canvas does not show are kept.</>}</p>
				</div>
				<button type="button" className="quiet-button" aria-label="Close save preview" disabled={busy && !!recovery} onClick={onClose}>
					<X size={16} />
				</button>
			</header>
			<div className="draft-save-body">
				{!recovery && projectFiles.length > 0 && onToggleProjectFiles && (
					<section className="save-project-files" aria-label="Missing project files">
						<label>
							<input type="checkbox" checked={includeProjectFiles} disabled={busy} onChange={event => onToggleProjectFiles(event.currentTarget.checked)} />
							<span><strong>Add missing project files</strong> The architecture has no {projectFiles.map(file => file.fileName).join(', ')} yet. These are the standard root module files, so Terraform can init and plan it on its own.</span>
						</label>
						<ul>
							{projectFiles.map(file => (
								<li key={file.fileName}>
									<FilePlus2 size={13} />
									<strong>{file.fileName}</strong>
									<span>{file.purpose} · {file.exists ? 'adds to the existing file' : 'new file'} · <Breakable text={file.blocks.map(blockLabel).join(', ')}/></span>
								</li>
							))}
						</ul>
					</section>
				)}
				{review && (
					<ChangeReviewProvenance
						review={review}
						onRefreshPreview={onRefreshPreview}
						onReviewConflicts={onReviewConflicts}
					/>
				)}
				{deferredFileNames.length > 0 && (
					<div className="draft-save-alert" role="status">
						<TriangleAlert size={15} />
						<div>
							<strong>{deferredFileNames.length} additional {deferredFileNames.length === 1 ? 'file remains' : 'files remain'} for the next Save batch</strong>
							<span>CloudForge previews up to 16 files per guarded batch. Pending after this save: {deferredFileNames.join(', ')}.</span>
						</div>
					</div>
				)}
				{error && (
					<div className="draft-save-alert is-error" role="alert">
						<TriangleAlert size={15} />
						<div>
							<strong>{error.code}</strong>
							<span>{error.message}</span>
						</div>
					</div>
				)}
				{!preview && !error && (busy ? <Loading className="save-all-pending">Merging the changed files…</Loading> : <p className="save-all-pending">No preview yet.</p>)}
				{preview && (
					<>
						<div className="draft-save-metrics">
							<span><ShieldCheck size={14} /> {changed.length} of {preview.files.length} file{preview.files.length === 1 ? '' : 's'} will change</span>
							{findings > 0 && <span><TriangleAlert size={14} /> {findings} {findings === 1 ? 'finding' : 'findings'}</span>}
							<code>rev {preview.sourceRevision.slice(0, 8)}</code>
						</div>
						<ul className="save-all-files" aria-label="Files this save writes">
							{preview.files.map(file => (
								<li key={file.fileName} className={file.changed ? '' : 'is-unchanged'}>
									<div className="save-all-file-head">
										<FileCode2 size={14} />
										<strong>{file.fileName}</strong>
										<span>{!file.changed ? 'no change' : file.created ? 'new file' : `+${file.addedLines} / -${file.removedLines} lines`}</span>
										{recovery ? <details><summary>Review recovered draft</summary>
											<pre>{recovery.find(item => item.fileName === file.fileName)?.contents}</pre>
										</details> : fileNames.includes(file.fileName) && <button type="button" className="quiet-button" disabled={busy} onClick={() => onReviewFile(file.fileName)}>Review</button>}
									</div>
									{file.merge && file.changed && (
										<ul className="draft-save-merge">
											{describeMerge(file.merge).map(line => <li key={line}><Breakable text={line}/></li>)}
										</ul>
									)}
									{file.findings.length > 0 && (
										<ul className="draft-save-findings">
											{file.findings.map((finding, index) => (
												<li key={`${finding.code}-${index}`}>
													<TriangleAlert size={13} />
													<span><strong>{describeSaveFinding(finding.code)}</strong> · <code>{finding.file}{finding.line ? `:${finding.line}` : ''}</code></span>
												</li>
											))}
										</ul>
									)}
								</li>
							))}
						</ul>
					</>
				)}
			</div>
			<footer className="draft-save-footer">
				<button type="button" className="quiet-button" disabled={busy} onClick={onRefreshPreview}>Preview again</button>
				<button type="button" className="quiet-button" disabled={busy && !!recovery} onClick={onClose}>Cancel</button>
				<button type="button" className="primary-button" aria-busy={busy || undefined} disabled={busy || !preview || changed.length === 0 || (review !== undefined && !review.readiness.canSave)} onClick={onApply}>
					<Save size={14} />
					<span>{busy ? 'Saving…' : `Save ${changed.length} file${changed.length === 1 ? '' : 's'}`}</span>
				</button>
			</footer>
		</dialog>
	);
}
