/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parsePreparedDeployment, viewForPlan, type DeploymentView } from '../src/deploy/deployment.ts';
import { buildDeploymentCenterHtml } from '../src/deploy/deploymentCenterHtml.ts';
import { parseDeploymentCenterMessage, type DeploymentCenterState } from '../src/deploy/deploymentCenterModel.ts';
import { checkLines, limitDiagnostics, parseCloudLimits, parsePlanNeeds, type CloudLimits } from '../src/deploy/planChecks.ts';

const rules = { files: 2, denied: [{ message: 'azurerm_linux_virtual_machine.vm is in eastus. <b>', file: 'policies/company.rego' }], warned: [{ message: 'Old image.', file: 'policies/own.rego' }] };
const need = { provider: 'azure', region: 'uksouth', size: 'Standard_D2s_v5', count: 3, spot: false } as const;
const family = { region: 'uksouth', name: 'Standard DSv5 Family vCPUs', limit: 10, used: 6, needed: 6, enough: false };

function plan(extra: Record<string, unknown>) {
	const parsed = parsePreparedDeployment({ engine: 'openTofu', engineVersion: '1.11.0', summary: { create: 1 }, resourceChanges: [{ address: 'azurerm_linux_virtual_machine.vm', actionKind: 'create' }], ...extra });
	assert.ok(parsed);
	return parsed;
}

function center(phase: 'idle' | 'planned', reviewed: DeploymentCenterState['reviewed']): string {
	return buildDeploymentCenterHtml({ phase, reviewed, checks: [], history: [], now: 1000 } as unknown as DeploymentCenterState, 'n', 'csp');
}

test('a plan that a company rule stops has nothing to approve and says why', () => {
	const denied = plan({ status: 'denied', deploymentId: 'a'.repeat(32), rules });
	assert.equal(denied.deploymentId, undefined);
	assert.deepEqual(denied.diagnostics.map(({ severity, summary }) => [severity, summary]), [
		['error', 'Company rule: azurerm_linux_virtual_machine.vm is in eastus. <b>'],
		['warning', 'Company rule: Old image.'],
	]);
	const base = { architectureId: 'a', architectureName: 'web', destroy: false, stage: 'planning', targets: [], changes: [], planDiagnostics: [], times: { planStarted: 1 } } as DeploymentView;
	assert.equal(viewForPlan(base, denied, 2).stage, 'planFailed');
	const html = center('idle', { plan: denied, architectureId: 'a', architectureName: 'web', preparedAt: 1 });
	assert.match(html, /Stopped by company rules/);
	assert.match(html, /is in eastus\. &lt;b&gt;/);
	assert.doesNotMatch(html, /data-action="confirm"/);
});

test('a plan shows how it stands with the rules and the quota', () => {
	const ready = plan({ status: 'ready', deploymentId: 'a'.repeat(32), rules: { files: 1, denied: [], warned: [] }, needs: [need] });
	const reviewed = { plan: ready, architectureId: 'a', architectureName: 'web', preparedAt: 1 };
	assert.match(center('planned', reviewed), /Follows the company rules[\s\S]*Checking the quota left/);
	const limits: CloudLimits[] = [{ provider: 'azure', status: 'ok', limits: [{ ...family, used: 2, enough: true }], unavailable: [] }];
	const html = center('planned', { ...reviewed, limits });
	assert.match(html, /Enough Azure quota: 6 vCPUs needed, 8 free in uksouth/);
	assert.doesNotMatch(html, /Checking the quota/);
	assert.match(center('planned', { ...reviewed, plan: plan({ status: 'ready', deploymentId: 'a'.repeat(32) }) }), /No company rules\. <button[^>]*data-action="companyRules"/);
	assert.equal(parseDeploymentCenterMessage({ type: 'companyRules' }), 'companyRules');
});

test('too little quota warns, and an answer that did not come is no problem', () => {
	const short: CloudLimits = { provider: 'azure', status: 'ok', limits: [family], unavailable: [{ region: 'uksouth', size: 'Standard_B2s' }] };
	assert.deepEqual(limitDiagnostics([short]).map(({ severity, summary }) => [severity, summary]), [
		['warning', 'Not enough quota in uksouth: this needs 6 vCPUs (Standard DSv5 Family vCPUs), and 4 of 10 are free.'],
		['warning', 'Standard_B2s is not available to this account in uksouth.'],
	]);
	assert.deepEqual(checkLines(undefined, [need], [short]), [{ tone: 'warn', text: 'Not enough Azure quota' }]);
	const denied: CloudLimits = { provider: 'aws', status: 'denied', limits: [], unavailable: [] };
	assert.deepEqual(limitDiagnostics([denied]), []);
	assert.deepEqual(checkLines(undefined, [need], [denied]), [{ tone: 'warn', text: 'AWS quota not checked: this account may not read it' }]);
	assert.deepEqual(checkLines(undefined, [], undefined), []);
});

test('what the service sends is checked', () => {
	assert.deepEqual(parsePlanNeeds([need, { ...need, provider: 'other' }, { ...need, count: 0 }, 'x']), [need]);
	assert.deepEqual(parseCloudLimits({ provider: 'azure', status: 'ok', limits: [family, { ...family, limit: '10' }], unavailable: [{ size: 'x' }] }), { provider: 'azure', status: 'ok', limits: [family], unavailable: [] });
	assert.equal(parseCloudLimits({ provider: 'other', status: 'ok' }), undefined);
});

test('the settings that come with the ready-made rules are described and used', () => {
	const read = (name: string) => readFileSync(new URL(`../resources/policies/${name}`, import.meta.url), 'utf8');
	const settings = Object.keys(JSON.parse(read('company.json')).company);
	assert.deepEqual(Object.keys(JSON.parse(read('company.schema.json')).properties.company.properties), settings);
	// CrossGuard enforcement controls are evaluated by the Rust policy & remediation engine rather than company.rego.
	const engineControls = new Set(['enforcement', 'enforce_on_build', 'default_tags', 'rule_levels']);
	for (const name of settings) {
		if (engineControls.has(name)) { continue; }
		assert.ok(read('company.rego').includes(`settings.${name}`), name);
	}
});
