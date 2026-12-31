/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState, type Dispatch } from 'react';
import type { Action, Architecture, Resource } from './model.ts';
import { bindingKey, cyclicReferenceTargets, eligibleReferenceTargets } from './fieldBindings.ts';
import { exportedAttributes } from './outputs.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { wholeNetworkVariable, renameNetworkReference } from './networkExpression.ts';
import { VariablePicker } from './VariablePicker.tsx';
import { SchemaField } from './SchemaField.tsx';
import { libraryIconPath } from './iconLibrary.ts';
import { azureVmPilot, subnetFields, inputKey, moduleKind, type ModuleField, type ReadyModule } from './readyModules.ts';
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

function NetworkVariable({ architecture, item, raw, name, save }: {
	architecture: Architecture; item: ReadyModule; raw: string; name: string; save: (raw: string) => void;
}) {
	const [pending, stage] = useState<string>();
	const variables = architecture.variables ?? [];
	const current = variables.find(v => v.name === name);
	const options = variables.flatMap(variable => {
		if (variable.sensitive || variable.ephemeral || !['object', 'any'].includes(variable.type)) { return []; }
		const value = variable.value !== undefined ? variable.value : variable.defaultValue;
		const rows = value ? subnetFields(item, JSON.stringify(value)) : [];
		return rows && rows.length ? [{ variable, rows }] : [];
	});
	const selected = options.find(o => o.variable.id === (pending ?? current?.id));
	return <div className="schema-field">
		<strong>Network interfaces</strong>
		<code>{raw.slice(1)}</code>
		{selected && <ul>{selected.rows.map(row =>
			<li key={JSON.stringify([row.nicKey, row.ipKey])}>{row.nic} · {row.ip} · {row.value || 'Subnet not set'}</li>)}</ul>}
		<p className="field-help">This variable supplies the entire network. {selected?.variable.value === undefined ? 'Defaults may be overridden.' : 'Values shown are from this project.'}</p>
		{current && !current.sensitive && !current.ephemeral && options.length > 0 && <VariablePicker name="network_interfaces"
			variables={options.map(({ variable }) => ({ ...variable, value: undefined, defaultValue: undefined }))}
			selectedId={pending ?? current.id} onSelect={id => stage(id === current.id ? undefined : id)}/>}
		{pending && selected && <>
			<p className="field-help">Use var.{selected.variable.name} for all interfaces on this VM, including IP addresses and security settings. The original variable stays unchanged.</p>
			<button type="button" className="quiet-button" onClick={() => save(renameNetworkReference(raw, 'var.' + name, 'var.' + selected.variable.name))}>Apply network change</button>
			<button type="button" className="quiet-button" onClick={() => stage(undefined)}>Cancel</button>
		</>}
	</div>;
}

function NetworkFields({ rows, save, editMap, resource, architecture, liveSchemas, expression }: {
	resource: Resource; architecture: Architecture; liveSchemas?: LiveSchemaMap; expression: boolean;
	rows: ReturnType<typeof subnetFields>; save: (raw: string) => void; editMap: () => void;
}) {
	const [draft, stage] = useState<{ index: number; value: string; reference?: string }>();
	const definition = { name: 'private_ip_subnet_resource_id', type: 'string' as const, required: false,
		description: 'Azure resource ID of the subnet for this IP configuration.', refTypes: ['azurerm_subnet'], refAttr: 'id' };
	const candidates = expression ? eligibleReferenceTargets(architecture, resource, definition, liveSchemas)
		.filter(c => /^(?:data\.)?azurerm_subnet\.[\w-]+\.id$/.test(c.expression) && !c.resource.meta?.count && !c.resource.meta?.forEach) : [];
	const variables = architecture.variables?.filter(v => !v.sensitive && v.type === 'string') ?? [];
	const canApply = draft?.reference
		? variables.some(v => 'var.' + v.name === draft.reference) || candidates.some(c => c.expression === draft.reference)
		: !!draft?.value.trim();
	function field(row: typeof rows[number], index: number) {
		const reference = draft ? draft.reference : row.reference;
		const variable = variables.find(v => 'var.' + v.name === reference);
		const target = candidates.find(c => c.expression === reference);
		if (reference && !variable && !target) {
			return <p className="field-help">Configured in Terraform · <code>{reference}</code>. Reconnect this value before editing.</p>;
		}
		function select(next?: string) {
			stage(next === row.reference && !row.value ? undefined : { index, value: '', reference: next });
		}
		return <SchemaField name={definition.name} definition={definition} value={draft?.value ?? row.value}
			onChange={value => stage(!row.reference && value === row.value ? undefined : { index, value })}
			variables={variables} binding={variable && { variableId: variable.id }}
			onBind={expression ? id => {
				const selected = variables.find(v => v.id === id);
				if (!id || selected) { select(selected ? 'var.' + selected.name : undefined); }
			} : undefined}
			resourceReference={expression ? { resource, architecture, candidates,
				binding: target && { refs: [{ resourceId: target.resource.id, attribute: target.attribute }] },
				onSelect: refs => select(candidates.find(c => c.resource.id === refs?.[0]?.resourceId)?.expression),
			} : undefined}/>;
	}
	return <>
		{rows.map((row, index) => <details key={JSON.stringify([row.nicKey, row.ipKey])} className="form-section" open>
			{draft && draft.index !== index ? <summary>{row.nic} · {row.ip}</summary> : <>
				<summary><img width={16} height={16} alt="" src={'./assets/' + libraryIconPath('azure-network-interfaces')}/> {row.nic === row.nicKey ? row.nic : row.nic + ' (' + row.nicKey + ')'} · {row.ip === row.ipKey ? row.ip : row.ip + ' (' + row.ipKey + ')'}</summary>
				{field(row, index)}
				{draft && <>
					<p className="field-help">This changes the subnet for {row.nic} / {row.ip}. The VM can also inherit its parent subscription from the first subnet.</p>
					<button type="button" className="quiet-button" disabled={!canApply} onClick={() => save(row.update(draft.value, draft.reference))}>Apply subnet change</button>
					<button type="button" className="quiet-button" onClick={() => stage(undefined)}>Cancel</button>
				</>}
			</>}
		</details>)}
		{!draft && <button type="button" className="quiet-button" onClick={editMap}>{expression ? 'View network expression' : 'Edit full network input'}</button>}
	</>;
}

export function ModuleFields({ resource, item, architecture, dispatch, liveSchemas }: {
	resource: Resource; item: ReadyModule; architecture: Architecture; dispatch: Dispatch<Action>; liveSchemas?: LiveSchemaMap;
}) {
	const [wholeMap, setWholeMap] = useState(false);
	const [query, setQuery] = useState('');
	const [choosing, setChoosing] = useState('');
	const inputs = Object.entries(item.inputs);
	const shown = inputs.filter(([name, field]) => (name + ' ' + field.description).toLowerCase().includes(query.trim().toLowerCase()));
	const blocked = choosing ? cyclicReferenceTargets(architecture, resource.id) : undefined;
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
		const network = name === 'network_interfaces' && raw && !hidden && !ref && !resource.meta?.count &&
			!resource.meta?.forEach && !field.sensitive && !resource.fieldBindings?.[id] && azureVmPilot(item);
		const variable = network && wholeNetworkVariable(raw);
		if (variable) {
			return <NetworkVariable key={raw} architecture={architecture} item={item} name={variable} raw={raw} save={save}/>;
		}
		const rows = network ? subnetFields(item, raw) : [];
		if (rows.length && !wholeMap) {
			return <div key={name} className="form-section">
				<strong>Network interfaces</strong>
				{expression && <p className="field-help">Only directly mapped subnets are shown. Calculated settings stay in Terraform.</p>}
				<NetworkFields resource={resource} architecture={architecture} liveSchemas={liveSchemas} expression={!!expression} key={raw} rows={rows} save={save} editMap={() => setWholeMap(true)}/>
			</div>;
		}
		if (rows.length && expression) {
			return <div key={name} className="module-input">
				<button type="button" className="quiet-button" onClick={() => setWholeMap(false)}>Show subnet fields</button>
				<code>{expression}</code>
			</div>;
		}
		return <div key={name} className="module-input">
			{!!rows.length && <button type="button" className="quiet-button" onClick={() => setWholeMap(false)}>Show subnet fields</button>}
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
					{!field.sensitive && architecture.resources.filter(r => !blocked?.has(r.id) && !r.meta?.count && !r.meta?.forEach).map(r =>
						<optgroup key={r.id} label={resourceIdentity(r)}>{exportedAttributes(r, liveSchemas).filter(a => !a.sensitive).map(a =>
							<option key={a.name} value={JSON.stringify([r.id,a.name])}>{resourceIdentity(r)}.{a.name}</option>)}</optgroup>)}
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
