import { useContext, useEffect, useState } from 'react';
import { Copy, KeyRound, Save } from 'lucide-react';
import type { SshKeyAlgorithm } from '../../src/credentialsModel.ts';
import { InputContext } from './StudioInputs.tsx';
import { environmentName } from './environments.ts';
import { isLoginName, publicKeyIn, sshKeyName, withGcpSshKey, type CredentialField } from './localCredentials.ts';
import type { VariableDefinition } from './variables.ts';

/** Buttons under a field that needs a password or a public key. CloudForge makes the secret part and keeps it. */
export function CredentialTools({ credential, ...rest }: { credential: CredentialField; keyName: string; value: string; onChange: (value: string) => void;
	/** The variable the field uses, when it uses one. */ variable?: VariableDefinition; /** Declares and binds the variable that would hold the password. */ onCreateVariable?: () => void; variableName: string; bound: boolean }) {
	const inputs = useContext(InputContext);
	if (!inputs) { return null; }
	if (credential.kind === 'password') { return <PasswordTools {...rest}/>; }
	return rest.bound ? null : <SshKeyTools {...rest} credential={credential}/>;
}

/** Has the service make a key pair and gives back the public half. */
export function GenerateSshKey({ name, algorithm, label = 'Generate SSH key', disabled, onKey, onStatus }: { name: string; algorithm: SshKeyAlgorithm; label?: string; disabled?: boolean; onKey: (publicKey: string) => void; onStatus: (text: string) => void }) {
	const inputs = useContext(InputContext);
	const [busy, setBusy] = useState(false);
	if (!inputs) { return null; }
	const generate = async () => {
		setBusy(true);
		const keyName = sshKeyName(name, algorithm);
		const reply = await inputs.request({ action: 'sshKey', name: keyName, value: algorithm });
		setBusy(false);
		if (!reply.publicKey) { onStatus(reply.error ?? 'The key could not be made.'); return; }
		onKey(reply.publicKey);
		onStatus(reply.created ? 'Made the key ' + keyName + '. Its private key stays in CloudForge.' : 'Uses the key ' + keyName + ', which was there already.');
	};
	return <button type="button" className="quiet-button" disabled={busy || disabled} aria-busy={busy || undefined} title="Makes a key pair. Only the public half goes into Terraform." onClick={() => void generate()}><KeyRound size={13} aria-hidden="true"/> {label}</button>;
}

function SshKeyTools({ credential, keyName, value, onChange }: { credential: Extract<CredentialField, { kind: 'sshKey' }>; keyName: string; value: string; onChange: (value: string) => void }) {
	const inputs = useContext(InputContext)!;
	const [status, setStatus] = useState('');
	const [login, setLogin] = useState('cloudforge');
	const present = publicKeyIn(value, credential.format);
	const google = credential.format === 'gcpMetadata';
	const use = (publicKey: string) => {
		const next = google ? withGcpSshKey(value, login, publicKey) : publicKey;
		if (next !== undefined) { onChange(next); }
	};
	const save = async () => {
		const reply = await inputs.request({ action: 'saveSshKey', name: 'key', value: present });
		setStatus(reply.error ?? 'Private key saved as ' + reply.path + '.');
	};
	return <div className="credential-tools">
		{google && !present && <label>Login name <input value={login} spellCheck={false} aria-invalid={!isLoginName(login)} onChange={event => setLogin(event.target.value)}/></label>}
		<div className="deploy-value-actions">
			{!present && <GenerateSshKey name={keyName} algorithm={credential.algorithm} label={google ? 'Add SSH key' : undefined} disabled={google ? withGcpSshKey(value, login, 'x') === undefined : !!value.trim()} onKey={use} onStatus={setStatus}/>}
			{present && <>
				<button type="button" className="quiet-button" onClick={() => { void navigator.clipboard.writeText(present).then(() => setStatus('Copied the public key.'), () => setStatus('The clipboard is not available.')); }}><Copy size={13} aria-hidden="true"/> Copy public key</button>
				<button type="button" className="quiet-button" title="Puts the private key in your .ssh folder, for a key that CloudForge made" onClick={() => void save()}><Save size={13} aria-hidden="true"/> Save private key…</button>
			</>}
		</div>
		<span role="status" className="field-help">{status}</span>
	</div>;
}

function PasswordTools({ variable, variableName, onCreateVariable, bound, value }: { variable?: VariableDefinition; variableName: string; onCreateVariable?: () => void; bound: boolean; value: string }) {
	const { inventory, request, environmentFile, refresh } = useContext(InputContext)!;
	/** The variable a password was asked for, while its declaration is on its way to the .tf file. */
	const [wanted, setWanted] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState('');
	const name = variable?.name;
	const stored = !!name && !!inventory.stored?.includes(name);
	const inProject = !!name && !!inventory.projectBindings?.includes(name);
	const declared = !!name && !!inventory.review?.rows?.some(row => row.name === name);
	const canStore = !!variable?.sensitive && !variable.ephemeral && variable.type === 'string' && variable.defaultValue === undefined;
	const where = environmentFile ? ' for ' + environmentName(environmentFile) : '';

	const run = async (action: 'generate' | 'store' | 'copy', input: string) => {
		setBusy(true);
		const reply = await request({ action, name: input, ...(environmentFile ? { file: environmentFile } : {}), ...(action === 'generate' ? { value: 24 } : {}) });
		setBusy(false);
		setStatus(reply.error ?? (action === 'copy' ? 'Copied. Copy something else when you have used it.' : action === 'generate' ? 'Made and stored a password' + where + '.' : 'Password stored' + where + '.'));
		if (!reply.error && action !== 'copy') { refresh(); }
	};
	useEffect(() => {
		if (!wanted || wanted !== name || !declared || busy) { return; }
		setWanted(undefined);
		if (stored || inProject) { setStatus('Uses the password that is stored for var.' + name + '.'); return; }
		void run('generate', name);
	}, [wanted, name, declared, stored, inProject, busy]);

	if (!name) {
		// A field with a reference to something else, such as a Key Vault secret, has its password there.
		if (bound || value.trim() || !onCreateVariable) { return null; }
		return <div className="credential-tools"><button type="button" className="quiet-button" title={'Creates the sensitive variable ' + variableName + ' and stores a password for it. The password is never shown.'} onClick={() => { setWanted(variableName); onCreateVariable(); }}><KeyRound size={13} aria-hidden="true"/> Generate password</button></div>;
	}
	if (inProject && !stored) { return <p className="field-help">The password is kept in Project Secrets, in Cloud Accounts.</p>; }
	if (!canStore) { return null; }
	const pending = !declared;
	return <div className="credential-tools">
		<div className="deploy-value-actions">
			{stored && <button type="button" className="quiet-button" disabled={busy} onClick={() => void run('copy', name)}><Copy size={13} aria-hidden="true"/> Copy password</button>}
			<button type="button" className="quiet-button" disabled={busy || wanted === name} onClick={() => { if (pending) { setWanted(name); } else { void run('generate', name); } }}><KeyRound size={13} aria-hidden="true"/> {stored ? 'Generate a new one' : 'Generate password'}</button>
			<button type="button" className="quiet-button" disabled={busy || pending} onClick={() => void run('store', name)}>{stored ? 'Type my own' : 'Type a password'}</button>
		</div>
		<span role="status" className="field-help">{busy ? 'Working…' : wanted === name && pending ? 'The password is made as soon as var.' + name + ' is saved to the .tf file.' : status || (stored ? 'A password is stored' + where + '.' : 'No password is stored' + where + ' yet.')}</span>
	</div>;
}
