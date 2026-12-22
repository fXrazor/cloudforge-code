/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Share project page: a guided first share, day-to-day versions, and opening shared projects.
// Pure: no `vscode` import. Everything arrives by postMessage and is rendered with textContent.

import type { GitHubRepo } from './gitHubApi.ts';
import { isGitHostId, isRepositoryName, type GitHost, type GitHostId, type SecretWarning, type SyncStep } from './shareModel.ts';

export interface ShareSetupView {
	readonly suggestedName: string;
	readonly architectures: readonly { readonly name: string; readonly files: number }[];
	readonly otherFiles: number;
	readonly kept: readonly { readonly file: string; readonly reason: string }[];
	readonly warnings: readonly SecretWarning[];
	readonly notes: readonly string[];
	/** Set when sharing from here would publish more than this project. */
	readonly blocked?: string;
}

export interface SharedView {
	readonly address: string;
	readonly hostLabel: string;
	readonly isGitHub: boolean;
	readonly branch: string;
	/** The branch a suggestion was started from; present only while on a suggestion. */
	readonly mainBranch?: string;
	readonly status: string;
	readonly next: SyncStep;
	readonly changes: readonly { readonly file: string; readonly label: string; readonly architecture?: string; readonly conflict: boolean }[];
	readonly versions: readonly { readonly id: string; readonly note: string; readonly by: string; readonly when: string }[];
	readonly checked?: string;
}

export interface SharePageState {
	readonly type: 'state';
	readonly tab: 'project' | 'open';
	readonly projectName?: string;
	readonly git: 'ready' | 'missing' | 'off';
	readonly login?: string;
	readonly owners: readonly string[];
	readonly hosts: readonly GitHost[];
	readonly setup?: ShareSetupView;
	readonly shared?: SharedView;
	readonly repositories?: readonly GitHubRepo[];
	readonly busy?: string;
	readonly error?: string;
	readonly notice?: string;
}

export type SharePageMessage =
	| { readonly type: 'ready' | 'signIn' | 'installGit' | 'getLatest' | 'check' | 'backToMain' | 'cancelMerge' | 'copyInvite' | 'openWeb' | 'openPeople' | 'showHistory' | 'listRepositories' | 'newProject' | 'rescan' }
	| { readonly type: 'tab'; readonly tab: 'project' | 'open' }
	| { readonly type: 'newRepositoryPage'; readonly host: GitHostId; readonly name: string }
	| { readonly type: 'share'; readonly host: GitHostId; readonly owner: string; readonly name: string; readonly isPrivate: boolean; readonly address: string; readonly confirmed: boolean }
	| { readonly type: 'openFile' | 'openChange'; readonly file: string; readonly line?: number }
	| { readonly type: 'shareVersion'; readonly note: string }
	| { readonly type: 'propose'; readonly note: string }
	| { readonly type: 'resolve'; readonly file: string; readonly choice: 'mine' | 'theirs' | 'editor' }
	| { readonly type: 'invite'; readonly login: string; readonly canEdit: boolean }
	| { readonly type: 'openVersion'; readonly id: string }
	| { readonly type: 'openRepository'; readonly address: string };

const PLAIN_MESSAGES: ReadonlySet<string> = new Set(['ready', 'signIn', 'installGit', 'getLatest', 'check', 'backToMain', 'cancelMerge', 'copyInvite', 'openWeb', 'openPeople', 'showHistory', 'listRepositories', 'newProject', 'rescan']);

export function parseSharePageMessage(value: unknown): SharePageMessage | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const message = value as Record<string, unknown>;
	const text = (key: string, limit: number): string | undefined => typeof message[key] === 'string' && (message[key] as string).length <= limit ? message[key] as string : undefined;
	const file = text('file', 1024);
	const isFile = !!file && !file.startsWith('/') && !/[\\:\u0000-\u001f]/.test(file) && !file.split('/').includes('..');
	switch (message.type) {
		case 'tab':
			return message.tab === 'project' || message.tab === 'open' ? { type: 'tab', tab: message.tab } : undefined;
		case 'newRepositoryPage':
			return isGitHostId(message.host) && isRepositoryName(message.name) ? { type: 'newRepositoryPage', host: message.host, name: message.name } : undefined;
		case 'share': {
			const [owner, name, address] = [text('owner', 100), text('name', 100), text('address', 2048)];
			return isGitHostId(message.host) && owner !== undefined && name !== undefined && address !== undefined
				? { type: 'share', host: message.host, owner, name, isPrivate: message.isPrivate !== false, address: address.trim(), confirmed: message.confirmed === true }
				: undefined;
		}
		case 'openFile': case 'openChange':
			return isFile ? { type: message.type, file: file!, ...(typeof message.line === 'number' && Number.isSafeInteger(message.line) && message.line > 0 ? { line: message.line } : {}) } : undefined;
		case 'shareVersion': case 'propose': {
			const note = text('note', 2000);
			return note === undefined ? undefined : { type: message.type, note: note.trim() };
		}
		case 'resolve':
			return isFile && (message.choice === 'mine' || message.choice === 'theirs' || message.choice === 'editor') ? { type: 'resolve', file: file!, choice: message.choice } : undefined;
		case 'invite': {
			const login = text('login', 40)?.trim().replace(/^@/, '');
			return login && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login) ? { type: 'invite', login, canEdit: message.canEdit === true } : undefined;
		}
		case 'openVersion':
			return typeof message.id === 'string' && /^[0-9a-f]{40,64}$/.test(message.id) ? { type: 'openVersion', id: message.id } : undefined;
		case 'openRepository': {
			const address = text('address', 2048);
			return address ? { type: 'openRepository', address: address.trim() } : undefined;
		}
		default:
			return typeof message.type === 'string' && PLAIN_MESSAGES.has(message.type) ? { type: message.type } as SharePageMessage : undefined;
	}
}

export function buildSharePage({ nonce, cspSource }: { readonly nonce: string; readonly cspSource: string }): string {
	const csp = [`default-src 'none'`, `style-src ${cspSource} 'nonce-${nonce}'`, `script-src 'nonce-${nonce}'`, `font-src ${cspSource}`].join('; ');
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Share project</title>
<style nonce="${nonce}">
:root {
	--cf-violet: #714EFF;
	--cf-accent-text: #5634BA;
	--cf-selected: #EEEBFF;
	--cf-card: var(--vscode-editorWidget-background, #FBFCFE);
	--cf-border: var(--vscode-widget-border, var(--vscode-panel-border, #BFC4D0));
	--cf-muted: var(--vscode-descriptionForeground, #50586D);
	--cf-warning: var(--vscode-editorWarning-foreground, #774708);
	--cf-error: var(--vscode-errorForeground, #B3261E);
}
body.vscode-dark, body.vscode-high-contrast { --cf-accent-text: #CCBEFF; --cf-selected: #3A305A; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; padding: 28px 40px 56px; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: "Mona Sans", var(--vscode-font-family), "Segoe UI", Arial, sans-serif; font-size: 14px; line-height: 22px; }
main { max-width: 820px; margin: 0 auto; }
h1 { font-size: 22px; line-height: 30px; font-weight: 600; margin: 0 0 4px; overflow-wrap: anywhere; }
h2 { font-size: 15px; line-height: 22px; font-weight: 600; margin: 0 0 4px; }
p { margin: 0; }
.muted, .hint { color: var(--cf-muted); }
.hint { font-size: 12px; line-height: 18px; }
.warn { color: var(--cf-warning); }
.tabs { display: flex; gap: 4px; margin: 0 0 24px; border-bottom: 1px solid var(--cf-border); }
.tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--cf-muted); padding: 8px 12px; margin-bottom: -1px; }
.tabs button[aria-selected="true"] { color: var(--vscode-foreground); border-bottom-color: var(--cf-violet); }
button, input, select, textarea { font: inherit; font-size: 13px; }
button { line-height: 20px; font-weight: 500; cursor: pointer; border-radius: 6px; min-height: 32px; padding: 0 14px; }
button:disabled { opacity: 0.55; cursor: default; }
.primary { color: var(--vscode-button-foreground, #FFFFFF); background: var(--vscode-button-background, #5E3AD2); border: 1px solid transparent; }
.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground, #5131BF); }
.secondary { color: var(--vscode-foreground); background: transparent; border: 1px solid var(--cf-border); }
.secondary:hover:not(:disabled) { background: var(--vscode-toolbar-hoverBackground); }
.link { min-height: 0; padding: 0; border: 0; background: transparent; color: var(--vscode-textLink-foreground, var(--cf-accent-text)); text-align: left; overflow-wrap: anywhere; font-weight: 400; }
.link:hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--vscode-focusBorder, var(--cf-accent-text)); outline-offset: 2px; }
input[type="text"], select, textarea { width: 100%; min-height: 32px; padding: 5px 10px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--cf-border)); border-radius: 6px; }
textarea { min-height: 58px; resize: vertical; }
label.field { display: block; font-size: 12px; line-height: 18px; font-weight: 500; }
label.field > :is(input, select, textarea) { margin-top: 4px; }
.steps { list-style: none; padding: 0; margin: 24px 0 0; }
.steps > li { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 14px; padding: 0 0 28px; position: relative; }
.steps > li:not(:last-child)::before { content: ''; position: absolute; left: 13px; top: 30px; bottom: 2px; width: 2px; background: var(--cf-border); }
.number { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 600; background: var(--cf-selected); color: var(--cf-accent-text); }
.hosts { display: grid; grid-template-columns: repeat(auto-fit, minmax(134px, 1fr)); gap: 8px; margin-top: 12px; border: 0; padding: 0; min-width: 0; }
.host { position: relative; display: block; padding: 10px 12px; border: 1px solid var(--cf-border); border-radius: 8px; background: var(--cf-card); cursor: pointer; }
.host input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.host:has(input:checked) { border-color: var(--cf-violet); box-shadow: inset 0 0 0 1px var(--cf-violet); }
.host:has(input:focus-visible) { outline: 2px solid var(--vscode-focusBorder, var(--cf-accent-text)); outline-offset: 2px; }
.host b { display: block; font-size: 13px; font-weight: 600; }
.stack { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.row.stack { flex-direction: row; gap: 8px; }
.pair { display: grid; grid-template-columns: minmax(120px, 1fr) minmax(0, 2fr); gap: 12px; }
.choice { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; line-height: 20px; }
.choice input { margin: 3px 0 0; accent-color: var(--cf-violet); }
.panel { border: 1px solid var(--cf-border); border-radius: 10px; background: var(--cf-card); padding: 16px 18px; margin-top: 20px; }
.banner { padding: 10px 14px; border: 1px solid var(--cf-border); border-radius: 8px; margin-bottom: 16px; overflow-wrap: anywhere; }
.banner.error { border-color: var(--cf-error); color: var(--cf-error); }
.list { list-style: none; margin: 8px 0 0; padding: 0; }
.list > li { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; padding: 6px 0; border-top: 1px solid var(--cf-border); font-size: 13px; line-height: 20px; }
.list > li:first-child { border-top: 0; }
.list .main { min-width: 0; overflow-wrap: anywhere; }
.list .side { flex: none; color: var(--cf-muted); font-size: 12px; }
.repo { align-items: center !important; }
details > summary { cursor: pointer; font-size: 13px; margin-top: 10px; }
.status { font-size: 16px; line-height: 24px; font-weight: 600; margin: 16px 0 0; }
@media (max-width: 620px) { body { padding: 16px 14px 32px; } .pair { grid-template-columns: minmax(0, 1fr); } }
</style>
</head>
<body>
<main>
	<div class="tabs" role="tablist" aria-label="Share project">
		<button type="button" role="tab" id="tab-project" aria-controls="project">This project</button>
		<button type="button" role="tab" id="tab-open" aria-controls="open">Open a shared project</button>
	</div>
	<div id="busy" class="banner" role="status" hidden></div>
	<div id="error" class="banner error" role="alert" hidden></div>
	<div id="notice" class="banner" role="status" hidden></div>
	<section id="project" role="tabpanel" aria-labelledby="tab-project"></section>
	<section id="open" role="tabpanel" aria-labelledby="tab-open" hidden></section>
</main>
<script nonce="${nonce}">
(() => {
	const vscode = acquireVsCodeApi();
	const post = message => vscode.postMessage(message);
	const byId = id => document.getElementById(id);
	const saved = vscode.getState() || {};
	// What the person has typed, kept while the page redraws or is hidden.
	const form = Object.assign({ host: 'github', owner: '', name: '', isPrivate: true, address: '', confirmed: false, note: '', login: '', canEdit: true, openAddress: '', search: '' }, saved.form);
	let state;
	const remember = () => vscode.setState({ form });

	function el(tag, options, ...children) {
		const node = document.createElement(tag);
		for (const [key, value] of Object.entries(options || {})) {
			if (key === 'text') { node.textContent = value; }
			else if (key === 'class') { node.className = value; }
			else if (key === 'on') { for (const [event, handler] of Object.entries(value)) { node.addEventListener(event, handler); } }
			else if (key in node && key !== 'list') { node[key] = value; }
			else { node.setAttribute(key, value); }
		}
		node.append(...children.filter(child => child !== undefined && child !== null && child !== false));
		return node;
	}
	const button = (text, kind, onClick, options) => el('button', Object.assign({ type: 'button', class: kind, text, disabled: !!state.busy && kind !== 'link', on: { click: onClick } }, options));
	const hint = text => el('p', { class: 'hint', text });
	const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

	function input(id, label, key, options, onInput) {
		const box = el(options && options.multiline ? 'textarea' : 'input', { id, value: form[key], placeholder: options && options.placeholder || '', spellcheck: !!(options && options.multiline) });
		if (!(options && options.multiline)) { box.type = 'text'; }
		box.addEventListener('input', () => { form[key] = box.value; remember(); if (onInput) { onInput(); } });
		if (options && options.enter) { box.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); options.enter(); } }); }
		return el('label', { class: 'field' }, document.createTextNode(label), box);
	}

	function check(id, type, label, checked, onChange, note) {
		const box = el('input', { type, id, checked, name: type === 'radio' ? id.split('-')[0] : id, on: { change: () => { onChange(box.checked); remember(); } } });
		return el('label', { class: 'choice' }, box, el('span', {}, document.createTextNode(label), note ? hint(note) : undefined));
	}

	function step(number, title, ...content) {
		return el('li', {}, el('span', { class: 'number', text: String(number), 'aria-hidden': 'true' }), el('div', {}, el('h2', { text: title }), ...content));
	}

	function setupView(setup) {
		if (setup.blocked) {
			return [el('h1', { text: 'Share ' + state.projectName }), el('p', { class: 'panel', text: setup.blocked })];
		}
		if (!form.name) { form.name = setup.suggestedName; }
		const isGitHub = form.host === 'github';
		const host = state.hosts.find(item => item.id === form.host) || state.hosts[0];
		const hosts = el('fieldset', { class: 'hosts', 'aria-label': 'Where to share' }, ...state.hosts.map(item => {
			const radio = el('input', { type: 'radio', name: 'host', id: 'host-' + item.id, value: item.id, checked: item.id === form.host, on: { change: () => { form.host = item.id; remember(); render(); } } });
			return el('label', { class: 'host' }, radio, el('b', { text: item.label }), el('span', { class: 'hint', text: item.note }));
		}));

		let details;
		if (isGitHub && !state.login) {
			details = el('div', { class: 'stack' }, hint('Your browser opens to sign in. CloudForge never sees your password.'), el('div', { class: 'row' }, button('Sign in to GitHub', 'primary', () => post({ type: 'signIn' }), { id: 'signIn' })));
		} else if (isGitHub) {
			const owners = [state.login, ...state.owners.filter(owner => owner !== state.login)];
			if (!owners.includes(form.owner)) { form.owner = state.login; }
			const owner = el('select', { id: 'owner', on: { change: () => { form.owner = owner.value; remember(); } } }, ...owners.map(name => el('option', { value: name, text: name, selected: name === form.owner })));
			details = el('div', { class: 'stack' },
				el('div', { class: 'pair' }, el('label', { class: 'field' }, document.createTextNode('Owner'), owner), input('name', 'Repository name', 'name')),
				check('visibility-private', 'radio', 'Private', form.isPrivate, () => { form.isPrivate = true; }, 'Only you and people you invite can see it.'),
				check('visibility-public', 'radio', 'Public', !form.isPrivate, () => { form.isPrivate = false; }, 'Anyone on the internet can see the diagrams and Terraform.'));
		} else {
			details = el('div', { class: 'stack' },
				el('p', { class: 'hint', text: form.host === 'other' ? 'Make an empty repository on your server, without a README, then paste its address here.' : 'Make an empty repository on ' + host.label + ', without a README, then paste its address here.' }),
				form.host !== 'other' ? el('div', { class: 'row' }, button('Create a repository on ' + host.label, 'secondary', () => post({ type: 'newRepositoryPage', host: form.host, name: setup.suggestedName }), { id: 'newRepo' })) : undefined,
				input('address', 'Repository address', 'address', { placeholder: host.example }, updateShare),
				hint('The first time, Git asks you to sign in to ' + (form.host === 'other' ? 'your server' : host.label) + '. The host decides who can see the repository.'));
		}

		const goes = setup.architectures.map(item => el('li', {}, el('span', { class: 'main', text: item.name }), el('span', { class: 'side', text: plural(item.files, 'file', 'files') + ', with its diagram' })));
		if (setup.otherFiles) { goes.push(el('li', {}, el('span', { class: 'main', text: 'Project files' }), el('span', { class: 'side', text: plural(setup.otherFiles, 'file', 'files') }))); }
		const review = [el('ul', { class: 'list' }, ...goes)];
		for (const note of setup.notes) { review.push(el('p', { class: 'hint', text: note })); }
		if (setup.kept.length) {
			review.push(el('details', {}, el('summary', { text: plural(setup.kept.length, 'file stays', 'files stay') + ' on this computer' }),
				el('ul', { class: 'list' }, ...setup.kept.map(item => el('li', {}, el('span', { class: 'main', text: item.file }), el('span', { class: 'side', text: item.reason }))))));
		}
		if (setup.warnings.length) {
			review.push(el('p', { class: 'warn', text: 'These lines look like they hold secrets. Anyone who can open the repository could read them, even after you remove them later.' }),
				el('ul', { class: 'list' }, ...setup.warnings.map(item => el('li', {}, item.line ? button(item.file + ', line ' + item.line, 'link main', () => post({ type: 'openFile', file: item.file, line: item.line })) : el('span', { class: 'main', text: item.file }), el('span', { class: 'side', text: item.what })))),
				el('div', { class: 'stack' }, el('div', { class: 'row' }, button('Check again', 'secondary', () => post({ type: 'rescan' }))), check('confirmed', 'checkbox', 'I have checked these lines and want to share them', form.confirmed, value => { form.confirmed = value; updateShare(); })));
		} else {
			form.confirmed = false;
		}
		const share = button('Share project', 'primary', () => post({ type: 'share', host: form.host, owner: form.owner, name: form.name.trim(), isPrivate: form.isPrivate, address: form.address, confirmed: form.confirmed }), { id: 'share' });
		return [
			el('h1', { text: 'Share ' + state.projectName }),
			el('p', { class: 'muted', text: 'Put this project in a Git repository so others can open the same diagrams and Terraform, and every version is kept.' }),
			el('ol', { class: 'steps' }, step(1, 'Choose where to share it', hosts), step(2, isGitHub ? (state.login ? 'Name the repository' : 'Sign in') : 'Connect a repository', details), step(3, 'Check what will be shared', ...review, el('div', { class: 'row stack' }, share))),
		];
	}

	function updateShare() {
		const share = byId('share');
		if (!share || !state.setup) { return; }
		const ready = form.host === 'github' ? !!state.login : form.address.trim().length > 8;
		share.disabled = !!state.busy || !ready || (state.setup.warnings.length > 0 && !form.confirmed);
	}

	function sharedView(shared) {
		const conflicts = shared.changes.filter(item => item.conflict);
		const changes = shared.changes.filter(item => !item.conflict);
		const nodes = [
			el('h1', { text: state.projectName }),
			el('div', { class: 'row' }, el('span', { class: 'muted', text: 'Shared on ' + shared.hostLabel + ', ' + (shared.mainBranch ? 'suggestion ' : 'branch ') + shared.branch }), button(shared.address, 'link', () => post({ type: 'openWeb' }))),
			el('p', { class: 'status', id: 'status', text: shared.status }),
		];
		if (conflicts.length) {
			nodes.push(el('div', { class: 'panel' }, el('h2', { text: 'Choose which to keep' }),
				el('ul', { class: 'list' }, ...conflicts.map(item => el('li', {}, el('span', { class: 'main', text: (item.architecture ? item.architecture + ': ' : '') + item.label }),
					el('span', { class: 'row' }, button('Keep mine', 'secondary', () => post({ type: 'resolve', file: item.file, choice: 'mine' })), button('Use theirs', 'secondary', () => post({ type: 'resolve', file: item.file, choice: 'theirs' })), item.label !== 'Diagram layout' ? button('Combine by hand', 'secondary', () => post({ type: 'resolve', file: item.file, choice: 'editor' })) : undefined)))),
				el('div', { class: 'row stack' }, button('Continue', 'primary', () => post({ type: 'getLatest' }), { id: 'continueMerge' }), button('Go back to before', 'secondary', () => post({ type: 'cancelMerge' })))));
			return nodes;
		}
		const latest = button('Get latest', shared.next === 'getLatest' ? 'primary' : 'secondary', () => post({ type: 'getLatest' }), { id: 'getLatest' });
		nodes.push(el('div', { class: 'row stack' }, latest, button('Check for newer versions', 'secondary', () => post({ type: 'check' })), shared.mainBranch ? button('Go back to ' + shared.mainBranch, 'secondary', () => post({ type: 'backToMain' })) : undefined, shared.checked ? hint(shared.checked) : undefined));
		if (changes.length || shared.next === 'share') {
			nodes.push(el('div', { class: 'panel' }, el('h2', { text: 'Share your changes' }),
				changes.length ? el('ul', { class: 'list' }, ...changes.map(item => el('li', {}, button(item.label, 'link main', () => post({ type: 'openChange', file: item.file })), el('span', { class: 'side', text: item.architecture || 'Project' })))) : undefined,
				el('div', { class: 'stack' }, input('note', 'What did you change? (optional)', 'note', { multiline: true, placeholder: 'Added a private endpoint for the database' }),
					el('div', { class: 'row' }, button('Share version', shared.next === 'getLatest' ? 'secondary' : 'primary', () => post({ type: 'shareVersion', note: form.note }), { id: 'shareVersion' }),
						!shared.mainBranch ? button('Suggest changes', 'secondary', () => post({ type: 'propose', note: form.note }), { title: 'Send your changes for review without changing the shared version' }) : undefined))));
		}
		nodes.push(el('div', { class: 'panel' }, el('h2', { text: 'People' }),
			shared.isGitHub ? el('div', { class: 'stack' }, input('login', 'Invite by GitHub username', 'login', { placeholder: 'octocat', enter: invite }), check('canEdit', 'checkbox', 'Can change the project', form.canEdit, value => { form.canEdit = value; }, 'On a personal GitHub account, everyone you invite can make changes.'),
				el('div', { class: 'row' }, button('Send invite', 'secondary', invite), button('Copy invite text', 'secondary', () => post({ type: 'copyInvite' })), button('Manage access', 'secondary', () => post({ type: 'openPeople' }))))
				: el('div', { class: 'row stack' }, button('Copy invite text', 'secondary', () => post({ type: 'copyInvite' })), button('Manage access on ' + shared.hostLabel, 'secondary', () => post({ type: 'openPeople' })))));
		if (shared.versions.length) {
			nodes.push(el('div', { class: 'panel' }, el('h2', { text: 'Versions' }),
				el('ul', { class: 'list' }, ...shared.versions.map(item => el('li', {}, button(item.note, 'link main', () => post({ type: 'openVersion', id: item.id })), el('span', { class: 'side', text: item.by + (item.when ? ', ' + item.when : '') })))),
				el('div', { class: 'row stack' }, button('Show full history', 'secondary', () => post({ type: 'showHistory' })))));
		}
		return nodes;
	}
	function invite() { if (form.login.trim()) { post({ type: 'invite', login: form.login, canEdit: form.canEdit }); } }

	function openView() {
		const open = () => { if (form.openAddress.trim()) { post({ type: 'openRepository', address: form.openAddress }); } };
		const nodes = [
			el('h1', { text: 'Open a shared project' }),
			el('p', { class: 'muted', text: 'CloudForge downloads a copy to this computer, with its diagrams and Terraform.' }),
			el('div', { class: 'panel' }, el('h2', { text: 'From an address' }), el('div', { class: 'stack' }, input('openAddress', 'GitHub, GitLab, Azure DevOps, Bitbucket or any Git address', 'openAddress', { placeholder: 'https://github.com/someone/project', enter: open }), el('div', { class: 'row' }, button('Open project', 'primary', open)))),
		];
		const github = el('div', { class: 'panel' }, el('h2', { text: 'From your GitHub account' }));
		if (!state.login) {
			github.append(el('div', { class: 'stack' }, hint('Sign in to see repositories you own or were invited to.'), el('div', { class: 'row' }, button('Sign in to GitHub', 'secondary', () => post({ type: 'signIn' })))));
		} else if (!state.repositories) {
			github.append(el('div', { class: 'row stack' }, button('Show my repositories', 'secondary', () => post({ type: 'listRepositories' }))));
		} else {
			const list = el('ul', { class: 'list', id: 'repos' });
			const fill = () => {
				const terms = form.search.trim().toLowerCase().split(/\\s+/).filter(Boolean);
				const found = state.repositories.filter(repo => terms.every(term => (repo.fullName + ' ' + repo.description).toLowerCase().includes(term)));
				list.replaceChildren(...found.slice(0, 50).map(repo => el('li', { class: 'repo' },
					el('span', { class: 'main' }, el('b', { text: repo.fullName }), hint([repo.isProject ? 'CloudForge project' : '', repo.isPrivate ? 'Private' : 'Public', repo.description].filter(Boolean).join(' · '))),
					button('Open', 'secondary', () => post({ type: 'openRepository', address: repo.cloneUrl }), { 'aria-label': 'Open ' + repo.fullName }))));
				if (!found.length) { list.append(el('li', {}, el('span', { class: 'muted', text: state.repositories.length ? 'No repositories match.' : 'This account has no repositories yet.' }))); }
				else if (found.length > 50) { list.append(el('li', {}, el('span', { class: 'muted', text: 'Showing 50 of ' + found.length + '. Search to narrow it down.' }))); }
			};
			github.append(el('div', { class: 'stack' }, input('search', 'Search repositories', 'search', {}, fill)), list);
			fill();
		}
		nodes.push(github);
		return nodes;
	}

	function projectView() {
		if (!state.projectName) {
			return [el('h1', { text: 'Share project' }), el('p', { class: 'muted', text: 'Open or create a CloudForge project first. Then you can share it here.' }), el('div', { class: 'row stack' }, button('New project', 'primary', () => post({ type: 'newProject' })), button('Open a shared project', 'secondary', () => post({ type: 'tab', tab: 'open' })))];
		}
		if (state.shared) { return sharedView(state.shared); }
		if (state.setup) { return setupView(state.setup); }
		return [el('h1', { text: 'Share ' + state.projectName }), el('p', { class: 'muted', text: 'Reading the project…' })];
	}

	function render() {
		if (!state) { return; }
		// Redrawing must not take the caret out of the box someone is typing in.
		const active = document.activeElement;
		const focus = active && active.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : undefined;
		for (const [id, text] of [['busy', state.busy], ['error', state.error], ['notice', state.notice]]) { byId(id).textContent = text || ''; byId(id).hidden = !text; }
		for (const tab of ['project', 'open']) {
			const selected = tab === state.tab;
			byId('tab-' + tab).setAttribute('aria-selected', String(selected));
			byId('tab-' + tab).tabIndex = selected ? 0 : -1;
			byId(tab).hidden = !selected;
		}
		if (state.git !== 'ready') {
			const missing = state.git === 'missing';
			byId(state.tab).replaceChildren(el('h1', { text: missing ? 'Git is needed to share projects' : 'Git is turned off' }), el('p', { class: 'muted', text: missing ? 'Git is a free tool that keeps and sends versions. CloudForge can install it for you.' : 'Trust this window and turn on Git in Settings, then open this page again.' }), missing ? el('div', { class: 'row stack' }, button('Install Git', 'primary', () => post({ type: 'installGit' }))) : '');
			return;
		}
		byId('project').replaceChildren(...projectView().filter(Boolean));
		byId('open').replaceChildren(...openView().filter(Boolean));
		updateShare();
		remember();
		const target = focus && byId(focus.id);
		if (target) { target.focus({ preventScroll: true }); if (typeof focus.start === 'number' && target.setSelectionRange) { try { target.setSelectionRange(focus.start, focus.end); } catch { /* not a text box */ } } }
	}

	window.addEventListener('message', event => {
		const message = event.data;
		if (!message) { return; }
		if (message.type === 'state') { state = message; render(); }
		if (message.type === 'clear') { for (const key of message.keys) { form[key] = ''; } remember(); render(); }
	});
	for (const tab of ['project', 'open']) {
		byId('tab-' + tab).addEventListener('click', () => post({ type: 'tab', tab }));
		byId('tab-' + tab).addEventListener('keydown', event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { const other = tab === 'project' ? 'open' : 'project'; byId('tab-' + other).focus(); post({ type: 'tab', tab: other }); } });
	}
	post({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
