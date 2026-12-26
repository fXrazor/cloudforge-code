/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from 'react';
import { TriangleAlert, X } from 'lucide-react';
import { formatConflictValue, type SourceFieldConflict } from './sourceConflicts.ts';

export interface SourceConflictDialogProps {
	readonly open: boolean;
	readonly conflicts: readonly SourceFieldConflict[];
	readonly onKeepStudio: (conflictId: string) => void;
	readonly onUseSource: (conflict: SourceFieldConflict) => void;
	readonly onKeepAllStudio: () => void;
	readonly onUseAllSource: () => void;
	readonly onClose: () => void;
}

/**
 * Accessible native dialog for resolving same-field conflicts between unsaved Studio edits
 * and incoming Terraform source changes. Never writes to disk; "Use Source" creates one
 * undoable semantic edit in Studio history, while "Keep Studio" retains the canvas value.
 */
export function SourceConflictDialog({
	open,
	conflicts,
	onKeepStudio,
	onUseSource,
	onKeepAllStudio,
	onUseAllSource,
	onClose,
}: SourceConflictDialogProps) {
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

	return (
		<dialog
			ref={dialog}
			className="draft-save-dialog source-conflict-dialog"
			aria-labelledby="source-conflict-title"
			aria-describedby="source-conflict-description"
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
				<div className="draft-save-title-row">
					<TriangleAlert size={18} />
					<div>
						<h2 id="source-conflict-title">
							{conflicts.length === 1 ? '1 source conflict to review' : `${conflicts.length} source conflicts to review`}
						</h2>
						<p id="source-conflict-description">
							You and the Terraform files changed the same thing. Your version stays on the canvas until you choose.
						</p>
					</div>
				</div>
				<button type="button" className="workspace-close" aria-label="Close source conflicts dialog" onClick={onClose}>
					<X size={18} />
				</button>
			</header>
			<div className="source-conflict-body">
				{conflicts.length === 0 ? (
					<p className="field-help">All source conflicts have been resolved.</p>
				) : (
					<ul className="source-conflict-list">
						{conflicts.map(conflict => (
							<li key={conflict.id} className="source-conflict-item">
								<div className="source-conflict-item-head">
									<div>
										<strong>{conflict.resourceLabel}</strong>
										<span className="source-conflict-meta">
											<code>{conflict.resourceType}</code>{conflict.scope !== 'deleted' && <> · <code>{conflict.fieldPath}</code></>}
											{conflict.sourceRevision ? ` · rev ${conflict.sourceRevision.slice(0, 8)}` : ''}
										</span>
									</div>
									<div className="source-conflict-item-actions">
										<button type="button" className={conflict.scope === 'deleted' ? 'primary-button' : 'quiet-button'} onClick={() => onKeepStudio(conflict.id)}>
											{conflict.scope === 'deleted' ? 'Keep it' : 'Keep Studio'}
										</button>
										<button type="button" className={conflict.scope === 'deleted' ? 'quiet-button' : 'primary-button'} onClick={() => onUseSource(conflict)}>
											{conflict.scope === 'deleted' ? 'Delete it' : 'Use Source'}
										</button>
									</div>
								</div>
								{conflict.scope === 'deleted' ? <p className="field-help">You changed this on the canvas, and it was deleted in the files. Keep it, and your next save writes it again.</p> : <div className="source-conflict-values">
									<div className="source-conflict-value">
										<span>Studio draft (currently on canvas)</span>
										<code>{formatConflictValue(conflict.studioValue, conflict.sensitive)}</code>
									</div>
									<div className="source-conflict-value">
										<span>Terraform source</span>
										<code>{formatConflictValue(conflict.sourceValue, conflict.sensitive)}</code>
									</div>
								</div>}
							</li>
						))}
					</ul>
				)}
			</div>
			<footer className="draft-save-footer source-conflict-footer">
				<p className="field-help">Nothing is written to the files until you save. Undo takes back what you take from the files.</p>
				<div className="source-conflict-footer-actions">
					<button type="button" className="quiet-button" onClick={onClose}>
						Decide later
					</button>
					{conflicts.length > 1 && (
						<>
							<button type="button" className="quiet-button" onClick={onKeepAllStudio}>
								Keep all Studio
							</button>
							<button type="button" className="primary-button" onClick={onUseAllSource}>
								Use all Source
							</button>
						</>
					)}
				</div>
			</footer>
		</dialog>
	);
}
