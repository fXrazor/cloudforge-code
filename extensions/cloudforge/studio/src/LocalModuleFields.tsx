import type { Dispatch } from 'react';
import type { Action, Architecture, Resource } from './model.ts';
import type { HostModuleInspection } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { SchemaField } from './SchemaField.tsx';
import { eligibleReferenceTargets } from './fieldBindings.ts';
import { inputAccess, inputPatch, localKey, type LocalValue } from './localInputs.ts';

export function LocalModuleFields({ resource, architecture, dispatch, inspection, revision, caller, onManageVariables, liveSchemas }: {
	resource: Resource; architecture: Architecture; dispatch: Dispatch<Action>; inspection: HostModuleInspection;
	revision?: string; caller?: FileResourceValues; onManageVariables?: () => void; liveSchemas?: LiveSchemaMap;
}) {
	if (inspection.status !== 'local') { return <p className="field-help">External source. Input details are unavailable offline.</p>; }
	const fields = [...inspection.variables].sort((a, b) => Number(b.required) - Number(a.required));
	return <>
		<p className="field-help">Changes affect the module call only. Child source is read-only. Direct uses shown here may not include every dependency.</p>
		{fields.map(field => {
			const name = field.name;
			const uses = inspection.directBindings?.filter(item => item.input === name) ?? [];
			const reason = inputAccess(resource, inspection, revision, caller, field);
			const usage = uses.length > 0 && <small className="field-help">Used by {uses.map(item => item.address + '.' + item.path).join(', ')}</small>;
			if (reason) {
				return <div key={name}><strong>{name}</strong> <small>{field.typeExpr}</small>
					<p className="field-help">{reason}</p>{usage}</div>;
			}
			const first = uses[0];
			let attrs = getDef(first.address.split('.')[0])?.attributes;
			let native: AttrDef | undefined;
			for (const part of first.path.split('.')) {
				native = attrs?.find(attr => attr.name === part);
				attrs = native?.children;
			}
			if (native?.sensitive || native?.readOnly || (native && native.type !== field.typeExpr)) { return <p key={name}>{name} · Protected child field</p>; }
			const definition: AttrDef = {
				...native,
				name, type: field.typeExpr === 'bool' ? 'bool' : 'string',
				required: field.required, description: field.description ?? native?.description ?? '',
			};
			const original = caller?.attributes[name];
			const draft = resource.localModuleEdits?.source === inspection.source ? resource.localModuleEdits.values[name] : undefined;
			const selected = draft !== undefined ? draft : (original?.kind === 'literal' ? original.value : undefined);
			const value = typeof selected === 'boolean' || typeof selected === 'string' ? String(selected) : '';
			const variable = draft === null ? resource.fieldBindings?.[localKey(name)] : undefined;
			const ref = draft === null ? resource.resourceRefs?.[localKey(name)]?.refs[0] : undefined;
			const save = (next?: LocalValue) => dispatch({ type: 'update', id: resource.id, patch: inputPatch(resource, name, next) });
			return <div key={name}>
				<SchemaField name={name} owner={resource.id} value={value} definition={definition}
					onChange={text => save(definition.type === 'bool' ? (text === '' ? undefined : text === 'true') : text)}
					variables={architecture.variables} binding={variable} onManageVariables={onManageVariables}
					onBind={(variableId, path) => save(variableId ? { variableId, path } : undefined)}
					resourceReference={{ architecture, resource, binding: ref ? { refs: [ref] } : undefined,
						candidates: eligibleReferenceTargets(architecture, resource, definition, liveSchemas),
						onSelect: refs => save(refs?.[0]) }}/>
				{usage}
				{draft !== undefined ? <button type="button" className="quiet-button" onClick={() => save()}>Reset input</button>
					: !original && field.hasDefault && <small className="field-help">Uses the module default</small>}
			</div>;
		})}
	</>;
}
