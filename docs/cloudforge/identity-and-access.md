# Identity & Access in CloudForge Studio

This guide explains how identities, roles and grants work in Studio, how they fit with the rest of an architecture and what Terraform each step writes. The full list of roles is in the [identity role reference](identity-role-reference.md), which is generated from the role library.

## The pieces

| Term | Meaning | Azure | AWS | Google Cloud |
| --- | --- | --- | --- | --- |
| **Identity** (principal) | Who acts | [`azurerm_user_assigned_identity`](https://registry.terraform.io/providers/hashicorp/azurerm/5.16.0/docs/resources/user_assigned_identity), a workload's system-assigned identity (`identity { type = "SystemAssigned" }`), an Entra [`azuread_service_principal`](https://registry.terraform.io/providers/hashicorp/azuread/latest/docs/resources/service_principal) | [`aws_iam_role`](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/iam_role) | [`google_service_account`](https://registry.terraform.io/providers/hashicorp/google/8.12.0/docs/resources/service_account) |
| **Attachment** | Which identity a workload runs as | `identity` block on the workload | [`aws_iam_instance_profile`](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/iam_instance_profile) for EC2, `role` on Lambda, `task_role_arn` on ECS | `service_account` on Compute, Cloud Run and Functions |
| **Role** | A named set of permissions | Built-in role such as Key Vault Secrets User | Inline policy actions or an AWS managed policy | Predefined role such as `roles/secretmanager.secretAccessor` |
| **Scope** (target) | What the role applies to | Resource, resource group or subscription id | Resource ARN | The resource (bucket, secret…) or the project |
| **Grant** | Role + identity + scope | [`azurerm_role_assignment`](https://registry.terraform.io/providers/hashicorp/azurerm/5.16.0/docs/resources/role_assignment); Cosmos DB data: [`azurerm_cosmosdb_sql_role_assignment`](https://registry.terraform.io/providers/hashicorp/azurerm/5.16.0/docs/resources/cosmosdb_sql_role_assignment); tenant-wide Entra roles: [`azuread_directory_role_assignment`](https://registry.terraform.io/providers/hashicorp/azuread/latest/docs/resources/directory_role_assignment) | [`aws_iam_role_policy`](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/iam_role_policy) or [`aws_iam_role_policy_attachment`](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/iam_role_policy_attachment) | the service's `google_*_iam_member`, or [`google_project_iam_member`](https://registry.terraform.io/providers/hashicorp/google/8.12.0/docs/resources/google_project_iam) |
| **Trust** (federation) | Who may become the identity | [`azurerm_federated_identity_credential`](https://registry.terraform.io/providers/hashicorp/azurerm/5.16.0/docs/resources/federated_identity_credential) | `assume_role_policy` on the role, [`aws_iam_openid_connect_provider`](https://registry.terraform.io/providers/hashicorp/aws/6.75.0/docs/resources/iam_openid_connect_provider) | [`google_iam_workload_identity_pool_provider`](https://registry.terraform.io/providers/hashicorp/google/8.12.0/docs/resources/iam_workload_identity_pool_provider) |

**Attachment and permission are separate.** Attaching an identity to a web app lets the app sign in as that identity; it grants nothing. A grant gives the identity a role on a target; it does not attach it anywhere. A working design needs both. A line drawn on the canvas is neither: it is decoration only.

## How they fit together

```mermaid
flowchart LR
  W[Workload<br>web app, Lambda, VM, Cloud Run] -- attachment --> I[Identity<br>managed identity, IAM role, service account]
  T[Trust<br>federated credential, assume role policy] -. who may become .-> I
  G[Grant<br>role assignment, role policy, IAM member] -- principal --> I
  G -- scope --> S[Service<br>Key Vault, bucket, queue, registry]
  R[Role library] -. role .-> G
```

In Terraform each arrow is a reference, for example `principal_id = azurerm_user_assigned_identity.worker.principal_id` and `scope = azurerm_key_vault.app.id`. Studio writes and checks these references; you never type ids.

## Where things are in Studio

| Place | Use it to |
| --- | --- |
| Resource palette → provider picker → **Identity & Access** | Add identities, permissions, trust and lookups from every cloud, grouped as Workload identities, Directory applications, Users and groups, Permissions, Trust and federation, Existing references. |
| Provider picker → **Microsoft Entra ID** | Directory objects (applications, service principals, groups). Needs the Entra (hashicorp/azuread) schema from Provider Library. |
| Identity & Access → **Workload patterns** | Insert a ready pair: Azure blob reader, Key Vault secret reader, ACR pull; AWS EC2 instance profile, Lambda execution role, ECS task execution role; Google log writer. |
| Identity & Access → **Role library** | Browse or search every role, see its id, what it applies to, and open its Terraform and cloud reference pages. |
| Inspector → **Access** (on a service) | See who can use the service and grant an identity a role on it. |
| Inspector → **Access** (on an identity or a workload with an identity) | See what it can use and grant it a role on a resource, or an identity-wide AWS managed policy or Google project role. |
| Inspector → **Workload identity** | Attach a managed identity or service account to a workload. |
| Problems panel and the identity review before Deploy | Checks listed below. |

## Give an identity access to a service

1. Add the service (for example a Key Vault) and the identity (a user-assigned identity, an IAM role, a service account, or a workload such as a web app).
2. Select the **service**, open **Access**. Choose the identity, then a role from **Suggested** (least privilege first). For Azure you can also type in **Find another Azure built-in role** to choose any of the 507 built-in roles.
3. Read the description, the note and the links under the role, then press **Grant**. One undo removes everything the grant added.
4. Open Code to see the result. Plan before applying.

**Tenant-wide Microsoft Entra roles.** Select the **identity** (a managed identity, a workload or a service principal), open **Access**, choose *This resource's identity access to something else* if asked, and leave **Resource** on *Whole tenant*. Suggested directory roles appear (Directory Readers first); **Find another Entra directory role** searches all 139. The identity running Terraform needs Privileged Role Administrator or `RoleManagement.ReadWrite.Directory`.

**Cosmos DB data.** Select the Cosmos DB account, open **Access** and choose *Read Cosmos DB data* or *Read and write Cosmos DB data*. These are the NoSQL API built-in data roles; the account-level roles (Account Reader, DocumentDB Account Contributor) do not reach data.

What Studio writes:

```hcl
# Azure: a web app reads Key Vault secrets with its own identity
resource "azurerm_linux_web_app" "app" {
  identity {
    type = "SystemAssigned"          # added by the grant if missing
  }
}
resource "azurerm_role_assignment" "app_key_vault_secrets_user_vault" {
  scope                = azurerm_key_vault.vault.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.app.identity[0].principal_id
  principal_type       = "ServicePrincipal"
}

# AWS: a role reads one bucket only
resource "aws_iam_role_policy" "worker_read_objects_uploads" {
  name = "worker-read-objects-uploads"
  role = aws_iam_role.worker.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "ReadObjects"
      Effect   = "Allow"
      Action   = ["s3:GetObject", "s3:ListBucket"]
      Resource = [aws_s3_bucket.uploads.arn, "${aws_s3_bucket.uploads.arn}/*"]
    }]
  })
}

# Azure: a function app reads Cosmos DB data (NoSQL API)
resource "azurerm_cosmosdb_sql_role_assignment" "fn_cosmos_db_built_in_data_reader_docs" {
  resource_group_name = azurerm_resource_group.rg.name      # same as the account
  account_name        = azurerm_cosmosdb_account.docs.name
  scope               = azurerm_cosmosdb_account.docs.id
  principal_id        = azurerm_linux_function_app.fn.identity[0].principal_id
  role_definition_id  = "${azurerm_cosmosdb_account.docs.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000001"
}

# Entra: a managed identity reads the directory (tenant-wide)
resource "azuread_directory_role" "directory_role_directory_readers" {
  template_id = "88d8e3e3-8f55-4a1e-953a-9b9898b8876b"   # added once per role
}
resource "azuread_directory_role_assignment" "uai_directory_readers" {
  role_id             = azuread_directory_role.directory_role_directory_readers.template_id
  principal_object_id = azurerm_user_assigned_identity.uai.principal_id
}

# Google: a service account reads one secret
resource "google_secret_manager_secret_iam_member" "runner_secret_accessor_token" {
  secret_id = google_secret_manager_secret.token.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.runner.member
}
```

### Which identity attribute is used

| Identity | Reference written | Why |
| --- | --- | --- |
| User-assigned identity | `principal_id` | The Entra object id used for authorization. Its `id` is the Azure resource id, used only for attachment. |
| Workload with an identity block (131 AzureRM types) | `identity[0].principal_id` | The workload's system-assigned identity. Studio turns on `SystemAssigned` if needed (keeping any user-assigned ids). |
| AKS cluster | `kubelet_identity[0].object_id` | The kubelet identity pulls images and reads storage from nodes. For a control-plane grant (for example Network Contributor on a subnet), edit it to `identity[0].principal_id` in Code. |
| Entra service principal | `object_id` | Not `client_id`, which is the application id. |
| AWS IAM role | `name` | `aws_iam_role_policy.role` and `aws_iam_role_policy_attachment.role` take the role name. |
| Google service account | `member` | Already in `serviceAccount:<email>` form. |

## Checks Studio runs

| Check | Where |
| --- | --- |
| Key Vault role on a vault without `rbac_authorization_enabled = true` (access policies ignore roles) | Problems |
| A library role on a service it is not designed for | Problems |
| Role assignment missing scope, principal or role (also Cosmos DB data and directory role assignments) | Problems |
| Global Administrator, Privileged Role Administrator or Privileged Authentication Administrator given to a workload | Problems |
| Grant referencing an identity that was removed | Problems (error) |
| Wrong identifier kind, for example a client id where an object id is needed | Problems (error) |
| Broad roles (Owner, Contributor, AdministratorAccess, `roles/owner`) and public members (`allUsers`) | Problems and before Deploy |
| Google member and authoritative binding for the same role | Problems (error) |
| Federation without an exact issuer, audience and subject | Problems |
| Policy JSON: `*` on `*`, whole-service wildcards, `iam:PassRole` on every role, missing trust conditions | Policy editor and Problems |

Studio cannot prove effective permissions in the cloud, which principal the provider process uses, or whether a directory consent exists. Check those in the plan and the cloud console.

## Choose a provider

| Work | Provider |
| --- | --- |
| Add a system or user-assigned managed identity and give it Azure resource access | AzureRM |
| Give an existing principal access using its trusted object ID | AzureRM |
| Create an Entra application or service principal, or resolve it with a Terraform directory lookup | AzureAD |
| Create a directory principal and give it a role on an Azure resource | AzureAD and AzureRM |
| Configure AWS roles or Google service accounts | AWS or Google |

Entra is optional. Open Provider Library to obtain the matching Microsoft Entra ID schema when you need directory objects. A downloaded package and a schema are separate. If Studio cannot choose an unambiguous schema for the engine or the current lock, review the provider source, release and schema import. An imported preview does not verify a lock. Existing authored provider constraints are retained. Review any changes to an existing terraform block in Code.

## Model a workload with a pattern

1. In **Identity & Access**, open **Workload patterns**. Each choice previews the resources it will insert. The Azure patterns grant blob reading, Key Vault secret reading or image pulling at a supplied scope. The AWS patterns create an EC2 trust role and instance profile, a Lambda execution role or an ECS task execution role. The Google pattern creates a service account and project log-writer membership.
2. Review the inputs in Variables. Attach the identity in the workload inspector where supported. The AWS patterns grant no data permissions: add those from the service's Access section.
3. For a directory application, use its client ID on the service principal. In the role assignment, select the receiving directory's service principal object ID or the managed identity's principal ID. Verify the subscription and tenant before planning. The inspector's provider control selects a configuration already declared in source.
4. Toggle **Identity relationships** in canvas visibility settings. Typed links use the shared resource model. The generated references, roles and supporting resources are visible in Code. Undo removes a pattern as one edit.
5. Check the Studio identity summary and then inspect the actual changes in Deployment Center.

## Reference an existing identity

In a trusted hosted workspace, choose **Find existing identities**. The default project link determines the scope. The picker lists managed identities, directory service principals and applications, AWS roles or Google service accounts. Microsoft Graph uses a separate audience from ARM. General application and service principal listing needs appropriate directory permission. The picker does not grant consent. Azure inventory currently supports the public Azure cloud.

The picker can copy a reference. For an application or service principal, explicitly choosing **Add Terraform data source** adds a lookup if its selected schema supports the object ID. This introduces a provider requirement. It does not import the identity into state. Keep role names, client IDs and principal object IDs distinct.

## Federation

On a new Azure managed identity or Entra application federated credential, **Trust a Kubernetes service account** fills an HTTPS issuer, a namespace-specific subject and the Azure public token exchange audience. On a new Google workload pool provider, **Trust an AWS role** limits the subject mapping to an account and assumed role. Review the pool, project, mappings and trust conditions separately from the IAM grant. The helpers do not exchange real credentials.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Grant button missing | The role does not apply to that service, or the identity and service are in different clouds. The message under the role says which. |
| "Add a managed identity, role or service account first" | No identity of that cloud is on the canvas. Add one, or select a workload that has (or can have) an identity. |
| Key Vault returns 403 after apply | The vault uses access policies. Set `rbac_authorization_enabled = true` (AzureRM 5.x name) or use an access policy instead. |
| `PrincipalNotFound` on first apply | A new identity can take a minute to replicate. `principal_type = "ServicePrincipal"` (set by Studio) avoids most cases; re-run apply if it persists. |
| AKS cannot pull from ACR | Grant AcrPull to the AKS cluster (kubelet identity), not to the control-plane identity. |
| Cosmos DB data access denied | Use *Read Cosmos DB data* or *Read and write Cosmos DB data* (a `azurerm_cosmosdb_sql_role_assignment`); account roles do not reach data. The account must use the NoSQL API. |
| Directory role assignment fails with 403 | The identity running Terraform needs Privileged Role Administrator or the `RoleManagement.ReadWrite.Directory` application permission. |
| AWS SecureString parameter unreadable | Also grant **Decrypt with key** on its KMS key. |

## Maintenance

- Azure built-in roles: `node scripts/build-azure-roles.mjs` in `extensions/cloudforge/studio` refetches Microsoft's list (MicrosoftDocs/azure-docs) and the AzureRM identity workload list.
- Entra directory roles: `node scripts/build-entra-roles.mjs` refetches the template ids from MicrosoftDocs/entra-docs (permissions-reference.md) into `src/entraDirectoryRoles.ts`.
- Role reference: `node scripts/build-identity-docs.ts` rewrites [identity-role-reference.md](identity-role-reference.md) from the library.
- `src/roleLibrary.test.ts` audits every role, grant field and reference against the bundled AzureRM 5.16.0, AWS 6.75.0 and Google 8.12.0 schemas (and the two AzureAD 3.10.0 types grants use), and checks every documentation link. After a provider upgrade, re-run it with the new forms.
- Identity icons come from the official Azure, AWS and Google icon sets in the icon library (`src/identityIcons.ts`).

See the [six specifications](../../spec/capability-map.md#independent-identity-providers-and-identity--access) and [original audit and sources](terraform-workspace/research/identity-library-review.md).
