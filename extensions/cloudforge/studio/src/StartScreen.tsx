/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import { FileInput, FolderOpen, FolderPlus, LayoutGrid, PenLine, Plus, RotateCcw, Trash2, Workflow } from 'lucide-react';
import { sketchAge, sketchContents } from './quickSketch.ts';
import type { HostSketchSummary, HostStartAction, HostStartContext } from './webviewBridge.ts';

export interface StartScreenSketches {
	readonly recent: readonly HostSketchSummary[];
	readonly deleted: readonly HostSketchSummary[];
	open(id: string): void;
	remove(id: string): void;
	restore(id: string): void;
}

/**
 * Shown over the canvas inside CloudForge when no architecture is open. Two ways in: a quick sketch
 * (always blank, no name, no folder) or a project set up on one page. Saved sketches are listed.
 */
export function StartScreen({ context, sketches, onAction, onQuickSketch, onNewProject }: {
	context: HostStartContext;
	sketches: StartScreenSketches;
	onAction: (action: HostStartAction, architectureId?: string) => void;
	onQuickSketch: () => void;
	onNewProject: () => void;
}) {
	const architectures = Array.isArray(context.architectures) ? context.architectures.slice(0, 8) : [];
	const recent = <RecentSketches sketches={sketches} />;
	if (!context.projectOpen) {
		return <section className="start-screen" aria-labelledby="start-screen-title">
			<div className="start-card">
				<h2 id="start-screen-title">Start designing your infrastructure</h2>
				<p>Sketch an idea in seconds, or set up a project that keeps your design as Terraform files.</p>
				<div className="start-choices">
					<button className="start-choice" onClick={onQuickSketch}>
						<PenLine size={18} aria-hidden="true" />
						<span><strong>Quick sketch</strong><small>A new blank canvas, no name or folder. Save it to keep it, or make it a project.</small></span>
					</button>
					<button className="start-choice is-primary" onClick={onNewProject}>
						<FolderPlus size={18} aria-hidden="true" />
						<span><strong>New project</strong><small>Pick a name and where it lives. Your design is saved as Terraform files you can open, edit and share.</small></span>
					</button>
				</div>
				<div className="start-actions">
					<button onClick={() => onAction('openProject')}><FolderOpen size={16} />Open project folder</button>
					<button onClick={() => onAction('openSketch')}><FileInput size={16} />Open sketch file</button>
				</div>
				{recent}
			</div>
		</section>;
	}
	return <section className="start-screen" aria-labelledby="start-screen-title">
		<div className="start-card">
			<h2 id="start-screen-title">{context.projectName ? context.projectName : 'Your project'}</h2>
			<p>{architectures.length ? 'Open an architecture, or start a new one.' : 'This project has no architectures yet. Start with a blank canvas.'}</p>
			<div className="start-actions">
				<button className="primary-button" onClick={() => onAction('createArchitecture')}><Plus size={16} />New blank architecture</button>
				<button onClick={onQuickSketch}><PenLine size={16} />Quick sketch</button>
				<button onClick={() => onAction('openSketch')}><FileInput size={16} />Open sketch file</button>
			</div>
			{architectures.length > 0 && <ul className="start-architectures" aria-label="Architectures in this project">
				{architectures.map(item => <li key={item.architectureId}>
					<button onClick={() => onAction('openArchitecture', item.architectureId)}><Workflow size={15} /><span>{item.name}</span></button>
				</li>)}
			</ul>}
			{context.moreArchitectures > 0 && <button className="start-more" onClick={() => onAction('switchArchitecture')}><LayoutGrid size={15} />All architectures ({architectures.length + context.moreArchitectures})</button>}
			{recent}
			<p className="start-hint">A sketch saved here becomes a new architecture in this project.</p>
		</div>
	</section>;
}

function RecentSketches({ sketches }: { sketches: StartScreenSketches }) {
	const [showDeleted, setShowDeleted] = useState(false);
	const now = Date.now();
	if (!sketches.recent.length && !sketches.deleted.length) {
		return null;
	}
	return <section className="start-sketches" aria-labelledby="start-sketches-title">
		<header>
			<h3 id="start-sketches-title">Recent sketches</h3>
			{sketches.deleted.length > 0 && <button className="start-link" aria-expanded={showDeleted} onClick={() => setShowDeleted(value => !value)}>{showDeleted ? 'Hide deleted' : `Deleted (${sketches.deleted.length})`}</button>}
		</header>
		{sketches.recent.length > 0 ? <ul className="start-architectures" aria-label="Recent sketches">
			{sketches.recent.slice(0, 8).map(sketch => <li key={sketch.id} className="start-sketch">
				<button onClick={() => sketches.open(sketch.id)} title={sketch.file ?? `Open ${sketch.name}`}>
					<PenLine size={15} aria-hidden="true" />
					<span className="start-sketch-text">
						<span>{sketch.name}</span>
						<small>{sketchAge(sketch.updatedAt, now)} · {sketchContents(sketch)}{sketch.movedTo ? ` · in ${sketch.movedTo}` : ''}</small>
					</span>
				</button>
				<button className="start-sketch-remove" aria-label={`Delete ${sketch.name}`} title={sketch.file ? 'Remove from this list (the file stays where it is)' : 'Delete (kept in Deleted for 30 days)'} onClick={() => sketches.remove(sketch.id)}><Trash2 size={14} /></button>
			</li>)}
		</ul> : <p className="start-empty">No sketches yet.</p>}
		{showDeleted && <ul className="start-architectures" aria-label="Deleted sketches">
			{sketches.deleted.map(sketch => <li key={sketch.id} className="start-sketch is-deleted">
				<span className="start-sketch-text">
					<span>{sketch.name}</span>
					<small>{sketch.draft ? 'Closed without saving' : 'Deleted'} {sketchAge(sketch.deletedAt ?? sketch.updatedAt, now)} · removed after 30 days</small>
				</span>
				<button className="start-sketch-remove" aria-label={`Restore ${sketch.name}`} title="Restore" onClick={() => sketches.restore(sketch.id)}><RotateCcw size={14} /></button>
			</li>)}
		</ul>}
	</section>;
}
