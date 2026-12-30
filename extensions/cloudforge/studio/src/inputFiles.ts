import type { CloudImportAnswer, CloudImportRequest } from '../../src/canvas/cloudInventory.ts';
import type { HostOutboundMessage, StudioHostBridge } from './webviewBridge.ts';
import type { VariableValue } from './variables.ts';

export interface InputFile {
	file: string;
	names: string[];
	autoLoaded: boolean;
	revision: string;
}

export interface InputReply {
	error?: string;
	environment?: string;
	files?: InputFile[];
	stored?: string[];
	projectBindings?: string[];
	/** Where the engine found a value for each declared input. No sources: a plan stops and asks. */
	review?: { rows?: { name: string; sources: string[] }[] };
	revision?: string;
	assigned?: boolean;
	value?: VariableValue;
	/** What each environment has deployed. `null` when the state is not kept in the architecture folder; missing from an older engine. */
	environments?: {
		shared: { workspace: string; resources: number; environment: string | null };
		environments: { name: string; workspace: string; hasFile: boolean; resources: number; undecided: boolean }[];
	} | null;
	/** `setMany`: the inputs that were written. */
	saved?: string[];
	/** `sshKey`: the public half, and whether the pair is new. */
	publicKey?: string;
	created?: boolean;
	/** `saveSshKey`: where the private key went. */
	path?: string;
}

type Request = Omit<Extract<HostOutboundMessage, { type: 'studioInput' }>, 'type' | 'requestId' | 'sourceRevision'>;

export function requestInput(bridge: StudioHostBridge, sourceRevision: string, request: Request): Promise<InputReply> {
	const requestId = crypto.randomUUID();
	return new Promise(resolve => {
		const timeout = setTimeout(() => {
			unsubscribe();
			resolve({ error: 'No response. Refresh the file before retrying.' });
		}, 120000);
		const unsubscribe = bridge.subscribe(message => {
			if (message.type !== 'studioInputResult' || message.requestId !== requestId) { return; }
			clearTimeout(timeout);
			unsubscribe();
			resolve(message.result as InputReply);
		});
		bridge.post({ type: 'studioInput', requestId, sourceRevision, ...request });
	});
}

/** Hands pasted Terraform to the host, which plans it, asks the person, and writes it to the .tf files. */
export function requestAddTerraform(bridge: StudioHostBridge, sourceRevision: string, text: string): Promise<AddedTerraform> {
	return addedTerraform(bridge, requestId => ({ type: 'addTerraform', requestId, sourceRevision, text }));
}

/** Asks the host to write the Terraform for resources that are already in the cloud. Nothing is added yet. */
export function requestCloudImport(bridge: StudioHostBridge, sourceRevision: string, request: CloudImportRequest): Promise<CloudImportAnswer> {
	const requestId = crypto.randomUUID();
	return new Promise(resolve => {
		// Reading can take minutes, and the host always answers.
		const unsubscribe = bridge.subscribe(message => {
			if (message.type !== 'cloudImportReview' || message.requestId !== requestId) { return; }
			unsubscribe();
			resolve(message.answer);
		});
		bridge.post({ type: 'importFromCloud', requestId, sourceRevision, request });
	});
}

/** Adds an import that the person reviewed. */
export function requestAddCloudImport(bridge: StudioHostBridge, sourceRevision: string, reviewId: string): Promise<AddedTerraform> {
	return addedTerraform(bridge, requestId => ({ type: 'addCloudImport', requestId, sourceRevision, reviewId }));
}

export interface AddedTerraform { readonly ok: boolean; readonly message: string; readonly addresses?: readonly string[] }

function addedTerraform(bridge: StudioHostBridge, ask: (requestId: string) => Parameters<StudioHostBridge['post']>[0]): Promise<AddedTerraform> {
	const requestId = crypto.randomUUID();
	return new Promise(resolve => {
		// The host waits for a person to confirm, so there is no time limit on this one.
		const unsubscribe = bridge.subscribe(message => {
			if (message.type !== 'addTerraformResult' || message.requestId !== requestId) { return; }
			unsubscribe();
			resolve(message);
		});
		bridge.post(ask(requestId));
	});
}

export async function publicKeyFingerprint(text: string): Promise<string> {
	const invalid = new Error('Paste one OpenSSH Ed25519 or RSA public key.');
	const match = /^(ssh-ed25519|ssh-rsa)[ \t]+([A-Za-z0-9+/]{12,16384}={0,2})(?:[ \t]+[^\r\n]*)?$/.exec(text.trim());
	if (!match || /PRIVATE KEY/i.test(text)) { throw invalid; }
	let raw: string;
	try { raw = atob(match[2]); } catch { throw invalid; }
	const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
	const view = new DataView(bytes.buffer);
	let offset = 0;
	function field() {
		if (offset + 4 > bytes.length) { throw invalid; }
		const size = view.getUint32(offset);
		offset += 4;
		if (!size || offset + size > bytes.length) { throw invalid; }
		return bytes.subarray(offset, offset += size);
	}
	if (new TextDecoder().decode(field()) !== match[1]) { throw invalid; }
	if (match[1] === 'ssh-ed25519' ? field().length !== 32 : field().length > 8 || field().length < 256) { throw invalid; }
	if (offset !== bytes.length) { throw invalid; }
	const hash = await crypto.subtle.digest('SHA-256', bytes);
	return match[1] + ' SHA256:' + btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/=+$/, '');
}
