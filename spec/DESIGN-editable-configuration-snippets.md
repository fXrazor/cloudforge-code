# Design Proposal: Editable Configuration Snippet Library

**Status:** Approved by the user on 1 December 2026 after builder review.
**Related capability:** `expression-recipes` in [capability-map.md](capability-map.md).
**Design revision:** 1 December 2026.

## Intent and why

Help non-specialist CloudForge users discover and adapt useful Terraform patterns instead of starting from blank fields or copying unexplained provider examples. The user asked for a library of editable snippets that help people use the configuration editor, and selected a hybrid of schema-aware recipes and raw HCL snippets. “Editable” means a snippet can be changed after insertion in the form or code editor; creating and saving personal snippets is not in this version.

## Goals

- Make a small, searchable library available in the existing resource configuration workflow.
- Insert supported patterns as editable typed values or schema-valid blocks; allow advanced HCL patterns in the existing resource-scoped code editor.
- Show what a snippet changes, what the placeholders mean, when it applies, and the documentation/schema evidence behind it.
- Keep all inserted edits in the existing `Architecture`, source-revision rules, and semantic undo history.
- Start with a built-in offline catalog and no service, marketplace, publication workflow, or extra administration.

## Non-goals and anti-goals

- Do not create a second architecture model, a general HCL IDE, or a new Terraform execution path.
- Do not treat an example as compatible merely because it appears in provider documentation.
- Do not evaluate expressions in the UI, fabricate cloud outputs, or apply infrastructure when a snippet is inserted.
- Do not include credentials, real account IDs, or values that imply an example has been deployed.
- Do not add online catalog management or user-authored/published snippets in this version.

## What exists today

- `PolicyEditor.tsx` and `policyTemplates.ts` provide a local pattern for a searchable, domain-specific library that loads a selected entry into an editable builder/JSON view with validation.
- `ResourceFields.tsx` currently displays some provider-documentation HCL examples as read-only and explicitly says they have not been adapted or checked against the selected schema.
- `ConfiguredValue.tsx` can explain some existing expressions and references, but it does not offer a general authoring library.
- The `CodePanel.tsx` resource-scoped editor is the existing advanced HCL route. `Architecture` and its reducer are the canonical model and history.

## Approaches considered

| Approach | Benefits | Trade-offs |
|---|---|---|
| Schema-aware recipes only | Best guidance and validation for beginners; inserts directly into forms. | Cannot represent every useful Terraform expression or advanced source pattern. |
| Raw HCL snippets only | Flexible and easy to extend; uses the existing code editor. | Requires HCL knowledge; malformed or schema-incompatible content is discovered later. |
| Hybrid library — selected | Guided recipes handle common typed values/blocks, while advanced patterns remain editable HCL. One search surface supports both skill levels. | Requires each catalog entry to declare its target and compatibility accurately. |

## Proposed user experience

The Library is opened from the selected resource or a field/block action. It is filtered to the active provider, resource type, schema version, and insertion target where those facts are available. Users can still search broader entries, but incompatible entries cannot be inserted into the current target.

```text
Resource: Storage bucket                 Schema: aws 6.73.0
Encryption field                         [Choose value] [Library]

Search: encryption
  Server-side encryption · form recipe
  Applies to: aws_s3_bucket.server_side_encryption_configuration
  Creates: one schema-valid nested block
  Needs: encryption algorithm; optional key reference
  Evidence: provider 6.73.0 schema · official documentation
  [Preview] [Insert]

After insertion:
  algorithm   [AES256 v]
  key         [Choose resource / variable / literal]
  [Advanced HCL]             [Undo]
```

Selecting a form recipe opens a preview of the target-field/block diff and its editable placeholders. Confirming inserts it as one semantic operation; the user then edits it through the ordinary field/block controls. Selecting an advanced HCL snippet opens a preview in the existing code editor with placeholders clearly marked. The user can edit the HCL there, then use existing parse/reconciliation and validation feedback. Cancel makes no changes. A failed parse or unsupported construct remains visible in source and is never silently discarded.

Insertion is non-destructive:

- A scalar recipe targeting an already configured field shows the before/after diff and requires an explicit Replace or Cancel.
- A recipe for a repeatable block adds a new block; an existing singleton block requires explicit Replace or Cancel. Never merge block contents implicitly.
- Advanced HCL is inserted into the selected resource's existing editor draft, not written directly to project files. Show the code diff first. A collision with an existing attribute or singleton block requires explicit Replace or Cancel; non-colliding content is added at its declared resource/block path. Keep existing un-applied editor changes and reject insertion if their source revision is stale.
- Required snippet parameters must be supplied or bound to an existing variable/resource before insertion. Optional parameters may be omitted. Never insert unresolved `{{placeholder}}`, `TODO`, or other invalid template markers into Terraform. After insertion, values and code remain editable through their normal editor.

The snippet details should include:

- Plain-language title, purpose, prerequisites, and editable placeholders.
- Target kind (`value`, `nested block`, or `advanced HCL`), provider/resource/field constraints, and exact schema/provider version where applicable.
- Rendered preview, expected source/HCL change, risk level, and validation status; inserting does not imply provider validation or deployment.
- Official documentation link and locally verified schema/test fixture provenance.
- A warning when behavior is advanced, provider-specific, version-sensitive, or capable of changing/replacing infrastructure.

## Starter catalog proposal

Begin with a limited set of high-value patterns, and expand only after each entry is checked against the matching schema and examples:

1. **Common typed expressions:** direct variable and resource-output references; a conditional value; `merge` for tags/labels; `lookup` with a fallback; a simple filtered `for` expression. For example, `merge(var.common_tags, { environment = var.environment })` is offered only for a map-compatible target. Keep every recipe target-typed; a function example does not imply that every argument context accepts every expression.
2. **Schema-backed nested blocks:** tags/labels, encryption, network restrictions, logging/monitoring, and backup/retention patterns where the selected resource schema supports them. Start with a manageable set of representative AWS, AzureRM, and Google resources; each provider-specific entry must match an exact captured schema version and have a fixture. Each block recipe inserts editable fields, not a frozen HCL text blob.
3. **Advanced HCL patterns:** `for` expressions, dynamic nested blocks, and lifecycle examples are code-editor entries with context/version constraints and explicit warnings. Add them only with focused fixtures; `dynamic` cannot create meta-argument blocks, and lifecycle rules have literal-only constraints and resource-change consequences.
4. **Existing policy library:** keep IAM/Azure Policy/Google IAM documents in their current specialized library and link to it from matching policy fields. Do not duplicate those templates into a generic HCL catalog.

For V1, prefer provider-neutral expressions plus provider-specific examples only when the exact captured schema version, target path, rendered output, and documentation source have been verified. Unsupported providers or schema versions should show “not verified for this version” and disable form insertion rather than guessing.

## How users use the library

1. Select a resource and the field or nested block they are configuring.
2. Open **Library**, search by goal (for example “tags”, “encryption”, or “fallback value”), and review the applicability and prerequisites.
3. Preview the proposed field/block/source change and replace any required placeholders.
4. Insert. Form recipes become normal editable values/blocks; advanced snippets open in the HCL editor.
5. Edit the inserted values/code, review diagnostics and generated HCL, then use the existing guarded source-save workflow.
6. To deploy, follow the separate full-root plan and approval flow. A snippet is never a deployment action.

## Constraints and source evidence

- Preserve one canonical editable `Architecture`, one undo history, and source-revision checks.
- Never infer provider or Terraform semantics from a snippet's display text. Use the selected provider schema and Terraform/OpenTofu validation where available.
- The catalog is shipped locally for offline use. Updating it is a normal versioned product change; no customer-run service or separate operator UI is required.
- Terraform expressions have context-specific restrictions; the official language docs distinguish literals, references, functions, conditionals, `for` expressions, and dynamic blocks. See [Expressions](https://developer.hashicorp.com/terraform/language/expressions), [for expressions](https://developer.hashicorp.com/terraform/language/expressions/for), and [dynamic blocks](https://developer.hashicorp.com/terraform/language/expressions/dynamic-blocks).
- Lifecycle behavior is provider/resource-dependent and constrained; see the [Terraform lifecycle reference](https://developer.hashicorp.com/terraform/language/meta-arguments/lifecycle).

## Proposed module boundary and sequencing

This design proposes extending the existing `expression-recipes` module with catalog metadata, search/filter, preview, and insertion behavior rather than adding a permanent service or a separate architecture. `schema-block-editor` supplies schema-valid typed block insertion; `configuration-view` exposes the contextual library and advanced-editor route. The typed-value-model remains a prerequisite and is currently planned, not implemented. This module-map change is not yet applied and requires the user's approval of this design.

Personal snippets, online sharing, community publication, and a snippet-authoring interface remain deferred. The builder may choose catalog data organization and local test fixtures, but may not add an online dependency, new service, or new execution boundary without renewed approval.

## Builder-check resolutions

The builder review identified questions about collisions, code insertion, unresolved parameters, catalog scope, and prerequisites. This proposal resolves them as follows:

- Collisions use explicit replace-or-cancel behavior for configured scalar/singleton targets; repeatable blocks append. There is no silent merge.
- Advanced HCL is applied to the selected resource's editor draft at a declared resource/block path, with a diff and stale-source guard; it is not written directly to a project file.
- Required parameters must be resolved before insertion; no invalid template tokens enter Terraform.
- The starter catalog is intentionally bounded to common typed expressions, representative schema-backed patterns across AWS/AzureRM/Google, and a small, fixture-verified advanced HCL shelf. Exact targets are chosen from available schema evidence during planning.
- The typed-value model and schema-block editor are planned prerequisites, not capabilities assumed to be already complete.
