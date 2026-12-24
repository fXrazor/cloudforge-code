/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Braces, ChevronDown, ChevronUp, Copy, Network, Plus, Trash2, TriangleAlert, Info, CircleX, X, Wand2 } from 'lucide-react';
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { resourceAddress } from './resourceHierarchy.ts';
import { assignedDefinitionParameters, parameterMismatch, policyFindings, prettyJson, type Json, type PolicyFinding, type PolicyKind } from './policyDocuments.ts';
import { templatesFor, type PolicyTemplate } from './policyTemplates.ts';
import { resourceTitle } from './resourceNaming.ts';

type JsonObject = { [key: string]: Json };
const isObject = (value: Json | undefined): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
const asList = (value: Json | undefined): Json[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const strings = (value: Json | undefined) => asList(value).map(item => typeof item === 'string' ? item : JSON.stringify(item));
/** One value stays a string, several a list: the shape IAM and Azure documents use. */
const oneOrMany = (items: string[]): Json | undefined => items.length === 0 ? undefined : items.length === 1 ? items[0] : items;
const without = (object: JsonObject, ...names: string[]) => Object.fromEntries(Object.entries(object).filter(([name]) => !names.includes(name)));
/** Text typed into a value box: JSON when it parses (numbers, true, lists), else the text itself. */
const looseValue = (text: string): Json => { try { return JSON.parse(text) as Json; } catch { return text; } };
const looseText = (value: Json | undefined) => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);

export interface PolicyEditorProps {
	readonly resource: Resource;
	readonly attribute: string;
	readonly kind: PolicyKind;
	readonly architecture?: Architecture;
	readonly initial: Json | undefined;
	/** Other policy arguments of the same resource (an Azure rule's parameters). */
	readonly companion?: { readonly attribute: string; readonly value: Json | undefined };
	readonly startOn?: 'builder' | 'json' | 'library';
	readonly onApply: (value: Json | undefined, template?: PolicyTemplate) => void;
	readonly onVisualize?: (value: Json) => void;
	readonly onClose: () => void;
}

/**
 * The policy editor: a builder for the policy language, the JSON itself, and a library of
 * ready-made policies. The checks run on every change; Apply writes `jsonencode(...)`.
 */
export function PolicyEditor({ resource, attribute, kind, architecture, initial, companion, startOn, onApply, onVisualize, onClose }: PolicyEditorProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const hasBuilder = kind.dialect !== 'json' && kind.dialect !== 'azure-policy-metadata';
	const templates = useMemo(() => templatesFor(kind.dialect, kind.role), [kind]);
	const [tab, setTab] = useState<'builder' | 'json' | 'library'>(startOn === 'library' && templates.length || startOn === 'json' ? startOn : hasBuilder ? 'builder' : 'json');
	const [value, setValue] = useState<Json | undefined>(initial ?? starter(kind));
	const [text, setText] = useState(() => value === undefined ? '' : prettyJson(value));
	const [textError, setTextError] = useState('');
	const [template, setTemplate] = useState<PolicyTemplate>();

	useEffect(() => {
		const element = dialog.current;
		const previous = document.activeElement as HTMLElement | null;
		if (element && !element.open) { element.showModal(); }
		return () => { if (element?.open) { element.close(); } previous?.focus(); };
	}, []);

	const change = (next: Json | undefined) => { setValue(next); setText(next === undefined ? '' : prettyJson(next)); setTextError(''); };
	const editText = (next: string) => {
		setText(next);
		if (!next.trim()) { setValue(undefined); setTextError(''); return; }
		try { setValue(JSON.parse(next) as Json); setTextError(''); }
		catch (error) { setTextError(error instanceof Error ? error.message : 'Not valid JSON'); }
	};
	const findings: PolicyFinding[] = value === undefined ? [] : [
		...policyFindings(kind, value),
		...kind.dialect === 'azure-policy-rule' ? parameterMismatch(value, template?.azure?.parameters ?? companion?.value) : [],
	];
	const use = (item: PolicyTemplate) => { setTemplate(item); change(item.value); setTab(hasBuilder ? 'builder' : 'json'); };
	const references = useMemo(() => canvasReferences(architecture, resource), [architecture, resource]);
	const title = kind.label + ' · ' + resourceTitle(resource, architecture);

	return (
		<dialog ref={dialog} className="draft-save-dialog policy-editor" aria-labelledby="policy-editor-title" onCancel={event => { event.preventDefault(); onClose(); }}>
			<header className="draft-save-header">
				<div>
					<h2 id="policy-editor-title">{title}</h2>
					<p><code>{resourceDefinition(resource).type}.{attribute}</code> · {dialectHelp[kind.dialect]}{kind.role ? ' ' + roleHelp[kind.role] : ''}</p>
				</div>
				<button type="button" className="quiet-button" aria-label="Close policy editor" onClick={onClose}><X size={16} /></button>
			</header>
			<div className="policy-tabs" role="tablist" aria-label="Policy views">
				{hasBuilder && <button type="button" role="tab" aria-selected={tab === 'builder'} onClick={() => setTab('builder')}><Wand2 size={13} />Builder</button>}
				<button type="button" role="tab" aria-selected={tab === 'json'} onClick={() => setTab('json')}><Braces size={13} />JSON</button>
				{templates.length > 0 && <button type="button" role="tab" aria-selected={tab === 'library'} onClick={() => setTab('library')}><BookOpen size={13} />Library<span className="policy-count">{templates.length}</span></button>}
				<span className="spacer" />
				{onVisualize && value !== undefined && !textError && <button type="button" className="quiet-button" onClick={() => onVisualize(value)} title="Open this policy as a graph in JSON Crack"><Network size={13} />Open in JSON Crack</button>}
			</div>
			<div className="draft-save-body policy-editor-body">
				{tab === 'builder' && (textError
					? <p className="schema-field-error" role="alert">The JSON has an error ({textError}). Fix it on the JSON tab to use the builder.</p>
					: <Builder kind={kind} value={value} onChange={change} references={references} architecture={architecture} resource={resource} />)}
				{tab === 'json' && <div className="policy-json">
					<div className="policy-json-tools">
						<button type="button" className="quiet-button" disabled={!!textError || value === undefined} onClick={() => value !== undefined && setText(prettyJson(value))}>Format</button>
						<button type="button" className="quiet-button" disabled={!text} onClick={() => { void navigator.clipboard?.writeText(text); }}><Copy size={13} />Copy</button>
						<small className="field-help">Write Terraform references as {'${aws_s3_bucket.logs.arn}'}. IAM variables such as {'${aws:username}'} stay as they are.</small>
					</div>
					<textarea aria-label="Policy JSON" spellCheck={false} value={text} onChange={event => editText(event.target.value)} aria-invalid={!!textError || undefined} rows={18} />
					{textError && <small className="schema-field-error" role="alert">{textError}</small>}
				</div>}
				{tab === 'library' && <PolicyLibrary templates={templates} onUse={use} />}
			</div>
			<footer className="policy-editor-footer">
				<Findings findings={findings} />
				<div className="policy-editor-actions">
					{template && <small className="field-help">From the library: {template.title}{template.azure ? '. Apply also sets its parameters, mode and category.' : '.'}</small>}
					<button type="button" className="quiet-button" onClick={() => { onApply(undefined); onClose(); }}>Remove</button>
					<button type="button" className="quiet-button" onClick={onClose}>Cancel</button>
					<button type="button" className="primary-button" disabled={!!textError} onClick={() => { onApply(value, template); onClose(); }}>Apply</button>
				</div>
			</footer>
		</dialog>
	);
}

const dialectHelp: Record<PolicyKind['dialect'], string> = {
	'aws-iam': 'AWS IAM policy language.',
	'azure-policy-rule': 'Azure Policy rule: if a condition matches, then an effect.',
	'azure-policy-parameters': 'Azure Policy parameter definitions.',
	'azure-assignment-parameters': 'Values for the assigned definition\'s parameters.',
	'azure-policy-metadata': 'Azure Policy metadata, such as category and version.',
	'gcp-iam': 'Google Cloud IAM policy: role bindings.',
	json: 'A JSON document.',
};
const roleHelp: Record<NonNullable<PolicyKind['role']>, string> = {
	identity: 'An identity policy: it grants its holder access, so it has no Principal.',
	resource: 'A resource policy: each statement names who (Principal) may act on this resource.',
	trust: 'A trust policy: who may assume this role.',
};

function starter(kind: PolicyKind): Json | undefined {
	switch (kind.dialect) {
		case 'aws-iam': return { Version: '2012-10-17', Statement: [kind.role === 'trust' ? { Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' } : kind.role === 'resource' ? { Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: [], Resource: [] } : { Effect: 'Allow', Action: [], Resource: [] }] };
		case 'azure-policy-rule': return { if: { allOf: [{ field: 'type', equals: '' }] }, then: { effect: 'audit' } };
		case 'gcp-iam': return { bindings: [{ role: '', members: [] }] };
		default: return undefined;
	}
}

/** `${aws_s3_bucket.logs.arn}` choices for resources on the canvas. */
function canvasReferences(architecture: Architecture | undefined, resource: Resource): { label: string; value: string }[] {
	return (architecture?.resources ?? []).filter(item => item.id !== resource.id && item.provider === resource.provider && item.kind !== 'module').flatMap(item => {
		const address = resourceAddress(item);
		const type = resourceDefinition(item).type;
		const arn = '${' + address + '.arn}';
		if (item.provider === 'aws') { return type === 'aws_s3_bucket' ? [{ label: item.name + ' (bucket)', value: arn }, { label: item.name + ' (objects)', value: '${' + address + '.arn}/*' }] : [{ label: item.name + ' · ' + type, value: arn }]; }
		return [{ label: item.name + ' · ' + type, value: '${' + address + '.id}' }];
	});
}

function Findings({ findings }: { findings: readonly PolicyFinding[] }) {
	if (!findings.length) { return <p className="policy-findings-ok">No problems found.</p>; }
	return <ul className="policy-findings" aria-label="Policy checks">
		{findings.map((finding, index) => <li key={index} className={'is-' + finding.level}>{finding.level === 'error' ? <CircleX size={13} aria-hidden="true" /> : finding.level === 'warning' ? <TriangleAlert size={13} aria-hidden="true" /> : <Info size={13} aria-hidden="true" />}<span>{finding.message}</span></li>)}
	</ul>;
}

function PolicyLibrary({ templates, onUse }: { templates: readonly PolicyTemplate[]; onUse: (template: PolicyTemplate) => void }) {
	const [query, setQuery] = useState('');
	const needle = query.trim().toLowerCase();
	const shown = templates.filter(template => !needle || (template.title + ' ' + template.description + ' ' + template.category).toLowerCase().includes(needle));
	const categories = [...new Set(shown.map(template => template.category))];
	return <div className="policy-library">
		<input type="search" aria-label="Search policy library" placeholder="Search policies" value={query} onChange={event => setQuery(event.target.value)} />
		{categories.map(category => <section key={category}>
			<h3>{category}</h3>
			<ul>{shown.filter(template => template.category === category).map(template => <li key={template.id}>
				<div><strong>{template.title}</strong><small>{template.description}</small>{template.azure?.builtIn && <small className="faint">Same rule as built-in {template.azure.builtIn}</small>}</div>
				<button type="button" className="quiet-button" onClick={() => onUse(template)}>Use</button>
			</li>)}</ul>
		</section>)}
		{!shown.length && <p className="field-help">No policy matches.</p>}
	</div>;
}

interface BuilderProps {
	readonly kind: PolicyKind;
	readonly value: Json | undefined;
	readonly onChange: (value: Json | undefined) => void;
	readonly references: readonly { label: string; value: string }[];
	readonly architecture?: Architecture;
	readonly resource: Resource;
}

function Builder(props: BuilderProps) {
	switch (props.kind.dialect) {
		case 'aws-iam': return <IamBuilder {...props} />;
		case 'azure-policy-rule': return <AzureRuleBuilder {...props} />;
		case 'azure-policy-parameters': return <AzureParametersBuilder {...props} />;
		case 'azure-assignment-parameters': return <AssignmentValuesBuilder {...props} />;
		case 'gcp-iam': return <GcpBuilder {...props} />;
		default: return null;
	}
}

/** Chips with an input: Enter or comma adds, × removes. */
function ValueList({ label, values, onChange, suggestions, placeholder, extra }: { label: string; values: readonly string[]; onChange: (values: string[]) => void; suggestions?: readonly string[]; placeholder?: string; extra?: ReactNode }) {
	const [draft, setDraft] = useState('');
	const id = useMemo(() => 'policy-list-' + Math.random().toString(36).slice(2), []);
	const add = (text: string) => { const items = text.split(',').map(item => item.trim()).filter(item => item && !values.includes(item)); if (items.length) { onChange([...values, ...items]); } setDraft(''); };
	return <div className="policy-values">
		<span className="meta-label">{label}</span>
		{values.length > 0 && <ul className="meta-chips">{values.map(item => <li key={item}><code>{item}</code><button type="button" aria-label={'Remove ' + item} onClick={() => onChange(values.filter(entry => entry !== item))}><X size={12} aria-hidden="true" /></button></li>)}</ul>}
		<div className="policy-values-add">
			<input aria-label={'Add ' + label} list={suggestions?.length ? id : undefined} value={draft} placeholder={placeholder} spellCheck={false}
				onChange={event => { const next = event.target.value; if (next.endsWith(',')) { add(next.slice(0, -1)); } else { setDraft(next); } }}
				onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add(draft); } }} onBlur={() => draft.trim() && add(draft)} />
			{extra}
		</div>
		{suggestions?.length ? <datalist id={id}>{suggestions.filter(item => !values.includes(item)).map(item => <option key={item} value={item} />)}</datalist> : null}
	</div>;
}

const awsActions = ['*', 's3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:ListBucket', 's3:GetBucketLocation', 's3:*', 'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:BatchGetItem', 'dynamodb:BatchWriteItem', 'sqs:SendMessage', 'sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sns:Publish', 'sns:Subscribe', 'lambda:InvokeFunction', 'logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents', 'kms:Encrypt', 'kms:Decrypt', 'kms:GenerateDataKey', 'kms:DescribeKey', 'kms:*', 'secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret', 'ssm:GetParameter', 'ssm:GetParameters', 'ssm:GetParametersByPath', 'ec2:Describe*', 'ec2:StartInstances', 'ec2:StopInstances', 'ecr:GetAuthorizationToken', 'ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer', 'ecs:RunTask', 'ecs:DescribeTasks', 'events:PutEvents', 'cloudwatch:PutMetricData', 'xray:PutTraceSegments', 'sts:AssumeRole', 'sts:AssumeRoleWithWebIdentity', 'sts:TagSession', 'iam:PassRole', 'iam:GetRole'];
const awsConditionOperators = ['StringEquals', 'StringNotEquals', 'StringLike', 'StringNotLike', 'StringEqualsIgnoreCase', 'ArnEquals', 'ArnLike', 'ArnNotEquals', 'Bool', 'BoolIfExists', 'IpAddress', 'NotIpAddress', 'NumericLessThan', 'NumericLessThanEquals', 'NumericGreaterThan', 'NumericGreaterThanEquals', 'DateLessThan', 'DateGreaterThan', 'Null', 'ForAnyValue:StringEquals', 'ForAllValues:StringEquals', 'StringEqualsIfExists', 'ArnLikeIfExists'];
const awsConditionKeys = ['aws:SourceArn', 'aws:SourceAccount', 'aws:SecureTransport', 'aws:RequestedRegion', 'aws:PrincipalOrgID', 'aws:PrincipalArn', 'aws:PrincipalTag/team', 'aws:ResourceTag/environment', 'aws:RequestTag/environment', 'aws:SourceIp', 'aws:SourceVpc', 'aws:SourceVpce', 'aws:MultiFactorAuthPresent', 'aws:CalledVia', 'aws:ViaAWSService', 'sts:ExternalId', 's3:prefix', 's3:x-amz-server-side-encryption', 'kms:ViaService', 'kms:CallerAccount', 'ec2:ResourceTag/environment', 'token.actions.githubusercontent.com:sub', 'token.actions.githubusercontent.com:aud'];
const principalKinds = ['AWS', 'Service', 'Federated', 'CanonicalUser'] as const;

function IamBuilder({ kind, value, onChange, references }: BuilderProps) {
	const document = isObject(value) ? value : { Version: '2012-10-17', Statement: [] };
	const statements = asList(document.Statement).filter(isObject);
	const write = (next: JsonObject[]) => onChange({ ...document, Version: document.Version ?? '2012-10-17', Statement: next });
	const update = (index: number, next: JsonObject) => write(statements.map((item, position) => position === index ? next : item));
	const move = (index: number, by: number) => { const next = [...statements]; const [item] = next.splice(index, 1); next.splice(index + by, 0, item); write(next); };
	const blank: JsonObject = kind.role === 'identity' ? { Effect: 'Allow', Action: [], Resource: [] } : kind.role === 'trust' ? { Effect: 'Allow', Principal: { Service: '' }, Action: 'sts:AssumeRole' } : { Effect: 'Allow', Principal: { AWS: '' }, Action: [], Resource: [] };
	return <div className="policy-builder">
		<label className="policy-inline">Version
			<select value={String(document.Version ?? '2012-10-17')} onChange={event => onChange({ ...document, Version: event.target.value })}><option value="2012-10-17">2012-10-17 (current)</option><option value="2008-10-17">2008-10-17 (legacy)</option></select>
		</label>
		{statements.map((statement, index) => <IamStatement key={index} index={index} count={statements.length} statement={statement} role={kind.role ?? 'identity'} references={references}
			onChange={next => update(index, next)} onRemove={() => write(statements.filter((_, position) => position !== index))}
			onDuplicate={() => write([...statements.slice(0, index + 1), { ...structuredClone(statement), ...(typeof statement.Sid === 'string' && statement.Sid ? { Sid: statement.Sid + 'Copy' } : {}) }, ...statements.slice(index + 1)])}
			onMove={by => move(index, by)} />)}
		<button type="button" className="quiet-button policy-add" onClick={() => write([...statements, blank])}><Plus size={13} />Add statement</button>
	</div>;
}

function IamStatement({ statement, index, count, role, references, onChange, onRemove, onDuplicate, onMove }: { statement: JsonObject; index: number; count: number; role: NonNullable<PolicyKind['role']>; references: readonly { label: string; value: string }[]; onChange: (next: JsonObject) => void; onRemove: () => void; onDuplicate: () => void; onMove: (by: number) => void }) {
	const allow = statement.Effect !== 'Deny';
	const actionKey = statement.NotAction !== undefined ? 'NotAction' : 'Action';
	const resourceKey = statement.NotResource !== undefined ? 'NotResource' : 'Resource';
	const set = (name: string, next: Json | undefined) => onChange(next === undefined ? without(statement, name) : { ...statement, [name]: next });
	const swap = (from: string, to: string) => { const next: JsonObject = {}; for (const [name, item] of Object.entries(statement)) { next[name === from ? to : name] = item; } onChange(next); };
	const principal = statement.Principal;
	const everyone = principal === '*';
	const principals = isObject(principal) ? principal : {};
	const conditions = isObject(statement.Condition) ? statement.Condition : {};
	const conditionRows = Object.entries(conditions).flatMap(([operator, keys]) => isObject(keys) ? Object.entries(keys).map(([name, values]) => ({ operator, name, values: strings(values) })) : []);
	const writeConditions = (rows: { operator: string; name: string; values: string[] }[]) => {
		const next: JsonObject = {};
		for (const row of rows) { const group = isObject(next[row.operator]) ? next[row.operator] as JsonObject : {}; group[row.name] = oneOrMany(row.values) ?? ''; next[row.operator] = group; }
		set('Condition', Object.keys(next).length ? next : undefined);
	};
	return <fieldset className={'policy-statement ' + (allow ? 'is-allow' : 'is-deny')}>
		<legend>
			<span className="policy-effect" role="radiogroup" aria-label={'Effect of statement ' + (index + 1)}>
				{(['Allow', 'Deny'] as const).map(effect => <label key={effect}><input type="radio" name={'effect-' + index} checked={(statement.Effect ?? 'Allow') === effect} onChange={() => set('Effect', effect)} />{effect}</label>)}
			</span>
			<input className="policy-sid" aria-label={'Sid of statement ' + (index + 1)} placeholder="Statement ID (optional)" value={typeof statement.Sid === 'string' ? statement.Sid : ''} spellCheck={false} onChange={event => set('Sid', event.target.value || undefined)} />
			<span className="policy-statement-tools">
				<button type="button" aria-label="Move statement up" disabled={index === 0} onClick={() => onMove(-1)}><ChevronUp size={13} /></button>
				<button type="button" aria-label="Move statement down" disabled={index === count - 1} onClick={() => onMove(1)}><ChevronDown size={13} /></button>
				<button type="button" aria-label="Duplicate statement" onClick={onDuplicate}><Copy size={13} /></button>
				<button type="button" aria-label="Remove statement" onClick={onRemove}><Trash2 size={13} /></button>
			</span>
		</legend>
		{role !== 'identity' && <div className="policy-principal">
			<span className="meta-label">Principal</span>
			<label className="meta-check"><input type="checkbox" checked={everyone} onChange={event => set('Principal', event.target.checked ? '*' : { AWS: [] })} /><span>Everyone ("*")</span></label>
			{!everyone && principalKinds.map(name => (principals[name] !== undefined || name === 'AWS' || name === 'Service') && <ValueList key={name} label={name} values={strings(principals[name])} placeholder={name === 'Service' ? 'lambda.amazonaws.com' : name === 'AWS' ? 'arn:aws:iam::111122223333:root' : name === 'Federated' ? 'cognito-identity.amazonaws.com' : ''}
				suggestions={name === 'Service' ? ['lambda.amazonaws.com', 'ec2.amazonaws.com', 'ecs-tasks.amazonaws.com', 'events.amazonaws.com', 'sns.amazonaws.com', 's3.amazonaws.com', 'cloudfront.amazonaws.com', 'logs.amazonaws.com', 'states.amazonaws.com', 'apigateway.amazonaws.com', 'codebuild.amazonaws.com', 'eks.amazonaws.com'] : name === 'AWS' ? references.map(item => item.value) : undefined}
				onChange={values => { const next = { ...principals }; if (values.length) { next[name] = oneOrMany(values)!; } else { delete next[name]; } set('Principal', Object.keys(next).length ? next : { AWS: [] }); }} />)}
			{!everyone && principals.Federated === undefined && role === 'trust' && <button type="button" className="literal-ghost" onClick={() => set('Principal', { ...principals, Federated: '' })}>Add a federated principal (OIDC or SAML)</button>}
		</div>}
		<ValueList label={actionKey === 'NotAction' ? 'NotAction (every action except)' : 'Action'} values={strings(statement[actionKey])} suggestions={awsActions} placeholder="s3:GetObject" onChange={values => set(actionKey, oneOrMany(values) ?? [])}
			extra={<button type="button" className="literal-ghost" onClick={() => swap(actionKey, actionKey === 'Action' ? 'NotAction' : 'Action')}>{actionKey === 'Action' ? 'Use NotAction' : 'Use Action'}</button>} />
		{(role !== 'trust' || statement.Resource !== undefined) && <ValueList label={resourceKey === 'NotResource' ? 'NotResource' : 'Resource'} values={strings(statement[resourceKey])} placeholder="arn:aws:s3:::my-bucket/*" suggestions={['*', ...references.map(item => item.value)]} onChange={values => set(resourceKey, oneOrMany(values) ?? [])}
			extra={references.length > 0 && <select aria-label="Use a canvas resource" value="" onChange={event => { if (event.target.value) { const current = strings(statement[resourceKey]); if (!current.includes(event.target.value)) { set(resourceKey, oneOrMany([...current, event.target.value])); } } }}>
				<option value="">Use a canvas resource…</option>{references.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
			</select>} />}
		<div className="policy-conditions">
			<span className="meta-label">Conditions</span>
			{conditionRows.map((row, position) => <div className="policy-condition" key={position}>
				<select aria-label="Condition operator" value={row.operator} onChange={event => writeConditions(conditionRows.map((item, at) => at === position ? { ...item, operator: event.target.value } : item))}>{[...new Set([row.operator, ...awsConditionOperators])].map(operator => <option key={operator}>{operator}</option>)}</select>
				<input aria-label="Condition key" list="policy-condition-keys" value={row.name} spellCheck={false} onChange={event => writeConditions(conditionRows.map((item, at) => at === position ? { ...item, name: event.target.value } : item))} />
				<input aria-label="Condition values" value={row.values.join(', ')} placeholder="value, value" spellCheck={false} onChange={event => writeConditions(conditionRows.map((item, at) => at === position ? { ...item, values: event.target.value.split(',').map(entry => entry.trim()).filter(Boolean) } : item))} />
				<button type="button" aria-label="Remove condition" onClick={() => writeConditions(conditionRows.filter((_, at) => at !== position))}><X size={12} /></button>
			</div>)}
			<datalist id="policy-condition-keys">{awsConditionKeys.map(name => <option key={name} value={name} />)}</datalist>
			<button type="button" className="literal-ghost" onClick={() => writeConditions([...conditionRows, { operator: 'StringEquals', name: 'aws:SourceAccount', values: [] }])}><Plus size={12} />Add condition</button>
		</div>
	</fieldset>;
}

const azureEffects = ['audit', 'deny', 'auditIfNotExists', 'deployIfNotExists', 'modify', 'append', 'denyAction', 'disabled', 'manual'];
const azureOperators = ['equals', 'notEquals', 'like', 'notLike', 'match', 'notMatch', 'contains', 'notContains', 'in', 'notIn', 'containsKey', 'notContainsKey', 'less', 'lessOrEquals', 'greater', 'greaterOrEquals', 'exists'];
const azureFields = ['type', 'location', 'name', 'fullName', 'kind', 'tags', "tags['environment']", "[concat('tags[', parameters('tagName'), ']')]", 'identity.type', 'Microsoft.Storage/storageAccounts/supportsHttpsTrafficOnly', 'Microsoft.Storage/storageAccounts/allowBlobPublicAccess', 'Microsoft.Storage/storageAccounts/minimumTlsVersion', 'Microsoft.Compute/virtualMachines/sku.name', 'Microsoft.Network/networkInterfaces/ipconfigurations[*].publicIpAddress.id', 'Microsoft.Network/networkSecurityGroups/securityRules[*].sourceAddressPrefix', 'Microsoft.KeyVault/vaults/enablePurgeProtection', 'Microsoft.Web/sites/httpsOnly', 'Microsoft.Sql/servers/minimalTlsVersion'];
const azureTypes = ['Microsoft.Resources/subscriptions/resourceGroups', 'Microsoft.Compute/virtualMachines', 'Microsoft.Storage/storageAccounts', 'Microsoft.Network/publicIPAddresses', 'Microsoft.Network/networkInterfaces', 'Microsoft.Network/networkSecurityGroups', 'Microsoft.Network/virtualNetworks', 'Microsoft.KeyVault/vaults', 'Microsoft.Web/sites', 'Microsoft.Sql/servers', 'Microsoft.ContainerService/managedClusters', 'Microsoft.Insights/diagnosticSettings'];

function AzureRuleBuilder({ value, onChange }: BuilderProps) {
	const rule = isObject(value) ? value : {};
	const then = isObject(rule.then) ? rule.then : {};
	const effect = typeof then.effect === 'string' ? then.effect : 'audit';
	const parameterised = effect.startsWith('[');
	const lower = effect.toLowerCase();
	const needsDetails = ['auditifnotexists', 'deployifnotexists', 'modify', 'append', 'denyaction'].includes(lower) || parameterised && then.details !== undefined;
	const [detailsText, setDetailsText] = useState(() => then.details === undefined ? '' : prettyJson(then.details));
	const [detailsError, setDetailsError] = useState('');
	return <div className="policy-builder">
		<section className="policy-rule-part">
			<h3>If</h3>
			<ConditionNode node={isObject(rule.if) ? rule.if : { field: 'type', equals: '' }} depth={0} onChange={next => onChange({ ...rule, if: next ?? { field: 'type', equals: '' } })} />
		</section>
		<section className="policy-rule-part">
			<h3>Then</h3>
			<label className="policy-inline">Effect
				<select value={parameterised ? 'parameter' : azureEffects.find(item => item.toLowerCase() === lower) ?? effect} onChange={event => onChange({ ...rule, then: { ...then, effect: event.target.value === 'parameter' ? "[parameters('effect')]" : event.target.value } })}>
					{azureEffects.map(item => <option key={item} value={item}>{item}</option>)}
					<option value="parameter">From the effect parameter</option>
				</select>
			</label>
			{parameterised && <p className="field-help">The assignment chooses the effect through the <code>effect</code> parameter. Declare it in Parameters with its allowed values.</p>}
			{needsDetails && <label>details
				<textarea aria-label="Effect details" rows={6} spellCheck={false} value={detailsText} placeholder='{ "type": "Microsoft.Insights/diagnosticSettings" }' aria-invalid={!!detailsError || undefined}
					onChange={event => { setDetailsText(event.target.value); if (!event.target.value.trim()) { setDetailsError(''); onChange({ ...rule, then: without(then, 'details') }); return; } try { onChange({ ...rule, then: { ...then, details: JSON.parse(event.target.value) as Json } }); setDetailsError(''); } catch (error) { setDetailsError(error instanceof Error ? error.message : 'Not valid JSON'); } }} />
				{detailsError ? <small className="schema-field-error">{detailsError}</small> : <small className="field-help">{lower === 'modify' ? 'roleDefinitionIds and operations (add, addOrReplace, remove).' : lower === 'append' ? 'A list of { field, value } to add.' : 'The related resource type, an existenceCondition and, for deployIfNotExists, the deployment.'}</small>}
			</label>}
		</section>
	</div>;
}

/** One node of an Azure Policy condition: allOf/anyOf groups, not, or a field/value test. */
function ConditionNode({ node, depth, onChange, onRemove }: { node: JsonObject; depth: number; onChange: (next: JsonObject | undefined) => void; onRemove?: () => void }) {
	if (node.not !== undefined && isObject(node.not)) {
		return <div className="policy-not"><span className="policy-not-label">NOT</span><button type="button" className="literal-ghost" onClick={() => onChange(node.not as JsonObject)}>Remove NOT</button>
			<ConditionNode node={node.not} depth={depth + 1} onChange={next => onChange(next ? { not: next } : undefined)} onRemove={onRemove} /></div>;
	}
	const group = node.allOf !== undefined ? 'allOf' : node.anyOf !== undefined ? 'anyOf' : undefined;
	if (group) {
		const items = asList(node[group]).filter(isObject);
		const write = (next: JsonObject[]) => onChange(next.length ? { [group]: next } : undefined);
		return <div className={'policy-group depth-' + Math.min(depth, 3)}>
			<div className="policy-group-head">
				<select aria-label="Group logic" value={group} onChange={event => onChange({ [event.target.value]: items })}><option value="allOf">All of (and)</option><option value="anyOf">Any of (or)</option></select>
				<span className="spacer" />
				<button type="button" className="literal-ghost" onClick={() => onChange({ not: node })}>NOT</button>
				{onRemove && <button type="button" aria-label="Remove group" onClick={onRemove}><Trash2 size={13} /></button>}
			</div>
			{items.map((item, index) => <ConditionNode key={index} node={item} depth={depth + 1} onChange={next => write(next ? items.map((entry, at) => at === index ? next : entry) : items.filter((_, at) => at !== index))} onRemove={() => write(items.filter((_, at) => at !== index))} />)}
			<div className="policy-group-add">
				<button type="button" className="literal-ghost" onClick={() => write([...items, { field: 'type', equals: '' }])}><Plus size={12} />Condition</button>
				<button type="button" className="literal-ghost" onClick={() => write([...items, { anyOf: [{ field: 'type', equals: '' }] }])}><Plus size={12} />Group</button>
			</div>
		</div>;
	}
	const subject = node.value !== undefined ? 'value' : node.count !== undefined ? 'count' : 'field';
	if (subject === 'count') {
		return <div className="policy-leaf"><code>{JSON.stringify(node)}</code><small className="field-help">count expressions are edited on the JSON tab.</small>{onRemove && <button type="button" aria-label="Remove condition" onClick={onRemove}><Trash2 size={13} /></button>}</div>;
	}
	const operator = Object.keys(node).find(name => azureOperators.some(item => item.toLowerCase() === name.toLowerCase())) ?? 'equals';
	const operand = node[operator];
	const rest = without(node, 'field', 'value', operator);
	const write = (next: { subject?: string; target?: Json; operator?: string; operand?: Json }) => {
		const nextSubject = next.subject ?? subject;
		const nextOperator = next.operator ?? operator;
		onChange({ ...rest, [nextSubject]: next.target ?? node[subject] ?? '', [nextOperator]: next.operand !== undefined ? next.operand : nextOperator === 'exists' ? 'true' : operand ?? '' });
	};
	return <div className="policy-leaf">
		<select aria-label="Condition subject" value={subject} onChange={event => write({ subject: event.target.value })}><option value="field">field</option><option value="value">value</option></select>
		<input aria-label="Field or value" list="policy-azure-fields" value={looseText(node[subject])} spellCheck={false} onChange={event => write({ target: event.target.value })} />
		<select aria-label="Operator" value={azureOperators.find(item => item.toLowerCase() === operator.toLowerCase()) ?? operator} onChange={event => { const nextOperator = event.target.value; onChange({ ...rest, [subject]: node[subject] ?? '', [nextOperator]: nextOperator === 'exists' ? 'true' : operand ?? '' }); }}>{azureOperators.map(item => <option key={item}>{item}</option>)}</select>
		{operator.toLowerCase() === 'exists'
			? <select aria-label="Exists" value={String(operand)} onChange={event => write({ operand: event.target.value })}><option value="true">true</option><option value="false">false</option></select>
			: <input aria-label="Compared value" list={node.field === 'type' ? 'policy-azure-types' : undefined} value={looseText(operand)} placeholder={/in$/i.test(operator) ? '["a", "b"] or [parameters(\'list\')]' : ''} spellCheck={false} onChange={event => write({ operand: looseValue(event.target.value) })} />}
		<button type="button" className="literal-ghost" onClick={() => onChange({ not: node })}>NOT</button>
		<button type="button" className="literal-ghost" onClick={() => onChange({ allOf: [node, { field: 'type', equals: '' }] })} title="Turn this test into a group">+ and</button>
		{onRemove && <button type="button" aria-label="Remove condition" onClick={onRemove}><Trash2 size={13} /></button>}
		{depth === 0 && <><datalist id="policy-azure-fields">{azureFields.map(item => <option key={item} value={item} />)}</datalist><datalist id="policy-azure-types">{azureTypes.map(item => <option key={item} value={item} />)}</datalist></>}
	</div>;
}

const parameterTypes = ['String', 'Array', 'Object', 'Boolean', 'Integer', 'Float', 'DateTime'];

function AzureParametersBuilder({ value, onChange }: BuilderProps) {
	const parameters = isObject(value) ? value : {};
	const entries = Object.entries(parameters).map(([name, definition]) => ({ name, definition: isObject(definition) ? definition : {} }));
	const write = (next: { name: string; definition: JsonObject }[]) => onChange(next.length ? Object.fromEntries(next.map(item => [item.name, item.definition])) : undefined);
	const update = (index: number, patch: Partial<{ name: string; definition: JsonObject }>) => write(entries.map((item, at) => at === index ? { ...item, ...patch } : item));
	return <div className="policy-builder">
		{entries.map((entry, index) => {
			const metadata = isObject(entry.definition.metadata) ? entry.definition.metadata : {};
			const setDefinition = (name: string, next: Json | undefined) => update(index, { definition: next === undefined || next === '' ? without(entry.definition, name) : { ...entry.definition, [name]: next } });
			return <fieldset className="policy-parameter" key={index}>
				<legend><input aria-label="Parameter name" value={entry.name} spellCheck={false} onChange={event => update(index, { name: event.target.value })} /><button type="button" aria-label={'Remove parameter ' + entry.name} onClick={() => write(entries.filter((_, at) => at !== index))}><Trash2 size={13} /></button></legend>
				<label className="policy-inline">Type<select value={String(entry.definition.type ?? 'String')} onChange={event => setDefinition('type', event.target.value)}>{parameterTypes.map(type => <option key={type}>{type}</option>)}</select></label>
				<label>Display name<input value={looseText(metadata.displayName)} onChange={event => setDefinition('metadata', { ...metadata, displayName: event.target.value })} /></label>
				<label>Description<input value={looseText(metadata.description)} onChange={event => setDefinition('metadata', { ...metadata, description: event.target.value })} /></label>
				<label>Allowed values<input value={asList(entry.definition.allowedValues).map(looseText).join(', ')} placeholder="Audit, Deny, Disabled" onChange={event => setDefinition('allowedValues', event.target.value.trim() ? event.target.value.split(',').map(item => looseValue(item.trim())) : undefined)} /></label>
				<label>Default value<input value={looseText(entry.definition.defaultValue)} placeholder={entry.definition.type === 'Array' ? '["uksouth", "ukwest"]' : ''} onChange={event => setDefinition('defaultValue', event.target.value.trim() ? looseValue(event.target.value) : undefined)} /></label>
				<label>strongType<input value={looseText(metadata.strongType)} list="policy-strong-types" placeholder="location" onChange={event => setDefinition('metadata', event.target.value ? { ...metadata, strongType: event.target.value } : without(metadata, 'strongType'))} /></label>
			</fieldset>;
		})}
		<datalist id="policy-strong-types">{['location', 'resourceTypes', 'storageSkus', 'vmSKUs', 'existingResourceGroups', 'omsWorkspace', 'Microsoft.Network/virtualNetworks'].map(item => <option key={item} value={item} />)}</datalist>
		<button type="button" className="quiet-button policy-add" onClick={() => write([...entries, { name: 'parameter' + (entries.length + 1), definition: { type: 'String', metadata: { displayName: '' } } }])}><Plus size={13} />Add parameter</button>
	</div>;
}

/** Assignment values, with the names and types of the assigned definition when it is on the canvas. */
function AssignmentValuesBuilder({ value, onChange, architecture, resource }: BuilderProps) {
	const values = isObject(value) ? value : {};
	const declared = assignedDefinitionParameters(architecture, resource);
	const names = [...new Set([...Object.keys(declared ?? {}), ...Object.keys(values)])];
	const [extra, setExtra] = useState('');
	const write = (name: string, next: Json | undefined) => { const copy = { ...values }; if (next === undefined) { delete copy[name]; } else { copy[name] = { value: next }; } onChange(Object.keys(copy).length ? copy : undefined); };
	return <div className="policy-builder">
		{declared ? <p className="field-help">Parameters of the assigned definition. Leave one empty to use its default value.</p> : <p className="field-help">Point policy_definition_id at a definition on the canvas to list its parameters here.</p>}
		{names.map(name => {
			const definition = declared && isObject(declared[name]) ? declared[name] as JsonObject : undefined;
			const current = isObject(values[name]) ? (values[name] as JsonObject).value : undefined;
			const allowed = asList(definition?.allowedValues);
			const required = !!definition && definition.defaultValue === undefined;
			return <label key={name}>{name}{definition?.type ? <small className="schema-type">{String(definition.type)}{required ? ' · required' : ''}</small> : null}
				{allowed.length
					? <select value={looseText(current)} onChange={event => write(name, event.target.value ? looseValue(event.target.value) : undefined)}><option value="">{definition?.defaultValue !== undefined ? 'Default (' + looseText(definition.defaultValue) + ')' : 'Choose…'}</option>{allowed.map(item => <option key={looseText(item)} value={looseText(item)}>{looseText(item)}</option>)}</select>
					: <input value={looseText(current)} spellCheck={false} placeholder={definition?.type === 'Array' ? '["uksouth", "ukwest"]' : definition?.defaultValue !== undefined ? 'Default: ' + looseText(definition.defaultValue) : ''} onChange={event => write(name, event.target.value.trim() ? looseValue(event.target.value) : undefined)} />}
			</label>;
		})}
		<div className="policy-values-add"><input aria-label="Parameter name" placeholder="Another parameter name" value={extra} onChange={event => setExtra(event.target.value)} /><button type="button" className="quiet-button" disabled={!extra.trim() || names.includes(extra.trim())} onClick={() => { write(extra.trim(), ''); setExtra(''); }}>Add</button></div>
	</div>;
}

const gcpRoles = ['roles/viewer', 'roles/editor', 'roles/owner', 'roles/storage.objectViewer', 'roles/storage.objectAdmin', 'roles/iam.serviceAccountUser', 'roles/iam.workloadIdentityUser', 'roles/run.invoker', 'roles/cloudsql.client', 'roles/secretmanager.secretAccessor', 'roles/pubsub.publisher', 'roles/pubsub.subscriber', 'roles/logging.logWriter', 'roles/monitoring.metricWriter'];

function GcpBuilder({ value, onChange }: BuilderProps) {
	const policy = isObject(value) ? value : {};
	const bindings = asList(policy.bindings).filter(isObject);
	const write = (next: JsonObject[]) => onChange({ ...policy, bindings: next });
	return <div className="policy-builder">
		{bindings.map((binding, index) => <fieldset className="policy-statement is-allow" key={index}>
			<legend><input aria-label="Role" list="policy-gcp-roles" value={looseText(binding.role)} placeholder="roles/viewer" spellCheck={false} onChange={event => write(bindings.map((item, at) => at === index ? { ...item, role: event.target.value } : item))} /><span className="policy-statement-tools"><button type="button" aria-label="Remove binding" onClick={() => write(bindings.filter((_, at) => at !== index))}><Trash2 size={13} /></button></span></legend>
			<ValueList label="Members" values={strings(binding.members)} placeholder="user:ana@example.com" suggestions={['allUsers', 'allAuthenticatedUsers', 'user:', 'group:', 'serviceAccount:', 'domain:']} onChange={values => write(bindings.map((item, at) => at === index ? { ...item, members: values } : item))} />
		</fieldset>)}
		<datalist id="policy-gcp-roles">{gcpRoles.map(role => <option key={role} value={role} />)}</datalist>
		<button type="button" className="quiet-button policy-add" onClick={() => write([...bindings, { role: '', members: [] }])}><Plus size={13} />Add binding</button>
	</div>;
}
