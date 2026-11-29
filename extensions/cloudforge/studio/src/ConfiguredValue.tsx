/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { ArrowUpRight, Braces, Variable } from 'lucide-react';
import type { Architecture, Resource } from './model.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import type { VariableDefinition, VariableValue } from './variables.ts';
import { describeExpression, expressionParts, expressionPreview, replaceReference, sameTypeResources, variableCurrentValue } from './terraformExpression.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceIdentity } from './resourceIdentity.ts';

/** A resource's display name, with its Terraform name when the two differ (two subnets both named "endpoints"). */
function choiceLabel(resource: Resource): string {
	const label = resource.label || resource.name; const identifier = terraformIdentifier(resource);
	return label === identifier ? label : label + ' (' + identifier + ')';
}

export interface ConfiguredValueProps {
	readonly expression: string;
	readonly architecture?: Pick<Architecture, 'resources' | 'variables'>;
	readonly onRevealResource?: (id: string) => void;
	/** Writes a new expression for the field (another resource of the same type). */
	readonly onChange?: (expression: string) => void;
	readonly onSaveVariable?: (variable: VariableDefinition) => void;
	readonly onManageVariables?: () => void;
}

/**
 * What a Terraform-configured field does, in the form's own terms: the resources it uses (open one,
 * or use another of the same type) and the variables it reads (edit their values here).
 */
export function ConfiguredValue({ expression, architecture, onRevealResource, onChange, onSaveVariable, onManageVariables }: ConfiguredValueProps) {
	if (!architecture) { return null; }
	const parts = expressionParts(expression, architecture);
	const preview = expressionPreview(expression, architecture.variables);
	const editVariable = (variable: VariableDefinition, value: VariableValue) => {
		onSaveVariable?.(variable.value !== undefined ? { ...variable, value } : { ...variable, defaultValue: value });
	};
	return <div className="configured-value">
		<p className="configured-summary">{describeExpression(expression, parts)}</p>
		{preview !== undefined && <p className="configured-preview">Value: <strong>{preview || 'Empty text'}</strong></p>}
		{parts.length > 0 && <ul className="configured-parts" aria-label="What this value uses">
			{parts.map(part => {
				if (part.kind === 'resource') {
					const target = part.resource;
					const alternatives = target ? sameTypeResources(architecture, target, target) : [];
					return <li key={'r:' + part.address} className="configured-part">
						{target ? <img src={'./assets/' + resourceDefinition(target).icon} alt="" /> : <Braces size={14} aria-hidden="true" />}
						<span className="configured-part-name" title={part.address + (part.attribute ? '.' + part.attribute : '')}><strong>{target ? target.label || target.name : part.address}</strong>{part.attribute && <small>.{part.attribute}</small>}</span>
						{target ? <>
							{onRevealResource && <button type="button" className="quiet-button" title={'Open ' + part.address + ' in the form'} onClick={() => onRevealResource(target.id)}>Open<ArrowUpRight size={12} aria-hidden="true" /></button>}
							{onChange && alternatives.length > 0 && <select aria-label={'Use another ' + resourceDefinition(target).label} value="" onChange={event => {
								const next = alternatives.find(item => item.id === event.target.value);
								if (next) { onChange(replaceReference(expression, part.address, (part.data ? 'data.' : '') + resourceIdentity(next))); }
							}}><option value="">Use another…</option>{alternatives.map(item => <option key={item.id} value={item.id}>{choiceLabel(item)}</option>)}</select>}
						</> : <small className="configured-missing">Not on the canvas</small>}
					</li>;
				}
				if (part.kind === 'variable') {
					const variable = part.variable;
					const current = variable ? variableCurrentValue(variable) : undefined;
					const scalar = variable && !variable.sensitive && (variable.type === 'string' || variable.type === 'number' || variable.type === 'bool' || variable.type === 'any' && (typeof current === 'string' || typeof current === 'number'));
					return <li key={'v:' + part.name} className="configured-part is-variable">
						<Variable size={14} aria-hidden="true" />
						<span className="configured-part-name"><strong>var.{part.name}</strong>{variable && <small>{variable.value !== undefined ? 'value' : 'default'}</small>}</span>
						{!variable ? <small className="configured-missing">Not declared in variables</small>
							: variable.sensitive ? <small>Sensitive value</small>
							: scalar && onSaveVariable ? variable.type === 'bool'
								? <select aria-label={'Value of variable ' + part.name} value={current === undefined ? '' : String(current)} onChange={event => editVariable(variable, event.target.value === 'true')}><option value="" disabled>Not set</option><option value="true">true</option><option value="false">false</option></select>
								: <input aria-label={'Value of variable ' + part.name} value={current === undefined || current === null ? '' : String(current)} inputMode={variable.type === 'number' ? 'decimal' : undefined} placeholder="Required input" spellCheck={false}
									onChange={event => { const text = event.target.value; const number = Number(text); editVariable(variable, variable.type === 'number' && text.trim() !== '' && Number.isFinite(number) ? number : text); }} />
							: <code className="configured-json">{current === undefined ? 'Required input' : JSON.stringify(current)}</code>}
						{onManageVariables && <button type="button" className="quiet-button" title="Open the Variables list" onClick={onManageVariables}>Variables<ArrowUpRight size={12} aria-hidden="true" /></button>}
					</li>;
				}
				return <li key={'l:' + part.name} className="configured-part is-local"><Braces size={14} aria-hidden="true" /><span className="configured-part-name"><strong>local.{part.name}</strong><small>Defined in a locals block</small></span></li>;
			})}
		</ul>}
	</div>;
}
