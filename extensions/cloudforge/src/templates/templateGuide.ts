/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The deployment guide that comes with a template: what you need first, which values to fill in, how to deploy,
// how to finish and check it, and how to remove it. It is written from the template's own notes, so the library,
// the canvas and the project documents say the same. Pure; unit-tested with `node --test`.

import type { TemplateDetails } from './model.ts';
import type { ParameterField } from './parameters.ts';

export interface TemplateGuide { readonly title: string; readonly service: string; readonly body: string }

export interface GuideTarget {
	/** The architecture the template went into. Without one the guide is shown in the library. */
	readonly architecture?: string;
	/** Names of the parameters the person already gave a value. Their values never appear in the guide. */
	readonly filled?: ReadonlySet<string>;
	/** Terraform addresses that were renamed because the architecture already had them. */
	readonly renamed?: ReadonlyMap<string, string>;
}

const CLOUDS: Readonly<Record<string, string>> = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud', kubernetes: 'your Kubernetes cluster' };
/** Text from a package goes on one line, and cannot start a heading, table cell or page link of its own. */
const line = (value: string) => value.replace(/\s+/g, ' ').replace(/\[\[/g, '[ [').trim();
const cell = (value: string) => line(value).replace(/\|/g, '\\|');
const LONG = 60;

export function templateGuide(details: TemplateDetails, fields: readonly ParameterField[], target: GuideTarget = {}): TemplateGuide | undefined {
	const { summary, learning } = details;
	if (!learning) {
		return undefined;
	}
	const lab = summary.categories.includes('fundamentals'); const { estimate, costNote } = learning;
	const task = (text: string, done = false) => `- [${done ? 'x' : ' '}] ${line(text)}`;
	const section = (title: string, lines: readonly string[]) => lines.length ? `## ${title}\n${lines.join('\n')}` : '';
	const bullets = (items: readonly string[]) => items.map(item => '- ' + line(item));

	const clouds = summary.providers.flatMap(provider => CLOUDS[provider] ?? []);
	const wanted = fields.filter(field => field.skip === 'sensitive' || !field.hasDefault && (field.required || field.skip === 'cloudAccount'));
	const given = (field: ParameterField) => !field.skip && !!target.filled?.has(field.name);
	const rest = fields.filter(field => !wanted.includes(field));
	const value = (field: ParameterField) => task(`**${field.title}** (\`${field.name}\`). ${[field.description, field.help].filter(Boolean).join(' ')}${field.skip === 'sensitive' ? ' Never write it in a file of the project.' : ''}`, given(field));
	const standard = (field: ParameterField) => given(field) ? 'Your own value' : !field.defaultText || field.defaultText === '""' ? 'Empty' : field.defaultText.length > LONG ? 'See the Variables' : '`' + field.defaultText.replace(/`/g, '') + '`';

	const address = (from: string) => target.renamed?.get(from) ?? from;
	const parts = Object.entries(learning.notes).map(([from, note]) => `- ${target.architecture ? `[${address(from)}](#${address(from)})` : `\`${from}\``}: ${line(note)}`);
	const checkedAt = learning.links.flatMap(link => link.checkedAt ?? []).sort().at(-1);
	const links = [...learning.links, ...(details.references ?? []).filter(reference => /^https:\/\//.test(reference.url) && !learning.links.some(link => link.url === reference.url))];

	const body = [
		line(summary.summary) + (estimate ? ` Deploying takes about ${estimate.deployMinutes} ${estimate.deployMinutes === 1 ? 'minute' : 'minutes'} (an estimate).` : ''),
		section('1. What you need first', [...clouds.map(cloud => task(`You are signed in to ${cloud}, with the right account chosen.`)), ...learning.permissions.map(item => task(item)), ...learning.prerequisites.map(item => task(item))]),
		section('2. Fill in the values', [
			...(wanted.length ? wanted.map(value) : ['Every value has a default, so you can plan straight away.']),
			...(rest.length ? ['', 'These already have a value. Change them under Variables where you need to.', '', '| Value | Now | What it is for |', '| --- | --- | --- |', ...rest.map(field => `| ${cell(field.title)} (\`${field.name}\`) | ${cell(standard(field))} | ${cell(field.description ?? '')} |`)] : []),
		]),
		section('3. Deploy', [
			task('Open the architecture and choose **Deploy**. Correct what the checks find.'),
			task('Make a plan and read it. This template only adds resources, so stop if the plan wants to delete or replace one you use.'),
			task('Approve the plan only when it says what you expect. Nothing changes in the cloud before that.'),
		]),
		section(lab ? '4. Try it' : '4. Finish and check', lab ? learning.exercises.map(item => task(`**${item.title}** ${item.detail}`)) : learning.afterDeploy.map(item => task(item))),
		section('Keep it safe', bullets(learning.security)),
		section('Cost', costNote ? [line(costNote.text) + (costNote.pricingUrl ? ` [Check current prices](${costNote.pricingUrl}).` : '')] : []),
		section('Remove it', learning.cleanup ? [line(learning.cleanup)] : []),
		section('What each part does', parts),
		section('Why it is built this way', learning.decisions.map(item => `- **${line(item.title)}.** ${line(item.detail)}`)),
		section('Official pages', [...links.map(link => `- [${line(link.title).replace(/[[\]]/g, '')}](${link.url})`), ...(links.length && checkedAt ? ['', `Checked by CloudForge on ${checkedAt}. The provider's page wins where the two differ.`] : [])]),
	].filter(Boolean).join('\n\n') + '\n';
	const service = target.architecture ?? summary.name;
	return { title: target.architecture && target.architecture !== summary.name && target.renamed ? `Deploy ${summary.name} in ${target.architecture}` : `Deploy ${service}`, service, body };
}
