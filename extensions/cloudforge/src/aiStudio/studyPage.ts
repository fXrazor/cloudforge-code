/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The Quiz tab inside the AI Studio page: its frame, its styles and what runs in the page. The list of questions, the
// question and the tutor stand side by side where there is room; the widths can be dragged and are remembered. In a
// narrow side bar the list and the tutor open over the question. The script only collects what was picked and keeps
// the clock; what is right is decided in the service.

export const STUDY_HTML = `<section id="study" role="tabpanel" aria-labelledby="tab-study" hidden>
	<div id="studyBar"></div>
	<div id="studyBody">
		<nav id="studyList" aria-label="Questions"></nav>
		<div class="grip" data-grip="list" role="separator" aria-orientation="vertical" aria-label="Width of the question list" tabindex="0"></div>
		<main id="studyMain" tabindex="-1"></main>
	</div>
</section>
<div class="grip" data-grip="tutor" role="separator" aria-orientation="vertical" aria-label="Width of the tutor" tabindex="0"></div>`;

export const STUDY_CSS = `
.panes { flex: 1; min-height: 0; display: flex; }
.panes > section, .panes > #chat { flex: 1; min-width: 0; }
.tabs .grow { flex: 1; }
#tutorToggle { align-self: center; background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-panel-border, var(--violet)); border-radius: 10px; padding: 1px 10px; font-size: 11px; }
#tutorToggle[aria-pressed=true] { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 18%, transparent); }
#study { display: flex; flex-direction: column; min-height: 0; background: var(--vscode-editor-background); }
#studyBar { flex: none; border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border, transparent)); }
#studyBar:empty { display: none; }
#studyBar .part { display: flex; align-items: center; gap: 8px; padding: 5px 12px; min-height: 34px; }
#studyBar .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#studyBar .grow { flex: 1; }
#studyBar button, #studyBar .muted, #studyBar .tag { white-space: nowrap; flex: none; }
.timer { font-variant-numeric: tabular-nums; font-weight: 600; }
.timer.short { color: var(--vscode-errorForeground); }
#studyBody { flex: 1; min-height: 0; display: flex; position: relative; }
#studyList { flex: none; width: var(--list, 230px); overflow-y: auto; padding: 8px 6px; background: var(--vscode-sideBar-background); }
#studyList:empty, #studyList:empty + .grip { display: none; }
#studyList ol { list-style: none; margin: 6px 0 0; padding: 0; }
#studyList .filter select { width: 100%; }
#studyList .row { width: 100%; display: flex; gap: 8px; align-items: baseline; background: none; color: var(--vscode-foreground); border: 0; border-left: 2px solid transparent; border-radius: 0; padding: 4px 6px; text-align: left; }
#studyList .row:hover { background: var(--vscode-list-hoverBackground) !important; }
#studyList .row[aria-current] { border-left-color: var(--violet); background: var(--vscode-list-inactiveSelectionBackground); }
#studyList .no { min-width: 20px; text-align: right; font-variant-numeric: tabular-nums; color: var(--vscode-descriptionForeground); }
#studyList .text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#studyList .answered .no { color: var(--vscode-foreground); font-weight: 700; }
#studyList .right .no { color: var(--vscode-testing-iconPassed, #3fb950); font-weight: 700; }
#studyList .wrong .no { color: var(--vscode-errorForeground); font-weight: 700; }
#studyList .flag { color: var(--vscode-editorWarning-foreground); }
#studyList .study { padding: 8px 6px 2px; font-size: 11px; }
#studyList[data-show=open] li[data-state]:not([data-state=open]), #studyList[data-show=wrong] li[data-state]:not([data-state=wrong]), #studyList[data-show=flagged] li[data-state]:not([data-flagged]) { display: none; }
#studyMain { flex: 1; min-width: 0; overflow-y: auto; padding: 14px 20px 32px; line-height: 1.5; outline: none; }
#studyMain > .part { max-width: 860px; margin: 0 auto 14px; }
#studyMain h2 { font-size: 17px; margin: 4px 0 6px; line-height: 1.3; }
#studyMain h3 { font-size: 13px; margin: 0 0 6px; }
#studyMain h4 { font-size: 12px; margin: 0 0 4px; font-weight: 600; }
#studyMain section + section { margin-top: 14px; }
#studyMain p { margin: 0 0 8px; }
.grip { flex: none; width: 5px; cursor: col-resize; background: var(--vscode-panel-border, transparent); background-clip: content-box; padding: 0 2px; touch-action: none; }
.grip:hover, .grip:focus-visible, .grip.held { background: var(--violet); background-clip: content-box; outline: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
button.plain { background: transparent; color: var(--vscode-foreground); border-color: var(--vscode-widget-border, var(--vscode-panel-border)); }
button.plain:hover:not(:disabled):not(.chip) { background: var(--vscode-list-hoverBackground); }
button.plain[aria-pressed=true] { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 18%, transparent); }
button.primary { background: var(--violet); color: #fff; }
button.primary:hover:not(:disabled) { background: color-mix(in srgb, var(--violet) 86%, #000); }
button.link { background: none; border: 0; padding: 0; color: var(--vscode-textLink-foreground); text-align: left; }
button.link:hover:not(:disabled):not(.chip) { background: none; text-decoration: underline; }
.tag { font-size: 11px; padding: 1px 7px; border-radius: 9px; border: 1px solid var(--vscode-panel-border, var(--vscode-descriptionForeground)); color: var(--vscode-descriptionForeground); }
.tag.ok { border-color: var(--vscode-testing-iconPassed, #3fb950); color: var(--vscode-testing-iconPassed, #3fb950); }
.tag.warn { border-color: var(--vscode-editorWarning-foreground); color: var(--vscode-editorWarning-foreground); }
.line { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
.line > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.line .field { flex: 1; margin: 0; min-width: 0; }
.pickone { align-items: end; border: 0; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.bank { display: flex; flex-direction: column; gap: 5px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 10px 12px; }
.bank .actions { margin-top: auto; padding-top: 4px; }
.bank strong { overflow-wrap: anywhere; }
meter { width: 90px; height: 7px; vertical-align: middle; }
meter::-webkit-meter-inner-element { display: block; }
meter::-webkit-meter-bar { height: 6px; border: 0; border-radius: 3px; background: color-mix(in srgb, var(--vscode-foreground) 16%, transparent); }
meter::-webkit-meter-optimum-value { background: var(--violet); border-radius: 3px; }
.bank meter { width: 100%; }
#studyMain progress { width: 100%; height: 6px; accent-color: var(--violet); }
.form { max-width: 640px; }
.field { display: flex; flex-direction: column; gap: 3px; margin: 0 0 10px; }
.field > span, .form legend, .sure legend { font-weight: 600; font-size: 12px; }
.field small, .mode small { color: var(--vscode-descriptionForeground); }
.field select, .field input { padding: 4px 6px; flex: none; min-width: 0; max-width: 100%; }
#study input:not([type=radio]):not([type=checkbox]) { font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border, transparent)); border-radius: 3px; }
#study input[type=radio], #study input[type=checkbox] { accent-color: var(--violet); }
#study textarea { min-height: 0; max-height: none; font-family: var(--vscode-editor-font-family); font-size: .95em; }
#study fieldset { border: 0; margin: 0 0 12px; padding: 0; min-width: 0; }
#study legend { padding: 0; margin-bottom: 5px; }
.modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
.modes legend { grid-column: 1 / -1; }
.mode { display: flex; gap: 6px; align-items: flex-start; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 8px; cursor: pointer; }
.mode.on { border-color: var(--violet); }
.mode input { margin: 3px 0 0; flex: none; }
.mode span { display: flex; flex-direction: column; gap: 2px; }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0 12px; }
.domains label, .check { display: block; padding: 2px 0; }
.facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px 16px; margin: 8px 0 14px; }
.facts dt { font-size: 11px; color: var(--vscode-descriptionForeground); }
.facts dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.reviewed { border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 8px 12px; }
.reviewed.skipped { opacity: .6; }
.reviewed header { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; margin-bottom: 4px; }
.reviewed summary { cursor: pointer; }
.origin { font-size: 11px; }
.scenario img { max-width: 100%; border: 1px solid var(--vscode-panel-border, transparent); border-radius: 4px; background: #fff; }
.scenario figure { margin: 0 0 10px; }
.scenario figcaption { font-size: 11px; color: var(--vscode-descriptionForeground); }
.ask { font-size: 1.1em; font-weight: 600; margin-top: 10px; }
.ask p, .option span p { margin: 0; }
.plainoptions { list-style: none; padding: 0; }
.answerbox { border-top: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); padding-top: 12px; }
.answerbox > header { display: flex; gap: 8px; align-items: baseline; }
.options { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.option { display: flex; gap: 9px; align-items: baseline; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 8px 11px; cursor: pointer; }
.option:hover:not(:has(:disabled)) { border-color: var(--violet); background: var(--vscode-list-hoverBackground); }
.option:has(:focus-visible) { outline: 1px solid var(--vscode-focusBorder); }
.option.on { border-color: var(--violet); background: color-mix(in srgb, var(--violet) 10%, transparent); }
.option:has(:disabled) { cursor: default; }
.option input { margin: 0; flex: none; align-self: flex-start; position: relative; top: 3px; }
.option > span:not(.said) { flex: 1; min-width: 0; }
.option small { display: block; color: var(--vscode-descriptionForeground); margin-top: 2px; }
.option.out > span:not(.said) { text-decoration: line-through; opacity: .6; }
.said { font-size: 11px; color: var(--vscode-descriptionForeground); white-space: normal; overflow-wrap: anywhere; }
.option.right, .option.missed, #study tr.right, #study li.right { border-color: var(--vscode-testing-iconPassed, #3fb950); background: color-mix(in srgb, var(--vscode-testing-iconPassed, #3fb950) 10%, transparent); }
.option.wrong, #study tr.wrong, #study li.wrong { border-color: var(--vscode-errorForeground); background: color-mix(in srgb, var(--vscode-errorForeground) 9%, transparent); }
.option.right .said, .option.missed .said { color: var(--vscode-testing-iconPassed, #3fb950); font-weight: 600; }
.pick { text-align: center !important; }
.match, .order ul, .order ol { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.match li, .order li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 6px; padding: 8px 12px; min-width: 0; overflow: hidden; }
.match label { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere; }
.match select { flex: 1 1 200px; max-width: 100%; min-width: 0; }
.match .said { flex: 1 0 100%; margin-top: 2px; font-size: 12px; }
.match li.wrong .said { color: var(--vscode-errorForeground); }
.order { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0 14px; }
.order li > span:first-child { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; }
.order ol { counter-reset: step; }
.order ol li[data-drag]::before { counter-increment: step; content: counter(step) '.'; font-weight: 600; }
.moves { display: flex; gap: 3px; }
.moves button { padding: 0 7px; }
[draggable=true] { cursor: grab; }
.over { outline: 2px dashed var(--violet); outline-offset: 1px; }
.chipsrow { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.drag { border: 1px solid var(--violet); border-radius: 5px; padding: 3px 9px; }
.sure { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: baseline; }
.sure legend { float: left; margin-right: 12px; font-weight: 400; color: var(--vscode-descriptionForeground); }
.hints { border-left: 3px solid var(--violet); padding: 2px 0 2px 12px; }
.hints ol { margin: 0; padding-left: 18px; }
.hints li { margin-bottom: 5px; }
#study .verdict { border-left: 3px solid var(--vscode-descriptionForeground); padding: 2px 0 2px 12px; margin: 0; background: none; }
#study .verdict.right { border-left-color: var(--vscode-testing-iconPassed, #3fb950); }
#study .verdict.wrong { border-left-color: var(--vscode-errorForeground); }
#study blockquote { margin: 8px 0; padding: 6px 12px; background: var(--vscode-textBlockQuote-background, transparent); border-left: 2px solid var(--vscode-textBlockQuote-border, var(--vscode-panel-border)); }
#study blockquote p { margin: 0 0 2px; }
.between { justify-content: space-between; border-top: 1px solid var(--vscode-panel-border, transparent); padding-top: 12px; }
.tutorchips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.page, .tasks, .note { padding: 4px 0; }
.page summary, .tasks summary, .note summary { cursor: pointer; }
.extract { max-height: 260px; overflow-y: auto; font-size: .95em; padding-left: 12px; border-left: 2px solid var(--vscode-panel-border, transparent); }
.tiles { display: flex; flex-wrap: wrap; gap: 8px 26px; margin: 12px 0; }
.tile { display: flex; flex-direction: column; }
.tile strong { font-size: 20px; line-height: 1.2; }
.tile span { font-size: 11px; color: var(--vscode-descriptionForeground); }
.links { padding-left: 18px; }
#study caption { text-align: left; font-weight: 600; padding: 6px 0; }
.listtoggle { display: none; }
#chat .onscreen { display: none; }
.on-study #chat .onscreen { display: block; }
.on-study #chat [data-part=empty], .on-study #chat #guide, .on-study #chat #quiz { display: none; }
@media (min-width: 900px) { .narrowonly { display: none; } .on-study.with-tutor #chat { flex: 0 0 auto; width: var(--tutor, 370px); } }
@media (max-width: 899px) {
	.panes > .grip, #studyBody > .grip { display: none !important; }
	#studyList { position: absolute; inset: 0 auto 0 0; z-index: 3; width: min(300px, 88%); box-shadow: 0 0 14px var(--vscode-widget-shadow, #0006); display: none; }
	.list-open #studyList:not(:empty) { display: block; }
	.listtoggle { display: inline-block; }
	#studyMain { padding: 12px 14px 28px; }
	.on-study.with-tutor #study { display: none; }
}
@media (max-width: 480px) { #studyBar .tag { display: none; } }
`;

/** Runs in the page's own function, after `vscode`, `remember` and `saved`. */
export const STUDY_SCRIPT = `
	const studyBar = document.getElementById('studyBar'), studyList = document.getElementById('studyList'), studyMain = document.getElementById('studyMain');
	const tutorToggle = document.getElementById('tutorToggle');
	const wide = matchMedia('(min-width: 900px)');
	const act = (action, id, fields, answer) => vscode.postMessage({ type: 'action', action, id, fields, answer });
	let study = { tutor: false, examining: false }, tutorWide = !(saved && saved.tutor === false), tutorNarrow = false, showsStudy = false, endsAt, late = false;
	function placeStudy(on) {
		if (on !== undefined) { showsStudy = on; }
		const beside = showsStudy && study.tutor && (wide.matches ? tutorWide : tutorNarrow);
		document.body.classList.toggle('on-study', showsStudy);
		document.body.classList.toggle('with-tutor', beside);
		document.getElementById('chat').hidden = showsStudy ? !beside : tab !== 'chat';
		document.querySelector('[data-grip=tutor]').hidden = !(beside && wide.matches);
		tutorToggle.hidden = !(showsStudy && study.tutor);
		tutorToggle.setAttribute('aria-pressed', String(beside));
		tutorToggle.textContent = beside && !wide.matches ? 'Back to the question' : 'Tutor';
	}
	function openTutor() { if (wide.matches) { tutorWide = true; } else { tutorNarrow = true; } placeStudy(); }
	tutorToggle.addEventListener('click', () => {
		if (wide.matches) { tutorWide = !tutorWide; remember({ tutor: tutorWide }); } else { tutorNarrow = !tutorNarrow; }
		placeStudy();
	});
	wide.addEventListener('change', () => placeStudy());

	// Widths: with the pointer, or with the arrow keys.
	const LIMITS = { list: [150, 420], tutor: [280, 760] };
	const widths = { list: 230, tutor: 370, ...(saved && saved.widths) };
	function setWidth(what, value) {
		widths[what] = Math.round(Math.min(Math.max(value, LIMITS[what][0]), Math.min(LIMITS[what][1], innerWidth * .5)));
		document.body.style.setProperty('--' + what, widths[what] + 'px');
	}
	for (const grip of document.querySelectorAll('.grip')) {
		const what = grip.dataset.grip;
		setWidth(what, Number(widths[what]) || LIMITS[what][0]);
		grip.addEventListener('pointerdown', e => {
			grip.setPointerCapture(e.pointerId);
			grip.classList.add('held');
			const from = e.clientX, was = widths[what];
			const move = e => setWidth(what, was + (what === 'list' ? 1 : -1) * (e.clientX - from));
			grip.addEventListener('pointermove', move);
			grip.addEventListener('lostpointercapture', () => { grip.removeEventListener('pointermove', move); grip.classList.remove('held'); remember({ widths }); }, { once: true });
		});
		grip.addEventListener('keydown', e => {
			const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
			if (step) { e.preventDefault(); setWidth(what, widths[what] + (what === 'list' ? step : -step)); remember({ widths }); }
		});
	}

	// What was filled in.
	function fieldsOf(form) {
		const out = {};
		for (const node of form ? form.querySelectorAll('[data-field]') : []) {
			const name = node.dataset.field;
			if (node.type === 'radio') { if (node.checked) { out[name] = node.value; } }
			else if (node.type !== 'checkbox') { out[name] = node.value; }
			else if ('many' in node.dataset) { out[name] = [...(out[name] || []), ...(node.checked ? [node.value] : [])]; }
			else { out[name] = node.checked; }
		}
		return out;
	}
	function picked() {
		const area = studyMain.querySelector('.answers');
		const sure = studyMain.querySelector('input[name=sure]:checked');
		const out = sure ? { sure: Number(sure.value) } : {};
		const shape = area && area.dataset.shape;
		if (shape === 'options') { out.answer = { type: 'options', ids: [...area.querySelectorAll('input:checked')].map(node => node.value) }; }
		if (shape === 'pairs') { out.answer = { type: 'pairs', pairs: Object.fromEntries([...area.querySelectorAll('select[data-statement], input[data-statement]:checked')].filter(node => node.value).map(node => [node.dataset.statement, node.value])) }; }
		if (shape === 'text') { out.answer = { type: 'text', accepted: [area.querySelector('input').value] }; }
		return out;
	}
	let typing;
	studyMain.addEventListener('change', e => {
		if (e.target.dataset.change) { act(e.target.dataset.change, e.target.value); return; }
		if (e.target.closest('.answerbox')) { clearTimeout(typing); act('studyDraft', undefined, picked()); }
	});
	studyMain.addEventListener('input', e => {
		if (e.target.id === 'a-text') { clearTimeout(typing); typing = setTimeout(() => act('studyDraft', undefined, picked()), 350); }
		if ('find' in e.target.dataset) {
			const words = e.target.value.toLowerCase().split(/\\s+/).filter(word => word);
			for (const row of studyMain.querySelectorAll('[data-row]')) { row.hidden = !words.every(word => row.dataset.words.includes(word)); }
			studyMain.querySelector('[data-nomatch]').hidden = !!studyMain.querySelector('[data-row]:not([hidden])');
		}
	});
	studyMain.addEventListener('keydown', e => {
		if (e.key === 'Enter' && e.target.id === 'a-text' && !e.isComposing) { e.preventDefault(); clearTimeout(typing); act('studySubmit', undefined, picked()); }
	});
	studyList.addEventListener('change', e => { if ('filter' in e.target.dataset) { studyList.dataset.show = e.target.value; } });
	studyBar.addEventListener('click', e => { if (e.target.closest('[data-toggle=list]')) { document.body.classList.toggle('list-open'); } });

	// Dragging is an extra; everything can be done with the lists and buttons too.
	let dragged;
	studyMain.addEventListener('dragstart', e => { const node = e.target.closest('[data-drag]'); if (node) { dragged = node.dataset.drag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragged); } });
	const target = e => dragged && e.target instanceof Element ? e.target.closest('[data-drop], [data-droplist]') : null;
	const clearOver = () => { for (const node of studyMain.querySelectorAll('.over')) { node.classList.remove('over'); } };
	studyMain.addEventListener('dragover', e => { const node = target(e); clearOver(); if (node) { e.preventDefault(); node.classList.add('over'); } });
	studyMain.addEventListener('dragend', () => { dragged = undefined; clearOver(); });
	studyMain.addEventListener('drop', e => {
		const node = target(e);
		clearOver();
		if (!node) { return; }
		e.preventDefault();
		if (node.dataset.drop) {
			const select = node.querySelector('select');
			select.value = dragged;
			act('studyDraft', undefined, picked());
		} else {
			const ids = [...node.querySelectorAll('[data-drag]')].map(item => item.dataset.drag).filter(id => id !== dragged);
			const before = e.target.closest('[data-droplist] [data-drag]');
			ids.splice(before && before.dataset.drag !== dragged ? ids.indexOf(before.dataset.drag) : ids.length, 0, dragged);
			act('studyDraft', undefined, { ...picked(), answer: { type: 'order', ids } });
		}
		dragged = undefined;
	});

	setInterval(() => {
		const clock = studyBar.querySelector('[data-timer]');
		if (endsAt === undefined || !clock) { return; }
		const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
		const two = n => String(n).padStart(2, '0');
		clock.textContent = (left >= 3600 ? Math.floor(left / 3600) + ':' + two(Math.floor(left / 60) % 60) : Math.floor(left / 60)) + ':' + two(left % 60);
		clock.classList.toggle('short', left < 300);
		if (!left && !late) { late = true; act('studyTimeUp'); }
	}, 500);

	const drawBar = pane(() => studyBar), drawList = pane(() => studyList), drawMain = pane(() => studyMain);
	let question;
	function drawStudy(next) {
		study = next;
		endsAt = next.seconds === undefined ? undefined : Date.now() + next.seconds * 1000;
		if (next.seconds !== 0) { late = false; }
		drawBar(next.order.filter(key => key === 'bar'), next.changed);
		drawList(next.order.filter(key => key === 'list'), next.changed);
		const middle = next.order.filter(key => key !== 'bar' && key !== 'list');
		drawMain(middle, next.changed);
		// Another question or screen starts at its top. The same one stays where it was.
		const now = middle.find(key => key !== 'message') || '';
		if (now !== question) {
			const moved = question !== undefined && studyMain.contains(document.activeElement);
			question = now;
			studyMain.scrollTop = 0;
			document.body.classList.remove('list-open');
			const row = studyList.querySelector('[aria-current]');
			if (row) { row.scrollIntoView({ block: 'nearest' }); }
			if (moved || document.activeElement === document.body) { studyMain.focus({ preventScroll: true }); }
		}
		placeStudy();
	}
`;
