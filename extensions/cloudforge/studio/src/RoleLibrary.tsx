import { useState } from 'react';
import { azureBuiltInRoles } from './azureBuiltInRoles.ts';
import { grantType, roleDocsUrl, searchRoles, serviceRoles, terraformDocsUrl, type RoleProvider, type ServiceRole } from './roleLibrary.ts';

const names: Record<RoleProvider, string> = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud' };
const short = (type: string) => type.replace(/^(azurerm|aws|google)_/, '').replaceAll('_', ' ');

/** Searchable role library in Identity & Access. Granting happens in a resource's Access section. */
export function RoleLibrary({ provider, search }: { provider?: RoleProvider; search: string }) {
	const [open, setOpen] = useState('');
	const [copied, setCopied] = useState('');
	const roles = searchRoles(search, provider, search.trim() ? 60 : serviceRoles.length);
	const copy = (role: ServiceRole) => {
		const text = role.roleId ?? role.role;
		void navigator.clipboard?.writeText(text).then(() => setCopied(role.id), () => setCopied(''));
	};
	return <details className="lab-category">
		<summary>Role library · {serviceRoles.length} service roles, {azureBuiltInRoles.length} Azure built-in</summary>
		<div className="lib-note"><p>Select a service or identity on the canvas, then use <b>Access</b> in the inspector to grant one of these roles with typed references.</p></div>
		<div className="res-list">
			{!roles.length && <p className="lib-note">No matching roles.</p>}
			{roles.map(role => <div key={role.id}>
				<button type="button" className="res-pick" aria-expanded={open === role.id} onClick={() => setOpen(open === role.id ? '' : role.id)}>
					<span className="res-text"><span className="res-name">{role.title}</span>
						<span className="res-type">{names[role.provider]} · {role.level}{role.targets.length ? ' · ' + role.targets.slice(0, 3).map(short).join(', ') + (role.targets.length > 3 ? '…' : '') : role.provider === 'azure' ? ' · any scope' : ' · whole identity'}</span></span>
				</button>
				{open === role.id && <div className="identity-editor lib-note">
					<p>{role.detail}</p>
					{role.role && <p className="faint">{role.provider === 'azure' ? 'role_definition_name' : role.provider === 'gcp' ? 'role' : 'policy_arn'} = {role.role}</p>}
					{role.roleId && <p className="faint">Role id {role.roleId}</p>}
					{role.actions && <p className="faint">Inline policy on the target ARN: {role.actions.join(', ')}</p>}
					{role.note && <p role="note">{role.note}</p>}
					<p className="access-links">{roleDocsUrl(role) && <a href={roleDocsUrl(role)} target="_blank" rel="noreferrer">Role reference</a>}<a href={terraformDocsUrl(grantType(role, role.targets[0]))} target="_blank" rel="noreferrer">Terraform: {grantType(role, role.targets[0])}</a></p>
					{(role.roleId || role.role) && <button type="button" onClick={() => copy(role)}>{copied === role.id ? 'Copied' : role.roleId ? 'Copy role id' : 'Copy role'}</button>}
				</div>}
			</div>)}
		</div>
	</details>;
}
