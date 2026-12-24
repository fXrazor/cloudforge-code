/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch } from 'react';
import { X } from 'lucide-react';
import type { Action, Architecture, Resource, ResourceMeta } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { ignoreChangesIssue, metaExpressionIssue, resourceProviderName, tidyMeta } from './metaArguments.ts';
import { PROVIDER_REFERENCE } from './additionalTerraform.ts';
import { resourceTitle } from './resourceNaming.ts';

/**
 * Brainboard's "Extra attributes": Terraform meta-arguments every resource accepts. Values that
 * the code editor holds as additional Terraform stay there and are shown as such.
 */
export function MetaArguments({ resource, architecture, dispatch, fieldNames, onConfigureTerraform, providerConfigs }: { resource: Resource; architecture?: Architecture; dispatch: Dispatch<Action>; fieldNames: readonly string[]; onConfigureTerraform?: (query?: string) => void; providerConfigs?: readonly string[] }) {
	const meta = resource.meta ?? {};
	const [repeat, setRepeat] = useState<'none' | 'count' | 'for_each'>(meta.count !== undefined ? 'count' : meta.forEach !== undefined ? 'for_each' : 'none');
	const [ignoreDraft, setIgnoreDraft] = useState('');
	const coded = new Set([...Object.keys(resource.terraformExtras?.attrs ?? {}), ...(resource.terraformExtras?.blocks ?? []).filter(block => !block.resourceBlockId).map(block => block.type)]);
	const isModule = resource.kind === 'module';
	const write = (next: ResourceMeta) => dispatch({ type: 'update', id: resource.id, patch: { meta: tidyMeta(next) } });
	const lifecycle = meta.lifecycle ?? {};
	const setLifecycle = (patch: Partial<NonNullable<ResourceMeta['lifecycle']>>) => write({ ...meta, lifecycle: { ...lifecycle, ...patch } });
	const repeatValue = repeat === 'count' ? meta.count ?? '' : repeat === 'for_each' ? meta.forEach ?? '' : '';
	const repeatIssue = metaExpressionIssue(repeatValue);
	const others = (architecture?.resources ?? []).filter(item => item.id !== resource.id && !meta.dependsOn?.includes(item.id));
	const nameOf = (id: string) => architecture?.resources.find(item => item.id === id);
	const ignore = lifecycle.ignoreChanges ?? [];
	const ignoreIssue = ignoreChangesIssue(ignore);
	const addIgnore = () => {
		const entries = ignoreDraft.split(',').map(entry => entry.trim()).filter(entry => entry && !ignore.includes(entry));
		if (entries.length && !ignoreChangesIssue(entries)) { setLifecycle({ ignoreChanges: [...ignore, ...entries] }); setIgnoreDraft(''); }
	};
	const configured = [meta.count !== undefined || meta.forEach !== undefined, !!meta.dependsOn?.length, !!meta.lifecycle, !!meta.provider].filter(Boolean).length;
	const providerName = resourceProviderName(resource);
	// The provider configurations the files declare for this provider (google-beta counts for google).
	const configs = [...new Set([...(providerConfigs ?? []).filter(config => config.split('.')[0] === providerName || (providerName === 'google' && config.split('.')[0] === 'google-beta')), ...(meta.provider ? [meta.provider] : [])])].filter(config => config !== providerName);
	const [providerDraft, setProviderDraft] = useState('');
	const providerIssue = providerDraft.trim() && !PROVIDER_REFERENCE.test(providerDraft.trim()) ? 'Name a provider configuration, such as ' + providerName + '.secondary.' : undefined;
	const missingConfig = meta.provider && providerConfigs && !providerConfigs.includes(meta.provider) ? meta.provider : undefined;
	const inCode = (name: string) => coded.has(name) && <p className="field-help meta-in-code">Set in Terraform as additional configuration.{onConfigureTerraform && <> <button type="button" className="literal-ghost" onClick={() => onConfigureTerraform(name)}>Open in Terraform</button></>}</p>;
	return (
		<details className="form-section meta-arguments" open={configured > 0 || undefined}>
			<summary>Extra attributes<span className="schema-type">{configured ? configured + ' set' : 'count · for_each · depends_on · lifecycle · provider'}</span></summary>
			<div className="form-section-body">
				<p className="field-help">Terraform meta-arguments. Every resource accepts them; they change how Terraform creates, orders and replaces it, not the cloud settings.</p>

				<fieldset className="meta-group">
					<legend>Multiple instances</legend>
					{coded.has('count') || coded.has('for_each') ? inCode(coded.has('count') ? 'count' : 'for_each') : <>
						<div className="meta-choice" role="radiogroup" aria-label="Create multiple instances">
							{(['none', 'count', 'for_each'] as const).map(choice => <label key={choice}><input type="radio" name={'meta-repeat-' + resource.id} checked={repeat === choice} onChange={() => { setRepeat(choice); write({ ...meta, count: undefined, forEach: undefined, ...(choice === 'count' && meta.forEach ? { count: meta.forEach } : choice === 'for_each' && meta.count ? { forEach: meta.count } : {}) }); }} />{choice === 'none' ? 'One' : choice}</label>)}
						</div>
						{repeat !== 'none' && <label>{repeat === 'count' ? 'count' : 'for_each'}
							<input aria-label={repeat} value={repeatValue} placeholder={repeat === 'count' ? '2 or var.instance_count' : 'var.zones or toset(["a", "b"])'} aria-invalid={!!repeatIssue || undefined} spellCheck={false} onChange={event => write({ ...meta, count: repeat === 'count' ? event.target.value : undefined, forEach: repeat === 'for_each' ? event.target.value : undefined })} />
							{repeatIssue ? <small className="schema-field-error">{repeatIssue}</small> : <small className="field-help">{repeat === 'count' ? 'Use count.index in values to tell the copies apart.' : 'A map or set of strings; use each.key and each.value in values.'} Other resources then refer to one instance, such as {resourceDefinition(resource).type}.{resource.terraformName ?? 'name'}[0].</small>}
						</label>}
					</>}
				</fieldset>

				<fieldset className="meta-group">
					<legend>Depends on</legend>
					{coded.has('depends_on') ? inCode('depends_on') : <>
						{!!meta.dependsOn?.length && <ul className="meta-chips" aria-label="Resources this waits for">{meta.dependsOn.map(id => { const target = nameOf(id); return <li key={id}><span>{target ? target.name : 'Missing resource'}</span><small>{target ? resourceDefinition(target).type : id}</small><button type="button" aria-label={'Stop waiting for ' + (target?.name ?? id)} onClick={() => write({ ...meta, dependsOn: meta.dependsOn?.filter(item => item !== id) })}><X size={12} aria-hidden="true" /></button></li>; })}</ul>}
						<select aria-label="Add a resource this waits for" value="" disabled={!others.length} onChange={event => { if (event.target.value) { write({ ...meta, dependsOn: [...meta.dependsOn ?? [], event.target.value] }); } }}>
							<option value="">{others.length ? 'Wait for another resource…' : 'No other resources on the canvas'}</option>
							{others.map(item => <option key={item.id} value={item.id}>{resourceTitle(item, architecture)} · {resourceDefinition(item).type}</option>)}
						</select>
						<small className="field-help">Only for a dependency Terraform cannot see. A reference (such as subnet_id) already orders resources.</small>
					</>}
				</fieldset>

				{!isModule && <fieldset className="meta-group">
					<legend>Provider configuration</legend>
					{coded.has('provider') ? inCode('provider') : <>
						<select aria-label="Provider configuration" value={meta.provider ?? ''} onChange={event => { if (event.target.value === ':other') { setProviderDraft(providerName + '.'); return; } write({ ...meta, provider: event.target.value || undefined }); }}>
							<option value="">Default ({providerName})</option>
							{configs.map(config => <option key={config} value={config}>{config}</option>)}
							<option value={':other'}>Another configuration…</option>
						</select>
						{providerDraft && <div className="meta-ignore-add">
							<input aria-label="Provider configuration name" value={providerDraft} spellCheck={false} aria-invalid={!!providerIssue || undefined} onChange={event => setProviderDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !providerIssue && providerDraft.trim()) { event.preventDefault(); write({ ...meta, provider: providerDraft.trim() }); setProviderDraft(''); } if (event.key === 'Escape') { setProviderDraft(''); } }} />
							<button type="button" className="quiet-button" disabled={!!providerIssue || !providerDraft.trim() || providerDraft.trim().endsWith('.')} onClick={() => { write({ ...meta, provider: providerDraft.trim() }); setProviderDraft(''); }}>Use</button>
						</div>}
						{providerIssue ? <small className="schema-field-error">{providerIssue}</small>
							: missingConfig ? <small className="schema-field-error">No provider block declares {missingConfig}. Add provider "{missingConfig.split('.')[0]}" {'{'} alias = "{missingConfig.split('.')[1] ?? ''}" {'}'} to providers.tf, or plan fails.</small>
							: <small className="field-help">Which provider block creates this resource. Use an alias for a second subscription, account, project or region; each alias is a provider block with alias = "name".</small>}
					</>}
				</fieldset>}

				{!isModule && <fieldset className="meta-group">
					<legend>Lifecycle</legend>
					{coded.has('lifecycle') ? inCode('lifecycle') : <>
						<label className="meta-check"><input type="checkbox" checked={!!lifecycle.preventDestroy} onChange={event => setLifecycle({ preventDestroy: event.target.checked })} /><span><strong>prevent_destroy</strong><small>Plans that would destroy this resource fail. Use it for data you cannot lose.</small></span></label>
						<label className="meta-check"><input type="checkbox" checked={!!lifecycle.createBeforeDestroy} onChange={event => setLifecycle({ createBeforeDestroy: event.target.checked })} /><span><strong>create_before_destroy</strong><small>When a change forces replacement, the new one is created first.</small></span></label>
						<div className="meta-ignore">
							<span className="meta-label">ignore_changes</span>
							{!!ignore.length && <ul className="meta-chips" aria-label="Arguments Terraform ignores">{ignore.map(entry => <li key={entry}><code>{entry}</code><button type="button" aria-label={'Stop ignoring ' + entry} onClick={() => setLifecycle({ ignoreChanges: ignore.filter(item => item !== entry) })}><X size={12} aria-hidden="true" /></button></li>)}</ul>}
							<div className="meta-ignore-add">
								<input aria-label="Argument to ignore" list={'meta-fields-' + resource.id} value={ignoreDraft} placeholder="tags" spellCheck={false} onChange={event => setIgnoreDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addIgnore(); } }} />
								<button type="button" className="quiet-button" disabled={!ignoreDraft.trim() || !!ignoreChangesIssue(ignoreDraft.split(',').map(entry => entry.trim()).filter(Boolean))} onClick={addIgnore}>Add</button>
							</div>
							<datalist id={'meta-fields-' + resource.id}>{fieldNames.filter(name => !ignore.includes(name)).map(name => <option key={name} value={name} />)}</datalist>
							{ignoreIssue ? <small className="schema-field-error">{ignoreIssue}</small> : <small className="field-help">Changes made outside Terraform to these arguments are kept, for example tags set by a policy.</small>}
						</div>
					</>}
				</fieldset>}
			</div>
		</details>
	);
}
