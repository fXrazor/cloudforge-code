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
			<input id="query" type="search" placeholder="Search revisions, files, resources ( / )" aria-label="Search revisions">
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
		<button type="button" class="action" id="snapshot" title="Name the current state so you can come back to it">Create snapshot</button>
		<button type="button" class="icon" id="refresh" title="Refresh" aria-label="Refresh">⟳</button>
	</header>
	<div class="banner" id="banner" hidden></div>
	<main class="main">
		<section class="graph" aria-label="Revision graph">
			<div class="graph-head" aria-hidden="true"><span class="h-lane">Graph</span><span class="h-label">Revision</span><span class="h-sub">Changed</span><span class="h-time">When</span></div>
			<div class="viewport" id="viewport" tabindex="0" role="listbox" aria-label="Revisions, newest first" aria-activedescendant="">
				<div class="spacer-rows" id="spacer"></div>
				<svg class="lanes" id="lanes" aria-hidden="true"></svg>
				<div class="rows" id="rows"></div>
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
:root { --row: 30px; --lane: 22px; --inspector: 380px; }
* { box-sizing: border-box; }
body { margin: 0; padding: 0; color: var(--vscode-foreground); background: var(--vscode-editor-background); font: var(--vscode-font-size) var(--vscode-font-family); overflow: hidden; }
button, select, input { font: inherit; color: inherit; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.shell { display: flex; flex-direction: column; height: 100vh; }
.toolbar { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border, transparent)); flex-wrap: wrap; }
.toolbar select, .toolbar input { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; padding: 3px 6px; }
.toolbar select { min-width: 180px; font-weight: 600; }
.toolbar input { width: 260px; }
.toolbar input:focus, .toolbar select:focus, button:focus-visible, .viewport:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.chips { display: flex; gap: 4px; flex-wrap: wrap; }
.chip { border: 1px solid var(--vscode-button-secondaryBackground, var(--vscode-widget-border)); background: transparent; border-radius: 10px; padding: 1px 9px; cursor: pointer; font-size: 11px; }
.chip[aria-pressed="true"] { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
.spacer { flex: 1; }
.action { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 2px; padding: 4px 10px; cursor: pointer; }
.action:hover { background: var(--vscode-button-hoverBackground); }
.action.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
.action.danger { background: var(--vscode-inputValidation-errorBorder, #be1100); color: #fff; }
.action:disabled { opacity: .5; cursor: default; }
.icon { background: transparent; border: none; cursor: pointer; font-size: 15px; padding: 2px 6px; border-radius: 3px; }
.icon:hover { background: var(--vscode-toolbar-hoverBackground); }
.banner { padding: 8px 12px; border-bottom: 1px solid var(--vscode-panel-border, transparent); display: flex; gap: 10px; align-items: center; }
.banner.warning { background: var(--vscode-inputValidation-warningBackground); border-color: var(--vscode-inputValidation-warningBorder); }
.banner.info { background: var(--vscode-editorWidget-background); }
.main { flex: 1; display: flex; min-height: 0; }
.graph { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.graph-head { display: grid; grid-template-columns: var(--graph-width, 66px) 1fr 210px 100px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); padding: 4px 0; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
.graph-head span { padding: 0 8px; }
.viewport { flex: 1; overflow-y: auto; position: relative; }
.spacer-rows { width: 1px; }
.lanes { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; z-index: 1; }
.rows { position: absolute; left: 0; right: 0; top: 0; }
.row { position: absolute; left: 0; right: 0; height: var(--row); display: grid; grid-template-columns: var(--graph-width, 66px) 1fr 210px 100px; align-items: center; cursor: pointer; border-left: 2px solid transparent; }
.row:hover { background: var(--vscode-list-hoverBackground); }
.row.selected { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); border-left-color: var(--vscode-focusBorder); }
.row.compare { box-shadow: inset 0 0 0 1px var(--vscode-charts-yellow); }
.row .label { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 0 8px; }
.row .text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .muted { color: var(--vscode-descriptionForeground); }
.row.selected .muted { color: inherit; opacity: .8; }
.row.working-row .text { font-style: italic; }
.tag.work { border-style: dashed; }
.wip { font-size: 10px; border-radius: 3px; padding: 0 5px; line-height: 15px; white-space: nowrap; }
.wip.unsaved { color: var(--vscode-gitDecoration-modifiedResourceForeground); border: 1px solid currentColor; }
.wip.saved { color: var(--vscode-gitDecoration-addedResourceForeground); border: 1px solid currentColor; }
.save-state { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.save-state .save-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vscode-gitDecoration-addedResourceForeground); }
.save-state.unsaved { color: var(--vscode-foreground); }
.save-state.unsaved .save-dot { background: var(--vscode-gitDecoration-modifiedResourceForeground); }
.save-state.recording .save-dot { background: var(--vscode-charts-blue); animation: pulse 1.2s ease-in-out infinite; }
.save-state.behind .save-dot { background: var(--vscode-charts-yellow); }
@keyframes pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .save-state.recording .save-dot { animation: none; } }
.row .time { padding: 0 8px; font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.row.selected .time { color: inherit; }
.tag { font-size: 10px; border-radius: 3px; padding: 0 5px; line-height: 16px; white-space: nowrap; border: 1px solid currentColor; }
.tag.current { background: var(--vscode-charts-green); color: var(--vscode-editor-background); border-color: transparent; font-weight: 600; }
.tag.snapshot { color: var(--vscode-charts-yellow); }
.tag.checkpoint { color: var(--vscode-descriptionForeground); }
.tag.restore { color: var(--vscode-charts-orange); }
.tag.ai { color: var(--vscode-charts-purple); }
.tag.import { color: var(--vscode-charts-blue); }
.tag.external { color: var(--vscode-charts-red); }
.subs { display: flex; gap: 3px; padding: 0 8px; overflow: hidden; min-width: 0; }
.sub { font-size: 10px; border-radius: 3px; padding: 0 4px; line-height: 15px; color: var(--vscode-editor-background); }
.sub.canvas { background: var(--vscode-charts-blue); }
.sub.resource { background: var(--vscode-charts-green); }
.sub.code { background: var(--vscode-charts-purple); }
.sub.files { background: var(--vscode-charts-orange); }
.empty, .inspect-empty { padding: 24px; color: var(--vscode-descriptionForeground); }
.splitter { width: 4px; cursor: col-resize; background: var(--vscode-panel-border, transparent); }
.splitter:hover, .splitter:focus { background: var(--vscode-focusBorder); }
.inspector { width: var(--inspector); min-width: 260px; max-width: 70vw; overflow-y: auto; border-left: 1px solid var(--vscode-panel-border, transparent); background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
.inspector h2 { font-size: 14px; margin: 12px 14px 4px; }
.inspector .meta { margin: 0 14px 8px; display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-size: 12px; }
.inspector .meta dt { color: var(--vscode-descriptionForeground); }
.inspector .meta dd { margin: 0; word-break: break-all; }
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
.mark.deleted, .mark.removed, .mark.delete { color: var(--vscode-gitDecoration-deletedResourceForeground, var(--vscode-charts-red)); }
.mark.renamed { color: var(--vscode-gitDecoration-renamedResourceForeground, var(--vscode-charts-blue)); }
.attr { margin: 0 14px 4px 42px; font-family: var(--vscode-editor-font-family); font-size: 11px; }
.attr .before { color: var(--vscode-gitDecoration-deletedResourceForeground, var(--vscode-charts-red)); text-decoration: line-through; }
.attr .after { color: var(--vscode-gitDecoration-addedResourceForeground, var(--vscode-charts-green)); }
.lines { margin-left: auto; font-size: 11px; color: var(--vscode-descriptionForeground); white-space: nowrap; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 14px; border-top: 1px solid var(--vscode-panel-border, transparent); }
.plan { margin: 8px 14px 12px; padding: 10px; border: 1px solid var(--vscode-focusBorder); border-radius: 4px; background: var(--vscode-editorWidget-background); }
.plan h3 { margin: 0 0 6px; font-size: 13px; }
.plan p { margin: 4px 0; }
.finding { padding: 4px 6px; margin: 4px 0; border-left: 3px solid var(--vscode-inputValidation-warningBorder); background: var(--vscode-inputValidation-warningBackground); font-size: 12px; }
.finding.blocking { border-color: var(--vscode-inputValidation-errorBorder); background: var(--vscode-inputValidation-errorBackground); }
.scope { display: grid; gap: 4px; margin: 6px 14px; }
.scope label { display: flex; gap: 6px; align-items: baseline; }
.scope .hint { color: var(--vscode-descriptionForeground); font-size: 11px; }
.filepick { margin: 2px 0 2px 22px; max-height: 140px; overflow: auto; }
.status { padding: 4px 14px; color: var(--vscode-descriptionForeground); font-size: 11px; }
@media (max-width: 760px) { .main { flex-direction: column; } .inspector { width: auto; max-width: none; border-left: none; border-top: 1px solid var(--vscode-panel-border); max-height: 50vh; } .splitter { display: none; } .graph-head, .row { grid-template-columns: var(--graph-width, 66px) 1fr 90px; } .row .time, .h-time { display: none; } }
@media (prefers-reduced-motion: no-preference) { .row { transition: background-color .08s; } }
`;

// The script is plain browser JavaScript. It never builds HTML from service text.
const SCRIPT = `
(() => {
const vscode = acquireVsCodeApi();
const saved = vscode.getState() || {};
const ROW = 30, LANE = 22, PAD = 12, OVERSCAN = 8;
const $ = id => document.getElementById(id);
const viewport = $('viewport'), rowsEl = $('rows'), lanes = $('lanes'), spacer = $('spacer'), inspector = $('inspector');
let state = { architectures: [], architectureId: undefined, history: undefined, rows: [] };
let filter = { query: saved.query || '', subsystems: saved.subsystems || [], snapshots: !!saved.snapshots, hideLayout: !!saved.hideLayout };
let visible = [];
let selected = saved.selected;
let compareWith = undefined;
let detail = undefined;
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
function persist() { vscode.setState({ ...filter, selected: selected === 'working' ? undefined : selected, architectureId: state.architectureId, inspector: document.documentElement.style.getPropertyValue('--inspector') }); }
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
		if (filter.hideLayout && r.layoutOnly) return false;
		if (filter.snapshots && !(r.kind === 'snapshot' || r.kind === 'checkpoint' || r.name)) return false;
		if (filter.subsystems.length && !r.subsystems.some(s => filter.subsystems.includes(s))) return false;
		if (!query) return true;
		const hay = [r.label, r.name || '', r.description || '', r.operation, r.agent ? r.agent.source + ' ' + (r.agent.task || '') : '']
			.concat(r.changes.map(c => c.path), r.resources.map(c => c.address)).join('\\n').toLowerCase();
		return hay.includes(query);
	});
	// GitLens-style working row: unsaved or not-yet-recorded saved work sits above the current revision.
	if (state.history && state.working && state.working.tone !== 'clean' && !query) {
		visible.unshift({ id: 'working', working: true, label: state.working.tone === 'unsaved' ? 'Unsaved changes' : 'Saved changes', subsystems: [], changes: [], resources: [], kind: 'working', createdMs: 0 });
	}
	const index = new Map(visible.map((r, i) => [r.id, i]));
	state.rows = visible.map((r, i) => ({ r, i, link: r.restoredFrom !== undefined ? index.get(r.restoredFrom) : undefined }));
	const width = state.rows.some(row => row.link !== undefined) ? PAD * 2 + LANE * 2 : PAD * 2 + LANE;
	document.documentElement.style.setProperty('--graph-width', width + 'px');
	spacer.style.height = (visible.length * ROW) + 'px';
	$('empty').hidden = visible.length > 0;
	$('empty').textContent = !state.history ? '' : state.history.revisions.length === 0
		? 'No revisions yet. Save from the canvas or the code editor, or create a snapshot, and they appear here.'
		: 'No revision matches these filters.';
	render();
}

function nodeColor(r) {
	if (r.kind === 'restore') return 'var(--vscode-charts-orange)';
	if (r.origin === 'ai') return 'var(--vscode-charts-purple)';
	if (r.origin === 'import') return 'var(--vscode-charts-blue)';
	if (r.origin === 'external') return 'var(--vscode-charts-red)';
	if (r.kind === 'snapshot' || r.name) return 'var(--vscode-charts-yellow)';
	if (r.kind === 'checkpoint' || r.origin === 'system') return 'var(--vscode-descriptionForeground)';
	return 'var(--vscode-charts-green)';
}

function render() {
	const top = viewport.scrollTop, height = viewport.clientHeight || 600;
	const first = Math.max(0, Math.floor(top / ROW) - OVERSCAN);
	const last = Math.min(visible.length, Math.ceil((top + height) / ROW) + OVERSCAN);
	rowsEl.replaceChildren();
	const head = state.history && state.history.headRevisionId;
	const ns = 'http://www.w3.org/2000/svg';
	lanes.replaceChildren();
	lanes.setAttribute('width', String(PAD * 2 + LANE * 2));
	lanes.setAttribute('height', String(visible.length * ROW));
	const x0 = PAD + LANE / 2, x1 = PAD + LANE + LANE / 2;
	const realStart = visible.length && visible[0].working ? 1 : 0;
	if (realStart === 1 && visible.length > 1 && first <= 1) {
		const link = document.createElementNS(ns, 'line');
		link.setAttribute('x1', x0); link.setAttribute('x2', x0);
		link.setAttribute('y1', ROW / 2 + 7); link.setAttribute('y2', ROW + ROW / 2);
		link.setAttribute('stroke', 'var(--vscode-descriptionForeground)'); link.setAttribute('stroke-width', '2'); link.setAttribute('stroke-dasharray', '3 3');
		lanes.append(link);
	}
	if (visible.length - realStart > 1) {
		const line = document.createElementNS(ns, 'line');
		line.setAttribute('x1', x0); line.setAttribute('x2', x0);
		line.setAttribute('y1', Math.max(first, realStart) * ROW + ROW / 2);
		line.setAttribute('y2', Math.min(last, visible.length - 1) * ROW + ROW / 2);
		line.setAttribute('stroke', 'var(--vscode-charts-green)'); line.setAttribute('stroke-width', '2');
		lanes.append(line);
	}
	for (const row of state.rows) {
		if (row.link === undefined) continue;
		const a = row.i, b = row.link;
		if (Math.max(a, b) < first || Math.min(a, b) > last) continue;
		const y1 = a * ROW + ROW / 2, y2 = b * ROW + ROW / 2;
		const path = document.createElementNS(ns, 'path');
		path.setAttribute('d', 'M' + x0 + ' ' + y1 + ' C' + x1 + ' ' + y1 + ' ' + x1 + ' ' + y1 + ' ' + x1 + ' ' + (y1 + ROW / 2) + ' L' + x1 + ' ' + (y2 - ROW / 2) + ' C' + x1 + ' ' + y2 + ' ' + x1 + ' ' + y2 + ' ' + x0 + ' ' + y2);
		path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'var(--vscode-charts-orange)'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-dasharray', '4 3');
		lanes.append(path);
	}
	for (let i = first; i < last; i++) {
		const { r } = state.rows[i];
		const y = i * ROW + ROW / 2;
		if (r.working) { renderWorkingRow(i, y, ns, x0); continue; }
		const color = nodeColor(r);
		let shape;
		if (r.kind === 'snapshot' || r.name) {
			shape = document.createElementNS(ns, 'rect');
			shape.setAttribute('x', x0 - 6); shape.setAttribute('y', y - 6); shape.setAttribute('width', 12); shape.setAttribute('height', 12);
			shape.setAttribute('transform', 'rotate(45 ' + x0 + ' ' + y + ')');
		} else if (r.kind === 'checkpoint') {
			shape = document.createElementNS(ns, 'rect');
			shape.setAttribute('x', x0 - 5); shape.setAttribute('y', y - 5); shape.setAttribute('width', 10); shape.setAttribute('height', 10);
		} else {
			shape = document.createElementNS(ns, 'circle');
			shape.setAttribute('cx', x0); shape.setAttribute('cy', y); shape.setAttribute('r', r.layoutOnly ? 4 : 6);
		}
		const hollow = r.kind === 'checkpoint' || r.layoutOnly;
		shape.setAttribute('fill', hollow ? 'var(--vscode-editor-background)' : color);
		shape.setAttribute('stroke', color); shape.setAttribute('stroke-width', '2');
		lanes.append(shape);
		if (r.id === head) {
			const ring = document.createElementNS(ns, 'circle');
			ring.setAttribute('cx', x0); ring.setAttribute('cy', y); ring.setAttribute('r', 10);
			ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', 'var(--vscode-focusBorder)'); ring.setAttribute('stroke-width', '2');
			lanes.append(ring);
		}

		const tags = [];
		if (r.id === head) tags.push(el('span', { class: 'tag current', text: 'Current' }));
		if (r.name && r.name !== r.label) tags.push(el('span', { class: 'tag snapshot', text: r.name }));
		else if (r.name) tags.push(el('span', { class: 'tag snapshot', text: 'Snapshot' }));
		else if (r.kind === 'snapshot') tags.push(el('span', { class: 'tag snapshot', text: 'Snapshot' }));
		if (r.kind === 'checkpoint') tags.push(el('span', { class: 'tag checkpoint', text: 'Checkpoint' }));
		if (r.kind === 'restore') tags.push(el('span', { class: 'tag restore', text: 'Restore' }));
		if (r.origin === 'ai') tags.push(el('span', { class: 'tag ai', text: 'AI' }));
		if (r.origin === 'import') tags.push(el('span', { class: 'tag import', text: 'Import' }));
		if (r.origin === 'external') tags.push(el('span', { class: 'tag external', text: 'Outside edit' }));
		const subs = r.subsystems.map(s => el('span', { class: 'sub ' + s, text: s === 'resource' ? 'Resource' : s[0].toUpperCase() + s.slice(1), title: s }));
		if (r.layoutOnly) subs.unshift(el('span', { class: 'muted', text: 'layout only' }));
		const node = el('div', {
			class: 'row' + (r.id === selected ? ' selected' : '') + (r.id === compareWith ? ' compare' : ''),
			role: 'option', id: 'rev-' + r.id, 'aria-selected': r.id === selected ? 'true' : 'false',
			'data-vscode-context': JSON.stringify({ webviewSection: 'revision', revisionId: r.id, preventDefaultContextMenuItems: true, cloudforgeRevisionKind: r.kind }),
			title: r.label + (r.description ? '\\n' + r.description : ''),
			onclick: event => select(r.id, event.shiftKey),
			ondblclick: () => openPlan('full'),
		}, [
			el('span', {}),
			el('span', { class: 'label' }, [el('span', { class: 'text', text: r.label })].concat(tags)),
			el('span', { class: 'subs' }, subs),
			el('span', { class: 'time', text: when(r.createdMs), title: fullTime(r.createdMs) }),
		]);
		node.style.top = (i * ROW) + 'px';
		rowsEl.append(node);
	}
	viewport.setAttribute('aria-activedescendant', selected ? 'rev-' + selected : '');
}

function renderWorkingRow(i, y, ns, x0) {
	const w = state.working;
	const unsaved = w.tone === 'unsaved';
	const dot = document.createElementNS(ns, 'circle');
	dot.setAttribute('cx', x0); dot.setAttribute('cy', y); dot.setAttribute('r', 6);
	dot.setAttribute('fill', 'var(--vscode-editor-background)');
	dot.setAttribute('stroke', unsaved ? 'var(--vscode-gitDecoration-modifiedResourceForeground)' : 'var(--vscode-descriptionForeground)');
	dot.setAttribute('stroke-width', '2'); dot.setAttribute('stroke-dasharray', '3 2');
	lanes.append(dot);
	const nUnsaved = w.files.filter(f => f.state === 'unsaved').length + (w.canvasUnsaved ? 1 : 0);
	const nSaved = w.files.filter(f => f.state === 'saved').length;
	const chips = [];
	if (nUnsaved) chips.push(el('span', { class: 'wip unsaved', text: '● ' + nUnsaved + ' unsaved', title: 'Not saved yet. Save to keep it; history adds it after saving.' }));
	if (nSaved) chips.push(el('span', { class: 'wip saved', text: '✓ ' + nSaved + ' saved', title: w.tone === 'recording' ? 'Saved. Being added to history.' : 'Saved. Not in a revision yet.' }));
	const node = el('div', {
		class: 'row working-row' + (selected === 'working' ? ' selected' : ''),
		role: 'option', id: 'rev-working', 'aria-selected': selected === 'working' ? 'true' : 'false',
		title: w.title + '. ' + w.detail,
		onclick: () => select('working'),
	}, [
		el('span', {}),
		el('span', { class: 'label' }, [el('span', { class: 'text', text: r_label(w) }), el('span', { class: 'tag work', text: unsaved ? 'Unsaved' : w.tone === 'recording' ? 'Adding to history' : 'Not in history' })]),
		el('span', { class: 'subs' }, chips),
		el('span', { class: 'time', text: 'now' }),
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
	if (unsaved.length) inspector.append(section('Unsaved', String(unsaved.length), true, unsaved.map(f => changeRow('modified', f.path, 'unsaved', () => vscode.postMessage({ type: 'openFile', fileName: f.path }), 'Open the editor with the unsaved text'))));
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

function select(id, compare) {
	if (compare && selected && id !== selected) {
		compareWith = id;
		render();
		vscode.postMessage({ type: 'compare', from: id, to: selected });
		return;
	}
	compareWith = undefined;
	if (selected === id && detail && detail.id === id) return;
	selected = id; plan = undefined; detail = undefined;
	persist(); render(); renderInspector();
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
	if (event.key === 'Escape' && plan) { plan = undefined; renderInspector(); }
});
new ResizeObserver(() => render()).observe(viewport);

$('query').value = filter.query;
$('query').addEventListener('input', () => { filter.query = $('query').value; persist(); applyFilter(); });
for (const chip of document.querySelectorAll('#filters .chip')) {
	const sub = chip.dataset.subsystem, toggle = chip.dataset.toggle;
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
$('snapshot').addEventListener('click', () => vscode.postMessage({ type: 'snapshot' }));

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
function changeRow(kind, label, extra, onclick, title) {
	return el('li', { class: onclick ? 'click' : '', onclick, title, tabindex: onclick ? 0 : undefined, onkeydown: onclick ? (e => { if (e.key === 'Enter') onclick(); }) : undefined }, [
		el('span', { class: 'mark ' + kind, text: CHANGE_MARK[kind] || '•', 'aria-label': kind }),
		el('span', { class: 'text', text: label }),
		extra ? el('span', { class: 'lines', text: extra }) : null,
	]);
}
function section(title, countText, open, children) {
	const box = el('details', open ? { open: true } : {}, [el('summary', {}, [el('span', { text: title }), el('span', { class: 'count', text: countText })])].concat(children));
	return box;
}

function renderInspector() {
	inspector.replaceChildren();
	if (selected === 'working' && state.working && visible[0] && visible[0].working) { renderWorkingInspector(); return; }
	const summary = visible.find(r => r.id === selected) || (state.history && state.history.revisions.find(r => r.id === selected));
	if (!summary) { inspector.append(el('div', { class: 'inspect-empty', text: 'Select a revision to see what it changed. Shift+click a second revision to compare the two.' })); return; }
	const r = detail && detail.id === summary.id ? detail : summary;
	const head = state.history && state.history.headRevisionId;
	inspector.append(el('h2', { text: r.name ? r.name + ' — ' + r.label : r.label }));
	if (r.description) inspector.append(el('p', { class: 'desc', text: r.description }));
	const parent = r.parentId && state.history ? state.history.revisions.find(item => item.id === r.parentId) : undefined;
	const restored = r.restoredFrom && state.history ? state.history.revisions.find(item => item.id === r.restoredFrom) : undefined;
	const meta = el('dl', { class: 'meta' });
	const add = (k, v) => { if (v) meta.append(el('dt', { text: k }), el('dd', { text: v })); };
	add('Architecture', state.history ? state.history.architectureName : '');
	add('When', fullTime(r.createdMs));
	add('By', r.originText);
	add('Kind', r.id === head ? 'Current working revision' : r.kind === 'checkpoint' ? 'Automatic checkpoint' : r.kind === 'snapshot' ? 'Named snapshot' : r.kind === 'restore' ? 'Restore (' + (r.restoreScope || 'full') + ')' : 'Revision');
	add('Operation', r.operation);
	if (r.agent) add('Agent', r.agent.source + (r.agent.task ? ' · ' + r.agent.task : '') + (r.agent.outcome ? ' · ' + r.agent.outcome : ''));
	add('Resources', String(r.resourceCount) + ' in this revision');
	add('Files', String(r.fileCount));
	add('Parent', parent ? '#' + parent.sequence + ' ' + parent.label : r.parentId ? r.parentId.slice(0, 8) + ' (older history)' : 'None (first revision)');
	if (restored) add('Restored from', '#' + restored.sequence + ' ' + restored.label);
	add('Revision', '#' + r.sequence + ' · ' + r.id.slice(0, 12));
	add('Code', r.authoring === 'manual' ? 'Written by hand in the code editor' : r.authoring === 'generated' ? 'Generated by the canvas' : '');
	inspector.append(meta);

	const canvasItems = [];
	if (r.layoutOnly) canvasItems.push(changeRow('modified', 'Layout only: nothing in Terraform changed'));
	else if (r.subsystems.includes('canvas')) canvasItems.push(changeRow('modified', 'Canvas layout changed with this revision'));
	if (r.hasCanvas) canvasItems.push(changeRow('modified', 'Compare canvas layout with the current one', '', () => vscode.postMessage({ type: 'compareCanvas', revisionId: r.id }), 'Shows which resources moved. Does not change the canvas.'));
	inspector.append(section('Canvas', r.subsystems.includes('canvas') ? 'changed' : '—', r.layoutOnly, canvasItems.length ? canvasItems : [el('p', { class: 'status', text: 'No canvas change.' })]));

	const resourceItems = [];
	for (const change of r.resources) {
		resourceItems.push(changeRow(change.change, change.change === 'renamed' && change.from ? change.from + ' → ' + change.address : change.address, change.file || ''));
		for (const attribute of change.attributes || []) {
			resourceItems.push(el('div', { class: 'attr' }, [
				el('div', { text: attribute.path }),
				attribute.before !== undefined ? el('div', { class: 'before', text: attribute.before }) : null,
				attribute.after !== undefined ? el('div', { class: 'after', text: attribute.after }) : null,
			]));
		}
	}
	inspector.append(section('Resources', String(r.resources.length), r.resources.length > 0 && r.resources.length <= 20, resourceItems.length ? resourceItems : [el('p', { class: 'status', text: 'No resource changed.' })]));

	const code = r.changes.filter(c => c.change === 'modified');
	inspector.append(section('Code', String(code.length), code.length > 0, code.length ? code.map(c => changeRow('modified', c.path, '+' + c.addedLines + ' −' + c.removedLines, () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: c.path, against: 'parent' }), 'Open the change in the diff editor')) : [el('p', { class: 'status', text: 'No code change.' })]));

	const structure = r.changes.filter(c => c.change !== 'modified');
	inspector.append(section('Files', String(structure.length), structure.length > 0, structure.length ? structure.map(c => changeRow(c.change, c.change === 'renamed' ? c.from + ' → ' + c.path : c.path, c.change === 'added' ? '+' + c.addedLines : c.change === 'deleted' ? '−' + c.removedLines : '', c.change === 'deleted' ? undefined : () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: c.path, against: 'parent' }))) : [el('p', { class: 'status', text: 'No file added, removed or renamed.' })]));

	if (detail && detail.id === r.id && detail.files) {
		inspector.append(section('All files in this revision', String(detail.files.length), false, detail.files.map(file => changeRow('modified', file.name, Math.ceil(file.bytes / 1024) + ' KB', () => vscode.postMessage({ type: 'diff', revisionId: r.id, fileName: file.name, against: 'current' }), 'Compare this file with the current file'))));
		if (detail.unparsedFiles && detail.unparsedFiles.length) inspector.append(el('div', { class: 'finding', text: 'These files had syntax errors when recorded, so their resources are not listed: ' + detail.unparsedFiles.join(', ') }));
	}

	const isHead = r.id === head;
	const actions = el('div', { class: 'actions' }, [
		el('button', { type: 'button', class: 'action', disabled: isHead || busy, onclick: () => openPlan('full'), title: 'Plan a restore of code, files and canvas. Nothing changes until you confirm.' , text: 'Restore…' }),
		el('button', { type: 'button', class: 'action secondary', disabled: isHead, onclick: () => vscode.postMessage({ type: 'compare', from: r.id, to: 'working' }), text: 'Compare with current' }),
		el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'name', revisionId: r.id }), text: r.name ? 'Rename snapshot' : 'Name as snapshot' }),
		r.kind === 'restore' && isHead ? el('button', { type: 'button', class: 'action secondary', onclick: () => vscode.postMessage({ type: 'undoRestore', revisionId: r.id }), text: 'Undo this restore' }) : null,
	]);
	inspector.append(actions);
	if (plan) inspector.append(renderPlan(r));
	if (state.comparison) inspector.append(renderComparison());
}

let scopeChoice = 'full';
let filesChoice = [];
function openPlan(scope) {
	const r = visible.find(item => item.id === selected);
	if (!r || (state.history && r.id === state.history.headRevisionId)) return;
	scopeChoice = scope; filesChoice = [];
	plan = { draft: true };
	renderInspector();
	requestPlan();
}
function requestPlan() {
	busy = true;
	vscode.postMessage({ type: 'plan', revisionId: selected, scope: scopeChoice, files: filesChoice });
}

function renderPlan(r) {
	const box = el('div', { class: 'plan', role: 'region', 'aria-label': 'Restore plan' });
	box.append(el('h3', { text: 'Restore "' + (r.name || r.label) + '"' }));
	const scopes = [
		['full', 'Whole revision', 'Code, files and canvas layout'],
		['code', 'Code only', 'Terraform files; the canvas layout stays'],
		['canvas', 'Canvas only', 'Positions and drawings; no file is written'],
		['files', 'Selected files', 'Only the files you tick'],
	];
	const scopeBox = el('div', { class: 'scope', role: 'radiogroup', 'aria-label': 'What to restore' });
	for (const [value, label, hint] of scopes) {
		const input = el('input', { type: 'radio', name: 'scope', value, checked: scopeChoice === value, onchange: () => { scopeChoice = value; if (value !== 'files') requestPlan(); else renderInspector(); } });
		scopeBox.append(el('label', {}, [input, el('span', { text: label }), el('span', { class: 'hint', text: hint })]));
		if (value === 'files' && scopeChoice === 'files' && detail && detail.id === r.id) {
			const names = Array.from(new Set(detail.files.map(f => f.name).concat(state.history.pendingChanges.map(c => c.path)).concat((state.currentFiles || []))));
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
	box.append(el('p', { class: 'status', text: 'This only changes files on this computer. It never runs Terraform, changes state or touches your cloud.' }));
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
	box.append(el('div', { class: 'actions' }, [el('button', { type: 'button', class: 'action secondary', onclick: () => { state.comparison = undefined; compareWith = undefined; render(); renderInspector(); }, text: 'Close comparison' })]));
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
	if (h.corruptRecords) { banner.className = 'banner warning'; banner.hidden = false; banner.append(el('span', { text: h.corruptRecords + ' damaged history records were skipped. They cannot be restored.' })); }
}

window.addEventListener('message', event => {
	const message = event.data;
	if (message.type === 'state') {
		state.architectures = message.architectures;
		state.architectureId = message.architectureId;
		state.history = message.history;
		state.error = message.error;
		state.currentFiles = message.currentFiles;
		state.working = message.working;
		const select = $('architecture');
		select.replaceChildren(...message.architectures.map(a => el('option', { value: a.architectureId, selected: a.architectureId === message.architectureId, text: a.name + (a.open ? ' (open)' : '') })));
		if (message.selectRevisionId) selected = message.selectRevisionId;
		if (state.history && selected && !state.history.revisions.some(r => r.id === selected)) selected = undefined;
		if (state.history && !selected && state.history.revisions.length) selected = state.history.revisions[0].id;
		busy = false; plan = undefined; state.comparison = undefined;
		renderBanner(); renderSaveState(); applyFilter(); renderInspector();
		if (selected) vscode.postMessage({ type: 'select', revisionId: selected, quiet: true });
		const index = visible.findIndex(r => r.id === selected);
		if (message.selectRevisionId && index >= 0) viewport.scrollTop = Math.max(0, index * ROW - viewport.clientHeight / 2);
	} else if (message.type === 'detail') {
		if (message.revision && message.revision.id === selected) { detail = message.revision; renderInspector(); }
	} else if (message.type === 'plan') {
		busy = false;
		if (message.plan && message.plan.targetRevisionId === selected) { plan = message.plan; renderInspector(); }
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
