# Audit and targeted rollback

[Release register](release-audit.csv) · [Tasks](tasks/todo.md) · [Tests](tests.md)

## What the inventories establish

| Candidate family | Releases | Inputs | Required flags | Outputs | Declarations | Type in native index | Outside index | Nested paths |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Azure | 61 | 1,504 | 240 | 416 | 784 | 368 | 416 | 159 |
| AWS | 37 | 2,037 | 8 | 701 | 499 | 495 | 4 | 28 |
| Google Cloud | 19 | 481 | 57 | 143 | 143 | 136 | 7 | 9 |
| Entra ID | 19 | 204 | 33 | 176 | 75 | 66 | 9 | 0 |
| **Total** | **136** | **4,226** | **338** | **1,442** | **1,501** | **1,065** | **436** | **196** |

Kubernetes has no candidate in this batch. Keep its 81 forms in the baseline alongside Azure (1,115), AWS (1,775), Google Cloud (1,423) and Entra (58).

**How to reproduce.** Use the four [pinned snapshots](README.md). Join desktop `typeName` to backend address plus `@version`. Verify unique keys, the licence and the source URL’s full commit suffix. Compare the ten main interfaces to the corresponding candidate data. Count the keys under inputs and outputs, input flags marked required, and strings in resources. Required flags alone cannot establish that a configuration can run.

For each of the five `studio/assets/provider-forms/<provider>/index.json` files, select entries whose final element is `resources` and take the first element as the type. For this snapshot each resource path consists of zero or more `module.<name>` pairs and a final type and label. Check that shape before comparing the penultimate token to the union of native types. Nested paths overlap both type columns. The 436 outside entries consist of 280 AzAPI, 99 Terraform, 26 random, 21 time, 5 Microsoft Graph, 4 modtm and 1 TLS declarations. Some provide internal operations. Do not create a missing-form ticket for each one.

**Limits.** These are repeated declarations across releases, including conditional and supporting resources. An exact type match says nothing about editable inputs, default instances, deployment safety or added value. The 196 nested paths are counts of recorded paths, not evidence of complete traversal. Recheck source and signed-off fixtures. The comparison did not execute Terraform.

## Audit before modifying the product

1. **Reproduce live editing.** Use copies of clean projects with one file, multiple files, unknown syntax, an existing module and unsaved text. Capture the focused field, change event, document version, dirty indicator, projected revision, Save acknowledgement and resulting diff. Never log field contents where sensitive. Distinguish observed symptoms from hypotheses.
2. **Inventory every native resource type.** Compare all five indexes with their resource definitions and the controls actually rendered. Record provider version, type, property path, cardinality, validation, help, required state, default behaviour, sensitivity, expression support, icon source and control location. Check native and generated fields, both editor sizes and every control family. Require a before/after count, per-type exceptions and fixture coverage for every distinct failure.
3. **Read each pinned module.** Trace declared variables, nested blocks, locals, outputs, module calls, count and for_each through to a resource or an explicit unresolved reason. Compare with the nearest native workflow and templates. Identify necessary user actions saved. Check for extra constraints hidden behind optional variables. Never assume the release is useful because it has numerous declarations.
4. **Record field-level evidence.** One row per path. Use columns `release, input path, child address, property, expression, source location, shared consumers, native control, mode, default origin, sensitivity, write target, test, gap`. Modes are reuse, typed fallback, protected, unresolved. Each output gets its type, origin, visibility, consumers and reference checks. Include a native example and a before/after diff for each distinct writable path pattern. No real secrets.
5. **Classify gaps.** If the provider supports a missing native option, file a focused native form correction. If the module combines or computes values, keep that behaviour at the module boundary. Never add an invented provider attribute to fill a module-specific gap.

### One worked comparison

The [native Azure VM test](../../../extensions/cloudforge/studio/src/providerForms.test.ts#L63) checks a reference to an existing network interface. The [pinned VM module](https://github.com/Azure/terraform-azurerm-avm-res-compute-virtualmachine/blob/69e0d22d9a034a34e3f33fd535c31b2a76ffae1e/main.networking.tf#L45-L54) creates NICs from a map using AzAPI. Its [default NIC](https://github.com/Azure/terraform-azurerm-avm-res-compute-virtualmachine/blob/69e0d22d9a034a34e3f33fd535c31b2a76ffae1e/variables.tf#L944-L964) has no subnet ID. Its [extra managed disks](https://github.com/Azure/terraform-azurerm-avm-res-compute-virtualmachine/blob/69e0d22d9a034a34e3f33fd535c31b2a76ffae1e/main.disks.tf#L6-L7) depend on an input map. A default NIC does not guarantee a deployable VM. Verify the endpoint type and caller path before offering a subnet picker. Do not offer an existing NIC as a substitute without an exposed input for that purpose.

| Control | Preserve or verify |
|---|---|
| Resource name | Trace the actual exposed input. Reuse expression editing, protect fixed text. Keep display name and Terraform address separate and secondary. |
| Resource group and location | Reuse a selector only when its output matches the input’s meaning and type, including name versus ID. Preview shared impact. |
| NIC and disks | Keep key identity and ownership. Reuse nested block controls. Show optional disks only as options unless configured. |
| Icon | Use the verified cloud service, never Azure resource group as a catch-all. A user override wins even on reload. |

## Register ownership and qualification

Use the immutable release key and pinned source. The CSV is a planning register, never a runtime allowlist. Keep IDs stable if sorting. Assign by provider and disjoint IDs. To avoid concurrent edits, agents return evidence files keyed by ID. Only the integration owner updates the shared register.

- **Unassessed → Assessed.** Fill NativeComparison and AddedValue with a native equivalent, concrete work saved and missing native features. DefaultVsOptional records what is always present, conditional, supplied by the caller or reused. Link ControlsEvidence and SecurityEvidence to markdown reports with exact paths, release refs, licence, publisher, sensitivity and safe-source checks. Describe blockers explicitly.
- **Assessed → Tested.** TestEvidence names the fixture, paired commits, observed diff, redacted results and failures. Include provider restrictions, save/reopen, Undo, accessibility and performance. A previous catalogue review does not confer approval.
- **Review.** Record one Verdict, Rationale and Reviewer per release. **Include** requires a useful verified composition or automation, no unresolved critical controls, safe configuration and passing per-release tests. **Improve native resource** records a confirmed provider-backed gap, without publishing a wrapper. **Defer** records a concrete blocker and retest action. **Exclude** records redundancy or failed trust requirements. A verdict is independent of whether an existing project can still open.
- Candidates include only the three approved publisher families and reviewed individual Entra releases. Verify all exceptions per exact version and commit. Block unapproved publisher expansion. Keep local and personal Git imports independent of the public list.

## Removal sequence and reversal

Use isolated commits. Desktop paths below are relative to `extensions/cloudforge/`. Maintain a restorable baseline and compare old project files byte for byte on a no-op open and save. Never revert whole historical pull requests.

| Order | Surface and source | Change and proof | If the proof fails |
|---|---|---|---|
| 1 | `studio/src/readyModules.ts`, `moduleCatalogue.json`, `src/modules/reference.ts` | Separate recognition of saved references from public visibility. Reopen all ten main releases and a draft-only call with the public list empty. Preserve pins, unresolved calls and stored sources. | Restore the existing lookup route. Leave every user file untouched. |
| 2 | `studio/src/ModuleImport.tsx`, `App.tsx`, `ResourceCatalogue.tsx`, `DesignCanvas.tsx`, `QuickAdd.tsx` | Route personal import through the shared preview and retain the user-initiated code destination. Verify keyboard and context-menu access before removing oversized promotions and mixed results. | Reinstate the prior entry route until its replacement passes. |
| 3 | `package.json` and localisation, `src/modules/library.ts`, `src/extension.ts`, `studio/src/moduleLibrary.tsx` and build entry points | Retire dedicated activity bar, public page, view menus and unused assets after migrating callers. Redirect supported legacy actions to the shared flow. Keep reference handling and project sources. Check no dangling registrations or shortcuts. | Reverse this UI commit only. Recheck templates, resource library and personal imports. |
| 4 | `studio/src/ModuleFields.tsx` and module-specific style rules | Retire the duplicate renderer only when `ResourceFields.tsx`, `ResourceWorkspace.tsx` and shared controls pass equivalent-value, spacing and accessibility checks. Preserve validation, help and input semantics. | Restore the old renderer path in isolation. No destructive conversions. |
| 5 | Service catalogue and desktop selection | Keep recognition for existing calls even after exclusion. Show qualifying releases only under the appropriate provider after paired review. Keep discovery dormant, templates intact and `service/src/live/edit.rs` protections active. | Withdraw the affected discovery entry. Retain compatibility metadata and user files. |

The replacement provider component list is a later change. No new navigation icon for public discovery, no site-wide module banner, no removal of the shapes, diagrams or resource library. Keep old project text intact when a source is missing or a user declines an upgrade.
