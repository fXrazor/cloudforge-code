/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch } from 'react';
import type { Action, Architecture, Resource } from './model.ts';
import { bindingKey, eligibleReferenceTargets } from './fieldBindings.ts';
import { moduleInputDefinition } from './referenceInference.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { inputKey, moduleKind, type ModuleField, type ReadyModule } from './readyModules.ts';
import { ModuleContents } from './ModuleImport.tsx';
import type { LiveSchemaMap } from './liveSchema.ts';

function Literal({ raw, field, name, save }: { raw?: string; field: ModuleField; name: string; save: (raw?: string) => void }) {
	const type = moduleKind(field);
	const [draft, setDraft] = useState<string>();
	const placeholder = field.default == null ? 'Not set' : 'Default: ' + JSON.stringify(field.default).slice(0, 100);
	if (type === 'bool') {
		return <select aria-label={name} value={raw ?? ''} onChange={event => save(event.target.value || undefined)}>
			<option value="">Not set</option><option value="true">Yes</option><option value="false">No</option>
		</select>;
	}
	if (type === 'string' || type === 'number') {
		return <input aria-label={name} type={type === 'number' ? 'number' : 'text'} step={type === 'number' ? 'any' : undefined}
			placeholder={placeholder} value={raw ? String(JSON.parse(raw) ?? '') : ''}
			onChange={event => save(!event.target.value ? undefined : JSON.stringify(type === 'number' ? event.target.valueAsNumber : event.target.value))}/>;
	}
	const list = type === 'list' || type === 'set';
	return <>
		<textarea aria-label={name} rows={3} spellCheck={false} aria-invalid={draft !== undefined}
			placeholder={list ? 'JSON array, e.g. ["one", "two"]' : 'JSON object, e.g. {"env": "dev"}'}
			value={draft ?? raw ?? ''} onChange={event => {
				const text = event.target.value;
				if (!text.trim()) { setDraft(undefined); save(); return; }
				try {
					const parsed: unknown = JSON.parse(text);
					if (parsed && typeof parsed === 'object' && Array.isArray(parsed) === list) { setDraft(undefined); save(text); return; }
				} catch { /* Keep the incomplete edit local. */ }
				setDraft(text);
			}}/>
		{draft !== undefined && <span role="alert">Not saved. Enter a JSON {list ? 'array' : 'object'}. <button type="button" onClick={() => setDraft(undefined)}>Discard edit</button></span>}
	</>;
}

export function ModuleFields({ resource, item, architecture, dispatch, liveSchemas }: {
	resource: Resource; item: ReadyModule; architecture: Architecture; dispatch: Dispatch<Action>; liveSchemas?: LiveSchemaMap;
}) {
	const [query, setQuery] = useState('');
	const [choosing, setChoosing] = useState('');
	const inputs = Object.entries(item.inputs);
	const shown = inputs.filter(([name, field]) => (name + ' ' + field.description).toLowerCase().includes(query.trim().toLowerCase()));
	function row([name, field]: [string, ModuleField]) {
		const key = inputKey(name);
		const id = bindingKey({ kind: 'setting', name: key });
		const ref = resource.resourceRefs?.[id]?.refs[0];
		const source = ref && architecture.resources.find(r => r.id === ref.resourceId);
		const raw = resource.settings[key];
		const expression = ref ? (source ? resourceIdentity(source) + '.' + ref.attribute : 'Missing reference') : raw?.startsWith('=') ? raw.slice(1) : undefined;
		function save(text?: string, target?: Resource, attribute?: string) {
			const settings = { ...resource.settings };
			const resourceRefs = { ...resource.resourceRefs };
			delete settings[key];
			delete resourceRefs[id];
			if (target && attribute) { resourceRefs[id] = { refs: [{ resourceId: target.id, attribute }] }; }
			else if (text) { settings[key] = text; }
			dispatch({ type: 'update', id: resource.id, patch: { settings, resourceRefs } });
			setChoosing('');
		}
		const hidden = resource.setInFile?.includes(id);
		const targets = choosing === name && !field.sensitive
			? eligibleReferenceTargets(architecture, resource, moduleInputDefinition(item.provider, name, field), liveSchemas).filter(candidate => !candidate.resource.meta?.count && !candidate.resource.meta?.forEach)
			: [];
		return <div key={name} className="module-input">
			<strong>{name}{field.required && ' · required'}</strong>
			<small>{moduleKind(field)}{field.sensitive && ' · sensitive'}</small>
			{hidden ? <p>Protected value set in Terraform.</p> : <>
				{expression ? <code>{expression}</code> : field.sensitive ? <p>Choose a sensitive variable.</p> :
					<Literal name={name} field={field} raw={raw} save={save}/>}
				<div className="module-actions">
					<button type="button" className="quiet-button" aria-expanded={choosing === name} onClick={() => setChoosing(choosing === name ? '' : name)}>Choose a value…</button>
					{(ref || raw) && <button className="quiet-button" type="button" onClick={() => save()}>Unset</button>}
				</div>
				{choosing === name && <select aria-label={'Reference for ' + name} value="" onChange={event => {
					const [target, attribute] = JSON.parse(event.target.value);
					if (target === null) { save('=var.' + attribute); }
					else { save(undefined, architecture.resources.find(r => r.id === target), attribute); }
				}}>
					<option value="" disabled>Variable or output</option>
					{architecture.variables?.filter(v => !field.sensitive || v.sensitive).map(v => <option key={v.id} value={JSON.stringify([null,v.name])}>var.{v.name}</option>)}
					{targets.map(candidate =>
						<option key={candidate.resource.id + ':' + candidate.attribute} value={JSON.stringify([candidate.resource.id, candidate.attribute])}>{resourceIdentity(candidate.resource)}.{candidate.attribute}</option>)}
				</select>}
			</>}
			{field.description && <details><summary>Help</summary><p>{field.description}</p></details>}
		</div>;
	}
	return <div className="module-fields">
		<strong>{item.name} · {item.version}</strong>
		<p>External module by {item.publisher} · {item.license}</p>
		<ModuleContents item={item}/>
		<label>Find an input<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
		{shown.filter(([, field]) => field.required).map(row)}
		<details open={!!query || !inputs.some(([, field]) => field.required)}>
			<summary>Optional inputs · {shown.filter(([,field]) => !field.required).length}</summary>
			{shown.filter(([,field]) => !field.required).map(row)}
		</details>
	</div>;
}
