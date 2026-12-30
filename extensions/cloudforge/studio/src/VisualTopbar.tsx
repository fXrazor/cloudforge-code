import { useRef } from 'react';
import type { Architecture, DesignMode } from './model.ts';
import { exportPresentation } from './exportPresentation.ts';
import { Download, PanelLeft, PanelRight, Pencil, Waypoints, Moon, Sun, Undo2, Redo2, Menu, RefreshCw, ShieldCheck, Brain, Save, Maximize2, Minimize2, LayoutTemplate, Rocket, BookOpenText, Play } from 'lucide-react';
import type { HostNotice } from './webviewBridge.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';
import { formatLiveProjectionPillSuffix } from './liveProjectionState.ts';
import { ArchitectureNameField } from './ArchitectureNameField.tsx';
import { architectureProviders } from './fixture.ts';

export interface TopbarHostProps {
	readonly isHosted: boolean;
	readonly sourceRevision?: string;
	readonly status?: 'complete' | 'partial';
	readonly notice?: HostNotice | null;
	readonly liveProjection?: LiveProjectionState;
	readonly isDirty: boolean;
	/** Project files (versions, providers...) Save would add; shows Save even without canvas edits. */
	readonly missingProjectFiles?: number;
	readonly validating: boolean;
	readonly saving: boolean;
	readonly focusMode?: boolean;
	readonly onRefresh: () => void;
	readonly onValidate: () => void;
	readonly assistantOpen?: boolean;
	readonly onAssistant?: () => void;
	readonly onSaveDraft: () => void;
	readonly onToggleFocusMode?: () => void;
	readonly onExportArtifact?: (format: 'svg' | 'png' | 'pptx') => void;
	readonly onExportPortableBundle?: () => void;
	/** Organise files: split a large file into files by purpose. */
	readonly onOrganiseFiles?: () => void;
	/** Picks resources that already exist in the linked cloud account. */
	readonly onImportCloud?: () => void;
	/** Opens the Template Library, where a template's details page offers Add to this architecture. */
	readonly onInsertTemplate?: () => void;
	/** Saves this architecture's Terraform to My Library as a template. */
	readonly onSaveAsTemplate?: () => void;
}

export function VisualTopbar({ mode, onMode, architecture, exported, name, onRename, onTechnical, onExport, onExportBundle, onImportBundle, onImportDrawing, onDatabaseText, onOpenDocument, onToggleLibrary, onToggleInspector, canPresent, onPresent, documentOpen, onDocument, revisions, onUndo, onRedo, canRedo, theme, onTheme, libraryOpen, inspectorOpen, errors, warnings, inputsNeeded, onInputs, onIssues, onDeployPanel, host }: {
 mode: DesignMode; onMode: (mode: DesignMode) => void; architecture: Architecture; /** What pictures and slides show: the saved view that is open. */ exported: Architecture; name: string;
 onRename: (name: string) => Promise<string | undefined>; onTechnical: () => void; onExport: () => void;
 onExportBundle?: () => void; onImportBundle?: (file: File) => void; /** A draw.io file or a database schema, drawn on the canvas. */ onImportDrawing: (file: File) => void; /** Opens the tables of the canvas as text. */ onDatabaseText: () => void; /** An encrypted document from somebody else. */ onOpenDocument: (file: File) => void;
 /** Frames or slides one at a time, full size. */
 canPresent: boolean; onPresent: () => void; documentOpen: boolean; onDocument: () => void;
 onToggleLibrary: () => void; onToggleInspector: () => void; revisions: number;
 onUndo: () => void; onRedo: () => void; canRedo: boolean;
 theme: 'light' | 'dark'; onTheme: () => void;
 libraryOpen:boolean; inspectorOpen:boolean; errors:number; warnings:number; /** Used inputs without a value, which stop a plan. */ inputsNeeded: number; onInputs: () => void; onIssues:(filter?: 'all' | 'error' | 'warning')=>void; onDeployPanel?: () => void;
 host?: TopbarHostProps;
}) {
 const providersPresent = architectureProviders(architecture);
 const providerBadge = providersPresent.length > 1 ? providersPresent.map(provider => provider === 'azure' ? 'Azure' : provider === 'aws' ? 'AWS' : 'GCP').join(' + ') : undefined;
 const bundleInput = useRef<HTMLInputElement>(null); const schemaInput = useRef<HTMLInputElement>(null); const drawingInput = useRef<HTMLInputElement>(null); const documentInput = useRef<HTMLInputElement>(null);
 const closeMenus = (target: Element) => { const menu = target.closest('details'); if (menu) { (menu as HTMLDetailsElement).open = false; } };
 const liveSuffix = host?.liveProjection ? formatLiveProjectionPillSuffix(host.liveProjection) : undefined;
 const liveStatus = host?.liveProjection?.status;
 const revisionLabel = host?.isHosted
  ? (host.sourceRevision ? 'rev ' + host.sourceRevision.slice(0, 8) : 'No architecture open') + (host.sourceRevision && host.isDirty ? ' · Modified' : host.status === 'partial' ? ' · Partial' : '') + (host.sourceRevision && liveSuffix ? ' · ' + liveSuffix : '')
  : 'Sample draft';
 const pillClass = 'shell-preview'
  + (host?.isHosted ? ' is-hosted' : '')
  + (host?.isDirty ? ' is-dirty' : '')
  + (liveStatus === 'live' || liveStatus === 'partial' ? ' is-live' : '')
  + (liveStatus === 'invalid-stale' || liveStatus === 'stale' || liveStatus === 'unavailable' ? ' is-stale' : '');
 const dirtySummaryTitle = host?.liveProjection?.dirtyFiles.length
  ? 'Unsaved buffers: ' + host.liveProjection.dirtyFiles.join(', ')
  : undefined;
 const pillTitle = [host?.notice?.message, dirtySummaryTitle, host?.sourceRevision ? 'Source revision ' + host.sourceRevision : undefined].filter(Boolean).join(' · ') || undefined;
 return <header className="cloudlab-topbar">
  <div className="topbar-island">
  <div className="workspace-brand"><img src="./assets/cloudforge.png" alt="" /><strong>CloudForge</strong><small>Studio</small></div>
  <ArchitectureNameField name={name} onCommit={onRename} />
  {providerBadge && <span className="schema-type" title="This architecture contains resources from multiple providers">{providerBadge}</span>}
  <span className="shell-count">{architecture.resources.length} in design</span>
  <span className={pillClass} title={pillTitle}>{revisionLabel}</span>
  <div className="shell-diagnostics" aria-label={host?.isHosted ? 'Checks and validation' : 'Local checks'}>{(!!errors||!inputsNeeded)&&<button className={errors?'has-errors':'checks-clear'} onClick={() => onIssues(errors ? 'error' : 'all')} title={host?.isHosted ? 'Review errors from validation and local checks' : 'Review local errors; Terraform validation has not run'}>{errors?errors+(errors===1?' error':' errors'):(host?.isHosted ? 'No errors' : 'No local errors')}</button>}{!!inputsNeeded&&<button className="has-warnings" onClick={onInputs} title="A plan stops until these inputs have a value. Open Variables to set them">{inputsNeeded} {inputsNeeded===1?'input needs':'inputs need'} a value</button>}{!!warnings&&<button className="has-warnings" onClick={() => onIssues('warning')} title="Review warnings separately from errors">{warnings} {warnings===1?'warning':'warnings'}</button>}</div>
  </div>
  <div className="shell-actions">
   {host?.isHosted && <button aria-label="Refresh from workspace" title="Refresh from workspace" onClick={host.onRefresh}><RefreshCw size={15} /></button>}
   {host?.isHosted && <button aria-label="Validate architecture" title={host.sourceRevision ? 'Validate architecture with CloudForge service' : 'Open an architecture in CloudForge Project to validate'} aria-busy={host.validating || undefined} disabled={host.validating || !host.sourceRevision} onClick={host.onValidate}><ShieldCheck size={15} /></button>}
   {host?.isHosted && host.sourceRevision && (host.isDirty || !!host.missingProjectFiles) && <button className="shell-save-button" aria-label="Preview and save Terraform draft" title={host.isDirty ? 'Preview and save Terraform draft' : 'Add the missing project files (versions, providers, variables, outputs)'} aria-busy={host.saving || undefined} disabled={host.saving} onClick={host.onSaveDraft}><Save size={16} /></button>}
   {host?.onAssistant && host.sourceRevision && <button className="sa-trigger" aria-label="Toggle Studio AI" title="Studio AI · Ask or design" aria-pressed={!!host.assistantOpen} onClick={host.onAssistant}><Brain size={17}/></button>}
   {host?.isHosted && host.onToggleFocusMode && <button className={host.focusMode ? 'shell-focus-button is-active' : 'shell-focus-button'} aria-label={host.focusMode ? 'Exit Canvas Focus Mode' : 'Focus Canvas (Full Screen)'} title={host.focusMode ? 'Exit Canvas Focus Mode (Ctrl+Alt+F)' : 'Focus Canvas — full-screen workspace (Ctrl+Alt+F)'} aria-pressed={!!host.focusMode} onClick={host.onToggleFocusMode}>{host.focusMode ? <><Minimize2 size={14} /><span>Exit Focus</span></> : <Maximize2 size={15} />}</button>}
   {host?.isHosted && onDeployPanel && <button aria-label="Deploy" title="Deploy: preview plan, deploy or destroy" onClick={onDeployPanel}><Rocket size={15} /></button>}
   <button className="topbar-history" aria-label="Undo" disabled={!revisions} onClick={onUndo}><Undo2 /></button>
   <button className="topbar-history" aria-label="Redo" disabled={!canRedo} onClick={onRedo}><Redo2 /></button>
   {host?.isHosted && host.sourceRevision && host.onInsertTemplate && <button aria-label="Insert template" title="Insert a template into this architecture: pick one in the Template Library, then Add to this architecture" onClick={host.onInsertTemplate}><LayoutTemplate size={15} /></button>}
   <button aria-label="Toggle resource library" title={libraryOpen?'Hide resource library':'Show resource library'} aria-controls="resource-library" aria-expanded={libraryOpen} aria-pressed={libraryOpen} onClick={onToggleLibrary}><PanelLeft /></button>
   <button aria-label="Toggle resource inspector" title={inspectorOpen?'Hide resource inspector':'Show resource inspector'} aria-controls="resource-inspector" aria-expanded={inspectorOpen} aria-pressed={inspectorOpen} onClick={onToggleInspector}><PanelRight /></button>
   <div className="shell-modes" role="group" aria-label="Infrastructure design mode">
    <button aria-label="Architecture" title="Architecture Design View" aria-pressed={mode === 'visual'} onClick={() => onMode('visual')}><Pencil /></button>
    <button aria-label="Configuration" title="Infrastructure Configuration View" aria-pressed={mode === 'technical'} onClick={onTechnical}><Waypoints /></button>
    <button aria-label="Document" title="Document view: this design as a document" aria-pressed={documentOpen} onClick={onDocument}><BookOpenText /></button>
   </div>
   {canPresent && <button aria-label="Present" title="Present: slides or frames one at a time" onClick={onPresent}><Play /></button>}
   <button aria-label="Toggle light or dark theme" onClick={onTheme}>{theme === 'dark' ? <Sun /> : <Moon />}</button>
   <details className="shell-export"><summary aria-label="Export architecture"><Download /><span>Export</span></summary><div>
    {host?.isHosted && host.sourceRevision && host.onExportPortableBundle && <button title="Export a secret-free portable Terraform/OpenTofu ZIP archive, CloudForge Project ZIP, or folder via the CloudForge service" onClick={event => { closeMenus(event.currentTarget); host.onExportPortableBundle?.(); }}>Portable Terraform export…</button>}
    {onExportBundle && <button title="Terraform, canvas layout, drawings, variables and diagram in one portable .zip" onClick={event => { closeMenus(event.currentTarget); onExportBundle(); }}>Project bundle (.zip)</button>}
    {onImportBundle && <button title="Open a CloudForge project bundle (.cloudforge.zip)" onClick={event => { closeMenus(event.currentTarget); bundleInput.current?.click(); }}>Import project bundle…</button>}
    {host?.onImportCloud && <button title="Choose resources that already exist in your Azure, AWS or Google Cloud account; CloudForge writes their Terraform" onClick={event => { closeMenus(event.currentTarget); host.onImportCloud?.(); }}>Import from the cloud…</button>}
    <button title="Draw a .drawio file on the canvas as shapes and lines you can edit" onClick={event => { closeMenus(event.currentTarget); drawingInput.current?.click(); }}>Import draw.io…</button>
    <button title="Draw the tables of a .sql, .dbml or Mermaid file as a database diagram you can edit" onClick={event => { closeMenus(event.currentTarget); schemaInput.current?.click(); }}>Import SQL or DBML…</button>
    <button title="The database diagram as SQL, DBML or Mermaid, to copy, change or save" onClick={event => { closeMenus(event.currentTarget); onDatabaseText(); }}>Database as SQL or DBML…</button>
    <button title="Open an encrypted document that somebody sent you, and add its pages to this design" onClick={event => { closeMenus(event.currentTarget); documentInput.current?.click(); }}>Open encrypted document…</button>
    {host?.onOrganiseFiles && <button title="Split a large .tf file into files by purpose (network.tf, compute.tf…), keeping comments" onClick={event => { closeMenus(event.currentTarget); host.onOrganiseFiles?.(); }}>Organise Terraform files…</button>}
    {host?.isHosted && host.sourceRevision && host.onSaveAsTemplate && <button title="Save this architecture's Terraform to My Library as a reusable template. Account ids, credentials and state settings are left out." onClick={event => { closeMenus(event.currentTarget); host.onSaveAsTemplate?.(); }}>Save as template…</button>}
    {(onExportBundle || onImportBundle || host?.onOrganiseFiles || (host?.isHosted && host.sourceRevision && (host.onExportPortableBundle || host.onSaveAsTemplate))) && <hr aria-hidden="true" />}
    <button onClick={onExport}>Graph JSON</button>
    <button onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('svg'); } else { void exportPresentation(exported, 'svg'); } }}>SVG image</button>
    <button onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('png'); } else { void exportPresentation(exported, 'png'); } }}>PNG image</button>
    <button title="Each presentation slide on the canvas becomes a PowerPoint slide you can edit; without slides, the whole design goes on one" onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('pptx'); } else { void exportPresentation(exported, 'pptx'); } }}>PowerPoint (.pptx)</button>
    <button onClick={() => { void exportPresentation(exported, 'pdf'); }}>Print / Save PDF</button>
   </div></details>
  </div>
  <details className="shell-compact-menu" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary aria-label="Workspace actions"><Menu size={18}/></summary><div onClick={event => { const menu = event.currentTarget.parentElement as HTMLDetailsElement; menu.open = false; menu.querySelector('summary')?.focus(); }}>
   {host?.isHosted && <button onClick={host.onRefresh}>Refresh from workspace</button>}
   {host?.isHosted && <button disabled={host.validating || !host.sourceRevision} onClick={host.onValidate}>Validate architecture</button>}
   {host?.isHosted && host.sourceRevision && (host.isDirty || !!host.missingProjectFiles) && <button disabled={host.saving} onClick={host.onSaveDraft}>Preview and save Terraform draft</button>}
   {host?.onImportCloud && <button onClick={host.onImportCloud}>Import from the cloud…</button>}
   {host?.onOrganiseFiles && <button onClick={host.onOrganiseFiles}>Organise Terraform files…</button>}
   {host?.isHosted && host.onToggleFocusMode && <button aria-pressed={!!host.focusMode} onClick={host.onToggleFocusMode}>{host.focusMode ? 'Exit Canvas Focus Mode' : 'Focus Canvas (Full Screen)'}</button>}
   <button disabled={!revisions} onClick={onUndo}>Undo</button><button disabled={!canRedo} onClick={onRedo}>Redo</button>
   <button aria-expanded={libraryOpen} onClick={onToggleLibrary}>{libraryOpen?'Hide':'Show'} resource library</button><button aria-expanded={inspectorOpen} onClick={onToggleInspector}>{inspectorOpen?'Hide':'Show'} resource inspector</button><button onClick={() => onIssues('all')}>Local checks · {errors} errors · {warnings} warnings</button>
   <button onClick={() => onMode('visual')}>Architecture view</button><button onClick={onTechnical}>Configuration view</button><button aria-pressed={documentOpen} onClick={onDocument}>Document view</button>{canPresent && <button onClick={onPresent}>Present</button>}
   <button onClick={onTheme}>Switch to {theme === 'dark' ? 'light' : 'dark'} theme</button>
   {host?.isHosted && host.sourceRevision && host.onExportPortableBundle && <button onClick={host.onExportPortableBundle}>Export portable Terraform bundle…</button>}
   {onExportBundle && <button onClick={onExportBundle}>Export project bundle (.zip)</button>}{onImportBundle && <button onClick={() => bundleInput.current?.click()}>Import project bundle…</button>}
   <button onClick={() => drawingInput.current?.click()}>Import draw.io…</button><button onClick={() => schemaInput.current?.click()}>Import SQL or DBML…</button><button onClick={onDatabaseText}>Database as SQL or DBML…</button><button onClick={() => documentInput.current?.click()}>Open encrypted document…</button>
   <button onClick={onExport}>Export graph JSON</button><button onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('svg'); } else { void exportPresentation(exported, 'svg'); } }}>Export SVG</button>
   <button onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('png'); } else { void exportPresentation(exported, 'png'); } }}>Export PNG</button><button title="Each presentation slide on the canvas becomes a PowerPoint slide you can edit; without slides, the whole design goes on one" onClick={() => { if (host?.onExportArtifact) { host.onExportArtifact('pptx'); } else { void exportPresentation(exported, 'pptx'); } }}>Export PowerPoint</button><button onClick={() => { void exportPresentation(exported, 'pdf'); }}>Print / Save PDF</button>
  </div></details>
  <input ref={documentInput} type="file" accept=".html,.htm,text/html" hidden aria-hidden="true" tabIndex={-1} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { onOpenDocument(file); } }} />
  <input ref={schemaInput} type="file" accept=".sql,.dbml,.mmd,.mermaid" hidden aria-hidden="true" tabIndex={-1} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { onImportDrawing(file); } }} />
  <input ref={drawingInput} type="file" accept=".drawio,.dio,.xml,.svg" hidden aria-hidden="true" tabIndex={-1} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { onImportDrawing(file); } }} />
  {onImportBundle && <input ref={bundleInput} type="file" accept=".zip,application/zip" hidden aria-hidden="true" tabIndex={-1} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { onImportBundle(file); } }} />}
 </header>;
}
