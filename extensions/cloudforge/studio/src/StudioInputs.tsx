import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { environmentName } from './environments.ts';
import { publicKeyFingerprint, requestInput, type InputReply } from './inputFiles.ts';
import { GenerateSshKey } from './CredentialTools.tsx';
import { parseVariableInput } from './variableInputs.ts';
import { hclValue, isSensitiveProperty, type VariableDefinition, type VariableValue } from './variables.ts';
import type { HostGraphSnapshot, StudioHostBridge } from './webviewBridge.ts';

/** A value on its way to Windows Credential Manager. It is dropped once it is stored. */
export interface Seal { readonly scope: string; readonly name: string; readonly value: string; readonly state: 'waiting' | 'storing' | 'stored' | 'failed'; readonly error?: string }

export function useStudioInputs(bridge: StudioHostBridge, graph: HostGraphSnapshot | null, /** The environment in use: secrets and the review belong to it. */ environmentFile?: string) {
	const scope = graph ? graph.workspaceId + '/' + graph.architectureId : '';
	const [snapshot, setSnapshot] = useState<{ scope: string; inventory: InputReply }>();
	const inventory: InputReply = snapshot?.scope === scope ? snapshot.inventory : {};
	const [generation, setGeneration] = useState(0);
	const request = useCallback((action: Parameters<typeof requestInput>[2]) => requestInput(bridge, graph!.sourceRevision, action), [bridge, graph]);
	useEffect(() => {
		if (!graph) { return; }
		let current = true;
		void request({ action: 'inventory', name: 'inputs', ...(environmentFile ? { file: environmentFile } : {}) }).then(reply => { if (current) { setSnapshot({ scope, inventory: reply }); } });
		return () => { current = false; };
	}, [request, generation, graph, scope, environmentFile]);
	// The host answers only the tab in use, so a tab that was behind another one asks again when it comes to the front.
	const known = !!inventory.files;
	useEffect(() => {
		if (known) { return; }
		const ask = () => setGeneration(n => n + 1);
		window.addEventListener('focus', ask);
		return () => window.removeEventListener('focus', ask);
	}, [known]);
	// A value typed in a field waits here until its variable is in the .tf file, also when another resource is opened meanwhile.
	const [seals, setSeals] = useState<readonly Seal[]>([]);
	const change = useCallback((seal: Seal, patch: Partial<Seal>) => setSeals(all => all.map(item => item === seal ? { ...item, ...patch } : item)), []);
	const next = seals.find(item => item.state === 'waiting' && item.scope === scope && inventory.review?.rows?.some(row => row.name === item.name));
	useEffect(() => {
		if (!next) { return; }
		const storing: Seal = { ...next, state: 'storing' };
		setSeals(all => all.map(item => item === next ? storing : item));
		void request({ action: 'store', name: next.name, value: next.value, ...(environmentFile ? { file: environmentFile } : {}) }).then(reply => {
			change(storing, reply.error ? { state: 'failed', error: reply.error } : { state: 'stored', value: '' });
			if (!reply.error) { setGeneration(n => n + 1); }
		});
	}, [next, request, environmentFile, change]);
	const seal = useCallback((name: string, value: string) => setSeals(all => [...all.filter(item => item.name !== name || item.scope !== scope), { scope, name, value, state: 'waiting' }]), [scope]);
	const retrySeal = useCallback((name: string) => setSeals(all => all.map(item => item.name === name && item.scope === scope ? { ...item, state: 'waiting' } : item)), [scope]);
	return graph ? { inventory, request, environmentFile, refresh: () => setGeneration(n => n + 1), scope, seal, retrySeal, sealOf: (name: string) => seals.find(item => item.name === name && item.scope === scope) } : null;
}

/** Secrets belong to the environment in use, not to the file a public value goes to. */
const ofEnvironment = (action: string): boolean => ['store', 'forget', 'generate', 'copy'].includes(action);
const copied = 'Copied. Copy something else when you have used it.';
const isPublicKeyName = (name: string): boolean => /public_?key/i.test(name);
const keyNameOf = (name: string): string => name.replace(/_?(?:ssh_?)?public_?key$/i, '') || name;

/** The service makes the password and keeps it. It is never shown here. */
function PasswordButtons({ disabled, onGenerate }: { disabled?: boolean; onGenerate: (length: 24 | 32) => void }) {
	return <>
		<button type="button" disabled={disabled} title="24 letters, digits and hyphens, stored without being shown" onClick={() => onGenerate(24)}>Generate password</button>
		<button type="button" disabled={disabled} title="32 letters, digits and hyphens, stored without being shown" onClick={() => onGenerate(32)}>Longer password</button>
	</>;
}

export const InputContext = createContext<ReturnType<typeof useStudioInputs>>(null);

export function InputEditor({ variable, ephemeral, autoStore, onAutoStore }: { variable: VariableDefinition; ephemeral?: boolean; /** Open, and ask for the secret straight away. */ autoStore?: boolean; onAutoStore?: () => void }) {
	const context = useContext(InputContext)!;
	const { request, inventory, refresh, environmentFile } = context;
	const { name, type } = variable;
	const projectBound = inventory.projectBindings?.includes(name);
	const stored = inventory.stored?.includes(name);
	const files = inventory.files ?? [];
	const sources = files.filter(item => item.names.includes(name));
	const [file, setFile] = useState('');
	const [read, setRead] = useState<InputReply>();
	const [text, setText] = useState('');
	const [modified, setModified] = useState(false);
	const [status, setStatus] = useState('');
	const [busy, setBusy] = useState(false);
	const [ssh, setSsh] = useState(isPublicKeyName(name));
	const [review, setReview] = useState<{ value?: VariableValue; fingerprint?: string }>();
	const destination = files.find(item => item.file === file);
	const changed = !!read && (destination?.revision ?? 'missing') !== read.revision;
	const unsupported = type === 'object' || type === 'any';
	const protectedInput = variable.sensitive || ephemeral || stored || isSensitiveProperty(name);

	// Refresh previously approved public values only. Never replace a local edit.
	useEffect(() => {
		if (!changed || modified || busy || !read || !destination || protectedInput) { return; }
		let current = true;
		void request({ action: 'read', file, name }).then(reply => {
			if (!current) { return; }
			if (!reply.revision) { setStatus(reply.error ?? 'Reload the assignment.'); return; }
			setRead(reply);
			setReview(undefined);
			setText(!reply.assigned ? '' : typeof reply.value === 'string' ? reply.value : JSON.stringify(reply.value));
			setStatus('Updated from ' + file);
		});
		return () => { current = false; };
	}, [destination?.revision, file, name, modified, protectedInput, request]);

	const canStore = !projectBound && !ephemeral && !!variable.sensitive && type === 'string' && variable.defaultValue === undefined;
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (!autoStore) { return; }
		onAutoStore?.();
		setOpen(true);
		if (canStore && inventory.files) { void run('store'); }
	}, [autoStore]);

	async function run(action: 'read' | 'store' | 'forget' | 'set' | 'clear' | 'generate' | 'copy', length?: 24 | 32) {
		setBusy(true);
		const reply = await request({ action, name, ...(ofEnvironment(action) ? { file: environmentFile, value: length } : { file: file || undefined, revision: read?.revision, value: action === 'set' ? review?.value : undefined }) });
		setBusy(false);
		if (reply.error) { setStatus(reply.error); return; }
		if (reply.revision) {
			setModified(false);
			setRead(reply);
			setText(!reply.assigned ? '' : typeof reply.value === 'string' ? reply.value : JSON.stringify(reply.value));
		}
		setReview(undefined);
		setStatus(action === 'read' ? (reply.assigned ? 'Loaded from ' + file : 'No assignment in this file.') : action === 'forget' ? 'Binding removed.' : action === 'store' ? 'Protected input stored.' : action === 'generate' ? 'Made and stored a password.' : action === 'copy' ? copied : 'Saved to ' + file);
		refresh();
	}
	async function preview() {
		try {
			setBusy(true);
			const value = parseVariableInput(text, type);
			if (value === null || /PRIVATE KEY|-----BEGIN/i.test(text)) { throw new Error('Use a public literal. Choose Remove assignment to clear it.'); }
			const fingerprint = ssh || /^ssh-/.test(text) ? await publicKeyFingerprint(text) : undefined;
			setReview({ value, fingerprint });
			setStatus('');
		} catch (error) { setStatus((error as Error).message); }
		finally { setBusy(false); }
	}
	if (projectBound && !stored) {
		return <p className="input-destination">Managed in Project Secrets</p>;
	}
	return <details className="input-destination" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
		<summary>{protectedInput ? (stored ? 'Protected · stored' : 'Protected input') : sources.length ? 'Assignments · ' + sources.map(item => item.file).join(', ') : 'Set in .tfvars'}</summary>
		<fieldset disabled={busy || !inventory.files}>
			{protectedInput ? <>
				{canStore
					? <button type="button" onClick={() => run('store')}>{stored ? 'Replace secret' : 'Set secret'}</button>
					: <p>Declare a sensitive string without a default in Terraform to bind a secret.</p>}
				{canStore && <PasswordButtons onGenerate={length => run('generate', length)}/>}
				{stored && <button type="button" onClick={() => run('copy')}>Copy secret</button>}
				{stored && <button type="button" onClick={() => run('forget')}>Forget secret</button>}
				<p>Local to this Windows account and {environmentFile ? 'environment ' : 'workspace '}<strong>{environmentFile ? environmentName(environmentFile) : inventory.environment ?? '…'}</strong>.{environmentFile ? ' Every environment has its own secret.' : ''} Terraform may retain values in plans and state.</p>
				{sources.length > 0 && <p role="alert">Check file assignments in {sources.map(item => item.file).join(', ')} before running.</p>}
			</> : <>
				{unsupported && <p>Use code for complex types. Only compatible literals can be edited here.</p>}
				<label>Public assignment file<select value={file} onChange={event => { setModified(false); setFile(event.target.value); setRead(undefined); setReview(undefined); setText(''); setStatus(''); }}>
					<option value="">Choose a destination…</option>
					{[...new Set([...files.map(item => item.file), 'terraform.tfvars'])].map(path => <option key={path}>{path}</option>)}
				</select></label>
				{file && (file.endsWith('.json') ? <p>JSON assignments are read-only. Edit them in code.</p> : <>
					<p>{destination && !destination.autoLoaded ? 'Used when you plan the ' + environmentName(destination.file) + ' environment.' : 'Terraform loads this file automatically.'} Only load public values.</p>
					<button type="button" onClick={() => run('read')}>{read ? 'Reload from disk' : 'Load public assignment'}</button>
					{changed && <p role="alert">The file changed. Reload before saving. Reload replaces your draft.</p>}
					{read && <>
						{type === 'string' && <label><input type="checkbox" checked={ssh} onChange={event => { setSsh(event.target.checked); setReview(undefined); }} /> SSH public key</label>}
						{type === 'bool' ? <label>{name}<select value={text} onChange={event => { setText(event.target.value); setReview(undefined); setModified(true); }}>
							<option value="">Choose a value…</option><option value="true">True</option><option value="false">False</option>
						</select></label> : <label>{ssh ? 'Paste SSH public key' : name + ' · ' + type}
							<textarea spellCheck={false} rows={3} value={text} onChange={event => {
								setReview(undefined);
								if (/PRIVATE KEY|-----BEGIN/i.test(event.target.value)) { setStatus('Private keys cannot be used here.'); return; }
								setModified(true); setText(event.target.value); setStatus('');
							}} />
						</label>}
						{ssh && type === 'string' && <GenerateSshKey name={keyNameOf(name)} algorithm="ed25519" onStatus={setStatus} onKey={key => { setReview(undefined); setModified(true); setText(key); }}/>}
						<button type="button" disabled={changed} onClick={preview}>Review assignment</button>
						{read.assigned && <button type="button" disabled={changed} onClick={() => { setModified(true); setReview({}); }}>Remove assignment</button>}
						{review && !changed && <>
							{review.fingerprint && <output>{review.fingerprint}</output>}
							<pre>{read.assigned && read.value !== undefined ? '− ' + name + ' = ' + hclValue(read.value) + '\n' : ''}{review.value === undefined ? 'Fallback depends on other input sources.' : '+ ' + name + ' = ' + hclValue(review.value)}</pre>
							<button type="button" className="primary-button" onClick={() => run(review.value === undefined ? 'clear' : 'set')}>Save to {file}</button>
						</>}
					</>}
				</>)}
			</>}
			<span role="status">{busy ? 'Working…' : status}</span>
		</fieldset>
	</details>;
}

/**
 * The value Terraform uses when deploying a required input, typed straight into the variable editor.
 * Public values go to the auto-loaded variable file that already assigns the input (terraform.tfvars
 * otherwise); a sensitive string is kept in Windows Credential Manager, never in a file.
 */
export function DeployValueField({ variable, ephemeral, pending, autoStore, onAutoStore }: { variable: VariableDefinition; ephemeral?: boolean;
	/** The declaration is not in the file yet, so a secret cannot be stored for it. */ pending?: boolean; /** Ask for the secret as soon as it can be. */ autoStore?: boolean; onAutoStore?: () => void }) {
	const context = useContext(InputContext);
	const name = variable.name;
	const files = context?.inventory.files ?? [];
	const file = files.find(item => item.autoLoaded && !item.file.endsWith('.json') && item.names.includes(name))?.file ?? 'terraform.tfvars';
	const revision = files.find(item => item.file === file)?.revision ?? 'missing';
	const stored = !!context?.inventory.stored?.includes(name);
	const protectedInput = variable.sensitive || ephemeral || stored || isSensitiveProperty(name);
	const [read, setRead] = useState<InputReply>();
	const [text, setText] = useState('');
	const [status, setStatus] = useState('');
	const [busy, setBusy] = useState(false);
	const request = context?.request;
	useEffect(() => {
		if (!request || !name || protectedInput) { return; }
		let current = true;
		void request({ action: 'read', file, name }).then(reply => {
			if (!current) { return; }
			if (reply.error) { setStatus(reply.error); return; }
			setRead(reply);
			setText(!reply.assigned ? '' : typeof reply.value === 'string' ? reply.value : JSON.stringify(reply.value));
		});
		return () => { current = false; };
	}, [request, name, file, revision, protectedInput]);
	useEffect(() => {
		if (!autoStore || pending || !request || context?.inventory.projectBindings?.includes(name)) { return; }
		onAutoStore?.();
		void run('store');
	}, [autoStore, pending, request]);
	if (!context) { return <p className="configurator-help">Open the architecture in CloudForge to set the value Terraform uses when deploying.</p>; }
	if (context.inventory.projectBindings?.includes(name) && !stored) { return <p className="configurator-help">Set in Project Secrets.</p>; }
	async function run(action: 'set' | 'clear' | 'store' | 'forget' | 'generate' | 'copy', value?: VariableValue) {
		setBusy(true);
		const reply = await request!({ action, name, ...(ofEnvironment(action) ? { file: context!.environmentFile } : { file, revision: read?.revision }), value });
		setBusy(false);
		if (reply.error) { setStatus(reply.error); return; }
		if (reply.revision) { setRead(reply); }
		setStatus(action === 'set' ? 'Saved to ' + file + '.' : action === 'clear' ? 'Removed from ' + file + '.' : action === 'copy' ? copied : action === 'store' || action === 'generate' ? context!.environmentFile ? 'Secret stored for ' + environmentName(context!.environmentFile) + '.' : 'Secret stored for this architecture.' : 'Secret forgotten.');
		context!.refresh();
	}
	if (protectedInput) {
		const canStore = !ephemeral && variable.sensitive && variable.type === 'string' && variable.defaultValue === undefined;
		return <div className="deploy-value">
			<p className="configurator-help">{stored ? 'A secret is stored for this input. ' : ''}Secrets are never written to files. {canStore ? 'Set one here and CloudForge passes it to Terraform when you deploy' + (context.environmentFile ? ' ' + environmentName(context.environmentFile) : '') + '.' : ephemeral ? 'Enter it when you deploy, or set TF_VAR_' + name + '.' : 'Enter it when you deploy, or set TF_VAR_' + name + '.'}</p>
			{canStore && <div className="deploy-value-actions"><button type="button" disabled={busy || pending} onClick={() => run('store')}>{pending ? 'Saving the declaration…' : stored ? 'Replace secret' : 'Set secret'}</button>{!pending && <PasswordButtons disabled={busy} onGenerate={length => run('generate', length)}/>}{stored && <button type="button" disabled={busy} onClick={() => run('copy')}>Copy secret</button>}{stored && <button type="button" disabled={busy} onClick={() => run('forget')}>Forget secret</button>}</div>}
			<span role="status" className="configurator-help">{busy ? 'Working…' : pending ? 'The secret box opens once the declaration is in the .tf file.' : status}</span>
		</div>;
	}
	if (variable.type === 'object' || variable.type === 'any') {
		return <p className="configurator-help">Set complex values in {file} in code.</p>;
	}
	const save = () => {
		try {
			if (/PRIVATE KEY|-----BEGIN/i.test(text)) { throw new Error('Private keys cannot be used here.'); }
			const value = parseVariableInput(text, variable.type);
			if (value === null) { throw new Error('Enter a value, or choose Remove.'); }
			void run('set', value);
		} catch (error) { setStatus((error as Error).message); }
	};
	return <div className="deploy-value">
		<label className="sr-only" htmlFor={'deploy-value-' + name}>Value for {name}</label>
		{variable.type === 'bool'
			? <select id={'deploy-value-' + name} value={text} disabled={!read || busy} onChange={event => setText(event.target.value)}><option value="">Choose a value…</option><option value="true">True</option><option value="false">False</option></select>
			: <input id={'deploy-value-' + name} value={text} disabled={!read || busy} spellCheck={false} placeholder={read ? 'Value used when deploying' : status ? 'Not available' : 'Loading…'} onChange={event => { setText(event.target.value); setStatus(''); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); save(); } }} />}
		<div className="deploy-value-actions">
			<button type="button" className="primary-button" disabled={!read || busy || !text.trim()} onClick={save}>Save to {file}</button>
			{variable.type === 'string' && isPublicKeyName(name) && <GenerateSshKey name={keyNameOf(name)} algorithm="ed25519" disabled={!read || busy} onKey={setText} onStatus={setStatus}/>}
			{read?.assigned && <button type="button" disabled={busy} onClick={() => run('clear')}>Remove</button>}
		</div>
		<span role="status" className="configurator-help">{busy ? 'Working…' : status || (read ? (read.assigned ? 'Set in ' + file + '. Terraform loads it automatically.' : 'Not set yet. Terraform loads ' + file + ' automatically.') : '')}</span>
	</div>;
}
