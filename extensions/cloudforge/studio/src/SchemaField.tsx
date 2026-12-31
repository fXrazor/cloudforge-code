import { useContext, useId, useState, type ReactNode } from 'react';
import { LiteralFields } from './LiteralFields.tsx';
import { ListEntries } from './ListEntries.tsx';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import { fieldIssue } from './formDefinition.ts';
import { CircleHelp, CornerDownRight, TriangleAlert, Variable, X } from 'lucide-react';
import type { FieldImpact } from './fieldImpact.ts';
import { resourceRefBindingIssue, variableBindingIssue, variablePreview, type ListEntry, type ResourceRefBinding, type ResourceRefCandidate, type ResourceRefEntry, type VariableBinding } from './fieldBindings.ts';
import { isSensitiveExpression, isSensitiveProperty, type VariableDefinition } from './variables.ts';
import { VariablePicker } from './VariablePicker.tsx';
import { ResourceReferencePicker } from './ResourceReferencePicker.tsx';
import { ContextPopover } from './ContextPopover.tsx';
import { FieldDescription } from './FieldDescription.tsx';
import { TerraformField, type TerraformFieldValue } from './FieldEditorDialog.tsx';
import { fieldLabel } from './fieldLabel.ts';
import { resourceAddress, type InheritedReference } from './resourceHierarchy.ts';
import { resourceDefinition } from './fixture.ts';
import type { Architecture, Resource } from './model.ts';
import { helpTip } from './fieldHelp.ts';
import { FieldIssueMarker } from './FieldIssueMarker.tsx';
import { InputContext } from './StudioInputs.tsx';
import { resourceTitle } from './resourceNaming.ts';
import { CredentialTools, SealStatus, TypedSecret } from './CredentialTools.tsx';
import type { CredentialField } from './localCredentials.ts';

export type FieldInheritance = { reference?: InheritedReference; available?: InheritedReference; onInherit: (enabled:boolean)=>void; onReveal?: (id:string)=>void };
export type FieldList = { binding?: ResourceRefBinding; candidates: ResourceRefCandidate[]; issue?: string; onChange: (items: ListEntry[] | null) => void };
export type FieldResourceReference = {
	binding?: ResourceRefBinding;
	candidates: ResourceRefCandidate[];
	architecture?: Architecture;
	resource?: Resource;
	onSelect: (refs?: ResourceRefEntry[]) => void;
	onReveal?: (id: string) => void;
};
/**
 * Literal, input, typed resource reference and inherited modes share the same field in both resource editors.
 * The description is never printed under the field: it is in the help icon. Only problems and risks show inline.
 */
export function SchemaField({ name, value, definition, onChange, onUnset, variables = [], binding, onBind, onManageVariables, onCreateSensitiveVariable, inheritance, resourceReference, list, path, impact, terraform, hint, alternatives, docsUrl, resolvedValue, credential, keyName, owner, plainSecret }: {
	name:string; value:string; definition?:AttrDef; onChange:(value:string)=>void; variables?:VariableDefinition[]; binding?:VariableBinding;
	onBind?:(variableId?:string,path?:string[])=>void; onManageVariables?:()=>void; onCreateSensitiveVariable?:(name:string)=>void; inheritance?:FieldInheritance; resourceReference?:FieldResourceReference; path?:string; impact?:FieldImpact;
	terraform?: TerraformFieldValue;
	/** Other ways to fill the field, such as an existing cloud resource. */
	alternatives?: ReactNode;
	docsUrl?: string;
	/** The value a reference or expression comes to, when it is known: "Australia East" for a resource group's location. */
	resolvedValue?: string;
	/** The password or public key CloudForge can make for this field, and what a key would be called. */
	credential?: CredentialField; keyName?: string;
	/** The resource the field belongs to. Text that is not saved yet never moves to the same field of another one. */
	owner?: string;
	/** For a secret: whether its text goes in the file as typed, whether the file holds one that Studio does not show, and how to write it there. */
	plainSecret?: { accepted: boolean; inFile: boolean; onWrite: (value: string) => void };
	onUnset?: () => void; list?: FieldList; hint?: { text: string; suggestion?: string; onUse?: (value: string) => void };
}) {
	const id = useId(); const reference = inheritance?.reference;
	const shape = definition?.literalShape ?? (definition?.type === 'list' ? { kind: 'list' as const, element: { kind: 'string' as const } } : definition?.type === 'map' ? { kind: 'map' as const, element: { kind: 'string' as const } } : undefined);
	const scalarList = !!list && definition?.type === 'list' && (!shape || (shape.kind === 'list' || shape.kind === 'set') && (shape.element?.kind === 'string' || shape.element?.kind === 'number'));
	// A list field that already holds references (several NICs on a VM) opens in the entry editor too, so values and variables can join them.
	const listRefs = scalarList && !list?.binding?.items?.length && list?.binding?.refs.length ? list.binding.refs.map(entry => ({ kind: 'ref' as const, resourceId: entry.resourceId, attribute: entry.attribute })) : undefined;
	const mixed = list?.binding?.items?.length ? list.binding.items : listRefs;
	const refBinding = !mixed && resourceReference?.binding?.refs.length ? resourceReference.binding : undefined;
	const literalEntries = (() => { if (!scalarList) { return undefined; } if (!value.trim()) { return []; } try { const parsed = JSON.parse(value); return Array.isArray(parsed) && parsed.every(item => typeof item === 'string' || typeof item === 'number') ? parsed.map(item => ({ kind: 'value' as const, value: String(item) })) : undefined; } catch { return undefined; } })();
	const entries = mixed ?? literalEntries;
	const sensitive = isSensitiveProperty(definition?.name ?? name, definition?.sensitive) || isSensitiveProperty(name, definition?.sensitive);
	const [typed, setTyped] = useState<{ owner?: string; text: string } | null>(null);
	const sensitiveDraft = typed && typed.owner === owner ? typed.text : null;
	const setSensitiveDraft = (text: string | null) => setTyped(text === null ? null : { owner, text });
	// A secret belongs to one resource, so its variable says which: two databases never share one by accident.
	const suggestedVarName = ((keyName ? keyName + '_' : '') + (path ?? definition?.name ?? name)).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z_]+/, '') || 'secret';
	const sensitiveDisplay = sensitiveDraft ?? (isSensitiveExpression(value) || plainSecret?.accepted ? value : '');
	/** A secret that was typed and has no place yet. */
	const unsettled = sensitive && sensitiveDraft !== null && sensitiveDraft.trim() !== '' && !isSensitiveExpression(sensitiveDraft);
	const typeSecret = (text: string) => {
		const trimmed = text.trim();
		if (!trimmed || isSensitiveExpression(trimmed)) { setSensitiveDraft(null); onChange(trimmed); }
		else if (plainSecret?.accepted) { setSensitiveDraft(null); plainSecret.onWrite(text); }
		else { setSensitiveDraft(text); }
	};
	const createVariable = onCreateSensitiveVariable && (() => { setSensitiveDraft(null); onCreateSensitiveVariable(suggestedVarName); });
	const canReference = !!resourceReference && !!definition && (!!definition.refTypes?.length || !!resourceReference.candidates.length || !!refBinding) && !sensitive && (!definition.refInferred || resourceReference.candidates.length > 0 || !!resourceReference.binding?.refs.length);
	// Heading picker writes refs only; for mixed lists preserve value/variable entries via the list editor's onChange.
	const headingRefSelect = (refs?: ResourceRefEntry[]) => {
		if (list && definition?.type === 'list' && list.binding?.items?.length) {
			const kept = list.binding.items.filter(entry => entry.kind !== 'ref');
			list.onChange([...kept, ...(refs ?? []).map(entry => ({ kind: 'ref' as const, resourceId: entry.resourceId, attribute: entry.attribute }))]);
			return;
		}
		resourceReference?.onSelect(refs);
	};
	const issue = terraform ? undefined : reference
		? undefined
		: mixed ? list?.issue
		: refBinding
			? resourceRefBindingIssue(refBinding, resourceReference?.architecture, resourceReference!.resource!, definition)
			: binding
				? variableBindingIssue(binding,variables,definition)
				: unsettled || plainSecret?.accepted || plainSecret?.inFile && sensitive && !value.trim() ? undefined : fieldIssue(value,definition);
	const variable = variables.find(item=>item.id===binding?.variableId);
	const inputs = useContext(InputContext);
	const secretNote = sensitive && variable ? (inputs?.inventory.stored?.includes(variable.name)
		? 'This secret is kept for your Windows user, outside the project. Open Variables and choose Forget secret to remove it. Git does not include it. A protected package does, if you include saved secrets.'
		: 'No secret is stored for this variable yet. Open Variables and choose Set secret. It stays on this Windows user, and Git does not include it.') : undefined;
	const assigned = !!variable && (!!inputs?.inventory.stored?.includes(variable.name) || !!inputs?.inventory.projectBindings?.includes(variable.name) || !!inputs?.inventory.files?.some(file => !!file.autoLoaded && file.names.includes(variable.name)));
	const isToggle = definition?.type==='bool' && !definition.options?.length && (!value || value==='true' || value==='false');
	const fixed = () => { inheritance?.onInherit(false); onBind?.(undefined); if (!mixed) { resourceReference?.onSelect(undefined); } };
	const props = {id,value,'aria-invalid':!!issue,'aria-required':!!definition?.required,'aria-describedby':id+'-help',onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>onChange(event.target.value)};
	const hintNode = hint && <p className="field-help address-hint">{hint.text}{hint.suggestion && hint.onUse && <> <button type="button" className="quiet-button" onClick={() => hint.onUse?.(hint.suggestion!)}>Use {hint.suggestion}</button></>}</p>;
	return <div className="schema-field" data-field-path={path??name}>
		<div className="schema-field-heading">
			<div className="field-label-help">
			<label id={id+'-label'} htmlFor={binding||reference||refBinding||isToggle?undefined:id} title={name}>{fieldLabel(name)}{definition?.required&&<span className="field-required" aria-hidden="true"> *</span>}</label><FieldIssueMarker path={path??name}/>
			{definition?.writeOnly && <span className="field-meta-badge field-meta-writeonly" title="Write-only (ephemeral): sent on apply and not stored in Terraform state.">write-only</span>}
			{definition?.deprecated && <span className="field-meta-badge field-meta-deprecated" title="Marked deprecated by the provider schema.">deprecated</span>}
			{definition?.optionalComputed && <span className="field-meta-badge field-meta-default" title="Optional with a provider-assigned default when omitted.">provider default</span>}
			{definition && <ContextPopover compact label={'Help for '+fieldLabel(name)} tip={helpTip(definition.description)} icon={<CircleHelp size={13}/>} description="Field type and guidance from the current resource definition."><FieldDescription name={name} definition={definition} docsUrl={docsUrl}/></ContextPopover>}
			</div>
			{onBind && !terraform ? <div className="field-value-mode" role="group" aria-label={name+' value mode'}>
				<button aria-pressed={!binding&&!reference&&!refBinding&&!mixed} onClick={fixed}>Value</button>
				{canReference && <ResourceReferencePicker architecture={resourceReference.architecture} name={name} definition={definition} candidates={resourceReference.candidates} selected={resourceReference.binding?.refs ?? []} onSelect={headingRefSelect} />}
				<VariablePicker onManageVariables={onManageVariables} sensitiveField={isSensitiveProperty(name,definition?.sensitive)} name={name} variables={variables} selectedId={binding?.variableId} selectedPath={binding?.path} definition={definition} onSelect={onBind}/>
			</div>:null}
		</div>
		{terraform ? <TerraformField id={id} labelId={id+'-label'} name={name} definition={definition} terraform={terraform} alternatives={alternatives} docsUrl={docsUrl} resolvedValue={resolvedValue}/> : reference ? <div className="inherited-field" id={id} role="group" aria-labelledby={id+'-label'}>
			<span className="inheritance-label" title={'Inherited from the container · '+reference.expression}><CornerDownRight size={13}/>Inherited</span>
			<button className="inheritance-source" onClick={()=>inheritance?.onReveal?.(reference.source.id)} title={reference.expression}><img src={'./assets/'+resourceDefinition(reference.source).icon} alt=""/><strong>{resourceTitle(reference.source, resourceReference?.architecture ?? { variables })}</strong><span>{resolvedValue ?? reference.attribute}</span></button>
			<button className="inheritance-override" onClick={fixed}>Use own value</button>
		</div> : refBinding ? <div className="resource-ref-field" id={id} role="group" aria-labelledby={id+'-label'} aria-describedby={id+'-help'}>
			<div className="resource-ref-chips">{refBinding.refs.map(entry => {
				const target = resourceReference?.architecture?.resources.find(item => item.id === entry.resourceId);
				const expr = target ? resourceAddress(target) + '.' + entry.attribute : 'Missing resource';
				return <div key={entry.resourceId + ':' + entry.attribute} className="resource-ref-chip">
					{target ? <button className="inheritance-source" onClick={() => resourceReference?.onReveal?.(target.id)} title={expr}><img src={'./assets/' + resourceDefinition(target).icon} alt="" /><strong>{resourceTitle(target, resourceReference?.architecture)}</strong><span>{resolvedValue ?? '.' + entry.attribute}</span></button> : <span className="resource-ref-missing">Missing resource (.{entry.attribute})</span>}
					<button className="resource-ref-remove" aria-label={'Remove reference ' + expr} title={refBinding.refs.length > 1 ? 'Remove' : 'Use own value'} onClick={() => { const next = refBinding.refs.filter(item => !(item.resourceId === entry.resourceId && item.attribute === entry.attribute)); if (next.length) { resourceReference?.onSelect(next); } else { fixed(); } }}><X size={12} /></button>
				</div>;
			})}</div>
		</div> : binding ? <><div className="field-variable-value" id={id} role="group" aria-labelledby={id+'-label'} aria-describedby={id+'-help'}><span className="variable-chip"><Variable size={14}/><span>{variable?(binding?.path?.length?[variable.name,...binding.path].join(' › '):variable.name):'Missing variable'}</span><button aria-label={'Use fixed value for '+name} onClick={()=>onBind?.(undefined)}><X size={12}/></button></span><small>{variable?variablePreview(variable,isSensitiveProperty(name,definition?.sensitive),binding?.path,assigned):'Choose a valid input'}</small></div>{secretNote && <p className="field-help">{secretNote}</p>}</>
		: isToggle ? <div className="bool-toggle" id={id} role="radiogroup" aria-labelledby={id+'-label'} aria-describedby={id+'-help'} aria-required={definition?.required||undefined}>{([['','Not set'],['true','Yes'],['false','No']] as const).map(([option,text])=><button key={text} type="button" role="radio" data-state={option||'unset'} aria-checked={value===option} title={option?name+' = '+option:'Leave '+name+' unset (provider decides)'} onClick={()=>onChange(option)}>{text}</button>)}</div>
		: definition?.type==='bool'||definition?.options?.length ? <select {...props}><option value="">Not set (provider decides)</option>{(definition.options??['true','false']).map(option=><option key={option} value={option}>{definition.type==='bool'?(option==='true'?'Yes':'No'):option}</option>)}{value&&!(definition.options??['true','false']).includes(value)&&<option>{value}</option>}</select>
		: sensitive ? <div className="sensitive-ref-input"><input id={id} type={sensitiveDraft !== null || plainSecret?.accepted ? 'password' : 'text'} value={sensitiveDisplay} aria-invalid={!!issue} aria-required={!!definition?.required} aria-describedby={id+'-help'} placeholder={plainSecret?.inFile && !value.trim() ? 'Set in the file, hidden here' : 'Type a value, or var.'+suggestedVarName} spellCheck={false} autoComplete="off" onChange={event=>typeSecret(event.target.value)}/>{!unsettled&&!plainSecret?.accepted&&<button type="button" className="quiet-button" onClick={()=>{if(createVariable){createVariable();}else{onChange('var.'+suggestedVarName);}}} title={createVariable?'Creates the sensitive input variable '+suggestedVarName+' and uses it here.':undefined}>{variables.some(variable=>variable.name===suggestedVarName)?'Use':'Create'} sensitive variable (<code>var.{suggestedVarName}</code>)</button>}</div>
		: entries && list ? <ListEntries id={id} labelId={id+'-label'} name={name} entries={entries} element={{type: shape?.element?.kind === 'number' ? 'number' : 'string'}} variables={variables} candidates={list.candidates} required={!!definition?.required} onChange={items => list.onChange(items)} onUnset={onUnset ?? (() => list.onChange([]))}/>
		: shape && ['object','list','set','map','tuple'].includes(shape.kind) ? <LiteralFields value={value} shape={shape} name={name} id={id} labelId={id+'-label'} required={!!definition?.required} sensitive={sensitive} onChange={onChange} onUnset={onUnset}/>
		: definition?.type==='json' ? <textarea {...props} rows={2} spellCheck={false}/>
		: <input {...props} type={definition?.type==='number'?'number':'text'} step={definition?.type==='number'?'any':undefined} inputMode={definition?.type==='number'?'decimal':undefined} placeholder={definition?.placeholder} list={definition?.suggestions ? id+'-suggestions' : undefined}/>}
		{definition?.suggestions && definition.type === 'string' && <datalist id={id+'-suggestions'}>{definition.suggestions.map(option => <option key={option} value={option}/>)}</datalist>}
		{!reference&&inheritance?.available&&<button className="restore-inheritance" onClick={()=>inheritance.onInherit(true)}>Use inherited {resourceTitle(inheritance.available.source, resourceReference?.architecture ?? { variables })}.{inheritance.available.attribute}</button>}
		<div id={id+'-help'} className={issue?'schema-field-error':'sr-only'}>{issue ?? definition?.description}</div>
		{definition?.riskGuidance && !reference && !terraform && <p className="field-help field-help-risk"><TriangleAlert size={13} aria-hidden="true"/> {definition.riskGuidance}</p>}
		{impact && <details className="field-impact"><summary><TriangleAlert size={14} aria-hidden="true"/>{impact.kind === 'replacement' ? 'Changing this may replace the resource' : 'Changing this may stop the instance'}</summary><p>{impact.kind === 'replacement' ? 'Review the plan for affected dependencies.' : 'Review allow_stopping_for_update and the instance status first.'}</p>{impact.docsUrl ? <a href={impact.docsUrl} target="_blank" rel="noreferrer">{impact.source}</a> : <small>{impact.source}</small>}</details>}
		{hintNode}
		{sensitive && !terraform && !reference && !refBinding && (binding ? variable && <SealStatus name={variable.name}/> : (unsettled || plainSecret?.accepted) && <TypedSecret value={unsettled ? sensitiveDraft : value} written={!unsettled} variableName={suggestedVarName}
			onCreateVariable={createVariable} onWrite={plainSecret && (() => { plainSecret.onWrite(sensitiveDraft!); setSensitiveDraft(null); })}/>)}
		{credential && !unsettled && !plainSecret?.accepted && !terraform && !reference && !refBinding && <CredentialTools key={'credential:' + owner} credential={credential} keyName={keyName ?? name} value={value} onChange={onChange} bound={!!binding} variableName={suggestedVarName}
			variable={variable ?? variables.find(item => value.trim() === 'var.' + item.name)} onCreateVariable={createVariable}/>}
		{!terraform && !reference && !binding && alternatives}
	</div>;
}
