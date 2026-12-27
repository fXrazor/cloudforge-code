import type { SshKeyAlgorithm } from '../../src/credentialsModel.ts';

/** What CloudForge can make for a field, without the value ever reaching the Studio when it is a secret. */
export type CredentialField =
	/** A public key as one line, or as an entry of the metadata of a Google Cloud machine. */
	| { readonly kind: 'sshKey'; readonly algorithm: SshKeyAlgorithm; readonly format: 'openssh' | 'gcpMetadata' }
	| { readonly kind: 'password' };

const ed25519 = { kind: 'sshKey', algorithm: 'ed25519', format: 'openssh' } as const;
/** For arguments that the provider documents for RSA only, or does not say. */
const rsa = { kind: 'sshKey', algorithm: 'rsa4096', format: 'openssh' } as const;
const gcp = { kind: 'sshKey', algorithm: 'ed25519', format: 'gcpMetadata' } as const;

/** Checked against the documentation of azurerm 5.16, aws 6.75 and google 8.12. */
const SSH_FIELDS: Readonly<Record<string, CredentialField>> = {
	'azurerm_linux_virtual_machine.admin_ssh_key.public_key': ed25519,
	'azurerm_linux_virtual_machine_scale_set.admin_ssh_key.public_key': ed25519,
	'azurerm_orchestrated_virtual_machine_scale_set.os_profile.linux_configuration.admin_ssh_key.public_key': ed25519,
	'azurerm_ssh_public_key.public_key': rsa,
	'azurerm_kubernetes_cluster.linux_profile.ssh_key.key_data': rsa,
	'azurerm_storage_account_local_user.ssh_authorized_key.key': rsa,
	'aws_key_pair.public_key': ed25519,
	'aws_lightsail_key_pair.public_key': ed25519,
	'aws_transfer_ssh_key.body': ed25519,
	'google_os_login_ssh_public_key.key': ed25519,
	'google_compute_instance.metadata': gcp,
	'google_compute_instance_template.metadata': gcp,
	'google_compute_region_instance_template.metadata': gcp,
	'google_compute_project_metadata.metadata': gcp,
};

/** `path` is the Terraform path of the field, with or without the numbers of repeated blocks. */
export function credentialField(typeName: string, path: string): CredentialField | undefined {
	const plain = path.split('.').filter(part => !/^\d+$/.test(part)).join('.');
	const field = Object.hasOwn(SSH_FIELDS, typeName + '.' + plain) ? SSH_FIELDS[typeName + '.' + plain] : undefined;
	return field ?? (/(?:^|[._])(?:password|passwd)(?:_wo)?$/.test(plain) ? { kind: 'password' } : undefined);
}

/** A name the service accepts for a key pair. RSA keys say so, because one resource may need both kinds. */
export function sshKeyName(name: string, algorithm: SshKeyAlgorithm): string {
	const base = name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^[^A-Za-z_]+/, '').replace(/^TF_VAR_/, '') || 'server';
	return algorithm === 'rsa4096' ? base.slice(0, 60) + '_rsa' : base.slice(0, 64);
}

const metadata = (text: string): Record<string, unknown> | undefined => {
	if (!text.trim()) { return {}; }
	try {
		const value: unknown = JSON.parse(text);
		return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
	} catch { return undefined; }
};

/** A Linux login name, as Google Cloud puts it in front of the key. */
export const isLoginName = (name: string): boolean => /^[a-z_][a-z0-9_-]{0,31}$/.test(name);

/** Adds a key for a login name to `ssh-keys`, next to the ones that are there. `undefined` when the field holds something else than a map of texts. */
export function withGcpSshKey(text: string, login: string, publicKey: string): string | undefined {
	const map = metadata(text);
	const known = map?.['ssh-keys'];
	if (!map || !isLoginName(login) || known !== undefined && known !== null && typeof known !== 'string') { return undefined; }
	const line = login + ':' + publicKey;
	const lines = (known ?? '').split('\n').filter(item => item.trim());
	return JSON.stringify({ ...map, 'ssh-keys': (lines.includes(line) ? lines : [...lines, line]).join('\n') });
}

const PUBLIC_KEY = /(?:ssh-ed25519|ssh-rsa) [A-Za-z0-9+/]{40,}={0,2}(?: [\w.@-]+)?/;

/** The public key a field holds, or the last one when it holds more. */
export function publicKeyIn(text: string, format: 'openssh' | 'gcpMetadata'): string | undefined {
	if (format === 'openssh') { return PUBLIC_KEY.exec(text.trim())?.[0] === text.trim() ? text.trim() : undefined; }
	const keys = metadata(text)?.['ssh-keys'];
	return typeof keys === 'string' ? keys.split('\n').map(line => PUBLIC_KEY.exec(line)?.[0]).filter(key => key !== undefined).at(-1) : undefined;
}
