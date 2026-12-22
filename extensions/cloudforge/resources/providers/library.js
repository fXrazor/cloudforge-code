/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

(() => {
	'use strict';

	const vscode = acquireVsCodeApi();
	const view = document.querySelector('#view');
	const notice = document.querySelector('#toast');
	const markUri = document.querySelector('meta[name="cloudforge-library-mark"]')?.content;
	const TERRAFORM_HOST = 'registry.terraform.io';
	const OPENTOFU_HOST = 'registry.opentofu.org';
	const tabs = [
		['project', 'In This Architecture'],
		['downloaded', 'Downloaded'],
		['terraform', 'Terraform Registry'],
		['opentofu', 'OpenTofu Registry'],
	];
	const state = {
		tab: 'downloaded',
		inventory: undefined,
		groupsByRegistry: { [TERRAFORM_HOST]: [], [OPENTOFU_HOST]: [] },
		taxonomy: [],
		taxonomyOpen: false,
		selectedByTab: { terraform: '', opentofu: '' },
		query: '',
		versionQuery: '',
		refreshing: true,
	};
	const releases = new Map();

	const esc = text => String(text ?? '').replace(/[&<>"']/g, char => ({
		'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
	}[char]));
	const count = (value, singular) => value + ' ' + singular + (value === 1 ? '' : 's');
	const matches = (query, ...fields) => !query || fields.some(value => String(value ?? '').toLowerCase().includes(query));
	const hostOf = address => String(address ?? '').split('/')[0].toLowerCase();
	const registryLabel = address => {
		const host = hostOf(address);
		if (host === TERRAFORM_HOST) { return 'Terraform Registry'; }
		if (host === OPENTOFU_HOST) { return 'OpenTofu Registry'; }
		return host || 'Registry';
	};
	const isRegistryTab = tab => tab === 'terraform' || tab === 'opentofu';
	const hostForTab = tab => (tab === 'opentofu' ? OPENTOFU_HOST : TERRAFORM_HOST);
	const tabForAddress = address => (hostOf(address) === OPENTOFU_HOST ? 'opentofu' : 'terraform');
	const groupsForTab = tab => state.groupsByRegistry[hostForTab(tab)] || [];
	const allCurated = () => [...(state.groupsByRegistry[TERRAFORM_HOST] || []), ...(state.groupsByRegistry[OPENTOFU_HOST] || [])].flatMap(group => group.providers);
	const findLocal = address => state.inventory?.installed.find(provider => provider.address === address);
	const findProviderMeta = address => allCurated().find(provider => provider.address === address);
	const pickLabel = address => findProviderMeta(address)?.label || address.split('/').slice(1).join('/');
	/** Files beside the page's own mark, which the host already gave as a web address. */
	const asset = name => markUri ? markUri.replace(/[^/]+$/, name) : '';
	// Utility providers have no logo of their own, so they get a symbol for what they do.
	const symbols = {
		random: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/>',
		null: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
		local: '<path d="M4 5h5l2 3h9v11H4z"/>',
		tls: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
		time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
		http: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
		archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
	};
	const glyph = path => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
	function logo(address, name, small = false) {
		const size = small ? ' small' : '';
		if (name && markUri) { return '<span class="provider-logo' + size + '"><img src="' + esc(asset('logos/' + name + '.svg')) + '" alt=""></span>'; }
		const [namespace, type] = String(address ?? '').split('/').slice(-2);
		const symbol = namespace === 'hashicorp' && Object.hasOwn(symbols, type) ? glyph(symbols[type]) : esc((type || namespace || '?').charAt(0).toUpperCase());
		return '<span class="provider-logo is-drawn' + size + '" aria-hidden="true">' + symbol + '</span>';
	}
	const registryMark = host => markUri && (host === TERRAFORM_HOST || host === OPENTOFU_HOST) ? '<img class="registry-mark" src="' + esc(asset(host === OPENTOFU_HOST ? 'opentofu.svg' : 'terraform.svg')) + '" alt="">' : '';
	const docLinks = (docs, name) => !docs?.length ? '' : '<div class="provider-docs">' + docs.map(doc => '<a class="provider-doc" href="' + esc(doc.url) + '" title="' + esc(doc.url) + '"' +
		(name ? ' aria-label="' + esc(doc.label + ', ' + name) + '"' : '') + '>' + esc(doc.label) + glyph('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>') + '</a>').join('') + '</div>';
	const badge = (label, kind = '') => '<span class="pill provider-badge ' + kind + '">' + esc(label) + '</span>';

	function action(type, label, address, version, primary = false, registry = '') {
		return '<button class="btn ' + (primary ? 'primary' : 'secondary') + '" type="button" data-action="' + type + '"' +
			(address ? ' data-address="' + esc(address) + '"' : '') +
			(version ? ' data-version="' + esc(version) + '"' : '') +
			(registry ? ' data-registry="' + esc(registry) + '"' : '') + '>' + esc(label) + '</button>';
	}

	const hostBadge = (label, host) => '<span class="pill provider-badge host">' + registryMark(host) + esc(label) + '</span>';

	function localStatus(row) {
		if (!row) { return badge('Available'); }
		const schema = row.hasSchema ? badge('Schema ready', 'ready') : badge('Schema pending', 'pending');
		return schema + (row.schemaOnly ? badge('Schema only') : badge('Package cached'));
	}

	function platforms(row) {
		if (!row?.platforms.length) { return '<span class="note">—</span>'; }
		return row.platforms.map(platform => badge(platform)).join(' ');
	}

	function rowActions(address, version, local, showRegistryLink) {
		const download = !local || !local.platforms.includes('windows_amd64');
		const canOpenRegistry = showRegistryLink && (hostOf(address) === TERRAFORM_HOST || hostOf(address) === OPENTOFU_HOST);
		return (local?.extractable ? action('extract', 'Extract schema', address, version, true) : '') +
			(download ? action('download', 'Download…', address, version, true) : '') +
			(canOpenRegistry ? action('registry', 'Registry', address, version) : '');
	}

	function versionTable(address, versions, registry) {
		const local = findLocal(address);
		const projectRow = state.inventory?.project.find(row => row.address === address);
		const used = projectRow?.version;
		const itemResult = releases.get(address)?.result;
		const rows = versions.map(version => {
			const cached = local?.versions.find(entry => entry.version === version);
			const fit = registry ? itemResult?.constraintFits?.[version] : undefined;
			return '<tr><td data-label="Version"><strong class="mono">' + esc(version) + '</strong>' +
				(used === version ? ' ' + badge('Used here', 'used') : '') +
				(fit === 'fits' ? ' ' + badge('Fits constraint', 'ready') : fit === 'outside' ? ' ' + badge('Outside constraint', 'pending') : '') +
				(registry && itemResult?.versions?.[0] === version ? ' ' + badge('Latest listed') : '') +
				'</td><td data-label="Local status"><div class="provider-flags">' + localStatus(cached) + '</div></td>' +
				'<td data-label="Platforms"><div class="provider-flags">' + platforms(cached) + '</div></td>' +
				(!registry ? '<td data-label="Size">' + esc(cached?.bytesLabel || '—') + '</td>' : '') +
				'<td data-label="Actions"><div class="provider-actions">' + rowActions(address, version, cached, true) + '</div></td></tr>';
		}).join('');
		return '<div class="tbl"><table><thead><tr><th>Version</th><th>Local status</th><th>Platforms</th>' +
			(!registry ? '<th>Size</th>' : '') + '<th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
	}

	function taxonomyGuide() {
		if (!state.taxonomy.length) { return ''; }
		return '<details class="provider-taxonomy"' + (state.taxonomyOpen ? ' open' : '') + '><summary>How providers, schemas, modules, and templates differ</summary><dl class="provider-taxonomy-list">' +
			state.taxonomy.map(item => '<div><dt>' + esc(item.label) + '</dt><dd>' + esc(item.summary) + ' <span class="note">' + esc(item.boundary) + '</span></dd></div>').join('') +
			'</dl>' + docLinks([
				{ label: 'Terraform: providers', url: 'https://developer.hashicorp.com/terraform/language/providers' },
				{ label: 'OpenTofu: provider requirements', url: 'https://opentofu.org/docs/language/providers/requirements/' },
			]) + '</details>';
	}

	function downloaded(query) {
		const providers = state.inventory.installed.map(provider => ({
			...provider,
			versions: matches(query, provider.address, provider.display, provider.registryLabel, provider.purpose)
				? provider.versions
				: provider.versions.filter(row => matches(query, row.version)),
		})).filter(provider => provider.versions.length);
		if (!providers.length) {
			return '<section class="empty-state"><strong>' + (query ? 'No matching provider versions' : 'No provider versions downloaded') + '</strong>' +
				'<p>' + (query ? 'Try a provider name, registry host, or exact version.' : 'Browse Terraform Registry or OpenTofu Registry, or import a provider schema snapshot.') + '</p>' +
				'<div class="provider-actions"><button type="button" class="btn secondary" data-tab="terraform">Terraform Registry</button>' +
				'<button type="button" class="btn secondary" data-tab="opentofu">OpenTofu Registry</button></div></section>';
		}
		return providers.map(provider => '<section class="panel provider-panel"><header class="provider-panel-head">' + logo(provider.address, provider.logo) + '<div><h2>' + esc(pickLabel(provider.address)) +
			'</h2><div class="provider-meta-line"><span class="mono note">' + esc(provider.address) + '</span> ' + hostBadge(provider.registryLabel || registryLabel(provider.address), hostOf(provider.address)) + '</div>' +
			(provider.purpose ? '<p class="note provider-purpose">' + esc(provider.purpose) + '</p>' : '') +
			(provider.studioSupportNote ? '<p class="note provider-boundary">' + esc(provider.studioSupportNote) + '</p>' : '') + docLinks(provider.docs, pickLabel(provider.address)) +
			'</div><span class="note">' + count(provider.versions.length, 'version') +
			'</span><button type="button" class="btn secondary" data-provider="' + esc(provider.address) + '">Browse versions</button></header>' +
			versionTable(provider.address, provider.versions.map(row => row.version), false) + '</section>').join('');
	}

	function project(query) {
		if (!state.inventory.hasArchitecture || !state.inventory.project.length) {
			return '<section class="empty-state"><strong>' + (state.inventory.hasArchitecture ? 'This architecture declares no providers' : 'Open an architecture to see its providers') +
				'</strong><p>CloudForge compares your project\'s required_providers constraints and .terraform.lock.hcl entries against local archives and extracted schemas.</p></section>';
		}
		const rows = state.inventory.project.filter(row => matches(query, row.address || '', row.display, row.version || '', row.constraint || '', row.registryLabel || ''));
		if (!rows.length) {
			return '<p role="status" class="note">No matching providers in this architecture.</p>';
		}
		return '<section class="panel provider-panel"><div class="tbl"><table><thead><tr><th>Provider</th><th>Locked version</th><th>Constraint</th><th>Local status</th><th>Actions</th></tr></thead><tbody>' +
			rows.map(row => {
				const command = row.address && (
					row.next === 'extractSchema' && row.version ? action('extract', 'Extract schema', row.address, row.version, true)
						: row.next === 'download' && row.version ? action('download', 'Download…', row.address, row.version, true)
							: row.next === 'lock' ? action('chooseVersion', 'Download a version…', row.address)
								: '');
				return '<tr><td data-label="Provider"><div class="provider-named">' + logo(row.address, row.logo, true) + '<div><strong>' + esc(row.display) + '</strong>' +
					(row.registryLabel ? '<div class="provider-meta-line">' + hostBadge(row.registryLabel, hostOf(row.address)) + '</div>' : '') +
					(row.studioSupportNote ? '<div class="note provider-boundary">' + esc(row.studioSupportNote) + '</div>' : '') + docLinks(row.docs, row.display) + '</div></div>' +
					'</td><td data-label="Locked version" class="mono">' + esc(row.version || '—') +
					'</td><td data-label="Constraint" class="mono">' + esc(row.constraint || '—') +
					'</td><td data-label="Local status">' + badge(row.label, row.status === 'ready' ? 'ready' : 'pending') +
					(row.otherSchemaVersion ? '<div class="note">Other schema available ' + esc(row.otherSchemaVersion) + '</div>' : '') +
					'</td><td data-label="Actions"><div class="provider-actions">' + (command || '') +
					(row.address ? '<button type="button" class="btn secondary" data-provider="' + esc(row.address) + '">Browse versions</button>' : '') +
					'</div></td></tr>';
			}).join('') + '</tbody></table></div></section>';
	}

	function registry(tab, query) {
		const host = hostForTab(tab);
		const groups = groupsForTab(tab);
		const address = state.selectedByTab[tab] || '';
		const item = releases.get(address);
		const meta = address ? findProviderMeta(address) : undefined;
		const label = address ? pickLabel(address) : 'Select a provider';
		const choices = groups.map(group => {
			const providers = group.providers.filter(provider => matches(query, provider.label, provider.address, provider.purpose));
			return providers.length ? '<section class="provider-group"><h2>' + esc(group.label) + '</h2>' +
				providers.map(provider => '<button type="button" class="provider-choice" aria-pressed="' + (address === provider.address) + '" data-provider="' + esc(provider.address) +
					'">' + logo(provider.address, provider.logo, true) + '<span><strong>' + esc(provider.label) + '</strong><span class="mono">' + esc(provider.description) + '</span></span></button>').join('') + '</section>' : '';
		}).join('');
		const versionQuery = state.versionQuery.trim().toLowerCase();
		const listed = item?.result?.versions?.filter(version => version.toLowerCase().includes(versionQuery)) || [];
		const rows = listed.length ? versionTable(address, listed, true)
			: '<p class="note" role="status">' + (item?.loading ? 'Loading registry versions…'
				: item?.result?.versions?.length ? 'No matching versions.'
					: address ? 'Could not reach ' + esc(registryLabel(address)) + '. Check your connection, then refresh.'
						: 'Choose a provider from ' + esc(registryLabel(host)) + ' to view its releases. Selecting a provider does not download anything.') + '</p>';
		const constraintBanner = item?.result?.constraint
			? '<p class="note">Project constraint: <code class="mono">' + esc(item.result.constraint) + '</code>. Latest listed is not necessarily compatible or recommended.</p>'
			: address ? '<p class="note">Latest listed is the newest registry release, not a project compatibility recommendation.</p>' : '';
		const details = address
			? '<header class="provider-panel-head">' + logo(address, meta?.logo) + '<div><h2>' + esc(label) + '</h2><div class="provider-meta-line"><span class="mono note">' + esc(address) + '</span> ' + hostBadge(registryLabel(address), hostOf(address)) + '</div>' +
				(meta?.purpose ? '<p class="note provider-purpose">' + esc(meta.purpose) + '</p>' : '<p class="note provider-purpose">Custom provider address (not in CloudForge\'s curated list).</p>') +
				(meta?.studioSupportNote ? '<p class="note provider-boundary">' + esc(meta.studioSupportNote) + '</p>' : '') + docLinks(meta?.docs ?? item?.result?.docs, label) +
				'</div><button type="button" class="btn secondary" data-reload' + (item?.loading ? ' disabled' : '') + '>Refresh versions</button>' +
				action('chooseVersion', 'Download a version…', address) + '</header>' +
				(item?.result?.stale ? '<p class="note" role="status">Offline. Showing the last registry list fetched.</p>' : '') +
				constraintBanner +
				'<label class="provider-version-search"><span>Find a version</span><input class="input" id="provider-version" type="search" value="' + esc(state.versionQuery) +
				'" placeholder="For example, 6.0"></label>' + rows
			: '<h2>' + esc(registryLabel(host)) + '</h2><p class="note">Host: <code class="mono">' + esc(host) + '</code>. Curated starter list below; use Browse another provider for any full address.</p>' + rows;
		return '<div class="provider-browse"><aside class="panel provider-index">' +
			'<p class="note provider-source-heading">' + hostBadge(registryLabel(host), host) + ' <span class="mono">' + esc(host) + '</span></p>' +
			(choices || '<p class="note">No matching providers in ' + esc(registryLabel(host)) + '.</p>') +
			action('browseOther', 'Browse another provider…', '', '', false, host) +
			'</aside><section class="panel provider-panel">' + details + '</section></div>';
	}

	function render(focus) {
		const active = document.activeElement;
		const inputId = active?.tagName === 'INPUT' ? active.id : '';
		const cursor = inputId ? active.selectionStart : null;
		const query = state.query.trim().toLowerCase();
		const content = state.inventory
			? (isRegistryTab(state.tab) ? registry(state.tab, query) : state.tab === 'project' ? project(query) : downloaded(query))
			: '<p class="note" role="status">' + (state.refreshing ? 'Reading local provider versions…' : 'The CloudForge service could not read provider versions. Try Refresh.') + '</p>';
		view.innerHTML = '<div class="lib provider-library"><header class="lib-hero"><div class="t"><h1 class="library-heading">' +
			(markUri ? '<img src="' + esc(markUri) + '" alt="" class="provider-neutral-mark">' : '') +
			'Provider Library</h1><p>Browse Terraform and OpenTofu registry releases and manage local provider archives and schemas on this PC.</p></div><div class="provider-actions">' +
			action('importSchema', 'Import schema…') + '<button type="button" class="btn secondary" data-action="refresh"' + (state.refreshing ? ' disabled' : '') + '>Refresh local inventory</button></div></header>' +
			taxonomyGuide() +
			'<nav class="provider-tabs" aria-label="Provider library views">' + tabs.map(([key, label]) =>
				'<button type="button" data-tab="' + key + '" aria-pressed="' + (key === state.tab) + '">' + (isRegistryTab(key) ? registryMark(hostForTab(key)) : '') + esc(label) + '</button>').join('') + '</nav>' +
			'<label class="provider-search"><span>Search ' + (isRegistryTab(state.tab) ? registryLabel(hostForTab(state.tab)) : 'providers and versions') + '</span><input class="input" id="provider-search" type="search" value="' + esc(state.query) +
			'" placeholder="Provider name, purpose, or version"></label>' + content + '</div>';
		if (focus) {
			view.querySelector(focus)?.focus();
		} else if (inputId) {
			const input = document.getElementById(inputId);
			input?.focus();
			if (cursor !== null) { input?.setSelectionRange(cursor, cursor); }
		}
	}

	function browse(address, refresh = false) {
		const targetTab = tabForAddress(address);
		state.tab = targetTab;
		if (state.selectedByTab[targetTab] !== address) { state.versionQuery = ''; }
		state.selectedByTab[targetTab] = address;
		if (refresh || !releases.has(address)) {
			releases.set(address, { loading: true, result: releases.get(address)?.result });
			vscode.postMessage({ type: 'versions', address, refresh });
		}
		render('[data-provider="' + CSS.escape(address) + '"]');
	}

	view.addEventListener('toggle', event => {
		if (event.target?.classList?.contains('provider-taxonomy')) {
			state.taxonomyOpen = Boolean(event.target.open);
		}
	}, true);
	view.addEventListener('input', event => {
		if (event.target.id === 'provider-search') { state.query = event.target.value; }
		else if (event.target.id === 'provider-version') { state.versionQuery = event.target.value; }
		else { return; }
		render();
	});
	view.addEventListener('click', event => {
		const button = event.target.closest('button');
		if (!button) { return; }
		const { tab, provider, reload, action: type, address, version, registry: registryHost } = button.dataset;
		if (tab) {
			state.tab = tab;
			state.query = '';
			render('[data-tab="' + tab + '"]');
		} else if (provider) {
			state.query = isRegistryTab(state.tab) ? state.query : '';
			browse(provider);
		} else if (reload !== undefined && isRegistryTab(state.tab) && state.selectedByTab[state.tab]) {
			browse(state.selectedByTab[state.tab], true);
		} else if (type) {
			if (type === 'refresh') {
				state.refreshing = true;
				render();
			}
			const payload = { type };
			if (address) { payload.address = address; }
			if (version) { payload.version = version; }
			if (registryHost) { payload.registry = registryHost; }
			vscode.postMessage(payload);
		}
	});
	window.addEventListener('message', ({ data }) => {
		if (data.type === 'inventory') {
			state.refreshing = false;
			state.inventory = data.model;
			if (data.groupsByRegistry) { state.groupsByRegistry = data.groupsByRegistry; }
			if (Array.isArray(data.taxonomy)) { state.taxonomy = data.taxonomy; }
			render();
		} else if (data.type === 'versions') {
			releases.set(data.address, { loading: false, result: data.result });
			if (data.groupsByRegistry) { state.groupsByRegistry = data.groupsByRegistry; }
			if (isRegistryTab(state.tab) && state.selectedByTab[state.tab] === data.address) { render(); }
		} else if (data.type === 'browseSelection') {
			if (data.groupsByRegistry) { state.groupsByRegistry = data.groupsByRegistry; }
			state.query = '';
			browse(data.address);
		} else if (data.type === 'notice') {
			notice.textContent = data.message;
			notice.hidden = false;
		}
	});
	render();
	vscode.postMessage({ type: 'ready' });
})();
