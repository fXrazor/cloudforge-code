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
			<li><b>Pick a change</b> in the graph. Each row is one save, snapshot or restore, and holds your whole design as it was <b>right after</b> that change. So the row that says “Deleted 2 resources” is the design with them already gone. The inspector on the right shows the files, code lines, resources and canvas layout it changed. <b>Lines</b> shows the changed lines there; click a file to see them in the diff editor, or <b>Open</b> to read the file as it was.</li>
			<li><b>Choose where to go.</b> <b>Go to before this change</b> undoes it and everything after it. <b>Go to just after this change</b> keeps it and undoes only what came later. If the change deleted something, <b>Bring back what was deleted</b> puts only that back and keeps every other edit. For the first two, choose what to bring back: <b>Everything</b> (code, files and canvas), <b>Code only</b>, <b>Chosen files</b>, or <b>Canvas only</b> (layout and board, no Terraform change). To put back a <b>single resource</b>, use the buttons beside it under Changed resources, or open <b>Everything in this revision</b>.</li>
			<li><b>Read the plan.</b> It lists every file that will be added, replaced or removed, with line counts. Click any file to preview the file now against the file after the restore. Nothing has changed yet.</li>
			<li><b>Click Restore now.</b> CloudForge first saves your current files as a checkpoint, then writes the files, then checks them and records a new <b>Restore</b> revision at the top of the graph.</li>
			<li><b>Changed your mind?</b> Select that Restore revision and click <b>Undo this restore</b>, or restore the checkpoint just below it. The old revisions are never deleted by a restore.</li>
		</ol>
		<p class="guide-rules"><b>What a restore never does:</b> run Terraform, change anything deployed in the cloud, touch Terraform state, credentials or other architectures. <b>Before you restore:</b> save or discard unsaved canvas and editor changes; a restore will not overwrite unsaved work. If CloudForge closes during a restore, it offers to roll back or finish when you reopen the architecture.</p>
		<p class="guide-rules"><b>Graph and search:</b> dashed arrows point from a restore to its source revision. Type <kbd>/</kbd> to search revisions, files and resources. Shift+click a second revision to compare two. Click an activity day to jump to it. Arrow keys, Page Up/Down, Home and End move through revisions, <kbd>[</kbd> and <kbd>]</kbd> step through one kind of change, and <kbd>c</kbd> goes to the current one. <b>History</b> beside a resource shows only the changes to that resource, also from before it was renamed.</p>
	</section>
	<main class="main">
		<section class="graph" aria-label="Revision graph">
			<div class="tools" role="toolbar" aria-label="Explore the graph">
				<select id="by" aria-label="Made by" title="Show changes made by">
					<option value="">Made by anyone</option><option value="user">Made by you</option><option value="ai">Made by AI</option><option value="import">Imports</option><option value="restore">Restores</option><option value="external">Edits outside CloudForge</option><option value="system">Automatic</option>
				</select>
				<select id="since" aria-label="Period" title="Show changes from">
					<option value="0">Any time</option><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
				</select>
				<button type="button" class="chip trail" id="trail" hidden title="Show all changes again"></button>
				<span class="divider" aria-hidden="true"></span>
				<button type="button" class="tool" id="jumpCurrent" title="Go to the current revision ( c )">Current</button>
				<span class="jump" role="group" aria-label="Step through one kind of change">
					<button type="button" class="tool" id="jumpNewer" title="Newer one ( [ )" aria-label="Newer one of this kind">&#x25B2;</button>
					<select id="jumpKind" aria-label="Kind of change to step through" title="Step through one kind of change">
						<option value="snapshot">Snapshots</option><option value="restore">Restores</option><option value="ai">AI changes</option><option value="delete">Deletes</option><option value="import">Imports</option><option value="day">Days</option>
					</select>
					<button type="button" class="tool" id="jumpOlder" title="Older one ( ] )" aria-label="Older one of this kind">&#x25BC;</button>
				</span>
				<span class="jump-status" id="jumpStatus" role="status" aria-live="polite"></span>
				<span class="spacer"></span>
				<button type="button" class="tool" id="fold" title="Show three or more layout changes in a row as one line">Fold layout changes</button>
				<button type="button" class="tool" id="density" title="Taller rows that also name the files and resources">Detailed rows</button>
				<span class="divider" aria-hidden="true"></span>
				<span class="jump" role="group" aria-label="Place of the details">
					<button type="button" class="tool" data-dock="right" title="Details on the right">Right</button>
					<button type="button" class="tool" data-dock="bottom" title="Details below the graph">Below</button>
					<button type="button" class="tool" data-dock="hidden" title="Only the graph">Hide details</button>
				</span>
			</div>
			<div class="minimap-wrap" id="minimapWrap" hidden>
				<span class="minimap-label">Activity</span>
				<span class="minimap-range" id="minimapFrom"></span>
				<div class="minimap" id="minimap" role="group" aria-label="Revisions per day. Click a day to jump to it."></div>
				<span class="minimap-range" id="minimapTo"></span>
			</div>
			<div class="graph-head" aria-hidden="true"><span class="h-lane">Graph</span><span class="h-refs">Tags</span><span class="h-label">Revision</span><span class="h-author">By</span><span class="h-changes" title="Lines added and removed">Lines</span><span class="h-time">When</span><span class="h-id">Id</span></div>
			<div class="graph-body">
			<div class="viewport" id="viewport" tabindex="0" role="listbox" aria-label="Revisions, newest first" aria-activedescendant="">
				<div class="spacer-rows" id="spacer"></div>
				<svg class="lanes" id="lanes" aria-hidden="true"></svg>
				<div class="rows" id="rows"></div>
				<button type="button" class="more" id="more" hidden>Load older revisions</button>
			</div>
			<canvas class="overview" id="overview" title="The whole history. Click or drag to go there." aria-hidden="true"></canvas>
			</div>
			<div class="empty" id="empty" hidden></div>
			<footer class="footer"><span id="footerText"></span><button type="button" class="link" id="cleanUpOpen">Clean up history…</button></footer>
		</section>
		<div class="splitter" id="splitter" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Resize inspector"></div>
		<aside class="inspector" id="inspector" aria-label="Revision inspector">
			<div id="inspectorBody"><div class="inspect-empty">Select a revision to see what it changed.</div></div>
		</aside>
	</main>
</div>
<dialog id="cleanUp" aria-labelledby="cleanUpTitle">
	<h2 id="cleanUpTitle">Clean up history</h2>
	<p id="cleanUpSize"></p>
	<fieldset>
		<legend>Remove</legend>
		<label><input type="checkbox" value="layout" checked><span><b>Layout-only changes</b><small>Points where only positions or drawings changed</small></span></label>
		<label><input type="checkbox" value="checkpoints"><span><b>Safety copies</b><small>Taken before a restore. Your newest restores can still be undone</small></span></label>
		<label><input type="checkbox" value="daily"><span><b>All but the last of each day</b><small>One point per day stays</small></span></label>
		<label><input type="checkbox" value="all"><span><b>Everything that may go</b><small>Only what is listed below as staying is left</small></span></label>
	</fieldset>
	<label class="age">Only when older than <select id="cleanUpAge"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="0">any age</option></select></label>
	<div class="cleanup-result" id="cleanUpResult" role="status" aria-live="polite"></div>
	<p class="status">Named snapshots and the current revision always stay. Your design, its files and anything deployed are not touched. You cannot go back to a removed point afterwards.</p>
	<div class="actions"><button type="button" class="action danger" id="cleanUpApply" disabled>Remove</button><button type="button" class="action secondary" id="cleanUpCancel">Cancel</button></div>
</dialog>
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
.rows { user-select: none; position: absolute; left: 0; right: 0; top: 0; }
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
.inspector .action.secondary, dialog .action.secondary { background: transparent; color: var(--vscode-foreground); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--vscode-foreground) 28%, transparent); }
.inspector .action.secondary:hover, dialog .action.secondary:hover { background: var(--vscode-list-hoverBackground); }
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
.tools { display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-bottom: 1px solid var(--vscode-panel-border, transparent); font-size: 11px; overflow-x: auto; scrollbar-width: none; }
.tools > * { flex: 0 0 auto; }
.tools .spacer { flex: 1 1 0; }
.tools select, .tool { height: 22px; font-size: 11px; border-radius: 3px; }
.tools select, .age select { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); padding: 0 4px; }
.tool { background: transparent; border: 1px solid transparent; padding: 0 7px; cursor: pointer; white-space: nowrap; }
.tool:hover { background: var(--vscode-toolbar-hoverBackground); }
.tool[aria-pressed="true"] { background: color-mix(in srgb, var(--lane-1) 18%, transparent); border-color: color-mix(in srgb, var(--lane-1) 45%, transparent); }
.jump { display: inline-flex; gap: 2px; align-items: center; }
.jump-status { color: var(--vscode-descriptionForeground); }
.chip.trail { background: var(--vscode-button-background); color: var(--vscode-button-foreground); max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
.graph-body { flex: 1; min-height: 0; display: flex; }
.graph-head { padding-right: 14px; }
.graph-body .viewport { min-width: 0; scrollbar-width: none; }
.graph-body .viewport::-webkit-scrollbar { display: none; }
.overview { flex: 0 0 14px; width: 14px; height: 100%; cursor: pointer; border-left: 1px solid var(--vscode-panel-border, transparent); touch-action: none; }
.footer { display: flex; align-items: center; gap: 10px; padding: 3px 10px; border-top: 1px solid var(--vscode-panel-border, transparent); font-size: 11px; color: var(--vscode-descriptionForeground); }
.link { background: transparent; border: 0; padding: 0; color: var(--vscode-textLink-foreground); cursor: pointer; }
.link:hover { text-decoration: underline; }
.row.day-start { border-top: 1px solid color-mix(in srgb, var(--vscode-foreground) 16%, transparent); }
.row.day-start .time { font-weight: 600; color: var(--vscode-foreground); }
.row.fold-row .text { color: var(--vscode-descriptionForeground); font-style: italic; }
.row .label .second { display: none; }
body.detailed .row .label { flex-wrap: wrap; align-content: center; gap: 2px 6px; }
body.detailed .row .label .second { display: block; flex: 1 0 100%; font-size: 11px; line-height: 1.2; color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
body.detailed .row .label .text { max-width: 100%; }
body.dock-bottom .main { flex-direction: column; }
body.dock-bottom .graph { flex: 1 1 0; min-height: 0; }
body.dock-bottom .inspector { width: auto; max-width: none; height: var(--inspector-height, 42vh); flex: none; border-left: 0; border-top: 1px solid var(--vscode-panel-border, transparent); }
body.dock-bottom #inspectorBody { columns: 2 420px; column-gap: 24px; }
body.dock-bottom #inspectorBody > * { break-inside: avoid; }
body.dock-bottom #inspectorBody > details.long { break-inside: auto; }
body.dock-bottom .splitter { width: auto; height: 4px; cursor: row-resize; }
body.dock-hidden .inspector, body.dock-hidden .splitter { display: none; }
.inspector li .open-at { white-space: nowrap; margin: 0; }
.row-buttons { flex: 0 0 auto; margin-left: auto; display: inline-flex; gap: 2px; }
.inspector li.has-buttons .text { flex: 1 1 auto; max-width: 100%; }
.inspector li.code { display: block; padding: 0 14px 8px; }
.code-lines { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); border-radius: 3px; overflow-x: auto; max-height: 360px; font-family: var(--vscode-editor-font-family); font-size: 11px; line-height: 1.5; background: var(--vscode-editor-background); }
.code-lines > div { display: grid; grid-template-columns: 34px 34px 14px 1fr; white-space: pre; min-width: max-content; }
.code-lines .no { text-align: right; padding-right: 6px; color: var(--vscode-editorLineNumber-foreground, var(--vscode-descriptionForeground)); user-select: none; }
.code-lines .added { background: color-mix(in srgb, var(--stat-added) 16%, transparent); }
.code-lines .removed { background: color-mix(in srgb, var(--stat-removed) 16%, transparent); }
.code-lines .gap { display: block; padding: 0 8px; color: var(--vscode-descriptionForeground); background: color-mix(in srgb, var(--vscode-foreground) 5%, transparent); }
.canvas-map { margin: 2px 14px 8px; }
.canvas-map svg { display: block; width: 100%; height: 220px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); border-radius: 3px; background: var(--vscode-editor-background); }
.canvas-map.large svg { height: 70vh; }
.map-tools { display: flex; gap: 4px; margin-bottom: 4px; font-size: 11px; }
.map-tools .spacer { flex: 1; }
.map-legend { display: flex; flex-wrap: wrap; gap: 2px 12px; margin-top: 4px; font-size: 11px; color: var(--vscode-descriptionForeground); }
.map-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
.blocks-filter { margin: 0 14px 6px; }
.blocks-filter input { width: 100%; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; padding: 3px 6px; }
dialog { width: min(480px, 92vw); color: var(--vscode-foreground); background: var(--vscode-editorWidget-background, var(--vscode-editor-background)); border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 6px; padding: 14px 16px; }
dialog::backdrop { background: rgb(0 0 0 / 40%); }
dialog h2 { margin: 0 0 4px; font-size: 15px; }
dialog p { margin: 4px 0 8px; }
dialog fieldset { border: 0; padding: 0; margin: 0 0 8px; display: grid; gap: 6px; }
dialog legend { font-weight: 600; margin-bottom: 4px; }
dialog fieldset label { display: grid; grid-template-columns: 18px 1fr; gap: 6px; align-items: start; cursor: pointer; }
dialog small { display: block; color: var(--vscode-descriptionForeground); }
dialog .status, dialog .actions { padding-left: 0; padding-right: 0; }
.cleanup-result { margin: 10px 0 4px; padding: 8px 10px; border-left: 3px solid var(--lane-1); background: var(--vscode-textBlockQuote-background, transparent); line-height: 1.45; }
@media (max-width: 1100px) { :root { --cols: var(--graph-width, 34px) minmax(32px, 110px) minmax(50px, 1fr) 34px 44px minmax(44px, 70px) 0; } .row .author span:not(.avatar), .h-author { font-size: 0; } .row .id, .h-id { visibility: hidden; } }
@media (max-width: 760px) { .main { flex-direction: column; } .inspector { width: auto; max-width: none; border-left: none; border-top: 1px solid var(--vscode-panel-border); max-height: 50vh; } .splitter { display: none; } :root { --cols: var(--graph-width, 34px) 0 minmax(50px, 1fr) 0 44px 70px 0; } .row .refs, .h-refs { visibility: hidden; } }
@media (prefers-reduced-motion: no-preference) { .row { transition: background-color .08s; } }
`;

// The script is plain browser JavaScript. It never builds HTML from service text.
const SCRIPT = `
(() => {
const vscode = acquireVsCodeApi();
const saved = vscode.getState() || {};
let ROW = 24;
const LANE = 18, PAD = 8, OVERSCAN = 12, R = 5, R_HEAD = 6, R_WIP = 7;
const RESTORE_LANES = [
	{ color: 'var(--lane-7)', dash: '5 3' },
	{ color: 'var(--restore-lane-2)', dash: '2 3' },
	{ color: 'var(--restore-lane-3)', dash: '8 3 2 3' },
];
const $ = id => document.getElementById(id);
const viewport = $('viewport'), rowsEl = $('rows'), lanes = $('lanes'), spacer = $('spacer'), aside = $('inspector'), inspector = $('inspectorBody');
let state = { architectures: [], architectureId: undefined, history: undefined, rows: [], restoreLinks: [], graphWidth: PAD * 2 + LANE };
let filter = { query: saved.query || '', subsystems: saved.subsystems || [], snapshots: !!saved.snapshots, hideLayout: !!saved.hideLayout, by: saved.by || '', days: saved.days || 0, fold: saved.fold !== false };
let view = { detailed: !!saved.detailed, dock: saved.dock || 'right' };
/** The history of one resource: its address and the revisions that touched it. */
let trail;
/** Folded runs of layout changes the person opened. */
const unfolded = new Set();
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
function persist() { vscode.setState({ ...filter, ...view, inspectorHeight: document.documentElement.style.getPropertyValue('--inspector-height'), selected: selected === 'working' ? undefined : selected, architectureId: state.architectureId, inspector: document.documentElement.style.getPropertyValue('--inspector'), guide: !!document.getElementById('guide') && !document.getElementById('guide').hidden }); }
if (saved.inspectorHeight) document.documentElement.style.setProperty('--inspector-height', saved.inspectorHeight);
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
	const since = filter.days ? dayStart(Date.now()) - (filter.days - 1) * DAY : 0;
	const all = state.history ? state.history.revisions : [];
	visible = all.filter(r => {
		if (r.id === revealed) return true;
		if (trail && !trail.ids.has(r.id)) return false;
		if (filter.by && r.origin !== filter.by) return false;
		if (since && r.createdMs < since) return false;
		if (filter.hideLayout && r.layoutOnly) return false;
		if (filter.snapshots && !(r.kind === 'snapshot' || r.kind === 'checkpoint' || r.name)) return false;
		if (filter.subsystems.length && !r.subsystems.some(s => filter.subsystems.includes(s))) return false;
		if (!query) return true;
		const hay = [r.label, r.title || '', r.name || '', r.description || '', r.operation, r.agent ? r.agent.source + ' ' + (r.agent.task || '') : '']
			.concat(r.changes.map(c => c.path), r.resources.map(c => c.address)).join('\\n').toLowerCase();
		return hay.includes(query);
	});
	if (filter.fold && !query && !trail) visible = foldLayout(visible);
	// GitLens-style working row: unsaved or not-yet-recorded saved work sits above the current revision.
	if (state.history && state.working && state.working.tone !== 'clean' && !query && !trail && !filter.by) {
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
	renderFooter();
	more.style.top = (visible.length * ROW) + 'px';
	spacer.style.height = (visible.length * ROW + (more.hidden ? 0 : ROW + 12)) + 'px';
	$('empty').hidden = visible.length > 0;
	$('empty').textContent = !state.history ? '' : state.history.revisions.length === 0
		? 'No revisions yet. Save from the canvas or the code editor, or create a snapshot, and they appear here.'
		: 'No revision matches these filters.';
	render();
	renderMinimap();
}

/** Three or more layout changes in a row take one line, unless one of them is selected or was restored later. */
function foldLayout(list) {
	const restored = new Set(list.map(r => r.restoredFrom).filter(Boolean));
	const head = state.history && state.history.headRevisionId;
	const folds = r => r.layoutOnly && !r.name && r.kind === 'revision' && r.id !== head && r.id !== revealed && !restored.has(r.id);
	const result = [];
	for (let i = 0; i < list.length;) {
		let end = i;
		while (end < list.length && folds(list[end])) end++;
		const run = list.slice(i, end);
		if (run.length >= 3 && !run.some(r => r.id === selected || unfolded.has(r.id))) {
			result.push({ id: 'fold-' + run[0].id, fold: run, label: run.length + ' layout changes', subsystems: [], changes: [], resources: [], kind: 'fold', createdMs: run[0].createdMs });
			i = end;
		} else {
			result.push(...(run.length ? run : [list[i]]));
			i = run.length ? end : i + 1;
		}
	}
	return result;
}
function unfold(row) {
	for (const r of row.fold) unfolded.add(r.id);
	applyFilter();
}
/** The row of a revision, opening the folded run it is in. */
function rowOf(id) {
	const row = visible.find(r => r.fold && r.fold.some(item => item.id === id));
	if (row) unfold(row);
	return visible.findIndex(r => r.id === id);
}
function shown() { return visible.flatMap(r => r.fold || [r]).filter(r => !r.working); }

function sizeText(bytes) { return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB'; }
function renderFooter() {
	const h = state.history;
	$('cleanUpOpen').hidden = !h || h.total < 2;
	if (!h) { $('footerText').textContent = ''; return; }
	const count = shown().length;
	$('footerText').textContent = (count === h.revisions.length ? '' : count + ' shown of ') + (h.total === 1 ? '1 revision' : h.total + ' revisions') + ' · ' + sizeText(h.storageBytes) + ' on this computer';
}

// GitLens-style minimap: revisions per day across the loaded history. Click a day to jump to its newest revision.
const DAY = 86400000;
function dayStart(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function renderMinimap() {
	const box = $('minimap');
	const real = shown().filter(r => r.createdMs);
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
	const index = rowOf(id);
	if (index < 0) return;
	select(id);
	viewport.scrollTop = Math.max(0, index * ROW - viewport.clientHeight / 3);
	viewport.focus();
}

/** The whole history as one strip: a coloured mark per revision and a frame for the part in view. */
const overview = $('overview');
function renderOverview() {
	const width = overview.clientWidth, height = overview.clientHeight, scale = window.devicePixelRatio || 1;
	if (!width || !height) return;
	overview.width = width * scale; overview.height = height * scale;
	const paint = overview.getContext('2d');
	paint.scale(scale, scale);
	const styles = getComputedStyle(document.body);
	const color = value => styles.getPropertyValue(value.replace(/^var\\(|\\)$/g, '')).trim() || styles.color;
	const step = Math.min(ROW, height / Math.max(1, visible.length));
	visible.forEach((r, i) => {
		const big = r.kind === 'restore' || r.kind === 'snapshot' || r.name || r.deletedCount;
		paint.globalAlpha = r.id === selected ? 1 : r.working || r.fold ? .35 : big ? 1 : .55;
		paint.fillStyle = r.working ? styles.color : color(r.fold ? 'var(--restore-lane-3)' : nodeColor(r));
		const thick = Math.max(1, Math.min(4, step - 1));
		paint.fillRect(big || r.id === selected ? 2 : 4, i * step + (step - thick) / 2, big || r.id === selected ? width - 4 : width - 8, thick);
	});
	const total = visible.length * ROW;
	if (total > viewport.clientHeight) {
		paint.globalAlpha = .16;
		paint.fillStyle = styles.color;
		paint.fillRect(0, viewport.scrollTop / ROW * step, width, Math.max(6, viewport.clientHeight / ROW * step));
	}
}
(() => {
	const go = event => {
		const step = Math.min(ROW, overview.clientHeight / Math.max(1, visible.length));
		viewport.scrollTop = (event.offsetY / step) * ROW - viewport.clientHeight / 2;
	};
	overview.addEventListener('pointerdown', event => { overview.setPointerCapture(event.pointerId); go(event); });
	overview.addEventListener('pointermove', event => { if (event.buttons) go(event); });
	overview.addEventListener('wheel', event => { viewport.scrollTop += event.deltaY; }, { passive: true });
})();

const KINDS = {
	snapshot: r => r.kind === 'snapshot' || r.name,
	restore: r => r.kind === 'restore',
	ai: r => r.origin === 'ai',
	delete: r => r.deletedCount,
	import: r => r.origin === 'import',
};
/** Goes to the next revision of the chosen kind: -1 is newer, 1 is older. */
function jump(direction) {
	const kind = $('jumpKind').value;
	const list = shown();
	const from = list.findIndex(r => r.id === selected);
	const first = i => i === 0 || dayStart(list[i].createdMs) !== dayStart(list[i - 1].createdMs);
	for (let i = from + direction; i >= 0 && i < list.length; i += direction) {
		if (kind === 'day' ? first(i) : KINDS[kind](list[i])) { $('jumpStatus').textContent = ''; jumpTo(list[i].id); return; }
	}
	$('jumpStatus').textContent = direction < 0 ? 'No newer one' : state.history && state.history.truncated ? 'No older one loaded yet' : 'No older one';
}
function jumpCurrent() {
	const head = state.history && state.history.headRevisionId;
	if (!head) return;
	if (rowOf(head) < 0) { revealed = head; applyFilter(); }
	jumpTo(head);
}
$('jumpNewer').addEventListener('click', () => jump(-1));
$('jumpOlder').addEventListener('click', () => jump(1));
$('jumpCurrent').addEventListener('click', jumpCurrent);
$('jumpKind').addEventListener('change', () => { $('jumpStatus').textContent = ''; });
for (const [id, key] of [['by', 'by'], ['since', 'days']]) {
	$(id).value = String(filter[key]);
	$(id).addEventListener('change', () => { revealed = undefined; filter[key] = key === 'days' ? Number($(id).value) : $(id).value; persist(); applyFilter(); });
}
$('trail').addEventListener('click', () => { trail = undefined; renderTrail(); applyFilter(); if (rowOf(selected) >= 0) jumpTo(selected); });
function renderTrail() {
	$('trail').hidden = !trail;
	if (trail) $('trail').textContent = 'History of ' + trail.address + '  ✕';
}
function showTrail(address) { vscode.postMessage({ type: 'trail', address }); }

/** Row height, folding and the place of the details. */
function applyView() {
	const top = viewport.scrollTop / ROW;
	ROW = view.detailed ? 42 : 24;
	document.documentElement.style.setProperty('--row', ROW + 'px');
	document.body.classList.toggle('detailed', view.detailed);
	for (const dock of ['bottom', 'hidden']) document.body.classList.toggle('dock-' + dock, view.dock === dock);
	$('splitter').setAttribute('aria-orientation', view.dock === 'bottom' ? 'horizontal' : 'vertical');
	$('density').setAttribute('aria-pressed', String(view.detailed));
	$('fold').setAttribute('aria-pressed', String(filter.fold));
	for (const button of document.querySelectorAll('[data-dock]')) button.setAttribute('aria-pressed', String(button.dataset.dock === view.dock));
	applyFilter();
	viewport.scrollTop = top * ROW;
}
$('density').addEventListener('click', () => { view.detailed = !view.detailed; persist(); applyView(); });
$('fold').addEventListener('click', () => { filter.fold = !filter.fold; unfolded.clear(); persist(); applyView(); });
for (const button of document.querySelectorAll('[data-dock]')) button.addEventListener('click', () => { view.dock = button.dataset.dock; persist(); applyView(); });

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
		if (r.fold) { renderFoldRow(r, i, y, ns, x0); continue; }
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
		const before = visible[i - 1];
		const dayFirst = !before || before.working || dayStart(before.createdMs) !== dayStart(r.createdMs);
		const node = el('div', {
			class: 'row' + (dayFirst && i > realStart ? ' day-start' : '') + (r.id === selected ? ' selected' : '') + (r.id === compareWith ? ' compare' : ''),
			role: 'option', id: 'rev-' + r.id, 'aria-selected': r.id === selected ? 'true' : 'false',
			'data-vscode-context': JSON.stringify({ webviewSection: 'revision', revisionId: r.id, preventDefaultContextMenuItems: true, cloudforgeRevisionKind: r.kind }),
			title: titleOf(r) + (r.description ? '\\n' + r.description : ''),
			onclick: event => select(r.id, event.shiftKey),
			ondblclick: () => vscode.postMessage({ type: 'changes', from: 'parent', to: r.id }),
		}, [
			el('span', {}),
			el('span', { class: 'refs' }, tags),
			el('span', { class: 'label' }, [el('span', { class: 'text', text: titleOf(r) }), subsText ? el('span', { class: 'subsys', text: subsText }) : null, view.detailed ? el('span', { class: 'second', text: secondLine(r) }) : null]),
			el('span', { class: 'author', title: who }, [avatar, el('span', { text: who })]),
			el('span', { class: 'changes' }, [changesBar(totals.added, totals.removed, totalsText)]),
			el('span', { class: 'time', text: rowTime(r.createdMs, dayFirst), title: fullTime(r.createdMs) }),
			el('span', { class: 'id', text: '#' + r.sequence, title: r.id }),
		]);
		node.style.top = (i * ROW) + 'px';
		node.style.setProperty('--node', color);
		rowsEl.append(node);
	}
	viewport.setAttribute('aria-activedescendant', selected ? 'rev-' + selected : '');
	renderOverview();
}
/** The day on the first row of each day and the clock time on the others; today counts back from now. */
function rowTime(ms, dayFirst) {
	if (dayStart(ms) === dayStart(Date.now())) return when(ms);
	return dayFirst ? new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function secondLine(r) {
	const names = r.changes.map(c => c.path).concat(r.resources.map(c => c.address));
	return (r.description ? r.description + ' · ' : '') + (names.length ? names.slice(0, 6).join(', ') + (names.length > 6 ? ' and ' + (names.length - 6) + ' more' : '') : r.layoutOnly ? 'Positions or drawings on the canvas' : r.resourceCount + ' resources in ' + r.fileCount + ' files');
}
function renderFoldRow(r, i, y, ns, x0) {
	const color = 'var(--restore-lane-3)';
	for (const dy of [-5, 0, 5]) {
		lanes.append(svg(ns, 'circle', { cx: x0, cy: y + dy, r: 3, fill: 'var(--vscode-editor-background)' }));
		lanes.append(svg(ns, 'circle', { cx: x0, cy: y + dy, r: 1.8, fill: color }));
	}
	const oldest = r.fold[r.fold.length - 1];
	const node = el('div', { class: 'row fold-row', role: 'option', id: 'rev-' + r.id, 'aria-selected': 'false', title: 'Show these ' + r.fold.length + ' changes', onclick: () => unfold(r) }, [
		el('span', {}), el('span', { class: 'refs' }),
		el('span', { class: 'label' }, [el('span', { class: 'text', text: r.label }), el('span', { class: 'subsys', text: 'show' }), view.detailed ? el('span', { class: 'second', text: fullTime(oldest.createdMs) + ' to ' + fullTime(r.createdMs) }) : null]),
		el('span', { class: 'author' }), el('span', { class: 'changes' }),
		el('span', { class: 'time', text: rowTime(r.createdMs, false), title: fullTime(r.createdMs) }), el('span', { class: 'id', text: '#' + oldest.sequence + '–' + r.fold[0].sequence }),
	]);
	node.style.top = (i * ROW) + 'px';
	rowsEl.append(node);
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
	if (id !== 'working') rowOf(id);
	persist(); render(); renderMinimap(); renderInspector();
	if (id !== 'working') vscode.postMessage({ type: 'select', revisionId: id });
}

function move(delta) {
	if (!visible.length) return;
	let index = visible.findIndex(r => r.id === selected);
	index = index < 0 ? 0 : Math.max(0, Math.min(visible.length - 1, index + delta));
	if (visible[index].fold) {
		const run = visible[index].fold;
		index = rowOf(run[delta > 0 ? 0 : run.length - 1].id);
	}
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
	else if (event.key === '[') { jump(-1); event.preventDefault(); }
	else if (event.key === ']') { jump(1); event.preventDefault(); }
	else if (event.key === 'c' && !event.ctrlKey && !event.metaKey) { jumpCurrent(); event.preventDefault(); }
	else if (event.key === 'Enter') { const button = inspector.querySelector('button'); if (button) button.focus(); }
});
document.addEventListener('keydown', event => {
	if (event.key === '/' && !(document.activeElement && document.activeElement.matches('input, select')) && !$('cleanUp').open) { $('query').focus(); event.preventDefault(); }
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

// Resizing the details, on the right or below the graph.
(() => {
	const splitter = $('splitter');
	const below = () => view.dock === 'bottom';
	const size = () => below() ? aside.getBoundingClientRect().height : aside.getBoundingClientRect().width;
	const resize = next => document.documentElement.style.setProperty(below() ? '--inspector-height' : '--inspector', Math.round(below() ? Math.max(120, Math.min(window.innerHeight * 0.75, next)) : Math.max(260, Math.min(window.innerWidth * 0.7, next))) + 'px');
	let start = 0, from = 0;
	const at = event => below() ? event.clientY : event.clientX;
	const onMove = event => resize(from + start - at(event));
	splitter.addEventListener('pointerdown', event => { start = at(event); from = size(); splitter.setPointerCapture(event.pointerId); splitter.addEventListener('pointermove', onMove); });
	splitter.addEventListener('pointerup', event => { splitter.releasePointerCapture(event.pointerId); splitter.removeEventListener('pointermove', onMove); persist(); });
	splitter.addEventListener('keydown', event => {
		if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') resize(size() + 24);
		else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') resize(size() - 24);
		else return;
		event.preventDefault();
		persist();
	});
})();

const CHANGE_MARK = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', removed: 'D', moved: 'M', create: 'A', replace: 'M', delete: 'D' };
function rowButton(text, title, onclick) {
	return el('button', { type: 'button', class: 'open-at', text, title, 'aria-label': title, onclick: event => { event.stopPropagation(); onclick(); } });
}
function changeRow(kind, label, extra, onclick, title, openAt, restore, buttons) {
	const actions = [
		restore ? rowButton('Restore', 'Restore only ' + label, restore) : null,
		openAt ? rowButton('Open', 'Open ' + label + ' as it was in this revision (read-only)', openAt) : null,
	].concat(buttons || []).filter(Boolean);
	return el('li', { class: [onclick ? 'click' : '', actions.length ? 'has-buttons' : ''].join(' ').trim(), onclick, title, tabindex: onclick ? 0 : undefined, onkeydown: onclick ? event => {
		if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onclick(); }
	} : undefined }, [
		el('span', { class: 'mark ' + kind, text: CHANGE_MARK[kind] || '•', 'aria-label': kind, title: kind }),
		el('span', { class: 'text', text: label }),
		extra ? el('span', { class: 'lines', text: extra }) : null,
		actions.length ? el('span', { class: 'row-buttons' }, actions) : null,
	]);
}
const sections = new Map();
function section(title, countText, open, children) {
	// What the person opened or closed stays that way for the next revision too.
	if (sections.has(title)) open = sections.get(title);
	const box = el('details', open ? { open: true } : {}, [el('summary', { onclick: () => sections.set(title, !box.open) }, [el('span', { text: title }), el('span', { class: 'count', text: countText })])].concat(children));
	return box;
}

function changedCount(count, singular) {
	return count + ' ' + singular + (count === 1 ? '' : 's');
}

/** Asks for something of the selected revision once the person stays on it, so stepping through the graph asks for nothing. */
function whenSettled(cache, key, message) {
	setTimeout(() => {
		if (selected !== message.revisionId || cache.has(key)) return;
		cache.set(key, undefined);
		vscode.postMessage(message);
	}, 150);
}

// The changed lines of a file, loaded when they are shown. The keys name the revision and the file.
const lines = new Map(), openLines = new Map();
function linesOpen(r) {
	// The first two files are shown at once; the rest on request.
	if (!openLines.has(r.id)) openLines.set(r.id, new Set(r.changes.slice(0, 2).filter(c => c.addedLines + c.removedLines > 0).map(c => c.path)));
	return openLines.get(r.id);
}
function renderLines(r, change) {
	const key = r.id + '\\n' + change.path;
	if (!lines.has(key)) whenSettled(lines, key, { type: 'fileLines', revisionId: r.id, fileName: change.path });
	const item = lines.get(key);
	if (!item || !item.lines) return el('li', { class: 'code' }, [el('div', { class: 'inspect-loading', role: 'status', text: item && item.message || 'Loading the changed lines…' })]);
	const box = el('div', { class: 'code-lines', tabindex: 0, role: 'group', 'aria-label': 'Changed lines of ' + change.path });
	item.lines.hunks.forEach((hunk, i) => {
		if (i) box.append(el('div', { class: 'gap', text: '⋯' }));
		for (const line of hunk.lines) {
			box.append(el('div', { class: line.kind }, [
				el('span', { class: 'no', text: line.before === undefined ? '' : String(line.before) }), el('span', { class: 'no', text: line.after === undefined ? '' : String(line.after) }),
				el('span', { text: line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' ' }), el('span', { text: line.text }),
			]));
		}
	});
	if (item.lines.cut) box.append(el('div', { class: 'gap', text: 'More lines changed. Click the file name to see all of them.' }));
	if (!item.lines.hunks.length) box.append(el('div', { class: 'gap', text: change.change === 'renamed' ? 'Only the name changed.' : 'No line changed.' }));
	return el('li', { class: 'code' }, [box]);
}

// Two canvas layouts over each other.
const maps = new Map();
let mapAgainst = 'parent', mapLarge = false;
const MAP_STATES = { added: ['var(--stat-added)', 'new'], removed: ['var(--stat-removed)', 'gone'], moved: ['var(--stat-modified)', 'moved'], resized: ['var(--restore-lane-2)', 'resized'], restyled: ['var(--restore-lane-3)', 'new look'], same: ['var(--vscode-descriptionForeground)', 'as it was'] };
function drawMap(map) {
	const box = el('div', { class: 'canvas-map' + (mapLarge ? ' large' : '') });
	if (!map.boxes.length && !map.frames.length) { box.append(el('p', { class: 'status', text: 'Nothing is placed on this canvas.' })); return box; }
	const all = map.boxes.concat(map.frames);
	const left = Math.min(...all.map(b => Math.min(b.x, b.fromX === undefined ? b.x : b.fromX))) - 40, top = Math.min(...all.map(b => Math.min(b.y, b.fromY === undefined ? b.y : b.fromY))) - 40;
	const right = Math.max(...all.map(b => Math.max(b.x, b.fromX === undefined ? b.x : b.fromX) + b.width)) + 40, bottom = Math.max(...all.map(b => Math.max(b.y, b.fromY === undefined ? b.y : b.fromY) + b.height)) + 40;
	const ns = 'http://www.w3.org/2000/svg';
	const pic = svg(ns, 'svg', { viewBox: left + ' ' + top + ' ' + (right - left) + ' ' + (bottom - top), role: 'img', 'aria-label': 'Canvas layout with what changed' });
	const stroke = { 'vector-effect': 'non-scaling-stroke' };
	for (const f of map.frames) pic.append(svg(ns, 'rect', { ...stroke, x: f.x, y: f.y, width: f.width, height: f.height, fill: 'none', stroke: 'var(--vscode-descriptionForeground)', 'stroke-dasharray': '2 3', 'stroke-opacity': .6 }));
	for (const b of map.boxes) {
		const [color, words] = MAP_STATES[b.state];
		const changed = b.state !== 'same';
		if (b.state === 'moved') {
			pic.append(svg(ns, 'rect', { ...stroke, x: b.fromX, y: b.fromY, width: b.width, height: b.height, rx: 8, fill: 'none', stroke: color, 'stroke-dasharray': '3 3', 'stroke-opacity': .7 }));
			pic.append(svg(ns, 'line', { ...stroke, x1: b.fromX + b.width / 2, y1: b.fromY + b.height / 2, x2: b.x + b.width / 2, y2: b.y + b.height / 2, stroke: color, 'stroke-opacity': .7 }));
		}
		const shape = svg(ns, 'rect', { ...stroke, x: b.x, y: b.y, width: b.width, height: b.height, rx: 8, fill: color, 'fill-opacity': b.container ? .05 : changed ? .75 : .3, stroke: color, 'stroke-width': changed ? 1.6 : 1, 'stroke-opacity': changed ? 1 : .5, 'stroke-dasharray': b.state === 'removed' ? '4 3' : 'none' });
		const title = document.createElementNS(ns, 'title');
		title.textContent = b.name + ': ' + words;
		shape.append(title);
		pic.append(shape);
	}
	box.append(pic);
	const legend = el('div', { class: 'map-legend' });
	for (const [name, [color, words]] of Object.entries(MAP_STATES)) {
		const count = map.boxes.filter(b => b.state === name).length;
		if (!count) continue;
		const swatch = el('i', {});
		swatch.style.background = color;
		legend.append(el('span', {}, [swatch, el('span', { text: count + ' ' + words })]));
	}
	if (map.drawingsChanged) legend.append(el('span', { text: 'Frames, notes or drawings changed' }));
	box.append(legend);
	return box;
}
function mapRows(map) {
	const mark = { added: 'added', removed: 'removed', moved: 'moved', resized: 'modified', restyled: 'modified' };
	const changed = map.boxes.filter(b => b.state !== 'same');
	const rows = changed.slice(0, 40).map(b => changeRow(mark[b.state], b.name, MAP_STATES[b.state][1] + (b.state === 'moved' ? ' ' + Math.round(Math.hypot(b.x - b.fromX, b.y - b.fromY)) + ' px' : '')));
	if (changed.length > 40) rows.push(el('li', { class: 'status', text: 'and ' + (changed.length - 40) + ' more' }));
	return rows;
}
function renderCanvasSection(r, isHead) {
	const against = mapAgainst === 'working' && !isHead ? 'working' : 'parent';
	const key = r.id + ' ' + against;
	const content = el('div', {});
	const load = () => { if (!maps.has(key)) whenSettled(maps, key, { type: 'canvasMap', revisionId: r.id, against }); };
	const pick = (value, text, title) => el('button', { type: 'button', class: 'tool', 'aria-pressed': String(against === value), title, onclick: () => { mapAgainst = value; renderInspector(); }, text });
	const tools = el('div', { class: 'map-tools' }, [
		pick('parent', 'This change', 'What this change did to the canvas'),
		isHead ? null : pick('working', 'Since then', 'This canvas against the one of now'),
		el('span', { class: 'spacer' }),
		el('button', { type: 'button', class: 'tool', onclick: () => { mapLarge = !mapLarge; renderInspector(); }, text: mapLarge ? 'Smaller' : 'Larger' }),
	]);
	const map = maps.get(key);
	content.append(el('div', { class: 'canvas-map' }, [tools]));
	if (map) { content.append(drawMap(map), el('ul', { class: 'revision-changes' }, mapRows(map))); }
	else content.append(el('p', { class: 'inspect-loading', role: 'status', text: 'Drawing the canvas…' }));
	const box = section('Canvas', r.subsystems.includes('canvas') || r.layoutOnly ? 'changed' : 'stored', r.subsystems.includes('canvas') || r.layoutOnly, [content]);
	box.addEventListener('toggle', () => { if (box.open) load(); });
	if (box.open) load();
	return box;
}

/** History and restore buttons for one block. Settings that belong to no single block have none. */
function blockButtons(r, change, isHead) {
	if (/^(provider\\.|locals@|local\\.|terraform)/.test(change.address)) return [];
	const put = side => () => vscode.postMessage({ type: 'putBlock', revisionId: r.id, address: change.address, side });
	const renamed = change.change === 'renamed' || change.change === 'moved';
	return [
		change.change === 'removed' ? rowButton('Bring back', 'Put back only ' + change.address, put('before')) : null,
		change.change === 'modified' ? rowButton('Undo', 'Put only ' + change.address + ' back to how it was before this change', put('before')) : null,
		!isHead && !renamed && change.change !== 'removed' ? rowButton('Restore', 'Use this version of only ' + change.address, put('after')) : null,
		rowButton('History', 'Show every change to ' + change.address, () => showTrail(change.address)),
	].filter(Boolean);
}

// Everything declared in a revision, loaded when the section is opened.
const blocks = new Map();
let blockQuery = '';
function renderBlocks(r, isHead) {
	const item = blocks.get(r.id);
	const content = el('div', {});
	const list = el('ul', { class: 'revision-changes' });
	const fill = () => {
		const query = blockQuery.trim().toLowerCase();
		const found = item.blocks.filter(b => !query || b.address.toLowerCase().includes(query) || b.file.toLowerCase().includes(query));
		const words = { same: 'same as now', different: 'differs from now', gone: 'not in the design now' };
		list.replaceChildren(...found.slice(0, 200).map(b => changeRow({ same: 'same', different: 'modified', gone: 'removed' }[b.now], b.address, words[b.now], undefined, b.file, undefined, undefined, [
			b.now === 'same' ? null : rowButton('Restore', 'Restore only ' + b.address, () => vscode.postMessage({ type: 'putBlock', revisionId: r.id, address: b.address, side: 'after' })),
			rowButton('History', 'Show every change to ' + b.address, () => showTrail(b.address)),
		])));
		if (found.length > 200) list.append(el('li', { class: 'status', text: (found.length - 200) + ' more. Type above to find one.' }));
		if (!found.length) list.append(el('li', { class: 'status', text: 'Nothing found.' }));
	};
	if (item && item.blocks) {
		const input = el('input', { type: 'search', placeholder: 'Find a resource, variable, output or module', 'aria-label': 'Find in this revision', oninput: event => { blockQuery = event.target.value; fill(); } });
		input.value = blockQuery;
		content.append(el('div', { class: 'blocks-filter' }, [input]), list);
		fill();
	} else content.append(el('p', { class: 'inspect-loading', role: 'status', text: item && item.message || 'Reading the files of this revision…' }));
	const box = section('Everything in this revision', String(r.resourceCount), false, [content]);
	box.classList.add('long');
	const load = () => { if (!blocks.has(r.id)) whenSettled(blocks, r.id, { type: 'blocks', revisionId: r.id }); };
	box.addEventListener('toggle', () => { if (box.open) load(); });
	if (box.open) load();
	return box;
}

let inspected;
function renderInspector() {
	// The same revision drawn again (its lines arrived, say) stays where the person was reading.
	const top = inspected === selected ? aside.scrollTop : 0;
	inspected = selected;
	fillInspector();
	aside.scrollTop = top;
}
function fillInspector() {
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
		el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'export', revisionId: r.id }), text: 'Save a copy…', title: 'Write the Terraform files of this revision to a folder you choose. Your design stays as it is' }),
		el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'newArchitecture', revisionId: r.id }), text: 'New architecture from this…', title: 'Make a separate architecture in this project from these files and this canvas. The original stays as it is' }),
		isHead || r.name || r.kind === 'snapshot' ? null : el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'removeRevision', revisionId: r.id }), text: 'Remove…', title: 'Take only this revision out of the history' }),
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
		const open = linesOpen(r);
		const rows = r.changes.flatMap(change => {
			const label = change.change === 'renamed' ? change.from + ' → ' + change.path : change.path;
			const total = [change.addedLines ? '+' + change.addedLines : '', change.removedLines ? '−' + change.removedLines : ''].filter(Boolean).join(' ');
			const openDiff = () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: change.path, against: 'parent' });
			const openAt = change.change === 'modified' ? () => vscode.postMessage({ type: 'openAt', revisionId: r.id, fileName: change.path }) : undefined;
			const restore = change.change === 'modified' && !isHead ? () => restoreFile(change.path) : undefined;
			const isOpen = open.has(change.path);
			const toggle = rowButton(isOpen ? 'Hide lines' : 'Lines', (isOpen ? 'Hide' : 'Show') + ' the changed lines of ' + change.path, () => { if (!open.delete(change.path)) open.add(change.path); renderInspector(); });
			return [changeRow(change.change, label, total, openDiff, 'Open the change in the diff editor', openAt, restore, [toggle]), isOpen ? renderLines(r, change) : null].filter(Boolean);
		});
		const files = section('Changed files', String(r.changes.length), true, [el('ul', { class: 'revision-changes' }, rows)]);
		files.classList.add('long');
		inspector.append(files);
	}

	const resourceItems = [];
	for (const change of r.resources) {
		resourceItems.push(changeRow(change.change, change.change === 'renamed' && change.from ? change.from + ' → ' + change.address : change.address, change.file || '', undefined, undefined, undefined, undefined, blockButtons(r, change, isHead)));
		if (change.attributes?.length) resourceItems.push(el('li', { class: 'resource-attributes' }, change.attributes.map(attribute => el('div', { class: 'attr' }, [
			el('strong', { text: attribute.path }),
			attribute.before !== undefined ? el('div', { class: 'attribute-value' }, [el('span', { text: 'Before' }), el('code', { class: 'before', text: attribute.before })]) : null,
			attribute.after !== undefined ? el('div', { class: 'attribute-value' }, [el('span', { text: 'After' }), el('code', { class: 'after', text: attribute.after })]) : null,
		]))));
	}
	if (resourceItems.length) inspector.append(section('Changed resources', String(r.resources.length), r.resources.length <= 20, [el('ul', { class: 'revision-changes' }, resourceItems)]));
	if (r.hasCanvas || canvasChanged || r.layoutOnly) inspector.append(renderCanvasSection(r, isHead));

	if (!r.changes.length && !resourceItems.length && !canvasChanged && !r.layoutOnly) inspector.append(el('p', { class: 'status', text: r.kind === 'checkpoint' ? 'This checkpoint stores the current files and layout.' : 'No file, resource or layout changed in this revision.' }));
	inspector.append(renderBlocks(r, isHead));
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
	if (c.canvasMap) box.append(section('Canvas between the two', 'changed', true, [drawMap(c.canvasMap), el('ul', {}, mapRows(c.canvasMap))]));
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

// Clean-up: what goes is worked out first, and only that plan can be carried out.
let cleanUpRequest = 0, cleanUpToken;
const cleanUpBoxes = Array.from(document.querySelectorAll('#cleanUp fieldset input'));
function askCleanUp() {
	const all = cleanUpBoxes.find(box => box.value === 'all').checked;
	for (const box of cleanUpBoxes) box.disabled = all && box.value !== 'all';
	const what = all ? ['all'] : cleanUpBoxes.filter(box => box.checked).map(box => box.value);
	const days = Number($('cleanUpAge').value);
	cleanUpToken = undefined;
	$('cleanUpApply').disabled = true;
	$('cleanUpApply').textContent = 'Remove';
	$('cleanUpResult').textContent = what.length ? 'Working out what would go…' : 'Choose what to remove.';
	cleanUpRequest++;
	if (what.length) vscode.postMessage({ type: 'planCleanUp', what, request: cleanUpRequest, ...(days ? { beforeMs: Date.now() - days * DAY } : {}) });
}
function openCleanUp() {
	if (!state.history || $('cleanUp').open) return;
	$('cleanUpSize').textContent = state.history.architectureName + ' has ' + state.history.total + ' revisions, ' + sizeText(state.history.storageBytes) + ' on this computer.';
	$('cleanUp').showModal();
	askCleanUp();
}
function showCleanUp(message) {
	if (message.request !== undefined && message.request !== cleanUpRequest) return;
	const plan = message.plan;
	if (!plan) { $('cleanUpResult').textContent = message.message; $('cleanUpApply').disabled = true; return; }
	const day = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
	const kept = [plan.kept.named ? changedCount(plan.kept.named, 'named snapshot') : '', plan.kept.current ? 'the current revision' : '', plan.kept.restores ? plan.kept.restores + ' from your newest restores' : ''].filter(Boolean);
	const range = plan.oldestMs ? (day(plan.oldestMs) === day(plan.newestMs) ? ' from ' + day(plan.oldestMs) : ' from ' + day(plan.oldestMs) + ' to ' + day(plan.newestMs)) : '';
	$('cleanUpResult').replaceChildren(
		el('strong', { text: plan.count ? 'Removes ' + changedCount(plan.count, 'revision') + range + '.' : 'Nothing to remove with these choices.' }),
		el('div', { text: plan.count ? 'Frees ' + sizeText(plan.freedBytes) + '. ' + changedCount(plan.remaining, 'revision') + (plan.remaining === 1 ? ' stays.' : ' stay.') : '' }),
		el('div', { text: kept.length ? 'Would match, but stays: ' + kept.join(', ') + '.' : '' }));
	cleanUpToken = plan.count ? plan.cleanupToken : undefined;
	$('cleanUpApply').disabled = !cleanUpToken;
	$('cleanUpApply').textContent = plan.count ? 'Remove ' + changedCount(plan.count, 'revision') : 'Remove';
}
$('cleanUpOpen').addEventListener('click', openCleanUp);
$('cleanUpCancel').addEventListener('click', () => $('cleanUp').close());
$('cleanUpAge').addEventListener('change', askCleanUp);
for (const box of cleanUpBoxes) box.addEventListener('change', askCleanUp);
$('cleanUpApply').addEventListener('click', () => {
	if (!cleanUpToken) return;
	$('cleanUpApply').disabled = true;
	$('cleanUpResult').textContent = 'Removing…';
	vscode.postMessage({ type: 'applyCleanUp', cleanupToken: cleanUpToken });
	cleanUpToken = undefined;
});

window.addEventListener('message', event => {
	const message = event.data;
	if (message.type === 'health') {
		$('verify').disabled = false;
		state.health = { ok: message.ok, text: message.text, damaged: new Set(message.damaged || []) };
		renderBanner();
		render();
		return;
	}
	if (message.type === 'fileLines') { lines.set(message.revisionId + '\\n' + message.fileName, message.lines ? { lines: message.lines } : { message: message.message }); if (message.revisionId === selected) renderInspector(); return; }
	if (message.type === 'canvasMap') { maps.set(message.revisionId + ' ' + message.against, message.map); if (message.revisionId === selected) renderInspector(); return; }
	if (message.type === 'blocks') { blocks.set(message.revisionId, message.blocks ? { blocks: message.blocks } : { message: message.message }); if (message.revisionId === selected) renderInspector(); return; }
	if (message.type === 'trail') {
		trail = { address: message.address, ids: new Set(message.revisionIds) };
		renderTrail(); applyFilter();
		if (visible.length && !visible.some(r => r.id === selected)) jumpTo(visible[0].id);
		return;
	}
	if (message.type === 'startCleanUp') { openCleanUp(); return; }
	if (message.type === 'cleanUpPlan') { showCleanUp(message); return; }
	if (message.type === 'cleanedUp') { $('cleanUp').close(); return; }
	if (message.type === 'state') {
		// Files on disk and parents may have changed: what is shown about them is read again.
		for (const cache of [lines, maps, blocks]) cache.clear();
		if (state.architectureId !== message.architectureId) { trail = undefined; renderTrail(); unfolded.clear(); }
		if (trail) showTrail(trail.address);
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
applyView();
vscode.postMessage({ type: 'ready' });
})();
`;
