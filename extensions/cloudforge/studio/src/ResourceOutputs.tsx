/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch } from 'react';
import { CircleX, LogOut, Plus, TriangleAlert, X } from 'lucide-react';
import type { Action, Architecture, OutputDefinition, Resource } from './model.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { attributeExpression, directAttribute, exportedAttributes, type ExportedAttribute, OUTPUT_NAME, outputExpressionIssue, outputFindings, outputNameFor, outputsFor, outputSourceFile, newOutputFile } from './outputs.ts';
import { fieldLabel } from './fieldLabel.ts';
import { resourceTitle } from './resourceNaming.ts';

const QUICK = 6;

/**
 * Outputs: the values Terraform prints after apply and that other configurations read. Pick an
 * attribute this resource exports and it becomes an `output` block; outputs already in the files
 * that read this resource are listed and edited here too.
 */
export function ResourceOutputs({ resource, architecture, dispatch, liveSchemas, moduleOutputs }: { resource: Resource; architecture: Architecture; dispatch: Dispatch<Action>; liveSchemas?: LiveSchemaMap; moduleOutputs?: readonly { readonly name: string; readonly description?: string; readonly sensitive: boolean }[] }) {
	const [choice, setChoice] = useState('');
	const outputs = outputsFor(architecture, resource);
	const isModule = resource.kind === 'module';
	// A module exports what its own output blocks declare (from Inspect module).
	const attributes: ExportedAttribute[] = isModule ? (moduleOutputs ?? []).map(output => ({ name: output.name, computed: true, sensitive: output.sensitive, ...(output.description ? { description: output.description } : {}) })) : exportedAttributes(resource, liveSchemas);
	const used = new Set(outputs.map(output => directAttribute(output, resource)).filter((name): name is string => !!name));
	const available = attributes.filter(attribute => !used.has(attribute.name));
	const quick = available.slice(0, QUICK);
	const findings = outputFindings(architecture, liveSchemas);
	const label = resourceTitle(resource, architecture);
	const add = (attribute: string) => {
		const exported = attributes.find(item => item.name === attribute.split(/[.[]/)[0]);
		const what = isModule ? 'Output ' + attribute + ' of module ' + label + '.' : undefined;
		const name = outputNameFor(architecture, resource, attribute);
		const taken = new Set((architecture.outputs ?? []).map(output => output.id));
		let id = 'output.' + name;
		for (let index = 2; taken.has(id); index++) { id = 'output.' + name + '#' + index; }
		const words = fieldLabel(attribute);
		dispatch({ type: 'saveOutput', output: { id, name, value: attributeExpression(resource, attribute), description: what ?? words.charAt(0).toUpperCase() + words.slice(1) + ' of ' + label + '.', ...(exported?.sensitive ? { sensitive: true } : {}) } });
		setChoice('');
	};
	const save = (output: OutputDefinition, patch: Partial<OutputDefinition>) => {
		const next: OutputDefinition = { ...output, ...patch };
		if (!next.description?.trim()) { delete next.description; }
		if (!next.sensitive) { delete next.sensitive; }
		dispatch({ type: 'saveOutput', output: next });
	};
	const file = outputs.length ? outputSourceFile(architecture, outputs[0]) : newOutputFile(architecture);
	return (
		<details className="form-section resource-outputs" open={outputs.length > 0 || undefined}>
			<summary>Outputs<span className="schema-type">{outputs.length ? outputs.length + ' output' + (outputs.length === 1 ? '' : 's') : 'Values shown after apply'}</span></summary>
			<div className="form-section-body">
				<p className="field-help">Declared HCL output expressions saved in {file}. These are configuration declarations only — no apply or runtime state read has occurred, and concrete runtime values are unavailable in Studio.</p>
				{outputs.length > 0 && <ul className="outputs-list" aria-label="Outputs that read this resource">
					{outputs.map(output => {
						const mine = findings.filter(finding => finding.outputId === output.id);
						const nameIssue = OUTPUT_NAME.test(output.name) ? undefined : 'Use letters, digits, _ and -.';
						const valueIssue = outputExpressionIssue(output.value);
						return <li key={output.id} className={mine.some(finding => finding.severity === 'error') ? 'has-error' : undefined}>
							<div className="output-head">
								<LogOut size={13} aria-hidden="true" />
								<input className="output-name" aria-label="Output name" value={output.name} spellCheck={false} aria-invalid={!!nameIssue || undefined} onChange={event => save(output, { name: event.target.value })} />
								<label className="output-sensitive" title="Terraform hides the value in plan and apply output"><input type="checkbox" checked={!!output.sensitive} onChange={event => save(output, { sensitive: event.target.checked })} />sensitive</label>
								<button type="button" className="output-remove" aria-label={'Remove output ' + output.name} onClick={() => dispatch({ type: 'deleteOutput', id: output.id })}><X size={13} aria-hidden="true" /></button>
							</div>
							<label className="output-field"><span>value</span><input className="output-value" aria-label={'Value of ' + output.name} value={output.value} spellCheck={false} aria-invalid={!!valueIssue || undefined} onChange={event => save(output, { value: event.target.value })} /></label>
							<label className="output-field"><span>description</span><input aria-label={'Description of ' + output.name} value={output.description ?? ''} placeholder="What this value is for" onChange={event => save(output, { description: event.target.value })} /></label>
							{mine.length > 0 && <ul className="output-findings">{mine.map((finding, index) => <li key={index} className={'is-' + finding.severity}>{finding.severity === 'error' ? <CircleX size={12} aria-hidden="true" /> : <TriangleAlert size={12} aria-hidden="true" />}<span>{finding.message.replace(/^Output [^:]+: /, '')}</span></li>)}</ul>}
						</li>;
					})}
				</ul>}
				{isModule && !attributes.length
					? <p className="field-help">Inspect the module (Module section) to list its outputs, or type one: module.{resource.terraformName ?? resource.name}.NAME.</p>
					: null}
				<div className="outputs-add">
						{quick.length > 0 && <div className="outputs-quick" aria-label="Output an exported attribute">
							{quick.map(attribute => <button key={attribute.name} type="button" className="quiet-button" title={attribute.description} onClick={() => add(attribute.name)}><Plus size={12} aria-hidden="true" />{attribute.name}</button>)}
						</div>}
						<div className="outputs-other">
							<input aria-label="Attribute to output" list={'output-attributes-' + resource.id} value={choice} placeholder={available.length ? 'Another attribute, such as ' + (available.find(item => !quick.includes(item))?.name ?? available[0].name) : 'An attribute name'} spellCheck={false} onChange={event => setChoice(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && /^[A-Za-z_][\w-]*(?:\[\d+\]|\.[A-Za-z_][\w-]*)*$/.test(choice.trim())) { event.preventDefault(); add(choice.trim()); } }} />
							<datalist id={'output-attributes-' + resource.id}>{available.map(attribute => <option key={attribute.name} value={attribute.name}>{attribute.computed ? 'known after apply' : 'argument'}</option>)}</datalist>
							<button type="button" className="quiet-button" disabled={!/^[A-Za-z_][\w-]*(?:\[\d+\]|\.[A-Za-z_][\w-]*)*$/.test(choice.trim())} onClick={() => add(choice.trim())}>Add output</button>
						</div>
						{(resource.meta?.count !== undefined || resource.meta?.forEach !== undefined) && <small className="field-help">This resource repeats, so a new output lists every instance{resource.meta.count !== undefined ? ' ([*])' : ' (a map by key)'}.</small>}
				</div>
			</div>
		</details>
	);
}
