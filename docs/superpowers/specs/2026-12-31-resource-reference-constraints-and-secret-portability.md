# Resource reference constraints and where secrets live

31 December 2026. Dale asked where Windows credentials go, how to delete them, how a project can move to another PC or to GitHub, and why a Google database connection's Project field could be pointed at an Azure NIC. He asked for this document so the remaining fields can be walked one resource at a time, and for the rule to apply everywhere the expression builder offers a resource.

Governance is a different job. It stays in `docs/superpowers/specs/2026-12-31-governance-policy-studio-and-workflow-studio-design.md`. Do not build it from this file.

The running Studio uses the built webview. These form changes show after that bundle is rebuilt. No installer.

## Where a secret is, and how to delete it

CloudForge keeps three different stores. They are easy to mix up. None of them puts the secret value in Git.

| What | Where it sits | How to remove it |
| --- | --- | --- |
| A variable marked sensitive, after **Set secret** or **Store it sealed** | This Windows user. Studio calls the service `studioInput` action `store`. The desktop says Windows Credential Manager. The value is not in the project folder. | **Variables**, open the variable, **Forget secret**. That calls `forget`. |
| A project secret made in Cloud Accounts (passwords and SSH keys CloudForge generates) | Windows DPAPI, in the Windows profile. The webview only sees the name. | **Cloud Accounts**, **Project Secrets (Encrypted Local Store)**, **Delete**. That calls `deleteProjectSecret`. |
| A cloud account key | Azure and AWS: Windows Credential Manager. Google service-account keys: Windows DPAPI. The AWS target documented in `extensions/cloudforge/TEST-CHECKLIST-ksv8z9.md` is the generic credential `CloudForge/<numbers>/aws`. This repo does not name the variable-secret target. The Rust service is not in this repo. | **Cloud Accounts**, on that account, **Delete key**. Unlinking removes the local key only. It does not revoke the key in the cloud, and it does not sign out of the CLI. |

**Create sensitive variable** on a field such as `disk_encryption_key_raw` does not mint a key and does not write Credential Manager. It declares an empty sensitive variable and points the field at `var.<name>`. The value is stored only after **Set secret** or **Store it sealed**.

On deploy, a stored secret is handed to Terraform as `TF_VAR_<name>` for that run. It is not written into the `.tf` files.

## What travels, and what must not

| | Another PC by copying the folder | GitHub, including Share Project | Another PC by protected package |
| --- | --- | --- | --- |
| Variable names, types, and `sensitive = true` | Yes, they are in the project | Yes | Yes |
| Sealed secret values and project secrets | No. They belong to this Windows user | No | Yes, if **saved secrets** is ticked |
| Values in `.tfvars`, and Terraform state | Yes, they are plain text in the project | No. Share Project gitignores them. A hand-made Git repo must ignore `*.tfvars` and `*.tfstate*` as well | Yes, if those boxes are ticked |
| A value typed into a `.tf` file | Yes | Yes. That is the leak | Yes |
| Cloud account keys and sign-ins | No | No | Never |

**File → Save Project as Protected Package** is the way to carry saved secrets to another computer. The file is age-encrypted (`age -d Shop.cfpackage | tar xz`). The password is not stored and has to travel separately. Opening the package creates a new folder. Sign in again in Cloud Accounts. The user guide is `docs/cloudforge/user-guide/protected-package.md` and `docs/cloudforge/user-guide/ssh-keys-and-passwords.md`.

Installing CloudForge on another PC does not move Credential Manager or DPAPI secrets.

## How companies share variables

Share the variable **definition** in Git. Share the **value** outside Git.

HashiCorp's own guidance, read 31 December 2026 from the Terraform language docs:

- `sensitive = true` redacts the value in plan and apply output, and marks expressions that use it as sensitive. The value is still recorded in state. Anyone who can read the state can read it. Source: [Manage sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data).
- `ephemeral = true` together with `sensitive` omits the value from state and plan files. CloudForge's sensitive-variable button does not set `ephemeral`. Do not describe a normal sensitive variable as if it stayed out of state.
- A `.tfvars` file is a normal way to supply a secret, and it must not be committed. HashiCorp's tutorial says GitHub's Terraform gitignore ignores `*.tfvars`, and the file has to be shared only with the people who should see it. Source: [Sensitive variables tutorial](https://developer.hashicorp.com/terraform/tutorials/configuration-language/sensitive-variables).
- The usual company path is `TF_VAR_<name>` from a CI secret, or a secrets manager (Vault, AWS Secrets Manager, Azure Key Vault, GCP Secret Manager), or short-lived credentials (OIDC) instead of a long-lived key. Arguments whose names end in `_wo` are write-only and are not stored in state. CloudForge's own guide says the same about `_wo`.

Putting secret values into the GitHub repo so they "carry over" would be the failure mode these guides exist to stop. The carry-over CloudForge already has is the protected package, with saved secrets optional and account keys excluded.

## What the screenshots got wrong

The canvas connection is a Google `database_migration_service_connection_profile` (provider schema hashicorp/google 8.12.0). Its **Project** argument is `project`. The saved expression pointed at `nic-cloudforge-vm`, an `azurerm_network_interface`. **Edit** then listed every resource on the board: Azure identities, NICs, public IPs, an AWS KMS key, a Log Analytics workspace, and the Google project, and it left the attribute as a free-text box (`project_id` typed onto the Azure resource).

Two different pickers existed:

- The typed **Reference** control already calls `eligibleReferenceTargets`. That drops another cloud, a type that is not in `refTypes`, and a cycle.
- The expression builder in `ConfiguredValue` listed every non-module resource and accepted any attribute. That is the dialog in the screenshot. It did not call `eligibleReferenceTargets`.

`project` also never became a reference. Inference only matched `*_id` and Azure `*_name`. A Google `project` field had no `refTypes`, so even the typed picker had nothing to constrain it to.

**Use inherited new-group-83.project_id** was already the right value. Inheritance is unchanged.

## The rule that now applies to every field

`expressionResourceChoices` in `fieldBindings.ts` is the one list. The expression builder uses it whenever the field knows which resource it belongs to.

1. Same cloud, always. `Resource.provider` is `azure`, `aws`, or `gcp`. An Azure NIC is never offered on a Google resource. Catalogue types still start with `google_`, `azurerm_`, or `aws_`. Compare `resource.provider`, not the catalogue provider id `"google"`.
2. When the argument has `refTypes`, the list is `eligibleReferenceTargets` with modules removed. The label is the catalogue display name when there is one target type (`Project` for `google_project`).
3. When every allowed target uses the same attribute, that attribute is shown as text and is not a free box. Picking a resource sets it. For Google `project` and `project_id` the attribute is `project_id`.
4. When `refTypes` has more than one type and the attributes differ, the attribute comes from the resource that was picked. It is not locked to one name.
5. When the argument has no `refTypes`, the list is every other non-module resource on the same cloud. The attribute stays free. This is the floor, not a claim that the field was audited.
6. A saved expression that names a resource on the board but not in that list stays visible, Update stays disabled, and the field says what is wrong. Nothing is rewritten on open. A name that is not on the board (a resource in another state, or a hand-written address) is left alone.
7. String-template pieces use the same list.
8. Module outputs are not offered on a typed field. The old builder already skipped modules. `eligibleReferenceTargets` still appends module outputs for the Reference control; the expression list drops them.

Google inference, in `referenceInference.ts`, runs before the generic `*_id` matcher, and only for a string argument on a `google_*` resource:

- `project` and `project_id` point at `google_project.project_id`.
- An argument that already has `refTypes` is left as curated.
- `project` on Azure or AWS is not treated as a Google project. The generic matcher does not see the bare name `project`.
- `project_id` on Google used to infer `google_project` with the default attribute `id`. It is now `project_id`. Both are the project id in the Google provider. The form writes `project_id`.

`fieldDefinition` already runs inference for curated fields and for live schema fields, so the database connection's `project` argument is covered without a hand-written catalogue entry. The connection profile is not its own curated resource. The footer "Captured provider schema" is the live schema.

A wrong row reads: "nic-cloudforge-vm is a Network interface on another cloud. This field takes a Project from this architecture."

## What is still not constrained

This slice does not walk every resource. Same-cloud is the floor for an argument with no target type. These names are still free, or only partly known, and they are the next pass. Do not infer them until each one is checked against the provider schema. A location is a region string, not a resource group.

| Argument name | Why it is still open |
| --- | --- |
| `location`, `region`, `zone` | A region string. The region control is separate. Do not turn the expression list into "any resource". |
| `name` | Often the resource's own name. Inferring `*_name` already covers Azure parents such as `resource_group_name`. A bare `name` must stay a name. |
| `arn`, `email`, `self_link` | Real references on some resources, plain strings on others. |
| `kms_key_self_link` | The boot-disk alternative set. `kms_key_name` on a Compute instance is already `google_kms_crypto_key`. `kms_key_self_link` is not inferred. |
| `project` on Azure or AWS | Not a Google project. Leave it until a provider actually has that argument. |
| Any string with no `refTypes` | Lists every other resource on the same cloud. That can still be the wrong object. It cannot be the wrong cloud. |

How to take the next resource:

1. Open the provider argument. If it is a reference, set `refTypes` and `refAttr` on the curated attribute, or add a row to the `known` map in `referenceInference.ts` when the name does not say the type.
2. Confirm the target exports that attribute (`exported` on the catalogue resource, or a live schema output). An inferred `refAttr` is accepted even when a loaded schema's export list is short.
3. Add a case next to the Google project test in `resourceRefs.test.ts`: the field resource, one allowed target, one other cloud, one same-cloud wrong type.
4. Do not add a hand-written allow-list per resource in the dialog. The dialog reads `expressionResourceChoices`.

Curated Google `project` arguments that had no `refTypes` (VPC network, service account, instance template) now pick up the inference through `fieldDefinition`. Live-schema arguments do too.

## Form copy that changed, and what did not

- A sensitive field that is bound to a variable says whether a secret is stored, that it stays on this Windows user, that Git does not include it, and that a protected package can. Forget secret and Set secret are named.
- **Variables** says the same when any secret is stored, and points account keys and generated passwords at **Project Secrets**.
- The purple **Create sensitive variable** button is unchanged. It still does not create key bytes. The button can still overflow the inspector. That wrap is a separate change. Do not block the reference rule on it.

## Checks

Studio tests: `existingCloud.test.ts` (Google `project` / `project_id` inference) and `resourceRefs.test.ts` (only the Google project, locked `project_id`, Azure NIC refused, a field with no target type stays on Google). Both files are already in `studio/package.json`. The live Studio webview was not opened, and the webview bundle was not rebuilt.
