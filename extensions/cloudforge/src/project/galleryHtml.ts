/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Projects gallery Webview document. Pure: no `vscode` import. All data arrives by postMessage and is
// rendered with textContent, so architecture names never become markup.

export interface GalleryHtmlParams {
	readonly nonce: string;
	readonly cspSource: string;
}

export function buildGalleryHtml({ nonce, cspSource }: GalleryHtmlParams): string {
	const csp = [
		`default-src 'none'`,
		`style-src ${cspSource} 'nonce-${nonce}'`,
		`script-src 'nonce-${nonce}'`,
		`img-src ${cspSource} data:`,
		`font-src ${cspSource}`,
	].join('; ');
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Architectures</title>
<style nonce="${nonce}">
:root {
	--cf-violet: #714EFF;
	--cf-accent-text: #5634BA;
	--cf-selected: #EEEBFF;
	--cf-card: var(--vscode-editorWidget-background, #FBFCFE);
	--cf-border: var(--vscode-widget-border, var(--vscode-panel-border, #BFC4D0));
	--cf-muted: var(--vscode-descriptionForeground, #50586D);
	--cf-warning: var(--vscode-editorWarning-foreground, #774708);
}
body.vscode-dark, body.vscode-high-contrast { --cf-accent-text: #CCBEFF; --cf-selected: #3A305A; }
* { box-sizing: border-box; }
body {
	margin: 0; padding: 32px 40px 48px; color: var(--vscode-foreground); background: var(--vscode-editor-background);
	font-family: "Mona Sans", var(--vscode-font-family), "Segoe UI", Arial, sans-serif; font-size: 14px; line-height: 22px;
}
main { max-width: 1160px; margin: 0 auto; }
.crumbs { font-size: 12px; line-height: 18px; color: var(--cf-muted); margin: 0 0 4px; }
h1 { font-size: 22px; line-height: 30px; font-weight: 600; margin: 0 0 20px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 20px; }
.toolbar input, .toolbar select {
	height: 32px; padding: 0 10px; font: inherit; font-size: 13px; color: var(--vscode-input-foreground);
	background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--cf-border)); border-radius: 6px;
}
.toolbar input { flex: 1 1 240px; min-width: 0; }
.spacer { flex: 1 1 0; }
button { font: inherit; font-size: 13px; line-height: 20px; font-weight: 500; cursor: pointer; border-radius: 6px; }
.primary, .secondary { height: 32px; padding: 0 14px; color: var(--vscode-button-foreground, #FFFFFF); background: var(--vscode-button-background, #5E3AD2); border: 1px solid transparent; }
.primary:hover, .secondary:hover { background: var(--vscode-button-hoverBackground, #5131BF); }
:focus-visible { outline: 2px solid var(--vscode-focusBorder, var(--cf-accent-text)); outline-offset: 2px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 20px; list-style: none; padding: 0; margin: 0; }
.card {
	position: relative; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
	background: var(--cf-card); border: 1px solid var(--cf-border); border-radius: 12px; transition: border-color 0.12s ease;
}
.card:hover, .card.active { border-color: var(--cf-violet); }
.card-open { flex: 1; display: flex; flex-direction: column; min-width: 0; padding: 0; text-align: left; font-weight: 400; color: inherit; background: none; border: 0; border-radius: 12px 12px 0 0; }
.card-open:focus-visible { outline-offset: -2px; }
.card-delete {
	position: absolute; top: 8px; right: 8px; width: 28px; height: 28px; padding: 0;
	display: grid; place-items: center; color: var(--vscode-foreground); background: var(--cf-card);
	border: 1px solid var(--cf-border); opacity: 0; transition: opacity 0.12s ease;
}
.card:hover .card-delete, .card:focus-within .card-delete { opacity: 1; }
.card-delete:hover { color: var(--vscode-errorForeground, #C0392B); border-color: var(--vscode-errorForeground, #C0392B); }
.preview { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; width: 100%; aspect-ratio: 16 / 10; overflow: hidden; background: var(--vscode-editor-background); border-bottom: 1px solid var(--cf-border); }
.preview.large { border: 1px solid var(--cf-border); border-radius: 12px; }
.picture { display: block; width: 100%; height: 100%; object-fit: cover; }
.stand-icons { display: flex; gap: 14px; }
.stand-icon { width: 32px; height: 32px; object-fit: contain; }
.large .stand-icon { width: 44px; height: 44px; }
.stand-note { font-size: 12px; line-height: 18px; color: var(--cf-muted); }
.no-icon { display: grid; place-items: center; font-size: 11px; font-weight: 600; border-radius: 5px; background: var(--cf-selected); color: var(--cf-accent-text); }
.body { padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; }
.heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.heading .chip { flex: none; margin-top: 2px; }
.title {
	font-size: 15px; line-height: 22px; font-weight: 600; min-width: 0;
	display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere;
}
.contents { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; margin-top: 8px; font-size: 12px; line-height: 18px; }
.content { display: flex; align-items: center; gap: 6px; min-width: 0; }
.type-icon { flex: none; width: 18px; height: 18px; object-fit: contain; }
.content-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.content-count { flex: none; font-variant-numeric: tabular-nums; color: var(--cf-muted); }
.more { color: var(--cf-muted); }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 16px 14px; }
.back { padding: 4px 0; margin: 0 0 12px; color: var(--cf-accent-text); background: none; border: 0; }
.back:hover { text-decoration: underline; }
.details-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 24px; margin-bottom: 20px; }
.details-name { flex: 1 1 260px; min-width: 0; }
.details-name h1 { margin: 0; overflow-wrap: anywhere; outline: none; }
.details-name p { margin: 2px 0 0; }
.details-body { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 24px; align-items: start; }
.details-main, .details-side { display: grid; gap: 20px; min-width: 0; }
.caption { margin: -12px 0 0; }
.panel { padding: 16px; border: 1px solid var(--cf-border); border-radius: 12px; background: var(--cf-card); min-width: 0; }
.panel h2 { font-size: 14px; line-height: 20px; margin: 0 0 10px; }
.panel p { margin: 0; }
.panel p + p { margin-top: 6px; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0; font-size: 13px; line-height: 20px; }
.facts dt { color: var(--cf-muted); }
.facts dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
.types { list-style: none; margin: 0; padding: 0; }
.types li { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
.types li + li { border-top: 1px solid var(--cf-border); }
.types .type-icon { width: 24px; height: 24px; }
.types li:last-child { padding-bottom: 0; }
.type-names { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 13px; line-height: 20px; }
.type-label { font-weight: 500; }
.meta, .status { font-size: 12px; line-height: 18px; min-width: 0; overflow-wrap: anywhere; }
.meta { color: var(--cf-muted); }
.chips { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.chip { font-size: 11px; line-height: 16px; padding: 1px 6px; border-radius: 999px; background: var(--cf-selected); color: var(--cf-accent-text); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.status { color: var(--cf-warning); }
.empty { padding: 32px 16px; text-align: center; color: var(--cf-muted); border: 1px dashed var(--cf-border); border-radius: 10px; overflow-wrap: anywhere; }
.toolbar button { min-width: 0; }
.deleted { margin-top: 40px; }
h2 { font-size: 16px; line-height: 24px; font-weight: 600; margin: 0; }
.deleted .meta { margin: 2px 0 12px; }
.rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--cf-border); border-radius: 10px; overflow: hidden; background: var(--cf-card); }
.rows > li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 10px 14px; }
.rows > li + li { border-top: 1px solid var(--cf-border); }
.rows .info { flex: 1 1 220px; min-width: 0; }
.rows .info .meta { margin: 0; }
.row-actions { display: flex; gap: 8px; }
.quiet { height: 28px; padding: 0 10px; color: var(--vscode-foreground); background: transparent; border: 1px solid var(--cf-border); }
.quiet:hover { border-color: var(--cf-violet); }
.quiet.danger:hover { color: var(--vscode-errorForeground, #C0392B); border-color: var(--vscode-errorForeground, #C0392B); }
[hidden] { display: none !important; }
.quiet.tall { height: 32px; }
.thumb { flex: none; width: 72px; aspect-ratio: 16 / 10; border: 1px solid var(--cf-border); border-radius: 6px; overflow: hidden; background: var(--vscode-editor-background); }
.end { margin-top: 40px; display: flex; gap: 8px; justify-content: flex-end; }
@media (max-width: 760px) { body { padding: 16px 12px 24px; } .details-body { grid-template-columns: minmax(0, 1fr); } h1 { font-size: 18px; line-height: 26px; } }
@media (hover: none) { .card-delete { opacity: 1; } }
</style>
</head>
<body>
<main>
<div id="details" hidden>
	<button class="back" id="back" type="button">‹ All architectures</button>
	<div class="details-head">
		<div class="details-name"><h1 id="details-title" tabindex="-1"></h1><p class="meta" id="details-meta"></p></div>
		<div class="row-actions">
			<button class="primary" id="details-open" type="button">Open Canvas</button>
			<button class="quiet tall" id="details-history" type="button">Restore Center</button>
			<button class="quiet danger tall" id="details-delete" type="button">Delete…</button>
		</div>
	</div>
	<div class="details-body" id="details-body"></div>
</div>
<div id="library">
	<p class="crumbs" id="crumbs">Projects</p>
	<h1 id="title">Architectures</h1>
	<div class="toolbar" role="toolbar" aria-label="Architecture gallery">
		<input id="search" type="search" placeholder="Search by name, resource, repository or cloud" aria-label="Search architectures">
		<select id="sort" aria-label="Sort architectures">
			<option value="name">Name</option>
			<option value="recent">Last edited</option>
			<option value="resources">Most resources</option>
		</select>
		<span class="spacer"></span>
		<button class="secondary" id="refresh" type="button">Refresh</button>
		<button class="secondary" id="templates" type="button">Templates</button>
		<button class="primary" id="new" type="button">Add Architecture</button>
	</div>
	<p class="meta" id="count" aria-live="polite"></p>
	<ul class="grid" id="grid" aria-label="Architectures"></ul>
	<div class="empty" id="empty" hidden></div>
	<section class="deleted" id="deleted" aria-labelledby="deleted-title" hidden>
		<h2 id="deleted-title" tabindex="-1">Deleted architectures</h2>
		<p class="meta">Kept with their files, state, canvas and history until you delete them permanently. To go back to an earlier version of an architecture that is still here, use the Restore Center.</p>
		<ul class="rows" id="deleted-rows"></ul>
	</section>
	<div class="end"><button class="quiet" id="protect-project" type="button" title="Save the whole project as one encrypted file that opens only with your password">Protect with a Password…</button><button class="quiet danger" id="delete-project" type="button">Delete Project…</button></div>
</div>
</main>
<script nonce="${nonce}">
(() => {
	const vscode = acquireVsCodeApi();
	const saved = vscode.getState() || {};
	const search = document.getElementById('search');
	const sort = document.getElementById('sort');
	const grid = document.getElementById('grid');
	const empty = document.getElementById('empty');
	const countLabel = document.getElementById('count');
	search.value = typeof saved.query === 'string' ? saved.query : '';
	sort.value = ['name', 'recent', 'resources'].includes(saved.sort) ? saved.sort : 'name';
	let state = { projectName: '', cards: [], activeId: undefined };

	let detailsId;
	let detailsName = typeof saved.details === 'string' ? saved.details : undefined;
	let deployed;

	function remember() { vscode.setState({ query: search.value, sort: sort.value, details: detailsName }); }
	function el(tag, className, text) { const node = document.createElement(tag); if (className) { node.className = className; } if (text !== undefined) { node.textContent = text; } return node; }

	const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
	const sourceOf = card => card.source === 'repository' ? 'Repository' + (card.repositoryName ? ' · ' + card.repositoryName : '') : 'Local';
	const healthOf = card => [card.errors ? plural(card.errors, 'error', 'errors') : '', card.warnings ? plural(card.warnings, 'warning', 'warnings') : ''].filter(Boolean);
	const statusText = { loading: 'Loading details…', empty: 'No Terraform files yet', unavailable: 'Unavailable: folder missing, changed or too large', skipped: 'Details skipped: project too large to summarize' };

	function icon(item, className) {
		if (!item.icon) { return el('span', className + ' no-icon', (item.label || '?').charAt(0).toUpperCase()); }
		const image = el('img', className);
		image.src = item.icon; image.alt = ''; image.loading = 'lazy';
		return image;
	}

	/** The canvas as it was last seen, or the resource icons until it has been open once. */
	function preview(card, large) {
		const box = el('span', large ? 'preview large' : 'preview');
		box.setAttribute('aria-hidden', 'true');
		if (card.picture) {
			const image = el('img', 'picture');
			image.src = card.picture.src; image.alt = '';
			image.addEventListener('error', () => { box.replaceChildren(...stand(card, large)); box.classList.add('stand'); });
			box.appendChild(image);
		} else {
			box.classList.add('stand');
			box.append(...stand(card, large));
		}
		return box;
	}
	function stand(card, large) {
		const icons = el('span', 'stand-icons');
		for (const item of (card.resourceTypes || []).slice(0, 5)) { icons.appendChild(icon(item, 'stand-icon')); }
		const note = card.status === 'empty' ? 'Nothing here yet' : card.status === 'loading' ? 'Loading…' : large ? 'Open the canvas once to get a picture of it here' : 'Not opened yet';
		return icons.childElementCount ? [icons, el('span', 'stand-note', note)] : [el('span', 'stand-note', note)];
	}

	/** What is in it, most used first: icon, count and name. */
	function contents(card) {
		const list = el('span', 'contents');
		const shown = card.resourceTypes.slice(0, 4);
		for (const item of shown) {
			const entry = el('span', 'content');
			entry.title = item.label + ' (' + item.type + ')';
			entry.append(icon(item, 'type-icon'), el('span', 'content-name', item.label), el('span', 'content-count', String(item.count)));
			list.appendChild(entry);
		}
		if (card.resourceTypes.length > shown.length) { list.appendChild(el('span', 'more', '+' + (card.resourceTypes.length - shown.length) + ' more')); }
		return list;
	}

	function render() {
		const open = state.cards.find(card => card.architectureId === detailsId || (detailsName && card.displayName === detailsName));
		document.getElementById('library').hidden = !!open;
		document.getElementById('details').hidden = !open;
		if (open) { renderDetails(open); return; }
		const terms = search.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
		const byName = (a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
		const cards = state.cards.filter(card => {
			const text = [card.displayName, card.repositoryName || '', ...card.providerLabels, ...card.resourceTypes.flatMap(item => [item.label, item.type]), card.errors ? 'error' : '', card.warnings ? 'warning' : ''].join(' ').toLowerCase();
			return terms.every(term => text.includes(term));
		}).sort((a, b) => {
			if (sort.value === 'recent') { const l = a.lastModified || '', r = b.lastModified || ''; return l === r ? byName(a, b) : r.localeCompare(l); }
			if (sort.value === 'resources') { const d = (b.resourceCount ?? -1) - (a.resourceCount ?? -1); return d || byName(a, b); }
			return byName(a, b);
		});
		grid.replaceChildren(...cards.map(card => {
			const item = el('li', 'card');
			if (card.architectureId === state.activeId) { item.classList.add('active'); }
			const health = healthOf(card);
			const open = el('button', 'card-open');
			open.type = 'button';
			open.dataset.id = card.architectureId;
			if (card.architectureId === state.activeId) { open.setAttribute('aria-current', 'true'); }
			open.setAttribute('aria-label', 'Open ' + card.displayName + ', ' + sourceOf(card) + (health.length ? ', ' + health.join(', ') : ''));
			open.addEventListener('click', () => vscode.postMessage({ type: 'open', architectureId: card.architectureId }));
			const body = el('span', 'body');
			const heading = el('span', 'heading');
			heading.appendChild(el('span', 'title', card.displayName));
			if (card.architectureId === state.activeId) { heading.appendChild(el('span', 'chip', 'Open now')); }
			body.appendChild(heading);
			const facts = [card.providerLabels.slice(0, 2).join(', ') + (card.providerLabels.length > 2 ? ' +' + (card.providerLabels.length - 2) : '')];
			if (card.source === 'repository') { facts.push(sourceOf(card)); }
			if (card.edited) { facts.push('Edited ' + card.edited); }
			if (facts.filter(Boolean).length) { body.appendChild(el('span', 'meta', facts.filter(Boolean).join(' · '))); }
			if (health.length) { body.appendChild(el('span', 'status', health.join(' · '))); }
			if (card.status !== 'available') { body.appendChild(el('span', card.status === 'empty' || card.status === 'loading' ? 'meta' : 'status', statusText[card.status])); }
			else if (card.resourceTypes.length) { body.appendChild(contents(card)); }
			open.append(preview(card), body);
			const foot = el('span', 'foot');
			foot.appendChild(el('span', 'meta', card.status === 'available' ? plural(card.resourceCount, 'resource', 'resources') + (card.moduleCount ? ' · ' + plural(card.moduleCount, 'module', 'modules') : '') : ''));
			const details = el('button', 'quiet', 'View Details');
			details.type = 'button';
			details.setAttribute('aria-label', 'View details of ' + card.displayName);
			details.addEventListener('click', () => showDetails(card));
			foot.appendChild(details);
			const remove = el('button', 'card-delete', '×');
			remove.type = 'button';
			remove.title = 'Delete ' + card.displayName;
			remove.setAttribute('aria-label', 'Delete ' + card.displayName);
			remove.addEventListener('click', () => vscode.postMessage({ type: 'delete', architectureId: card.architectureId }));
			item.append(open, foot, remove);
			return item;
		}));
		const total = state.cards.length;
		countLabel.textContent = total === 0 ? '' : (cards.length === total ? plural(total, 'architecture', 'architectures') : cards.length + ' of ' + plural(total, 'architecture', 'architectures'));
		empty.hidden = cards.length > 0;
		empty.textContent = total === 0 ? 'This project has no architectures yet. Choose Add Architecture to start blank, from a template, a repo or a project bundle.' : 'No architectures match your search.';
	}

	function showDetails(card) {
		detailsId = card && card.architectureId;
		detailsName = card && card.displayName;
		deployed = undefined;
		remember();
		render();
		window.scrollTo(0, 0);
		if (card) {
			vscode.postMessage({ type: 'details', architectureId: card.architectureId });
			document.getElementById('details-title').focus();
		}
	}

	function panel(title, ...children) {
		const box = el('section', 'panel');
		box.append(el('h2', '', title), ...children);
		return box;
	}
	function facts(rows) {
		const list = el('dl', 'facts');
		for (const [name, value] of rows) { if (value !== undefined && value !== '') { list.append(el('dt', '', name), el('dd', '', String(value))); } }
		return list;
	}

	function deploymentPanel(card) {
		const answer = deployed && deployed.architectureId === card.architectureId ? deployed : undefined;
		if (!answer) { return panel('Deployment', el('p', 'meta', 'Checking the Terraform state…')); }
		if (!answer.known) { return panel('Deployment', el('p', 'meta', 'The Terraform state could not be read.')); }
		const rows = answer.deployments.map(item => [item.name || 'Deployed', plural(item.resources, 'resource', 'resources')]);
		const parts = [];
		if (rows.length) { parts.push(facts(rows)); }
		if (answer.remoteState) { parts.push(el('p', 'meta', 'Its Terraform state is kept somewhere else, so CloudForge cannot tell what is deployed.')); }
		if (!parts.length) { parts.push(el('p', 'meta', 'Nothing deployed: there are no resources in its Terraform state.')); }
		return panel('Deployment', ...parts);
	}

	function renderDetails(card) {
		if (deployed === undefined && detailsId !== card.architectureId) { vscode.postMessage({ type: 'details', architectureId: card.architectureId }); }
		detailsId = card.architectureId;
		document.getElementById('details-title').textContent = card.displayName;
		const health = healthOf(card);
		document.getElementById('details-meta').textContent = [sourceOf(card), card.providerLabels.join(', '), card.edited ? 'Edited ' + card.edited : ''].filter(Boolean).join(' · ');
		const main = el('div', 'details-main');
		const picture = preview(card, true);
		main.appendChild(picture);
		if (card.picture && card.picture.when) { main.appendChild(el('p', 'meta caption', 'The canvas as you last saw it, ' + card.picture.when)); }
		if (card.status !== 'available') {
			main.appendChild(panel('Resources', el('p', 'meta', statusText[card.status])));
		} else {
			const list = el('ul', 'types');
			for (const item of card.resourceTypes) {
				const row = el('li');
				const names = el('span', 'type-names');
				names.append(el('span', 'type-label', item.label), el('span', 'meta', item.names.join(', ') + (item.count > item.names.length ? ' and ' + (item.count - item.names.length) + ' more' : '')));
				names.title = item.type;
				row.append(icon(item, 'type-icon'), names, el('span', 'content-count', String(item.count)));
				list.appendChild(row);
			}
			main.appendChild(panel('Resources', card.resourceTypes.length ? list : el('p', 'meta', card.resourceCount ? plural(card.resourceCount, 'resource', 'resources') + '. The list needs a newer CloudForge service.' : 'No resources yet.')));
		}
		const side = el('div', 'details-side');
		if (health.length) { side.appendChild(panel('Problems', el('p', 'status', health.join(' · ')), el('p', 'meta', 'Open the canvas to see and fix them.'))); }
		side.append(
			panel('Overview', facts([['Resources', card.resourceCount], ['Data sources', card.dataSourceCount || undefined], ['Modules', card.moduleCount || undefined], ['Terraform files', card.fileCount], ['Clouds', card.providerLabels.join(', ')], ['Last edited', card.edited], ['Source', sourceOf(card)]])),
			deploymentPanel(card));
		document.getElementById('details-body').replaceChildren(main, side);
	}

	function renderDeleted() {
		const items = state.deleted || [];
		document.getElementById('deleted').hidden = items.length === 0;
		document.getElementById('deleted-rows').replaceChildren(...items.map(item => {
			const row = el('li');
			const thumb = el('span', 'thumb');
			if (item.picture) { const image = el('img', 'picture'); image.src = item.picture.src; image.alt = ''; image.addEventListener('error', () => image.remove()); thumb.appendChild(image); }
			row.appendChild(thumb);
			const info = el('span', 'info');
			info.appendChild(el('span', 'title', item.displayName));
			info.appendChild(el('span', 'meta', 'Deleted ' + (item.when || '') + ' · ' + item.fileCount + (item.fileCount === 1 ? ' file' : ' files')));
			if (item.deployedResources) { info.appendChild(el('span', 'status', ' · ' + item.deployedResources + (item.deployedResources === 1 ? ' resource' : ' resources') + ' still deployed')); }
			row.appendChild(info);
			const actions = el('span', 'row-actions');
			row.appendChild(actions);
			for (const [label, type, className] of [['Restore', 'restoreDeleted', 'quiet'], ['Delete Permanently', 'discardDeleted', 'quiet danger']]) {
				const button = el('button', className, label);
				button.type = 'button';
				button.setAttribute('aria-label', label + ': ' + item.displayName);
				button.addEventListener('click', () => vscode.postMessage({ type, deletedId: item.deletedId }));
				actions.appendChild(button);
			}
			return row;
		}));
	}

	window.addEventListener('message', event => {
		const message = event.data;
		if (message && message.type === 'deployed') { deployed = message; render(); return; }
		if (message && message.type === 'state') {
			state = message;
			document.getElementById('title').textContent = message.projectName || 'Architectures';
			document.getElementById('crumbs').textContent = message.projectName ? 'Projects / ' + message.projectName : 'Projects';
			if (message.revealDeleted) { detailsId = detailsName = undefined; remember(); }
			render();
			renderDeleted();
			if (message.revealDeleted && (message.deleted || []).length) {
				const heading = document.getElementById('deleted-title');
				heading.scrollIntoView({ block: 'start' });
				heading.focus();
			}
		}
	});
	search.addEventListener('input', () => { remember(); render(); });
	sort.addEventListener('change', () => { remember(); render(); });
	document.getElementById('back').addEventListener('click', () => { const id = detailsId; showDetails(undefined); grid.querySelector('[data-id="' + CSS.escape(id || '') + '"]')?.focus(); });
	for (const [id, type] of [['details-open', 'open'], ['details-history', 'history'], ['details-delete', 'delete']]) {
		document.getElementById(id).addEventListener('click', () => vscode.postMessage({ type, architectureId: detailsId }));
	}
	document.getElementById('new').addEventListener('click', () => vscode.postMessage({ type: 'newArchitecture' }));
	document.getElementById('templates').addEventListener('click', () => vscode.postMessage({ type: 'openTemplates' }));
	document.getElementById('protect-project').addEventListener('click', () => vscode.postMessage({ type: 'protectProject' }));
	document.getElementById('delete-project').addEventListener('click', () => vscode.postMessage({ type: 'deleteProject' }));
	document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
	vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
