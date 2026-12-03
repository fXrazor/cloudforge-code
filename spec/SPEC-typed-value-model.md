# Spec: Typed Configuration Value Model — V1

**Status:** Approved by the user on 1 December 2026.
**Capability:** `typed-value-model` from the [approved capability map](capability-map.md).
**Scope:** Define the canonical value contract only. This is not authorization to implement code.

## Objective

Give CloudForge Studio one source-aware typed model for resource attributes and nested block values. The model must support a form-first editor for non-specialist users without losing Terraform source the current forms cannot represent. Values and edits continue to belong to the existing `Architecture` and semantic undo history; the detailed configuration view is a projection, never a second editable architecture.

This capability establishes a foundation for source round-trip, schema-driven block forms, and guided expression recipes. It does not itself implement those user interfaces.

## Tech Stack

- CloudForge Code OSS desktop and Studio: TypeScript, React, current immutable `Architecture` reducer and provider-schema adapter.
- CloudForge Backend: Rust service, `hcl_edit`, existing `FormSchema` and `ResourceDraft` contracts, guarded source reads and focused saves.
- Reuse existing dependencies and protocol unless the approved implementation plan establishes a concrete need for a change.

## Commands

Run from the Code repository:

```powershell
corepack pnpm --dir extensions/cloudforge/studio check
corepack pnpm --dir extensions/cloudforge/studio test
corepack pnpm --dir extensions/cloudforge/studio build
```

Run from the Backend repository:

```powershell
cargo test --locked --manifest-path service/Cargo.toml
```

Use the smallest relevant test selectors during implementation; run the broader commands above at integration checkpoints.

## Project Structure

- `extensions/cloudforge/studio/src/model.ts` — canonical Studio architecture and semantic history.
- `fieldBindings.ts`, `resourceValues.ts`, `serviceAdapter.ts` — current reference/binding and source-hydration adapters.
- `terraformProjection.ts`, `additionalTerraform.ts`, `resourceDraft.ts` — current HCL projection, opaque configuration, and schema-aware preview path.
- `extensions/cloudforge/studio/src/cloudlab-core/model.ts` — typed generator values; reuse only where compatible with the live Studio model.
- `service/src/core/catalogue/{form,draft}.rs`, `service/src/resource_values.rs`, `service/src/focused_save.rs` — Backend schema, draft, source-read, and source-preserving save behavior.
- `spec/` — approved capability map and proposed module specifications.

## Code Style

Use discriminated unions for semantic value kinds, immutable reducer updates, and serde-tagged Rust enums at service boundaries. The following is an illustrative contract, not a final type declaration:

```ts
type ConfigValue =
	| { kind: 'literal'; value: LiteralValue }
	| { kind: 'variable'; variableId: string; path?: string[] }
	| { kind: 'reference'; resourceId: string; attributePath: string[]; targetKind: 'resource' | 'data' }
	| { kind: 'expression'; hcl: string; recipe?: { id: string; version: number; arguments: LiteralValue } }
	| { kind: 'opaque'; source: string; reason: string };
```

An absent field means it is not configured; it must remain distinct from an explicit `null`, empty string, empty collection, or provider-computed value. Recipe metadata is explanatory/editing state; emitted HCL is the execution representation. If a source edit makes a recipe stale, retain the HCL and mark the recipe unavailable rather than regenerating over the edit.

## Testing Strategy

- Model tests cover every value kind, nested collections/blocks, stable block identity, absent versus explicit values, cloning, undo/redo, and JSON import/export.
- Adapter tests prove current `fieldBindings`, `resourceRefs`, `Resource.settings`, `ResourceBlock.values`, and `terraformExtras` migrate without silently dropping or changing values.
- Source fixtures cover literal, variable, resource/data reference, recipe-backed expression, opaque expression, dynamic/unknown blocks, and mixed collections across nested paths.
- Bundle compatibility tests import existing architecture bundles and preserve non-sensitive values, expressions, IDs, and drawings. Malformed structures produce explicit warnings/errors; they are not silently coerced into success.
- Security tests verify sensitive literals remain redacted and recipe/model serialization contains no credentials.
- Integrated checks confirm an edit affects only its target field/block, remains one undo step, and is invalidated when its source revision changes.

## Boundaries

- **Always:** Keep one canonical `Architecture`; share its undo history; distinguish absence, explicit values, schema defaults, provider-computed values, and unknowns; preserve unsupported HCL; keep resource/block identity stable; redact secrets; use the selected provider schema and Terraform/OpenTofu engine as authorities.
- **Ask first:** Change the persisted bundle format incompatibly, add dependencies, alter the service protocol, broaden first-release scope to data-source/provider-settings authoring, or claim client-side expression/provider validation.
- **Never:** Evaluate user expressions in Studio, replace unknown source with guessed values, silently discard or rewrite unmodeled HCL, duplicate editable architecture state for the detailed view, or store credentials in form values/HCL.

## Success Criteria

1. The model represents literal, unset, variable, resource/data reference, recipe-backed expression, and opaque source values without conflating their meanings.
2. Existing architecture bundles and source-backed projects hydrate into the new contract without losing block IDs, variable bindings, resource references, or unsupported configuration.
3. Source edits that cannot be mapped confidently are reported for review; they never overwrite a newer source revision or become a successful-looking no-op.
4. All model changes use the existing architecture reducer/history, and an edit to one nested field is one reversible semantic operation.
5. Sensitive values are absent from ordinary model exports, logs, and generated HCL; only approved variable/account references may appear.
6. The model can support later resource/data-source/provider schema kinds without making those form experiences part of this V1.

## Out of Scope (Deferred)

- Schema-driven block UI and block recipe library — `schema-block-editor`.
- Expression recipe catalog, including the approved [editable snippet library](DESIGN-editable-configuration-snippets.md), recipe selection UX, and supported expression grammar — `expression-recipes`.
- New detailed configuration view and novice-facing copy — `configuration-view`.
- First-class data-source and provider-settings forms — `schema-input-expansion`.
- Full arbitrary Terraform grammar, expression evaluation, automatic code repair, or a general visual HCL IDE.

## Open Questions

- The implementation plan must choose the backward-compatible bundle migration/versioning strategy. Current bundles version the ZIP manifest, while the embedded `architecture.json` has no independent model version. Preferred direction: add an explicit model version and a tested migration path rather than silently inferring new semantics from old string values.
- The source-roundtrip spec must define how recipe metadata is compared with emitted HCL after external edits; this spec requires safe fallback but does not choose the normalization algorithm.
