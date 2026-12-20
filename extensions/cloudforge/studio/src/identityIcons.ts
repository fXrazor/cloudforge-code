/**
 * Identity icons for every provider. The bundled catalogues give most identity types a shared
 * or unrelated icon (all AWS IAM types used IAM Identity Center, a user-assigned identity used
 * "risky users", Google service accounts the generic cloud). These come from the official
 * Azure, AWS and Google Cloud architecture icon sets in the bundled icon library.
 */
const lib = (slug: string) => 'icon-library/thesvg/' + slug + '.svg';
const awsIam = (part: string) => lib('aws-res-aws-identity-access-management-' + part);

/** Microsoft Entra ID product mark (the Azure icon set's Entra ID / Active Directory icon). */
export const entraIcon = 'catalog-icons/azure/azure-active-directory.svg';
const entra = {
	app: lib('azure-app-registrations'), enterprise: lib('azure-enterprise-applications'), tenant: lib('azure-tenant-properties'),
	external: lib('azure-external-identities'), groups: lib('azure-groups'), users: lib('azure-users'),
	roles: lib('azure-entra-identity-roles-and-administrators'), custom: lib('azure-entra-identity-custom-roles'),
	units: lib('azure-administrative-units'), conditional: lib('azure-conditional-access'), governance: lib('azure-identity-governance'),
	pim: lib('azure-entra-privleged-identity-management'), managed: lib('azure-managed-identities'),
};
const gcpIam = lib('gcp-identity-and-access-management');

const exact: Record<string, string> = {
	// Microsoft Entra ID (hashicorp/azuread)
	azuread_application: entra.app, azuread_application_registration: entra.app, azuread_application_password: entra.app,
	azuread_application_certificate: entra.app, azuread_application_api_access: entra.app, azuread_application_identifier_uri: entra.app,
	azuread_application_owner: entra.app, azuread_application_redirect_uris: entra.app, azuread_application_app_role: entra.roles,
	azuread_application_permission_scope: entra.roles, azuread_application_pre_authorized: entra.app, azuread_application_known_clients: entra.app,
	azuread_application_fallback_public_client: entra.app, azuread_application_optional_claims: entra.app, azuread_application_from_template: entra.app,
	azuread_application_template: entra.app, azuread_application_published_app_ids: entra.app,
	azuread_application_federated_identity_credential: entra.external, azuread_application_flexible_federated_identity_credential: entra.external,
	azuread_service_principal: entra.enterprise, azuread_service_principals: entra.enterprise, azuread_service_principal_password: entra.enterprise,
	azuread_service_principal_certificate: entra.enterprise, azuread_service_principal_token_signing_certificate: entra.enterprise,
	azuread_service_principal_delegated_permission_grant: entra.roles, azuread_service_principal_claims_mapping_policy_assignment: entra.enterprise,
	azuread_app_role_assignment: entra.roles, azuread_client_config: entra.tenant, azuread_domains: entra.tenant, azuread_directory_object: entra.tenant,
	azuread_group: entra.groups, azuread_groups: entra.groups, azuread_group_member: entra.groups, azuread_group_role_management_policy: entra.pim,
	azuread_user: entra.users, azuread_users: entra.users, azuread_invitation: entra.external, azuread_user_flow_attribute: entra.external,
	azuread_administrative_unit: entra.units, azuread_administrative_unit_member: entra.units, azuread_administrative_unit_role_member: entra.units,
	azuread_directory_role: entra.roles, azuread_directory_roles: entra.roles, azuread_directory_role_member: entra.roles, azuread_directory_role_assignment: entra.roles,
	azuread_directory_role_eligibility_schedule_request: entra.pim, azuread_directory_role_templates: entra.roles, azuread_custom_directory_role: entra.custom,
	azuread_conditional_access_policy: entra.conditional, azuread_named_location: entra.conditional, azuread_authentication_strength_policy: entra.conditional,
	azuread_claims_mapping_policy: entra.enterprise, azuread_privileged_access_group_assignment_schedule: entra.pim, azuread_privileged_access_group_eligibility_schedule: entra.pim,
	azuread_synchronization_job: entra.enterprise, azuread_synchronization_secret: entra.enterprise, azuread_synchronization_job_provision_on_demand: entra.enterprise,
	// AzureRM identity and access
	azurerm_user_assigned_identity: entra.managed, azurerm_federated_identity_credential: entra.external,
	azurerm_role_assignment: 'catalog-icons/azure/azure-ad-roles-and-administrators.svg', azurerm_role_definition: entra.custom,
	azurerm_pim_active_role_assignment: entra.pim, azurerm_pim_eligible_role_assignment: entra.pim, azurerm_role_management_policy: entra.pim,
	// AWS IAM
	aws_iam_role: awsIam('role'), aws_iam_service_linked_role: awsIam('role'), aws_iam_instance_profile: awsIam('role'),
	aws_iam_openid_connect_provider: awsIam('aws-sts'), aws_iam_saml_provider: awsIam('aws-sts'), aws_iam_outbound_web_identity_federation: awsIam('aws-sts'),
	aws_iam_security_token_service_preferences: awsIam('aws-sts'), aws_iam_virtual_mfa_device: awsIam('mfa-token'),
	aws_iam_access_key: awsIam('long-term-security-credential'), aws_iam_service_specific_credential: awsIam('long-term-security-credential'),
	aws_iam_signing_certificate: awsIam('long-term-security-credential'), aws_iam_server_certificate: awsIam('long-term-security-credential'),
	aws_iam_user_ssh_key: awsIam('long-term-security-credential'), aws_iam_user_login_profile: awsIam('long-term-security-credential'),
	aws_iam_account_alias: lib('aws-aws-identity-and-access-management'), aws_iam_account_password_policy: lib('aws-aws-identity-and-access-management'),
	aws_iam_organizations_features: lib('aws-aws-organizations'), aws_eks_pod_identity_association: awsIam('role'),
	// Google Cloud IAM
	google_service_account: gcpIam, google_service_account_key: gcpIam, google_service_account_iam_member: gcpIam,
	google_service_account_iam_binding: gcpIam, google_service_account_iam_policy: gcpIam,
	google_project_iam_custom_role: gcpIam, google_organization_iam_custom_role: gcpIam,
	google_iam_oauth_client: lib('gcp-identity-platform'), google_iam_oauth_client_credential: lib('gcp-identity-platform'),
};

/** The identity icon for a Terraform type, or undefined to keep the catalogue's icon. */
export function identityIcon(type: string): string | undefined {
	if (Object.hasOwn(exact, type)) { return exact[type]; }
	if (/^aws_iam_(user|group)(_|$)/.test(type) && /polic/.test(type)) { return awsIam('permissions'); }
	if (/^aws_iam_(user|group|user_group_membership|group_membership)$/.test(type)) { return lib('aws-aws-identity-and-access-management'); }
	if (/^aws_iam_.*polic/.test(type)) { return awsIam('permissions'); }
	if (/^aws_iam_/.test(type)) { return lib('aws-aws-identity-and-access-management'); }
	if (/^google_(project|folder|organization)_iam_/.test(type)) { return gcpIam; }
	if (/^google_iam_(workforce|workload_identity)_pool/.test(type)) { return lib('gcp-workload-identity-pool'); }
	if (type.startsWith('azuread_')) { return entraIcon; }
	return undefined;
}
