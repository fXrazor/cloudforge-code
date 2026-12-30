/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// @ts-check
/* CloudForge Template Library page. Plain browser script, no framework. Every value from the
   extension is escaped with esc() before it becomes markup, and no inline styles are written, so
   the page runs under a nonce-only CSP. The design is the approved Checkpoint 3 mock-up. */
(function () {
	'use strict';
	// @ts-ignore acquireVsCodeApi is provided by the webview host.
	const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : { postMessage() { }, getState() { return undefined; }, setState() { } };
	const post = message => vscode.postMessage(message);

	/* ---------- Small helpers ---------- */
	const $ = (s, r = document) => r.querySelector(s);
	const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
	const markUri = $('meta[name="cloudforge-library-mark"]')?.content;
	const libraryHeading = '<h1 class="library-heading">' + (markUri ? '<img src="' + esc(markUri) + '" alt="">' : '') + 'Template Library</h1>';
	const cap = s => s === 'fundamentals' ? 'Study labs' : s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
	const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	const keyOf = t => t.id + '@' + t.version;
	const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
	const P = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud', kubernetes: 'Kubernetes', other: 'Other', multi: 'Multi-cloud' };
	const PROVIDER_MARK = { azure: 'provider-azure.svg', aws: 'provider-aws.svg', gcp: 'provider-gcp.svg', kubernetes: 'icon-library/thesvg/kubernetes.svg' };
	const TRUST = { official: 'Official', verified: 'Verified', community: 'Community', local: 'My Library' };
	const SOURCE = { builtin: 'Built in', local: 'My Library', remote: 'Downloaded' };
	const LEVEL = { beginner: 1, intermediate: 2, advanced: 3 };
	const LEVEL_LABEL = { beginner: 'Basic', intermediate: 'Intermediate', advanced: 'Advanced' };
	const LEVEL_MEANING = { beginner: 'Start with one service', intermediate: 'Run one production workload', advanced: 'Build a shared platform or govern multiple environments' };
	const READINESS = { 'deployable': ['Ready to deploy', 'Plans with its defaults once you are signed in.'], 'needs-configuration': ['Needs your values', 'Fill in the parameters marked as needed first.'], 'needs-elevated-permissions': ['Needs extra permissions', 'Creates roles or directory objects, which Contributor alone cannot do.'], 'design-only': ['Design only', 'For study on the canvas; not meant to be deployed as it is.'] };
	const EXPOSURE = { minimal: 'Minimal', low: 'Low', moderate: 'Moderate', high: 'High' };
	/** Exam names, sent by the host. */
	let EXAMS = {};
	const LEVEL_SHELF = { beginner: 'Quick starts', intermediate: 'Run a workload', advanced: 'Build a platform' };
	const PROVIDER_DOCS = {
		azure: [
			{ title: 'Azure Architecture Center', url: 'https://learn.microsoft.com/en-us/azure/architecture/' },
			{ title: 'Terraform azurerm provider docs', url: 'https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs' },
		],
		aws: [
			{ title: 'AWS Architecture Center', url: 'https://aws.amazon.com/architecture/' },
			{ title: 'Terraform aws provider docs', url: 'https://registry.terraform.io/providers/hashicorp/aws/latest/docs' },
		],
		gcp: [
			{ title: 'Google Cloud Architecture Center', url: 'https://cloud.google.com/architecture' },
			{ title: 'Terraform google provider docs', url: 'https://registry.terraform.io/providers/hashicorp/google/latest/docs' },
		],
		kubernetes: [
			{ title: 'Kubernetes Documentation', url: 'https://kubernetes.io/docs/home/' },
			{ title: 'Terraform kubernetes provider docs', url: 'https://registry.terraform.io/providers/hashicorp/kubernetes/latest/docs' },
		],
	};
	const LIBRARY_DOCS = [
		{ title: 'Terraform Language', url: 'https://developer.hashicorp.com/terraform/language' },
		{ title: 'OpenTofu Docs', url: 'https://opentofu.org/docs/' },
		{ title: 'Azure Architecture', url: 'https://learn.microsoft.com/en-us/azure/architecture/' },
		{ title: 'AWS Architecture', url: 'https://aws.amazon.com/architecture/' },
		{ title: 'Google Cloud Architecture', url: 'https://cloud.google.com/architecture' },
		{ title: 'Kubernetes Docs', url: 'https://kubernetes.io/docs/home/' },
	];
	const isHttpsUrl = u => typeof u === 'string' && /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s<>"]*)?$/.test(u);
	const extLink = (label, url) => isHttpsUrl(url) ? '<a href="' + esc(url) + '" data-ext="' + esc(url) + '">' + esc(label) + ' <span aria-hidden="true">↗</span></a>' : esc(label);
	const ICON = {
		ok: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="6.3"/><path d="M5.2 8.2l1.9 1.9 3.8-4"/></svg>',
		warn: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3.2M8 11.6v.1"/></svg>',
		err: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="6.3"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"/></svg>',
		info: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="6.3"/><path d="M8 7.2v4M8 4.8v.1"/></svg>',
		search: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14"/></svg>',
		grid: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
		list: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2" y="3" width="12" height="2" rx="1"/><rect x="2" y="7" width="12" height="2" rx="1"/><rect x="2" y="11" width="12" height="2" rx="1"/></svg>',
		filter: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 3h12l-4.5 5.5V13l-3 1V8.5z"/></svg>',
		import: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M8 2v8M5 7l3 3 3-3M3 12.5h10"/></svg>',
		refresh: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8"/></svg>',
		close: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
	};
	const st = (kind, text) => '<span class="st ' + kind + '">' + ICON[kind] + esc(text) + '</span>';

	/* ---------- State ---------- */
	const saved = (() => { try { return vscode.getState() || {}; } catch { return {}; } })();
	const S = {
		assets: '', project: undefined, page: undefined, error: undefined, loading: true,
		route: saved.route === 'details' ? 'details' : 'library', key: saved.key, detailTab: saved.detailTab || 'overview', tfFile: undefined,
		q: '', sort: saved.sort || 'recommended', layout: saved.layout === 'list' ? 'list' : 'grid', provider: 'all', level: 'all',
		facets: { templateType: new Set(), categories: new Set(), certifications: new Set(), readiness: new Set(), difficulty: new Set(), trust: new Set(), source: new Set() },
		drawer: false, menu: false, previews: {}, details: {}, compat: {}, wizard: undefined, quick: undefined, heroVB: undefined,
		modal: undefined, pending: undefined, creatingKey: undefined,
		catalogue: [], catalogueTotal: 0, fetching: undefined, guideOpen: false, listSig: '',
	};
	function remember() {
		try { vscode.setState({ route: S.route, key: S.key, detailTab: S.detailTab, sort: S.sort, layout: S.layout }); } catch { /* ignore */ }
	}
	const templates = () => (S.page && S.page.templates) || [];
	const byKey = key => templates().find(t => keyOf(t) === key);
	// The service resolves previews by id and version, in source order. Keep
	// separate library management entries but show each preview only once.
	function galleryTemplates() {
		const entries = new Map();
		for (const template of templates()) {
			const key = keyOf(template);
			if (!entries.has(key)) { entries.set(key, template); }
		}
		return [...entries.values()];
	}
	const clusterNote = t => t.providers.includes('kubernetes') ? '<p class="note">These Terraform resources run inside a Kubernetes cluster. Verify the current kubeconfig context, namespace and permissions before planning.</p>' : '';
	const providerOf = t => t.providers.length > 1 ? 'multi' : (P[t.providers[0]] ? t.providers[0] : 'other');
	const constraintText = t => Object.entries(t.compatibility).map(([address, range]) => address.split('/').pop() + ' ' + range).join(', ');

	let toastTimer;
	function toast(message, kind = 'ok') {
		const el = $('#toast');
		el.innerHTML = '<span class="ic ' + kind + '">' + ICON[kind] + '</span><span>' + esc(message) + '</span>';
		el.hidden = false;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => { el.hidden = true; }, 5200);
	}

	/* ---------- Compatibility labels ---------- */
	function compatSummary(t) {
		const entry = S.compat[keyOf(t)];
		const arch = S.project && S.project.activeName;
		if (!entry || !entry.result) {
			return { kind: '', short: constraintText(t), long: '' };
		}
		const rows = entry.result.providers;
		const conflict = rows.find(p => p.status === 'conflictWithLock' || p.status === 'conflictWithConstraint');
		if (conflict) {
			return { kind: 'warn', short: conflict.status === 'conflictWithLock' ? 'Conflicts with lock' : 'Conflicts with constraint', long: (entry.lines || []).join(' ') };
		}
		const fits = rows.filter(p => p.status === 'compatible' || p.status === 'compatibleUntested');
		const adds = rows.filter(p => p.status === 'notInProject');
		if (!fits.length && adds.length) {
			return { kind: 'info', short: 'Adds ' + adds.map(p => p.provider.split('/').pop()).join(', '), long: (entry.lines || []).join(' ') };
		}
		if (rows.some(p => p.status === 'compatibleUntested')) {
			return { kind: 'ok', short: 'Fits, untested', long: (entry.lines || []).join(' ') };
		}
		return { kind: 'ok', short: arch ? 'Fits ' + arch : 'Fits', long: (entry.lines || []).join(' ') };
	}
	const compatHtml = t => { const c = compatSummary(t); return c.kind ? st(c.kind, c.short) : '<span class="st mono">' + esc(c.short) + '</span>'; };
	function trustPill(t) {
		let out = '<span class="pill ' + (t.trust === 'local' ? 'local' : 'official') + '">' + esc(TRUST[t.trust] || t.trust) + '</span>';
		if (t.lifecycle === 'experimental') { out += ' <span class="pill exp">Experimental</span>'; }
		if (t.lifecycle === 'deprecated') { out += ' <span class="pill exp">Deprecated</span>'; }
		if (t.highRiskFindings > 0) { out += ' <span class="pill risk">' + ICON.warn + 'High risk accepted</span>'; }
		return out;
	}

	/* ---------- Architecture diagrams ----------
	   Drawn the way the Studio canvas draws them: a provider boundary, resource groups and networks as nested containers,
	   resources as icon nodes and Terraform references as arrows. Cards use the same drawing without node text. */
	const GLYPH = {
		rg: '<rect x="2.5" y="3.5" width="11" height="9" rx="1.5" stroke-dasharray="2 1.5"/><path d="M5 6.5h6"/>',
		net: '<circle cx="8" cy="3.5" r="1.8"/><circle cx="3.5" cy="12" r="1.8"/><circle cx="12.5" cy="12" r="1.8"/><path d="M7 5L4.5 10.4M9 5l2.5 5.4M5.3 12h5.4"/>',
		subnet: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke-dasharray="2.2 1.6"/><path d="M5.5 8h5"/>',
		peer: '<circle cx="4" cy="8" r="2.3"/><circle cx="12" cy="8" r="2.3"/><path d="M6.3 8h3.4"/>',
		shield: '<path d="M8 1.8l5 2v4.1c0 3-2.1 5.1-5 6.3-2.9-1.2-5-3.3-5-6.3V3.8z"/>',
		link: '<path d="M6.5 9.5l3-3M5 7.5L3.8 8.7a2.3 2.3 0 0 0 3.3 3.3l1.2-1.2M11 8.5l1.2-1.2a2.3 2.3 0 0 0-3.3-3.3L7.7 5.2"/>',
		route: '<path d="M2.5 5.5h9.5l-2.2-2.2M13.5 10.5H4l2.2 2.2"/>',
		wheel: '<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="1.6"/><path d="M8 2.2v4.2M8 9.6v4.2M2.2 8h4.2M9.6 8h4.2"/>',
		key: '<circle cx="5" cy="8" r="2.6"/><path d="M7.6 8h6M11.6 8v2.4M13.6 8v1.8"/>',
		stack: '<rect x="3" y="2.5" width="10" height="3" rx="1"/><rect x="3" y="6.5" width="10" height="3" rx="1"/><rect x="3" y="10.5" width="10" height="3" rx="1"/>',
		hub: '<circle cx="8" cy="8" r="2.4"/><circle cx="8" cy="2.4" r="1.2"/><circle cx="8" cy="13.6" r="1.2"/><circle cx="2.4" cy="8" r="1.2"/><circle cx="13.6" cy="8" r="1.2"/><path d="M8 3.6v2M8 10.4v2M3.6 8h2M10.4 8h2"/>',
		doc: '<path d="M4 1.8h5.5L12.5 5v9.2H4z"/><path d="M6 8h4.5M6 10.6h4.5"/>',
		brace: '<path d="M6 2.5c-1.8 0-1.8 1.2-1.8 2.6S3.6 7.6 2.5 8c1.1.4 1.7 1.5 1.7 2.9s0 2.6 1.8 2.6M10 2.5c1.8 0 1.8 1.2 1.8 2.6s.6 2.5 1.7 2.9c-1.1.4-1.7 1.5-1.7 2.9s0 2.6-1.8 2.6"/>',
		module: '<rect x="2.5" y="2.5" width="5" height="5" rx="1"/><rect x="8.5" y="2.5" width="5" height="5" rx="1"/><rect x="2.5" y="8.5" width="5" height="5" rx="1"/><rect x="8.5" y="8.5" width="5" height="5" rx="1"/>',
		data: '<ellipse cx="8" cy="4" rx="5" ry="1.8"/><path d="M3 4v8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V4"/>',
		box: '<rect x="3" y="3" width="10" height="10" rx="1.5"/>',
		cloud: '<path d="M4.5 12.5h7.2a3 3 0 0 0 .3-6 4 4 0 0 0-7.7.9A2.6 2.6 0 0 0 4.5 12.5z"/>',
	};
	const GLYPH_OF = [
		[/resource_group$/, 'rg'], [/(virtual_network|_vpc|compute_network)$/, 'net'], [/subnet(work)?$/, 'subnet'], [/peering|attachment/, 'peer'],
		[/security_group|firewall|network_policy|policy/, 'shield'], [/association|_link$/, 'link'], [/route|router/, 'route'],
		[/kubernetes_cluster|eks_cluster|container_cluster|deployment/, 'wheel'], [/iam|role|identity/, 'key'], [/node_group|backend|versioning/, 'stack'],
		[/transit_gateway$|service$/, 'hub'], [/log|config_map|flow/, 'doc'], [/namespace/, 'brace'],
	];
	function glyphKey(node) {
		if (node.role === 'module') { return 'module'; }
		if (node.role === 'data') { return 'data'; }
		const hit = GLYPH_OF.find(([re]) => re.test(node.type));
		return hit ? hit[1] : 'box';
	}
	const glyph = (k, x, y, s) => '<g class="glyph" transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">' + (GLYPH[k] || GLYPH.box) + '</g>';
	const iconUrl = path => path && S.assets ? S.assets + '/' + path.split('/').map(encodeURIComponent).join('/') : '';
	function iconImg(path, fallback, x, y, size) {
		const src = iconUrl(path);
		return src ? '<image href="' + esc(src) + '" x="' + x + '" y="' + y + '" width="' + size + '" height="' + size + '"/>' : glyph(fallback, x + size * .1, y + size * .1, size * .8 / 16);
	}
	function fit(text, px, max) { const n = Math.floor(max / px); return text.length > n ? text.slice(0, Math.max(1, n - 1)) + '…' : text; }
	function edgePath(a, b) {
		const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
		if (b.x >= a.x + a.w - 4 || b.x + b.w <= a.x + 4) {
			const right = bcx > acx;
			const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w;
			const y1 = a.leaf ? acy : clamp(bcy, a.y + 20, a.y + a.h - 20), y2 = b.leaf ? bcy : clamp(acy, b.y + 20, b.y + b.h - 20);
			const m = (x1 + x2) / 2;
			return 'M' + x1 + ' ' + y1 + ' C' + m + ' ' + y1 + ' ' + m + ' ' + y2 + ' ' + x2 + ' ' + y2;
		}
		const down = bcy > acy;
		const y1 = down ? a.y + a.h : a.y, y2 = down ? b.y : b.y + b.h;
		const x1 = a.leaf ? acx : clamp(bcx, a.x + 20, a.x + a.w - 20), x2 = b.leaf ? bcx : clamp(acx, b.x + 20, b.x + b.w - 20);
		const m = (y1 + y2) / 2;
		return 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + m + ' ' + x2 + ' ' + m + ' ' + x2 + ' ' + y2;
	}
	/* Same proportions as the Studio canvas: icon-first resource nodes and containers with a heading row. */
	const DIM = { full: { NW: 128, NH: 104, PAD: 18, TOP: 46, GAP: 28, CH: 7.2 }, card: { NW: 84, NH: 84, PAD: 16, TOP: 50, GAP: 20, CH: 12.4 } };
	function groupKind(e) {
		if (e.cloud) { return 'cloud'; }
		const type = e.node.type;
		if (/(resource_group|management_group|organizational_unit|shared_vpc_host_project)$/.test(type)) { return 'rg'; }
		if (/namespace/.test(type)) { return 'ns'; }
		if (/subnet(work)?$/.test(type)) { return 'subnet'; }
		return 'net';
	}
	const GSTYLE = { cloud: ['cloud', '', .03], rg: ['rg', '6 4', 0], net: ['net', '', .07], subnet: ['subnet', '5 4', .07], ns: ['brace', '', .07] };
	const groupName = e => e.cloud ? P[e.provider] || 'Resources' : e.node.label + ' ' + e.node.name;
	const groupDetail = e => e.cloud ? '' : e.node.detail || '';
	function buildTree(dg) {
		const byId = new Map(dg.nodes.map(n => [n.id, n]));
		const kids = new Map();
		const roots = {};
		for (const n of dg.nodes) {
			const parent = n.parent && byId.has(n.parent) && byId.get(n.parent).container ? n.parent : undefined;
			if (parent) { (kids.get(parent) || kids.set(parent, []).get(parent)).push(n); } else { (roots[n.provider] = roots[n.provider] || []).push(n); }
		}
		const make = n => n.container ? { group: true, node: n, kids: (kids.get(n.id) || []).map(make) } : { leaf: true, node: n };
		const frames = dg.providers.filter(p => roots[p]).map(p => ({ group: true, cloud: true, provider: p, kids: roots[p].map(make) }));
		return frames.length === 1 ? frames[0] : { flow: true, kids: frames };
	}
	/** Lays items out in rows, choosing the column count whose shape is closest to `target` with little waste. */
	function pack(items, gap, target) {
		let best;
		for (let cols = 1; cols <= items.length; cols++) {
			const rows = [];
			for (let i = 0; i < items.length; i += cols) { rows.push(items.slice(i, i + cols)); }
			const widths = rows.map(r => r.reduce((s, c) => s + c.w, 0) + gap * (r.length - 1));
			const heights = rows.map(r => Math.max(...r.map(c => c.h)));
			const W = Math.max(...widths), H = heights.reduce((s, h) => s + h, 0) + gap * (rows.length - 1);
			const area = items.reduce((s, c) => s + c.w * c.h, 0);
			const score = Math.abs(Math.log((W / H) / target)) + (1 - area / (W * H)) * .9;
			if (!best || score < best.score) { best = { score, W, H, rows, widths, heights }; }
		}
		const pos = [];
		let y = 0;
		best.rows.forEach((row, r) => {
			let x = (best.W - best.widths[r]) / 2;
			row.forEach(c => { pos.push({ c, x, y: y + (best.heights[r] - c.h) / 2 }); x += c.w + gap; });
			y += best.heights[r] + gap;
		});
		return { w: best.W, h: best.H, pos };
	}
	function measure(e, D, card) {
		if (e.leaf) { e.w = D.NW; e.h = D.NH; return; }
		e.kids.forEach(k => measure(k, D, card));
		const groups = e.kids.filter(k => !k.leaf), leaves = e.kids.filter(k => k.leaf);
		const items = groups.slice();
		if (leaves.length) {
			const block = { block: true, kids: leaves };
			const laid = pack(leaves, D.GAP, leaves.length <= 3 ? 99 : 1.4);
			block.w = laid.w; block.h = laid.h; block.laid = laid;
			items.push(block);
		}
		if (e.flow) {
			const laid = items.length ? pack(items, D.GAP * 1.5, 1.6) : { w: 0, h: 0, pos: [] };
			e.laid = laid; e.w = laid.w; e.h = laid.h;
			return;
		}
		const head = card ? groupName(e).length * D.CH + 84 : groupName(e).length * D.CH + groupDetail(e).length * 6.6 + 120;
		if (!items.length) { e.w = Math.max(card ? 200 : 210, head); e.h = card ? 110 : 96; e.laid = { w: 0, h: 0, pos: [] }; return; }
		const laid = pack(items, D.GAP, e.cloud ? 1.7 : 1.5);
		e.laid = laid;
		e.w = Math.max(D.PAD * 2 + laid.w, head);
		e.h = D.TOP + D.PAD + laid.h;
	}
	function place(e, x, y, D, out) {
		e.x = x; e.y = y;
		if (e.leaf) { out.nodes.push(e); out.boxes[e.node.id] = e; return; }
		if (e.block) { e.laid.pos.forEach(p => place(p.c, x + p.x, y + p.y, D, out)); return; }
		if (!e.flow) { out.groups.push(e); if (e.node) { out.boxes[e.node.id] = e; } }
		const ox = e.flow ? 0 : D.PAD + ((e.w - D.PAD * 2) - e.laid.w) / 2, oy = e.flow ? 0 : D.TOP;
		e.laid.pos.forEach(p => place(p.c, x + ox + p.x, y + oy + p.y, D, out));
	}
	const countInside = e => e.kids.length;
	let dgSeq = 0;
	/** A service with this many incoming lines is shared (logs, key vault): its lines show on hover. */
	const SHARED_LINES = 5;
	function layoutDiagram(dg, mode) {
		const D = mode === 'card' ? DIM.card : DIM.full;
		const root = buildTree(dg);
		measure(root, D, mode === 'card');
		const out = { boxes: {}, groups: [], nodes: [] };
		place(root, 0, 0, D, out);
		return { root, D, ...out };
	}
	function cardDiagram(dg) {
		if (dg.nodes.length < 40) { return dg; }
		const children = new Map();
		const nodes = dg.nodes.filter(n => n.container);
		const visible = new Map(nodes.map(n => [n.id, n.id]));
		for (const node of dg.nodes) {
			if (node.container) { continue; }
			const key = node.parent || node.provider;
			if (!children.has(key)) { children.set(key, new Map()); }
			const kinds = children.get(key);
			const type = node.role + ':' + node.type;
			if (!kinds.has(type)) { kinds.set(type, []); }
			kinds.get(type).push(node);
		}
		for (const kinds of children.values()) {
			const groups = [...kinds.values()];
			const limit = 6;
			const shown = groups.slice(0, groups.length > limit ? limit - 1 : limit);
			const rest = groups.slice(shown.length).flat();
			for (const copies of shown) {
				const first = copies[0];
				nodes.push(copies.length > 1 ? { ...first, stack: copies.length, stackLabel: first.label } : first);
				copies.forEach(node => visible.set(node.id, first.id));
			}
			if (rest.length) {
				const first = rest[0];
				nodes.push({ ...first, label: 'More resources', icon: undefined, stack: rest.length, stackLabel: 'resources' });
				rest.forEach(node => visible.set(node.id, first.id));
			}
		}
		const edges = [];
		const seen = new Set();
		for (const [from, to] of dg.edges) {
			const a = visible.get(from), b = visible.get(to);
			const key = a + ' → ' + b;
			if (a && b && a !== b && !seen.has(key)) {
				edges.push([a, b]);
				seen.add(key);
			}
		}
		return { ...dg, nodes, edges };
	}

	function diagramSvg(t, dg, mode) {
		if (!dg || !dg.nodes.length) { return ''; }
		const card = mode === 'card';
		const fullCount = dg.nodes.length;
		if (card) { dg = cardDiagram(dg); }
		const { root, D, boxes, groups, nodes } = layoutDiagram(dg, mode);
		const M = card ? 12 : 28, W = Math.max(root.w, 40) + M * 2, H = Math.max(root.h, 40) + M * 2, id = 'ah' + (++dgSeq);
		const provider = dg.providers.length === 1 ? dg.providers[0] : 'other';
		let s = '<svg class="dg' + (card ? ' thumb' : '') + ' p-' + esc(provider) + '" viewBox="' + (-M) + ' ' + (-M) + ' ' + W + ' ' + H + '" data-vb="' + (-M) + ' ' + (-M) + ' ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + esc('Architecture of ' + t.name + ' with ' + plural(fullCount, 'diagram node', 'diagram nodes')) + '">' +
			'<defs><marker id="' + id + '" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="' + (card ? 3.2 : 4.5) + '" markerHeight="' + (card ? 3.2 : 4.5) + '" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="ah"/></marker>' +
			'<marker id="' + id + 'h" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="ah hot"/></marker></defs>';
		groups.forEach(gr => {
			const kind = groupKind(gr), style = GSTYLE[kind], name = groupName(gr), detail = groupDetail(gr);
			const prov = gr.cloud ? gr.provider : gr.node.provider;
			const tip = gr.node ? '<title>' + esc(gr.node.id + ' · ' + gr.node.file) + '</title>' : '';
			s += '<g class="grp ' + kind + ' p-' + esc(prov) + '"' + (gr.node && !card ? ' data-node="' + esc(gr.node.id) + '"' : '') + '>' + tip +
				'<rect class="frame" x="' + gr.x + '" y="' + gr.y + '" width="' + gr.w + '" height="' + gr.h + '" rx="' + (card ? 14 : 12) + '" fill-opacity="' + style[2] + '" stroke-opacity="' + (kind === 'cloud' ? .5 : .75) + '" stroke-width="' + (card ? 2.4 : 1.4) + '"' + (style[1] ? ' stroke-dasharray="' + style[1] + '"' : '') + '/>';
			const iy = gr.y + (card ? 10 : 11), isz = card ? 30 : 24;
			const icon = gr.cloud ? PROVIDER_MARK[gr.provider] : gr.node.icon;
			s += icon && S.assets
				? '<rect class="htile" x="' + (gr.x + 10) + '" y="' + (iy - 2) + '" width="' + (isz + 4) + '" height="' + (isz + 4) + '" rx="' + (card ? 8 : 6) + '"/>' + iconImg(icon, style[0], gr.x + 12, iy, isz)
				: glyph(gr.cloud && gr.provider === 'kubernetes' ? 'wheel' : style[0], gr.x + 14, iy + 2, card ? 1.6 : 1.25);
			const tx = gr.x + 18 + isz;
			if (card) {
				s += '<text class="gl" x="' + tx + '" y="' + (gr.y + 34) + '">' + esc(fit(name, D.CH, gr.w - isz - 34)) + '</text>';
			} else {
				s += '<text class="gl" x="' + tx + '" y="' + (gr.y + 28) + '">' + esc(name) + (detail ? '<tspan class="gd" dx="8">' + esc(detail) + '</tspan>' : '') + '</text>';
				if (!gr.cloud && gr.kids.length) { s += '<text class="gc" x="' + (gr.x + gr.w - 14) + '" y="' + (gr.y + 28) + '" text-anchor="end">' + countInside(gr) + ' inside</text>'; }
			}
			s += '</g>';
		});
		// Light lines, as on the canvas: a line to a container, or one of many into a shared service
		// (logs, key vault), shows only while you point at one of its ends.
		const fanIn = new Map();
		dg.edges.forEach(([, b]) => fanIn.set(b, (fanIn.get(b) || 0) + 1));
		dg.edges.forEach(([a, b]) => {
			if (!boxes[a] || !boxes[b]) { return; }
			const aside = !boxes[a].leaf || !boxes[b].leaf || fanIn.get(b) >= SHARED_LINES;
			if (aside && card) { return; }
			s += '<path class="edge' + (aside ? ' aside' : '') + '" data-a="' + esc(a) + '" data-b="' + esc(b) + '" d="' + edgePath(boxes[a], boxes[b]) + '" marker-end="url(#' + id + ')"/>';
		});
		nodes.forEach(nd => {
			const n = nd.node, k = glyphKey(n);
			const tip = '<title>' + esc(n.stack ? '×' + n.stack + ' ' + n.stackLabel : n.id + ' · ' + n.file) + '</title>';
			if (card) {
				s += '<g class="node' + (n.role === 'data' ? ' data' : '') + '" transform="translate(' + nd.x + ' ' + nd.y + ')">' + tip + '<rect class="box ctile" width="' + D.NW + '" height="' + D.NH + '" rx="16"/>' + iconImg(n.icon, k, 14, 14, 56) + (n.stack ? '<text class="stack-count" x="' + (D.NW - 5) + '" y="20" text-anchor="end">×' + n.stack + '</text>' : '') + '</g>';
			} else {
				s += '<g class="node' + (n.role === 'data' ? ' data' : '') + '" data-node="' + esc(n.id) + '" transform="translate(' + nd.x + ' ' + nd.y + ')">' + tip +
					'<rect class="box" width="' + D.NW + '" height="' + D.NH + '" rx="12"/>' +
					'<rect class="tile" x="' + (D.NW / 2 - 25) + '" y="10" width="50" height="50" rx="11"/>' + iconImg(n.icon, k, D.NW / 2 - 19, 16, 38) +
					'<text class="nk" x="' + (D.NW / 2) + '" y="78" text-anchor="middle">' + esc(fit(n.name, 6.9, D.NW - 14)) + '</text>' +
					'<text class="nn" x="' + (D.NW / 2) + '" y="94" text-anchor="middle">' + esc(fit((n.role === 'data' ? 'Data · ' : '') + n.label, 6.1, D.NW - 12)) + '</text></g>';
			}
		});
		return s + '</svg>';
	}
	const cardSvgCache = new Map();
	function previewHtml(t) {
		const key = keyOf(t);
		const dg = S.previews[key];
		if (dg === undefined) { return '<div class="skel" aria-hidden="true"></div>'; }
		if (dg === null) { return ''; }
		const cacheKey = key + '|' + S.assets;
		let svg = cardSvgCache.get(cacheKey);
		if (svg === undefined) {
			svg = diagramSvg(t, dg, 'card') || '';
			cardSvgCache.set(cacheKey, svg);
		}
		return svg;
	}
	function panHtml(t, dg, id) {
		if (!dg) { return '<div class="pan-wrap" id="' + id + '"><div class="pan-area empty skel" aria-label="Loading the architecture"></div></div>'; }
		const svg = diagramSvg(t, dg, 'full');
		const containers = dg.nodes.filter(n => n.container).length;
		return '<div class="pan-wrap" id="' + id + '"><div class="pan-tools"><button type="button" class="iconbtn big" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button><button type="button" class="iconbtn big" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button><button type="button" class="btn ghost" data-zoom="fit">Fit</button><span class="hint">Drag to move · scroll to zoom · point at a resource to see its lines</span></div>' +
			(svg ? '<div class="pan-area" data-pan>' + svg + '</div>' : '<div class="pan-area empty">No resources to draw</div>') +
			'<div class="pan-foot"><span>' + plural(dg.nodes.length, 'resource', 'resources') + '</span><span>' + plural(containers, 'container', 'containers') + '</span><span>' + plural(dg.edges.length, 'connection', 'connections') + '</span><span>Drawn from the template’s Terraform, so it cannot drift from the code.</span></div></div>';
	}
	/** The pan area takes the diagram's own shape, so it is not letterboxed. Set through CSSOM: the CSP allows no style attributes. */
	function sizePanAreas() {
		document.querySelectorAll('[data-pan]').forEach(area => {
			const svg = area.querySelector('svg');
			const vb = svg && svg.dataset.vb ? svg.dataset.vb.split(' ').map(Number) : undefined;
			if (vb) { area.style.aspectRatio = vb[2] + ' / ' + vb[3]; }
		});
	}
	function setVB(svg, vb) {
		svg.setAttribute('viewBox', vb.map(v => v.toFixed(1)).join(' '));
		if (svg.closest('#hero')) { S.heroVB = { key: S.key, vb }; }
	}
	function zoomSvg(svg, f, px, py) {
		const vb = svg.getAttribute('viewBox').split(/\s+/).map(Number), base = svg.dataset.vb.split(' ').map(Number);
		const w = clamp(vb[2] * f, base[2] / 5, base[2] * 3), h = vb[3] * (w / vb[2]);
		setVB(svg, [vb[0] + (vb[2] - w) * (px == null ? .5 : px), vb[1] + (vb[3] - h) * (py == null ? .5 : py), w, h]);
	}
	function restoreHero() {
		const svg = $('#hero svg');
		if (svg && S.heroVB && S.heroVB.key === S.key) { svg.setAttribute('viewBox', S.heroVB.vb.map(v => v.toFixed(1)).join(' ')); }
	}

	/* ---------- Library ---------- */
	const FACETS = [
		['templateType', 'Type', t => [t.templateType]],
		['categories', 'Category', t => t.categories],
		['certifications', 'Exam', t => t.certifications],
		['readiness', 'Readiness', t => t.learning ? [t.learning.readiness] : []],
		['trust', 'Publisher', t => [t.trust]],
		['source', 'Source', t => [t.source]],
	];
	const FACET_ORDER = { readiness: Object.keys(READINESS), trust: ['official', 'verified', 'community', 'local'], source: ['builtin', 'remote', 'local'] };
	const facetLabel = (key, v) => key === 'trust' ? TRUST[v] || cap(v) : key === 'source' ? SOURCE[v] || cap(v) : key === 'certifications' ? EXAMS[v] || v.toUpperCase() : key === 'readiness' ? (READINESS[v] || [cap(v)])[0] : cap(v);
	function matchesQuery(t) {
		if (!S.q) { return true; }
		const hay = (t.name + ' ' + t.id + ' ' + t.summary + ' ' + t.tags.join(' ') + ' ' + t.categories.join(' ') + ' ' + t.providers.join(' ') + ' ' + t.certifications.map(c => c + ' ' + (EXAMS[c] || '')).join(' ') + ' ' + ((S.previews[keyOf(t)] || { nodes: [] }).nodes.map(n => n.type + ' ' + n.label).join(' '))).toLowerCase();
		return S.q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w));
	}
	function matchesProvider(t) {
		if (S.provider === 'all') { return true; }
		if (S.provider === 'mine') { return t.source === 'local'; }
		return providerOf(t) === S.provider;
	}
	function filtered(skipFacet, level = S.level) {
		return (S.provider === 'mine' ? templates() : galleryTemplates()).filter(t => matchesQuery(t) && matchesProvider(t) && (level === 'all' || t.difficulty === level) && FACETS.every(([key, , get]) => key === skipFacet || S.facets[key].size === 0 || get(t).some(v => S.facets[key].has(v))));
	}
	function compareTie(a, b) {
		return a.name.localeCompare(b.name) || a.id.localeCompare(b.id) || compareVersions(a.version, b.version) || a.source.localeCompare(b.source);
	}
	function sorted(list) {
		const l = list.slice();
		if (S.sort === 'name') { l.sort((a, b) => compareTie(a, b)); }
		else if (S.sort === 'provider') { l.sort((a, b) => (P[providerOf(a)] || '').localeCompare(P[providerOf(b)] || '') || compareTie(a, b)); }
		else if (S.sort === 'difficulty') { l.sort((a, b) => (LEVEL[a.difficulty] || 99) - (LEVEL[b.difficulty] || 99) || compareTie(a, b)); }
		else if (S.sort === 'resources') { l.sort((a, b) => b.resourceCount - a.resourceCount || compareTie(a, b)); }
		return l;
	}
	const facetCount = () => FACETS.reduce((n, [k]) => n + S.facets[k].size, 0);
	const isFiltering = () => !!S.q || S.provider !== 'all' || S.level !== 'all' || facetCount() > 0;
	function providerBadge(t, size) {
		const p = providerOf(t), mark = PROVIDER_MARK[p];
		return '<span class="pbadge s' + size + '" title="' + esc(p === 'kubernetes' ? 'Kubernetes workloads · verify cluster access and kubeconfig context before planning' : P[p] || p) + '">' + (mark && S.assets ? '<img src="' + esc(iconUrl(mark)) + '" alt="">' : '<svg viewBox="0 0 16 16" aria-hidden="true">' + glyph(p === 'kubernetes' ? 'wheel' : 'cloud', 0, 0, 1) + '</svg>') + '</span>';
	}
	const levelHtml = d => '<span class="lvl" title="' + esc(LEVEL_MEANING[d]) + '"><span class="bars" aria-hidden="true">' + [1, 2, 3].map(i => '<i' + (i <= (LEVEL[d] || 0) ? ' class="on"' : '') + '></i>').join('') + '</span>' + esc(LEVEL_LABEL[d]) + '</span>';
	function cardLabel(t) {
		return t.name + ', ' + (TRUST[t.trust] || t.trust) + ', ' + LEVEL_LABEL[t.difficulty] + ', ' + plural(t.resourceCount, 'resource', 'resources') + ', ' + (SOURCE[t.source] || t.source);
	}
	function cardHtml(t) {
		const key = keyOf(t);
		const tags = t.categories.map(x => '<span class="tag">' + esc(cap(x)) + '</span>').join('') + trustPill(t);
		return '<article class="card" data-open="' + esc(key) + '" aria-label="' + esc(cardLabel(t)) + '"' + (S.project ? ' draggable="true" data-template-drag="' + esc(key) + '"' : '') + '>' +
			'<div class="preview" data-pv="' + esc(key) + '">' + previewHtml(t) + '<div class="pv-actions"><button type="button" class="btn secondary" data-quick="' + esc(key) + '">Quick look</button>' + useButtonHtml(t) + '</div></div>' +
			'<div class="card-body">' +
			'<div class="card-head">' + providerBadge(t, 26) + '<h3><button type="button" class="card-title" data-open="' + esc(key) + '">' + esc(t.name) + '</button></h3></div>' +
			'<p class="sum">' + esc(t.summary) + '</p>' +
			'<div class="labels">' + tags + '</div>' + learnLine(t) +
			'<div class="facts2"><span class="foot-l"><span class="count">' + plural(t.resourceCount, 'resource', 'resources') + '</span>' + levelHtml(t.difficulty) + '</span><span data-cs="' + esc(key) + '" title="' + esc(constraintText(t)) + '">' + compatHtml(t) + '</span></div>' +
			'</div></article>';
	}
	/** Readiness and time of a template, for cards and the details header. */
	function learnLine(t) {
		const l = t.learning;
		if (!l) { return ''; }
		const [label, meaning] = READINESS[l.readiness];
		return '<p class="learn-line"><span title="' + esc(meaning) + '">' + esc(label) + '</span>' +
			(l.deployMinutes !== undefined ? '<span title="Estimated time to deploy">about ' + l.deployMinutes + ' min</span>' : '') + '</p>';
	}
	function learnPanel(t, det) {
		const l = det.learning;
		if (!l) { return '<div class="panel"><p>This template has no learning notes.</p></div>'; }
		const [label, meaning] = READINESS[l.readiness];
		const list = (title, items) => items.length ? '<h3>' + title + '</h3><ul>' + items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
		const exams = l.certifications.map(c => {
			const exam = (det.exams || []).find(e => e.id === c.exam);
			return '<li>' + (exam ? extLink(exam.name, exam.url) : esc(EXAMS[c.exam] || c.exam)) + '<br><span class="note">' + esc(c.skills.join('; ')) + (exam && exam.skillsAsOf ? ' (skills as of ' + esc(exam.skillsAsOf) + ')' : '') + '</span></li>';
		}).join('');
		return '<div class="learn"><div class="panel"><h2>What you will learn</h2>' + (l.scenario ? '<p>' + esc(l.scenario) + '</p>' : '') + list('Objectives', l.objectives) +
			'<p><button type="button" class="btn" data-quiz="' + esc(keyOf(t)) + '">Quiz me on this</button> <span class="note">Opens AI Studio, where your model writes new questions about it each time.</span></p></div>' +
			(l.exercises.length ? '<div class="panel"><h2>Exercises</h2><ol class="exercises">' + l.exercises.map(x => '<li><strong>' + esc(x.title) + '</strong>' + (x.detail ? '<p>' + esc(x.detail) + '</p>' : '') + (x.expected ? '<details><summary>Show the expected result</summary><p>' + esc(x.expected) + '</p></details>' : '') + '</li>').join('') + '</ol></div>' : '') +
			'<div class="two"><div class="panel"><h2>Before you deploy</h2><p><strong>' + esc(label) + '.</strong> ' + esc(meaning) + '</p>' +
			(l.estimate ? '<dl class="kv"><dt>Time to deploy</dt><dd>About ' + l.estimate.deployMinutes + ' minutes</dd><dt>Cost exposure</dt><dd>' + esc(EXPOSURE[l.estimate.costExposure]) + '</dd></dl><p class="note">Estimates by CloudForge, ' + esc(shortDate(l.estimate.estimatedAt)) + '.</p>' : '') +
			(l.costNote ? '<p>' + esc(l.costNote.text) + (l.costNote.pricingUrl ? ' ' + extLink('Check current prices', l.costNote.pricingUrl) : '') + '</p>' : '') +
			list('Permissions', l.permissions) + list('Prerequisites', l.prerequisites) + (l.cleanup ? '<h3>Clean up</h3><p>' + esc(l.cleanup) + '</p>' : '') + '</div>' +
			'<div class="panel"><h2>Why it is built this way</h2>' + l.decisions.map(x => '<h3>' + esc(x.title) + '</h3><p>' + esc(x.detail) + '</p>').join('') + list('Security', l.security) + '</div></div>' +
			(Object.keys(l.notes).length ? '<div class="panel"><h2>Resource by resource</h2><p class="note">These notes are on the resources when you open the template on the canvas.</p><dl class="notes">' + Object.entries(l.notes).map(([a, n]) => '<dt class="mono">' + esc(a) + '</dt><dd>' + esc(n) + '</dd>').join('') + '</dl></div>' : '') +
			(exams ? '<div class="panel"><h2>Exam skills it touches</h2><ul class="doc-list">' + exams + '</ul><p class="note">Matched by CloudForge to the published skills. Not endorsed by the exam providers.</p></div>' : '') +
			(l.links.length ? '<div class="panel"><h2>Official documentation</h2><ul class="doc-list">' + l.links.map(x => '<li>' + extLink(x.title, x.url) + (x.checkedAt ? ' <span class="note">checked ' + esc(shortDate(x.checkedAt)) + '</span>' : '') + '</li>').join('') + '</ul></div>' : '') + '</div>';
	}
	function listHtml(list) {
		return '<div class="list"><table><thead><tr><th>Name</th><th>Provider</th><th>Type</th><th>Level</th><th class="num">Resources</th><th>Constraint</th><th>Fit</th></tr></thead><tbody>' +
			list.map(t => '<tr data-open="' + esc(keyOf(t)) + '" tabindex="0"><td><strong>' + esc(t.name) + '</strong><br><span class="mono">' + esc(t.id + ' · v' + t.version) + '</span></td><td><span class="prov-dot ' + esc(providerOf(t)) + '"></span>' + esc(P[providerOf(t)] || providerOf(t)) + '</td><td>' + esc(cap(t.templateType)) + '</td><td>' + esc(LEVEL_LABEL[t.difficulty]) + '</td><td class="num">' + t.resourceCount + '</td><td><code>' + esc(constraintText(t)) + '</code></td><td>' + compatHtml(t) + '</td></tr>').join('') +
			'</tbody></table></div>';
	}
	const collection = (list, featured) => S.layout === 'grid' ? '<div class="grid' + (featured ? ' featured' : '') + '">' + list.map(cardHtml).join('') + '</div>' : listHtml(list);
	/** A date such as 1 Dec 2026 from an RFC 3339 UTC time. */
	function shortDate(time) {
		const d = new Date(time);
		return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
	}
	function downloadedHint() {
		const o = S.online;
		if ((S.catalogueTotal || 0) > 0) { return 'Packages you download from Available to download appear here. Refresh checks the catalogue again.'; }
		if (!o || o.state === 'notConfigured') { return 'Templates from the CloudForge online catalogue appear here. The online catalogue is not set up in this build yet, so there is nothing to download.'; }
		if (S.refreshing) { return 'Downloading the online catalogue…'; }
		return 'Templates from the CloudForge online catalogue appear here. Use Refresh to download them; CloudForge checks the catalogue\u2019s signature and every package before showing it.';
	}
	function readCatalogue(value) {
		if (!Array.isArray(value)) { return []; }
		return value.filter(item => item && typeof item.templateId === 'string' && typeof item.version === 'string' && typeof item.name === 'string').slice(0, 48);
	}
	function catalogueRows() {
		const q = S.q.trim().toLowerCase();
		// Provider, level and facet chips describe installed templates. The catalogue index has no provider.
		if (!q && (S.provider !== 'all' || S.level !== 'all' || facetCount() > 0)) { return []; }
		const rows = S.catalogue || [];
		if (!q) { return rows; }
		return rows.filter(item => (item.name + ' ' + (item.summary || '') + ' ' + item.templateId).toLowerCase().includes(q));
	}
	function catalogueShelf() {
		const rows = catalogueRows();
		if (!rows.length) { return ''; }
		const total = S.q.trim() ? rows.length : (S.catalogueTotal || rows.length);
		const body = rows.map(item => {
			const id = item.templateId + '@' + item.version;
			const busy = S.fetching === id;
			return '<article class="offer"><div><h3>' + esc(item.name) + '</h3><p class="sum">' + esc(item.summary || '') + '</p><p class="note mono">' + esc(item.templateId) + ' · v' + esc(item.version) + '</p></div>' +
				'<button type="button" class="btn secondary" data-fetch="' + esc(id) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Downloading…' : 'Download') + '</button></article>';
		}).join('');
		const more = !S.q.trim() && total > rows.length ? '<p class="hint">Showing ' + rows.length + ' of ' + total + '.</p>' : '';
		return '<section class="shelf"><div class="shelf-head"><h2>Available to download</h2><span class="n">' + total + '</span></div><div class="offers">' + body + '</div>' + more + '</section>';
	}
	function onlineStatusHtml() {
		const o = S.online;
		if (S.refreshing) { return st('info', 'Checking the online catalogue…'); }
		if (!o || o.state === 'notConfigured') { return st('info', 'Online catalogue not set up'); }
		if (o.state === 'neverFetched') { return o.lastError ? st('warn', 'Online catalogue not downloaded: ' + o.lastError) : st('info', 'Online catalogue not downloaded yet'); }
		if (o.state === 'invalid') { return st('warn', o.message); }
		const age = o.generatedAt ? ' (catalogue of ' + shortDate(o.generatedAt) + ')' : '';
		return o.lastError ? st('warn', 'Last online check failed; using the saved copy' + age) : '';
	}
	function freshness() {
		const sources = (S.page && S.page.sources) || [];
		// A source with nothing in it has nothing to say.
		const parts = sources.filter(src => src.templateCount > 0).map(src => st('ok', src.templateCount + ' ' + (src.id === 'builtin' ? 'built in' : src.trust === 'local' ? 'in My Library' : 'from ' + src.name) + ', checked'));
		parts.push(onlineStatusHtml());
		return parts.filter(Boolean).map(p => '<span>' + p + '</span>').join('');
	}
	function renderLibrary() {
		const all = galleryTemplates();
		const view = $('#view');
		if (S.loading && !S.page) {
			view.innerHTML = '<div class="lib"><div class="lib-hero"><div class="t">' + libraryHeading + '<p>Loading templates…</p></div></div><div class="grid">' + [1, 2, 3, 4, 5, 6].map(() => '<div class="card"><div class="preview"><div class="skel"></div></div><div class="card-body"><div class="skel">&nbsp;</div><div class="skel">&nbsp;</div></div></div>').join('') + '</div></div>';
			return;
		}
		if (S.error && !S.page) {
			view.innerHTML = '<div class="lib"><div class="lib-hero"><div class="t">' + libraryHeading + '</div></div><div class="banner err"><span class="ic">' + ICON.err + '</span><p><strong>The template library could not load.</strong> ' + esc(S.error) + '</p></div><div><button type="button" class="btn secondary" data-refresh>' + ICON.refresh + 'Try again</button></div></div>';
			return;
		}
		const shown = filtered();
		const chip = (key, label) => {
			const n = key === 'mine' ? templates().filter(t => t.source === 'local' && matchesQuery(t)).length : all.filter(t => matchesQuery(t) && (key === 'all' || providerOf(t) === key)).length;
			if (n === 0 && key !== 'all' && key !== 'mine' && S.provider !== key) { return ''; }
			return '<button type="button" class="chip" data-chip="' + key + '" aria-pressed="' + (S.provider === key) + '"' + (n === 0 && key !== 'all' && S.provider !== key ? ' disabled' : '') + '>' + esc(label) + '<span class="n">' + n + '</span></button>';
		};
		const levels = ['all', ...Object.keys(LEVEL)];
		const levelBase = filtered(undefined, 'all');
		const levelChips = levels.map(level => {
			const count = level === 'all' ? levelBase.length : levelBase.filter(t => t.difficulty === level).length;
			return '<button type="button" class="chip" data-level="' + level + '" aria-pressed="' + (S.level === level) + '">' + (LEVEL_LABEL[level] || 'Any level') + '<span class="n">' + count + '</span></button>';
		}).join('');
		const facets = FACETS.map(([key, label, get]) => {
			const values = [...new Set(all.flatMap(get))];
			const order = FACET_ORDER[key];
			values.sort((a, b) => order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b));
			if (values.length < 2 && !S.facets[key].size) { return ''; }
			const base = filtered(key);
			return '<fieldset class="facet"><h3>' + esc(label) + '</h3>' + values.map(v => {
				const n = base.filter(t => get(t).includes(v)).length;
				const id = 'f-' + key + '-' + v.replace(/[^a-z0-9-]/gi, '_');
				return '<label class="' + (n ? '' : 'zero') + '" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '" data-facet="' + key + '" value="' + esc(v) + '"' + (S.facets[key].has(v) ? ' checked' : '') + '>' + esc(facetLabel(key, v)) + '<span class="n">' + n + '</span></label>';
			}).join('') + '</fieldset>';
		}).join('');
		let results;
		const offers = catalogueShelf();
		if (isFiltering()) {
			const found = shown.length
				? '<section class="shelf"><div class="shelf-head"><h2>Results</h2><span class="n">' + shown.length + ' of ' + all.length + '</span></div>' + collection(sorted(shown)) + '</section>'
				: '';
			results = found || offers
				? found + offers
				: '<div class="empty-state"><strong>No templates match</strong><span>Try fewer filters, or search by resource type such as “nat_gateway”.</span><button type="button" class="btn secondary" data-clear>Clear filters</button></div>';
		} else if (!all.length) {
			results = '<div class="empty-state"><strong>No templates yet</strong><span>Import a .cftemplate.zip package, or save an architecture of yours, to add one to My Library.</span><button type="button" class="btn secondary" data-import>Import file…</button>' + (S.project && S.project.activeName ? '<button type="button" class="btn secondary" data-saveas>Save ' + esc(S.project.activeName) + ' as template…</button>' : '') + '</div>' + offers;
		} else {
			// Templates to work with come first. The study labs have a shelf of their own at the end.
			const isLab = t => t.categories.includes('fundamentals');
			const eligible = all.filter(t => t.source === 'builtin' && t.trust === 'official' && t.lifecycle !== 'deprecated' && !isLab(t));
			const labs = sorted(all.filter(isLab));
			const featured = Object.keys(LEVEL).flatMap(level => eligible.filter(t => t.difficulty === level).slice(0, 2));
			const levelShelves = Object.keys(LEVEL).map(level => {
				const entries = sorted(all.filter(t => t.difficulty === level && !isLab(t)));
				return entries.length ? '<section class="shelf"><div class="shelf-head"><h2>' + LEVEL_SHELF[level] + '</h2><span class="sub">' + LEVEL_LABEL[level] + '</span><span class="n">' + entries.length + '</span></div>' + collection(entries) + '</section>' : '';
			}).join('');
			// One card per template in My Library: the highest version, with a count of the others.
			const mine = latestPerId(templates().filter(t => t.source === 'local'));
			const saveMine = S.project && S.project.activeName ? '<button type="button" class="btn secondary shelf-action" data-saveas>Save ' + esc(S.project.activeName) + ' as template…</button>' : '';
			const downloaded = all.filter(t => t.source === 'remote');
			results = (featured.length ? '<section class="shelf"><div class="shelf-head"><h2>Featured</h2></div>' + collection(featured, true) + '</section>' : '') +
				(mine.length || saveMine ? '<section class="shelf"><div class="shelf-head"><h2>My Library</h2><span class="n">' + mine.length + '</span>' + saveMine + '<button type="button" class="btn ghost shelf-action" data-openfolder title="Open the folder where CloudForge keeps template packages on this computer.">Open folder</button></div>' + (mine.length ? collection(sorted(mine)) : '<p class="hint">Save an architecture as a template to reuse it in other projects. Account ids, credentials, state backends and sensitive defaults are left out, and you see the list before anything is saved.</p>') + '</section>' : '') +
				'<section class="shelf"><div class="shelf-head"><h2>Downloaded</h2><span class="n">' + downloaded.length + '</span><button type="button" class="btn ghost shelf-action" data-openfolder title="Open the folder where CloudForge keeps template packages on this computer.">Open folder</button></div>' + (downloaded.length ? collection(sorted(downloaded)) : '<p class="hint">' + esc(downloadedHint()) + '</p>') + '</section>' +
				levelShelves +
				offers +
				(labs.length ? '<section class="shelf"><div class="shelf-head"><h2>Study labs</h2><span class="sub">Small exercises for exams, not for production</span><span class="n">' + labs.length + '</span></div>' + collection(labs) + '</section>' : '');
		}
		const activeChip = S.provider;
		const quickGuide = '<details class="lib-guide"' + (S.guideOpen ? ' open' : '') + '><summary>How it works, and official documentation</summary><div class="lib-guide-body">' +
			'<ol class="guide-steps"><li><strong>Pick a level:</strong> Start with <em>Basic</em> for one focused component, <em>Intermediate</em> for a production workload, or <em>Advanced</em> for multi-network landing zones.</li>' +
			'<li><strong>Create or add safely:</strong> <em>Use template</em> creates a new architecture folder; <em>Add to architecture</em> previews renamed addresses and variables first. Nothing is ever run.</li>' +
			'<li><strong>Configure &amp; validate:</strong> Fill in the required values, look at the canvas, then run a credential-free preview plan in the Deploy panel.</li><li><strong>Follow the deployment guide:</strong> It says what you need first, what to fill in, and how to finish and check the deployment. It is kept with your project documents.</li></ol>' +
			'<div class="doc-links">' + LIBRARY_DOCS.map(link => '<span class="doc-chip">' + extLink(link.title, link.url) + '</span>').join('') + '</div></div></details>';
		view.innerHTML =
			'<div class="lib">' +
			'<div class="lib-hero"><div class="t">' + libraryHeading + '<p>Architectures to start from, each with a deployment guide. Nothing is deployed from here.</p></div><button type="button" class="btn ghost" data-refresh title="Check the library again">' + ICON.refresh + 'Refresh</button><button type="button" class="btn secondary" data-import>' + ICON.import + 'Import file…</button></div>' +
			'<p class="fresh">' + freshness() + (S.project && S.project.activeName ? '<span>' + st('info', 'Fit is checked against ' + S.project.activeName) + '</span>' : '') + '</p>' +
			'<div class="toolbar"><div class="search">' + ICON.search + '<input class="input" id="q" type="search" placeholder="Search names, tags or resource types" aria-label="Search templates" value="' + esc(S.q) + '">' + (S.q ? '' : '<span class="kbd" aria-hidden="true">/</span>') + '</div>' +
			'<label for="sort" class="note">Sort</label><select class="input" id="sort">' +
			[['recommended', 'Recommended'], ['name', 'Name'], ['provider', 'Cloud provider'], ['difficulty', 'Level'], ['resources', 'Resource count']].map(([v, l]) => '<option value="' + v + '"' + (S.sort === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
			'<div class="seg" role="group" aria-label="Layout"><button type="button" data-layout="grid" aria-pressed="' + (S.layout === 'grid') + '" title="Grid" aria-label="Grid">' + ICON.grid + '</button><button type="button" data-layout="list" aria-pressed="' + (S.layout === 'list') + '" title="List" aria-label="List">' + ICON.list + '</button></div>' +
			'<button type="button" class="btn secondary filters-btn" data-drawer>' + ICON.filter + 'Filters' + (facetCount() ? ' (' + facetCount() + ')' : '') + '</button></div>' +
			quickGuide +
			'<div class="chips" role="group" aria-label="Provider and level">' + chip('all', 'All') + chip('azure', 'Azure') + chip('aws', 'AWS') + chip('gcp', 'Google Cloud') + chip('kubernetes', 'Kubernetes') + chip('multi', 'Multi-cloud') + chip('mine', 'My Library') + (activeChip === 'other' ? chip('other', 'Other') : '') + '<span class="chip-gap" aria-hidden="true"></span>' + levelChips + '</div>' +
			'<div class="lib-body"><aside class="facets' + (S.drawer ? ' open' : '') + '" aria-label="Filters">' + facets + '<button type="button" class="btn ghost clear" data-clear>Clear filters</button>' + (S.drawer ? '<button type="button" class="btn primary" data-drawer>Show ' + plural(shown.length, 'result', 'results') + '</button>' : '') + '</aside>' +
			'<div class="results">' + results + '</div></div></div>' + (S.drawer ? '<div class="drawer-scrim" data-drawer></div>' : '');
	}

	/* ---------- Details ---------- */
	/** Version sections of a CHANGELOG.md: `## 1.2.0` headings, each with its lines. */
	function changelogSections(text) {
		const out = new Map();
		let current;
		for (const line of (text || '').split(/\r?\n/)) {
			const heading = /^##\s+v?([0-9][0-9A-Za-z.+-]*)\s*$/.exec(line);
			if (heading) { current = heading[1]; if (!out.has(current)) { out.set(current, []); } continue; }
			const item = line.replace(/^\s*[-*]\s+/, '').trim();
			if (current && item) { out.get(current).push(item); }
		}
		return out;
	}
	function versionParts(v) { return String(v).split(/[-+]/)[0].split('.').map(n => Number(n) || 0); }
	function compareVersions(a, b) { const x = versionParts(a), y = versionParts(b); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]); }
	/** Every stored version of a My Library template, newest first. */
	function localVersions(t) { return templates().filter(x => x.id === t.id && x.source === 'local').sort((a, b) => compareVersions(a.version, b.version)); }
	function tabsFor(t) { return t && t.source === 'local' ? [...DTABS, ['versions', 'Versions']] : DTABS; }
	function versionsPanel(t, det) {
		const versions = localVersions(t);
		const newest = versions[0];
		// The newest version's changelog holds the whole history, so it is read when another version is shown.
		let text = det.changelog;
		if (newest && newest.version !== t.version) {
			const nd = S.details[keyOf(newest)];
			if (!nd) { needDetails(keyOf(newest)); }
			if (nd && nd.details && nd.details.changelog) { text = nd.details.changelog; }
		}
		const notes = changelogSections(text);
		const rows = versions.map(v => {
			const key = keyOf(v), here = v.version === t.version, lines = notes.get(v.version) || [];
			return '<tr' + (here ? ' aria-current="true"' : '') + '><td class="mono"><strong>' + esc(v.version) + '</strong>' + (here ? '<br>' + st('info', 'Showing') : '') + (v === newest ? '<br><span class="note">Newest</span>' : '') + '</td>' +
				'<td>' + (lines.length ? '<ul class="vnotes">' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' : (v.summary ? '<span class="note">' + esc(v.summary) + '</span>' : '<span class="note">No changelog entry.</span>')) + '</td>' +
				'<td class="vacts">' + (here ? '' : '<button type="button" class="btn ghost" data-openversion="' + esc(key) + '">Open</button>') +
				'<button type="button" class="btn ghost" data-wizard="' + esc(key) + '"' + (S.creatingKey ? ' disabled' : '') + '>Create from ' + esc(v.version) + '</button>' +
				'<button type="button" class="btn ghost" data-export="' + esc(key) + '">Export…</button>' +
				'<button type="button" class="btn ghost" data-remove="' + esc(key) + '">Remove…</button></td></tr>';
		}).join('');
		return '<div class="panel"><p>' + esc(plural(versions.length, 'version is', 'versions are')) + ' stored in My Library. Each one is kept as it was saved; architectures created from an older version are not changed by a new one.</p>' +
			'<div class="tbl"><table><thead><tr><th>Version</th><th>What changed</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
			'<p class="note">Removing a version removes only its stored package. Save a new version from the ⋯ menu.</p></div>';
	}
	const DTABS = [['overview', 'Overview'], ['explained', 'Explained simply'], ['guide', 'Deployment guide'], ['learn', 'Learn'], ['architecture', 'Architecture'], ['resources', 'Resources'], ['parameters', 'Parameters'], ['terraform', 'Terraform'], ['compatibility', 'Compatibility'], ['security', 'Safety check'], ['docs', 'Docs'], ['source', 'Source & licence'], ['costs', 'Costs']];
	// Opened from an architecture's canvas: its buttons add there. Opened from the sidebar: they create a new one.
	const addHere = () => !!(S.project && S.project.activeName && S.project.addHere);
	const CREATE_TIP = 'Create a new architecture from this template';
	const addTip = () => 'Add this template to ' + S.project.activeName + ', the architecture that is open';
	function useButtonHtml(t) {
		const key = keyOf(t);
		if (addHere()) {
			return '<button type="button" class="btn primary" data-add="' + esc(key) + '" title="' + esc(addTip()) + '"' + (addBlocker(t, S.details[key]) ? ' disabled' : '') + '>Add to ' + esc(S.project.activeName) + '</button>';
		}
		return '<button type="button" class="btn primary" data-wizard="' + esc(key) + '" title="' + esc(CREATE_TIP) + '"' + (canCreate(t) ? '' : ' disabled') + '>Use template</button>';
	}
	function canCreate() { return !!S.project && !S.creatingKey; }
	function versionKey(v) { return String(v).split(/[-+]/)[0].split('.').map(n => Number(n) || 0); }
	function newerThan(a, b) { const x = versionKey(a), y = versionKey(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }
	function latestPerId(list) {
		const best = new Map();
		for (const t of list) {
			const seen = best.get(t.id);
			if (!seen || newerThan(t.version, seen.version) > 0 || (newerThan(t.version, seen.version) === 0 && t.source.localeCompare(seen.source) < 0)) {
				best.set(t.id, t);
			}
		}
		return [...best.values()];
	}
	/** A free architecture name from the template id: hub-spoke, then hub-spoke-2 and so on. */
	function suggestName(t) {
		const slug = (t.id.split('.').pop() || '').replace(/[^a-z0-9-]/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80);
		const base = slug && !RESERVED.test(slug) ? slug : 'template';
		const taken = new Set(((S.project && S.project.architectures) || []).map(a => a.toLowerCase()));
		let name = base;
		for (let index = 2; taken.has(name.toLowerCase()); index++) { name = base + '-' + index; }
		return name;
	}
	function createBlocker(t, d) {
		if (!S.project) { return 'Open a CloudForge project first. The new architecture is created inside it.'; }
		if (d && d.details && !d.details.usable) { return 'This template has safety problems and cannot be used. See Safety check.'; }
		return '';
	}
	function addBlocker(t, d) {
		if (!S.project) { return 'Open a CloudForge project first.'; }
		if (!S.project.activeName) { return 'Open an architecture first. This adds the template into the one that is open.'; }
		if (d && d.details && !d.details.usable) { return 'This template has safety problems and cannot be used. See Safety check.'; }
		return '';
	}
	function hclHtml(text) {
		const KW = /^(\s*)(resource|data|variable|output|module|provider|terraform|locals|moved|import|check|required_providers|backend)\b/;
		return text.split('\n').map(line => {
			let out = '', i = 0;
			const kw = KW.exec(line);
			if (kw) { out += esc(kw[1]) + '<span class="k">' + kw[2] + '</span>'; i = kw[0].length; }
			while (i < line.length) {
				const ch = line[i];
				if (ch === '#' || (ch === '/' && line[i + 1] === '/')) { out += '<span class="c">' + esc(line.slice(i)) + '</span>'; break; }
				if (ch === '"') {
					let j = i + 1;
					while (j < line.length && line[j] !== '"') { j += line[j] === '\\' ? 2 : 1; }
					out += '<span class="s">' + esc(line.slice(i, j + 1)) + '</span>';
					i = j + 1;
					continue;
				}
				out += esc(ch);
				i++;
			}
			return out;
		}).join('\n');
	}
	function markdownHtml(text) {
		const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => isHttpsUrl(url) ? '<a href="' + url + '" data-ext="' + url + '">' + label + ' <span aria-hidden="true">↗</span></a>' : label + ' <span class="mono">(' + url + ')</span>');
		const lines = text.split(/\r?\n/);
		const item = li => { const box = /^\[([ xX])\]\s+(.*)$/.exec(li); return box ? '<li class="task"><span class="box" role="img" aria-label="' + (box[1] === ' ' ? 'To do' : 'Done') + '">' + (box[1] === ' ' ? '' : '✓') + '</span><span>' + inline(box[2]) + '</span></li>' : '<li>' + inline(li) + '</li>'; };
		let out = '', para = [], list = [], steps = [], rows = [], code = null;
		const flush = () => { if (para.length) { out += '<p>' + inline(para.join(' ')) + '</p>'; para = []; } if (list.length) { out += '<ul>' + list.map(item).join('') + '</ul>'; list = []; } if (steps.length) { out += '<ol>' + steps.map(item).join('') + '</ol>'; steps = []; } if (rows.length) { const [first, ...rest] = rows; out += '<div class="tbl"><table><thead><tr>' + first.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' + rest.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'; rows = []; } };
		for (const line of lines) {
			if (code !== null) { if (/^```/.test(line)) { out += '<pre class="mono">' + esc(code.join('\n')) + '</pre>'; code = null; } else { code.push(line); } continue; }
			if (/^```/.test(line)) { flush(); code = []; continue; }
			const h = /^(#{1,6})\s+(.*)$/.exec(line);
			if (h) { flush(); out += (h[1].length <= 2 ? '<h3>' : '<h4>') + inline(h[2]) + (h[1].length <= 2 ? '</h3>' : '</h4>'); continue; }
			const li = /^\s*[-*]\s+(.*)$/.exec(line);
			if (li) { if (para.length) { out += '<p>' + inline(para.join(' ')) + '</p>'; para = []; } list.push(li[1]); continue; }
			const step = /^\d+\.\s+(.*)$/.exec(line);
			if (step) { if (!steps.length) { flush(); } steps.push(step[1]); continue; }
			if (!line.trim()) { flush(); continue; }
			if (/^\|.*\|$/.test(line)) { if (!rows.length) { flush(); } if (!/^\|[\s:|-]+\|$/.test(line)) { rows.push(line.slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))); } continue; }
			if (list.length || steps.length || rows.length) { flush(); }
			para.push(line.trim());
		}
		if (code !== null) { out += '<pre class="mono">' + esc(code.join('\n')) + '</pre>'; }
		flush();
		return '<div class="readme">' + out + '</div>';
	}
	function containerRows(dg) {
		const kids = id => dg.nodes.filter(n => n.parent === id);
		return dg.nodes.filter(n => n.container).map(c => '<tr><td>' + esc(c.label + ' ' + c.name) + (c.detail ? ' <span class="mono">' + esc(c.detail) + '</span>' : '') + '<br><span class="mono note">' + esc(c.id) + '</span></td><td>' + esc(kids(c.id).map(k => k.label + ' ' + k.name).join(', ') || 'Nothing yet; you add workloads here') + '</td></tr>').join('');
	}
	function readmeSection(readme, title) {
		const lines = (readme || '').split(/\r?\n/);
		const start = lines.findIndex(line => line.trim() === '## ' + title);
		if (start < 0) { return ''; }
		const end = lines.findIndex((line, i) => i > start && /^#{1,2} /.test(line));
		return lines.slice(start + 1, end < 0 ? lines.length : end).join('\n').trim();
	}
	function levelPanel(t, details, fields) {
		const m = details.levelMetrics;
		const evidence = m ? '<dl class="kv"><dt>Resource blocks</dt><dd>' + m.resources + '</dd><dt>Networks</dt><dd>' + m.networks + '</dd><dt>Cross-network links</dt><dd>' + m.crossNetworkLinks + '</dd></dl>' : '';
		const badges = m ? [[m.firewall, 'Firewall'], [m.policy, 'Policy'], [m.logging, 'Logging'], [m.privateDns, 'Private DNS']].filter(([applies]) => applies).map(([, label]) => '<span class="pill">' + label + '</span>').join('') : '';
		const warnings = details.problems.filter(p => p.code === 'LEVEL_MISMATCH').map(p => '<p>' + st('warn', p.message) + '</p>').join('');
		const sections = ['Well-Architected considerations', 'Prerequisites and permissions'].map(title => {
			const text = readmeSection(details.readme, title);
			return text ? '<h3>' + esc(title) + '</h3>' + markdownHtml(text) : '';
		}).join('');
		const toggles = fields.filter(f => f.group === 'Cost' && f.kind === 'bool');
		return '<div class="panel"><h2>Why this level</h2>' +
			markdownHtml(readmeSection(details.readme, 'Why this level') || LEVEL_MEANING[t.difficulty]) + evidence +
			(badges ? '<div class="tags">' + badges + '</div>' : '') + warnings + sections +
			(details.estimatedCost ? '<h3>Cost drivers</h3><p>' + esc(details.estimatedCost) + '</p>' : '') +
			(toggles.length ? '<h3>Cost switches</h3><ul>' + toggles.map(f => '<li>' + esc(f.title) + ' · ' + (f.defaultText === 'true' ? 'On by default' : 'Off by default') + '</li>').join('') + '</ul>' : '') + '</div>';
	}
	function docsLinksHtml(t, det) {
		const refs = Array.isArray(det.references) ? det.references : [];
		const providerLinks = PROVIDER_DOCS[providerOf(t)] || [];
		const seen = new Set();
		const links = [];
		for (const ref of refs) {
			if (isHttpsUrl(ref.url) && !seen.has(ref.url)) {
				seen.add(ref.url);
				links.push({ title: ref.title || 'Architecture reference', url: ref.url, kind: 'Template reference' });
			}
		}
		for (const link of providerLinks) {
			if (!seen.has(link.url)) {
				seen.add(link.url);
				links.push({ title: link.title, url: link.url, kind: 'Official docs' });
			}
		}
		if (!links.length) { return ''; }
		return '<div class="panel"><h2>Official documentation &amp; guides</h2><ul class="doc-list">' +
			links.map(item => '<li>' + extLink(item.title, item.url) + ' <span class="pill">' + esc(item.kind) + '</span></li>').join('') +
			'</ul></div>';
	}
	function detailPanel(t, d) {
		const det = d.details, dg = d.diagram;
		switch (S.detailTab) {
			case 'learn':
				return learnPanel(t, det);
			case 'explained':
				return '<div class="panel explained"><p class="note">What every block is, in everyday words, and whether you need it. No cloud knowledge needed.</p>' + markdownHtml(det.explained || '') + '</div>';
			case 'guide':
				return '<div class="panel">' + (det.guide ? '<p class="note">What it takes to deploy this template. When you use it, the same page is kept with the project documents, where you can tick things off and add your own notes.</p>' + markdownHtml(det.guide) : '<p>This template has no deployment guide. Its README is under Docs.</p>') + '</div>';
			case 'overview': {
				const byType = new Map();
				dg.nodes.forEach(n => { const e = byType.get(n.label) || { n: 0, icon: n.icon }; e.n++; byType.set(n.label, e); });
				const high = det.findings.filter(f => f.risk === 'high').length;
				return levelPanel(t, det, d.fields) + docsLinksHtml(t, det) + '<div class="two"><div class="panel"><h2>What you get</h2><div class="tbl"><table><tbody>' + [...byType].map(([label, e]) => '<tr><td><span class="ty">' + (e.icon && S.assets ? '<img src="' + esc(iconUrl(e.icon)) + '" alt="">' : '') + esc(label) + '</span></td><td class="num">' + e.n + '</td></tr>').join('') + '</tbody></table></div></div>' +
					'<div class="panel"><h2>Tags</h2><div class="tags">' + (t.tags.length ? t.tags.map(g => '<span class="pill">' + esc(g) + '</span>').join('') : '<span class="note">No tags</span>') + '</div>' +
					(t.certifications.length ? '<h2>Exams</h2><div class="tags">' + t.certifications.map(g => '<span class="pill">' + esc(EXAMS[g] || g.toUpperCase()) + '</span>').join('') + '</div>' : '') +
					'<h2>Safety check</h2><p>' + (det.usable ? st(high ? 'warn' : 'ok', high ? plural(high, 'high-risk finding', 'high-risk findings') + ', accepted on import' : 'No high-risk findings') : st('err', 'Cannot be used')) + '</p><p class="note">Checked on this computer for provisioners, external programs, web requests during plan, unpinned modules, files outside the template and secret-looking values. Nothing is run.</p></div></div>';
			}
			case 'architecture': {
				const rows = containerRows(dg);
				return '<div class="two"><div class="panel"><h2>Containers</h2>' + (rows ? '<div class="tbl"><table><thead><tr><th>Container</th><th>Holds</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p>No containers; the resources sit directly in the provider.</p>') + '</div>' +
					'<div class="panel"><h2>Connections</h2>' + (dg.edges.length ? '<div class="tbl"><table><thead><tr><th>From</th><th>Uses</th></tr></thead><tbody>' + dg.edges.map(([a, b]) => '<tr><td class="mono">' + esc(a) + '</td><td class="mono">' + esc(b) + '</td></tr>').join('') + '</tbody></table></div>' : '<p>No references between resources; containment shows how they fit.</p>') +
					'<p class="note">Lines are Terraform references, so the diagram cannot drift from the code. Point at a resource to see all of its lines, including those to containers and shared services.</p></div></div>';
			}
			case 'resources':
				return '<div class="panel"><div class="tbl"><table><thead><tr><th>Address</th><th>Kind</th><th>File</th></tr></thead><tbody>' + dg.nodes.map(n => '<tr><td class="mono">' + esc(n.id) + '</td><td><span class="ty">' + (n.icon && S.assets ? '<img src="' + esc(iconUrl(n.icon)) + '" alt="">' : '') + esc(n.label) + '</span></td><td class="mono">' + esc(n.file + ':' + n.line) + '</td></tr>').join('') + '</tbody></table></div></div>';
			case 'parameters':
				return d.fields.length
					? '<div class="panel"><div class="tbl"><table><thead><tr><th>Name</th><th>Needed</th><th>Default</th><th>What it is for and where to find it</th></tr></thead><tbody>' + d.fields.map(f => '<tr><td class="mono">' + esc(f.name) + '<br><span class="note">' + esc(f.kind) + '</span></td><td>' + fieldBadge(f) + '</td><td class="mono">' + esc(f.skip === 'sensitive' ? '(sensitive)' : f.defaultText || (needsValue(f) ? '(needed before planning)' : '')) + '</td><td>' + esc(f.description || '') + (needsValue(f) || (f.skip && f.whyRequired) ? '<br><span class="why"><strong>Why required:</strong> ' + esc(f.whyRequired || '') + '</span>' : '') + (f.help ? '<br><span class="note">' + esc(f.help) + '</span>' : '') + (f.skip === 'cloudAccount' ? ' <span class="note">Not asked for: set it in terraform.tfvars before you plan.</span>' : f.skip === 'complex' ? ' <span class="note">Set this in terraform.tfvars after creating.</span>' : '') + '</td></tr>').join('') + '</tbody></table></div><p class="note">Passwords, keys and tokens are always sensitive variables. A template never carries their values, and CloudForge never writes them.</p></div>'
					: '<div class="panel"><p>This template has no parameters. Its values are written into the Terraform, so edit them on the canvas after you create it.</p></div>';
			case 'terraform': {
				const files = det.terraformFiles;
				const f = files.find(x => x.fileName === S.tfFile) || files[0];
				if (!f) { return '<div class="panel"><p>No Terraform files.</p></div>'; }
				return '<div class="panel"><div class="files" role="group" aria-label="Files">' + files.map(x => '<button type="button" data-tf="' + esc(x.fileName) + '" aria-pressed="' + (x === f) + '">' + esc(x.fileName) + '</button>').join('') + '<span class="sp"></span><button type="button" class="btn ghost" data-openfile="' + esc(f.fileName) + '">Open in editor</button></div><pre class="code">' + hclHtml(f.contents) + '</pre><p class="note">Read-only. The template’s files are copied as they are; you edit the copy in your architecture.</p></div>';
			}
			case 'compatibility': {
				const entry = S.compat[keyOf(t)];
				const declared = '<div class="tbl"><table><thead><tr><th>Provider</th><th>Template allows</th></tr></thead><tbody>' + Object.entries(t.compatibility).map(([a, r]) => '<tr><td class="mono">' + esc(a) + '</td><td class="mono">' + esc(r) + '</td></tr>').join('') + '</tbody></table></div>';
				if (!S.project || !S.project.activeName) {
					return '<div class="panel"><div class="banner info"><span class="ic">' + ICON.info + '</span><p>Open an architecture to check this template against its provider lock file. A new architecture always gets its own lock file, so creating one from a template never conflicts.</p></div>' + declared + '</div>';
				}
				if (!entry || entry.pending) { return '<div class="panel"><p>Checking against <strong>' + esc(S.project.activeName) + '</strong>…</p>' + declared + '</div>'; }
				if (entry.error) { return '<div class="panel"><div class="banner err"><span class="ic">' + ICON.err + '</span><p>' + esc(entry.error) + '</p></div>' + declared + '</div>'; }
				const STATUS = { compatible: ['ok', 'Fits'], compatibleUntested: ['ok', 'Allowed, untested'], conflictWithLock: ['warn', 'Conflicts with lock'], conflictWithConstraint: ['warn', 'Conflicts with constraint'], notInProject: ['info', 'Will be added'] };
				const c = compatSummary(t);
				return '<div class="panel"><p>Checked against <strong>' + esc(S.project.activeName) + '</strong> with no network access.</p><div class="tbl"><table><thead><tr><th>Provider</th><th>Template allows</th><th>This architecture</th><th>Result</th></tr></thead><tbody>' +
					entry.result.providers.map(p => '<tr><td class="mono">' + esc(p.provider) + '</td><td class="mono">' + esc(p.templateConstraint || '') + '</td><td class="mono">' + esc(p.locked ? p.locked + ' (lock file)' : p.projectConstraint || 'Not used yet') + '</td><td>' + st(STATUS[p.status][0], STATUS[p.status][1]) + '</td></tr>').join('') + '</tbody></table></div>' +
					(entry.result.unknownResourceTypes.length ? '<p class="note">Not in the provider catalogue on this computer: ' + esc(entry.result.unknownResourceTypes.join(', ')) + '.</p>' : '') +
					(c.kind === 'warn' ? '<div class="banner warn"><span class="ic">' + ICON.warn + '</span><p><strong>How to use it here.</strong> Create it as a new architecture, which gets its own lock file. Adding it to ' + esc(S.project.activeName) + ' needs a template version that allows the locked provider.</p></div>' : '') + '</div>';
			}
			case 'security': {
				const problems = det.problems, findings = det.findings;
				return '<div class="panel">' + (det.usable ? '<p>' + st('ok', 'Usable') + '</p>' : '<div class="banner err"><span class="ic">' + ICON.err + '</span><p><strong>This template cannot be used.</strong> Fix the problems below in the package and import it again.</p></div>') +
					'<h2>Findings</h2>' + (findings.length ? '<div class="tbl"><table><thead><tr><th>Risk</th><th>Where</th><th>What</th></tr></thead><tbody>' + findings.map(f => '<tr><td>' + st(f.risk === 'high' ? 'warn' : 'info', f.risk === 'high' ? 'High' : 'Notice') + '</td><td class="mono">' + esc(f.file + (f.line ? ':' + f.line : '')) + '</td><td>' + esc(f.message) + '</td></tr>').join('') + '</tbody></table></div>' : '<p>' + st('ok', 'No findings') + '</p>') +
					(problems.length ? '<h2>Package problems</h2><div class="tbl"><table><tbody>' + problems.map(p => '<tr><td>' + st(p.severity === 'error' ? 'err' : 'warn', cap(p.severity)) + '</td><td>' + esc(p.message) + (p.field ? ' <span class="mono note">' + esc(p.field) + '</span>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
					'<p class="note">Checked on this computer. CloudForge never runs a template’s Terraform.</p></div>';
			}
			case 'docs':
				return docsLinksHtml(t, det) + '<div class="panel">' + (det.readme ? markdownHtml(det.readme) : '<p>' + esc(t.summary) + '</p><p class="note">This template has no README.</p>') + '</div>';
			case 'source':
				return '<div class="panel"><dl class="kv"><dt>Id</dt><dd class="mono">' + esc(t.id) + '</dd><dt>Version</dt><dd class="mono">' + esc(t.version) + '</dd><dt>Source</dt><dd>' + esc(t.source === 'builtin' ? 'Built into CloudForge' : t.source === 'local' ? (t.publisher === 'My Library' ? 'Saved from one of your architectures into My Library' : 'Imported from a file into My Library') : 'Downloaded') + '</dd><dt>Publisher</dt><dd>' + esc(t.publisher) + '</dd><dt>Trust</dt><dd>' + trustPill(t) + '</dd><dt>Licence</dt><dd>' + esc(t.license) + '</dd><dt>Package SHA-256</dt><dd class="mono">' + esc(det.archiveSha256) + '</dd></dl><p class="note">Every file matched its SHA-256 in the manifest when the package was opened.</p></div>';
			case 'versions':
				return versionsPanel(t, det);
			case 'costs':
				return '<div class="panel">' + (det.estimatedCost ? '<p>' + esc(det.estimatedCost) + '</p>' : '<p>No template cost note is available.</p>') + (readmeSection(det.readme, 'Cost and cleanup') ? markdownHtml(readmeSection(det.readme, 'Cost and cleanup')) : '') + '</div>';
		}
		return '';
	}
	function renderDetails() {
		const t = byKey(S.key);
		const view = $('#view');
		if (!t) {
			view.innerHTML = '<div class="det"><div class="crumbs"><button type="button" data-go="library">Template Library</button></div><div class="empty-state"><strong>That template is no longer available</strong><button type="button" class="btn secondary" data-go="library">Back to the library</button></div></div>';
			return;
		}
		const d = S.details[S.key];
		const blocker = createBlocker(t, d);
		const addWhy = addBlocker(t, d);
		const c = compatSummary(t);
		const active = addHere();
		const createButton = (kind, label) => '<button type="button" class="btn ' + kind + '" data-wizard="' + esc(S.key) + '" title="' + esc(CREATE_TIP) + '"' + (blocker ? ' disabled aria-describedby="why-create"' : S.creatingKey ? ' disabled' : '') + '>' + label + '</button>';
		const head = '<div class="crumbs"><button type="button" data-go="library">Template Library</button><span aria-hidden="true">›</span><span>' + esc(t.name) + '</span></div>';
		const info = '<aside class="det-info">' +
			'<div class="titlerow">' + providerBadge(t, 42) + '<div class="titles"><h1>' + esc(t.name) + '</h1><div class="idline"><span class="mono">' + esc(t.id) + '</span><span>v' + esc(t.version) + '</span>' + trustPill(t) + '</div></div></div>' +
			'<p>' + esc(t.summary) + '</p>' + learnLine(t) + clusterNote(t) +
			'<div class="det-actions">' + (active
				? '<button type="button" class="btn primary" data-add="' + esc(S.key) + '" title="' + esc(addTip()) + '"' + (addWhy ? ' disabled' : '') + '>Add to ' + esc(S.project.activeName) + '</button>' + createButton('secondary', 'New architecture')
				: createButton('primary', 'Create architecture') + '<button type="button" class="btn secondary" data-add="' + esc(S.key) + '"' + (S.project && S.project.activeName ? ' title="' + esc(addTip()) + '"' : '') + (addWhy ? ' disabled' : '') + '>Add to ' + esc(S.project && S.project.activeName ? S.project.activeName : 'current architecture') + '</button>') +
			'<button type="button" class="btn ghost" data-menu aria-haspopup="menu" aria-expanded="' + S.menu + '" title="More actions" aria-label="More actions">⋯</button>' +
			(S.menu ? '<div class="menu" role="menu"><button role="menuitem" type="button" data-copy="' + esc(t.id) + '">Copy template id</button>' + '<button role="menuitem" type="button" data-export="' + esc(S.key) + '">Export package…</button>' + '<button role="menuitem" type="button" data-download="' + esc(S.key) + '">Download…</button>' + (t.source === 'local' ? (S.project && S.project.activeName ? '<button role="menuitem" type="button" data-newversion="' + esc(S.key) + '">Save ' + esc(S.project.activeName) + ' as a new version…</button>' : '') + '<button role="menuitem" type="button" data-editdetails="' + esc(S.key) + '">Edit details…</button><button role="menuitem" type="button" data-remove="' + esc(S.key) + '">Remove from My Library…</button>' : t.source === 'remote' ? '<button role="menuitem" type="button" data-remove="' + esc(S.key) + '">Remove from Downloaded…</button>' : '') + '</div>' : '') +
			(blocker ? '<span class="why" id="why-create">' + st('info', blocker) + '</span>' : '') +
			(addWhy && addWhy !== blocker ? '<span class="why">' + st('info', addWhy) + '</span>' : '') +
			'</div>' +
			(c.kind && c.long ? '<div class="banner ' + c.kind + '"><span class="ic">' + ICON[c.kind] + '</span><p>' + esc(c.long) + '</p></div>' : '') +
			'<dl class="kv"><dt>Type</dt><dd>' + esc(cap(t.templateType)) + '</dd><dt>Categories</dt><dd>' + esc(t.categories.map(cap).join(', ')) + '</dd><dt>Level</dt><dd>' + esc(LEVEL_LABEL[t.difficulty]) + '</dd><dt>Resources</dt><dd>' + t.resourceCount + (d && d.details ? ' in ' + plural(d.details.terraformFiles.length, 'file', 'files') : '') + '</dd><dt>Provider</dt><dd><code>' + esc(constraintText(t)) + '</code></dd><dt>Parameters</dt><dd>' + (d && d.fields ? (d.fields.filter(f => !f.skip).length || 'None') : '…') + '</dd><dt>Publisher</dt><dd>' + esc(t.publisher) + '</dd></dl>' +
			'</aside>';
		if (!d || d.pending) {
			view.innerHTML = '<div class="det">' + head + '<div class="det-top">' + panHtml(t, undefined, 'hero') + info + '</div></div>';
			return;
		}
		if (d.error) {
			view.innerHTML = '<div class="det">' + head + '<div class="banner err"><span class="ic">' + ICON.err + '</span><p><strong>The template could not be opened.</strong> ' + esc(d.error) + '</p></div></div>';
			return;
		}
		const tabs = tabsFor(t);
		if (!tabs.some(([k]) => k === S.detailTab)) { S.detailTab = 'overview'; }
		view.innerHTML = '<div class="det">' + head + '<div class="det-top">' + panHtml(t, d.diagram, 'hero') + info + '</div>' +
			'<div class="dtabs" role="tablist" aria-label="Template details">' + tabs.map(([k, l]) => '<button type="button" role="tab" id="dt-' + k + '" aria-selected="' + (S.detailTab === k) + '" tabindex="' + (S.detailTab === k ? 0 : -1) + '" data-dtab="' + k + '"' + '>' + l + '</button>').join('') + '</div>' +
			'<div role="tabpanel" aria-labelledby="dt-' + S.detailTab + '">' + detailPanel(t, d) + '</div></div>';
		restoreHero();
	}

	/* ---------- Quick look and create wizard ---------- */
	let lastFocus = null;
	function openModal(html, size) {
		lastFocus = document.activeElement;
		S.confirmClose = false;
		$('#modal-root').innerHTML = '<div class="modal-wrap" data-scrim><div class="modal' + (size ? ' ' + size : '') + '" role="dialog" aria-modal="true" aria-labelledby="m-title">' + html + '</div></div>';
		sizePanAreas();
		const f = $('#modal-root .modal [autofocus]') || $('#modal-root .modal button, #modal-root .modal input');
		if (f) { f.focus(); }
	}
	function closeModal() {
		$('#modal-root').innerHTML = '';
		S.modal = undefined; S.quick = undefined; S.wizard = undefined; S.add = undefined; S.confirmClose = false;
		if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) { lastFocus.focus(); }
	}
	function modalHasProgress() {
		if (S.modal === 'create' && S.wizard) {
			const W = S.wizard;
			if (W.step > 1 || (W.name && W.name.trim() !== '')) { return true; }
			return Object.values(W.values || {}).some(v => typeof v === 'string' && v.trim() !== '');
		}
		if (S.modal === 'add' && S.add) {
			const A = S.add;
			if (A.stage !== 'values') { return true; }
			return Object.values(A.values || {}).some(v => typeof v === 'string' && v.trim() !== '');
		}
		return false;
	}
	function requestCloseModal() {
		if (!modalHasProgress()) { closeModal(); return; }
		S.confirmClose = true;
		refreshModal('m-keep-editing');
	}
	function confirmCloseBarHtml() {
		if (!S.confirmClose) { return ''; }
		return '<div class="m-confirm-close" role="alert"><span class="ic">' + ICON.warn + '</span><span>You have unsaved wizard progress. Discard your entries and close?</span><span class="sp"></span>' +
			'<button type="button" class="btn secondary" id="m-keep-editing" data-keep-modal>Keep editing</button>' +
			'<button type="button" class="btn primary" data-discard-modal>Discard &amp; close</button></div>';
	}
	const modalOpen = () => !!$('#modal-root .modal');
	function quickHtml(t) {
		const d = S.details[keyOf(t)];
		return '<div class="m-head"><div class="top"><h2 id="m-title">' + esc(t.name) + '</h2>' + trustPill(t) + '<button type="button" class="iconbtn" data-close-modal title="Close (Esc)" aria-label="Close">' + ICON.close + '</button></div></div>' +
			'<div class="m-body ql">' + panHtml(t, d && d.diagram || S.previews[keyOf(t)], 'ql') + '<p>' + esc(t.summary) + '</p>' + clusterNote(t) + '</div>' +
			'<div class="m-foot"><span class="note">' + esc((P[providerOf(t)] || '') + ' · ' + plural(t.resourceCount, 'resource', 'resources') + ' · ') + compatHtml(t) + '</span><span class="sp"></span><button type="button" class="btn secondary" data-open="' + esc(keyOf(t)) + '">Open details</button>' + useButtonHtml(t) + '</div>';
	}
	const NAME_BAD = /[<>:"/\\|?*\u0000-\u001f]/;
	const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
	function nameProblem(name) {
		const n = name.trim();
		if (!n) { return ''; }
		if (n.length > 255 || NAME_BAD.test(n) || n.endsWith('.') || RESERVED.test(n.split('.')[0])) { return 'Use a valid folder name: no < > : " / \\ | ? * and no trailing dot.'; }
		if (((S.project && S.project.architectures) || []).some(a => a.toLowerCase() === n.toLowerCase())) { return 'An architecture with that name already exists. Choose another name; CloudForge never overwrites one.'; }
		return '';
	}
	// Required means Terraform has no default and the wizard does not supply the value elsewhere.
	const needsValue = f => !f.skip && f.required && !f.hasDefault;
	function fieldGuideHtml(f, id) {
		const parts = [];
		if (f.help) { parts.push('<p>' + esc(f.help) + '</p>'); }
		if (f.example) { parts.push('<p class="ex">Example: <code class="mono">' + esc(f.example) + '</code></p>'); }
		return parts.length ? '<details class="find" id="' + esc(id) + '-find"><summary>Where do I find this?</summary>' + parts.join('') + '</details>' : '';
	}
	function requirementHtml(f, id) {
		if (f.skip) { return ''; }
		if (needsValue(f)) {
			return '<span class="why" id="' + esc(id) + '-why"><strong>Why required:</strong> ' + esc(f.whyRequired || 'The template has no default for this value, because it is specific to you or your account.') + '</span>';
		}
		const text = f.hasDefault && f.defaultText
			? 'Optional. Leave this blank to keep the template default.'
			: f.hasDefault ? 'Optional. Leave this blank to keep the template default.'
				: 'Optional. Leave it empty to skip this.';
		return '<span class="opt-note" id="' + esc(id) + '-why">' + esc(text) + '</span>';
	}
	function fieldBadge(f) {
		if (f.skip === 'cloudAccount') { return '<span class="badge acct">Set before plan</span>'; }
		if (f.skip === 'sensitive') { return '<span class="badge acct">Set in terminal</span>'; }
		if (f.skip) { return '<span class="badge opt">Set after creating</span>'; }
		return needsValue(f) ? '<span class="badge req">Required</span>' : '<span class="badge opt">Optional</span>';
	}
	function fieldHtml(f, W) {
		const value = W.values[f.name] ?? '';
		const problem = W.errors[f.name];
		const id = 'draft-' + f.name;
		const ty = '<span class="ty mono">' + esc(f.kind) + '</span>';
		const purpose = f.description ? '<span class="help" id="' + esc(id) + '-help">' + esc(f.description) + '</span>' : '';
		if (f.skip) {
			const why = f.skip === 'cloudAccount' ? 'Not asked for here. Cloud account IDs are never stored in a template: set ' + f.name + ' in terraform.tfvars, or as TF_VAR_' + f.name + ', before you plan.' : f.skip === 'sensitive' ? 'Sensitive. Set it in your terminal as TF_VAR_' + f.name + ' before you plan; CloudForge never writes it to a file.' : 'A complex value. Set it in terraform.tfvars after creating.';
			return '<div class="field skipped"><span class="label">' + esc(f.title) + ' ' + fieldBadge(f) + ty + '</span>' + purpose +
				(f.whyRequired ? '<span class="why"><strong>Why it is needed:</strong> ' + esc(f.whyRequired) + '</span>' : '') +
				'<span class="opt-note">' + esc(why) + '</span>' + fieldGuideHtml(f, id) + '</div>';
		}
		const described = [f.description ? id + '-help' : '', id + '-why', (f.help || f.example) ? id + '-find' : '', problem ? id + '-err' : ''].filter(Boolean).join(' ');
		const aria = ' aria-describedby="' + esc(described) + '"' + (needsValue(f) ? ' aria-required="true"' : '') + (problem ? ' aria-invalid="true"' : '');
		const empty = f.hasDefault ? 'Use template default' : 'Set later';
		const attributes = ' class="input mono" id="' + esc(id) + '" data-param="' + esc(f.name) + '" maxlength="4096"' + aria;
		let control;
		if (f.kind === 'bool' || f.options) {
			const options = f.kind === 'bool' ? [['true', 'On'], ['false', 'Off']] : f.options.map(option => [option, option]);
			control = '<select' + attributes + '><option value="">' + esc(empty) + '</option>' + options.map(([key, label]) =>
				'<option value="' + esc(key) + '"' + (key === value ? ' selected' : '') + '>' + esc(label) + '</option>').join('') + '</select>';
		} else if (f.kind === 'map') {
			control = '<textarea' + attributes + ' rows="3" placeholder="' + esc(f.example ? 'e.g. ' + f.example : 'key=value, one per line') + '">' + esc(value) + '</textarea>';
		} else {
			const placeholder = f.example ? 'e.g. ' + f.example : f.kind === 'list' ? 'Comma-separated values' : empty;
			control = '<input' + attributes + ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"' + (f.kind === 'number' ? ' inputmode="decimal"' : '') + '>';
		}
		return '<div class="field' + (needsValue(f) ? ' required' : '') + '"><label for="' + esc(id) + '">' + esc(f.title) + ' ' + fieldBadge(f) + ty + '</label>' + control + purpose +
			requirementHtml(f, id) +
			(problem ? '<span class="problem" id="' + esc(id) + '-err">' + ICON.err + esc(problem) + '</span>' : '') + fieldGuideHtml(f, id) + '</div>';
	}
	function parameterSummaryHtml(fields) {
		const asked = fields.filter(f => !f.skip);
		const need = asked.filter(needsValue).length;
		const later = fields.length - asked.length;
		const text = (need ? plural(need, 'value is', 'values are') + ' required: the template cannot guess them, and each one says why. Leave a required field blank to set it before planning. ' : 'Nothing is required. ') +
			(asked.length - need ? plural(asked.length - need, 'field is', 'fields are') + ' optional. Leave one blank to keep its template default. ' : '') +
			(later ? plural(later, 'value is', 'values are') + ' set outside the wizard, as shown below. ' : '') +
			'Open "Where do I find this?" under any field for steps.';
		return '<div class="banner info param-summary"><span class="ic">' + ICON.info + '</span><p>' + esc(text) + '</p></div>';
	}
	const STEPS = ['Name', 'Providers', 'Parameters', 'Review'];
	function wizardHtml() {
		const W = S.wizard, t = byKey(W.key), d = S.details[W.key];
		if (!t) { return ''; }
		let body = '';
		const ready = d && d.details;
		const busy = W.validationPending || S.creatingKey === W.key;
		const suggestedName = suggestName(t);
		if (W.step === 1) {
			const problem = nameProblem(W.name);
			body = '<div class="field"><label for="w-name">Architecture name <span class="ty">· Optional</span></label><input class="input" id="w-name" value="' + esc(W.name) + '" placeholder="' + esc(suggestedName) + '" maxlength="255" autofocus' + (problem ? ' aria-invalid="true" aria-describedby="w-name-err"' : '') + '><span class="help">Created as architectures/&lt;name&gt;/ in ' + esc(S.project ? S.project.name : 'this project') + '. Leave it blank to use the suggested name.</span>' +
				(problem ? '<span class="problem" id="w-name-err">' + ICON.err + esc(problem) + '</span>' : '') + '</div>';
		} else if (W.step === 2) {
			const entry = S.compat[W.key];
			body = '<p>The new architecture gets its own provider lock file the first time you run init, so it keeps the versions the author tested.</p>' +
				'<div class="tbl"><table><thead><tr><th>Provider</th><th>Template allows</th></tr></thead><tbody>' + Object.entries(t.compatibility).map(([a, r]) => '<tr><td class="mono">' + esc(a) + '</td><td class="mono">' + esc(r) + '</td></tr>').join('') + '</tbody></table></div>' +
				(entry && entry.result && S.project && S.project.activeName ? '<div class="banner ' + (compatSummary(t).kind || 'info') + '"><span class="ic">' + ICON[compatSummary(t).kind || 'info'] + '</span><p><strong>Compared with ' + esc(S.project.activeName) + ':</strong> ' + esc((entry.lines || []).join(' ')) + ' This only matters if you later copy resources between the two.</p></div>' : '') +
				'<p class="note">CloudForge does not download providers here. Get Ready does that when you choose, and runs init and plan offline.</p>';
		} else if (W.step === 3) {
			if (!ready) {
				body = d?.error ? '<p role="alert">' + esc(d.error) + '</p>' : '<p>Reading the template…</p>';
			} else if (!d.fields.length) {
				body = '<p>This template has no parameters. Its values are written into the Terraform; edit them on the canvas after you create it.</p>';
			} else {
				let group;
				body = parameterSummaryHtml(d.fields) + d.fields.map(f => { const g = f.group && f.group !== group ? '<p class="group-title">' + esc(f.group) + '</p>' : ''; group = f.group; return g + fieldHtml(f, W); }).join('') +
					'<p class="note">Enter any values you have. A blank field keeps the template default, or waits until you plan when the template has no default. Sensitive values are never written.</p>';
			}
		} else {
			const files = ready ? d.details.terraformFiles.map(f => f.fileName) : [];
			const writesVars = ready && d.fields.some(f => f.skip === 'sensitive' || f.required && !f.hasDefault || !f.skip && W.values[f.name]?.trim());
			body = '<dl class="kv"><dt>Template</dt><dd>' + esc(t.name) + ' <span class="mono">v' + esc(t.version) + '</span></dd><dt>Name</dt><dd>' + esc(W.name.trim() || suggestedName) + '</dd><dt>Folder</dt><dd class="mono">architectures/' + esc(W.name.trim() || suggestedName) + '/</dd><dt>Providers</dt><dd class="mono">' + esc(constraintText(t)) + '</dd></dl>' +
				'<div><strong>Files to write</strong><div class="files">' + files.concat(writesVars ? ['terraform.tfvars'] : []).map(f => '<span class="pill mono">' + esc(f) + '</span>').join('') + '</div></div>' +
				(W.failure ? '<div class="banner err"><span class="ic">' + ICON.err + '</span><p>' + esc(W.failure) + '</p></div>' : '') +
				'<div class="banner info"><span class="ic">' + ICON.info + '</span><p><strong>Nothing is run.</strong> CloudForge writes these files and opens the canvas. It does not run terraform init, plan or apply.</p></div>';
		}
		const nextDisabled = (W.step === 1 && !!nameProblem(W.name)) || (W.step === 3 && (!ready || busy));
		return '<div class="m-head"><div class="top"><h2 id="m-title">Create architecture from ' + esc(t.name) + '</h2><button type="button" class="iconbtn" data-close-modal title="Close (Esc)" aria-label="Close">' + ICON.close + '</button></div>' +
			'<ol class="steps">' + STEPS.map((s, i) => '<li' + (i + 1 === W.step ? ' aria-current="step"' : i + 1 < W.step ? ' class="done"' : '') + '><b>' + (i + 1 < W.step ? '✓' : i + 1) + '</b>' + s + '</li>').join('') + '</ol></div>' +
			'<div class="m-body">' + body + '</div>' +
			'<div class="m-foot">' + confirmCloseBarHtml() + '<span class="note">Step ' + W.step + ' of 4</span><span class="sp"></span>' + (W.step > 1 ? '<button type="button" class="btn secondary" data-wstep="-1"' + (busy ? ' disabled' : '') + '>Back</button>' : '<button type="button" class="btn secondary" data-close-modal>Cancel</button>') +
			(W.step < 4 ? '<button type="button" class="btn primary" data-wstep="1"' + (nextDisabled ? ' disabled' : '') + '>Next</button>' : '<button type="button" class="btn primary" data-wcreate' + (busy || !ready || !S.project || !d.details.usable ? ' disabled' : '') + '>' + (busy ? 'Creating…' : 'Create architecture') + '</button>') + '</div>';
	}
	function createDraft(key, name = '', values = {}) {
		const template = byKey(key);
		if (!template || !canCreate() || createBlocker(template, S.details[key])) { return; }
		S.creatingKey = key;
		post({ type: 'create', templateId: template.id, version: template.version, name, values });
		if (S.modal) { refreshModal(); } else { render(); }
	}
	function refreshModal(focusId) {
		const body = $('#modal-root .m-body'); const top = body ? body.scrollTop : 0;
		const active = document.activeElement;
		const keep = focusId || (active && active.id);
		const pos = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
		const html = S.modal === 'create' ? wizardHtml() : S.modal === 'add' ? addHtml() : S.modal === 'quick' && S.quick ? quickHtml(byKey(S.quick)) : '';
		if (!html) { closeModal(); return; }
		$('#modal-root .modal').innerHTML = html;
		sizePanAreas();
		const nb = $('#modal-root .m-body'); if (nb) { nb.scrollTop = top; }
		const again = keep && document.getElementById(keep);
		if (again) { again.focus(); if (pos !== null && typeof again.setSelectionRange === 'function') { try { again.setSelectionRange(pos, pos); } catch { /* not a text input */ } } }
	}
	function needDetails(key) {
		const t = byKey(key);
		if (t && !S.details[key]) { S.details[key] = { pending: true }; post({ type: 'details', templateId: t.id, version: t.version }); }
	}
	function needCompat(key) {
		const t = byKey(key);
		if (t && S.project && S.project.activeName && !S.compat[key]) { S.compat[key] = { pending: true }; post({ type: 'compatibility', templateId: t.id, version: t.version }); }
	}
	function openWizard(key) {
		const t = byKey(key);
		if (!t || !canCreate(t)) { return; }
		needDetails(key);
		needCompat(key);
		S.wizard = { key, step: 1, name: '', values: Object.create(null), errors: Object.create(null), validationPending: false };
		S.modal = 'create';
		openModal(wizardHtml());
	}
	function addRows(items) {
		return items.length ? '<ul class="note">' + items.map(item => '<li>' + item + '</li>').join('') + '</ul>' : '';
	}
	function addHtml() {
		const A = S.add, t = A && byKey(A.key);
		if (!t) { return ''; }
		const title = 'Add ' + esc(t.name) + ' to ' + esc(S.project && S.project.activeName ? S.project.activeName : 'the open architecture');
		const head = '<div class="m-head"><div class="top"><h2 id="m-title">' + title + '</h2><button type="button" class="iconbtn" data-close-modal title="Close (Esc)" aria-label="Close">' + ICON.close + '</button></div></div>';
		if (A.stage === 'values') {
			const d = S.details[A.key];
			const asked = d && d.fields ? d.fields.filter(f => !f.skip) : [];
			let group;
			const body = !d || d.pending ? '<p>Reading the template…</p>'
				: d.error ? '<p role="alert">' + esc(d.error) + '</p>'
					: parameterSummaryHtml(d.fields) + d.fields.map(f => { const g = f.group && f.group !== group ? '<p class="group-title">' + esc(f.group) + '</p>' : ''; group = f.group; return g + fieldHtml(f, A); }).join('') +
						'<p class="note">A value you enter becomes the default of the variable the template adds. If ' + esc(S.project && S.project.activeName ? S.project.activeName : 'the architecture') + ' already declares a variable with that name, its own value is kept.</p>';
			return head + '<div class="m-body">' + (A.failure ? '<div class="banner err" role="alert"><span class="ic">' + ICON.err + '</span><p>' + esc(A.failure) + '</p></div>' : '') + body + '</div><div class="m-foot">' + confirmCloseBarHtml() + '<span class="note">' + esc(plural(asked.length, 'value', 'values')) + ' you can set</span><span class="sp"></span><button type="button" class="btn secondary" data-close-modal>Cancel</button>' +
				'<button type="button" class="btn primary" data-addreview' + (!d || d.pending || d.error ? ' disabled' : '') + '>Review</button></div>';
		}
		if (A.pending && !A.plan) {
			return head + '<div class="m-body"><p>Reading the open architecture…</p></div><div class="m-foot"><span class="sp"></span><button type="button" class="btn secondary" data-close-modal>Cancel</button></div>';
		}
		if (A.error) {
			return head + '<div class="m-body"><div class="banner err" role="alert"><span class="ic">' + ICON.err + '</span><p>' + esc(A.error) + '</p></div></div><div class="m-foot"><span class="sp"></span><button type="button" class="btn secondary" data-close-modal>Close</button>' +
				'<button type="button" class="btn primary" data-addback>Back to values</button></div>';
		}
		const plan = A.plan || {};
		const files = Array.isArray(plan.files) ? plan.files : [];
		const remaps = Array.isArray(plan.addressRemaps) ? plan.addressRemaps : [];
		const variables = (Array.isArray(plan.variables) ? plan.variables : []).filter(item => item.action !== 'reuse');
		const kept = (Array.isArray(plan.variables) ? plan.variables : []).filter(item => item.action === 'reuse' && item.value === 'kept');
		const ranges = Array.isArray(plan.cidrConflicts) ? plan.cidrConflicts : [];
		const body = '<p>' + esc(plan.summary || '') + '</p>' +
			'<div><strong>Where the code goes</strong><div class="files">' + (files.length ? files.map(file => '<span class="pill mono" title="' + (file.change === 'update' ? 'Added to the end of the existing file' : 'New file') + '">' + esc(file.fileName) + '<span class="note"> · ' + (file.change === 'update' ? 'added to' : 'new') + '</span></span>').join('') : '<span class="note">Nothing to add</span>') + '</div>' +
			'<p class="note">Resources go in main.tf, variables in variables.tf and outputs in outputs.tf, like the rest of the architecture. Nothing already in those files changes.</p></div>' +
			(remaps.length ? '<p><strong>Renamed so they do not collide</strong></p>' + addRows(remaps.map(item => esc(item.from) + ' → ' + esc(item.to))) : '') +
			(variables.length ? '<p><strong>Variables</strong></p>' + addRows(variables.map(item => esc(item.from) + (item.action === 'rename' ? ' → ' + esc(item.to) : ' added') + (item.value === 'set' ? ', default set to your value' : ''))) : '') +
			(kept.length ? '<p><strong>Kept as they are</strong></p>' + addRows(kept.map(item => esc(item.from) + ': the architecture already declares it, so your value is not used')) : '') +
			(ranges.length ? '<p><strong>Address ranges</strong></p>' + addRows(ranges.map(item => esc(item.message))) : '') +
			'<div class="banner info"><span class="ic">' + ICON.info + '</span><p><strong>Nothing is run.</strong> Existing variables are kept. New variables use the values you entered, or the template defaults. CloudForge does not run terraform init, plan or apply.</p></div>';
		const busy = !!A.applying;
		return head + '<div class="m-body">' + body + '</div><div class="m-foot">' + confirmCloseBarHtml() + '<span class="note">' + esc(plan.architectureName || '') + '</span><span class="sp"></span><button type="button" class="btn secondary" data-addback' + (busy ? ' disabled' : '') + '>Back</button><button type="button" class="btn secondary" data-close-modal' + (busy ? ' disabled' : '') + '>Cancel</button>' +
			'<button type="button" class="btn primary" data-addapply' + (busy || !files.length ? ' disabled' : '') + '>' + (busy ? 'Adding…' : 'Add to architecture') + '</button></div>';
	}
	function openAdd(key) {
		const t = byKey(key);
		if (!t || addBlocker(t, S.details[key])) { return; }
		needDetails(key);
		S.add = { key, stage: 'values', values: Object.create(null), errors: Object.create(null) };
		S.modal = 'add';
		const d = S.details[key];
		// Nothing to ask: go straight to the review.
		if (d && d.fields && !d.fields.some(f => !f.skip)) { reviewAdd(); return; }
		openModal(addHtml());
	}
	function reviewAdd() {
		const A = S.add, t = A && byKey(A.key);
		if (!t) { return; }
		S.add = { key: A.key, values: A.values, errors: Object.create(null), pending: true };
		post({ type: 'planAdd', templateId: t.id, version: t.version, values: A.values });
		if (S.modal === 'add' && $('#modal-root .modal')) { refreshModal(); } else { openModal(addHtml()); }
	}
	function openQuick(key) {
		needDetails(key);
		S.quick = key; S.modal = 'quick';
		openModal(quickHtml(byKey(key)), 'xl');
	}

	/* ---------- Routing and render ---------- */
	function listSignature(page, catalogue, catalogueTotal) {
		const ts = page && Array.isArray(page.templates) ? page.templates.map(t => t.id + '@' + t.version + ':' + t.source).join('|') : '';
		const cat = (catalogue || []).map(c => c.templateId + '@' + c.version).join('|');
		return ts + '#' + cat + '#' + catalogueTotal;
	}
	/** With an architecture open, each card shows whether the template fits it, checked as the card comes near the screen. */
	const fitWatcher = new IntersectionObserver(entries => {
		for (const entry of entries) {
			if (entry.isIntersecting) { fitWatcher.unobserve(entry.target); needCompat(entry.target.dataset.cs); }
		}
	}, { rootMargin: '400px' });
	function watchFit() {
		fitWatcher.disconnect();
		if (S.project && S.project.activeName) { document.querySelectorAll('[data-cs]').forEach(el => fitWatcher.observe(el)); }
	}
	function render() {
		const guide = $('.lib-guide');
		if (guide) { S.guideOpen = guide.open; }
		const q = $('#q');
		const typing = q && document.activeElement === q;
		const pos = typing ? q.selectionStart : null;
		if (S.route === 'details') { renderDetails(); } else { renderLibrary(); }
		sizePanAreas();
		watchFit();
		if (typing) { const again = $('#q'); if (again) { again.focus(); again.setSelectionRange(pos, pos); } }
		remember();
	}
	function go(route, key) {
		S.route = route; S.menu = false;
		if (route === 'details') {
			if (S.key !== key) { S.detailTab = 'overview'; S.tfFile = undefined; S.heroVB = undefined; }
			S.key = key; needDetails(key); needCompat(key);
		}
		render();
		window.scrollTo(0, 0);
	}
	/** Updates one card's preview and fit label without re-rendering the page. */
	function patchCards(key) {
		const t = byKey(key);
		if (!t) { return; }
		document.querySelectorAll('[data-pv="' + CSS.escape(key) + '"]').forEach(el => {
			const actions = el.querySelector('.pv-actions');
			el.innerHTML = previewHtml(t);
			if (actions) { el.appendChild(actions); }
		});
		document.querySelectorAll('[data-cs="' + CSS.escape(key) + '"]').forEach(el => { el.innerHTML = compatHtml(t); });
	}

	/* ---------- Messages from the extension ---------- */
	window.addEventListener('message', event => {
		const m = event.data;
		if (!m || typeof m.type !== 'string') { return; }
		switch (m.type) {
			case 'init':
				S.assets = typeof m.assets === 'string' ? m.assets.replace(/\/$/, '') : '';
				S.project = m.project;
				if (m.exams) { EXAMS = m.exams; }
				if (m.focus) { applyFocus(m.focus); }
				render();
				break;
			case 'project':
				S.project = m.project;
				S.compat = {};
				render();
				if (S.modal) { refreshModal(); }
				break;
			case 'list': {
				const wasLoading = S.loading;
				S.loading = false;
				if (m.page) { S.page = m.page; S.error = undefined; } else { S.error = m.error || 'Unknown error.'; }
				S.online = m.online || undefined; S.refreshing = !!m.refreshing;
				S.catalogue = readCatalogue(m.catalogue);
				S.catalogueTotal = Number.isFinite(m.catalogueTotal) ? m.catalogueTotal : S.catalogue.length;
				S.fetching = undefined;
				if (S.route === 'details' && S.key) { needDetails(S.key); needCompat(S.key); }
				if (S.pendingFocus) { const f = S.pendingFocus; S.pendingFocus = undefined; applyFocus(f); }
				const nextSig = listSignature(S.page, S.catalogue, S.catalogueTotal);
				const sameList = !wasLoading && S.route === 'library' && nextSig === S.listSig && !S.error && $('.lib');
				S.listSig = nextSig;
				if (sameList) {
					const freshEl = $('.fresh');
					if (freshEl) { freshEl.innerHTML = freshness() + (S.project && S.project.activeName ? '<span>' + st('info', 'Fit is checked against ' + S.project.activeName) + '</span>' : ''); }
				} else {
					render();
				}
				break;
			}
			case 'preview':
				S.previews[m.key] = m.diagram || null;
				cardSvgCache.delete(m.key + '|' + S.assets);
				if (S.route === 'library') { patchCards(m.key); }
				break;
			case 'previewBatch':
				if (Array.isArray(m.items)) {
					for (const item of m.items) {
						if (!item || typeof item.key !== 'string') { continue; }
						S.previews[item.key] = item.diagram || null;
						cardSvgCache.delete(item.key + '|' + S.assets);
						if (S.route === 'library') { patchCards(item.key); }
					}
				}
				break;
			case 'details':
				S.details[m.key] = m.error ? { error: m.error } : { details: m.details, diagram: m.diagram, fields: m.fields || [] };
				if (m.diagram && S.previews[m.key] === undefined) { S.previews[m.key] = m.diagram; }
				if (S.route === 'details' && (S.key === m.key || S.detailTab === 'versions')) { render(); }
				if (S.modal && (S.wizard && S.wizard.key === m.key || S.quick === m.key || S.add && S.add.key === m.key && S.add.stage === 'values')) { refreshModal(); }
				break;
			case 'compatibility':
				S.compat[m.key] = m.error ? { error: m.error } : { result: m.result, lines: m.lines || [] };
				if (S.route === 'details' && S.key === m.key) { render(); } else { patchCards(m.key); }
				if (S.modal) { refreshModal(); }
				break;
			case 'validation':
				if (S.wizard?.key === m.key) {
					const W = S.wizard;
					W.validationPending = false;
					W.errors = Object.assign(Object.create(null), m.errors);
					const invalid = Object.keys(W.errors)[0];
					if (!invalid) { W.step = 4; }
					refreshModal(invalid ? 'draft-' + invalid : undefined);
				}
				break;
			case 'created':
				if (S.creatingKey === m.key) { S.creatingKey = undefined; }
				if (S.wizard?.key === m.key || S.quick === m.key) { closeModal(); }
				render();
				toast(m.message || 'Draft created.', 'ok');
				break;
			case 'addPlan':
				if (S.add && S.add.key === m.key) {
					S.add = { key: m.key, plan: m.plan, values: S.add.values, errors: Object.create(null) };
					if (S.modal === 'add') { refreshModal(); }
				}
				break;
			case 'addFailed':
				if (S.add && S.add.key === m.key) {
					const values = S.add.values || Object.create(null);
					S.add = m.errors && Object.keys(m.errors).length
						? { key: m.key, stage: 'values', values, errors: Object.assign(Object.create(null), m.errors), failure: m.message }
						: { key: m.key, values, errors: Object.create(null), error: m.message || 'CloudForge could not add this template.' };
					if (S.modal === 'add') { refreshModal(); } else { toast(S.add.error, 'err'); }
				} else { toast(m.message, 'err'); }
				break;
			case 'added':
				if (S.modal === 'add') { closeModal(); }
				toast(m.message || 'Added to the architecture.', 'ok');
				break;
			case 'createFailed':
				if (S.creatingKey === m.key) { S.creatingKey = undefined; }
				render();
				if (S.wizard?.key === m.key) {
					S.wizard.failure = m.message;
					S.wizard.errors = Object.assign(Object.create(null), m.errors);
					if (Object.keys(S.wizard.errors).length) { S.wizard.step = 3; }
					const invalid = Object.keys(S.wizard.errors)[0];
					refreshModal(invalid ? 'draft-' + invalid : undefined);
				} else {
					if (S.modal) { refreshModal(); }
					toast(m.message, 'err');
				}
				break;
			case 'focus':
				applyFocus(m);
				break;
			case 'toast':
				if (m.kind === 'err' || m.kind === 'warn') { S.fetching = undefined; }
				toast(m.message, m.kind || 'info');
				if (S.route === 'library') { render(); }
				break;
		}
	});
	function applyFocus(f) {
		const t = templates().find(x => x.id === f.templateId && (!f.version || x.version === f.version));
		if (!t) { if (!S.page) { S.pendingFocus = f; } return; }
		if (modalOpen()) { closeModal(); }
		if (f.mode === 'create') { go('details', keyOf(t)); openWizard(keyOf(t)); } else { go('details', keyOf(t)); }
	}

	/* ---------- Events ---------- */
	let dragMoved = false;
	document.addEventListener('click', e => {
		const el = e.target.closest('[data-quiz],[data-ext],[data-open],[data-go],[data-chip],[data-level],[data-layout],[data-clear],[data-drawer],[data-dtab],[data-tf],[data-menu],[data-wizard],[data-add],[data-addapply],[data-addreview],[data-addback],[data-close-modal],[data-keep-modal],[data-discard-modal],[data-scrim],[data-wstep],[data-wcreate],[data-quick],[data-zoom],[data-node],[data-refresh],[data-import],[data-copy],[data-remove],[data-openfile],[data-saveas],[data-export],[data-newversion],[data-editdetails],[data-openversion],[data-openfolder],[data-download],[data-fetch]');
		if (!el) { if (S.menu) { S.menu = false; render(); } return; }
		const d = el.dataset;
		if (d.ext) {
			e.preventDefault();
			e.stopPropagation();
			if (isHttpsUrl(d.ext)) { post({ type: 'openExternal', url: d.ext }); }
			return;
		}
		if (d.quiz) {
			e.stopPropagation();
			const t = byKey(d.quiz);
			if (t) { post({ type: 'quiz', templateId: t.id, version: t.version }); }
			return;
		}
		if (d.node !== undefined) {
			if (dragMoved) { return; }
			const key = S.modal === 'quick' ? S.quick : S.key;
			const dg = (S.details[key] && S.details[key].diagram) || S.previews[key];
			const n = dg && dg.nodes.find(x => x.id === d.node);
			if (n) { toast(n.id + ' is in ' + n.file + ' at line ' + n.line + '. After you create the architecture, it opens on the canvas.', 'info'); }
			return;
		}
		if (d.zoom) {
			const svg = el.closest('.pan-wrap').querySelector('[data-pan] svg');
			if (!svg) { return; }
			if (d.zoom === 'fit') { setVB(svg, svg.dataset.vb.split(' ').map(Number)); if (svg.closest('#hero')) { S.heroVB = undefined; } } else { zoomSvg(svg, d.zoom === 'in' ? 1 / 1.25 : 1.25); }
			return;
		}
		if (d.scrim !== undefined) { if (e.target === el) { requestCloseModal(); } return; }
		if (d.closeModal !== undefined) { requestCloseModal(); return; }
		if (d.keepModal !== undefined) { S.confirmClose = false; refreshModal(); return; }
		if (d.discardModal !== undefined) { closeModal(); return; }
		if (d.quick) { e.stopPropagation(); openQuick(d.quick); return; }
		if (d.wizard) { e.stopPropagation(); if (!el.disabled) { openWizard(d.wizard); } return; }
		if (d.add && d.addapply === undefined) { e.stopPropagation(); if (!el.disabled) { openAdd(d.add); } return; }
		if (d.addreview !== undefined && S.add && !el.disabled) { reviewAdd(); return; }
		if (d.addback !== undefined && S.add && !el.disabled) {
			S.add = { key: S.add.key, stage: 'values', values: S.add.values || Object.create(null), errors: S.add.errors || Object.create(null) };
			refreshModal();
			return;
		}
		if (d.addapply !== undefined && S.add && S.add.plan && !el.disabled) {
			const t = byKey(S.add.key);
			if (!t) { return; }
			S.add = { key: S.add.key, plan: S.add.plan, values: S.add.values, errors: Object.create(null), applying: true };
			post({ type: 'applyAdd', templateId: t.id, version: t.version, values: S.add.values || {} });
			refreshModal();
			return;
		}
		if (d.open) { if (modalOpen()) { closeModal(); } go('details', d.open); return; }
		if (d.openversion) { go('details', d.openversion); S.detailTab = 'versions'; render(); return; }
		if (d.go) { go(d.go); return; }
		if (d.refresh !== undefined) { S.previews = {}; cardSvgCache.clear(); S.details = {}; S.compat = {}; S.loading = true; post({ type: 'refresh' }); render(); return; }
		if (d.import !== undefined) { post({ type: 'importFile' }); return; }
		if (d.saveas !== undefined) { post({ type: 'createFromArchitecture' }); return; }
		for (const [attr, type] of [['export', 'exportPackage'], ['download', 'download'], ['newversion', 'newVersion'], ['editdetails', 'editDetails']]) {
			if (d[attr]) { S.menu = false; const t = byKey(d[attr]); if (t) { post({ type, templateId: t.id, version: t.version }); } render(); return; }
		}
		if (d.copy) { S.menu = false; post({ type: 'copy', text: d.copy }); render(); return; }
		if (d.fetch && !el.disabled) {
			const at = d.fetch.lastIndexOf('@');
			if (at > 0) {
				S.fetching = d.fetch;
				post({ type: 'downloadOnline', templateId: d.fetch.slice(0, at), version: d.fetch.slice(at + 1) });
				render();
			}
			return;
		}
		if (d.openfolder) { post({ type: 'openFolder' }); return; }
		if (d.remove) { S.menu = false; const t = byKey(d.remove); if (t) { post({ type: 'remove', templateId: t.id, version: t.version }); } render(); return; }
		if (d.openfile) { const t = byKey(S.key); if (t) { post({ type: 'openFile', templateId: t.id, version: t.version, fileName: d.openfile }); } return; }
		if (d.chip) { S.provider = d.chip; render(); return; }
		if (d.level) { S.level = d.level; render(); $('[data-level="' + d.level + '"]')?.focus(); return; }
		if (d.layout) { S.layout = d.layout; render(); return; }
		if (d.clear !== undefined) { S.q = ''; S.provider = 'all'; S.level = 'all'; FACETS.forEach(([k]) => S.facets[k].clear()); S.drawer = false; render(); return; }
		if (d.drawer !== undefined) { S.drawer = !S.drawer; render(); return; }
		if (d.dtab) { S.detailTab = d.dtab; render(); const tab = $('#dt-' + d.dtab); if (tab) { tab.focus(); } return; }
		if (d.tf) { S.tfFile = d.tf; render(); return; }
		if (d.menu !== undefined) { e.stopPropagation(); S.menu = !S.menu; render(); return; }
		if (d.wstep && S.wizard && !el.disabled) {
			const W = S.wizard;
			const delta = Number(d.wstep);
			W.failure = undefined;
			if (W.step === 3 && delta === 1 && Object.values(W.values).some(value => value.trim())) {
				const template = byKey(W.key);
				W.validationPending = true;
				post({ type: 'validate', templateId: template.id, version: template.version, values: W.values });
			} else {
				W.step = clamp(W.step + delta, 1, 4);
			}
			refreshModal();
			$('#modal-root [data-wstep="1"]:not([disabled]), #modal-root [data-wcreate]:not([disabled])')?.focus();
			return;
		}
		if (d.wcreate !== undefined && S.wizard && !el.disabled) {
			const W = S.wizard;
			W.failure = undefined;
			createDraft(W.key, W.name.trim(), W.values);
		}
	});
	document.addEventListener('input', e => {
		const t = e.target;
		if (t.id === 'q') { S.q = t.value; render(); return; }
		if (t.id === 'w-name' && S.wizard) {
			const was = nameProblem(S.wizard.name);
			S.wizard.name = t.value;
			if (was !== nameProblem(S.wizard.name)) { refreshModal('w-name'); }
			return;
		}
		const form = S.wizard || (S.add && S.add.stage === 'values' ? S.add : undefined);
		if (t.dataset && t.dataset.param && form) {
			form.values[t.dataset.param] = t.value;
			if (form.errors[t.dataset.param]) { delete form.errors[t.dataset.param]; }
		}
	});
	document.addEventListener('change', e => {
		const t = e.target;
		if (t.id === 'sort') { S.sort = t.value; render(); return; }
		if (t.dataset && t.dataset.facet) { const set = S.facets[t.dataset.facet]; if (t.checked) { set.add(t.value); } else { set.delete(t.value); } const id = t.id; render(); const again = document.getElementById(id); if (again) { again.focus(); } return; }
		const form = S.wizard || (S.add && S.add.stage === 'values' ? S.add : undefined);
		if (t.dataset && t.dataset.param && form) { form.values[t.dataset.param] = t.value; }
	});
	document.addEventListener('keydown', e => {
		const active = document.activeElement;
		const typing = active && /INPUT|TEXTAREA|SELECT/.test(active.tagName);
		if (e.key === 'Escape') {
			if (modalOpen()) {
				if (S.confirmClose) { S.confirmClose = false; refreshModal(); }
				else { requestCloseModal(); }
			}
			else if (S.drawer) { S.drawer = false; render(); }
			else if (S.menu) { S.menu = false; render(); }
			return;
		}
		if (e.key === '/' && !typing && !modalOpen()) {
			e.preventDefault();
			if (S.route !== 'library') { go('library'); }
			const q = $('#q'); if (q) { q.focus(); }
			return;
		}
		const row = e.target.closest && e.target.closest('tr[data-open]');
		if (row && row === e.target && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go('details', row.dataset.open); return; }
		const card = e.target.classList && e.target.classList.contains('card-title') ? e.target.closest('.card') : null;
		if (card && /^Arrow(Right|Left|Down|Up)$/.test(e.key)) {
			// Roving focus across the grid: arrows move between card titles.
			const grid = card.closest('.grid');
			const cards = [...grid.querySelectorAll('.card')];
			const i = cards.indexOf(card);
			const cols = Math.max(1, Math.round(grid.clientWidth / card.offsetWidth));
			const next = cards[i + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? cols : -cols)];
			if (next) { e.preventDefault(); next.querySelector('.card-title').focus(); }
			return;
		}
		const dt = e.target.closest && e.target.closest('[data-dtab]');
		if (dt && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
			e.preventDefault();
			const tabs = tabsFor(byKey(S.key));
			const i = tabs.findIndex(x => x[0] === dt.dataset.dtab);
			const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
			S.detailTab = n; render(); const tab = $('#dt-' + n); if (tab) { tab.focus(); }
			return;
		}
		if (e.key === 'Tab' && modalOpen()) {
			const f = [...document.querySelectorAll('#modal-root .modal button:not([disabled]), #modal-root .modal input:not([disabled]), #modal-root .modal select, #modal-root .modal textarea')];
			if (!f.length) { return; }
			const first = f[0], last = f[f.length - 1];
			if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
			else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
		}
	});
	const dropZone = $('#template-drop');
	const templateDragType = 'application/x-cloudforge-template';
	document.addEventListener('dragstart', event => {
		const card = event.target.closest?.('[data-template-drag]');
		if (!card || !event.dataTransfer || !canCreate()) { return; }
		event.dataTransfer.setData(templateDragType, card.dataset.templateDrag);
		event.dataTransfer.effectAllowed = 'copy';
		dropZone.hidden = false;
	});
	dropZone.addEventListener('dragover', event => {
		if (!event.dataTransfer?.types.includes(templateDragType)) { return; }
		event.preventDefault();
		event.dataTransfer.dropEffect = 'copy';
	});
	dropZone.addEventListener('drop', event => {
		event.preventDefault();
		dropZone.hidden = true;
		const key = event.dataTransfer?.getData(templateDragType);
		if (key) { createDraft(key); }
	});
	document.addEventListener('dragend', () => { dropZone.hidden = true; });

	let drag = null;
	/* Pointing at a resource lights up its lines (dotted, accent) and dims the rest. */
	let hotNode = null;
	function lightLines(node) {
		if (node === hotNode) { return; }
		if (hotNode) {
			const svg = hotNode.closest('svg');
			if (svg) {
				svg.classList.remove('hovering');
				svg.querySelectorAll('.edge.hot').forEach(edge => { edge.classList.remove('hot'); edge.setAttribute('marker-end', edge.getAttribute('marker-end').replace(/h\)$/, ')')); });
			}
		}
		hotNode = node;
		if (!node) { return; }
		const svg = node.closest('svg'), nid = node.dataset.node;
		svg.classList.add('hovering');
		svg.querySelectorAll('.edge').forEach(edge => {
			if (edge.dataset.a === nid || edge.dataset.b === nid) { edge.classList.add('hot'); edge.setAttribute('marker-end', edge.getAttribute('marker-end').replace(/\)$/, 'h)')); }
		});
	}
	document.addEventListener('pointerover', e => {
		if (drag && drag.moved) { return; }
		const node = e.target.closest && e.target.closest('.dg:not(.thumb) [data-node]');
		lightLines(node || null);
	});
	document.addEventListener('pointerdown', e => {
		const area = e.target.closest && e.target.closest('[data-pan]');
		if (!area || e.button !== 0) { return; }
		const svg = area.querySelector('svg');
		drag = { area, svg, x: e.clientX, y: e.clientY, vb: svg.getAttribute('viewBox').split(/\s+/).map(Number), moved: false };
	});
	document.addEventListener('pointermove', e => {
		if (!drag) { return; }
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
		if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; drag.area.classList.add('dragging'); }
		if (!drag.moved) { return; }
		const r = drag.area.getBoundingClientRect(), k = Math.max(drag.vb[2] / r.width, drag.vb[3] / r.height);
		setVB(drag.svg, [drag.vb[0] - dx * k, drag.vb[1] - dy * k, drag.vb[2], drag.vb[3]]);
	});
	document.addEventListener('pointerup', () => {
		if (!drag) { return; }
		drag.area.classList.remove('dragging'); dragMoved = drag.moved; drag = null;
		setTimeout(() => { dragMoved = false; }, 0);
	});
	document.addEventListener('wheel', e => {
		const area = e.target.closest && e.target.closest('[data-pan]');
		if (!area) { return; }
		e.preventDefault();
		const r = area.getBoundingClientRect();
		zoomSvg(area.querySelector('svg'), e.deltaY > 0 ? 1.12 : 1 / 1.12, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
	}, { passive: false });

	render();
	post({ type: 'ready' });
})();
