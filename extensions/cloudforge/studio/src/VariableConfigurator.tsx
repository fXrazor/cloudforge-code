/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Check, EyeOff, LockKeyhole, Plus, Trash2, X } from 'lucide-react';
import { validationCondition, validationFailure, validationKinds, validationKindsFor, validationMessage, validationRuleIssue, type ValidationRule } from './variableValidation.ts';
import { variableError, variableTypes, type VariableDefinition } from './variables.ts';
import { variableInputIssue, variableInputTypes } from './variableInputs.ts';
import { VariableCollectionInput } from './VariableCollectionInput.tsx';
import { DeployValueField } from './StudioInputs.tsx';

function ValueControl({id,label,text,type,sensitive,onChange,issue,helpId,onBlur}:{
	id:string;label:string;text:string;type:VariableDefinition['type'];sensitive:boolean;onChange:(value:string)=>void;issue?:string;helpId:string;onBlur:()=>void;
}) {
	const common={id,'aria-label':label,'aria-invalid':!!issue,'aria-describedby':helpId,value:text,onBlur,onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>)=>onChange(event.target.value)};
	if(sensitive){return <input {...common} type="password" autoComplete="off" spellCheck={false}/>;}
	if(type==='list(string)'||type==='map(string)'){return <VariableCollectionInput key={type} id={id} label={label} text={text} type={type} onChange={onChange} issue={issue} helpId={helpId} onBlur={onBlur}/>;}
	if(type==='bool'){return <select {...common}><option value="">Choose a value…</option><option value="true">True</option><option value="false">False</option><option value="null">Null · no value</option>{!['','true','false','null'].includes(text)&&<option value={text}>Review this value</option>}</select>;}
	if(type==='object'||type==='any'){return <textarea {...common} className="variable-json-input" rows={type==='object'?6:3} placeholder={variableInputTypes[type].example} spellCheck={false}/>;}
	return <input {...common} type="text" inputMode={type==='number'?'decimal':undefined} placeholder={variableInputTypes[type].example} spellCheck={false}/>;
}

/** Presentation only. VariablePanel retains the draft across code/context view changes. */
export function VariableConfigurator({fileName,variable,saved,variables,isNew,usedBy,onChange,defaultSet,valueSet,defaultText,valueText,onDefaultSet,onValueSet,onDefaultText,onValueText,error,onSave,onCancel,onDelete, declared, autoStore, onSetSecret, onAutoStored }:{ declared: boolean; autoStore: boolean; onSetSecret: () => void; onAutoStored: () => void;
	fileName:string;variable:VariableDefinition;saved?:VariableDefinition;variables:VariableDefinition[];isNew:boolean;usedBy: readonly { id: string; label: string }[];onChange:(variable:VariableDefinition)=>void;
	defaultSet:boolean;valueSet:boolean;defaultText:string;valueText:string;onDefaultSet:(value:boolean)=>void;onValueSet:(value:boolean)=>void;onDefaultText:(value:string)=>void;onValueText:(value:string)=>void;
	error:string;onSave:()=>void;onCancel:()=>void;onDelete:()=>void;
}) {
	const useCount = usedBy.length;
	const id=useId();const form=useRef<HTMLFormElement>(null);const [touched,setTouched]=useState<Record<string,boolean>>({});
	const nameIssue=variableError({...variable,name:variable.name.trim(),defaultValue:undefined,value:undefined},variables);
	const defaultIssue=defaultSet?variableInputIssue(defaultText,variable.type):undefined;
	const valueIssue=valueSet?variableInputIssue(valueText,variable.type):undefined;
	const showIssue=(field:string,issue?:string)=>error||touched[field]?issue:undefined;
	const reference=variable.name.trim()?'var.'+variable.name.trim():'var.input_name';
	const activeText=valueSet?valueText:defaultSet?defaultText:undefined;
	const activeIssue=valueSet?valueIssue:defaultIssue;
	let ruleFailure:string|undefined;
	if(defaultSet&&!defaultIssue&&defaultText.trim()){let parsed:unknown=defaultText;try{parsed=variable.type==='string'?defaultText:JSON.parse(defaultText);}catch{/* shown by the type check */}ruleFailure=validationFailure(variable.validations,variable.name,parsed);}
	useEffect(()=>{if(error){form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();}},[error]);
	function valueSection(kind:'default'|'value') {
		const fallback=kind==='default';const enabled=fallback?defaultSet:valueSet;const text=fallback?defaultText:valueText;
		const issue=showIssue(kind,fallback?defaultIssue:valueIssue);const label=fallback?'Default value':'Studio preview only';
		return <section className="variable-value-section" aria-labelledby={id+'-'+kind+'-heading'}>
			<div className="variable-value-heading"><h3 id={id+'-'+kind+'-heading'}>{label}</h3><label className="variable-enable"><input type="checkbox" checked={enabled} onChange={event=>(fallback?onDefaultSet:onValueSet)(event.target.checked)} aria-label={fallback?'Set default value':'Set architecture value'}/>{fallback?'Use a default':'Override default'}</label></div>
			<p className="configurator-help">{fallback?'Fallback in the Terraform variable declaration.':'Studio preview override. Use a Terraform variable-values file to set runtime values.'}</p>
			{enabled?<><label className="sr-only" htmlFor={id+'-'+kind}>{label}</label><ValueControl id={id+'-'+kind} label={fallback?'Variable default value':'Variable value'} text={text} type={variable.type} sensitive={variable.sensitive} onChange={fallback?onDefaultText:onValueText} issue={issue} helpId={id+'-type-help '+id+'-'+kind+'-help'} onBlur={()=>setTouched(value=>({...value,[kind]:true}))}/><p className={issue?'configurator-error':'sr-only'} id={id+'-'+kind+'-help'}>{issue??''}</p></>:<p className="variable-unset">{fallback?'No default set.':'No architecture override.'}</p>}
		</section>;
	}
	const rules=variable.validations??[];
	const setRules=(next:ValidationRule[])=>onChange({...variable,validations:next.length?next:undefined});
	const kinds=validationKindsFor(variable.type);
	const required=!defaultSet;
	const unsaved=!!saved&&(saved.name!==variable.name.trim()||saved.sensitive!==variable.sensitive||!!saved.ephemeral!==!!variable.ephemeral||saved.type!==variable.type||saved.defaultValue!==undefined);
	return <form ref={form} className="variables-panel variable-configurator" noValidate onSubmit={event=>{event.preventDefault();onSave();}}>
		<header className="configurator-heading"><button type="button" className="configurator-back" aria-label="Back to variables" title="Back to variables" onClick={onCancel}><ArrowLeft size={17}/></button><div><h2>{isNew?'New variable':'Edit variable'}</h2><p><code>{reference}</code> · {fileName}</p></div>{!isNew && <button type="button" className="configurator-delete" aria-label="Delete variable" disabled={useCount > 0} title={useCount ? 'Use "Replace uses & delete" on the variable card' : 'Delete variable · Undo restores it'} onClick={onDelete}><Trash2 size={16}/></button>}</header>
		<div className="configurator-body">
			<p className="configurator-help">{isNew?'Name it, say whether it is a secret, then give it a value.':'Changes to the name, type and protection apply when you press Save.'} Saving writes a <code>variable</code> block to {fileName}; resources use it as <code>{reference}</code>.</p>
			{useCount > 0 && <div className="variable-used-by" aria-label="Resources using this input"><span>Used by</span>{usedBy.map(resource => <span key={resource.id} className="variable-chip">{resource.label}</span>)}</div>}

			<fieldset className="variable-section"><legend>1. Name and type</legend>
			<div className="configurator-field"><label htmlFor={id+'-name'}>Name <span className="field-required">*</span></label><input id={id+'-name'} autoFocus required aria-label="Variable name" autoComplete="off" placeholder="e.g. deployment_region" value={variable.name} aria-invalid={!!showIssue('name',nameIssue)} aria-describedby={id+'-name-help'} onBlur={()=>setTouched(value=>({...value,name:true}))} onChange={event=>onChange({...variable,name:event.target.value})}/>{showIssue('name',nameIssue)&&<p id={id+'-name-help'} className="configurator-error">{showIssue('name',nameIssue)}</p>}</div>
			<div className="configurator-field"><label htmlFor={id+'-type'}>Type</label><select id={id+'-type'} aria-label="Variable type" aria-describedby={id+'-type-help'} value={variable.type} onChange={event=>onChange({...variable,type:event.target.value as VariableDefinition['type'],validations:rules.filter(rule=>validationKindsFor(event.target.value).includes(rule.kind))})}>{variableTypes.map(type=><option key={type} value={type}>{variableInputTypes[type].label} · {type}</option>)}</select><p id={id+'-type-help'} className="configurator-help">{variableInputTypes[variable.type].help}</p></div>
			<div className="configurator-field"><label htmlFor={id+'-description'}>Description <span className="optional-label">Optional</span></label><textarea id={id+'-description'} aria-label="Variable description" placeholder="Shown to whoever deploys, e.g. Azure region for the app resources." rows={2} value={variable.description} onChange={event=>onChange({...variable,description:event.target.value})}/></div>
			</fieldset>

			<fieldset className="variable-section"><legend>2. Is it a secret?</legend>
			<p className="configurator-help">Tick Sensitive for passwords, keys and tokens. This decides where the value is kept.</p>
			<label className="variable-toggle" htmlFor={id+'-sensitive'}><LockKeyhole size={16}/><span><strong>Sensitive</strong><small>Hidden in plan output and logs. Still stored in state.</small></span><input id={id+'-sensitive'} type="checkbox" checked={variable.sensitive} onChange={event=>{onChange({...variable,sensitive:event.target.checked});if(event.target.checked){onDefaultSet(false);onValueSet(false);onDefaultText('');onValueText('');}}}/></label>
			<label className="variable-toggle" htmlFor={id+'-ephemeral'}><EyeOff size={16}/><span><strong>Ephemeral</strong><small>Never written to plan or state. Only for write-only arguments and providers (Terraform 1.10+, OpenTofu 1.11+).</small></span><input id={id+'-ephemeral'} type="checkbox" checked={!!variable.ephemeral} onChange={event=>{onChange({...variable,ephemeral:event.target.checked||undefined});if(event.target.checked){onDefaultSet(false);onDefaultText('');}}}/></label>
			</fieldset>

			<fieldset className="variable-section"><legend>3. Value</legend>
			<div className="variable-choice" role="radiogroup" aria-label="Is a value required">
				<label className={required?'is-on':''}><input type="radio" name={id+'-req'} checked={required} onChange={()=>onDefaultSet(false)}/><span><strong>Required</strong><small>Must be set when deploying (.tfvars, prompt or TF_VAR_).</small></span></label>
				<label className={!required?'is-on':''}><input type="radio" name={id+'-req'} checked={!required} disabled={variable.sensitive||variable.ephemeral} onChange={()=>onDefaultSet(true)}/><span><strong>Optional</strong><small>{variable.sensitive||variable.ephemeral?'Not for secrets: a default would sit in code.':'Uses a default unless one is given.'}</small></span></label>
			</div>
			<p className="configurator-help">{!required?'The default is written into '+fileName+'. Anyone who can read the code can read it.':variable.ephemeral?'You are asked for it at each deploy.':variable.sensitive?'The secret is kept in Windows Credential Manager and handed to Terraform when you deploy.':'The value is written to a .tfvars file (terraform.tfvars unless one already sets it).'}</p>
			{required && <div className="configurator-field"><label>Value when deploying</label>{saved&&!isNew&&!unsaved?<DeployValueField variable={saved} ephemeral={saved.ephemeral} pending={saved.sensitive&&!declared} autoStore={autoStore} onAutoStore={onAutoStored}/>
				:variable.sensitive&&!variable.ephemeral&&variable.type==='string'?<><div className="deploy-value-actions"><button type="button" onClick={onSetSecret}>Set secret</button></div><p className="configurator-help">Saves the variable, then opens a protected box. The secret is never written to a file.</p></>
				:<p className="configurator-help">{variable.ephemeral?'An ephemeral value is never stored. Enter it when you deploy.':variable.sensitive?'A secret that is not text is entered when you deploy.':(isNew?'Press Create variable':'Press Save')+', then enter the value here.'}</p>}</div>}
			{!required && <div className="configurator-field"><label htmlFor={id+'-default'}>Default value</label><ValueControl id={id+'-default'} label="Variable default value" text={defaultText} type={variable.type} sensitive={false} onChange={onDefaultText} issue={showIssue('default',defaultIssue)} helpId={id+'-default-help'} onBlur={()=>setTouched(value=>({...value,default:true}))}/>{(showIssue('default',defaultIssue)||ruleFailure)&&<p id={id+'-default-help'} className="configurator-error">{showIssue('default',defaultIssue)??ruleFailure}</p>}</div>}
			</fieldset>

			<fieldset className="variable-section"><legend>Rules <span className="optional-label">Optional</span></legend>
			{rules.length===0&&<p className="configurator-help">Reject bad values before anything is deployed.</p>}
			{rules.map((rule,index)=><RuleEditor key={index} id={id+'-rule-'+index} rule={rule} name={variable.name.trim()||'input_name'} type={variable.type} onChange={next=>setRules(rules.map((item,i)=>i===index?next:item))} onRemove={()=>setRules(rules.filter((_,i)=>i!==index))}/>)}
			<div className="variable-add-rule">{kinds.map(kind=><button key={kind} type="button" onClick={()=>setRules([...rules,newRule(kind)])}><Plus size={13}/>{validationKinds[kind].label}</button>)}</div>
			</fieldset>

			<details className="variable-section variable-advanced"><summary>Advanced</summary>
			<label className="variable-toggle" htmlFor={id+'-nullable'}><span><strong>Allow null</strong><small>Off writes <code>nullable = false</code>: passing null uses the default instead.</small></span><input id={id+'-nullable'} type="checkbox" checked={variable.nullable!==false} onChange={event=>onChange({...variable,nullable:event.target.checked?undefined:false})}/></label>
			{!variable.sensitive && valueSection('value')}
			</details>
		</div>
		<footer className="configurator-footer">{error&&<p role="alert" className="configurator-error">{error}</p>}<div><button type="button" onClick={onCancel}>Cancel</button><button className="primary-button" type="submit"><Check size={15}/>{isNew?'Create variable':'Save'}</button></div></footer>
	</form>;
}

function newRule(kind:ValidationRule['kind']):ValidationRule {
	switch(kind){case 'allowed':return{kind,values:['']};case 'pattern':return{kind,regex:''};case 'custom':return{kind,condition:'',message:''};default:return{kind};}
}

function RuleEditor({id,rule,name,type,onChange,onRemove}:{id:string;rule:ValidationRule;name:string;type:string;onChange:(rule:ValidationRule)=>void;onRemove:()=>void}) {
	const issue=validationRuleIssue(rule);
	const num=(text:string)=>text.trim()===''?undefined:Number(text);
	return <div className="variable-rule">
		<div className="variable-rule-head"><strong>{validationKinds[rule.kind].label}</strong><button type="button" aria-label="Remove rule" title="Remove rule" onClick={onRemove}><X size={14}/></button></div>
		{rule.kind==='allowed'&&<input id={id} aria-label="Allowed values, comma separated" placeholder="uksouth, ukwest" value={rule.values.join(', ')} onChange={event=>onChange({...rule,values:event.target.value.split(',').map(value=>value.trim())})}/>}
		{(rule.kind==='length'||rule.kind==='range'||rule.kind==='count')&&<div className="variable-rule-range"><input aria-label="Minimum" type="number" placeholder="Min" value={rule.min??''} onChange={event=>onChange({...rule,min:num(event.target.value)})}/><span>to</span><input aria-label="Maximum" type="number" placeholder="Max" value={rule.max??''} onChange={event=>onChange({...rule,max:num(event.target.value)})}/></div>}
		{rule.kind==='pattern'&&<input id={id} aria-label="Pattern" placeholder="[a-z0-9-]+" spellCheck={false} value={rule.regex} onChange={event=>onChange({...rule,regex:event.target.value})}/>}
		{rule.kind==='custom'&&<input id={id} aria-label="Condition" placeholder={'startswith(var.'+name+', "rg-")'} spellCheck={false} value={rule.condition} onChange={event=>onChange({...rule,condition:event.target.value})}/>}
		<input aria-label="Error message" placeholder={rule.kind==='custom'?'Error message (required)':validationMessage(rule,name)} value={rule.message??''} onChange={event=>onChange({...rule,message:event.target.value} as ValidationRule)}/>
		{issue?<p className="configurator-error">{issue}</p>:<code className="variable-rule-hcl">{validationCondition(rule,name,type)}</code>}
	</div>;
}
