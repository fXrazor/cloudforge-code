/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useMemo, useState, type Dispatch } from 'react';
import type { Action, Architecture, Resource } from './model.ts';
import { bindingKey, cyclicReferenceTargets, eligibleReferenceTargets, variableBindingExpression, type ResourceRefEntry } from './fieldBindings.ts';
import { exportedAttributes } from './outputs.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import { wholeNetworkVariable, renameNetworkReference } from './networkExpression.ts';
import { VariablePicker } from './VariablePicker.tsx';
import { SchemaField } from './SchemaField.tsx';
import { libraryIconPath } from './iconLibrary.ts';
import { azureVmPilot, subnetFields, inputKey, moduleKind, type ModuleField, type ReadyModule } from './readyModules.ts';
import { isSensitiveProperty, type VariableDefinition } from './variables.ts';
import { moduleShape } from './moduleShape.ts';
import { ModuleInputSections } from './ModuleInputSections.tsx';
import { ResourceReferencePicker } from './ResourceReferencePicker.tsx';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import { ModuleContents } from './ModuleImport.tsx';
import type { LiveSchemaMap } from './liveSchema.ts';

function JsonInput({ raw, field, name, save }: { raw?: string; field: ModuleField; name: string; save: (raw?: string) => void }) {
	const type = moduleKind(field);
	const [draft, setDraft] = useState<string>();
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

export function ModuleFields({ resource, item, architecture, dispatch, liveSchemas, onManageVariables }: {
	resource: Resource; item: ReadyModule; architecture: Architecture; dispatch: Dispatch<Action>; liveSchemas?: LiveSchemaMap; onManageVariables?: () => void;
}) {
	const [wholeMap, setWholeMap] = useState(false);
	const inputs = Object.entries(item.inputs).map(([name, field]) => ({ ...field, name }));
	const candidates = useMemo(() => {
		const blocked = cyclicReferenceTargets(architecture, resource.id);
		return architecture.resources.flatMap(target => blocked.has(target.id) || target.meta?.count || target.meta?.forEach ? [] :
			exportedAttributes(target, liveSchemas).filter(attr => !attr.sensitive).map(attr => ({
				resource: target, attribute: attr.name, expression: resourceIdentity(target) + '.' + attr.name,
			})));
	}, [architecture, resource.id, liveSchemas]);
	function row(field: ModuleField & { name: string }) {
		const name = field.name;
		function select(refs?: ResourceRefEntry[]) {
			const selected = refs?.[0];
			const candidate = selected && candidates.find(c => c.resource.id === selected.resourceId && c.attribute === selected.attribute);
			if (candidate) { save(undefined, candidate.resource, candidate.attribute); }
		}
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
		}
		const hidden = resource.setInFile?.includes(id);
		const network = name === 'network_interfaces' && raw && !hidden && !ref && !resource.meta?.count &&
			!resource.meta?.forEach && !field.sensitive && !resource.fieldBindings?.[id] && azureVmPilot(item);
		const networkVariable = network && wholeNetworkVariable(raw);
		if (networkVariable) {
			return <NetworkVariable key={raw} architecture={architecture} item={item} name={networkVariable} raw={raw} save={save}/>;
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
			return <>
				<button type="button" className="quiet-button" onClick={() => setWholeMap(false)}>Show subnet fields</button>
				<code>{expression}</code>
			</>;
		}
		const sensitive = isSensitiveProperty(name, field.sensitive);
		if (hidden || sensitive) {
			return <div className="schema-field">
				<strong>{name}{field.required && ' · required'}</strong>
				{hidden || (raw && !raw.startsWith('=var.')) ? <p className="field-help">Protected value set in Terraform.</p> : <>
					<p className="field-help">Use a sensitive variable for this input.</p>
					<VariablePicker name={name} sensitiveField variables={architecture.variables?.filter(v => v.sensitive) ?? []}
						selectedId={architecture.variables?.find(v => raw === '=var.' + v.name)?.id} onManageVariables={onManageVariables}
						onSelect={(id, path) => bind(id, path)}/>
					{raw && <button className="quiet-button" type="button" onClick={() => save()}>Unset</button>}
				</>}
			</div>;
		}
		function bind(variableId?: string, path?: string[]) {
			const variable = architecture.variables?.find(v => v.id === variableId);
			if (variable) { save('=' + variableBindingExpression(variable, { variableId: variable.id, path })); }
			else if (!variableId && expression && !ref) { save(); }
		}
		const shape = moduleShape(field.type?.replace(/^\$\{(.*)\}$/s, '$1'));
		const kind = moduleKind(field);
		const definition: AttrDef = {
			name, description: field.description ?? '', required: field.required,
			type: kind === 'bool' || kind === 'string' || kind === 'number' || kind === 'map' ? kind
				: kind === 'list' || kind === 'set' ? 'list' : 'json',
			literalShape: shape,
		};
		const parts = !ref && expression?.match(/^var\.([\w-]+)((?:\.[\w-]+)*)$/);
		const variable = parts && architecture.variables?.find(v => v.name === parts[1]);
		let value = !raw || expression ? '' : raw;
		if (value && kind === 'string') {
			try { value = String(JSON.parse(value) ?? ''); }
			catch { return <p className="field-help">{name} · Check this value in Terraform.</p>; }
		}
		const configured = expression && !variable ? {
			expression, architecture, onUnlink: () => save(), onManageVariables,
			onChange: (text: string) => save('=' + text),
			onSaveVariable: (variable: VariableDefinition) => dispatch({ type: 'saveVariable', variable }),
		} : undefined;
		function change(text: string) {
			if (kind === 'string') { save(JSON.stringify(text)); }
			else if (kind === 'number') { save(text && Number.isFinite(Number(text)) ? JSON.stringify(Number(text)) : undefined); }
			else { save(text || undefined); }
		}
		// A type beyond the safe structural parser keeps the existing validated JSON editor.
		const fallback = !shape && !configured && !variable;
		return <>
			{!!rows.length && <button type="button" className="quiet-button" onClick={() => setWholeMap(false)}>Show subnet fields</button>}
			{fallback ? <div className="schema-field">
				<div className="schema-field-heading">
					<strong>{name}{field.required && ' · required'}</strong>
					<div className="field-value-mode">
						<ResourceReferencePicker architecture={architecture} name={name} candidates={candidates} selected={[]} onSelect={select}/>
						<VariablePicker name={name} variables={architecture.variables ?? []} onManageVariables={onManageVariables} onSelect={bind}/>
					</div>
				</div>
				<JsonInput name={name} field={field} raw={raw} save={save}/>
				{field.description && <details><summary>Help</summary><p>{field.description}</p></details>}
			</div> : <SchemaField owner={resource.id} name={name} definition={definition} value={value}
				onChange={change} onUnset={() => save()} variables={architecture.variables}
				binding={variable ? { variableId: variable.id, path: parts && parts[2] ? parts[2].slice(1).split('.') : undefined } : undefined}
				onBind={bind} onManageVariables={onManageVariables} terraform={configured}
				resourceReference={{ architecture, resource, candidates, onSelect: select }}/>}
			{raw && !configured && <button type="button" className="quiet-button" onClick={() => save()}>Unset</button>}
			{!raw && !ref && field.default != null && <small className="field-help">Module default · {JSON.stringify(field.default).slice(0, 100)}</small>}
		</>;
	}
	return <>
		<details className="form-section">
			<summary>{item.name}<span className="schema-type">{item.version}</span></summary>
			<div className="form-section-body">
				<p className="field-help">External module by {item.publisher} · {item.license}</p>
				<ModuleContents item={item}/>
			</div>
		</details>
		<ModuleInputSections fields={inputs} render={row}/>
	</>;
}
