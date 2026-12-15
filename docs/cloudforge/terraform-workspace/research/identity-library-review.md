# Optional Entra provider and Identity & Access collection

Original architecture review · 14 December 2026 · Historical discovery evidence

The owner subsequently approved all six modules. See the [implemented workflow](../../identity-and-access.md) and [verification record](../../../../HANDOFF.md).

**Recommendation.** Keep cloud selection for placement and account context. Let an architecture use several Terraform providers independently. Add Microsoft Entra ID to the existing provider-backed Studio library and expose Identity & Access as a filtered view across providers. A user drawing an Azure VM with a managed identity should be able to finish without downloading AzureAD, signing in to Graph, or adding a directory provider to the project.

## When does an architecture actually need AzureAD?

| Operator intent | Required infrastructure provider(s) | What Studio should do |
| --- | --- | --- |
| Enable system identity on an Azure service, or attach a user-assigned identity and grant storage access | AzureRM | Edit the workload identity block. Use the managed identity's principal ID for RBAC. Do not create another directory object. |
| Grant an existing service principal access when its tenant-scoped object ID is already a trusted input | AzureRM | Accept an explicit typed reference and verify tenant compatibility. No automatic directory lookup. |
| Find a principal interactively and use an existing ID | AzureRM for the grant. Graph only for opt-in discovery | Show directory and scope. Offer an explicit external input or a Terraform lookup. Inventory alone adds nothing to code. |
| Resolve an Entra object at Terraform runtime through an AzureAD data source | AzureAD plus the consuming provider if applicable | Count the data source even with zero managed Entra resources. Preserve its alias. |
| Manage application registration, service principal and Azure resource access | AzureAD and AzureRM | Independently resolve both providers and the receiving tenant. Preview their exact references and grants in one review. |
| Manage directory objects only | AzureAD | Require directory context. No forced subscription, location, resource group, AzureRM features or default region. |
| EC2 instance role, Lambda role, Google Cloud service account or IAM grant | AWS or Google as applicable | Reuse existing definitions. No automatic identity provider download. |
| A Graph feature missing from AzureAD | Explicitly evaluated alternative only | Microsoft documents [a separate msgraph provider](https://learn.microsoft.com/en-us/graph/templates/terraform/overview-terraform-for-graph) as preview on the reviewed page. Evaluate separately if a specific gap warrants it. Never substitute it, silently install it, or manage one object through both providers. |

A Microsoft Graph **discovery client** and a Terraform **provider dependency** are independent choices. An Entra directory containing a managed identity does not by itself create an AzureAD dependency. [Managed identity lifecycle](https://learn.microsoft.com/en-us/entra/identity/managed-identities-azure-resources/overview) and [Azure RBAC scope and principals](https://learn.microsoft.com/en-us/azure/role-based-access-control/role-assignments).

## What is already present

Source baseline · CloudForge-Code `00d8ed45c1f7` and CloudForge-Backend `c685007`. Desktop paths below start in `extensions/cloudforge/`. Backend paths start in `service/src/` unless specified. The earlier [Entra package audit](provider-catalogue-entra-audit.md) predates the current desktop. Active uncommitted deployment safety work in the paired checkout is excluded from shipped claims.

| Capability | Status | Evidence and remaining boundary |
| --- | --- | --- |
| Package browsing, download, registry selection and offline inventory | Implemented | Desktop `src/providers/model.ts` lists `hashicorp/azuread` and explicitly describes HCL-only Studio coverage. Backend `registry_service.rs`, `mirror_service.rs` and `catalogue.rs` already distinguish packages, snapshots and releases. A downloaded binary alone supplies no visual forms. |
| Independent schema ingestion and verified lookup | Implemented | Backend `core/catalogue/schema.rs` represents provider configuration, resource and data schemas. `core/catalogue/store.rs` verifies address and hashes. `catalogue.rs` checks integrity before its bounded parsed-document cache and selects the provider inside the document. Keep these. |
| Visual provider configuration, aliases and modules | Partially implemented | `core/catalogue/form.rs` exposes resource and data kinds. A provider block is parsed but lacks an equivalent generic configuration form in the Stage 3 contract. Desktop `src/sidePanel/model.ts` groups AzureAD under Azure. Azure subscription alias generation is unsuitable for a directory alias. Review the existing [module proposal](../specifications/modules-providers.md) alongside this change. |
| Lock-aware form lookup | Implemented | `src/extension.ts` around 2457 and `src/canvas/lockedCatalogue.ts` check source revision, requirement, exact address, release and ambiguity, with kind and digest in the host cache. Prefix inference still limits local renames and nonstandard sources. |
| Entra palette, data browsing and independent form activation | Supported by provider, unavailable as a complete Studio workflow | `src/canvas/serviceAdapters.ts` around 2112 admits three HashiCorp names and drops data sources. `studio/src/catalogue.ts`, `ResourceCatalogue.tsx`, `providerCatalogue.ts` and `cloudlab-core/catalog/index.ts` use three mapped cloud catalogues, fixed prefixes, or type-only maps. The core also knows Kubernetes. Adding a fourth region selector will not fix this. |
| Azure managed identities, assignments and role definitions | Partially implemented | Bundled AzureRM resources include `azurerm_user_assigned_identity`, `azurerm_role_assignment`, `azurerm_role_definition` and `azurerm_federated_identity_credential`. A Linux VM form exposes `identity`. Attachment, principal and scope still need end-to-end semantic checks. |
| AWS IAM and trust | Partially implemented | Roles, policies, role policy attachments, inline policies, instance profiles, OIDC, SAML and EKS Pod Identity entries exist. `studio/src/referenceInference.ts` maps role names and policy ARNs. `policyDocuments.ts` already distinguishes trust and identity policy and flags missing conditions. Extend this path. |
| Google identity | Partially implemented | Forms include service accounts, project IAM member, binding and custom role, service account IAM member, workload identity pools and providers. Compute exposes `service_account`. Membership ownership and impersonation still need review. |
| Identity & Access collection, typed cross-provider grants, federation editor | Unsupported in the reviewed end-to-end path | `studio/src/model.ts` has design connectors, resource references and semantic history. `graphProvenance.ts` classifies evidence. A drawn line carries no authority to grant permissions. |
| Live identity discovery | Unverified for end-to-end inventory | Current adapters support sign-in and other cloud queries. No dedicated cross-provider identity inventory contract found. The ARM credential test in `credentials/live_regions.rs` explicitly rejects the Graph scope. |
| Identity-aware deployment proof | Specified but not verified on main | [Deployment targets](../../../../spec/SPEC-deployment-targets.md) and [state safety](../../../../spec/SPEC-deployment-state-safety.md) are approved separately. Coordinate with their owner. Do not duplicate account resolution, approvals or state ownership. |

### Verification evidence

- The three checked-in palettes have **4,313 entries**. AzureRM 5.16.0 has 1,115, AWS 6.75.0 has 1,775 and Google 8.12.0 has 1,423. Matching form files total **44,051,261 bytes** on disk. These are bundled captures, not a project's lock versions or a memory benchmark. No AzureAD form directory was present.
- Under an isolated temporary service data directory, a debug binary stamped `7ddaee2b4deaeb7056c0d081da8afc3b6b02999c` imported three **synthetic** schema documents using Stage 3. Two AzureAD releases returned distinct fields. Resource and data source of the same type returned their respective fields. An Entra form requested under the AzureRM key returned `SCHEMA_UNAVAILABLE`. This proves the storage mechanism on that binary, not the contents of a real provider release.
- The current desktop's `selectLockedSnapshot` selected 3.9.0 over 3.10.0 and a different registry, then rejected an ambiguous duplicate. `newestPaletteSnapshots` returned zero Entra rows for the same set. `parseCatalogueTypes` omitted a supplied data source. A separate suffix-based helper can select an unrelated publisher. It was not the active locked form path. Preserve the stricter path.
- **100 focused Node tests passed** across provider library, lock, mirror, form, catalogue, policy, provenance, links, restore and project bundle suites. No Terraform initialization, real provider execution, Graph call, cloud access, deployment, packaged desktop test or runtime performance claim.

## Proposed design for review

### One registry, multiple views

1. **Provider Library** retains install, import, integrity, version and compatibility controls. Microsoft Entra ID gets its own provider entry in Studio. Keep an offline, searchable description even when no matching schema is available. Display separate states for package present, schema available, selected release, verified project lock and discovery permission. Opening, filtering, selecting or placing a resource never initializes an engine or requests consent.
2. **Identity & Access** opens in the existing resource palette. Organize by workload identities, applications, permissions, trust and federation. Filter by provider, scope, workload compatibility, ownership and authentication mechanism. Global search finds the same entries. Explain why a blocked entry needs a schema or a different scope. Preserve keyboard focus and search when switching. Reuse existing icon index entries including `azure-app-registrations`, `azure-managed-identities`, `aws-aws-identity-and-access-management` and `gcp-identity-and-access-management` subject to their individual licences.
3. **Schema identity** uses the existing snapshot key of registry-qualified source, exact provider release, schema format and document digest, extended at lookup with mode and type. Provider config uses its own mode. Retain engine and trust provenance. A resource schema's internal version differs from the provider release. Keep module path, local provider name, alias, tenant and scope in the configuration binding, outside the shared schema. Two aliases may use one schema but require different identities. Never key authority by display cloud, newest version or type alone.
4. **Studio integration** extends `studio/src/providerCatalogue.ts`, `cloudlab-core/catalog/types.ts`, `cloudlab-core/catalog/index.ts` and `liveSchema.ts`. Thread the existing pinned host evidence into registration, data forms and outputs. Use a context-bound lookup for legacy type-only callers. In `App.tsx` and `serviceAdapter.ts`, separate directory placement from cloud-region defaults. Preserve unresolved imported HCL and show why it cannot safely be edited. A local preview must stay visibly unverified until project lock evidence exists.
5. **Backend integration** reuses `catalogue.rs` and `core/catalogue/`. Investigate the smallest read-only extension for redacted provider configuration metadata. No credentials or raw secrets in forms, UI messages or saved metadata. Keep schema import distinct from package execution. Do not add a second provider store, process, database or compiler.

[Terraform schema JSON](https://developer.hashicorp.com/terraform/cli/commands/providers/schema), [OpenTofu schema JSON](https://opentofu.org/docs/cli/commands/providers/schema/), [provider requirements](https://developer.hashicorp.com/terraform/language/providers/requirements) and [dependency locks](https://developer.hashicorp.com/terraform/language/files/dependency-lock) inform these boundaries.

### Entra catalogue and release scope

The [AzureAD v3.10.0 documentation tree](https://github.com/hashicorp/terraform-provider-azuread/tree/v3.10.0/docs) at `e2a2ab1964df42b8fcbeaeb3ac76892e844866e1` contained **58 resource pages and 21 data source pages**. This is a research reference, never an automatic pin. The selected schema governs available types and fields. The groups below cover the reviewed inventory. Each group lists examples or related families under the `azuread_` prefix.

| Group | Managed types or families | Lookup types or families | Proposed exposure |
| --- | --- | --- | --- |
| Workload applications | `application_registration`, `application`, `service_principal` | `application`, `service_principal`, `service_principals`, `client_config` | First release. Choose one ownership model for each application and preserve existing code. |
| Application configuration | Owners, identifiers, redirect URIs, fallback client, known clients, optional claims, templates | Application template, published app IDs | Later configuration, avoid conflicting inline and standalone ownership. |
| API access and permission | API access, application roles, permission scopes, preauthorization, app role assignment, delegated permission grant | Application and principal metadata | Separate requested permissions, actual consent and authorization. Explicit sensitive review. |
| Federation and credentials | Standard and flexible application federation, certificates, passwords and signing certificates | Inspect supported metadata only | Standard federation later. No automatic credential generation or secret export. |
| Directory structure | Administrative units, membership, role members, groups, membership, licences and group controls | Directory object, domains, administrative unit, groups and group role policy | Later, gated administrative features. |
| Roles and governance | Directory role, custom role, membership, assignment, eligibility, access packages, catalogues and policies, privileged group schedules | Roles, role templates, access package, catalogue and catalogue role | Read-only research first. No privileged writes in the first release. |
| Policies and workforce | Authentication strength and combinations, Conditional Access, named locations, claims mapping, users, invitations, user flows, licensing and synchronization | Strength policy, named location, users | Excluded pending separate owner approval. |

### A grant is a typed operation

For a concrete storage reader, the operator adds an application in the destination directory, chooses its service principal and selects **Read blobs** on one storage scope. Preview the effective role, scope, tenant and any additional resources before committing an edit. Use [Storage Blob Data Reader for blob data](https://learn.microsoft.com/en-us/azure/storage/blobs/assign-azure-role-data-access) at the reviewed scope. Management-plane Reader alone cannot supply that access. Require a documented role mapping and explicit confirmation.

| From | To | Meaning |
| --- | --- | --- |
| `azuread_application_registration.app.client_id` | `azuread_service_principal.app.client_id` | Application client identifier |
| `azuread_service_principal.app.object_id` | `azurerm_role_assignment.read.principal_id` | Tenant-local principal object identifier |
| Target Azure resource `.id` | Role assignment `scope` | ARM resource scope |
| `azurerm_user_assigned_identity.worker.id` | Supported workload `identity.identity_ids` | Azure resource attachment |
| `azurerm_user_assigned_identity.worker.principal_id` | Role assignment `principal_id` | Managed principal for authorization |
| Application registration `.id` | Application federated credential `application_id` | Provider application resource ID |

Validate each port against the selected schemas **and** a versioned semantic mapping. String compatibility cannot distinguish ID kinds. A cross-tenant application needs a principal in the receiving tenant. Never reuse the home tenant object ID. Keep subscription RBAC, directory roles and application permissions distinct. [Registration](https://github.com/hashicorp/terraform-provider-azuread/blob/v3.10.0/docs/resources/application_registration.md), [service principal](https://github.com/hashicorp/terraform-provider-azuread/blob/v3.10.0/docs/resources/service_principal.md), [federated credential](https://github.com/hashicorp/terraform-provider-azuread/blob/v3.10.0/docs/resources/application_federated_identity_credential.md) and [role assignment](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/role_assignment).

- **AWS.** An EC2 role attachment needs an instance profile. A Lambda execution role uses the supported role reference. Preserve trust, role permissions, boundaries and attachment membership separately. Do not invent multiple EC2 roles. For ECS distinguish task and execution roles. [Instance profiles](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2_instance-profiles.html).
- **Google.** Workload attachment uses the service account identity appropriate to the selected workload. A project grant uses a member and role. Impersonation targets the service account itself. Prefer additive membership for a single grant, detect overlapping authoritative bindings or policies, and preserve their ownership. [Service accounts](https://cloud.google.com/iam/docs/service-account-overview) and [IAM ownership guidance](https://docs.cloud.google.com/docs/terraform/best-practices/working-with-resources).
- **Federation.** Model issuer, audience, exact subject or supported condition, principal mapping, receiving identity and separate authorization. Defer unsupported combinations. Restrict GitHub OIDC to the reviewed repo and branch or environment, Kubernetes to a verified cluster issuer, namespace and service account. AWS-to-Google needs an explicit workload pool/provider and mapped principal or impersonation grant. A visual connection cannot establish trust. [Entra federation](https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation), [AWS OIDC](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html) and [Google federation with other clouds](https://cloud.google.com/iam/docs/workload-identity-federation-with-other-clouds).

### Architecture graph, code and recovery

Use `studio/src/model.ts`, `designConnections.ts`, `connectionEndpoints.ts` and `graphProvenance.ts` for selection, presentation and evidence. Represent attachment, grant, policy attachment, trust, federation and impersonation as typed operations over real resource fields, blocks and references. Show authentication and inherited scope as evidence when proven. Distinguish them from network links and explicit dependencies. A drawing stays a drawing. No implicit security changes on drag.

Use the existing inspector for intent, subject, scope, conditions, provider alias and generated changes. Reuse `resourceLinks.ts`, `referenceInference.ts`, `policyDocuments.ts` and `terraformProjection.ts`. A proposed instance profile or assignment appears in the preview and becomes a real addressable resource on acceptance. Collapse it visually in Design, expose it in Technical with source, API, owning provider and evidence. Use labels, distinct line patterns and keyboard-accessible details. Show tenant, account and project boundaries, global IAM and directory objects without artificial VPC, subnet or region parents. Keep one architecture, one history and a contextual overlay. A filtered identity view can follow after measuring large diagrams.

`cloudlab-core/terraform.ts` currently derives requirements from nodes and skips custom modules in `usedProviders`. Preserve handwritten requirements, configurations, aliases, module mappings, constraints and locks. Resolve modules in their own scope and map their provider configurations explicitly. Count managed resources, data sources, module requirements and retained state before suggesting removal. Use references for dependencies and explicit module inputs and outputs across boundaries. Validate unsupported paths and cycles. Avoid generating duplicate providers or modifying a child's code implicitly. Recheck against backend `core/terraform_graph.rs` and existing guarded save and validation paths. [Module providers](https://developer.hashicorp.com/terraform/language/modules/develop/providers).

An accepted edit changes the semantic model once. Undo, redo, save/reopen, duplicate, history restore, template insertion and project export must preserve references and aliases. Rebuild the same relationships from equivalent HCL. Delete only uniquely owned helpers after explicit review. Never remove shared or imported resources by inference. Existing untyped connections remain visual. If durable ownership metadata proves necessary, specify backward compatibility before changing persistence.

## Discovery, permissions and cost

**Four ownership modes.** New managed resource creates code. Existing reference uses an explicit input or data source. Discovered inventory is temporary read-only information. Import is a separate reviewed action affecting ownership and state. Neither browsing nor selecting a result performs import.

**Separate sign-in from authority.** Keep the current Rust credential boundary. The SDK integrations in `Cargo.toml` cover Azure management, AWS account and Google Compute region discovery. Their existence proves no permission to enumerate IAM. A user's existing Azure session is a candidate credential source. Reuse it when it can obtain a valid token for the requested tenant, national cloud and Graph audience. A tenant-only flow must work without inventing a subscription. No client secret required merely to open the library. If the sign-in cannot satisfy the operation, offer a scoped sign-in or keep discovery unavailable. Never send the ARM access token to Graph or inject discovery tokens into generated HCL.

**Read-only adapters.** Prefer an isolated Rust Graph v1.0 REST adapter over an additional runtime or broad dependency. Reuse guarded HTTP and token handling where suitable. Validate tenant, token audience, expiry, principal and permission for each operation. Keep delegated user access distinct from application permissions, admin consent and any required directory roles. Work or school application and service principal list operations document `Application.Read.All` as the minimum general list permission. This is broad tenant read access. Request only on explicit inventory use after explaining consent. Avoid enumeration for a known object where an authorized narrower lookup suffices. No blanket directory or write permission. [Applications](https://learn.microsoft.com/en-us/graph/api/application-list?view=graph-rest-1.0), [service principals](https://learn.microsoft.com/en-us/graph/api/serviceprincipal-list?view=graph-rest-1.0), [permission model](https://learn.microsoft.com/en-us/graph/permissions-overview) and [national clouds](https://learn.microsoft.com/en-us/graph/deployments).

Keep Azure managed identity, RBAC role and assignment reads on ARM. For AWS reuse the linked credential chain and verify the effective role/account before requesting roles, policies, profiles, trust and federation metadata. For Google verify the effective principal and project before listing service accounts, role definitions, policies or workload pools. Design operation-specific read scopes first. Never assume availability from a successful region query. [AWS Rust authentication](https://docs.aws.amazon.com/sdk-for-rust/latest/dg/credentials.html) and [Google workload identity pools](https://cloud.google.com/iam/docs/workload-identity-federation).

**Limits.** Fetch selected columns on explicit search. Bound requests, page count, item count, time, retry and concurrency. Keep continuation state in Rust, restrict follow-up URLs to the expected cloud host, honor [Graph paging](https://learn.microsoft.com/en-us/graph/paging) and [Retry-After](https://learn.microsoft.com/en-us/graph/throttling). Refresh expiring credentials through existing flows. Cache safe summaries by grant, principal, tenant/account, cloud, alias, scope, operation and query with short expiry. Drop stale results on switches, revocation or close. Distinguish missing consent, unavailable, partial and empty results. Never persist bearer tokens, raw inventory, private keys or credential values in source, webview state, logs, history, diagnostics or exports.

**Review.** Start with manual role and scope confirmation plus optional narrow profiles such as read blobs, pull an image or retrieve one secret. Display exact provider-specific actions, conditions and limitations. A generic connection authorizes nothing. Flag wildcard actions, unnecessary wildcard scope, privilege escalation, administrative roles, missing trust conditions, public members, authoritative replacement, excessive impersonation and cross-account access. Explain unavoidable wildcards. Block incompatible or unresolved targets. Surface grant additions, removals, replacements and trust expansion through the existing Deployment Center with per-plan approval. No claim of complete effective permissions from an incomplete graph.

**Performance evidence to require.** Compare cold and warm desktop startup, idle processes, index bytes, search latency, form load and frame times on the same project before and after changes. Keep inactive startup free of extra schema loads, SDK calls, watchers or services. Load lightweight indexes on demand, fetch only the selected form and invalidate by exact snapshot. Traverse affected edges incrementally. Exercise 100 and 1,000 node fixtures, repeated provider/alias switches, denied consent, throttling and offline operation. These are proposed comparison cases, not measured budgets.

## Owner decisions and proposed capability order

| Decision | Recommendation | Trade-off |
| --- | --- | --- |
| Catalogue | Function groups with provider and scope filters plus a standalone Entra entry | A single definition appears in several views. Search must deduplicate by exact provider identity. |
| Supporting resources | Explicit, inspectable resources collapsed behind confirmed relationships | More detail in Technical, fewer permanent nodes in Design. No hidden writes. |
| Permission selection | Manual confirmation with optional narrow intent profiles and advanced editing | More deliberate than inferring a role from a line. Broad changes remain visible. |
| Views | Start with a toggle and inspector in the current canvas | Defer a dedicated filtered view until its benefit is measured. |
| Federation | Workload identities and grants first, then discovery, native federation, Kubernetes and reviewed cross-cloud patterns | Less initial coverage, with independently testable trust boundaries. |

The owner approved this architecture and order on 14 December 2026. Each row has an independent acceptance check. No identity application code changed in this review.

| Order | Capability and owner | Depends on | Smallest useful proof |
| --- | --- | --- | --- |
| A | Qualified schema selection and optional Entra provider · desktop and Rust contract owner | Existing snapshot store | Select two releases and aliases, reject swapped registry or kind, render the pinned Entra form, leave an AzureRM-only root unchanged. |
| B | Shared collection and directory placement · Studio | A | Search once, open the same definition from both views, place a directory resource without a region or automatic initialization. |
| C | Workload attachments and scoped grants · Studio with guarded host projection | B | Test the Azure registration to RBAC chain, EC2 profile and Google service account independently. Negative cases include wrong ID type, tenant, alias, role and conflicting membership. |
| D | Code round-trip and deployment review · desktop and Rust | C and the independent deployment safety work | Validate deterministic Terraform and OpenTofu output on disposable fixtures. Check data-only and module-only use, history and restoration, secret redaction and stale approval rejection. |
| E | Optional scoped discovery · Rust with shared account UI | A and verified target binding | Stub Graph, ARM, AWS and Google pages. Denied consent or stale responses cannot change ownership or leak data. |
| F | Federation and reusable architecture patterns · both | C, D and applicable E operations | Reject incomplete trust. Demonstrate one provider-specific flow before adding Kubernetes or cross-cloud cases. Reuse the existing template library and placeholders. |

After approval, amend the existing [package discovery](../../../../spec/SPEC-provider-package-discovery.md), [provider switching](../../../../spec/SPEC-provider-switching-workflow.md), [graph provenance](../../../../spec/SPEC-graph-relationship-provenance.md) and [forms](../../../../spec/SPEC-forms.md) boundaries where affected. Coordinate Stage 3, Stage 11 and deployment protocol changes with the backend owner. Keep the active deployment work independent. No second protocol or conflicting implementation plan.

### Rechecking the baseline

From the desktop root, with `CLOUDFORGE_REPO` pointing to the paired backend, the focused suites run under the pinned Node version.

```powershell
Set-Location extensions/cloudforge
node --test test/lockedCatalogue.test.ts test/providersView.test.ts test/providerMirror.test.ts test/schemaForm.test.ts test/restoreCenter.test.ts studio/src/catalogue.test.ts studio/src/providerForms.test.ts studio/src/policyDocuments.test.ts studio/src/graphProvenance.test.ts studio/src/resourceLinks.test.ts studio/src/projectBundle.test.ts
```

The synthetic service check used only `initialize`, `inspectCatalogueSchemaFile`, `importCatalogueSnapshot`, `listCatalogueTypes` and `getResourceFormSchema`. Each test document had one provider, one resource and a data source sharing the same type name, with a distinct single required attribute per case. Compare results with the exact key from each import. Do not use generated synthetic fields as provider documentation.

## Provider requirement checks

14 December 2026 · Approval evidence for [the six identity modules](../../../../spec/capability-map.md#independent-identity-providers-and-identity--access). The owner approved the architecture and order. These findings precede product changes.

For each engine use independent disposable roots, with cloud and Terraform environment overrides removed. Ask [Terraform](https://developer.hashicorp.com/terraform/cli/commands/providers) and [OpenTofu](https://opentofu.org/docs/cli/commands/providers/) for the provider requirements of each hand-authored fixture. In the module case resolve only the local child via the engine's `get` command. Compare provider names independently of registry host for this inventory check. Keep full host identity in actual lock and schema tests.

| Fixture | Expected HashiCorp provider names | Terraform 1.15.8 | OpenTofu 1.13.9 |
| --- | --- | --- | --- |
| Empty root | None | Pass | Pass |
| AzureAD name only in a comment and quoted local | None | Pass | Pass |
| User-assigned managed identity | azurerm | Pass | Pass |
| RBAC grant with external principal ID | azurerm | Pass | Pass |
| RBAC grant using managed identity principal ID | azurerm | Pass | Pass |
| Service principal data source only | azuread | Pass | Pass |
| Application registration and service principal | azuread | Pass | Pass |
| Registration, principal and RBAC grant | azuread, azurerm | Pass | Pass |
| Aliased directory lookup | azuread | Pass | Pass |
| Local child module containing the only directory lookup | azuread in child | Pass | Pass |
| AWS IAM role and Google service account | aws, google | Pass | Pass |
| Explicit requirement with local name `directory` and no resources | azuread | Pass | Pass |

All 24 checks returned the expected provider set. No provider installation, lockfile creation, provider schema validation, cloud sign-in or apply. The commands read provider requirements irrespective of whether the fixture includes all workload arguments.

**Current Studio failure.** A direct Node probe of `importTerraform`, `usedProviders` and `generate` in `studio/src/cloudlab-core/terraform.ts` imported the two Entra resources as generic nodes. Given an explicit `hashicorp/azuread` constraint of `= 3.9.0`, Studio's generated `versions.tf` omitted that provider and discarded the constraint. The mixed grant kept `azuread_service_principal.worker.object_id` but reported only AzureRM. A data-only lookup returned no used providers. The standalone managed identity reported AzureRM correctly. This isolates a core generator defect. No hosted source files were saved or overwritten.

Require fixed tests to compare the generated requirements and actual preserved constraints, not only the engine's inferred dependencies. An engine can infer a provider from a resource name even when Studio has silently lost a version or an explicit source address.
