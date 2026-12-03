# Implementation Plan: Low-Code Infrastructure Configuration

Capability map: [capability-map.md](../spec/capability-map.md)
Current module spec: [SPEC-typed-value-model.md](../spec/SPEC-typed-value-model.md)
Approved downstream design: [Editable Configuration Snippet Library](../spec/DESIGN-editable-configuration-snippets.md)
Status: Proposed; requires user approval before implementation.

## Overview

Make complex Terraform configuration approachable through schema-aware forms, typed references, reusable expression/block patterns, and an advanced HCL route, without losing source or creating a second editable architecture. The approved [capability map](../spec/capability-map.md) establishes the six-module dependency order. This plan gives the whole initiative's roadmap while its executable tasks remain limited to `typed-value-model`; each dependent module gets its own reviewed spec and detailed plan before work begins.

## Initiative Roadmap

| Stage | Module | Deliverable and exit evidence | Depends on |
|---|---|---|---|
| 1 | `typed-value-model` | One canonical typed value model for resource attributes and nested blocks. Verify unset/literal/reference/expression/opaque distinctions, compatibility with existing source hydration, bundle migration, redaction, stable identity, and shared undo/redo. Detailed tasks are listed below. | — |
| 2 | `source-roundtrip` | Hydrate supported values from Terraform, preserve unmodeled source, reconcile revisions, and report parser/merge/engine-validation results. Exit when supported edits round-trip and unsupported HCL is preserved or explicitly reported. Write and approve its module spec after Stage 1. | `typed-value-model` |
| 3 | `schema-block-editor` | Provide recursive, schema-valid editing for nested blocks and collection members; enforce cardinality and stable block identity. Exit when fixtures cover common and nested schemas, add/remove/undo, and generated HCL. Write and approve its module spec after Stage 2. | `typed-value-model`, `source-roundtrip` |
| 4 | `expression-recipes` | Provide typed expression recipes and the approved hybrid snippet library: searchable built-in offline catalog, compatibility/provenance, preview, typed value/block insertion, and advanced HCL insertion into the selected resource's revision-checked editor draft. Exit when entries are editable after insertion, collisions are explicit, and schema/source fixtures pass. Write and approve its module spec after Stages 1–3. | `typed-value-model`, `source-roundtrip`, `schema-block-editor` |
| 5 | `configuration-view` | Provide progressive plain-language configuration editing, summaries, preview/review, and Advanced HCL over the same architecture and undo history. Exit when switching views preserves selection, edits, diagnostics, and source authority. Write and approve its module spec after Stages 2–4. | `source-roundtrip`, `schema-block-editor`, `expression-recipes` |
| 6 | `schema-input-expansion` | Add first-class data-source and provider-settings forms using the stable model, schema, and configuration contracts. Exit when data-source read-only semantics, provider settings, identity/secret boundaries, and schema/version coverage are tested. Write and approve its module spec after Stage 5. | `typed-value-model`, `source-roundtrip`, `configuration-view` |

Provider-version/lock alignment remains a separate follow-up; it is not silently folded into `typed-value-model`. Each module's spec and plan approval is a gate. Later-module tasks are intentionally not included in the current checklist because their detailed requirements and acceptance criteria remain unapproved.

## Current Module: `typed-value-model`

## Architecture Decisions

- The existing `Architecture` remains the only editable model. Temporary compatibility helpers may read/write legacy values during migration, but they must project into the canonical typed model rather than create a second persisted draft.
- Use a discriminated value union for literals, variable references, resource/data references, raw HCL expressions with optional recipe metadata, and opaque source. An absent attribute represents “not configured”; explicit null and empty values remain explicit literals.
- Interpret legacy strings only with schema/type and source context. Ambiguous source remains opaque and is reported for review; do not guess that a string is a boolean, number, or HCL expression.
- Keep Terraform source authoritative for source-backed workspaces. Reuse existing revision-checked reads and focused-save behavior. If typed values cannot be carried safely by the existing `ResourceDraft` contract, pause for a separately approved service-protocol change.
- Treat the existing bundle `formatVersion` as the explicit architecture serialization version: write version 2, continue importing version 1 through a tested migration, and reject unsupported future versions rather than silently dropping typed values. Do not introduce a redundant independent `modelVersion` unless later persistence needs justify it.
- Keep secrets out of typed model exports, logs, bundle metadata, and generated HCL. Preserve source bytes where necessary for source fidelity; never claim an opaque source value was sanitized unless the source handling actually guarantees it.
- The editable snippet library is downstream work owned by `expression-recipes`; this module delivers only the typed-value foundation it requires. Do not implement catalog search, snippet insertion, or snippet-management UI in these tasks.

## Task List

### Phase 1: Contract and migration helpers

- [ ] Task 1: Define typed values and schema-aware legacy conversion.

### Checkpoint: Contract

- [ ] Each value kind and ambiguous legacy-value behavior is covered by focused tests.
- [ ] Existing resource identity and undo history remain unchanged.

### Phase 2: Integrate resource and nested-block values

- [ ] Task 2: Route resource leaf values and bindings through the typed model.
- [ ] Task 3: Route nested block values through the typed model while preserving stable block identity.

### Checkpoint: Authoring projection

- [ ] Existing fields and blocks still produce the same HCL for supported literals and bindings.
- [ ] One field edit is one undoable architecture change.

### Phase 3: Preserve source and bundle compatibility

- [ ] Task 4: Hydrate typed values and reconcile source revisions without losing opaque HCL.
- [ ] Task 5: Version bundle serialization and migrate version 1 bundles.

### Checkpoint: Round trip

- [ ] Source and bundle fixtures preserve supported values, IDs, expressions, and unsupported source.
- [ ] Stale or ambiguous changes are surfaced instead of overwritten.

### Phase 4: Integration verification

- [ ] Task 6: Verify draft rendering, undo/redo, and existing service-contract compatibility.

### Checkpoint: Module complete

- [ ] Studio checks, focused tests, and build pass.
- [ ] No service-protocol change or later-module implementation is included without separate approval.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Existing string values are semantically ambiguous | A migration can change generated HCL or behavior | Convert using the exact provider schema and source parser; retain opaque source and report ambiguity |
| Existing consumers assume strings | A type migration can cause regressions across editing and generation | Update consumers in bounded vertical slices and test before removing compatibility adapters |
| Source changes during an edit | A save could overwrite newer user work | Bind edits to source revision and require reconciliation on mismatch |
| Bundles predate the typed model | Import can silently lose or misread values | Version the serialized format, migrate v1 fixtures, and fail explicitly on unsupported future versions |
| Opaque HCL may contain sensitive literals | Export or logging can disclose secrets | Keep opaque source within guarded source workflows, test redaction boundaries, and do not place it in logs or metadata |
| Typed values do not fit the existing Rust draft protocol | Cross-repository work could expand scope | Verify contract compatibility first; stop and request a separately approved protocol delta if needed |

## Open Questions

- None block this plan. If source evidence invalidates a decision above, stop at the relevant task and request a spec/plan revision before changing scope.
