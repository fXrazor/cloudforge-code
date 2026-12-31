/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { EnvironmentTable } from './EnvironmentTable.tsx';
import { validationFailure, validationRuleIssue } from './variableValidation.ts';
import { VariableImport } from './VariableImport.tsx';
import { inputHasValue, inputsWithoutValue, undeclaredInputs } from './inputFindings.ts';
import { InputContext, InputEditor } from './StudioInputs.tsx';
import { useContext, useEffect, useId, useRef, useState, type Dispatch } from 'react';
import { ArrowLeft, Plus, Search, LockKeyhole, Download, Copy, MapPin, Variable } from 'lucide-react';
import type { Action, Architecture } from './model.ts';
import { isSensitiveProperty, variableDeclarations, variableError, variableUses, type VariableDefinition, type VariableValue } from './variables.ts';
import { repointVariable, similarVariable } from './referenceRepairs.ts';
import { VariableConfigurator } from './VariableConfigurator.tsx';
import { parseVariableInput } from './variableInputs.ts';
import { providerRegions } from './fixture.ts';
import { acceptsAzureRegionInput } from './fieldBindings.ts';
import type { HostCloudRegionsPayload } from './webviewBridge.ts';
import type { VariableProvenanceSummary } from './variableProvenance.ts';
import type { FileVariable } from './resourceValues.ts';
import { resourceTitle } from './resourceNaming.ts';

const displayValue = (value: VariableValue | undefined) => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);

function AzureRegionInput({ architecture, deploymentRegions, selectedIds, onClose, onSave }: {
	architecture: Architecture; deploymentRegions?: HostCloudRegionsPayload; selectedIds: readonly string[];
	onClose: () => void; onSave: (variable: VariableDefinition, targets: readonly string[]) => void;
}) {
	const id = useId();
	const [name, setName] = useState('primary_region');
	const [region, setRegion] = useState('');
	const [bind, setBind] = useState(false);
	const [submitted, setSubmitted] = useState(false);
	const selected = new Set(selectedIds);
	const targets = architecture.resources.filter(resource => selected.has(resource.id) && acceptsAzureRegionInput(resource));
	const options = deploymentRegions && (!deploymentRegions.isFallback || deploymentRegions.regions.length)
		? deploymentRegions.regions.map(item => ({ code: item.name, label: item.displayName || item.name }))
		: providerRegions.azure.map(label => ({ label, code: label.toLowerCase().replace(/\s+/g, '') }));
	const hasRegion = options.some(item => item.code === region);
	const variable: VariableDefinition = { id, name: name.trim(), type: 'string', description: 'Azure deployment region.', sensitive: false, defaultValue: region };
	const issue = variableError(variable, architecture.variables ?? []);
	return <form className="variables-panel variable-configurator" noValidate onSubmit={event => {
		event.preventDefault();
		setSubmitted(true);
		if (!issue && hasRegion) { onSave({ ...variable, id: crypto.randomUUID() }, bind ? targets.map(resource => resource.id) : []); }
	}}>
		<header className="configurator-heading">
			<button type="button" className="configurator-back" aria-label="Back to variables" onClick={onClose}><ArrowLeft size={17} /></button>
			<div><h2>Add Azure region</h2><p>Reuse one Terraform input across Azure resources.</p></div>
		</header>
		<div className="configurator-body">
			<div className="configurator-field">
				<label htmlFor={id + '-name'}>Input name</label>
				<input id={id + '-name'} autoFocus value={name} onChange={event => setName(event.target.value)} aria-invalid={submitted && !!issue} />
			</div>
			<div className="configurator-field">
				<label htmlFor={id + '-region'}>Azure region</label>
				<select id={id + '-region'} value={hasRegion ? region : ''} onChange={event => setRegion(event.target.value)} aria-invalid={submitted && !hasRegion}>
					<option value="">Choose a region</option>
					{options.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
				</select>
				{hasRegion && <p className="configurator-help"><code>{region}</code></p>}
			</div>
			{targets.length > 0 && <section className="variable-value-section">
				<label className="variable-enable"><input type="checkbox" checked={bind} onChange={event => setBind(event.target.checked)} />Bind selected Azure resources ({targets.length})</label>
				{bind && <><p className="configurator-help">Replaces the region setting on these resources.</p>
					<ul className="configurator-help variable-resource-uses" aria-label="Resources to bind" tabIndex={0}>{targets.map(resource => <li key={resource.id}>{resourceTitle(resource, architecture)}</li>)}</ul></>}
			</section>}
			{selectedIds.length > targets.length && <p className="configurator-help">Only selected resources with an editable Azure location can be bound here.</p>}
		</div>
		<footer className="configurator-footer">
			{submitted && (issue || !hasRegion) && <p role="alert" className="configurator-error">{issue ?? 'Choose an Azure region.'}</p>}
			<div><button type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">{bind && targets.length ? 'Create and bind' : 'Create input'}</button></div>
		</footer>
	</form>;
}

export function VariablePanel({ planFile, onPlanFile, onNavigate, architecture, dispatch, code, azureRegions, selectedIds = [], provenance, onOpenTerraform, fileVariables }: {
	planFile?: string; onPlanFile?: (file: string | undefined) => void;
	architecture: Architecture; dispatch: Dispatch<Action>; code: boolean; azureRegions?: HostCloudRegionsPayload; selectedIds?: readonly string[]; provenance?: VariableProvenanceSummary;
	/** Declarations as the files have them now. */
	fileVariables?: readonly FileVariable[];
	onNavigate?: (id: string) => void;
	onOpenTerraform?: (fileName: string) => void;
}) {
	const inputs = useContext(InputContext);
	const [secretFor, setSecretFor] = useState<string>();
	const provenanceByName = new Map((provenance?.entries ?? []).map(entry => [entry.name, entry]));
	const variables = architecture.variables ?? [];
	const uses = variableUses(architecture);
	const [confirmDelete, setConfirmDelete] = useState<string>();
	const [importing, setImporting] = useState(false);
	const [addingRegion, setAddingRegion] = useState(false);
 const [sort, setSort] = useState('name-asc');
 const [filter, setFilter] = useState('all');
 const [copied, setCopied] = useState('');
 const [query, setQuery] = useState('');
	const [editing, setEditing] = useState<VariableDefinition>();
	const list = useRef<HTMLElement>(null);
	const returnFocus = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (!editing && !addingRegion && returnFocus.current) {
			const target = list.current?.querySelector<HTMLButtonElement>('[data-variable-id="'+CSS.escape(returnFocus.current)+'"]') ?? list.current?.querySelector<HTMLButtonElement>(returnFocus.current === 'azure-region' ? '[data-region-input]' : '[aria-label="Create variable"]');
			target?.focus(); returnFocus.current = undefined;
		}
	}, [editing, addingRegion]);
	const [defaultSet, setDefaultSet] = useState(false);
	const [valueSet, setValueSet] = useState(false);
	const [defaultText, setDefaultText] = useState('');
	const [valueText, setValueText] = useState('');
	const [error, setError] = useState('');
	const filtered = variables.filter(variable => (variable.name + ' ' + variable.description).toLowerCase().includes(query.toLowerCase()) && (filter === 'all' || filter === 'sensitive' && variable.sensitive || filter === 'required' && variable.defaultValue === undefined && !inputs?.inventory.stored?.includes(variable.name) && !inputs?.inventory.projectBindings?.includes(variable.name) && !inputs?.inventory.files?.some(file => file.autoLoaded && file.names.includes(variable.name)) || filter === 'referenced' && uses.has(variable.name))).sort((a,b) => { const order = sort.startsWith('name') ? a.name.localeCompare(b.name) : (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''); return (sort.endsWith('desc') ? -order : order) || a.name.localeCompare(b.name); });
	const missing = undeclaredInputs(architecture, fileVariables, uses);
	/** A renamed or retyped variable leaves its old name behind; offer the declared one it most likely means. */
	const repointed = (name: string) => {
		const to = similarVariable(name, variables.map(variable => variable.name));
		const resources = to ? architecture.resources.flatMap(resource => { const next = repointVariable(resource, name, to); return next === resource ? [] : [next]; }) : [];
		return to && resources.length ? { to, resources } : undefined;
	};
	const hasValue = (variable: VariableDefinition) => inputHasValue(variable, inputs?.inventory ?? {}, fileVariables, planFile);
	// Inputs a deploy would stop and ask for: required, used, and set nowhere Terraform loads by itself.
	const needsValue = inputsWithoutValue(architecture, inputs?.inventory, fileVariables, planFile, uses);
	const sourceOnly = (variable: VariableDefinition) => {
		const entry = provenanceByName.get(variable.name);
		return entry?.file && (entry.duplicate || entry.sensitive || entry.ephemeral || (entry.typeLabel !== variable.type && entry.typeLabel !== 'any') || entry.defaultStatus === 'expression-default' || !/^[A-Za-z0-9._-]+\.tf$/i.test(entry.file)) ? entry.file : undefined;
	};
	function edit(variable: VariableDefinition) {
		const file = variables.some(item => item.id === variable.id) ? sourceOnly(variable) : undefined;
		if (file && onOpenTerraform) { onOpenTerraform(file); return; }
		returnFocus.current = variable.id;
		setEditing(variable); setError(''); setDefaultSet(variable.defaultValue !== undefined); setValueSet(variable.value !== undefined);
		setDefaultText(displayValue(variable.defaultValue)); setValueText(displayValue(variable.value));
	}
	/** A protected input has its declaration in code, and its value here: open its card and ask for the secret. */
	function setInputValue(variable: VariableDefinition) {
		if (!sourceOnly(variable)) { edit(variable); return; }
		setQuery(''); setFilter('all'); setSecretFor(variable.id);
	}
	useEffect(() => {
		if (!secretFor || editing) { return; }
		const card = list.current?.querySelector('[data-variable-id="' + CSS.escape(secretFor) + '"]')?.closest('article');
		card?.querySelectorAll<HTMLDetailsElement>('.variable-more').forEach(item => { item.open = true; });
		card?.scrollIntoView({ block: 'center' });
	}, [secretFor, editing]);
	/** Saves the declaration; true when it was accepted. */
	function save(): boolean {
		if (!editing) { return false; }
		try {
			const parse = (text: string): VariableValue => parseVariableInput(text,editing.type);
			const variable = { ...editing, updatedAt: new Date().toISOString(), name: editing.name.trim(), defaultValue: defaultSet ? parse(defaultText) : undefined, value: valueSet ? parse(valueText) : undefined };
			if (onOpenTerraform && ((isSensitiveProperty(variable.name, variable.sensitive) && (defaultSet || valueSet)) || /PRIVATE KEY|-----BEGIN/i.test(defaultText + valueText))) { throw new Error('Remove the value, mark the declaration sensitive and bind a protected input.'); }
			const problem = variableError(variable, variables);
			if (problem) { throw new Error(problem); }
			const ruleIssue = variable.validations?.map(validationRuleIssue).find(Boolean);
			if (ruleIssue) { throw new Error('Rules: ' + ruleIssue); }
			const ruleFailure = variable.defaultValue !== undefined ? validationFailure(variable.validations, variable.name, variable.defaultValue) : undefined;
			if (ruleFailure) { throw new Error('The default breaks a rule: ' + ruleFailure); }
			const previous = variables.find(item => item.id === variable.id);
			if (previous && previous.name !== variable.name && onOpenTerraform && provenanceByName.get(previous.name)?.file) { throw new Error('Rename this Terraform declaration in its source file.'); }
			if (previous && previous.name !== variable.name && uses.has(previous.name)) { throw new Error('Update the resource references before renaming this variable.'); }
			dispatch({ type: 'saveVariable', variable });
			// Stay open while the value, or secret, could only be set after this save.
			const stay = variable.defaultValue === undefined && (!previous || previous.defaultValue !== undefined || previous.name !== variable.name || previous.type !== variable.type || previous.sensitive !== variable.sensitive || !!previous.ephemeral !== !!variable.ephemeral);
			setEditing(stay ? variable : undefined); setError('');
			return true;
		} catch (error) { setError(error instanceof SyntaxError ? 'Enter valid JSON for number, bool, list, map or any values.' : error instanceof Error ? error.message : 'Check the variable values.'); return false; }
	}
	if (code) { return <section className="variables-panel"><h2>Terraform declarations</h2><p className="muted">Preview of the project variables. Source files are linked in the variable list. Sensitive defaults and Studio-only overrides are omitted.</p><pre className="variable-code">{variableDeclarations(variables) || '# No variables declared.'}</pre></section>; }
	if (importing) { return <VariableImport variables={variables} dispatch={dispatch} onClose={() => setImporting(false)} />; }
	if (addingRegion) { return <AzureRegionInput architecture={architecture} deploymentRegions={azureRegions} selectedIds={selectedIds}
		onClose={() => setAddingRegion(false)} onSave={(variable, targets) => {
			returnFocus.current = variable.id;
			dispatch({ type: 'saveVariable', variable, azureRegionTargets: targets });
			setAddingRegion(false);
		}} />; }
	if (editing) {
		const useIds = uses.get(variables.find(variable => variable.id === editing.id)?.name ?? editing.name);
		return <VariableConfigurator fileName={provenanceByName.get(editing.name)?.file ?? 'variables.tf'} variable={editing} saved={variables.find(variable => variable.id === editing.id)} variables={variables} isNew={!variables.some(variable => variable.id === editing.id)} usedBy={architecture.resources.filter(resource => useIds?.has(resource.id)).map(resource => ({ id: resource.id, label: resourceTitle(resource, architecture) }))}
		defaultSet={defaultSet} valueSet={valueSet} defaultText={defaultText} valueText={valueText} error={error}
		onChange={value=>{setEditing(value);setError('');}} onDefaultSet={value=>{setDefaultSet(value);setError('');}} onValueSet={value=>{setValueSet(value);setError('');}}
		onDefaultText={value=>{setDefaultText(value);setError('');}} onValueText={value=>{setValueText(value);setError('');}} onSave={save} declared={!!fileVariables?.some(item => item.name === editing.name.trim() && item.sensitive === editing.sensitive)} autoStore={secretFor === editing.id}
		onSetSecret={()=>{if(save()){setSecretFor(editing.id);}}} onAutoStored={()=>setSecretFor(undefined)} onCancel={()=>{setSecretFor(undefined);setEditing(undefined);}} onDelete={()=>{if(!uses.has(variables.find(variable=>variable.id===editing.id)?.name??editing.name)){dispatch({type:'deleteVariable',id:editing.id});setEditing(undefined);}}}/>;
	}
	return <section ref={list} className="variables-panel">
		<header><h2>Variables <span className="faint">{variables.length}</span></h2><span className="spacer"/><button aria-label="Import variables" title="Import .tf or .tfvars variables" onClick={() => setImporting(true)}><Download size={16}/></button><button aria-label="Create variable" title="Create variable" onClick={() => edit({ id: crypto.randomUUID(), name: '', type: 'string', description: '', sensitive: false })}><Plus size={16} /></button></header>
				{variables.length>0&&<label className="lab-search"><Search size={14} /><input aria-label="Search variables" placeholder="Search variables" value={query} onChange={event => setQuery(event.target.value)} /></label>}
  {variables.length>0&&<div className="variable-list-options"><select aria-label="Sort variables" value={sort} onChange={event => setSort(event.target.value)}><option value="name-asc">Name asc</option><option value="name-desc">Name desc</option><option value="updated-asc">Last updated asc</option><option value="updated-desc">Last updated desc</option></select><select aria-label="Filter variables" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All variables</option><option value="sensitive">Sensitive</option><option value="required">Required inputs</option><option value="referenced">Referenced</option></select></div>}
		<details className="variable-provenance-guide">
			<summary><span>How variables work</span></summary>
			<div className="variable-provenance-body">
				<ol className="provenance-tiers">
					<li><strong>Create</strong> a variable with + and give it a name, such as <code>deployment_region</code>.</li>
					<li><strong>Say if it is a secret.</strong> Secrets go to Windows Credential Manager, never into a file.</li>
					<li><strong>Give it a value.</strong> Set a default in the code, or a value used when deploying (.tfvars file).</li>
					<li><strong>Use it:</strong> choose Variable beside a resource field, or write <code>var.name</code>.</li>
				</ol>
				<small>Deleting a variable removes its block from the .tf file when the project saves. A variable in use has to be replaced first.</small>
			</div>
		</details>
		<div className="variable-actions"><button type="button" className="quiet-button" data-region-input onClick={() => { returnFocus.current = 'azure-region'; setAddingRegion(true); }}><MapPin size={14} aria-hidden="true" />Add Azure region</button>
		{variables.length > 0 && <EnvironmentTable variables={variables} planFile={planFile} onPlanFile={onPlanFile}/>}</div>
		{provenance && variables.length > 0 && (
			<details className="variable-provenance-guide">
				<summary>
					<span>Input sources &amp; precedence</span>
					<span className="provenance-chip">
						{provenance.precedence.runtime === 'opentofu' ? 'OpenTofu' : provenance.precedence.runtime === 'terraform' ? 'Terraform' : 'Runtime unknown'}
						{provenance.observedVariableFiles.length > 0 ? ` · ${provenance.observedVariableFiles.length} .tfvars` : ''}
					</span>
				</summary>
				<div className="variable-provenance-body">
					<p className="field-help"><strong>Effective runtime values are unknown in Studio.</strong> Unobserved sources: {provenance.unobservedSources.join(', ')}.</p>
					{provenance.observedVariableFiles.length > 0 && (
						<div>
							<p className="field-help"><strong>Assignment files · load public values individually</strong></p>
							<ul className="provenance-file-list">
								{provenance.observedVariableFiles.map(vf => (
									<li key={vf.file}><code>{vf.file}</code><span>{vf.autoLoaded ? 'auto-loaded · redacted' : 'explicit -var-file · redacted'}</span></li>
								))}
							</ul>
						</div>
					)}
					{provenance.unsavedVariableFileCandidates.length > 0 && (
						<p className="field-help"><strong>Unsaved .tfvars buffer candidate(s) (not applied):</strong> {provenance.unsavedVariableFileCandidates.join(', ')}.</p>
					)}
					<p className="field-help"><strong>{provenance.precedence.label}</strong></p>
					<ol className="provenance-tiers">
						{provenance.precedence.tiers.map(tier => <li key={tier}>{tier}</li>)}
					</ol>
					<small>{provenance.precedence.runtimeNote}</small>
					<small>{provenance.sensitiveBoundaryNote}</small>
				</div>
			</details>
		)}

  {copied && <p role="status" className="field-help">{copied}</p>}
		{provenance?.freshness === 'stale' && <p role="alert">Showing the last valid declarations. Resolve Terraform errors to refresh.</p>}
		{inputs?.inventory.error && <p role="alert">{inputs.inventory.error}</p>}
		{inputs?.inventory.files?.map(file => {
			const unknown = file.names.filter(name => !variables.some(item => item.name === name));
			return unknown.length ? <p key={file.file} className="field-help">{file.file} · undeclared inputs {unknown.join(', ')}</p> : null;
		})}
		{needsValue.length > 0 && <div className="variable-discovery variable-needs-value" role="group" aria-label="Inputs that need a value">
			<p><strong>{needsValue.length} input{needsValue.length === 1 ? ' needs' : 's need'} a value before deploying.</strong> Open one to type its value; it is saved to terraform.tfvars, or kept as a secret.</p>
			<ul>{needsValue.map(variable => <li key={variable.id}><code title={'var.' + variable.name}>{variable.name}</code><button aria-label={'Set value of ' + variable.name} onClick={() => setInputValue(variable)}>Set value</button></li>)}</ul>
		</div>}
		{missing.length > 0 && <div className="variable-discovery" role="group" aria-label="Undeclared inputs">
			<p><strong>{[...new Set(missing)].length} input{[...new Set(missing)].length === 1 ? '' : 's'} used but not declared.</strong> Declare each one to choose its type, or use a variable you already have.</p>
			<ul>{[...new Set(missing)].map(name => { const fix = repointed(name); return <li key={name}><code title={'var.' + name}>{name}</code><button data-address={'var.' + name} onClick={() => edit({ id: crypto.randomUUID(), name, type: 'string', description: '', sensitive: isSensitiveProperty(name) })}>Declare</button>{fix && <button title={'Change var.' + name + ' to var.' + fix.to} onClick={() => dispatch({ type: 'applyResourceCode', resources: fix.resources })}>Use {fix.to}</button>}</li>; })}</ul>
		</div>}
		{!!inputs?.inventory.stored?.length && <p className="field-help">Secrets marked stored are kept for this Windows user, not in the project folder. Open the variable and choose Forget secret to remove one. Git does not take them. File → Save Project as Protected Package can, if you include saved secrets. Keys and passwords made in Cloud Accounts are deleted from Project Secrets there.</p>}
		<div className="variable-list">
		{filtered.map(variable => {
			const meta = provenanceByName.get(variable.name);
			const assigned = inputs?.inventory.files?.some(file => file.autoLoaded && file.names.includes(variable.name));
			const originLabel = meta?.origin === 'source-declared' && meta.file ? meta.file + (provenance?.freshness === 'provisional-buffer' ? ' · unsaved' : '') : meta ? 'Studio draft' : 'Architecture';
			const secret = variable.sensitive || meta?.ephemeral;
			const useCount = uses.get(variable.name)?.size ?? 0;
			// Deleting removes the whole block, which is safe for a protected one. Putting a secret's value back into resources is not.
			const blocked = meta?.file && !/^[A-Za-z0-9._-]+\.tf$/i.test(meta.file) ? 'Delete this declaration in Terraform' : useCount && (secret || meta?.defaultStatus === 'expression-default') ? 'Remove its uses first' : undefined;
			const canSecret = variable.sensitive && !meta?.ephemeral && variable.type === 'string' && variable.defaultValue === undefined && !!meta?.file && !meta.duplicate && !!inputs;
			const preview = secret ? (meta?.ephemeral ? 'Ephemeral' : !canSecret ? 'Sensitive' : inputs?.inventory.stored?.includes(variable.name) ? 'Sensitive · secret stored' : 'Sensitive · click to set the secret') : assigned ? 'Set in a .tfvars file' : variable.value === undefined && variable.defaultValue === undefined ? (inputs?.inventory.files && !hasValue(variable) ? 'Needs a value' : 'Required, no default') : (displayValue(variable.value === undefined ? variable.defaultValue : variable.value) || '""');
			return <article className={'variable-card' + (meta?.duplicate ? ' is-duplicate' : '')} key={variable.id}>
				<div className="variable-row">
					<button className="variable-open" data-variable-id={variable.id} data-address={'var.' + variable.name} aria-label={'Edit variable ' + variable.name} title={originLabel} onClick={event => {
						// Its declaration is edited in code, so opening the file would not help set the secret.
						if (!canSecret) { edit(variable); return; }
						const card = event.currentTarget.closest('article')!;
						card.querySelectorAll('details').forEach(item => { item.open = true; });
						requestAnimationFrame(() => card.querySelector<HTMLButtonElement>('fieldset button')?.focus());
					}}>
						<span className="variable-name">{secret && <LockKeyhole size={12} aria-label="Sensitive" />}{variable.name}</span>
						<span className="variable-preview">{preview}</span>
					</button>
					<span className="variable-tags"><span className="variable-type">{variable.type}</span><span className={'variable-uses' + (useCount ? '' : ' is-unused')} title={useCount + ' resource use' + (useCount === 1 ? '' : 's')}>{useCount} use{useCount === 1 ? '' : 's'}</span></span>
					<button className="variable-copy" aria-label={'Copy reference to ' + variable.name} title={'Copy var.' + variable.name} onClick={() => { void navigator.clipboard.writeText('var.' + variable.name).then(() => setCopied('Copied var.' + variable.name), () => setCopied('Clipboard unavailable. Reference: var.' + variable.name)); }}><Copy size={12}/></button>
				</div>
				{meta?.duplicate && <p role="alert" className="variable-alert">Duplicate declaration. Resolve it in Terraform before editing.</p>}
				{(meta?.file && !meta.duplicate && inputs) || (onNavigate && useCount) || (meta && (meta.nullable === false || meta.ephemeral)) ? <details className="variable-more">
					<summary>Details</summary>
					{meta && (meta.nullable === false || meta.ephemeral) && (
						<div className="variable-meta-chips">
							{meta.nullable === false && <span className="provenance-chip">nullable = false</span>}
							{meta.ephemeral && <span className="provenance-chip is-warning">ephemeral</span>}
						</div>
					)}
					{meta?.file && !meta.duplicate && inputs && <InputEditor key={inputs.scope + variable.name} variable={variable} ephemeral={meta.ephemeral} autoStore={secretFor === variable.id} onAutoStore={() => setSecretFor(undefined)} />}
					{onNavigate && useCount > 0 && <div className="input-destination"><span>Used by</span>
						{architecture.resources.filter(item => uses.get(variable.name)?.has(item.id)).map(item => <button key={item.id} onClick={() => onNavigate(item.id)}>{resourceTitle(item, architecture)}</button>)}
					</div>}
					<footer><span>{originLabel}</span>{meta?.file && onOpenTerraform && <button type="button" aria-label={'Open Terraform source for ' + variable.name} onClick={() => onOpenTerraform(meta.file!)}>Open source</button>}<button disabled={!!blocked} title={blocked ?? (useCount ? 'Replace its ' + useCount + ' use' + (useCount === 1 ? '' : 's') + ' with the value, then delete' : 'Delete variable')} onClick={() => { if (useCount && confirmDelete !== variable.id) { setConfirmDelete(variable.id); return; } setConfirmDelete(undefined); dispatch({ type: 'deleteVariable', id: variable.id, inline: useCount > 0 }); }}>{!useCount ? 'Delete' : confirmDelete === variable.id ? 'Confirm: inline ' + useCount + ' & delete' : 'Replace uses & delete'}</button></footer>
				</details> : null}
			</article>;
		})}
		</div>
		{!variables.length && <div className="variable-empty"><Variable size={24}/><h3>Define once, reuse in your resources</h3><p>For a setting that several resources share, such as a region.</p><button onClick={()=>edit({id:crypto.randomUUID(),name:'',type:'string',description:'',sensitive:false})}><Plus size={15}/>Create your first variable</button></div>}
		{variables.length > 0 && !filtered.length && <p role="status">No matching variables.</p>}
	</section>;
}
