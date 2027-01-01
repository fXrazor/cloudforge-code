import { useState, type Dispatch } from 'react';
import type { Action, Architecture, Resource } from './model.ts';
import type { HostModuleInspection } from './webviewBridge.ts';
import type { FileResourceValues } from './resourceValues.ts';
import type { LiveSchemaMap } from './liveSchema.ts';
import { getDef, type AttrDef } from './cloudlab-core/catalog/index.ts';
import { ModuleInputSections } from './ModuleInputSections.tsx';
import { SchemaField } from './SchemaField.tsx';
import { eligibleReferenceTargets } from './fieldBindings.ts';
import { moduleShape, memberShape } from './moduleShape.ts';
import { matchesLiteral, affectedResources, formatUse, reviewUses, reversible, type InputUse, inputDecision, inputAccess, inputPatch, localKey, type LocalValue } from './localInputs.ts';

interface Props {
	resource: Resource; architecture: Architecture; dispatch: Dispatch<Action>; inspection: HostModuleInspection;
	revision?: string; caller?: FileResourceValues; onManageVariables?: () => void; liveSchemas?: LiveSchemaMap;
}

export function LocalModuleFields(props: Props) {
	const { inspection, resource, revision, caller } = props;
	if (inspection.status !== 'local') { return <p className="field-help">External source. Input details are unavailable offline.</p>; }
	return <>
		<div className="form-section-body"><p className="field-help">Changes affect the module call only. Child source is read-only. Terraform may find additional dependencies.</p></div>
		<ModuleInputSections fields={inspection.variables} render={field => {
			const name = field.name;
			const uses = reviewUses(inspection, name);
			const reason = inputAccess(resource, inspection, revision, caller, field);
			const usage = uses.length > 0 && <small className="field-help">Used by {uses.map(item => item.address + ' · ' + formatUse(item)).join(', ')}</small>;
			if (reason) {
				return <div key={name}><strong>{name}</strong> <small>{field.sensitive ? 'Sensitive' : moduleShape(field.typeExpr)?.kind}</small>
					<p className="field-help">{reason}</p>{field.description && <details><summary>Help</summary>{field.description}</details>}{usage}</div>;
			}
			return <Input key={[resource.id, revision, inspection.moduleRevision, name, JSON.stringify(uses)].join(':')} {...props} field={field} uses={uses}/>;
		}}/>
	</>;
}

function Input({ resource, architecture, dispatch, inspection, caller, onManageVariables, liveSchemas, field, uses }: Props & {
	field: HostModuleInspection['variables'][number];
	uses: readonly InputUse[];
}) {
	const [pending, stage] = useState<{ value?: LocalValue; base: Resource }>();
	const name = field.name;
	const shape = moduleShape(field.typeExpr)!;
	const targets = affectedResources(uses);
	const structured = !['string', 'bool'].includes(shape.kind);
	let native: AttrDef | undefined;
	for (const first of uses) {
		let attrs = getDef(first.address.split('.').at(-2)!)?.attributes;
		let child: AttrDef | undefined;
		for (const part of first.path.split('.')) {
			child = attrs?.find(attr => attr.name === part);
			if (child?.sensitive || child?.readOnly) { return <p>{name} · Protected child field</p>; }
			attrs = child?.children;
		}
		if (!reversible(first)) { continue; }
		const member = memberShape(shape, first.inputPath)!;
		if (child && ['bool', 'string', 'number'].includes(member.kind) && child.type !== member.kind) {
			return <p>{name} · Incompatible child field</p>;
		}
		if (!structured && uses.filter(reversible).length === 1) { native = child; }
	}
	const definition: AttrDef = {
		...native, name,
		type: shape.kind === 'object' ? 'json' : shape.kind === 'list' || shape.kind === 'set' ? 'list'
			: shape.kind === 'map' ? 'map' : shape.kind === 'number' ? 'number' : shape.kind === 'bool' ? 'bool' : 'string',
		literalShape: shape, required: field.required, description: field.description ?? native?.description ?? '',
	};
	const original = caller?.attributes[name];
	const saved = resource.localModuleEdits?.source === inspection.source ? resource.localModuleEdits.values[name] : undefined;
	const unchanged = original?.kind === 'literal' && matchesLiteral(saved, original.value);
	const current = saved === null ? resource.fieldBindings?.[localKey(name)] ?? resource.resourceRefs?.[localKey(name)]?.refs[0] : saved;
	const selected = pending ? pending.value : typeof current === 'object' && 'literal' in current
		? { json: JSON.stringify(current.literal) } : current;
	const variable = typeof selected === 'object' && 'variableId' in selected ? selected : undefined;
	const ref = typeof selected === 'object' && 'resourceId' in selected ? selected : undefined;
	const value = typeof selected === 'object' ? ('json' in selected ? selected.json : '')
		: selected !== undefined ? String(selected)
		: original?.kind !== 'literal' ? '' : structured ? JSON.stringify(original.value) : String(original.value);
	function save(next?: LocalValue, approved = false) {
		if ((pending && pending.base !== resource) || !inputDecision(field, uses, next, approved).commit) {
			stage({ value: next, base: pending?.base ?? resource });
			return;
		}
		dispatch({ type: 'update', id: resource.id, patch: inputPatch(resource, name, next ?? (original?.kind === 'literal'
			? { json: JSON.stringify(original.value) } : undefined)) });
		stage(undefined);
	}

	const stale = pending && pending.base !== resource;
	const issue = stale ? 'The module changed. Cancel and review the latest values.' :
		pending && inputDecision(field, uses, pending.value).error;
	return <div>
		<SchemaField name={name} owner={resource.id} value={value} definition={definition}
			onChange={text => save(structured ? { json: text } : definition.type === 'bool' ? (text === '' ? undefined : text === 'true') : text)}
			onUnset={() => save()}
			variables={architecture.variables} binding={variable} onManageVariables={onManageVariables}
			onBind={(variableId, path) => { if (variableId || variable) { save(variableId ? { variableId, path } : undefined); } }}
			resourceReference={{ architecture, resource, binding: ref ? { refs: [ref] } : undefined,
				candidates: eligibleReferenceTargets(architecture, resource, definition, liveSchemas),
				onSelect: refs => { if (refs?.length || ref) { save(refs?.[0]); } } }}/>
		{targets.length > 1 ? <div className="module-inspect-group">
			<strong>May affect {targets.length} resources</strong>
			<ul>{targets.map(address => <li key={address}><code>{address}</code>
				<small>{uses.filter(use => use.address === address).map(formatUse).join(', ')}</small></li>)}</ul>
		</div> : <small className="field-help">Used by {uses.map(use => use.address + ' · ' + formatUse(use)).join(', ')}</small>}
		{pending ? <>
			<p role="status" className="field-help">{issue ?? (pending.value === undefined ? 'Reset to the saved value or module default?' : 'Pending change. Review before applying.')}</p>
			<div className="module-actions">
				<button type="button" className="quiet-button" disabled={!!issue} onClick={() => save(pending.value, true)}>
					{targets.length > 1 ? 'Apply to ' + targets.length + ' resources' : 'Apply input'}
				</button>
				<button type="button" className="quiet-button" onClick={() => stage(undefined)}>Cancel</button>
			</div>
		</> : saved !== undefined && !unchanged ? <button type="button" className="quiet-button" onClick={() => save()}>Reset input</button>
			: !original && field.hasDefault && <small className="field-help">Uses the module default</small>}
	</div>;
}
