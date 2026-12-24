/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowUpRight, Braces, Plus, SlidersHorizontal, Trash2, Variable } from 'lucide-react';
import type { Architecture, Resource } from './model.ts';
import { terraformIdentifier } from './resourceHierarchy.ts';
import { variableUses, type VariableDefinition, type VariableValue } from './variables.ts';
import { evaluateCidrExpression } from './networkAddressing.ts';
import { describeExpression, expressionParts, expressionPreview, replaceReference, sameTypeResources, variableCurrentValue } from './terraformExpression.ts';
import { editableNameSuffix, formatStructuredExpression, parseStructuredExpression, validateStructuredExpression, type StructuredExpression, type TemplateSegment } from './structuredExpression.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { resourceTitle } from './resourceNaming.ts';

/** A resource's name, with its Terraform name when the two differ (two subnets both named "endpoints"). */
function choiceLabel(resource: Resource, architecture: Pick<Architecture, 'variables'> | undefined): string {
	const label = resourceTitle(resource, architecture); const identifier = terraformIdentifier(resource);
	return label === identifier ? label : label + ' (' + identifier + ')';
}

function resourceOptionKey(resource: Resource): string {
	return `${resourceDefinition(resource).type}.${terraformIdentifier(resource)}`;
}

export interface ConfiguredValueProps {
	readonly expression: string;
	readonly isName?: boolean;
	readonly architecture?: Pick<Architecture, 'resources' | 'variables'>;
	readonly onRevealResource?: (id: string) => void;
	/** Writes a new expression for the field (another resource of the same type, or structured builder Apply). */
	readonly onChange?: (expression: string) => void;
	readonly onSaveVariable?: (variable: VariableDefinition) => void;
	readonly onManageVariables?: () => void;
}

function NameSuffix({ suffix, onChange }: { suffix: NonNullable<ReturnType<typeof editableNameSuffix>>; onChange: (expression: string) => void }) {
	const [draft, setDraft] = useState<string>();
	const hintId = useId();
	return <div className="expression-name-suffix">
		<p id={hintId}>Terraform prefix <code>{suffix.prefix}</code></p>
		<label>Name suffix<input spellCheck={false} aria-describedby={hintId} value={draft ?? suffix.value}
			onChange={event => setDraft(event.target.value)}
			onBlur={() => {
				if (draft !== undefined && draft !== suffix.value) { onChange(suffix.replace(draft)); }
			}}
			onKeyDown={event => {
				if (event.nativeEvent.isComposing) { return; }
				if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined); }
				if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
			}} /></label>
	</div>;
}

/**
 * What a Terraform-configured field does, in the form's own terms: the resources it uses (open one,
 * or use another of the same type), the variables it reads (edit their values here), and an opt-in
 * bounded structured expression builder for supported reference and string-template constructs.
 */
export function ConfiguredValue({ expression, isName, architecture, onRevealResource, onChange, onSaveVariable, onManageVariables }: ConfiguredValueProps) {
	const parsed = useMemo(() => parseStructuredExpression(expression), [expression]);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState<StructuredExpression>(parsed);
	const architectureResources = architecture?.resources;
	const architectureVariables = architecture?.variables;
	const variables = useMemo(() => [...(architectureVariables ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [architectureVariables]);
	const resources = useMemo(() => (architectureResources ?? []).filter(item => item.kind !== 'module').sort((a, b) => choiceLabel(a, architecture).localeCompare(choiceLabel(b, architecture)) || resourceOptionKey(a).localeCompare(resourceOptionKey(b))), [architectureResources]);

	useEffect(() => {
		setDraft(parseStructuredExpression(expression));
		setEditing(false);
	}, [expression]);

	if (!architecture) { return null; }
	const parts = expressionParts(expression, architecture);
	// cidrsubnet(var.address_space, 4, 1) has a known value before plan too: 10.10.16.0/20.
	const preview = expressionPreview(expression, architecture.variables) ?? evaluateCidrExpression(expression, architecture.variables);
	const uses = variableUses(architecture as Architecture);
	const suffix = isName && onChange ? editableNameSuffix(expression, parsed) : undefined;
	const defaultVarName = variables[0]?.name ?? 'prefix';
	const defaultResource = resources[0];
	const defaultResourceType = defaultResource ? resourceDefinition(defaultResource).type : 'azurerm_resource_group';
	const defaultResourceName = defaultResource ? terraformIdentifier(defaultResource) : 'main';

	const editVariable = (variable: VariableDefinition, value: VariableValue) => {
		onSaveVariable?.(variable.value !== undefined ? { ...variable, value } : { ...variable, defaultValue: value });
	};

	const switchMode = (nextKind: 'varRef' | 'resourceAttrRef' | 'stringTemplate') => {
		if (draft.kind === nextKind) { return; }
		if (nextKind === 'varRef') {
			const existingVar = draft.kind === 'stringTemplate' ? draft.segments.find((s): s is Extract<TemplateSegment, { kind: 'var' }> => s.kind === 'var')?.name : undefined;
			setDraft({ kind: 'varRef', name: existingVar ?? defaultVarName });
			return;
		}
		if (nextKind === 'resourceAttrRef') {
			const existingAttr = draft.kind === 'stringTemplate' ? draft.segments.find((s): s is Extract<TemplateSegment, { kind: 'resourceAttr' }> => s.kind === 'resourceAttr') : undefined;
			setDraft({
				kind: 'resourceAttrRef',
				resourceType: existingAttr?.resourceType ?? defaultResourceType,
				resourceName: existingAttr?.resourceName ?? defaultResourceName,
				attribute: existingAttr?.attribute ?? 'name',
			});
			return;
		}
		const seed: TemplateSegment[] = draft.kind === 'varRef'
			? [{ kind: 'var', name: draft.name }, { kind: 'text', value: '-' }]
			: draft.kind === 'resourceAttrRef'
				? [{ kind: 'resourceAttr', resourceType: draft.resourceType, resourceName: draft.resourceName, attribute: draft.attribute }, { kind: 'text', value: '-' }]
				: [{ kind: 'var', name: defaultVarName }, { kind: 'text', value: '-' }];
		setDraft({ kind: 'stringTemplate', segments: seed });
	};

	const updateSegment = (index: number, next: TemplateSegment) => {
		if (draft.kind !== 'stringTemplate') { return; }
		setDraft({ kind: 'stringTemplate', segments: draft.segments.map((item, i) => i === index ? next : item) });
	};

	const removeSegment = (index: number) => {
		if (draft.kind !== 'stringTemplate') { return; }
		setDraft({ kind: 'stringTemplate', segments: draft.segments.filter((_, i) => i !== index) });
	};

	const addSegment = (segment: TemplateSegment) => {
		if (draft.kind !== 'stringTemplate') { return; }
		setDraft({ kind: 'stringTemplate', segments: [...draft.segments, segment] });
	};

	const draftError = editing ? validateStructuredExpression(draft) : undefined;
	const draftFormatted = editing && !draftError ? formatStructuredExpression(draft) : undefined;
	const draftPreview = draftFormatted ? expressionPreview(draftFormatted, architecture.variables) : undefined;
	// One plain-language helper per builder mode, in the low-code "formula" style: what it reads, when it changes.
	const modeHelp = {
		varRef: 'A value owned by Variables — change it once, every field using it follows.',
		resourceAttrRef: 'A live attribute of another resource, so this field follows when that resource changes.',
		stringTemplate: 'Text joined from literal pieces and values, e.g. "${var.prefix}-vnet".',
	} as const;
	const builderToggle = onChange && parsed.kind !== 'unsupported' ? <button
		type="button"
		className="quiet-button expression-builder-toggle"
		aria-expanded={editing}
		onClick={() => {
			if (!editing) { setDraft(parsed); }
			setEditing(value => !value);
		}}
	>
		<SlidersHorizontal size={13} aria-hidden="true" />
		<span>{editing ? 'Hide expression builder' : 'Edit expression'}</span>
	</button> : null;

	const dependencies = parts.length > 0 && <ul className="configured-parts" aria-label="What this value uses">
			{parts.map(part => {
				if (part.kind === 'resource') {
					const target = part.resource;
					const addressOf = (resource: Resource) => (part.data ? 'data.' : '') + resourceIdentity(resource);
					const alternatives = target ? sameTypeResources(architecture, target, target).sort((a, b) => choiceLabel(a, architecture).localeCompare(choiceLabel(b, architecture))) : [];
					const canReplace = alternatives.length > 0 && replaceReference(expression, part.address, addressOf(alternatives[0])) !== expression;
					return <li key={'r:' + part.address} className="configured-part">
						<div className="configured-part-main">
							{target ? <img src={'./assets/' + resourceDefinition(target).icon} alt="" /> : <Braces size={14} aria-hidden="true" />}
							<span className="configured-part-name" title={part.address + (part.attribute ? '.' + part.attribute : '')}><strong>{target ? resourceTitle(target, architecture) : part.address}</strong>{part.attribute && <small>.{part.attribute}</small>}</span>
							{target ? <>
								{onRevealResource && <button type="button" className="quiet-button" title={'Open ' + part.address + ' in the form'} onClick={() => onRevealResource(target.id)}>Open<ArrowUpRight size={12} aria-hidden="true" /></button>}
							</> : <small className="configured-missing">Not on the canvas</small>}
						</div>
						{target && onChange && canReplace && <label className="configured-part-alternative">
							<span>Use another {resourceDefinition(target).label}</span>
							<select aria-label={'Use another ' + resourceDefinition(target).label} onChange={event => {
								const next = alternatives.find(item => item.id === event.target.value);
								if (next) { onChange(replaceReference(expression, part.address, addressOf(next))); }
							}}><option value="">Choose a resource…</option>{alternatives.map(item => <option key={item.id} value={item.id}>{choiceLabel(item, architecture)}</option>)}</select>
						</label>}
					</li>;
				}
				if (part.kind === 'variable') {
					const variable = part.variable;
					const current = variable ? variableCurrentValue(variable) : undefined;
					// A variable other resources also use is not edited from one field: typing a subnet range
					// here used to change every subnet carved from it. Its value is shown; Variables edits it.
					const sharedWith = [...(uses.get(part.name) ?? [])].map(id => architecture.resources.find(item => item.id === id)).filter((item): item is Resource => !!item);
					const shared = sharedWith.length > 1;
					const scalar = variable && !variable.sensitive && !shared && (variable.type === 'string' || variable.type === 'number' || variable.type === 'bool' || variable.type === 'any' && (typeof current === 'string' || typeof current === 'number'));
					return <li key={'v:' + part.name} className="configured-part is-variable">
						<Variable size={14} aria-hidden="true" />
						<span className="configured-part-name"><strong>var.{part.name}</strong>{variable && <small>{shared ? 'shared by ' + sharedWith.length + ' resources' : scalar && onSaveVariable ? 'Studio preview' : variable.value !== undefined ? 'value' : 'default'}</small>}</span>
						{!variable ? <small className="configured-missing">Not declared in variables</small>
							: variable.sensitive ? <small>Sensitive value</small>
							: shared ? <code className="configured-json" title={'Used by ' + sharedWith.map(item => choiceLabel(item, architecture)).join(', ') + '. Change it in Variables, or use Set value in form instead to give this field its own value.'}>{current === undefined ? 'Required input' : typeof current === 'string' ? current : JSON.stringify(current)}</code>
							: scalar && onSaveVariable ? variable.type === 'bool'
								? <select aria-label={'Value of variable ' + part.name} value={current === undefined ? '' : String(current)} onChange={event => editVariable(variable, event.target.value === 'true')}><option value="" disabled>Not set</option><option value="true">true</option><option value="false">false</option></select>
								: <input aria-label={'Value of variable ' + part.name} value={current === undefined || current === null ? '' : String(current)} inputMode={variable.type === 'number' ? 'decimal' : undefined} placeholder="Required input" spellCheck={false}
									onChange={event => { const text = event.target.value; const number = Number(text); editVariable(variable, variable.type === 'number' && text.trim() !== '' && Number.isFinite(number) ? number : text); }} />
							: <code className="configured-json">{current === undefined ? 'Required input' : JSON.stringify(current)}</code>}
						{onManageVariables && <button type="button" className="quiet-button" title="Open the Variables list" onClick={onManageVariables}>Variables<ArrowUpRight size={12} aria-hidden="true" /></button>}
						{shared && <p className="configured-shared-note">Used by {sharedWith.filter(item => item.name).map(item => choiceLabel(item, architecture)).join(', ')}. Changing var.{part.name} changes all of them. To give only this field its own value, use Set value in form instead.</p>}
					</li>;
				}
				return <li key={'l:' + part.name} className="configured-part is-local"><Braces size={14} aria-hidden="true" /><span className="configured-part-name"><strong>local.{part.name}</strong><small>Defined in a locals block</small></span></li>;
			})}
		</ul>;
	return <div className="configured-value">
		{suffix && onChange ? <><NameSuffix key={expression} suffix={suffix} onChange={onChange} />{builderToggle && <div className="configured-head-actions">{builderToggle}</div>}</> : <div className="configured-head">
			<p className="configured-summary">{describeExpression(expression, parts, architecture)}{preview !== undefined && <span className="configured-preview"> → Value: <strong>{preview || 'Empty text'}</strong></span>}</p>
			{builderToggle}
		</div>}
		{suffix && dependencies ? <details className="expression-dependencies"><summary>Where this value comes from</summary>{dependencies}</details> : dependencies}
		{onChange && parsed.kind !== 'unsupported' && editing && (
					<div className="expression-builder" role="region" aria-label="Structured Terraform expression builder">
						<p className="field-help">An expression calculates a value from inputs or other resources. For example, <code>var.region</code> uses the region set in Variables.</p>
						<div className="expression-builder-modes" role="group" aria-label="Expression form">
							<button type="button" className="quiet-button" title={modeHelp.varRef} aria-pressed={draft.kind === 'varRef'} onClick={() => switchMode('varRef')}>Variable</button>
							<button type="button" className="quiet-button" title={modeHelp.resourceAttrRef} aria-pressed={draft.kind === 'resourceAttrRef'} onClick={() => switchMode('resourceAttrRef')}>Resource attribute</button>
							<button type="button" className="quiet-button" title={modeHelp.stringTemplate} aria-pressed={draft.kind === 'stringTemplate'} onClick={() => switchMode('stringTemplate')}>Text template</button>
						</div>
						{draft.kind !== 'unsupported' && <p className="expression-builder-help">{modeHelp[draft.kind]}</p>}
						{draft.kind === 'varRef' && (
							<div className="expression-builder-row">
								<label>
									<span>Variable</span>
									{variables.length > 0 ? (
										<select aria-label="Variable reference" value={variables.some(v => v.name === draft.name) ? draft.name : ''} onChange={event => { if (event.target.value) { setDraft({ kind: 'varRef', name: event.target.value }); } }}>
											{!variables.some(v => v.name === draft.name) && <option value="">Custom ({draft.name || 'unset'})</option>}
											{variables.map(v => <option key={v.id} value={v.name}>var.{v.name}</option>)}
										</select>
									) : null}
									<input aria-label="Variable name" value={draft.name} spellCheck={false} placeholder="prefix" onChange={event => setDraft({ kind: 'varRef', name: event.target.value.trim() })} />
								</label>
							</div>
						)}
						{draft.kind === 'resourceAttrRef' && (
							<div className="expression-builder-row">
								{resources.length > 0 && (
									<label>
										<span>Resource</span>
										<select
											aria-label="Target resource"
											value={resources.some(r => resourceDefinition(r).type === draft.resourceType && terraformIdentifier(r) === draft.resourceName) ? `${draft.resourceType}.${draft.resourceName}` : ''}
											onChange={event => {
												const picked = resources.find(r => resourceOptionKey(r) === event.target.value);
												if (picked) { setDraft({ ...draft, resourceType: resourceDefinition(picked).type, resourceName: terraformIdentifier(picked) }); }
											}}
										>
											{!resources.some(r => resourceDefinition(r).type === draft.resourceType && terraformIdentifier(r) === draft.resourceName) && (
												<option value="">{draft.resourceType}.{draft.resourceName}</option>
											)}
											{resources.map(r => <option key={r.id} value={resourceOptionKey(r)}>{choiceLabel(r, architecture)} ({resourceDefinition(r).type})</option>)}
										</select>
									</label>
								)}
								<label>
									<span>Attribute</span>
									<input aria-label="Resource attribute name" value={draft.attribute} spellCheck={false} placeholder="id" onChange={event => setDraft({ ...draft, attribute: event.target.value.trim() })} />
								</label>
							</div>
						)}
						{draft.kind === 'stringTemplate' && (
							<div className="expression-builder-segments">
								{draft.segments.map((segment, index) => (
									<div key={index} className="expression-segment-row">
										<div className="expression-segment-head">
											<span className="expression-segment-label">{segment.kind === 'text' ? 'Text' : segment.kind === 'var' ? 'Variable' : segment.kind === 'local' ? 'Local value' : 'Resource attribute'}</span>
											<button type="button" className="quiet-button expression-segment-remove" aria-label={`Remove segment ${index + 1}`} title={`Remove segment ${index + 1}`} onClick={() => removeSegment(index)}><Trash2 size={12} aria-hidden="true" /></button>
										</div>
										<div className="expression-segment-controls">
											{segment.kind === 'text' && (
												<input aria-label={`Text segment ${index + 1}`} value={segment.value} placeholder="Literal text (e.g. -prod)" spellCheck={false} onChange={event => updateSegment(index, { kind: 'text', value: event.target.value })} />
											)}
											{segment.kind === 'var' && (
												<>
													{variables.length > 0 && (
														<select aria-label={`Variable segment ${index + 1}`} value={variables.some(v => v.name === segment.name) ? segment.name : ''} onChange={event => { if (event.target.value) { updateSegment(index, { kind: 'var', name: event.target.value }); } }}>
															{!variables.some(v => v.name === segment.name) && <option value="">var.{segment.name}</option>}
															{variables.map(v => <option key={v.id} value={v.name}>var.{v.name}</option>)}
														</select>
													)}
													<input aria-label={`Variable name ${index + 1}`} value={segment.name} spellCheck={false} placeholder="prefix" onChange={event => updateSegment(index, { kind: 'var', name: event.target.value.trim() })} />
												</>
											)}
											{segment.kind === 'resourceAttr' && (
												<>
													{resources.length > 0 && (
														<select
															aria-label={`Resource segment ${index + 1}`}
															value={resources.some(r => resourceDefinition(r).type === segment.resourceType && terraformIdentifier(r) === segment.resourceName) ? `${segment.resourceType}.${segment.resourceName}` : ''}
															onChange={event => {
																const picked = resources.find(r => resourceOptionKey(r) === event.target.value);
																if (picked) { updateSegment(index, { ...segment, resourceType: resourceDefinition(picked).type, resourceName: terraformIdentifier(picked) }); }
															}}
														>
															{!resources.some(r => resourceDefinition(r).type === segment.resourceType && terraformIdentifier(r) === segment.resourceName) && (
																<option value="">{segment.resourceType}.{segment.resourceName}</option>
															)}
															{resources.map(r => <option key={r.id} value={resourceOptionKey(r)}>{choiceLabel(r, architecture)}</option>)}
														</select>
													)}
													<input aria-label={`Resource attribute ${index + 1}`} value={segment.attribute} spellCheck={false} placeholder="name" onChange={event => updateSegment(index, { ...segment, attribute: event.target.value.trim() })} />
												</>
											)}
											{segment.kind === 'local' && <code>local.{segment.name}</code>}
										</div>
									</div>
								))}
								<div className="expression-builder-add-row">
									<button type="button" className="quiet-button" onClick={() => addSegment({ kind: 'text', value: '-' })}><Plus size={12} aria-hidden="true" />Text</button>
									<button type="button" className="quiet-button" onClick={() => addSegment({ kind: 'var', name: defaultVarName })}><Plus size={12} aria-hidden="true" />Variable</button>
									{defaultResource && <button type="button" className="quiet-button" onClick={() => addSegment({ kind: 'resourceAttr', resourceType: defaultResourceType, resourceName: defaultResourceName, attribute: 'name' })}><Plus size={12} aria-hidden="true" />Resource attr</button>}
								</div>
							</div>
						)}
						{draftError ? (
							<p className="expression-builder-error" role="status">{draftError}</p>
						) : (
							<div className="expression-builder-preview" role="status">
								<span>HCL: <code>{draftFormatted}</code></span>
								{draftPreview !== undefined && <span>Preview: <strong>{draftPreview || 'Empty text'}</strong></span>}
							</div>
						)}
						<div className="expression-builder-actions">
							<button type="button" className="quiet-button" onClick={() => { setDraft(parsed); setEditing(false); }}>Cancel</button>
							<button
								type="button"
								className="primary-button"
								disabled={!!draftError || !draftFormatted || draftFormatted === expression.trim()}
								onClick={() => {
									if (draftFormatted) {
										onChange(draftFormatted);
										setEditing(false);
									}
								}}
							>
								Update expression
							</button>
						</div>
					</div>
		)}
		{parsed.kind === 'unsupported' && (
			<p className="field-help expression-raw-note">Edit this expression in the Terraform pane. Studio keeps the original code.</p>
		)}
	</div>;
}
