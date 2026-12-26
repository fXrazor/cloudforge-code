/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Loading } from './Loading.tsx';
import { useContext, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Layers3, LockKeyhole, Plus, Undo2, X } from 'lucide-react';
import { cellText, deployedWithoutFile, environmentFile, environmentFiles, environmentName, environmentStatus, environmentTable, isSecretInput, missingIn, ownValues, resourcesText, sharedFile, sharedSource, type EnvironmentCell, type EnvironmentRow } from './environments.ts';
import { InputContext } from './StudioInputs.tsx';
import { parseVariableInput } from './variableInputs.ts';
import type { VariableDefinition, VariableValue } from './variables.ts';

interface Props { variables: readonly VariableDefinition[]; /** The variables file that plans add now. */ planFile?: string; onPlanFile?: (file: string | undefined) => void }

/** Dev, test and production side by side: what each one sets, what it shares, and what it still needs. */
export function EnvironmentTable({ variables, planFile, onPlanFile }: Props) {
	const context = useContext(InputContext); const [open, setOpen] = useState(false);
	if (!context) { return null; }
	return <Dialog.Root open={open} onOpenChange={setOpen}><Dialog.Trigger type="button" className="quiet-button"><Layers3 size={14} aria-hidden="true"/>Compare environments</Dialog.Trigger>
		<Dialog.Portal container={document.querySelector<HTMLElement>('.studio') ?? undefined}><Dialog.Overlay className="environment-overlay"/><Dialog.Content className="environment-dialog" onKeyDown={event => event.stopPropagation()}>
			<header><div><Dialog.Title>Environments</Dialog.Title><Dialog.Description>One design, with different values for each environment. Each one has its own Terraform state, so they can run side by side. Grey values come from what they share.</Dialog.Description></div><Dialog.Close type="button" aria-label="Close environments"><X size={17}/></Dialog.Close></header>
			{open && <Table variables={variables} planFile={planFile} onPlanFile={onPlanFile}/>}
		</Dialog.Content></Dialog.Portal></Dialog.Root>;
}

function Table({ variables, planFile, onPlanFile }: Props) {
	const context = useContext(InputContext)!; const { inventory, request, refresh } = context; const files = inventory.files ?? []; const stored = inventory.stored ?? [];
	const [values, setValues] = useState<Record<string, Record<string, VariableValue>>>({}); const [added, setAdded] = useState<string[]>([]); const [loading, setLoading] = useState(true);
	const [status, setStatus] = useState(''); const [busy, setBusy] = useState(false); const [editing, setEditing] = useState(''); const [naming, setNaming] = useState(false); const [only, setOnly] = useState(false);
	const revisions = files.map(item => item.file + item.revision).join(); const names = variables.map(item => item.name + item.type).join();
	useEffect(() => {
		let live = true; setLoading(true);
		void (async () => {
			const wanted = files.filter(item => !item.file.endsWith('.json')).flatMap(item => variables.filter(variable => item.names.includes(variable.name) && !isSecretInput(variable, stored)).map(variable => ({ file: item.file, name: variable.name })));
			const next: Record<string, Record<string, VariableValue>> = {}; const queue = [...wanted];
			// A few at a time: each read opens the architecture in the service.
			await Promise.all(Array.from({ length: 4 }, async () => { for (let item = queue.shift(); item && live; item = queue.shift()) { const reply = await request({ action: 'read', ...item }); if (reply.assigned && reply.value !== undefined) { (next[item.file] ??= {})[item.name] = reply.value; } } }));
			if (live) { setValues(next); setLoading(false); }
		})();
		return () => { live = false; };
	}, [revisions, names, request]);
	if (inventory.error) { return <p role="alert" className="environment-note">{inventory.error}</p>; }
	const saved = environmentFiles(files); const columns = [...saved, ...added.filter(file => !saved.includes(file))]; const rows = environmentTable(variables, files, values, columns, stored); const shown = only ? rows.filter(row => row.differs || columns.some(column => row.cells[column].from === 'missing')) : rows;
	const revisionOf = (file: string) => files.find(item => item.file === file)?.revision ?? 'missing';
	async function write(work: () => ReturnType<typeof request>, done: string) { setBusy(true); setStatus(''); const reply = await work(); setBusy(false); setStatus(reply.error ?? done); refresh(); return !reply.error; }
	async function save(row: EnvironmentRow, column: string, text: string) {
		const { name, type } = row.variable; const file = column || sharedSource(files, name) || sharedFile; setEditing('');
		if (file.endsWith('.json')) { setStatus('Edit ' + file + ' in code.'); return; }
		let value: VariableValue; try { if (/PRIVATE KEY|-----BEGIN/i.test(text)) { throw new Error('Private keys cannot be kept in a file.'); } value = parseVariableInput(text, type); if (value === null) { throw new Error('Enter a value.'); } } catch (error) { setStatus(name + ': ' + (error as Error).message); return; }
		await write(() => request({ action: 'set', name, file, revision: revisionOf(file), value }), `${name} saved to ${file}.`);
	}
	const share = (row: EnvironmentRow, column: string) => { void write(() => request({ action: 'clear', name: row.variable.name, file: column, revision: revisionOf(column) }), `${environmentName(column)} now uses the shared ${row.variable.name}.`); };
	async function create(name: string, from: string) {
		const result = environmentFile(name, [...files.map(item => item.file), ...added]); if ('problem' in result) { setStatus(result.problem); return; }
		setNaming(false); setAdded(list => [...list, result.file]); const copied = from ? ownValues(rows, from) : {};
		if (Object.keys(copied).length) { await write(() => request({ action: 'setMany', name: 'inputs', file: result.file, revision: 'missing', values: copied }), `${result.file} starts with the values of ${environmentName(from)}.`); } else { setStatus(`${environmentName(result.file)} is ready. Its file is made when you set the first value.`); }
	}
	const states = inventory.environments; const undecided = columns.filter(column => environmentStatus(states, column)?.undecided); const orphans = deployedWithoutFile(states);
	const decide = (column: string) => { void write(() => request({ action: 'claimState', name: 'inputs', file: column }), `Saved for ${environmentName(column)}.`); };
	const cell = (row: EnvironmentRow, column: string, value: EnvironmentCell) => {
		const key = column + '/' + row.variable.name; const label = `${row.variable.name} in ${column ? environmentName(column) : 'every environment'}`;
		if (row.locked === 'secret') { return <span className="environment-secret"><LockKeyhole size={12} aria-hidden="true"/>{stored.includes(row.variable.name) ? 'Secret stored' : 'Secret'}</span>; }
		const text = cellText(value); const own = column ? value.from === 'own' : value.from === 'shared'; const start = value.from !== 'missing' && value.value !== undefined ? typeof value.value === 'string' ? value.value : JSON.stringify(value.value) : '';
		const fixed = row.locked === 'complex' || (column ? column : value.from === 'shared' ? value.file ?? '' : '').endsWith('.json') || (value.from !== 'missing' && value.unread);
		if (editing === key) { return row.variable.type === 'bool' ? <select autoFocus aria-label={label} defaultValue={start} onBlur={() => setEditing('')} onChange={event => { void save(row, column, event.target.value); }}><option value="" disabled>Choose…</option><option value="true">true</option><option value="false">false</option></select> :
			<form onSubmit={event => { event.preventDefault(); void save(row, column, new FormData(event.currentTarget).get('value') as string); }}><input autoFocus name="value" aria-label={label} spellCheck={false} defaultValue={start} onFocus={event => event.target.select()} onBlur={() => setEditing('')} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); setEditing(''); } }}/></form>; }
		return <span className="environment-value"><button type="button" className={own ? 'is-own' : value.from === 'missing' ? 'is-missing' : ''} disabled={busy || fixed} aria-label={label + ': ' + (text || 'needs a value')} title={fixed ? 'Edit this one in code' : value.from === 'default' ? 'The default. Click to set a value.' : own ? 'Click to change' : value.from === 'missing' ? 'A plan would stop and ask for this' : 'From ' + (value.from === 'shared' ? value.file : '') + '. Click to give this environment its own.'} onClick={() => setEditing(key)}>{text || 'Needs a value'}</button>
			{column && value.from === 'own' && !fixed && <button type="button" disabled={busy} aria-label={'Use the shared value for ' + label} title={row.shared.from === 'missing' ? 'Remove this value' : 'Use the shared value: ' + cellText(row.shared)} onClick={() => share(row, column)}><Undo2 size={12}/></button>}</span>;
	};
	return <>
		<div className="environment-bar">
			{naming ? <form onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void create(form.get('name') as string, form.get('from') as string); }}><input name="name" autoFocus aria-label="Name of the environment" placeholder="staging" maxLength={60}/><label>Start from<select name="from" defaultValue={saved.at(-1) ?? ''}><option value="">Nothing</option>{saved.filter(file => !file.endsWith('.json')).map(file => <option key={file} value={file}>{environmentName(file)}</option>)}</select></label><button type="submit" className="primary-button">Add</button><button type="button" onClick={() => setNaming(false)}>Cancel</button></form> :
				<button type="button" className="quiet-button" disabled={busy || !inventory.files} onClick={() => setNaming(true)}><Plus size={14}/>Add environment</button>}
			<label className="environment-filter"><input type="checkbox" checked={only} onChange={event => setOnly(event.target.checked)}/>Only what differs or is missing</label>
		</div>
		{states && undecided.length > 0 && <div className="environment-question" role="note"><p><strong>{states.shared.resources === 1 ? 'One resource is' : states.shared.resources + ' resources are'} already deployed.</strong> That happened before each environment had its own state. Say which environment {states.shared.resources === 1 ? 'it is' : 'they are'}, or let that environment start with an empty state.</p>
			<div>{undecided.filter(column => saved.includes(column)).map(column => <button key={column} type="button" className="quiet-button" disabled={busy} onClick={() => decide(column)}>Decide for {environmentName(column)}…</button>)}</div></div>}
		{columns.length === 0 && !naming && <p className="environment-note">No environments yet. Add dev, test or prod: each becomes a .tfvars file beside your Terraform, and a plan can use one of them.</p>}
		<div className="environment-scroll"><table><thead><tr><th scope="col">Input</th><th scope="col"><strong>Shared</strong><small>every environment</small></th>{columns.map(column => { const missing = missingIn(rows, column); const status = environmentStatus(states, column); return <th key={column} scope="col"><strong>{environmentName(column)}</strong><small title={missing.join(', ')} className={missing.length ? 'is-missing' : undefined}>{missing.length ? missing.length + ' missing' : 'complete'}</small>{status && <small title={status.undecided ? 'Say whether the deployed resources are this environment' : 'Resources in the state of this environment'} className={status.undecided ? 'is-missing' : undefined}>{status.undecided ? 'not decided' : resourcesText(status.resources)}</small>}
			{onPlanFile && saved.includes(column) && <label><input type="radio" name="plan-environment" checked={planFile === column} onChange={() => onPlanFile(column)}/>Plan with this</label>}</th>; })}</tr></thead>
			<tbody>{shown.map(row => <tr key={row.variable.id} className={row.differs ? 'differs' : undefined}><th scope="row"><code>{row.variable.name}</code>{row.variable.description && <small title={row.variable.description}>{row.variable.description}</small>}</th><td>{cell(row, '', row.shared)}</td>{columns.map(column => <td key={column}>{cell(row, column, row.cells[column])}</td>)}</tr>)}
				{!shown.length && <tr><td colSpan={columns.length + 2}>{variables.length ? 'Nothing differs and nothing is missing.' : 'This design has no variables yet.'}</td></tr>}</tbody></table></div>
		<footer>{busy || loading || !inventory.files ? <Loading>{busy ? 'Saving…' : 'Reading values…'}</Loading> : <p role="status">{status}</p>}
			{planFile && onPlanFile && <button type="button" className="quiet-button" onClick={() => onPlanFile(undefined)}>Plan with shared values only</button>}
			{orphans.length > 0 && <p>Still deployed, but the variables file is gone: {orphans.map(item => `${item.name} (${resourcesText(item.resources)})`).join(', ')}. Add the environment again with the same name to change or destroy it.</p>}
			<p>{states ? <><strong>Each environment has its own Terraform state.</strong> A plan of one never changes another. Secrets are also kept for each environment.{states.shared.environment ? <> {states.shared.environment} uses the state this architecture was first deployed with.</> : null}</> : states === null ? <>This architecture keeps its state somewhere else, so CloudForge cannot show what is deployed for each environment.</> : <>What is deployed for each environment shows after the values are read.</>}</p></footer>
	</>;
}
