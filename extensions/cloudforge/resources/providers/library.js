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
	const tabs = [['downloaded', 'Downloaded'], ['browse', 'Browse Registry'], ['project', 'In This Architecture']];
	const state = { tab: 'downloaded', inventory: undefined, groups: [], selected: '', query: '', versionQuery: '', refreshing: true };
	const releases = new Map();

	const esc = text => String(text ?? '').replace(/[&<>"']/g, char => ({
		'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
	}[char]));
	const count = (value, singular) => value + ' ' + singular + (value === 1 ? '' : 's');
	const matches = (query, ...fields) => !query || fields.some(value => value.toLowerCase().includes(query));
	const findLocal = address => state.inventory?.installed.find(provider => provider.address === address);
	const pickLabel = address => state.groups.flatMap(group => group.providers).find(provider => provider.address === address)?.label || address.split('/').slice(1).join('/');
	const badge = (label, kind = '') => '<span class="pill provider-badge ' + kind + '">' + esc(label) + '</span>';

	function action(type, label, address, version, primary = false) {
		return '<button class="btn ' + (primary ? 'primary' : 'secondary') + '" type="button" data-action="' + type + '"' +
			(address ? ' data-address="' + esc(address) + '"' : '') + (version ? ' data-version="' + esc(version) + '"' : '') + '>' + label + '</button>';
	}

	function localStatus(row) {
		if (!row) { return badge('Available'); }
		const schema = row.hasSchema ? badge('Schema ready', 'ready') : badge('Schema pending', 'pending');
		return schema + (row.schemaOnly ? badge('Schema only') : badge('Package cached'));
	}

	function platforms(row) {
		if (!row?.platforms.length) { return '<span class="note">—</span>'; }
		return row.platforms.map(platform => badge(platform)).join(' ');
	}

	function rowActions(address, version, local) {
		const download = !local || !local.platforms.includes('windows_amd64');
		return (local?.extractable ? action('extract', 'Extract schema', address, version, true) : '')
			+ (download ? action('download', 'Download…', address, version, true) : '')
			+ (local ? action('registry', 'Registry', address, version) : '');
	}

	function versionTable(address, versions, registry) {
		const local = findLocal(address);
		const used = state.inventory?.project.find(row => row.address === address)?.version;
		const rows = versions.map(version => {
			const cached = local?.versions.find(entry => entry.version === version);
			return '<tr><td data-label="Version"><strong class="mono">' + esc(version) + '</strong>' +
				(used === version ? ' ' + badge('Used here', 'used') : '') +
				(registry && releases.get(address)?.result?.versions[0] === version ? ' ' + badge('Latest listed') : '') +
				'</td><td data-label="Local status"><div class="provider-flags">' + localStatus(cached) + '</div></td>' +
				'<td data-label="Platforms"><div class="provider-flags">' + platforms(cached) + '</div></td>' +
				(!registry ? '<td data-label="Size">' + esc(cached?.bytesLabel || '—') + '</td>' : '') +
				'<td data-label="Actions"><div class="provider-actions">' + rowActions(address, version, cached) + '</div></td></tr>';
		}).join('');
		return '<div class="tbl"><table><thead><tr><th>Version</th><th>Local status</th><th>Platforms</th>' +
			(!registry ? '<th>Size</th>' : '') + '<th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
	}

	function downloaded(query) {
		const providers = state.inventory.installed.map(provider => ({
			...provider,
			versions: matches(query, provider.address, provider.display) ? provider.versions : provider.versions.filter(row => matches(query, row.version)),
		})).filter(provider => provider.versions.length);
		if (!providers.length) {
			return '<section class="empty-state"><strong>' + (query ? 'No matching provider versions' : 'No provider versions downloaded') + '</strong>' +
				'<p>' + (query ? 'Try a provider name or exact version.' : 'Browse the registry or import a provider schema snapshot.') + '</p>' +
				'<button type="button" class="btn secondary" data-tab="browse">Browse Registry</button></section>';
		}
		return providers.map(provider => '<section class="panel provider-panel"><header class="provider-panel-head"><div><h2>' + esc(pickLabel(provider.address)) +
			'</h2><span class="mono note">' + esc(provider.address) + '</span></div><span class="note">' + count(provider.versions.length, 'version') +
			'</span><button type="button" class="btn secondary" data-provider="' + esc(provider.address) + '">Browse versions</button></header>' +
			versionTable(provider.address, provider.versions.map(row => row.version), false) + '</section>').join('');
	}

	function project(query) {
		if (!state.inventory.hasArchitecture || !state.inventory.project.length) {
			return '<section class="empty-state"><strong>' + (state.inventory.hasArchitecture ? 'This architecture declares no providers' : 'Open an architecture to see its providers') +
				'</strong><p>CloudForge shows the version in the lock file and the schema available on this PC.</p></section>';
		}
		const rows = state.inventory.project.filter(row => matches(query, row.address || '', row.display, row.version || '', row.constraint || ''));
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
				return '<tr><td data-label="Provider"><strong>' + esc(row.display) + '</strong></td><td data-label="Locked version" class="mono">' + esc(row.version || '—') +
					'</td><td data-label="Constraint" class="mono">' + esc(row.constraint || '—') + '</td><td data-label="Local status">' + badge(row.label, row.status === 'ready' ? 'ready' : 'pending') +
					(row.otherSchemaVersion ? '<div class="note">Other schema available ' + esc(row.otherSchemaVersion) + '</div>' : '') +
					'</td><td data-label="Actions"><div class="provider-actions">' + (command || '') +
					(row.address ? '<button type="button" class="btn secondary" data-provider="' + esc(row.address) + '">Browse versions</button>' : '') +
					'</div></td></tr>';
			}).join('') + '</tbody></table></div></section>';
	}

	function registry(query) {
		const address = state.selected;
		const item = releases.get(address);
		const label = address ? pickLabel(address) : 'Select a provider';
		const choices = state.groups.map(group => {
			const providers = group.providers.filter(provider => matches(query, provider.label, provider.address));
			return providers.length ? '<section class="provider-group"><h2>' + esc(group.label) + '</h2>' +
				providers.map(provider => '<button type="button" class="provider-choice" aria-pressed="' + (address === provider.address) + '" data-provider="' + esc(provider.address) +
					'"><strong>' + esc(provider.label) + '</strong><span class="mono">' + esc(provider.description) + '</span></button>').join('') + '</section>' : '';
		}).join('');
		const versionQuery = state.versionQuery.trim().toLowerCase();
		const listed = item?.result?.versions?.filter(version => version.toLowerCase().includes(versionQuery)) || [];
		const rows = listed.length ? versionTable(address, listed, true)
			: '<p class="note" role="status">' + (item?.loading ? 'Loading registry versions…'
				: item?.result?.versions?.length ? 'No matching versions.' : address ? 'The registry could not return a version list.' : 'Choose a provider to see its releases.') + '</p>';
		const details = address ? '<header class="provider-panel-head"><div><h2>' + esc(label) + '</h2><span class="mono note">' + esc(address) + '</span></div>' +
			'<button type="button" class="btn secondary" data-reload' + (item?.loading ? ' disabled' : '') + '>Refresh versions</button>' + action('chooseVersion', 'Download a version…', address) + '</header>' +
			(item?.result?.stale ? '<p class="note" role="status">Offline. Showing the last registry list fetched.</p>' : '') +
			'<label class="provider-version-search"><span>Find a version</span><input class="input" id="provider-version" type="search" value="' + esc(state.versionQuery) +
			'" placeholder="For example, 6.0"></label>' + rows : '<h2>' + label + '</h2>' + rows;
		return '<div class="provider-browse"><aside class="panel provider-index">' + (choices || '<p class="note">No matching providers.</p>') +
			action('browseOther', 'Browse another provider…') + '</aside><section class="panel provider-panel">' + details + '</section></div>';
	}

	function render(focus) {
		const active = document.activeElement;
		const inputId = active?.tagName === 'INPUT' ? active.id : '';
		const cursor = inputId ? active.selectionStart : null;
		const query = state.query.trim().toLowerCase();
		const content = state.inventory ? (state.tab === 'browse' ? registry(query) : state.tab === 'project' ? project(query) : downloaded(query))
			: '<p class="note" role="status">' + (state.refreshing ? 'Reading local provider versions…' : 'The CloudForge service could not read provider versions. Try Refresh.') + '</p>';
		view.innerHTML = '<div class="lib provider-library"><header class="lib-hero"><div class="t"><h1 class="library-heading">' + (markUri ? '<img src="' + esc(markUri) + '" alt="">' : '') +
			'Provider Library</h1><p>Browse Terraform provider releases and manage access to their schemas on this PC.</p></div><div class="provider-actions">' +
			action('importSchema', 'Import schema…') + '<button type="button" class="btn secondary" data-action="refresh"' + (state.refreshing ? ' disabled' : '') + '>Refresh local inventory</button></div></header>' +
			'<nav class="provider-tabs" aria-label="Provider library views">' + tabs.map(([key, label]) =>
				'<button type="button" class="btn secondary" data-tab="' + key + '" aria-pressed="' + (key === state.tab) + '">' + label + '</button>').join('') + '</nav>' +
			'<label class="provider-search"><span>Search ' + (state.tab === 'browse' ? 'providers' : 'providers and versions') + '</span><input class="input" id="provider-search" type="search" value="' + esc(state.query) +
			'" placeholder="Provider name or version"></label>' + content + '</div>';
		if (focus) {
			view.querySelector(focus)?.focus();
		} else if (inputId) {
			const input = document.getElementById(inputId);
			input?.focus();
			if (cursor !== null) { input?.setSelectionRange(cursor, cursor); }
		}
	}

	function browse(address, refresh = false) {
		state.tab = 'browse';
		if (state.selected !== address) { state.versionQuery = ''; }
		state.selected = address;
		if (refresh || !releases.has(address)) {
			releases.set(address, { loading: true, result: releases.get(address)?.result });
			vscode.postMessage({ type: 'versions', address, refresh });
		}
		render('[data-provider="' + CSS.escape(address) + '"]');
	}

	view.addEventListener('input', event => {
		if (event.target.id === 'provider-search') { state.query = event.target.value; }
		else if (event.target.id === 'provider-version') { state.versionQuery = event.target.value; }
		else { return; }
		render();
	});
	view.addEventListener('click', event => {
		const button = event.target.closest('button');
		if (!button) { return; }
		const { tab, provider, reload, action: type, address, version } = button.dataset;
		if (tab) {
			state.tab = tab;
			state.query = '';
			render('[data-tab="' + tab + '"]');
		} else if (provider) {
			state.query = state.tab === 'browse' ? state.query : '';
			browse(provider);
		} else if (reload !== undefined && state.selected) {
			browse(state.selected, true);
		} else if (type) {
			if (type === 'refresh') {
				state.refreshing = true;
				render();
			}
			vscode.postMessage({ type, address, version });
		}
	});
	window.addEventListener('message', ({ data }) => {
		if (data.type === 'inventory') {
			state.refreshing = false;
			state.inventory = data.model;
			state.groups = data.groups || [];
			render();
		} else if (data.type === 'versions') {
			releases.set(data.address, { loading: false, result: data.result });
			state.groups = data.groups || state.groups;
			if (state.tab === 'browse' && state.selected === data.address) { render(); }
		} else if (data.type === 'browseSelection') {
			state.groups = data.groups;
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
