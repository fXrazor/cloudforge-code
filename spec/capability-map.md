# Capability Map: Low-Code Infrastructure Configuration

**Status:** Approved by the user on 1 December 2026; amended to include the editable snippet library on the same date.
**Scope decision:** First release focuses on resource values and nested blocks. First-class data-source and provider-settings forms remain a later expansion.

## Objective

Let non-specialist users safely edit common and complex Terraform configuration through schema-aware forms, typed references, and guided expression recipes, while preserving advanced HCL and keeping Terraform/OpenTofu authoritative for execution semantics.

## Approved approach

Extend the existing Studio model and source-preserving workflow in stages. The detailed configuration view is a projection of the existing architecture and shares its semantic undo history; it is not a second editable architecture. Guided recipes remain editable after save by retaining recipe identity and arguments alongside emitted HCL. If external HCL no longer matches a recipe, preserve it and fall back to Advanced HCL.

Do not build a general visual HCL IDE for the first release. Do not rely on snippets alone as the primary editor.

## Modules

| Module id | Responsibility | Depends on |
|---|---|---|
| `typed-value-model` | Represent literals, unset values, variable/resource references, recipe-backed expressions, and unsupported source values in the existing architecture model. Preserve identity, provenance, redaction, undo, and import compatibility. | — |
| `source-roundtrip` | Hydrate supported values from Terraform, render edits, preserve unmodeled source, reconcile source revisions, and report parser/merge/engine-validation results explicitly. | `typed-value-model` |
| `schema-block-editor` | Edit recursive provider-schema blocks and object/list members through typed controls; provide reusable, schema-valid block recipes and enforce cardinality. | `typed-value-model`, `source-roundtrip` |
| `expression-recipes` | Provide contextual, typed recipes for common expressions using selected resources, variables, literals, and approved functions; retain recipe metadata and emitted HCL. Include the approved hybrid snippet library: searchable offline catalog, compatibility metadata, preview, typed value/block insertion, and advanced HCL insertion into the selected resource's revision-checked editor draft. | `typed-value-model`, `source-roundtrip`, `schema-block-editor` |
| `configuration-view` | Provide progressive, plain-language configuration editing, summaries, previews, review, and an Advanced HCL route over the same architecture and undo history. | `source-roundtrip`, `schema-block-editor`, `expression-recipes` |
| `schema-input-expansion` | Add first-class data-source and provider-settings forms using the stable model, schema, and configuration-view contracts. | `typed-value-model`, `source-roundtrip`, `configuration-view` |
| `catalogue-hardening` | Close audit findings in the curated catalogue: complete ref targets, metadata/help links, honest enums, cross-region diagnostics, region/zone pickers. Delta spec: `SPEC-catalogue-audit-fixes.md`. | `schema-block-editor`, `configuration-view` |
| `form-layout-refinement` | Reorder the resource form to task hierarchy (Basics → Connections → Recommended → Blocks → Advanced → Terraform/source → Presentation), tier-aware hints, inline risk guidance, section open-state from errors/configured values. Delta spec: `SPEC-form-layout-refinement.md`. | `configuration-view`, `schema-block-editor` |
| `provider-workflow` | Provider-switching ergonomics (palette follows selection, mixed-provider badge, per-architecture default regions) and deployment pre-flight checklist. Delta spec: `SPEC-provider-switching-workflow.md`. | `configuration-view`, `schema-input-expansion` |

**Build order:** `typed-value-model` → `source-roundtrip` → `schema-block-editor` → `expression-recipes` → `configuration-view` → `schema-input-expansion`.

The Code desktop owns the configuration UX and canonical TypeScript architecture. The Backend owns guarded HCL parsing/saving and provider/engine validation. Cross-repository work must use separate worktrees and the canonical service protocol. No capability may evaluate user expressions or serialize credentials into architecture/HCL.

The [editable configuration snippet library design](DESIGN-editable-configuration-snippets.md) is approved. It specifies a built-in offline catalog, editing after insertion, explicit non-destructive conflict handling, schema/source provenance, and no personal snippet saving or online marketplace in V1. This is part of `expression-recipes`, not a new service or separately editable architecture.

## Studio inputs and form refinement

User approved these boundaries and the order below on 13 December 2026. The user approved all five linked V1 specifications on the same date. Codex is the integration owner across CloudForge-Code and CloudForge-Backend.

| Module in delivery order | Responsibility | Depends on |
| --- | --- | --- |
| [forms](SPEC-forms.md) | Separate canvas placement from resource configuration | Existing configuration view |
| [variable-sync](SPEC-variable-sync.md) | Reconcile declarations, uses and conflicts | Existing source roundtrip |
| [public-inputs](SPEC-public-inputs.md) | Review file assignments and public keys | variable-sync |
| [secrets](SPEC-secrets.md) | Manage protected local bindings | variable-sync |
| [run-review](SPEC-run-review.md) | Check missing inputs and overrides before running | public-inputs, secrets |

### Shared verification and boundaries for all five specifications

Use the existing React and TypeScript Studio under `extensions/cloudforge/studio/src`, sibling Node tests, extension host in `extensions/cloudforge/src` and Rust tests beside the service in its separate checkout. Use Node 24.22.1 and pnpm 12.16.0. From the desktop root run

```powershell
corepack pnpm --dir extensions/cloudforge/studio run check
corepack pnpm --dir extensions/cloudforge/studio run test
corepack pnpm --dir extensions/cloudforge/studio run build
corepack pnpm --dir extensions/cloudforge/studio run dev
```

For service changes run `cargo test --manifest-path service/Cargo.toml` in the isolated backend worktree. Verify hosted round trips on a disposable root with synthetic inputs. Preview alone cannot prove persistence. Use the existing tab indentation, camelCase and typed edit actions. Preserve one model and semantic history, following the existing source reconciliation pattern in `resourceValues.ts`.

```ts
const reconciled = reconcileFileVariables(architecture.variables, fileVariables, previous?.variables);
```

Always validate workspace grants, revisions and message shape in the appropriate layers. Obtain protocol approval before expanding the filename-only service contract. Never bypass the Rust service, evaluate arbitrary expressions in the UI, or put protected values in fixtures, logs, project data or history.

## Deployment targets and state safety

The owner approved this map and order on 14 December 2026. [Audit and evidence](../docs/cloudforge/deployment-scope-audit.md). The owner approved both safety specifications on 14 December 2026. The existing Backend Stage 13 design remains the orchestration baseline.

| Order | Module | Outcome | Depends on |
| --- | --- | --- | --- |
| 1 | [deployment-targets](SPEC-deployment-targets.md) | Verify effective bindings, locations and input conflicts for one root | Existing run review and provider switching |
| 2 | [deployment-state-safety](SPEC-deployment-state-safety.md) | Verify local state isolation and bind approval to the exact destination and saved plan | deployment-targets |
| 3 | deployment-coordinator | Resume Stage 13 shared single-run ownership and Deployment Center | deployment-state-safety |
| 4 | architecture-batches | Order independent roots by dependencies and approve each child | deployment-coordinator |

### Shared requirements for the two deployment safety specifications

Use the existing Windows Code OSS host, Node 24.22.1, pnpm 12.16.0, Studio React 19.3.1 and TypeScript 7.0.2, separate Rust 2024 service and protocol v1. Audit engines were Terraform 1.15.8 and OpenTofu 1.13.9. No new minimum engine version is implied.

Run from CloudForge-Code for both modules, including adjacent Node test cases for the behavior under review.

```powershell
node --test extensions/cloudforge/test/cloudAccounts.test.ts extensions/cloudforge/test/deployment.test.ts extensions/cloudforge/test/deploymentCenter.test.ts extensions/cloudforge/studio/src/outputs.test.ts
corepack pnpm --dir extensions/cloudforge/studio run check
corepack pnpm --dir extensions/cloudforge/studio run test
corepack pnpm --dir extensions/cloudforge/studio run build
corepack pnpm --dir extensions/cloudforge/studio run dev
```

Run separately from CloudForge-Backend.

```powershell
node docs/protocol/fixtures/check-fixtures.mjs
cargo test --manifest-path service/Cargo.toml
```

Keep typed host messages, tab indentation in the extension, Rust snake_case, bounded service responses and strict validation. Follow the existing reviewed-input pattern in `extension.ts`. The host forwards the service-issued revision unchanged.

```ts
const { review, reviewRevision } = inputs.value;
```

**Always** use Rust workspace grants, revalidate immutable evidence, sanitize error text and preserve keyboard access and focus. **Ask first** for canonical protocol or fixture changes, remote-state operations, new credential storage, live account testing or a change to approval scope. **Never** accept an arbitrary path or credential from the renderer, evaluate arbitrary Terraform in a webview, serialize secrets to logs or weaken engine locking and refresh. The two reviews do not authorize a release, live deployment or a new batch runner.

## Independent identity providers and Identity & Access

The owner approved all six capabilities and this implementation order on 14 December 2026. The [architecture review](../docs/cloudforge/terraform-workspace/research/identity-library-review.md) records the decisions, versions and sources. Each row extends the preceding row. The existing deployment safety work retains its separate owner.

| Order | Module | Outcome | Depends on |
| --- | --- | --- | --- |
| 1 | [identity-provider](SPEC-identity-provider.md) | Independent Entra schemas and provider requirements | Existing provider store |
| 2 | [identity-collection](SPEC-identity-collection.md) | Shared Identity & Access collection | identity-provider |
| 3 | [identity-relationships](SPEC-identity-relationships.md) | Workload attachments, grants and trust | identity-collection |
| 4 | [identity-compilation](SPEC-identity-compilation.md) | Terraform and OpenTofu round trips and deployment review | identity-relationships, deployment-targets, deployment-state-safety |
| 5 | [identity-discovery](SPEC-identity-discovery.md) | Optional scoped cloud inventory | identity-compilation |
| 6 | [identity-federation](SPEC-identity-federation.md) | Federation and reusable identity patterns | identity-discovery |

### Shared requirements for the identity modules

Desktop paths in these specifications start in `extensions/cloudforge/`. The existing extension host owns guarded messages, Studio owns the single architecture model, the separate Backend owns `service/src/` and `docs/protocol/cloudforge-service-v1.md`. Use Node 24.22.1, pnpm 12.16.0, TypeScript 7.0.2 and React 19.3.1 in Studio, Rust 2024 and service protocol v1. Terraform 1.15.8 and OpenTofu 1.13.9 are test references. No provider release is a universal default.

Use the existing TypeScript typed actions and tab conventions in the extension, Rust snake_case and bounded typed results. Keep the existing lock selection boundary in `src/extension.ts`. For example,

```ts
const snap = selectLockedSnapshot(snapshots, typeName, report, graph.sourceRevision);
```

Run these checks from CloudForge-Code with `CLOUDFORGE_REPO` set to the matching Backend worktree. Add new cases to the ordinary suites. Use a disposable root for hosted checks. Preview-only success cannot establish a persisted round trip.

```powershell
node --experimental-strip-types --test extensions/cloudforge/test/*.test.ts
corepack pnpm --dir extensions/cloudforge/studio run check
corepack pnpm --dir extensions/cloudforge/studio run test
corepack pnpm --dir extensions/cloudforge/studio run build
corepack pnpm --dir extensions/cloudforge/studio run dev
```

For Backend and contract changes run separately from CloudForge-Backend with isolated service data.

```powershell
node docs/protocol/fixtures/check-fixtures.mjs
cargo test --locked --manifest-path service/Cargo.toml --test catalogue
cargo test --locked --manifest-path service/Cargo.toml
```

Only inside disposable roots with local modules and synthetic inputs, compare engine requirements using the following commands. Separate projects per engine keep their working data independent.

```powershell
terraform providers
tofu providers
```

**Always** test positive and negative cases, stale context, keyboard use and recovery. Preserve native account, workspace, review, undo, lock and process boundaries. Keep safe user-authored HCL intact when a form cannot represent it. Exclude secrets, tokens and raw inventory from all projections and exports.

**Ask first** for contract or fixture changes, new dependencies or services, changes to durable storage or migration, new credential grants, real tenant tests, privileged directory administration or remote-state operations.

**Never** initiate provider downloads, initialization, sign-in, consent, import, grant creation or deployment by browsing. No second graph, provider store, secret store or runner. No inferred administrator grant or secret generation. No use of AzureRM schema or an ARM bearer token for directory operations.
