/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Loading } from './Loading.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, FolderTree, ShieldCheck, TriangleAlert, Wand2, X } from 'lucide-react';
import type { HostDraftSaveError, HostSaveAllPreview } from './webviewBridge.ts';
import { organiseTargets, proposeSplit, purposeLabel, type OrganiseBlock } from './projectFiles.ts';

export interface OrganiseFilesDialogProps {
	readonly open: boolean;
	readonly blocks: readonly OrganiseBlock[];
	/** The file to start with: the one the advisory names, else the largest. */
	readonly initialFile?: string;
	/** Unsaved canvas edits: the files must match the canvas before blocks move. */
	readonly dirty: boolean;
	/** A save check is in flight. An empty result clears `dirty` when the files already match. */
	readonly checking?: boolean;
	readonly busy: boolean;
	readonly preview: HostSaveAllPreview | null;
	readonly error: HostDraftSaveError | null;
	readonly onPreview: (moves: readonly { readonly address: string; readonly toFile: string }[]) => void;
	readonly onDiscardPreview: () => void;
	readonly onApply: () => void;
	readonly onClose: () => void;
}

const order = ['network', 'compute', 'data', 'application', 'security', 'identity', 'monitoring', 'scope', 'unknown'] as const;

/**
 * Organise files: choose a file for each block of a large file, preview the result, then move the
 * blocks. Rust moves each block's own text (comments included); addresses do not change, so
 * Terraform state is unaffected.
 */
export function OrganiseFilesDialog({ open, blocks, initialFile, dirty, checking = false, busy, preview, error, onPreview, onDiscardPreview, onApply, onClose }: OrganiseFilesDialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const files = useMemo(() => {
		const counts = new Map<string, number>();
		for (const block of blocks) { counts.set(block.file, (counts.get(block.file) ?? 0) + 1); }
		return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	}, [blocks]);
	const [fileName, setFileName] = useState('');
	const [plan, setPlan] = useState<Map<string, string>>(new Map());
	const targets = useMemo(() => organiseTargets(blocks), [blocks]);

	useEffect(() => {
		const element = dialog.current;
		if (!open) {
			if (element?.open) { element.close(); }
			return;
		}
		const start = initialFile && files.some(([name]) => name === initialFile) ? initialFile : files[0]?.[0] ?? '';
		setFileName(start);
		setPlan(proposeSplit(blocks, start));
		const previous = document.activeElement as HTMLElement | null;
		if (element && !element.open) { element.showModal(); }
		return () => {
			if (element?.open) { element.close(); }
			previous?.focus();
		};
		// Re-seed only when the dialog opens; edits while open keep the user's choices.
	}, [open]);

	const inFile = blocks.filter(block => block.file === fileName);
	const moves = inFile.map(block => ({ address: block.address, toFile: plan.get(block.address) ?? fileName })).filter(move => move.toFile !== fileName);
	const byTarget = new Map<string, number>();
	for (const move of moves) { byTarget.set(move.toFile, (byTarget.get(move.toFile) ?? 0) + 1); }
	const groups = order.map(purpose => ({ purpose, blocks: inFile.filter(block => block.purpose === purpose) })).filter(group => group.blocks.length);

	const choose = (address: string, target: string) => {
		setPlan(current => new Map(current).set(address, target));
		onDiscardPreview();
	};
	const pickFile = (name: string) => {
		setFileName(name);
		setPlan(proposeSplit(blocks, name));
		onDiscardPreview();
	};

	return (
		<dialog ref={dialog} className="draft-save-dialog organise-files-dialog" aria-labelledby="organise-files-title" onCancel={event => { event.preventDefault(); onClose(); }}>
			<header className="draft-save-header">
				<div>
					<h2 id="organise-files-title">Organise Terraform files</h2>
					<p>Terraform reads every .tf file in the folder as one configuration, so splitting a file changes nothing in your infrastructure or state. The style guides suggest keeping resources in main.tf until it is hard to review, then grouping them by purpose (network.tf, compute.tf…), never one file per resource.</p>
				</div>
				<button type="button" className="quiet-button" aria-label="Close organise files" onClick={onClose}><X size={16} /></button>
			</header>
			<div className="draft-save-body">
				{dirty && (
					<div className="draft-save-alert" role="status">
						<TriangleAlert size={15} />
						<div><strong>{checking ? <Loading>Checking the files…</Loading> : 'Save first'}</strong><span>{checking ? 'CloudForge is checking whether these files already match the canvas.' : 'The canvas has unsaved changes. Save or undo them so the files match the canvas, then organise.'}</span></div>
					</div>
				)}
				{error && (
					<div className="draft-save-alert is-error" role="alert">
						<TriangleAlert size={15} />
						<div><strong>{error.code}</strong><span>{error.message}</span></div>
					</div>
				)}
				<div className="organise-toolbar">
					<label>Split
						<select value={fileName} disabled={busy} onChange={event => pickFile(event.currentTarget.value)}>
							{files.map(([name, count]) => <option key={name} value={name}>{name} ({count} block{count === 1 ? '' : 's'})</option>)}
						</select>
					</label>
					<button type="button" className="quiet-button" disabled={busy} onClick={() => { setPlan(proposeSplit(blocks, fileName)); onDiscardPreview(); }}><Wand2 size={13} /><span>Suggest by purpose</span></button>
					<button type="button" className="quiet-button" disabled={busy} onClick={() => { setPlan(new Map(inFile.map(block => [block.address, fileName]))); onDiscardPreview(); }}><span>Keep all in {fileName}</span></button>
				</div>
				<p className="organise-summary" aria-live="polite">
					{moves.length
						? <>Moves {moves.length} block{moves.length === 1 ? '' : 's'}: {[...byTarget].map(([target, count]) => `${target} (${count})`).join(', ')}. The rest stay in {fileName}.</>
						: <>Nothing moves yet. Choose a file for the blocks you want out of {fileName}.</>}
				</p>
				<div className="organise-groups">
					{groups.map(group => (
						<section key={group.purpose} aria-label={purposeLabel[group.purpose]}>
							<h3>{purposeLabel[group.purpose]} <span>{group.blocks.length}</span></h3>
							<ul>
								{group.blocks.map(block => (
									<li key={block.address}>
										<div><strong>{block.label}</strong><code>{block.address}</code></div>
										<select aria-label={'File for ' + block.address} value={plan.get(block.address) ?? fileName} disabled={busy} onChange={event => choose(block.address, event.currentTarget.value)}>
											{targets.map(target => <option key={target} value={target}>{target}{target === fileName ? ' (stay)' : files.some(([name]) => name === target) ? '' : ' (new)'}</option>)}
										</select>
									</li>
								))}
							</ul>
						</section>
					))}
				</div>
				{preview && (
					<>
						<div className="draft-save-metrics">
							<span><ShieldCheck size={14} /> {preview.files.length} file{preview.files.length === 1 ? '' : 's'} will change</span>
							<code>rev {preview.sourceRevision.slice(0, 8)}</code>
						</div>
						<ul className="save-all-files" aria-label="Files this move writes">
							{preview.files.map(file => (
								<li key={file.fileName}>
									<div className="save-all-file-head">
										<FileCode2 size={14} />
										<strong>{file.fileName}</strong>
										<span>{file.created ? 'new file' : ''}{file.created ? ' · ' : ''}+{file.addedLines} / -{file.removedLines} lines</span>
									</div>
								</li>
							))}
						</ul>
					</>
				)}
			</div>
			<footer className="draft-save-footer">
				<button type="button" className="quiet-button" onClick={onClose}>Cancel</button>
				{preview
					? <button type="button" className="primary-button" aria-busy={busy || undefined} disabled={busy || dirty} onClick={onApply}><FolderTree size={14} /><span>{busy ? 'Moving…' : `Move ${preview.moved?.length ?? moves.length} block${(preview.moved?.length ?? moves.length) === 1 ? '' : 's'}`}</span></button>
					: <button type="button" className="primary-button" aria-busy={busy || undefined} disabled={busy || dirty || !moves.length} onClick={() => onPreview(moves)}><span>{busy ? 'Previewing…' : 'Preview'}</span></button>}
			</footer>
		</dialog>
	);
}
