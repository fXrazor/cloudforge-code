/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { lazy, Suspense, useState, type Dispatch } from 'react';
import { BookOpen, CircleX, Code2, Network, Pencil, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { Action, Architecture, Resource } from './model.ts';
import { applyPolicy, policyFindings, parameterMismatch, readPolicy, type Json, type PolicyKind } from './policyDocuments.ts';
import { templatesFor, type PolicyTemplate } from './policyTemplates.ts';
import { resourceTitle } from './resourceNaming.ts';

const PolicyEditor = lazy(() => import('./PolicyEditor.tsx').then(module => ({ default: module.PolicyEditor })));

type JsonObject = { [key: string]: Json };
const isObject = (value: Json | undefined): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
const asList = (value: Json | undefined): Json[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const short = (value: Json | undefined) => asList(value).map(item => typeof item === 'string' ? item : JSON.stringify(item));

export interface PolicyDocumentFieldProps {
	readonly resource: Resource;
	readonly attribute: string;
	readonly kind: PolicyKind;
	readonly architecture?: Architecture;
	readonly dispatch: Dispatch<Action>;
	readonly onVisualize?: (title: string, value: Json, attribute: string) => void;
	readonly onConfigureTerraform?: (query?: string) => void;
}

/** A policy argument in the form: what the policy says at a glance, its checks, and the editor. */
export function PolicyDocumentField({ resource, attribute, kind, architecture, dispatch, onVisualize, onConfigureTerraform }: PolicyDocumentFieldProps) {
	const [editing, setEditing] = useState<'builder' | 'json' | 'library'>();
	const read = readPolicy(resource, attribute);
	const value = read.state === 'json' ? read.value : undefined;
	const companion = kind.dialect === 'azure-policy-rule' ? readPolicy(resource, 'parameters') : undefined;
	const findings = value === undefined ? [] : [...policyFindings(kind, value), ...kind.dialect === 'azure-policy-rule' ? parameterMismatch(value, companion?.state === 'json' ? companion.value : undefined) : []].filter(finding => finding.level !== 'info');
	const errors = findings.filter(finding => finding.level === 'error').length;
	const apply = (next: Json | undefined, template?: PolicyTemplate) => dispatch({ type: 'update', id: resource.id, patch: applyPolicy(resource, attribute, next, template) });
	const document = ['aws-iam', 'azure-policy-rule', 'gcp-iam'].includes(kind.dialect);
	const visualize = onVisualize && value !== undefined ? () => onVisualize(kind.label + ' · ' + resourceTitle(resource, architecture), value, attribute) : undefined;
	return (
		<div className="policy-field">
			<div className="policy-field-head">
				<span className="policy-field-name">{attribute}<small>{kind.label}</small></span>
				{value !== undefined && <span className={'policy-badge ' + (errors ? 'is-error' : findings.length ? 'is-warning' : 'is-ok')}>{errors ? <CircleX size={12} /> : findings.length ? <TriangleAlert size={12} /> : <ShieldCheck size={12} />}{errors ? errors + ' error' + (errors === 1 ? '' : 's') : findings.length ? findings.length + ' to review' : 'Checks pass'}</span>}
			</div>
			{read.state === 'empty' && <p className="field-help">Not set. Build one, or start from the library.</p>}
			{read.state === 'invalid' && <p className="schema-field-error">Not valid JSON: {read.error}</p>}
			{read.state === 'expression' && <div className="policy-expression"><code>{read.text.length > 160 ? read.text.slice(0, 160) + '…' : read.text}</code><p className="field-help">Built by a Terraform expression{/data\.aws_iam_policy_document\./.test(read.text) ? ' (an aws_iam_policy_document data source)' : ''}. Edit it in Terraform, or replace it with a policy written here.</p></div>}
			{value !== undefined && <PolicySummary kind={kind} value={value} />}
			{findings.length > 0 && <ul className="policy-findings compact">{findings.slice(0, 3).map((finding, index) => <li key={index} className={'is-' + finding.level}>{finding.level === 'error' ? <CircleX size={12} aria-hidden="true" /> : <TriangleAlert size={12} aria-hidden="true" />}<span>{finding.message}</span></li>)}{findings.length > 3 && <li className="faint">and {findings.length - 3} more in the editor</li>}</ul>}
			<div className="policy-field-actions">
				<button type="button" className="quiet-button" onClick={() => setEditing(read.state === 'invalid' ? 'json' : 'builder')}><Pencil size={13} />{read.state === 'empty' ? (document ? 'Build policy' : 'Add') : read.state === 'expression' ? 'Replace with a policy' : document ? 'Edit policy' : 'Edit'}</button>
				{templatesFor(kind.dialect, kind.role).length > 0 && <button type="button" className="quiet-button" onClick={() => setEditing('library')}><BookOpen size={13} />Library</button>}
				{visualize && <button type="button" className="quiet-button" onClick={visualize} title="Open as a graph in JSON Crack"><Network size={13} />JSON Crack</button>}
				{read.state === 'expression' && onConfigureTerraform && <button type="button" className="quiet-button" onClick={() => onConfigureTerraform(attribute)}><Code2 size={13} />Terraform</button>}
			</div>
			<Suspense fallback={null}>{editing && <PolicyEditor resource={resource} attribute={attribute} kind={kind} architecture={architecture} initial={value} startOn={editing}
				companion={companion?.state === 'json' ? { attribute: 'parameters', value: companion.value } : undefined}
				onApply={apply} onVisualize={onVisualize ? next => onVisualize(kind.label + ' · ' + resourceTitle(resource, architecture), next, attribute) : undefined} onClose={() => setEditing(undefined)} />}</Suspense>
		</div>
	);
}

/** What the policy says, readably: statements, a rule's if/then, parameters or bindings. */
export function PolicySummary({ kind, value }: { kind: PolicyKind; value: Json }) {
	if (kind.dialect === 'aws-iam' && isObject(value)) {
		const statements = asList(value.Statement).filter(isObject);
		return <ol className="policy-summary">{statements.map((statement, index) => {
			const actions = short(statement.Action ?? statement.NotAction);
			const resources = short(statement.Resource ?? statement.NotResource);
			const principal = statement.Principal === '*' ? ['everyone'] : isObject(statement.Principal) ? Object.values(statement.Principal).flatMap(short) : [];
			const conditions = isObject(statement.Condition) ? Object.values(statement.Condition).reduce<number>((sum, keys) => sum + (isObject(keys) ? Object.keys(keys).length : 0), 0) : 0;
			return <li key={index} className={statement.Effect === 'Deny' ? 'is-deny' : 'is-allow'}>
				<span className="policy-effect-pill">{String(statement.Effect ?? 'Allow')}</span>
				{principal.length > 0 && <span><em>who</em> {principal.slice(0, 2).join(', ')}{principal.length > 2 ? ' +' + (principal.length - 2) : ''}</span>}
				<span><em>{statement.NotAction !== undefined ? 'all but' : 'do'}</em> {actions.slice(0, 3).join(', ') || 'no actions'}{actions.length > 3 ? ' +' + (actions.length - 3) : ''}</span>
				{resources.length > 0 && <span><em>{statement.NotResource !== undefined ? 'except on' : 'on'}</em> {resources.slice(0, 2).join(', ')}{resources.length > 2 ? ' +' + (resources.length - 2) : ''}</span>}
				{conditions > 0 && <span><em>when</em> {conditions} condition{conditions === 1 ? '' : 's'}</span>}
			</li>;
		})}</ol>;
	}
	if (kind.dialect === 'azure-policy-rule' && isObject(value)) {
		const then = isObject(value.then) ? value.then : {};
		return <div className="policy-summary policy-rule-summary"><span><em>if</em> {conditionText(value.if)}</span><span><em>then</em> <span className="policy-effect-pill">{String(then.effect ?? '?')}</span></span></div>;
	}
	if ((kind.dialect === 'azure-policy-parameters' || kind.dialect === 'azure-assignment-parameters') && isObject(value)) {
		const entries = Object.entries(value);
		return <ul className="policy-summary policy-params">{entries.map(([name, item]) => <li key={name}><code>{name}</code><small>{kind.dialect === 'azure-policy-parameters' ? (isObject(item) ? String(item.type ?? '') + (item.defaultValue !== undefined ? ' = ' + JSON.stringify(item.defaultValue) : '') : '') : isObject(item) ? JSON.stringify(item.value) : ''}</small></li>)}{!entries.length && <li className="faint">No parameters</li>}</ul>;
	}
	if (kind.dialect === 'gcp-iam' && isObject(value)) {
		return <ul className="policy-summary policy-params">{asList(value.bindings).filter(isObject).map((binding, index) => <li key={index}><code>{String(binding.role ?? '')}</code><small>{short(binding.members).slice(0, 3).join(', ')}{short(binding.members).length > 3 ? ' +' + (short(binding.members).length - 3) : ''}</small></li>)}</ul>;
	}
	const keys = isObject(value) ? Object.keys(value) : [];
	return <p className="field-help policy-summary">{keys.length ? keys.slice(0, 6).join(', ') + (keys.length > 6 ? '…' : '') : Array.isArray(value) ? value.length + ' items' : JSON.stringify(value)}</p>;
}

/** An Azure Policy condition as words: `type equals Microsoft.Web/sites and httpsOnly notEquals true`. */
export function conditionText(condition: Json | undefined, depth = 0): string {
	if (!isObject(condition)) { return '…'; }
	if (condition.not !== undefined) { return 'not (' + conditionText(condition.not, depth + 1) + ')'; }
	for (const [group, word] of [['allOf', ' and '], ['anyOf', ' or ']] as const) {
		if (Array.isArray(condition[group])) {
			const items = (condition[group] as Json[]).map(item => conditionText(item, depth + 1));
			const text = items.join(word);
			return depth > 0 && items.length > 1 ? '(' + text + ')' : text;
		}
	}
	const subject = condition.field ?? condition.value ?? (condition.count !== undefined ? 'count' : '?');
	const operator = Object.keys(condition).find(name => !['field', 'value', 'count'].includes(name));
	const name = typeof subject === 'string' ? subject.replace(/^Microsoft\.[A-Za-z]+\/[A-Za-z]+\//, '') : JSON.stringify(subject);
	return name + ' ' + (operator ?? '') + ' ' + (operator ? JSON.stringify(condition[operator]) : '');
}
