# Terraform and OpenTofu configuration-workspace research

**Research date:** 2026-12-02<br>
**Purpose:** Evidence-based capability and safety map for a proposed structured workspace that avoids free-form configuration editing. This is research only: no module specification, implementation, Terraform/OpenTofu execution, infrastructure change, package installation, or code generation was performed.

## Executive findings

- Both runtimes treat all supported configuration files at the top level of one module directory as one configuration; a nested directory is a separate module, not an automatically included subdirectory. File partitioning is organizational, not a way to isolate semantics.
- The runtime and execution context must be explicit. Terraform and OpenTofu currently document different variable-precedence orderings. `*.auto.tfvars` files are ordered lexically in both; they can silently override values supplied by earlier sources.
- Provider schemas are runtime/provider-version-specific metadata, not a complete semantic model of a deployment. Dependency lock files select providers, not remote module versions. Module source and version handling needs its own capability and trust policy.
- Expression references create implicit dependency edges. `depends_on` is for hidden dependencies and can make plans more conservative. A form surface that treats inputs as independent values or invents dependencies can change execution semantics.
- `sensitive` hides values in ordinary UI output; it does not mean values are absent from state or saved plans. JSON/raw output may reveal sensitive values. Ephemeral and write-only mechanisms have runtime-version and provider support constraints.
- Documentation supports useful read-only introspection and validation, but it does not promise lossless parse-and-rewrite of arbitrary existing source. Preserving unsupported constructs without altering them is therefore a product design requirement to verify independently, not a guarantee to infer from the language docs.
- A current HCP Terraform private-registry documentation page is available, but the previously plausible no-code-provisioning documentation URL returned HTTP 404 in this research. The registry page alone does not establish current no-code provisioning behavior. Do not assume OpenTofu offers an equivalent product flow.

## Scope, versions, and risk framing

No target runtime, exact CLI version, providers, state backend, execution path (local CLI, CI, HCP Terraform, or another TACOS), or environment criticality was supplied. The findings below describe the official documentation pages fetched on the research date, not a tested runtime installation:

- HashiCorp Terraform language/CLI pages point to documentation source `terraform/v1.17.x`.
- OpenTofu documentation pages point to documentation source `v1.13`.

These are documentation applicability indicators, not a recommendation to use those exact binaries. Pin and verify the actual runtime and provider set before product decisions. Terraform and OpenTofu facts are kept separate below.

**Risk categories addressed:** secret exposure, blast radius, provider upgrade risk, state corruption, and testing blind spots.

**Research disposition:** no remediation or execution was selected. The safe product direction is a capability-gated structured surface with explicit unsupported/unknown states and no implicit infrastructure operations. This trades broad coverage for a smaller, reviewable set of supported constructs. No rollback is required because no state-mutating or destructive operation was performed.

## Verified capability and safety map

### 1. Module and file boundaries

**Terraform:** A module is the collection of top-level `.tf` and `.tf.json` files in a directory; nested directories are separate modules. Terraform evaluates a module's files as one document, so moving a block between files is organizational only. The CLI root module is normally the working directory where Terraform is invoked; HCP Terraform/Enterprise can select a subdirectory.

**OpenTofu:** The same top-level-module and combined-document semantics are documented. OpenTofu additionally accepts `.tofu` / `.tofu.json`; if a `.tf` and `.tofu` file have the same base name in one directory, the `.tofu` file takes precedence and the `.tf` file is ignored. Do not infer this extension rule for Terraform.

**Implication:** A workspace cannot safely model a file as an independent semantic unit. Its scope is the whole root module and its child-module tree. Before exposing any edit, it must discover the working directory, top-level supported files, nested module boundaries, and the execution context. Creating a same-basename `.tofu` file is not a neutral way to preserve dual-runtime compatibility.

**Safe preservation—evidence boundary:** The official file docs establish module loading semantics, not that any parser, formatter, JSON projection, or AST serializer can round-trip arbitrary syntax, comments, formatting, unknown blocks, or newer language features unchanged. A “no raw editing” product should therefore fail closed on constructs it cannot faithfully preserve; prefer narrowly scoped source-preserving changes over whole-file regeneration. This is an engineering safety inference, not an official Terraform/OpenTofu round-trip guarantee.

### 2. Inputs, variable files, and execution context

**Terraform CLI precedence, highest to lowest (current docs):**

1. `-var` / `-var-file` flags (the docs also group HCP Terraform variables at this highest tier; they do not fully specify every collision between HCP values and CLI flags).
2. `*.auto.tfvars` and `*.auto.tfvars.json`, in lexical filename order.
3. `terraform.tfvars.json`.
4. `terraform.tfvars`.
5. `TF_VAR_*` environment variables.
6. Variable block defaults.

The CLI loads `terraform.tfvars` and `terraform.tfvars.json` automatically, and child-module inputs are assigned by the parent module rather than by root variable files. Values for a declared root input may be supplied by several sources; the later/higher-precedence value wins.

**OpenTofu CLI precedence, lowest to highest (current docs):**

1. `TF_VAR_*` environment variables.
2. `terraform.tfvars`.
3. `terraform.tfvars.json`.
4. `*.auto.tfvars` and `*.auto.tfvars.json`, in lexical filename order.
5. `-var` / `-var-file` CLI options, in command-line order.

The current OpenTofu page explicitly says map/object values are overridden by the last value rather than merged, noting this changed from earlier OpenTofu versions. The current docs' relative order for the two fixed `terraform.tfvars` filenames also differs from Terraform's documented order.

**Implication:** Do not call a value “the variable value” without naming the active runtime, root directory, CLI flags, auto-loaded files, environment, and (where relevant) HCP/TACOS workspace variables. Auto-file naming can change effective values without editing the surfaced form. A structured workspace should show provenance and shadowing, and should not write `.auto.tfvars` files or inject flags invisibly. If its execution context cannot be observed, mark effective values unknown rather than assuming defaults.

### 3. Provider schemas and dependency selection

**Provider schemas:** `terraform providers schema -json` and `tofu providers schema -json` expose machine-readable schemas for providers in the current configuration tree. These schemas describe provider/resource/data-source structures, attributes, and nested blocks (and runtime-specific additional schema entries). OpenTofu's command docs specifically state that variables may need to be supplied when module sources, backends, or encryption configuration use variables. Schema output is tied to providers available to that configuration; it is not a universal catalog independent of the selected provider version.

**Limits:** A schema is useful for identifying declared arguments, types, and some provider-declared constraints, but it is not proof that a remote API will accept a value, that a plan is safe, or that all lifecycle/identity effects are understood. Official `validate` docs say validation is local/internal and does not validate remote services or provider APIs; initialized plugins and modules are required.

**Locks versus versions:**

- Both runtimes' `.terraform.lock.hcl` documents say the lock file tracks provider selections and checksums, and is maintained by `init`.
- Both say remote module selections are not recorded in this dependency lock file; absent an exact module version constraint, the newest matching module version may be selected again.
- Registry module sources support version constraints. Other source types have their own source/revision semantics. Terraform's module block docs say a module `version` argument is for registry modules.

**Implication:** Treat the provider lock file, provider constraints, module source address, and module version/revision as separate pieces of dependency identity. Do not claim that a committed provider lock file freezes a module tree. Any schema cache must be scoped to runtime + version + provider source/version + module graph and must display when it is stale or unavailable.

### 4. References and dependency behavior

Both runtimes document resource, data-source, variable, local, and child-module-output references. References in expressions can let the runtime infer graph dependencies. `depends_on` is for behavioral dependencies that are not expressed through a referenced value; it is available on resource/module blocks and requires explicit references in the same calling module. Both vendors warn it can yield more conservative plans and more values marked “known after apply,” especially when applied to a whole module; prefer expression references where possible.

**Implication:** A workspace must distinguish expression values from dependency relationships and preserve both. It should not auto-add `depends_on` to make a displayed order appear correct, nor infer that visual ordering in a form is execution ordering. Module outputs and provider/resource references are not interchangeable with literal inputs.

### 5. State, plans, outputs, and trust

**Terraform:** State and plan artifacts can contain sensitive values. Local state is plaintext. Remote storage can improve controls, but encryption depends on the backend (HCP Terraform documents encryption at rest and TLS in transit). `sensitive` redacts ordinary CLI/HCP display but values remain in state and plan. `terraform show -json` can return sensitive values in plaintext; `terraform output -json` and `-raw` can also print sensitive outputs in plaintext.

**OpenTofu:** State contains resource IDs and attributes and can contain secrets; local state is plaintext JSON. Remote state may be encrypted depending on the backend. `sensitive` redacts UI output but still stores values; `tofu show -json` can emit sensitive state in plaintext. OpenTofu output docs also warn that sensitive values can be revealed through output access.

**Plans:** Both plan docs say a plan without `-out` is speculative and does not itself execute proposed changes; saved plans can later be supplied to `apply`. A plan is not a guarantee of future remote conditions: state or infrastructure can change between a speculative review and a later apply. Plan generation may read current state and remote objects.

**Implication:** Treat state, saved plan files, machine-readable plan/state JSON, output payloads, logs, and diagnostics as sensitive artifacts. UI masking is not secret isolation. Do not ingest or persist them by default; if read-only previews require them, define access, retention, redaction, and export behavior explicitly. Never equate “plan only” with “no remote reads” or “no credentials required.”

### 6. Ephemeral and write-only features: do not normalize across runtimes

**Terraform documentation:** `sensitive` support for variables/outputs is documented from Terraform 0.15; ephemeral variables, child-module outputs, and ephemeral blocks from 1.10; managed-resource write-only arguments from 1.11. Ephemeral values are omitted from state and saved plans but are restricted to specific contexts. Write-only arguments are provider-declared, so provider support is required.

**OpenTofu documentation:** The current v1.13 docs say ephemeral resources and write-only attributes are available only from OpenTofu 1.11 onward. The ephemerality overview says its concept is inspired by the equivalent Terraform concept in v1.12 and acknowledges possible incompatibilities. The current OpenTofu variable/output pages document ephemeral constructs, but the pages fetched here do not specify a precise minimum runtime version for every such construct. Verify exact support against the selected OpenTofu release before using it.

**Implication:** Do not display “secret-safe” merely because an input is marked sensitive, and do not assume a generic provider schema shows runtime feature compatibility. Ephemeral values are context-restricted; write-only attributes are provider-specific and can require a companion version/trigger field because the engine cannot compare a value that is intentionally absent from state. Keep per-runtime and per-provider feature gates. Where exact version support is unavailable, report it as unresolved rather than borrowing Terraform's version floor for OpenTofu.

### 7. No-code module alternative

The official HCP Terraform private registry overview currently documents organization-scoped module/provider sharing, versioning, and searchable artifacts. The attempted official URL `https://developer.hashicorp.com/terraform/cloud-docs/registry/no-code-provisioning` returned HTTP 404 on 2026-12-02. The current registry overview and private-module publishing pages fetched in this research do not themselves verify current no-code provisioning behavior.

**Implication:** HCP Terraform's registry is a relevant alternative to building a full module browser, but do not describe it as a verified no-code flow from these sources alone. The failed page may have moved or been removed; its status does not establish that the feature is absent. No equivalent OpenTofu-hosted no-code catalog workflow was verified. Confirm product availability, current docs, entitlements, variables, and execution model before treating this as a capability.

## Product safety constraints suggested by the evidence

These are design implications, not claims that the vendors require this particular UI:

1. Establish an explicit capability map by runtime/version and execution path before drafting module specifications. Keep unsupported language, extensions, provider features, and unknown semantics visible as unsupported/unknown.
2. Use the complete root-module context; do not model top-level files as independent programs. Track nested modules and source/version identities separately.
3. Preserve unrecognized source and comments byte-for-byte where practical; refuse an edit rather than rewrite the whole configuration if lossless preservation cannot be demonstrated.
4. Present each input's source and precedence, including auto-loaded files and execution-context variables. Avoid hidden writes to high-precedence sources.
5. Pin schema metadata to the exact runtime/provider set and distinguish static schema validation from a provider/API-backed plan.
6. Render graph relationships based on references and explicit dependencies; do not manufacture ordering semantics.
7. Default to no state/plan/output ingestion. If surfaced, redact and secure those artifacts beyond CLI `sensitive` masking.
8. Gate ephemeral/write-only constructs by exact runtime and provider capability; distinguish “hidden” from “not persisted.”
9. Keep “inspect,” “validate,” “plan,” and “apply” as separate operations. Validation is not a remote API check; plans can read remote state; applying changes infrastructure.

## Unresolved research questions

- Which runtime and exact version(s) must be supported, and must one workspace support both Terraform and OpenTofu?
- Is execution local, in CI, HCP Terraform, Terraform Enterprise, or another TACOS? Which directory, workspace variables, environment, and credentials are in scope?
- Which providers and provider versions are targets? Are schemas installed/available, and is offline use required?
- Which existing constructs must remain editable versus read-only/opaque? What source-preservation guarantee is required for comments, formatting, and unfamiliar syntax?
- Is module discovery intended to use HCP/private registries, the OpenTofu registry, Git sources, local modules, or multiple channels? What revision pinning and trust policy is required?
- Does a current HCP Terraform no-code provisioning product page exist at a new URL, and what is its present availability/entitlement model? The candidate URL tested above returned 404.
- What are the state, plan, output, logging, export, retention, and secret-management requirements?

## Sources checked

All links below are primary vendor documentation. Accessed 2026-12-02. HashiCorp URLs resolve to the current Terraform documentation site; fetched pages expose source tag `v1.17.x` where shown. OpenTofu page edit links expose documentation tag `v1.13`. A live documentation page can change after this research date.

### Terraform / HashiCorp

- [Files and configuration structure](https://developer.hashicorp.com/terraform/language/files) — module boundaries and file aggregation.
- [Input variables](https://developer.hashicorp.com/terraform/language/values/variables) — root/child values, precedence, `.tfvars`, and environment variables.
- [Terraform block reference](https://developer.hashicorp.com/terraform/language/block/terraform) — runtime requirements and provider requirements.
- [Provider requirements](https://developer.hashicorp.com/terraform/language/providers/requirements) — provider source addresses and version constraints.
- [Provider schema command](https://developer.hashicorp.com/terraform/cli/commands/providers/schema) — provider schema JSON.
- [Dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock) — provider-only selections, checksums, and module lock limitation.
- [Module block reference](https://developer.hashicorp.com/terraform/language/block/module) — source and registry version behavior.
- [References to named values](https://developer.hashicorp.com/terraform/language/expressions/references) and [`depends_on`](https://developer.hashicorp.com/terraform/language/meta-arguments/depends_on) — implicit and explicit dependencies.
- [Manage sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) — state/plan exposure and sensitive/ephemeral mechanisms.
- [`terraform plan`](https://developer.hashicorp.com/terraform/cli/commands/plan), [`terraform show`](https://developer.hashicorp.com/terraform/cli/commands/show), and [`terraform output`](https://developer.hashicorp.com/terraform/cli/commands/output) — plan artifacts and machine-readable sensitive output.
- [`terraform validate`](https://developer.hashicorp.com/terraform/cli/commands/validate) — local/internal validation boundary.
- [HCP Terraform private registry overview](https://developer.hashicorp.com/terraform/cloud-docs/registry) and [publish private modules](https://developer.hashicorp.com/terraform/cloud-docs/registry/publish-modules) — verified registry alternative.
- [No-code provisioning candidate URL](https://developer.hashicorp.com/terraform/cloud-docs/registry/no-code-provisioning) — returned 404 at access time; not treated as verified content.

### OpenTofu

- [Files and directories](https://opentofu.org/docs/language/files/) — module boundaries and `.tofu` extension precedence.
- [Input variables](https://opentofu.org/docs/language/values/variables/) — variable sources, current precedence, and object/map override behavior.
- [Provider schema command](https://opentofu.org/docs/cli/commands/providers/schema/) — provider schema JSON and required variables in some init-time contexts.
- [Dependency lock file](https://opentofu.org/docs/language/files/dependency-lock/) — provider-only lock selections and module version limitation.
- [Module sources](https://opentofu.org/docs/language/modules/sources/) — registry/local/remote source mechanisms.
- [References to named values](https://opentofu.org/docs/language/expressions/references/) and [`depends_on`](https://opentofu.org/docs/language/meta-arguments/depends_on/) — graph semantics.
- [Sensitive data in state](https://opentofu.org/docs/language/state/sensitive-data/) and [ephemerality](https://opentofu.org/docs/language/ephemerality/) — state exposure and transient values.
- [Write-only attributes](https://opentofu.org/docs/language/ephemerality/write-only-attributes/) and [ephemeral resources](https://opentofu.org/docs/language/ephemerality/ephemeral-resources/) — OpenTofu-specific version floor and provider support.
- [Output values](https://opentofu.org/docs/language/values/outputs/) — output and sensitivity behavior.
- [`tofu plan`](https://opentofu.org/docs/cli/commands/plan/), [`tofu show`](https://opentofu.org/docs/cli/commands/show/), and [`tofu validate`](https://opentofu.org/docs/cli/commands/validate/) — artifact inspection, machine-readable secret exposure, and validation boundary.
