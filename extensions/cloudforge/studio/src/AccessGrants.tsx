import { useMemo, useState, type Dispatch } from 'react';
import { catalogueReady } from './catalogue.ts';
import { ensureTypes } from './cloudlab-core/catalog/index.ts';
import { resourceDefinition } from './fixture.ts';
import { directoryResourceEntry } from './identityCatalogue.ts';
import { grantAccess, grantProblem, grantSummaries, grantType, principalCandidates, principalOutput, principalProvider, roleDocsUrl, rolesForPrincipal, rolesForService, searchDirectoryRoles, searchRoles, serviceRole, targetCandidates, terraformDocsUrl, type ServiceRole } from './roleLibrary.ts';
import type { Action, Architecture, Resource } from './model.ts';
import { resourceTitle } from './resourceNaming.ts';

const levelText = { read: 'Read', invoke: 'Invoke', write: 'Write', admin: 'Admin' } as const;
const roleLabel = (role: ServiceRole) => role.title + (role.role && role.role !== role.title ? ' · ' + (role.provider === 'aws' ? role.role.split('/').at(-1) : role.role) : '') + ' (' + levelText[role.level] + ')';

/**
 * Access section in the inspector. On a service: who can access it, and "Grant access" to an
 * identity. On an identity: what it can access, and a grant on a resource or identity-wide.
 * Every grant is one real resource with typed references, added as one undoable edit.
 */
export function AccessGrants({ resource, architecture, dispatch }: { resource: Resource; architecture: Architecture; dispatch: Dispatch<Action> }) {
	const type = resourceDefinition(resource).type;
	const serviceRoles = useMemo(() => rolesForService(type), [type]);
	const canReceive = !!principalProvider(type) && resource.blockKind !== 'data';
	const [mode, setMode] = useState<'target' | 'principal'>(serviceRoles.length ? 'target' : 'principal');
	const isPrincipal = canReceive && (mode === 'principal' || !serviceRoles.length);
	const [principalId, setPrincipalId] = useState('');
	const [targetId, setTargetId] = useState('');
	const [roleId, setRoleId] = useState('');
	const [query, setQuery] = useState('');
	const [status, setStatus] = useState('');
	const [busy, setBusy] = useState(false);
	if (resource.kind === 'module' || (!serviceRoles.length && !canReceive)) { return null; }

	const summaries = grantSummaries(architecture);
	const byId = new Map(architecture.resources.map(item => [item.id, item]));
	const incoming = summaries.filter(summary => summary.targetId === resource.id);
	const outgoing = canReceive ? summaries.filter(summary => summary.principalId === resource.id) : [];

	// On an identity, the target decides the roles; on a service, the service does.
	const target = isPrincipal ? (targetId ? byId.get(targetId) : undefined) : resource;
	const principal = isPrincipal ? resource : (principalId ? byId.get(principalId) : undefined);
	const targetType = target ? resourceDefinition(target).type : undefined;
	const offered = target ? rolesForService(targetType!) : isPrincipal ? rolesForPrincipal(type) : [];
	const directoryMode = isPrincipal && !target && resource.provider === 'azure';
	const azureSearch = principal?.provider === 'azure' && query.trim() ? (target ? searchRoles(query, 'azure', 30) : directoryMode ? searchDirectoryRoles(query, 30) : []).filter(role => !offered.some(item => item.id === role.id)) : [];
	const role = roleId ? serviceRole(roleId) : undefined;
	const request = principal ? { principalId: principal.id, roleId, ...(target ? { targetId: target.id } : {}) } : undefined;
	const problem = request && roleId ? grantProblem(architecture, request) : undefined;

	const grant = () => {
		if (!request || !role || problem) { return; }
		setBusy(true);
		const kind = grantType(role, targetType);
		void (kind.startsWith('azuread_') ? Promise.resolve() : ensureTypes([kind])).catch(() => undefined).then(() => {
			const result = grantAccess(architecture, request, entryType => directoryResourceEntry(entryType) ?? catalogueReady(resource.provider)?.entries.find(entry => entry.type === entryType && entry.blockKind !== 'data'));
			setBusy(false);
			if (typeof result === 'string') { setStatus(result); return; }
			dispatch({ type: 'applyContent', label: result.label, architecture: result.architecture });
			setStatus(result.label + '. Review it in Code before planning.');
			setRoleId(''); setQuery('');
		});
	};
	const row = (summary: typeof summaries[number], other?: Resource) => (
		<li key={summary.grant.id}>
			<span>{summary.title}{other ? (summary.principalId === resource.id ? ' on ' : ' for ') + other.name : ''}</span>
			{summary.level === 'admin' && <span className="faint"> · broad</span>}
			<button type="button" className="link-button" aria-label={'Remove ' + summary.title + (other ? ' ' + other.name : '')} onClick={() => dispatch({ type: 'delete', id: summary.grant.id })}>Remove</button>
		</li>
	);
	const principals = principalCandidates(architecture, resource.provider).filter(item => item.id !== resource.id);
	const targets = isPrincipal ? targetCandidates(architecture, resource) : [];
	const kubelet = principal && resourceDefinition(principal).type === 'azurerm_kubernetes_cluster';
	return (
		<details className="form-section" open={incoming.length + outgoing.length > 0}>
			<summary>Access{incoming.length + outgoing.length ? ' · ' + (incoming.length + outgoing.length) : ''}</summary>
			<div className="form-section-body identity-editor">
				{canReceive && serviceRoles.length > 0 && <label>Grant
					<select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setRoleId(''); setTargetId(''); setPrincipalId(''); setStatus(''); }}>
						<option value="target">Another identity access to this resource</option>
						<option value="principal">This resource's identity access to something else</option>
					</select>
				</label>}
				{!isPrincipal && <p className="faint">Who can use this {target?.catalogue?.label ?? 'resource'}. A drawn line grants nothing: each grant is its own resource.</p>}
				{isPrincipal && <p className="faint">What this identity can use. Uses {principalOutput(type)} as the principal.</p>}
				{incoming.length > 0 && <ul className="access-grants" aria-label="Grants on this resource">{incoming.map(summary => row(summary, summary.principalId ? byId.get(summary.principalId) : undefined))}</ul>}
				{outgoing.length > 0 && <ul className="access-grants" aria-label="Grants to this identity">{outgoing.map(summary => row(summary, summary.targetId ? byId.get(summary.targetId) : undefined))}</ul>}
				{!isPrincipal && <label>Identity
					<select value={principalId} onChange={event => { setPrincipalId(event.target.value); setStatus(''); }}>
						<option value="">{principals.length ? 'Choose an identity' : 'Add a managed identity, role or service account first'}</option>
						{principals.map(item => <option key={item.id} value={item.id}>{resourceTitle(item, architecture)} · {item.catalogue?.label ?? resourceDefinition(item).type}</option>)}
					</select>
				</label>}
				{isPrincipal && <label>Resource
					<select value={targetId} onChange={event => { setTargetId(event.target.value); setRoleId(''); setStatus(''); }}>
						<option value="">{resource.provider === 'azure' ? 'Whole tenant (Microsoft Entra directory role)' : 'Whole identity (no specific resource)'}</option>
						{targets.map(item => <option key={item.id} value={item.id}>{resourceTitle(item, architecture)} · {item.catalogue?.label ?? resourceDefinition(item).type}</option>)}
					</select>
				</label>}
				{(offered.length > 0 || azureSearch.length > 0) && <label>Role
					<select value={roleId} onChange={event => { setRoleId(event.target.value); setStatus(''); }}>
						<option value="">Choose a role</option>
						<optgroup label="Suggested">{offered.map(item => <option key={item.id} value={item.id}>{roleLabel(item)}</option>)}</optgroup>
						{azureSearch.length > 0 && <optgroup label={directoryMode ? 'Entra directory roles' : 'Azure built-in roles'}>{azureSearch.map(item => <option key={item.id} value={item.id}>{roleLabel(item)}</option>)}</optgroup>}
					</select>
				</label>}
				{principal?.provider === 'azure' && (target || directoryMode) && <label>{directoryMode ? 'Find another Entra directory role' : 'Find another Azure built-in role'}
					<input type="search" value={query} placeholder={directoryMode ? 'For example Security Administrator' : 'For example Monitoring Contributor'} onChange={event => setQuery(event.target.value)}/>
				</label>}
				{role && <p>{role.detail}{role.roleId ? ' Role id ' + role.roleId + '.' : ''}</p>}
				{role?.note && <p role="note">{role.note}</p>}
				{role && <p className="access-links">{roleDocsUrl(role) && <a href={roleDocsUrl(role)} target="_blank" rel="noreferrer">{role.grant === 'entra-directory' ? 'Directory role on Microsoft Learn' : role.grant === 'cosmos-sql' ? 'Cosmos DB data roles on Microsoft Learn' : role.provider === 'azure' ? 'Role on Microsoft Learn' : role.provider === 'aws' ? (role.actions ? 'AWS actions reference' : 'Managed policy reference') : 'Role on Google Cloud'}</a>}{terraformDocsUrl(grantType(role, targetType)) && <a href={terraformDocsUrl(grantType(role, targetType))} target="_blank" rel="noreferrer">Terraform: {grantType(role, targetType)}</a>}</p>}
				{role?.provider === 'aws' && role.actions && <p className="faint">Adds an inline policy on the role, limited to this resource: {role.actions.join(', ')}.</p>}
				{role?.provider === 'aws' && !role.actions && <p className="faint">Attaches the AWS managed policy {role.role}. It is not limited to one resource.</p>}
				{role?.grant === 'cosmos-sql' && <p className="faint">Adds a Cosmos DB SQL role assignment on the account with the built-in role definition {role.roleId}.</p>}
				{role?.grant === 'entra-directory' && <p className="faint">Adds a directory role assignment, and an azuread_directory_role that activates {role.role} unless the architecture has one.</p>}
				{kubelet && <p className="faint">Uses the cluster's kubelet identity (kubelet_identity[0].object_id), which nodes use to pull images and reach storage.</p>}
				{role?.level === 'admin' && <p role="alert">Broad access. Prefer a narrower role where one fits.</p>}
				{problem && <p role="status">{problem}</p>}
				{role && principal && !problem && <button type="button" aria-busy={busy || undefined} disabled={busy} onClick={grant}>Grant {role.title.toLowerCase()}{target && target.id !== resource.id ? ' on ' + resourceTitle(target, architecture) : ''}{!isPrincipal ? ' to ' + principal.name : ''}</button>}
				{status && <p role="status">{status}</p>}
			</div>
		</details>
	);
}
