/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Side-by-side interactive Scenario Walkthrough companion for Learning Studio.
// Enforces spoiler-gating: "After (Solution Lab)" and option verdicts remain locked/hidden until
// the learner answers or explicitly clicks "Reveal Answer". Pure HTML renderer; escaped strictly.

import { escapeHtml } from '../agent/agentModel.ts';
import type { ScenarioPackage } from './scenarioBuilder.ts';

export interface WalkthroughViewState {
	readonly scenario: ScenarioPackage;
	readonly activeState: 'before' | 'after';
	/** True once the learner answered the question or explicitly clicked Reveal Answer. */
	readonly revealed: boolean;
}

function addressPill(address: string): string {
	return `<button type="button" class="chip addr-pill" data-action="scenarioFocus" data-value="${escapeHtml(address)}" title="Focus ${escapeHtml(address)} on canvas">${escapeHtml(address)}</button>`;
}

/** Renders the interactive Scenario Walkthrough pane displayed beside the live Studio Canvas. */
export function renderScenarioWalkthrough(view: WalkthroughViewState): string {
	const { scenario, revealed } = view;
	const activeState: 'before' | 'after' = revealed ? view.activeState : 'before';
	const { walkthrough } = scenario;

	const stateToggle = `<div class="scenario-switcher" role="group" aria-label="Scenario state">
		<button type="button" class="${activeState === 'before' ? 'primary' : 'plain'}" data-action="scenarioState" data-value="before" aria-pressed="${activeState === 'before'}">Before (Clue Map)</button>
		${scenario.afterFiles?.length
			? revealed
				? `<button type="button" class="${activeState === 'after' ? 'primary' : 'plain'}" data-action="scenarioState" data-value="after" aria-pressed="${activeState === 'after'}">After (Solution Lab)</button>`
				: `<button type="button" class="plain" disabled title="Answer the question or click Reveal Answer to unlock the Solution Lab">After (Locked until revealed)</button>`
			: ''}
		${!revealed ? '<button type="button" class="plain" data-action="scenarioReveal">Reveal Answer</button>' : ''}
	</div>`;

	const visibleNotes = scenario.annotations.filter(a => a.visibleIn === 'both' || a.visibleIn === activeState);
	const cluesHtml = visibleNotes.length
		? `<section class="scenario-section">
			<h3>${activeState === 'before' ? 'Resource Clues (No Spoilers)' : 'Under the Hood Annotations'}</h3>
			<div class="clue-cards">${visibleNotes.map(note => `<article class="clue-card tone-${escapeHtml(note.tone)}">
				<div class="clue-head"><strong>${escapeHtml(note.title)}</strong>${note.targetAddress ? addressPill(note.targetAddress) : ''}</div>
				<p>${escapeHtml(note.body)}</p>
			</article>`).join('')}</div>
		</section>`
		: '';

	const stepsHtml = walkthrough.mechanismSteps.length
		? `<section class="scenario-section">
			<h3>What Happens Under the Hood</h3>
			<ol class="mech-steps">${walkthrough.mechanismSteps.map(step => `<li>
				<strong>${escapeHtml(step.title)}</strong>
				<p>${escapeHtml(step.detail)}</p>
				${step.highlightAddresses.length ? `<div class="chips">${step.highlightAddresses.map(addressPill).join('')}</div>` : ''}
			</li>`).join('')}</ol>
		</section>`
		: '';

	const optionsHtml = revealed && walkthrough.options.length
		? `<section class="scenario-section">
			<h3>Why Each Option Works or Fails</h3>
			<div class="option-cards">${walkthrough.options.map(opt => `<article class="opt-card ${opt.verdict === 'correct' ? 'ok' : 'no'}">
				<div class="clue-head">
					<strong>${escapeHtml(opt.label)}</strong>
					<span class="tag ${opt.verdict === 'correct' ? 'ok' : 'warn'}">${opt.verdict === 'correct' ? 'Works' : 'Does not work'}</span>
				</div>
				<p>${escapeHtml(opt.underTheHood)}</p>
				${opt.highlightAddresses.length ? `<div class="chips">${opt.highlightAddresses.map(addressPill).join('')}</div>` : ''}
			</article>`).join('')}</div>
		</section>`
		: walkthrough.options.length
			? '<section class="scenario-section"><p class="muted">Option verdicts stay hidden while you explore the Clue Map. Click <strong>Reveal Answer</strong> when ready.</p></section>'
			: '';

	const assumptionsHtml = walkthrough.madeUpAssumptions.length
		? `<section class="scenario-section assumptions">
			<h4>Assumptions filled in for this sandbox</h4>
			<ul>${walkthrough.madeUpAssumptions.map(a => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
		</section>`
		: '';

	const commandsHtml = revealed && walkthrough.verifyCommands.length
		? `<section class="scenario-section">
			<h4>Verify in a real cloud CLI</h4>
			${walkthrough.verifyCommands.map(cmd => `<pre class="cli-cmd"><code>${escapeHtml(cmd)}</code></pre>`).join('')}
		</section>`
		: '';

	return `<div class="scenario-walkthrough" data-scenario-id="${escapeHtml(scenario.id)}">
		<header class="scenario-header">
			<div>
				<span class="tag">${escapeHtml(scenario.provider)}</span>
				<h2>${escapeHtml(walkthrough.conceptTitle || scenario.title)}</h2>
				${walkthrough.clueSummary ? `<p class="muted">${escapeHtml(walkthrough.clueSummary)}</p>` : ''}
			</div>
			<div class="actions">
				<button type="button" class="primary" data-action="scenarioOpenCanvas">Open Sandbox Canvas</button>
				<button type="button" class="plain" data-action="scenarioOpenCode" title="Open the isolated sandbox Terraform HCL file beside Learning Studio">View HCL</button>
				<button type="button" class="plain" data-action="scenarioClose" title="Hide scenario walkthrough">Close</button>
			</div>
		</header>
		${stateToggle}
		${cluesHtml}
		${stepsHtml}
		${optionsHtml}
		${assumptionsHtml}
		${commandsHtml}
	</div>`;
}
