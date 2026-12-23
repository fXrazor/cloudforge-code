/*---------------------------------------------------------------------------------------------
 *  Restore Center revision graph editor: markup, styles and the webview script.
 *  Layout follows GitLens/GitKraken: graph lane + revision rows in the middle, the revision
 *  inspector on the right. Rows are virtualised, so long histories stay smooth. All text from
 *  the service is inserted with textContent, never as HTML.
 *--------------------------------------------------------------------------------------------*/

export function buildRestoreCenterHtml(nonce: string, cspSource: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Restore Center</title>
<style nonce="${nonce}">${STYLES}</style>
</head>
<body>
<div class="shell">
	<header class="toolbar" role="toolbar" aria-label="Restore Center">
		<label class="arch">
			<span class="sr">Architecture</span>
			<select id="architecture" aria-label="Architecture"></select>
		</label>
		<div class="search">
			<input id="query" type="search" placeholder="Search history ( / )" title="Search revisions, files and resources" aria-label="Search revisions">
		</div>
		<div class="chips" id="filters" role="group" aria-label="Show changes to">
			<button type="button" class="chip" data-subsystem="canvas" aria-pressed="false">Canvas</button>
			<button type="button" class="chip" data-subsystem="resource" aria-pressed="false">Resource</button>
			<button type="button" class="chip" data-subsystem="code" aria-pressed="false">Code</button>
			<button type="button" class="chip" data-subsystem="files" aria-pressed="false">Files</button>
			<button type="button" class="chip" data-toggle="snapshots" aria-pressed="false" title="Only named snapshots and checkpoints">Snapshots</button>
			<button type="button" class="chip" data-toggle="layout" aria-pressed="false" title="Hide revisions that only moved things on the canvas">Hide layout-only</button>
		</div>
		<span class="spacer"></span>
		<span class="save-state" id="saveState" role="status" aria-live="polite"></span>
		<span class="divider" aria-hidden="true"></span>
		<button type="button" class="action secondary" id="howto" aria-expanded="false" aria-controls="guide" title="Step-by-step: how a restore works and what it never touches">How restore works</button>
		<button type="button" class="action secondary" id="show-deleted" title="Architectures you deleted are kept on the project dashboard. The Restore Center brings back earlier versions of one that is still here.">Deleted architectures</button>
		<button type="button" class="icon" id="verify" title="Check history: test every stored copy and repair what can be repaired. Changes no project file." aria-label="Check history"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1 2 3.5V8c0 3.3 2.6 6.2 6 7 3.4-.8 6-3.7 6-7V3.5L8 1Zm-1 10.4L4.3 8.7l1-1L7 9.4l3.7-3.7 1 1L7 11.4Z"/></svg></button>
		<button type="button" class="action" id="snapshot" title="Name the current state so you can come back to it">Create snapshot</button>
		<button type="button" class="icon" id="refresh" title="Refresh" aria-label="Refresh"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M13.45 5.17A6 6 0 1 0 14 8h-1.2a4.8 4.8 0 1 1-.6-2.33L10.5 7.4H14.5V3.4z"/></svg></button>
	</header>
	<div class="banner" id="banner" hidden></div>
	<div class="pick-hint" id="pickHint" role="status" hidden><span>Pick the revision to compare with. Esc cancels.</span><button type="button" class="action secondary" id="pickCancel">Cancel</button></div>
	<section class="guide" id="guide" hidden aria-labelledby="guideTitle">
		<h2 id="guideTitle">How restore works</h2>
		<ol>
			<li><b>Pick a change</b> in the graph. Each row is one save, snapshot or restore, and holds your whole design as it was <b>right after</b> that change. So the row that says “Deleted 2 resources” is the design with them already gone. The inspector on the right shows the files, code lines, resources and canvas layout it changed. Click a file to see the change in the diff editor, or <b>Open</b> to read the file as it was.</li>
			<li><b>Choose where to go.</b> <b>Go to before this change</b> undoes it and everything after it. <b>Go to just after this change</b> keeps it and undoes only what came later. If the change deleted something, <b>Bring back what was deleted</b> puts only that back and keeps every other edit. For the first two, choose what to bring back: <b>Everything</b> (code, files and canvas), <b>Code only</b>, <b>Chosen files</b>, or <b>Canvas only</b> (layout and board, no Terraform change).</li>
			<li><b>Read the plan.</b> It lists every file that will be added, replaced or removed, with line counts. Click any file to preview the file now against the file after the restore. Nothing has changed yet.</li>
			<li><b>Click Restore now.</b> CloudForge first saves your current files as a checkpoint, then writes the files, then checks them and records a new <b>Restore</b> revision at the top of the graph.</li>
			<li><b>Changed your mind?</b> Select that Restore revision and click <b>Undo this restore</b>, or restore the checkpoint just below it. The old revisions are never deleted by a restore.</li>
		</ol>
		<p class="guide-rules"><b>What a restore never does:</b> run Terraform, change anything deployed in the cloud, touch Terraform state, credentials or other architectures. <b>Before you restore:</b> save or discard unsaved canvas and editor changes; a restore will not overwrite unsaved work. If CloudForge closes during a restore, it offers to roll back or finish when you reopen the architecture.</p>
		<p class="guide-rules"><b>Graph and search:</b> dashed arrows point from a restore to its source revision. Type <kbd>/</kbd> to search revisions, files and resources. Shift+click a second revision to compare two. Click an activity day to jump to it. Arrow keys, Page Up/Down, Home and End move through revisions.</p>
	</section>
	<main class="main">
		<section class="graph" aria-label="Revision graph">
			<div class="minimap-wrap" id="minimapWrap" hidden>
				<span class="minimap-label">Activity</span>
				<span class="minimap-range" id="minimapFrom"></span>
				<div class="minimap" id="minimap" role="group" aria-label="Revisions per day. Click a day to jump to it."></div>
				<span class="minimap-range" id="minimapTo"></span>
			</div>
			<div class="graph-head" aria-hidden="true"><span class="h-lane">Graph</span><span class="h-refs">Tags</span><span class="h-label">Revision</span><span class="h-author">By</span><span class="h-changes" title="Lines added and removed">Lines</span><span class="h-time">When</span><span class="h-id">Id</span></div>
			<div class="viewport" id="viewport" tabindex="0" role="listbox" aria-label="Revisions, newest first" aria-activedescendant="">
				<div class="spacer-rows" id="spacer"></div>
				<svg class="lanes" id="lanes" aria-hidden="true"></svg>
				<div class="rows" id="rows"></div>
				<button type="button" class="more" id="more" hidden>Load older revisions</button>
			</div>
			<div class="empty" id="empty" hidden></div>
		</section>
		<div class="splitter" id="splitter" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Resize inspector"></div>
		<aside class="inspector" id="inspector" aria-label="Revision inspector">
			<div class="inspect-empty">Select a revision to see what it changed.</div>
		</aside>
	</main>
</div>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`;
}

const STYLES = `
:root { --row: 24px; --inspector: 380px; --cols: var(--graph-width, 34px) minmax(32px, 150px) minmax(50px, 1fr) minmax(34px, 130px) 44px minmax(44px, 78px) minmax(44px, 70px);
	/* GitLens lane palette (lane 1 for the revision chain, lane 7 for restore links), per theme. */
	--lane-1: #00798b; --lane-7: #ad471a; --restore-lane-2: #7147ac; --restore-lane-3: #245da8; --graph-focus: #3f2c71; --stat-added: #2ea043; --stat-removed: #cf222e; --stat-modified: #9a6700; --ref-head: #2ea043; }
body.vscode-dark, body.vscode-high-contrast { --lane-1: #1ee6f0; --lane-7: #ff9a3d; --restore-lane-2: #c79bff; --restore-lane-3: #5aa9ff; --graph-focus: #f4edff; --stat-added: #3ddc6b; --stat-removed: #ff5c52; --stat-modified: #f0b429; --ref-head: #2fbf5b; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; color: var(--vscode-foreground); background: var(--vscode-editor-background); font: var(--vscode-font-size) var(--vscode-font-family); overflow: hidden; }
button, select, input { font: inherit; color: inherit; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.shell { display: flex; flex-direction: column; height: 100vh; }
.toolbar { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); flex-wrap: nowrap; }
.toolbar select, .toolbar input { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; padding: 3px 6px; }
.toolbar select { min-width: 180px; font-weight: 600; }
.toolbar .search { flex: 1 1 160px; max-width: 300px; min-width: 140px; }
.toolbar input { width: 100%; }
.toolbar input:focus, .toolbar select:focus, button:focus-visible, .viewport:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.chips { display: flex; gap: 4px; flex-wrap: nowrap; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.chip { flex: 0 0 auto; white-space: nowrap; border: 1px solid var(--vscode-button-background, var(--vscode-widget-border)); background: transparent; border-radius: 10px; padding: 1px 9px; cursor: pointer; font-size: 11px; }
.chip[aria-pressed="true"] { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.spacer { flex: 1; }
.divider { width: 1px; align-self: stretch; margin: 2px 2px; background: var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
.toolbar .action, .toolbar select, .toolbar input, .toolbar .icon { height: 26px; flex: 0 0 auto; }
.toolbar .action { white-space: nowrap; }
.toolbar .save-state { white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.toolbar .icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; padding: 0; }
.row.pick-target { cursor: crosshair; }
body.picking .viewport { outline: 1px dashed var(--vscode-focusBorder); outline-offset: -2px; }
.pick-hint { padding: 6px 14px; font-size: 12px; background: var(--vscode-editorWidget-background); border-bottom: 1px solid var(--vscode-panel-border, transparent); display: flex; gap: 8px; align-items: center; }
.inspect-loading { padding: 4px 14px 8px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.minimap-wrap { display: flex; align-items: flex-end; gap: 8px; padding: 6px 10px 4px; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
.minimap-label { font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; line-height: 1; padding-bottom: 2px; min-width: 52px; }
.minimap-range { font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; line-height: 1; padding-bottom: 2px; }
.action { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; padding: 4px 10px; cursor: pointer; }
.action:hover { background: var(--vscode-button-hoverBackground); }
.action.secondary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.action.danger { background: var(--vscode-inputValidation-errorBorder, #be1100); color: #fff; }
.action:disabled { opacity: .5; cursor: default; }
.icon { background: transparent; border: none; cursor: pointer; font-size: 15px; padding: 2px 6px; border-radius: 3px; }
.icon:hover { background: var(--vscode-toolbar-hoverBackground); }
.banner { padding: 8px 12px; border-bottom: 1px solid var(--vscode-panel-border, transparent); display: flex; gap: 10px; align-items: center; }
.banner.warning { background: var(--vscode-inputValidation-warningBackground); border-color: var(--vscode-inputValidation-warningBorder); }
.banner.info { background: var(--vscode-editorWidget-background); }
.main { flex: 1; display: flex; min-height: 0; }
.graph { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.graph-head { display: grid; grid-template-columns: var(--cols); font-size: 11px; color: var(--vscode-descriptionForeground); padding: 3px 0; border-bottom: 1px solid var(--vscode-panel-border, transparent); white-space: nowrap; }
.graph-head span { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; }
.viewport { flex: 1; overflow-y: auto; position: relative; }
.spacer-rows { width: 1px; }
.lanes { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; z-index: 1; }
.rows { position: absolute; left: 0; right: 0; top: 0; }
.row { position: absolute; left: 0; right: 0; height: var(--row); display: grid; grid-template-columns: var(--cols); align-items: center; cursor: pointer; background: var(--row-background, transparent); font-size: 12px; }
.row > span { min-width: 0; }
.row:hover { --row-background: color-mix(in srgb, var(--node, var(--lane-1)) 9%, transparent); }
.row.selected { --row-background: color-mix(in srgb, var(--vscode-foreground) 5%, transparent); box-shadow: inset 3px 0 0 var(--node, var(--lane-1)); }
.viewport:focus-within .row.selected { --row-background: color-mix(in srgb, var(--vscode-foreground) 7%, transparent); }
.row .text { color: var(--vscode-editor-foreground, var(--vscode-foreground)); }
.row.selected .text { font-weight: 600; }
/* GitLens row band: a lane-coloured wash from the node on the selected row. */
.row.selected::before { content: ''; position: absolute; inset: 0 auto 0 0; width: calc(var(--graph-width, 34px) + 260px); background: linear-gradient(90deg, color-mix(in srgb, var(--node, var(--lane-1)) 26%, transparent), transparent); pointer-events: none; }
.viewport:focus-within .row.selected::after { content: ''; position: absolute; inset: 0 0 0 1px; outline: 1px solid color-mix(in srgb, var(--node, var(--vscode-focusBorder)) 35%, transparent); outline-offset: -1px; pointer-events: none; z-index: 5; }
.row.compare { box-shadow: inset 0 0 0 1px var(--stat-modified); }
.row .label { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 0 6px; }
.row .refs { display: flex; gap: 4px; padding: 0 6px; overflow: hidden; }
.row .author { display: flex; align-items: center; gap: 6px; padding: 0 6px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--vscode-descriptionForeground); }
.row.selected .author { color: inherit; }
.avatar { flex: none; width: 16px; height: 16px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 8px; font-weight: 600; color: #fff; background: var(--avatar, var(--lane-1)); text-shadow: 0 0 2px rgb(0 0 0 / 55%); }
.row .changes { padding: 0 6px; display: flex; align-items: center; }
.bar { display: flex; width: 100%; height: 6px; border-radius: 3px; overflow: hidden; background: color-mix(in srgb, var(--vscode-foreground) 10%, transparent); }
.bar .add { background: var(--stat-added); }
.bar .del { background: var(--stat-removed); }
.row .id { padding: 0 6px; font-family: var(--vscode-editor-font-family); font-size: 11px; color: var(--vscode-descriptionForeground); overflow: hidden; }
.row.selected .id { color: inherit; opacity: .85; }
.row .subsys { color: var(--vscode-descriptionForeground); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; }
.row.selected .subsys { color: inherit; opacity: .8; }
.row .text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .muted { color: var(--vscode-descriptionForeground); }
.row.selected .muted { color: inherit; opacity: .8; }
.row.working-row .text { font-style: italic; }
.tag.work { border-style: dashed; }
.wip { font-size: 11px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.wip.unsaved { color: var(--stat-modified); }
.wip.saved { color: var(--stat-added); }
.save-state { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.save-state .save-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vscode-gitDecoration-addedResourceForeground); }
.save-state.unsaved { color: var(--vscode-foreground); }
.save-state.unsaved .save-dot { background: var(--vscode-gitDecoration-modifiedResourceForeground); }
.save-state.recording .save-dot { background: var(--vscode-charts-blue); animation: pulse 1.2s ease-in-out infinite; }
.save-state.behind .save-dot { background: var(--vscode-charts-yellow); }
@keyframes pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .save-state.recording .save-dot { animation: none; } }
.row .time { padding: 0 6px; font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; font-variant-numeric: tabular-nums; }
.row.selected .time { color: inherit; }
.tag { --ref-color: var(--lane-1); font-size: 10px; font-weight: 500; border-radius: 4px; padding: 3px 7px; line-height: 1; white-space: nowrap; color: var(--ref-color); background: transparent; box-shadow: inset 0 0 0 1px var(--ref-color); transition: color 150ms ease-out, background-color 150ms ease-out; }
.row:hover .tag:not(.work) { color: #fff; background: var(--ref-color); }
.tag.current { --ref-color: var(--ref-head); color: #fff; background: var(--ref-head); font-weight: 600; }
.tag.snapshot { --ref-color: var(--vscode-charts-yellow); }
.tag.checkpoint { --ref-color: var(--vscode-descriptionForeground); }
.tag.restore { --ref-color: var(--lane-7); }
.tag.ai { --ref-color: var(--vscode-charts-purple); }
.tag.import { --ref-color: var(--vscode-charts-blue); }
.tag.external { --ref-color: var(--vscode-charts-red); }
.tag.work { --ref-color: color-mix(in srgb, var(--vscode-foreground) 40%, transparent); color: var(--vscode-descriptionForeground); }
.more { position: absolute; left: calc(var(--graph-width, 34px) + 6px); margin-top: 6px; background: transparent; border: none; color: var(--vscode-textLink-foreground); cursor: pointer; padding: 2px 4px; font-size: 12px; }
.more:hover { text-decoration: underline; }
.guide { padding: 10px 16px 12px; border-bottom: 1px solid var(--vscode-panel-border, transparent); background: var(--vscode-editorWidget-background); max-height: 45vh; overflow-y: auto; }
.guide h2 { margin: 0 0 6px; font-size: 13px; }
.guide ol { margin: 0; padding-left: 20px; display: grid; gap: 4px; max-width: 980px; line-height: 1.45; }
.guide-rules { margin: 8px 0 0; max-width: 980px; line-height: 1.45; color: var(--vscode-descriptionForeground); }
.guide kbd { font-family: var(--vscode-editor-font-family); font-size: 11px; padding: 0 4px; border: 1px solid var(--vscode-widget-border, currentColor); border-radius: 3px; }
#howto[aria-expanded="true"] { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.minimap { flex: 0 1 auto; min-width: 0; display: flex; align-items: flex-end; gap: 2px; height: 22px; overflow: hidden; }
.minimap .day { flex: 0 1 12px; min-width: 3px; width: 12px; height: 100%; display: flex; align-items: flex-end; padding: 0; border: 0; background: transparent; cursor: pointer; border-radius: 2px; }
.minimap .day:hover { background: var(--vscode-list-hoverBackground); }
.minimap .day.empty { cursor: default; }
.minimap .day.empty:hover { background: transparent; }
.minimap .bar { width: 100%; min-height: 2px; border-radius: 2px 2px 0 0; background: var(--lane-1); opacity: .55; }
.minimap .day.restore .bar { background: var(--lane-7); }
.minimap .day.current .bar { opacity: 1; }
.minimap .day.empty .bar { background: var(--vscode-widget-border, currentColor); opacity: .25; min-height: 1px; }
.inspect-empty ol { margin: 8px 0 0; padding-left: 18px; line-height: 1.5; }
.inspector li .open-at { margin-left: 6px; padding: 0 6px; border: 0; background: transparent; color: var(--vscode-textLink-foreground); cursor: pointer; font-size: 11px; }
.inspector li .open-at:hover { text-decoration: underline; }
.empty, .inspect-empty { padding: 24px; color: var(--vscode-descriptionForeground); }
.splitter { width: 4px; cursor: col-resize; background: var(--vscode-panel-border, transparent); }
.splitter:hover, .splitter:focus { background: var(--vscode-focusBorder); }
.inspector { width: var(--inspector); min-width: 260px; max-width: 70vw; overflow-y: auto; border-left: 1px solid var(--vscode-panel-border, transparent); background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
.inspector h2 { color: var(--vscode-editor-foreground, var(--vscode-foreground)); font-size: 14px; margin: 12px 14px 4px; }
.inspector .meta { margin: 0 14px 8px; display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-size: 12px; }
.inspector .meta dt { color: var(--vscode-descriptionForeground); }
.inspector .meta dd { margin: 0; word-break: break-all; }
.inspector .byline { margin: 0 14px 6px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.inspector .explain { margin: 0 14px 4px; padding: 6px 8px; border-left: 3px solid var(--lane-1); background: var(--vscode-textBlockQuote-background, transparent); font-size: 12px; line-height: 1.45; }
.choices { display: grid; gap: 6px; margin: 10px 14px 4px; }
.choice { display: grid; gap: 2px; text-align: left; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 28%, transparent); border-radius: 4px; background: transparent; cursor: pointer; line-height: 1.4; }
.choice span { font-size: 12px; opacity: .85; }
.choice:hover { border-color: var(--vscode-focusBorder); background: var(--vscode-list-hoverBackground); }
.choice.primary { background: var(--vscode-button-background); border-color: transparent; color: var(--vscode-button-foreground); }
.choice.primary span { opacity: 1; }
.choice.primary:hover { background: var(--vscode-button-hoverBackground); }
.choice:disabled { opacity: .5; cursor: default; }
.inspector .action.secondary { background: transparent; color: var(--vscode-foreground); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--vscode-foreground) 28%, transparent); }
.inspector .action.secondary:hover { background: var(--vscode-list-hoverBackground); }
.actions.top { border-top: none; padding-top: 6px; }
.plan .step { margin: 0 0 6px; font-size: 12px; color: var(--vscode-descriptionForeground); }
.inspector .desc { margin: 4px 14px 10px; color: var(--vscode-descriptionForeground); }
.inspector details { border-top: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); }
.inspector summary { padding: 6px 14px; cursor: pointer; font-weight: 600; display: flex; gap: 8px; align-items: center; }
.inspector summary .count { margin-left: auto; font-weight: 400; color: var(--vscode-descriptionForeground); }
.inspector ul { list-style: none; margin: 0 0 8px; padding: 0; }
.inspector li { padding: 2px 14px 2px 24px; display: flex; gap: 6px; align-items: baseline; }
.inspector li.click { cursor: pointer; }
.inspector li.click:hover { background: var(--vscode-list-hoverBackground); }
.mark { font-family: var(--vscode-editor-font-family); font-size: 11px; width: 12px; text-align: center; font-weight: 700; }
.mark.added, .mark.create { color: var(--vscode-gitDecoration-addedResourceForeground, var(--vscode-charts-green)); }
.mark.modified, .mark.replace, .mark.moved { color: var(--vscode-gitDecoration-modifiedResourceForeground, var(--vscode-charts-yellow)); }
.mark.deleted, .mark.removed, .mark.delete { color: var(--vscode-errorForeground, var(--vscode-charts-red)); }
.mark.renamed { color: var(--vscode-gitDecoration-renamedResourceForeground, var(--vscode-charts-blue)); }
.inspector .revision-summary { display: flex; flex-wrap: wrap; gap: 3px 12px; margin: 8px 14px 12px; }
.revision-summary span { color: var(--vscode-descriptionForeground); }
.revision-changes li { flex-wrap: wrap; }
.revision-changes .text { flex: 1 1 125px; min-width: 0; overflow-wrap: anywhere; }
.revision-changes .mark { flex: none; }
.inspector li.resource-attributes { display: block; padding: 0 14px 7px 42px; }
.attr { display: grid; gap: 3px; margin-block: 4px; font-size: 11px; }
.attr code { font-family: var(--vscode-editor-font-family); overflow-wrap: anywhere; white-space: pre-wrap; }
.attr .attribute-value { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 5px; }
.attr .attribute-value > span { color: var(--vscode-descriptionForeground); }
.attr .before { color: var(--vscode-errorForeground, var(--vscode-charts-red)); }
.attr .after { color: var(--vscode-gitDecoration-addedResourceForeground, var(--vscode-charts-green)); }
.lines { margin-left: auto; font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.actions.inline { border-top: none; padding: 2px 14px 10px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 14px; border-top: 1px solid var(--vscode-panel-border, transparent); }
.plan { margin: 8px 14px 12px; padding: 10px; border: 1px solid var(--vscode-focusBorder); border-radius: 4px; background: var(--vscode-editorWidget-background); }
.plan h3 { margin: 0 0 6px; font-size: 13px; }
.plan p { margin: 4px 0; }
.finding { padding: 4px 6px; margin: 4px 0; border-left: 3px solid var(--vscode-inputValidation-warningBorder); background: var(--vscode-inputValidation-warningBackground); font-size: 12px; }
.finding.blocking { border-color: var(--vscode-inputValidation-errorBorder); background: var(--vscode-inputValidation-errorBackground); }
.scope { display: grid; gap: 4px; margin: 6px 14px; }
.scope label { display: grid; grid-template-columns: 16px 96px minmax(0, 1fr); gap: 6px; align-items: baseline; cursor: pointer; }
.scope .filepick label { grid-template-columns: 16px minmax(0, 1fr); }
.scope .hint { color: var(--vscode-descriptionForeground); font-size: 11px; }
.filepick { margin: 2px 0 2px 22px; max-height: 140px; overflow: auto; }
.status { padding: 4px 14px; color: var(--vscode-descriptionForeground); font-size: 11px; }
@media (max-width: 1100px) { :root { --cols: var(--graph-width, 34px) minmax(32px, 110px) minmax(50px, 1fr) 34px 44px minmax(44px, 70px) 0; } .row .author span:not(.avatar), .h-author { font-size: 0; } .row .id, .h-id { visibility: hidden; } }
@media (max-width: 760px) { .main { flex-direction: column; } .inspector { width: auto; max-width: none; border-left: none; border-top: 1px solid var(--vscode-panel-border); max-height: 50vh; } .splitter { display: none; } :root { --cols: var(--graph-width, 34px) 0 minmax(50px, 1fr) 0 44px 70px 0; } .row .refs, .h-refs { visibility: hidden; } }
@media (prefers-reduced-motion: no-preference) { .row { transition: background-color .08s; } }
`;

// The script is plain browser JavaScript. It never builds HTML from service text.
const SCRIPT = `
(() => {
const vscode = acquireVsCodeApi();
const saved = vscode.getState() || {};
const ROW = 24, LANE = 18, PAD = 8, OVERSCAN = 12, R = 5, R_HEAD = 6, R_WIP = 7;
const RESTORE_LANES = [
	{ color: 'var(--lane-7)', dash: '5 3' },
	{ color: 'var(--restore-lane-2)', dash: '2 3' },
	{ color: 'var(--restore-lane-3)', dash: '8 3 2 3' },
];
const $ = id => document.getElementById(id);
const viewport = $('viewport'), rowsEl = $('rows'), lanes = $('lanes'), spacer = $('spacer'), inspector = $('inspector');
let state = { architectures: [], architectureId: undefined, history: undefined, rows: [], restoreLinks: [], graphWidth: PAD * 2 + LANE };
let filter = { query: saved.query || '', subsystems: saved.subsystems || [], snapshots: !!saved.snapshots, hideLayout: !!saved.hideLayout };
let visible = [];
let selected = saved.selected;
let revealed;
let compareWith = undefined;
let detail = undefined;
let detailError;
let plan = undefined;
let busy = false;

function el(tag, attrs, children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs || {})) {
		if (value === undefined || value === false) continue;
		if (key === 'class') node.className = value;
		else if (key === 'text') node.textContent = value;
		else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
		else node.setAttribute(key, value === true ? '' : String(value));
	}
	for (const child of [].concat(children || [])) { if (child) node.append(child); }
	return node;
}
function persist() { vscode.setState({ ...filter, selected: selected === 'working' ? undefined : selected, architectureId: state.architectureId, inspector: document.documentElement.style.getPropertyValue('--inspector'), guide: !!document.getElementById('guide') && !document.getElementById('guide').hidden }); }
if (saved.inspector) document.documentElement.style.setProperty('--inspector', saved.inspector);

function when(ms) {
	if (!ms) return '';
	const diff = Date.now() - ms;
	const minute = 60000, hour = 60 * minute, day = 24 * hour;
	if (diff < minute) return 'just now';
	if (diff < hour) return Math.floor(diff / minute) + ' min ago';
	if (diff < day) return Math.floor(diff / hour) + ' h ago';
	if (diff < 7 * day) return Math.floor(diff / day) + ' d ago';
	return new Date(ms).toLocaleDateString();
}
function fullTime(ms) { return ms ? new Date(ms).toLocaleString() : ''; }

function applyFilter() {
	const query = filter.query.trim().toLowerCase();
	const all = state.history ? state.history.revisions : [];
	visible = all.filter(r => {
		if (r.id === revealed) return true;
		if (filter.hideLayout && r.layoutOnly) return false;
		if (filter.snapshots && !(r.kind === 'snapshot' || r.kind === 'checkpoint' || r.name)) return false;
		if (filter.subsystems.length && !r.subsystems.some(s => filter.subsystems.includes(s))) return false;
		if (!query) return true;
		const hay = [r.label, r.title || '', r.name || '', r.description || '', r.operation, r.agent ? r.agent.source + ' ' + (r.agent.task || '') : '']
			.concat(r.changes.map(c => c.path), r.resources.map(c => c.address)).join('\\n').toLowerCase();
		return hay.includes(query);
	});
	// GitLens-style working row: unsaved or not-yet-recorded saved work sits above the current revision.
	if (state.history && state.working && state.working.tone !== 'clean' && !query) {
		visible.unshift({ id: 'working', working: true, label: state.working.tone === 'unsaved' ? 'Unsaved changes' : 'Saved changes', subsystems: [], changes: [], resources: [], kind: 'working', createdMs: 0 });
	}
	const index = new Map(visible.map((r, i) => [r.id, i]));
	state.rows = visible.map(r => ({ r }));
	const laneEnds = [];
	state.restoreLinks = visible.flatMap((r, from) => {
		const to = index.get(r.restoredFrom);
		return to === undefined || to === from ? [] : [{ from, to, start: Math.min(from, to), end: Math.max(from, to) }];
	}).sort((a, b) => a.start - b.start).map(link => {
		let lane = laneEnds.findIndex(end => end < link.start);
		if (lane < 0) lane = Math.min(laneEnds.length, RESTORE_LANES.length - 1);
		laneEnds[lane] = Math.max(laneEnds[lane] || 0, link.end);
		return { ...link, lane };
	});
	state.graphWidth = PAD * 2 + LANE * (1 + laneEnds.length);
	document.documentElement.style.setProperty('--graph-width', state.graphWidth + 'px');
	const more = $('more');
	more.disabled = false; more.textContent = 'Load older revisions';
	more.hidden = !(state.history && state.history.truncated) || !!query;
	more.style.top = (visible.length * ROW) + 'px';
	spacer.style.height = (visible.length * ROW + (more.hidden ? 0 : ROW + 12)) + 'px';
	$('empty').hidden = visible.length > 0;
	$('empty').textContent = !state.history ? '' : state.history.revisions.length === 0
		? 'No revisions yet. Save from the canvas or the code editor, or create a snapshot, and they appear here.'
		: 'No revision matches these filters.';
	render();
	renderMinimap();
}

// GitLens-style minimap: revisions per day across the loaded history. Click a day to jump to its newest revision.
const DAY = 86400000;
function dayStart(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function renderMinimap() {
	const box = $('minimap');
	const real = visible.filter(r => !r.working && r.createdMs);
	box.replaceChildren();
	$('minimapWrap').hidden = real.length < 2;
	if (real.length < 2) return;
	const newest = dayStart(real[0].createdMs), oldest = dayStart(real[real.length - 1].createdMs);
	const days = Math.min(120, Math.round((newest - oldest) / DAY) + 1);
	const from = newest - (days - 1) * DAY;
	const buckets = Array.from({ length: days }, (_, i) => ({ at: from + i * DAY, count: 0, restore: false, first: undefined }));
	for (const r of real) {
		const i = Math.round((dayStart(r.createdMs) - from) / DAY);
		if (i < 0 || i >= days) continue;
		const b = buckets[i];
		b.count++;
		if (r.kind === 'restore') b.restore = true;
		if (!b.first) b.first = r.id;
	}
	const max = Math.max(1, ...buckets.map(b => b.count));
	const short = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
	$('minimapFrom').textContent = short(from);
	$('minimapTo').textContent = dayStart(Date.now()) === newest ? 'Today' : short(newest);
	const current = real.find(r => r.id === selected);
	const currentDay = current ? dayStart(current.createdMs) : undefined;
	for (const b of buckets) {
		const label = new Date(b.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ': ' + (b.count === 1 ? '1 revision' : b.count + ' revisions') + (b.restore ? ', includes a restore' : '');
		const bar = el('span', { class: 'bar' });
		bar.style.height = (b.count ? Math.max(12, Math.round(b.count / max * 100)) : 4) + '%';
		box.append(el('button', { type: 'button', class: 'day' + (b.count ? '' : ' empty') + (b.restore ? ' restore' : '') + (b.at === currentDay ? ' current' : ''), title: label, 'aria-label': label, disabled: b.count ? undefined : true, onclick: () => { if (b.first) jumpTo(b.first); } }, [bar]));
	}
}
function jumpTo(id) {
	const index = visible.findIndex(r => r.id === id);
	if (index < 0) return;
	select(id);
	viewport.scrollTop = Math.max(0, index * ROW - viewport.clientHeight / 3);
	viewport.focus();
}

function nodeColor(r) {
	if (r.kind === 'restore') return 'var(--lane-7)';
	if (r.id === (state.history && state.history.headRevisionId)) return 'var(--ref-head)';
	if (r.deletedCount) return 'var(--stat-removed)';
	if (r.origin === 'ai') return 'var(--vscode-charts-purple)';
	if (r.origin === 'import') return 'var(--vscode-charts-blue)';
	if (r.origin === 'external') return 'var(--vscode-charts-red)';
	if (r.kind === 'snapshot' || r.name) return 'var(--vscode-charts-yellow)';
	if (r.kind === 'checkpoint') return 'var(--lane-7)';
	return r.layoutOnly ? 'var(--restore-lane-3)' : 'var(--lane-1)';
}
function svg(ns, tag, attrs) {
	const node = document.createElementNS(ns, tag);
	for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
	return node;
}
// Initials for the author avatar: who made the revision, as GitLens shows the commit author.
function byline(r) {
	if (r.agent && r.agent.source) return r.agent.source;
	return r.originText || r.origin;
}
function initials(text) {
	const words = String(text || '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\\s+/).filter(Boolean);
	return ((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase();
}
function avatarColor(r) {
	if (r.origin === 'ai') return 'var(--vscode-charts-purple)';
	if (r.origin === 'import') return 'var(--vscode-charts-blue)';
	if (r.origin === 'external') return 'var(--vscode-charts-red)';
	if (r.origin === 'system' || r.origin === 'restore') return 'var(--lane-7)';
	return 'var(--lane-1)';
}
function lineTotals(r) {
	let added = 0, removed = 0;
	for (const c of r.changes) { added += c.addedLines || 0; removed += c.removedLines || 0; }
	return { added, removed };
}
function changesBar(added, removed, title) {
	const total = added + removed;
	const bar = el('span', { class: 'bar', role: 'img', 'aria-label': title, title });
	if (!total) return bar;
	// Square root keeps one-line edits visible next to large ones without a scale legend.
	const width = Math.max(18, Math.min(100, Math.sqrt(total) * 10));
	bar.style.width = width + '%';
	bar.append(el('span', { class: 'add' }), el('span', { class: 'del' }));
	bar.firstChild.style.flex = String(added);
	bar.lastChild.style.flex = String(removed);
	return bar;
}

function drawSelection(ns, x, y, color) {
	lanes.append(svg(ns, 'circle', { cx: x, cy: y, r: 11, fill: 'var(--vscode-editor-background)' }));
	lanes.append(svg(ns, 'circle', { cx: x, cy: y, r: 10, fill: 'none', stroke: color, 'stroke-width': 2, class: 'graph-selection' }));
}

function render() {
	const top = viewport.scrollTop, height = viewport.clientHeight || 600;
	const first = Math.max(0, Math.floor(top / ROW) - OVERSCAN);
	const last = Math.min(visible.length, Math.ceil((top + height) / ROW) + OVERSCAN);
	rowsEl.replaceChildren();
	const head = state.history && state.history.headRevisionId;
	const ns = 'http://www.w3.org/2000/svg';
	lanes.replaceChildren();
	lanes.setAttribute('width', String(state.graphWidth));
	lanes.setAttribute('height', String(visible.length * ROW));
	const x0 = PAD + LANE / 2;
	const realStart = visible.length && visible[0].working ? 1 : 0;
	const edge = { fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 1 };
	// Working row joins the chain with a dotted edge, as GitLens joins its WIP node.
	if (realStart === 1 && visible.length > 1 && first <= 1) {
		lanes.append(svg(ns, 'line', { ...edge, x1: x0, x2: x0, y1: ROW / 2 + R_WIP, y2: ROW + ROW / 2, stroke: 'var(--lane-1)', 'stroke-dasharray': '0.1 4' }));
	}
	if (visible.length - realStart > 1) {
		lanes.append(svg(ns, 'line', { ...edge, x1: x0, x2: x0, y1: Math.max(first, realStart) * ROW + ROW / 2, y2: Math.min(last, visible.length - 1) * ROW + ROW / 2, stroke: 'var(--lane-1)' }));
	}
	const links = state.restoreLinks.filter(link => link.end >= first && link.start < last);
	const touchesSelection = link => visible[link.from].id === selected || visible[link.to].id === selected;
	// Draw the selected relationship last so it stays legible when several restores share the same lane.
	for (const link of links.sort((a, b) => Number(touchesSelection(a)) - Number(touchesSelection(b)))) {
		const active = touchesSelection(link);
		const { color, dash } = RESTORE_LANES[link.lane];
		const x1 = x0 + (link.lane + 1) * LANE;
		const y1 = link.from * ROW + ROW / 2, y2 = link.to * ROW + ROW / 2;
		const bend = Math.sign(y2 - y1) * 8;
		const arrow = x0 + 12;
		lanes.append(svg(ns, 'path', { ...edge, stroke: color, 'stroke-width': active ? 3 : 2, 'stroke-opacity': active ? 1 : .8,
			'stroke-dasharray': dash, class: 'restore-link',
			d: 'M' + x0 + ' ' + y1 + ' H' + (x1 - 4) + ' Q' + x1 + ' ' + y1 + ' ' + x1 + ' ' + (y1 + bend) + ' V' + (y2 - bend) + ' Q' + x1 + ' ' + y2 + ' ' + (x1 - 4) + ' ' + y2 + ' H' + arrow }));
		lanes.append(svg(ns, 'path', { fill: color, d: 'M' + arrow + ' ' + y2 + ' l6 -3.5 v7 z', 'fill-opacity': active ? 1 : .8 }));
	}
	for (let i = first; i < last; i++) {
		const { r } = state.rows[i];
		const y = i * ROW + ROW / 2;
		if (r.id === selected) drawSelection(ns, x0, y, r.working ? 'var(--lane-1)' : nodeColor(r));
		if (r.working) { renderWorkingRow(i, y, ns, x0); continue; }
		const color = nodeColor(r);
		const isHead = r.id === head;
		const radius = isHead ? R_HEAD : r.layoutOnly ? R - 1 : R;
		// Carve the edge under the node so nodes read as stations on the line.
		lanes.append(svg(ns, 'circle', { cx: x0, cy: y, r: radius + 1.5, fill: 'var(--vscode-editor-background)' }));
		let shape;
		if (r.kind === 'snapshot' || r.name) {
			const d = radius + .5;
			shape = svg(ns, 'rect', { x: x0 - d, y: y - d, width: d * 2, height: d * 2, rx: 1, transform: 'rotate(45 ' + x0 + ' ' + y + ')' });
		} else if (r.kind === 'checkpoint') {
			shape = svg(ns, 'rect', { x: x0 - radius, y: y - radius, width: radius * 2, height: radius * 2, rx: 1.5 });
		} else {
			shape = svg(ns, 'circle', { cx: x0, cy: y, r: radius });
		}
		const hollow = r.kind === 'checkpoint' || r.layoutOnly || r.origin === 'system';
		shape.setAttribute('fill', hollow ? 'var(--vscode-editor-background)' : color);
		shape.setAttribute('stroke', color); shape.setAttribute('stroke-width', '2');
		lanes.append(shape);

		const tags = [];
		if (isHead) tags.push(el('span', { class: 'tag current', text: 'Current' }));
		if (r.name && r.name !== r.label) tags.push(el('span', { class: 'tag snapshot', text: r.name }));
		else if (r.name || r.kind === 'snapshot') tags.push(el('span', { class: 'tag snapshot', text: 'Snapshot' }));
		if (r.kind === 'checkpoint') tags.push(el('span', { class: 'tag checkpoint', text: 'Checkpoint' }));
		if (r.kind === 'restore') tags.push(el('span', { class: 'tag restore', text: 'Restore' }));
		if (r.origin === 'ai') tags.push(el('span', { class: 'tag ai', text: 'AI' }));
		if (r.origin === 'import') tags.push(el('span', { class: 'tag import', text: 'Import' }));
		if (r.origin === 'external') tags.push(el('span', { class: 'tag external', text: 'Outside edit' }));
		if (state.health && state.health.damaged.has(r.id)) tags.unshift(el('span', { class: 'tag external', text: 'Damaged', title: 'Some stored copies of this revision are damaged, so it cannot be fully restored.' }));
		const subsText = r.layoutOnly ? 'layout only' : r.subsystems.map(s => s === 'resource' ? 'resources' : s).join(', ');
		const who = byline(r);
		const avatar = el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(who) });
		avatar.style.setProperty('--avatar', avatarColor(r));
		const totals = lineTotals(r);
		const totalsText = totals.added + totals.removed ? '+' + totals.added + ' −' + totals.removed + ' lines' : 'No line changes';
		const node = el('div', {
			class: 'row' + (r.id === selected ? ' selected' : '') + (r.id === compareWith ? ' compare' : ''),
			role: 'option', id: 'rev-' + r.id, 'aria-selected': r.id === selected ? 'true' : 'false',
			'data-vscode-context': JSON.stringify({ webviewSection: 'revision', revisionId: r.id, preventDefaultContextMenuItems: true, cloudforgeRevisionKind: r.kind }),
			title: titleOf(r) + (r.description ? '\\n' + r.description : ''),
			onclick: event => select(r.id, event.shiftKey),
			ondblclick: () => vscode.postMessage({ type: 'changes', from: 'parent', to: r.id }),
		}, [
			el('span', {}),
			el('span', { class: 'refs' }, tags),
			el('span', { class: 'label' }, [el('span', { class: 'text', text: titleOf(r) }), subsText ? el('span', { class: 'subsys', text: subsText }) : null]),
			el('span', { class: 'author', title: who }, [avatar, el('span', { text: who })]),
			el('span', { class: 'changes' }, [changesBar(totals.added, totals.removed, totalsText)]),
			el('span', { class: 'time', text: when(r.createdMs), title: fullTime(r.createdMs) }),
			el('span', { class: 'id', text: '#' + r.sequence, title: r.id }),
		]);
		node.style.top = (i * ROW) + 'px';
		node.style.setProperty('--node', color);
		rowsEl.append(node);
	}
	viewport.setAttribute('aria-activedescendant', selected ? 'rev-' + selected : '');
}

function renderWorkingRow(i, y, ns, x0) {
	const w = state.working;
	const unsaved = w.tone === 'unsaved';
	const stroke = unsaved ? 'var(--stat-modified)' : 'var(--lane-1)';
	lanes.append(svg(ns, 'circle', { cx: x0, cy: y, r: R_WIP + 1.5, fill: 'var(--vscode-editor-background)' }));
	lanes.append(svg(ns, 'circle', { cx: x0, cy: y, r: R_WIP, fill: 'none', stroke, 'stroke-width': 1.75, 'stroke-dasharray': '0.1 3', 'stroke-linecap': 'round' }));
	// GitLens fills the WIP centre when there is something to save.
	if (unsaved) lanes.append(svg(ns, 'circle', { cx: x0, cy: y, r: 3, fill: stroke }));
	const nUnsaved = w.files.filter(f => f.state === 'unsaved').length + (w.canvasUnsaved ? 1 : 0);
	const nSaved = w.files.filter(f => f.state === 'saved').length;
	const parts = [];
	if (nUnsaved) parts.push(el('span', { class: 'wip unsaved', text: nUnsaved + ' unsaved', title: 'Not saved yet. Save to keep it; history adds it after saving.' }));
	if (nSaved) parts.push(el('span', { class: 'wip saved', text: nSaved + ' saved', title: w.tone === 'recording' ? 'Saved. Being added to history.' : 'Saved. Not in a revision yet.' }));
	const node = el('div', {
		class: 'row working-row' + (selected === 'working' ? ' selected' : ''),
		role: 'option', id: 'rev-working', 'aria-selected': selected === 'working' ? 'true' : 'false',
		title: w.title + '. ' + w.detail,
		onclick: () => select('working'),
	}, [
		el('span', {}),
		el('span', { class: 'refs' }, [el('span', { class: 'tag work', text: unsaved ? 'Unsaved' : w.tone === 'recording' ? 'Adding' : 'Not in history' })]),
		el('span', { class: 'label' }, [el('span', { class: 'text', text: r_label(w) })]),
		el('span', { class: 'author' }, parts),
		el('span', {}),
		el('span', { class: 'time', text: 'now' }),
		el('span', {}),
	]);
	node.style.top = (i * ROW) + 'px';
	rowsEl.append(node);
}
function r_label(w) { return w.tone === 'unsaved' ? 'Working changes' : 'Saved changes'; }

function renderWorkingInspector() {
	const w = state.working;
	inspector.append(el('h2', { text: w.title }));
	inspector.append(el('p', { class: 'desc', text: w.detail }));
	const unsaved = w.files.filter(f => f.state === 'unsaved');
	const saved = w.files.filter(f => f.state === 'saved');
	if (w.canvasUnsaved) inspector.append(el('p', { class: 'status', text: 'The canvas has edits that are not saved to Terraform yet. Use Save in the Studio.' }));
	if (unsaved.length) inspector.append(section('Unsaved', String(unsaved.length), true, unsaved.map(f => changeRow('modified', f.path, 'unsaved', () => vscode.postMessage({ type: 'openFile', fileName: f.path }), 'Compare the unsaved text with the file on disk'))));
	if (saved.length) inspector.append(section('Saved, not in a revision yet', String(saved.length), true, saved.map(f => changeRow('modified', f.path, '', () => state.history && state.history.headRevisionId ? vscode.postMessage({ type: 'diff', revisionId: state.history.headRevisionId, fileName: f.path, against: 'current' }) : undefined, 'Compare with the current revision'))));
	inspector.append(el('p', { class: 'status', text: 'History holds saved work only. Unsaved text stays in the editor (and survives a restart through VS Code hot exit) until you save or discard it; discarding never adds a revision.' }));
	const actions = el('div', { class: 'actions' }, [
		w.tone === 'unsaved' ? el('button', { type: 'button', class: 'action', onclick: () => vscode.postMessage({ type: 'saveAll' }), text: 'Save all', title: 'VS Code Save All. History follows the save.' }) : null,
		w.canRecord ? el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'capture' }), text: 'Add to history now' }) : null,
	]);
	inspector.append(actions);
}

function renderSaveState() {
	const box = $('saveState');
	box.replaceChildren();
	const w = state.working;
	if (!w || !state.history) return;
	box.className = 'save-state ' + w.tone;
	box.title = w.detail;
	box.append(el('span', { class: 'save-dot', 'aria-hidden': 'true' }), el('span', { text: w.title }));
}

let picking = false;
function setPicking(on) {
	picking = on;
	document.body.classList.toggle('picking', on);
	$('pickHint').hidden = !on;
	if (on) viewport.focus();
}
function select(id, compare) {
	if (picking) { setPicking(false); compare = true; }
	if (compare && selected && id !== selected) {
		compareWith = id;
		render();
		vscode.postMessage({ type: 'compare', from: id, to: selected });
		return;
	}
	compareWith = undefined;
	if (selected === id && detail && detail.id === id) return;
	selected = id; plan = undefined; planTarget = undefined; planSide = 'after'; detail = undefined; detailError = undefined;
	persist(); render(); renderMinimap(); renderInspector();
	if (id !== 'working') vscode.postMessage({ type: 'select', revisionId: id });
}

function move(delta) {
	if (!visible.length) return;
	let index = visible.findIndex(r => r.id === selected);
	index = index < 0 ? 0 : Math.max(0, Math.min(visible.length - 1, index + delta));
	select(visible[index].id);
	const y = index * ROW;
	if (y < viewport.scrollTop) viewport.scrollTop = y;
	else if (y + ROW > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = y + ROW - viewport.clientHeight;
}

viewport.addEventListener('scroll', () => requestAnimationFrame(render));
viewport.addEventListener('keydown', event => {
	if (event.key === 'ArrowDown') { move(1); event.preventDefault(); }
	else if (event.key === 'ArrowUp') { move(-1); event.preventDefault(); }
	else if (event.key === 'PageDown') { move(Math.floor(viewport.clientHeight / ROW)); event.preventDefault(); }
	else if (event.key === 'PageUp') { move(-Math.floor(viewport.clientHeight / ROW)); event.preventDefault(); }
	else if (event.key === 'Home') { move(-visible.length); event.preventDefault(); }
	else if (event.key === 'End') { move(visible.length); event.preventDefault(); }
	else if (event.key === 'Enter') { const button = inspector.querySelector('button'); if (button) button.focus(); }
});
document.addEventListener('keydown', event => {
	if (event.key === '/' && document.activeElement !== $('query')) { $('query').focus(); event.preventDefault(); }
	if (event.key === 'Escape' && picking) { setPicking(false); return; }
	if (event.key === 'Escape' && plan) { plan = undefined; renderInspector(); }
});
new ResizeObserver(() => render()).observe(viewport);

$('query').value = filter.query;
$('query').addEventListener('input', () => { revealed = undefined; filter.query = $('query').value; persist(); applyFilter(); });
for (const chip of document.querySelectorAll('#filters .chip')) {
	const sub = chip.dataset.subsystem, toggle = chip.dataset.toggle;
	revealed = undefined;
	const pressed = () => sub ? filter.subsystems.includes(sub) : toggle === 'snapshots' ? filter.snapshots : filter.hideLayout;
	chip.setAttribute('aria-pressed', String(pressed()));
	chip.addEventListener('click', () => {
		if (sub) filter.subsystems = pressed() ? filter.subsystems.filter(s => s !== sub) : filter.subsystems.concat(sub);
		else if (toggle === 'snapshots') filter.snapshots = !filter.snapshots;
		else filter.hideLayout = !filter.hideLayout;
		chip.setAttribute('aria-pressed', String(pressed()));
		persist(); applyFilter();
	});
}
$('architecture').addEventListener('change', () => vscode.postMessage({ type: 'architecture', architectureId: $('architecture').value }));
$('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
$('more').addEventListener('click', () => { $('more').disabled = true; $('more').textContent = 'Loading older revisions…'; vscode.postMessage({ type: 'more' }); });
$('snapshot').addEventListener('click', () => vscode.postMessage({ type: 'snapshot' }));
$('show-deleted').addEventListener('click', () => vscode.postMessage({ type: 'showDeleted' }));
$('verify').addEventListener('click', () => { $('verify').disabled = true; vscode.postMessage({ type: 'verify' }); });
function toggleGuide(force) {
	const open = force === undefined ? $('guide').hidden : force;
	$('guide').hidden = !open;
	$('howto').setAttribute('aria-expanded', String(open));
	persist();
	if (open) $('guide').scrollIntoView({ block: 'nearest' });
}
$('howto').addEventListener('click', () => toggleGuide());
$('pickCancel').addEventListener('click', () => setPicking(false));
if (saved.guide) { $('guide').hidden = false; $('howto').setAttribute('aria-expanded', 'true'); }

// Inspector resize.
(() => {
	const splitter = $('splitter');
	let start = 0, width = 0;
	const onMove = event => { const next = Math.max(260, Math.min(window.innerWidth * 0.7, width + start - event.clientX)); document.documentElement.style.setProperty('--inspector', next + 'px'); };
	splitter.addEventListener('pointerdown', event => { start = event.clientX; width = inspector.getBoundingClientRect().width; splitter.setPointerCapture(event.pointerId); splitter.addEventListener('pointermove', onMove); });
	splitter.addEventListener('pointerup', event => { splitter.releasePointerCapture(event.pointerId); splitter.removeEventListener('pointermove', onMove); persist(); });
	splitter.addEventListener('keydown', event => {
		const current = inspector.getBoundingClientRect().width;
		if (event.key === 'ArrowLeft') document.documentElement.style.setProperty('--inspector', Math.min(window.innerWidth * 0.7, current + 24) + 'px');
		if (event.key === 'ArrowRight') document.documentElement.style.setProperty('--inspector', Math.max(260, current - 24) + 'px');
		persist();
	});
})();

const CHANGE_MARK = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', removed: 'D', moved: 'M', create: 'A', replace: 'M', delete: 'D' };
function changeRow(kind, label, extra, onclick, title, openAt, restore) {
	return el('li', { class: onclick ? 'click' : '', onclick, title, tabindex: onclick ? 0 : undefined, onkeydown: onclick ? event => {
		if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onclick(); }
	} : undefined }, [
		el('span', { class: 'mark ' + kind, text: CHANGE_MARK[kind] || '•', 'aria-label': kind, title: kind }),
		el('span', { class: 'text', text: label }),
		extra ? el('span', { class: 'lines', text: extra }) : null,
		restore ? el('button', { type: 'button', class: 'open-at', text: 'Restore', title: 'Plan a restore of just this file', 'aria-label': 'Restore only ' + label, onclick: event => { event.stopPropagation(); restore(); } }) : null,
		openAt ? el('button', { type: 'button', class: 'open-at', text: 'Open', title: 'Open the file as it was in this revision (read-only)', 'aria-label': 'Open ' + label + ' as it was in this revision', onclick: event => { event.stopPropagation(); openAt(); } }) : null,
	]);
}
function section(title, countText, open, children) {
	const box = el('details', open ? { open: true } : {}, [el('summary', {}, [el('span', { text: title }), el('span', { class: 'count', text: countText })])].concat(children));
	return box;
}

function changedCount(count, singular) {
	return count + ' ' + singular + (count === 1 ? '' : 's');
}

function renderInspector() {
	inspector.replaceChildren();
	if (selected === 'working' && state.working && visible[0] && visible[0].working) { renderWorkingInspector(); return; }
	const summary = visible.find(r => r.id === selected) || (state.history && state.history.revisions.find(r => r.id === selected));
	if (!summary) {
		inspector.append(el('div', { class: 'inspect-empty' }, [
			el('p', { text: 'Select a revision to see what it changed. Shift+click a second revision to compare the two.' }),
			el('ol', {}, [
				el('li', { text: 'Pick a change in the graph. Each one holds the design right after it.' }),
				el('li', { text: 'Go to before it, go to just after it, or bring back only what it deleted.' }),
				el('li', { text: 'Read the plan. Nothing changes yet.' }),
				el('li', { text: 'Click Restore now. Your current files are saved as a checkpoint first, so you can undo it.' }),
			]),
			el('button', { type: 'button', class: 'action secondary', onclick: () => toggleGuide(true), text: 'How restore works' }),
		]));
		return;
	}
	const r = detail && detail.id === summary.id ? detail : summary;
	const head = state.history && state.history.headRevisionId;
	const isHead = r.id === head;
	inspector.append(el('h2', { text: r.name && r.name !== r.label ? r.name + ' — ' + titleOf(r) : titleOf(r) }));
	inspector.append(el('p', { class: 'byline', text: [r.originText, when(r.createdMs) + ' (' + fullTime(r.createdMs) + ')', '#' + r.sequence].filter(Boolean).join(' · ') }));
	if (r.description) inspector.append(el('p', { class: 'desc', text: r.description }));
	const explain = el('p', { class: 'explain', text: explainRevision(r, isHead) });
	explain.style.borderLeftColor = nodeColor({ ...r, deletedCount: r.deletedCount || summary.deletedCount });
	inspector.append(explain);
	if (!plan) inspector.append(renderChoices(r, isHead));
	const actions = el('div', { class: 'actions top' }, [
		r.changes.length ? el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'changes', from: 'parent', to: r.id }), text: 'What changed', title: 'Every file this revision changed, in the multi-file diff editor' }) : null,
		isHead ? null : el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'changes', from: r.id, to: 'working' }), text: 'Compare with now', title: 'This revision against the files on disk, in the multi-file diff editor' }),
		el('button', { type: 'button', class: 'action secondary', onclick: () => setPicking(true), text: 'Compare with…', title: 'Then click another revision in the graph (or Shift+click it)' }),
		el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'name', revisionId: r.id }), text: r.name ? 'Rename snapshot' : 'Name as snapshot', title: 'Give this revision a name so it is easy to find and is never cleaned up' }),
	]);
	inspector.append(actions);
	if (plan) {
		const box = renderPlan(r);
		inspector.append(box);
		if (scrollPlan) { scrollPlan = false; requestAnimationFrame(() => { box.scrollIntoView({ block: 'nearest' }); const radio = box.querySelector('input:checked'); if (radio) radio.focus(); }); }
	}
	if (state.comparison) inspector.append(renderComparison());
	if (detailError) inspector.append(el('p', { class: 'inspect-loading', role: 'status', text: 'Could not load the files in this revision. ' + detailError }));
	else if (!(detail && detail.id === r.id)) inspector.append(el('p', { class: 'inspect-loading', role: 'status', text: 'Loading the files in this revision…' }));
	const totals = lineTotals(r);
	const canvasChanged = r.subsystems.includes('canvas');
	if (r.changes.length || r.resources.length || canvasChanged || r.layoutOnly) {
		inspector.append(el('div', { class: 'revision-summary', 'aria-label': 'Changes in this revision' }, [
			r.changes.length ? el('span', { text: changedCount(r.changes.length, 'file') + ' changed' }) : null,
			r.resources.length ? el('span', { text: changedCount(r.resources.length, 'resource') + ' changed' }) : null,
			totals.added || totals.removed ? el('span', { text: '+' + totals.added + ' / −' + totals.removed + ' lines' }) : null,
			canvasChanged || r.layoutOnly ? el('span', { text: r.layoutOnly ? 'Canvas layout only' : 'Canvas layout changed' }) : null,
		]));
	}

	const parent = r.parentId && state.history ? state.history.revisions.find(item => item.id === r.parentId) : undefined;
	const restored = r.restoredFrom && state.history ? state.history.revisions.find(item => item.id === r.restoredFrom) : undefined;
	const meta = el('dl', { class: 'meta' });
	const add = (k, v) => { if (v) meta.append(el('dt', { text: k }), el('dd', { text: v })); };
	add('Architecture', state.history ? state.history.architectureName : '');
	add('Kind', isHead ? 'Current revision' : r.kind === 'checkpoint' ? 'Automatic checkpoint' : r.kind === 'snapshot' ? 'Named snapshot' : r.kind === 'restore' ? 'Restore (' + (r.restoreScope || 'full') + ')' : 'Revision');
	if (titleOf(r) !== r.label) add('Recorded as', r.label);
	add('Operation', r.operation);
	if (r.agent) add('Agent', r.agent.source + (r.agent.task ? ' · ' + r.agent.task : '') + (r.agent.outcome ? ' · ' + r.agent.outcome : ''));
	add('Resources stored', String(r.resourceCount));
	add('Files stored', String(r.fileCount));
	add('Parent', parent ? '#' + parent.sequence + ' ' + parent.label : r.parentId ? r.parentId.slice(0, 8) + ' (older history)' : 'None (first revision)');
	if (restored) add('Restored from', '#' + restored.sequence + ' ' + restored.label);
	add('Id', r.id.slice(0, 12));
	add('Code', r.authoring === 'manual' ? 'Written by hand in the code editor' : r.authoring === 'generated' ? 'Generated by the canvas' : '');
	const revisionDetails = section('Revision information', '', false, [meta, el('div', { class: 'actions inline' }, [
		isHead ? null : el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'compare', from: r.id, to: 'working' }), text: 'Compare resources with now' }),
	])]);

	if (r.changes.length) {
		const rows = r.changes.map(change => {
			const label = change.change === 'renamed' ? change.from + ' → ' + change.path : change.path;
			const lines = [change.addedLines ? '+' + change.addedLines : '', change.removedLines ? '−' + change.removedLines : ''].filter(Boolean).join(' ');
			const openDiff = () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: change.path, against: 'parent' });
			const openAt = change.change === 'modified' ? () => vscode.postMessage({ type: 'openAt', revisionId: r.id, fileName: change.path }) : undefined;
			const restore = change.change === 'modified' && !isHead ? () => restoreFile(change.path) : undefined;
			return changeRow(change.change, label, lines, openDiff, 'Open the change in the diff editor', openAt, restore);
		});
		inspector.append(section('Changed files', String(rows.length), true, [el('ul', { class: 'revision-changes' }, rows)]));
	}

	const canvasItems = [];
	if (r.layoutOnly) canvasItems.push(changeRow('modified', 'Layout only: nothing in Terraform changed'));
	else if (r.subsystems.includes('canvas')) canvasItems.push(changeRow('modified', 'Canvas layout changed with this revision'));
	if (r.hasCanvas) canvasItems.push(changeRow('modified', 'Compare canvas layout with the current one', '', () => vscode.postMessage({ type: 'compareCanvas', revisionId: r.id }), 'Shows which resources moved. Does not change the canvas.'));
	if (canvasItems.length) inspector.append(section('Canvas', r.subsystems.includes('canvas') ? 'changed' : 'stored', r.layoutOnly, canvasItems));

	const resourceItems = [];
	for (const change of r.resources) {
		resourceItems.push(changeRow(change.change, change.change === 'renamed' && change.from ? change.from + ' → ' + change.address : change.address, change.file || ''));
		if (change.attributes?.length) resourceItems.push(el('li', { class: 'resource-attributes' }, change.attributes.map(attribute => el('div', { class: 'attr' }, [
			el('strong', { text: attribute.path }),
			attribute.before !== undefined ? el('div', { class: 'attribute-value' }, [el('span', { text: 'Before' }), el('code', { class: 'before', text: attribute.before })]) : null,
			attribute.after !== undefined ? el('div', { class: 'attribute-value' }, [el('span', { text: 'After' }), el('code', { class: 'after', text: attribute.after })]) : null,
		]))));
	}
	if (resourceItems.length) inspector.append(section('Changed resources', String(r.resources.length), r.resources.length <= 20, [el('ul', { class: 'revision-changes' }, resourceItems)]));
	if (!r.changes.length && !resourceItems.length && !canvasChanged && !r.layoutOnly) inspector.append(el('p', { class: 'status', text: r.kind === 'checkpoint' ? 'This checkpoint stores the current files and layout.' : 'No file, resource or layout changed in this revision.' }));
	inspector.append(revisionDetails);
	if (detail && detail.id === r.id && detail.files) {
		inspector.append(section('Stored files', String(detail.files.length), false, [el('ul', { class: 'revision-changes' }, detail.files.map(file => changeRow('modified', file.name, Math.ceil(file.bytes / 1024) + ' KB', () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: file.name, against: 'current' }), 'Compare this file with the current file', () => vscode.postMessage({ type: 'openAt', revisionId: r.id, fileName: file.name }), isHead ? undefined : () => restoreFile(file.name))))]));
		if (detail.unparsedFiles && detail.unparsedFiles.length) inspector.append(el('div', { class: 'finding', text: 'These files had syntax errors when recorded, so their resources are not listed: ' + detail.unparsedFiles.join(', ') }));
	}

}

let scrollPlan = false;
let planTarget, planSide = 'after';
function titleOf(r) { return r.title || r.label; }
function shortTitle(r) { return r.name || titleOf(r).replace(/^((?:Deleted|Added|Edited|Renamed) \\d+ \\w+): .*$/, '$1'); }
function laterCount(r) {
	if (!state.history) return 0;
	return state.history.revisions.filter(item => item.sequence > r.sequence && item.kind !== 'checkpoint').length;
}
/** The choices for one change, each saying what happens to the change itself and to later work. */
function renderChoices(r, isHead) {
	const box = el('div', { class: 'choices', role: 'group', 'aria-label': 'Where to go' });
	const later = laterCount(r);
	const laterText = later ? (later === 1 ? 'The 1 later change' : 'The ' + later + ' later changes') + ' will be undone too, but ' + (later === 1 ? 'stays' : 'stay') + ' in this list.' : '';
	const choice = (cls, title, hint, onclick) => box.append(el('button', { type: 'button', class: 'choice ' + cls, disabled: busy, onclick }, [el('strong', { text: title }), el('span', { text: hint })]));
	if (r.kind === 'checkpoint' || r.kind === 'snapshot') {
		if (!isHead) choice('primary', r.kind === 'snapshot' ? 'Go to this snapshot' : 'Go back to this safety copy', ['The whole design as it was then.', laterText].filter(Boolean).join(' '), () => openPlan('full'));
		return box;
	}
	if (r.deletedCount) choice('primary', 'Bring back what was deleted', (r.deletedCount === 1 ? 'Puts the 1 deleted item' : 'Puts the ' + r.deletedCount + ' deleted items') + ' back and keeps every other edit, before and after.', () => vscode.postMessage({ type: 'bringBack', revisionId: r.id }));
	if (isHead && r.kind === 'restore') choice('primary', 'Undo this restore', 'Puts the design back as it was just before you restored.', () => vscode.postMessage({ type: 'undoRestore', revisionId: r.id }));
	else if (r.parentId) choice(r.deletedCount ? '' : 'primary', 'Go to before this change', ['Undoes this change.', laterText].filter(Boolean).join(' '), () => openPlan('full', r.parentId, 'before'));
	if (!isHead) choice(r.deletedCount || r.parentId ? '' : 'primary', 'Go to just after this change', ['Keeps this change.', laterText].filter(Boolean).join(' '), () => openPlan('full'));
	return box;
}
function explainRevision(r, isHead) {
	if (isHead) return 'You are here. This is your design now.';
	if (r.kind === 'checkpoint') return 'A safety copy, taken automatically just before a restore. Go back to it to undo that restore.';
	if (r.kind === 'snapshot') return 'This point holds the whole design as it was when you named it: Terraform files and canvas.';
	if (r.deletedCount) return 'This point is the design right after the delete, so the deleted items are already gone in it.';
	if (r.layoutOnly) return 'Only positions or drawings changed here. This point still holds the whole design as it was right after: Terraform files and canvas.';
	return 'This point holds the whole design as it was right after this change: Terraform files and canvas.';
}
let scopeChoice = 'full';
let filesChoice = [];
function restoreFile(name) {
	const r = visible.find(item => item.id === selected);
	if (!r || (state.history && r.id === state.history.headRevisionId)) return;
	planTarget = r.id; planSide = 'after';
	scopeChoice = 'files'; filesChoice = [name];
	plan = { draft: true };
	scrollPlan = true;
	renderInspector();
	requestPlan();
}
function openPlan(scope, target, side) {
	const r = visible.find(item => item.id === selected);
	if (!r || (!target && state.history && r.id === state.history.headRevisionId)) return;
	planTarget = target || r.id; planSide = side || 'after';
	scopeChoice = scope; filesChoice = [];
	plan = { draft: true };
	scrollPlan = true;
	renderInspector();
	requestPlan();
}
function requestPlan() {
	busy = true;
	vscode.postMessage({ type: 'plan', revisionId: planTarget || selected, scope: scopeChoice, files: filesChoice });
}

function renderPlan(r) {
	const box = el('div', { class: 'plan', role: 'region', 'aria-label': 'Restore plan' });
	box.append(el('h3', { text: plan.targetRevisionId && plan.targetRevisionId !== r.id || planSide === 'before' ? 'Go to before #' + r.sequence + ' “' + shortTitle(r) + '”' : 'Go to just after #' + r.sequence + ' “' + shortTitle(r) + '”' }));
	box.append(el('p', { class: 'step', text: 'Step 1 of 2: choose what to bring back. Step 2: check the list below and click Restore now.' }));
	const scopes = [
		['full', 'Everything', 'Code, files and canvas layout'],
		['code', 'Code only', 'Terraform files; the canvas layout stays'],
		['canvas', 'Canvas only', 'Positions and drawings; no file is written'],
		['files', 'Chosen files', 'Only the files you tick'],
	];
	const scopeBox = el('div', { class: 'scope', role: 'radiogroup', 'aria-label': 'What to restore' });
	for (const [value, label, hint] of scopes) {
		const input = el('input', { type: 'radio', name: 'scope', value, checked: scopeChoice === value, onchange: () => { scopeChoice = value; if (value !== 'files') requestPlan(); else renderInspector(); } });
		scopeBox.append(el('label', {}, [input, el('span', { text: label }), el('span', { class: 'hint', text: hint })]));
		if (value === 'files' && scopeChoice === 'files' && detail && detail.id === r.id) {
			const names = Array.from(new Set(detail.files.map(f => f.name).concat(r.changes.flatMap(c => c.from ? [c.path, c.from] : [c.path])).concat(state.history.pendingChanges.map(c => c.path)).concat((state.currentFiles || []))));
			const pick = el('div', { class: 'filepick' });
			for (const name of names) {
				pick.append(el('label', {}, [el('input', { type: 'checkbox', checked: filesChoice.includes(name), onchange: event => { filesChoice = event.target.checked ? filesChoice.concat(name) : filesChoice.filter(n => n !== name); if (filesChoice.length) requestPlan(); } }), el('span', { text: name })]));
			}
			scopeBox.append(pick);
		}
	}
	box.append(scopeBox);
	if (plan.draft || !plan.planToken) {
		box.append(el('p', { class: 'status', text: scopeChoice === 'files' && !filesChoice.length ? 'Tick the files to restore.' : 'Working out what this restore would change…' }));
		return box;
	}
	box.append(el('p', { text: plan.sentence }));
	const ops = plan.fileOperations.map(op => changeRow(op.op, op.name, op.op === 'replace' ? '+' + op.addedLines + ' −' + op.removedLines : '', op.op === 'delete' ? undefined : () => vscode.postMessage({ type: 'diff', revisionId: plan.targetRevisionId, fileName: op.name, against: 'current' }), 'Preview: the file now vs. after the restore'));
	if (ops.length) box.append(section('Files this changes', String(ops.length), true, [el('ul', {}, ops)]));
	if (plan.resourceChanges.length) box.append(section('Resources this changes', String(plan.resourceChanges.length), plan.resourceChanges.length <= 12, [el('ul', {}, plan.resourceChanges.map(c => changeRow(c.change, c.change === 'renamed' && c.from ? c.from + ' → ' + c.address : c.address, c.file || '')))]));
	for (const finding of plan.findings) box.append(el('div', { class: 'finding ' + finding.severity, role: finding.severity === 'blocking' ? 'alert' : undefined, text: finding.message + (finding.address ? ' (' + finding.address + ')' : '') + (finding.file ? ' — ' + finding.file : '') }));
	box.append(el('p', { class: 'status', text: 'Your current files are saved as a checkpoint first, so you can undo this. It only changes files on this computer. It never runs Terraform, changes state or touches your cloud.' }));
	box.append(el('div', { class: 'actions' }, [
		el('button', { type: 'button', class: 'action', disabled: plan.blocked || busy, onclick: () => { busy = true; renderInspector(); vscode.postMessage({ type: 'apply', planToken: plan.planToken }); }, text: plan.blocked ? 'Cannot restore' : 'Restore now' }),
		el('button', { type: 'button', class: 'action secondary', onclick: () => { plan = undefined; renderInspector(); }, text: 'Cancel' }),
	]));
	return box;
}

function renderComparison() {
	const c = state.comparison;
	const box = el('div', { class: 'plan', role: 'region', 'aria-label': 'Comparison' });
	box.append(el('h3', { text: 'Compare ' + (c.fromLabel || 'current') + ' → ' + (c.toLabel || 'current') }));
	if (!c.fileChanges.length && !c.resourceChanges.length && !c.canvas.changed) box.append(el('p', { text: 'No difference in code or files.' }));
	if (c.fileChanges.length) box.append(section('Files', String(c.fileChanges.length), true, [el('ul', {}, c.fileChanges.map(f => changeRow(f.change, f.change === 'renamed' ? f.from + ' → ' + f.path : f.path, '+' + f.addedLines + ' −' + f.removedLines, f.change === 'deleted' ? undefined : () => vscode.postMessage({ type: 'diffPair', from: c.from, to: c.to, fileName: f.path, fromName: f.from || f.path }))))]));
	if (c.resourceChanges.length) {
		const items = [];
		for (const change of c.resourceChanges) {
			items.push(changeRow(change.change, change.change === 'renamed' && change.from ? change.from + ' → ' + change.address : change.address, change.file || ''));
			for (const a of change.attributes || []) items.push(el('div', { class: 'attr' }, [el('div', { text: a.path }), a.before !== undefined ? el('div', { class: 'before', text: a.before }) : null, a.after !== undefined ? el('div', { class: 'after', text: a.after }) : null]));
		}
		box.append(section('Resources', String(c.resourceChanges.length), true, items));
	}
	if (c.canvasDifference) {
		const d = c.canvasDifference;
		box.append(section('Canvas', d.moved.length + d.added.length + d.removed.length + (d.drawingsChanged ? 1 : 0) + '', true, [el('ul', {}, [
			d.moved.length ? changeRow('moved', d.moved.length + ' resources moved') : null,
			d.added.length ? changeRow('added', d.added.length + ' placed') : null,
			d.removed.length ? changeRow('removed', d.removed.length + ' no longer placed') : null,
			d.drawingsChanged ? changeRow('modified', 'Frames, notes or drawings changed') : null,
		].filter(Boolean))]));
	}
	box.append(el('div', { class: 'actions' }, [c.fileChanges.length ? el('button', { type: 'button', class: 'action', onclick: () => vscode.postMessage({ type: 'changes', from: c.from, to: c.to }), text: 'Open all in diff view' }) : null, el('button', { type: 'button', class: 'action secondary', onclick: () => { state.comparison = undefined; compareWith = undefined; render(); renderInspector(); }, text: 'Close comparison' })]));
	return box;
}

function renderBanner() {
	const banner = $('banner');
	const h = state.history;
	banner.replaceChildren();
	banner.hidden = true;
	if (state.error) { banner.className = 'banner warning'; banner.hidden = false; banner.append(el('span', { text: state.error })); return; }
	if (!h) return;
	if (h.recovery) {
		banner.className = 'banner warning'; banner.hidden = false;
		banner.append(el('strong', { text: 'A restore was interrupted.' }), el('span', { text: 'Files: ' + h.recovery.files.join(', ') + '. Roll back to how it was before, or finish the restore.' }),
			el('button', { type: 'button', class: 'action', onclick: () => vscode.postMessage({ type: 'recover', mode: 'rollback' }), text: 'Roll back' }),
			el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'recover', mode: 'complete' }), text: 'Finish restore' }));
		return;
	}
	if (state.health) {
		banner.className = 'banner ' + (state.health.ok ? 'info' : 'warning'); banner.hidden = false;
		banner.append(el('span', { text: state.health.text }), el('button', { type: 'button', class: 'action secondary', onclick: () => { state.health = undefined; renderBanner(); render(); }, text: 'Dismiss' }));
		return;
	}
	if (h.corruptRecords) { banner.className = 'banner warning'; banner.hidden = false; banner.append(el('span', { text: h.corruptRecords + ' damaged history records were skipped. They cannot be restored.' })); }
}

window.addEventListener('message', event => {
	const message = event.data;
	if (message.type === 'health') {
		$('verify').disabled = false;
		state.health = { ok: message.ok, text: message.text, damaged: new Set(message.damaged || []) };
		renderBanner();
		render();
		return;
	}
	if (message.type === 'state') {
		state.architectures = message.architectures;
		if (state.architectureId !== message.architectureId) { state.health = undefined; revealed = undefined; }
		state.architectureId = message.architectureId;
		state.history = message.history;
		state.error = message.error;
		state.currentFiles = message.currentFiles;
		state.working = message.working;
		const select = $('architecture');
		select.replaceChildren(...message.architectures.map(a => el('option', { value: a.architectureId, selected: a.architectureId === message.architectureId, text: a.name + (a.open ? ' (open)' : '') })));
		if (message.selectRevisionId) selected = message.selectRevisionId;
		if (message.revealRevisionId) revealed = message.revealRevisionId;
		if (typeof message.query === 'string') { filter.query = message.query; $('query').value = message.query; persist(); }
		if (state.history && selected && !state.history.revisions.some(r => r.id === selected)) selected = undefined;
		if (state.history && !selected && state.history.revisions.length) selected = state.history.revisions[0].id;
		busy = false; plan = undefined; planTarget = undefined; planSide = 'after'; detailError = undefined; state.comparison = undefined;
		renderBanner(); renderSaveState(); applyFilter();
		// File History: land on the newest revision that touched the file.
		if (typeof message.query === 'string' && message.query && !message.selectRevisionId && visible.length && !visible.some(r => r.id === selected)) selected = visible[0].id;
		renderInspector();
		if (selected) vscode.postMessage({ type: 'select', revisionId: selected, quiet: true });
		const index = visible.findIndex(r => r.id === selected);
		if (message.selectRevisionId && index >= 0) viewport.scrollTop = Math.max(0, index * ROW - viewport.clientHeight / 2);
	} else if (message.type === 'detail') {
		if (message.revision && message.revision.id === selected) { detail = message.revision; detailError = undefined; renderInspector(); }
	} else if (message.type === 'detailError') {
		if (message.revisionId === selected) { detail = undefined; detailError = message.message; renderInspector(); }
	} else if (message.type === 'plan') {
		busy = false;
		if (message.plan && message.plan.targetRevisionId === (planTarget || selected)) { plan = message.plan; renderInspector(); }
		else if (message.error) { plan = undefined; renderInspector(); }
	} else if (message.type === 'comparison') {
		state.comparison = message.comparison; renderInspector();
	} else if (message.type === 'busy') {
		busy = message.busy; renderInspector();
	} else if (message.type === 'working') {
		state.working = message.working;
		renderSaveState(); applyFilter();
		if (selected === 'working') { if (visible[0] && visible[0].working) renderInspector(); else select(state.history && state.history.headRevisionId || (visible[0] && visible[0].id)); }
	} else if (message.type === 'focusRevision') {
		select(message.revisionId);
	} else if (message.type === 'startRestore') {
		select(message.revisionId);
		openPlan('full');
	}
});
vscode.postMessage({ type: 'ready' });
})();
`;
