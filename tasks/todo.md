# Typed Configuration Value Model — Task List

Source: [Implementation plan](plan.md)
Specification: [Typed Configuration Value Model — V1](../spec/SPEC-typed-value-model.md)

This checklist contains executable tasks only for the current `typed-value-model` module. The other five modules are sequenced in the initiative roadmap in `plan.md`; their tasks will be added only after each module spec and plan is reviewed and approved.

## Phase 1: Contract and migration helpers

### Task 1: Define typed values and schema-aware legacy conversion

**Description:** Add the canonical discriminated value contract and pure adapters for current resource settings, nested-block string values, variable bindings, resource references, and opaque Terraform extras. Preserve ambiguity rather than infer semantics without schema/source evidence.

**Acceptance criteria:**
- [ ] Literal, variable reference, resource/data reference, raw expression with optional recipe metadata, and opaque source are represented distinctly.
- [ ] Absence, explicit `null`, empty strings/collections, schema defaults, and computed/unknown values are not conflated.
- [ ] Legacy values are converted only when the schema/source context makes their type clear; otherwise they remain recoverable and produce an explicit diagnostic.
- [ ] The type and adapter live within the existing `Architecture` model; no second editable architecture or independent undo state is introduced.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/configurationValues.test.ts`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** None.
**Files likely touched:** `extensions/cloudforge/studio/src/model.ts`, new `configurationValues.ts`, new `configurationValues.test.ts`.

## Phase 2: Integrate resource and nested-block values

### Task 2: Route resource leaf values and bindings through the typed model

**Description:** Update existing resource field reads, edits, variable bindings, resource references, and draft projection to use the typed canonical values, retaining compatibility only at explicit source or UI boundaries.

**Acceptance criteria:**
- [ ] Existing supported literal, variable, and resource-reference flows preserve their generated HCL and user-visible values.
- [ ] Sensitive fields remain redacted and computed/unknown values remain non-editable unless the provider schema permits editing.
- [ ] Updating or clearing one leaf value updates only its semantic field and is one undoable architecture operation.

**Verification:**
- [ ] Run focused configuration-value, model, and resource-reference tests.
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** Task 1.
**Files likely touched:** `model.ts`, `fieldBindings.ts`, `SchemaField.tsx`, `resourceDraft.ts`, and their focused tests; split the task if it exceeds five files.

### Task 3: Route nested block values through the typed model

**Description:** Adapt recursive resource blocks and collection members to typed values while retaining schema-defined cardinality, list ordering, block identity, and existing add/remove behavior.

**Acceptance criteria:**
- [ ] Nested literals and bindings round-trip through the current schema form and draft renderer without changing supported HCL.
- [ ] Existing block IDs survive edits, hydration, and undo/redo; block order is preserved.
- [ ] Invalid cardinality or incompatible value kinds are surfaced rather than silently coerced.

**Verification:**
- [ ] Run focused attribute-block, configuration-value, and resource-draft tests.
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** Task 1; Task 2 for leaf editing integration.
**Files likely touched:** `model.ts`, `ResourceFields.tsx`, `terraformProjection.ts`, `resourceDraft.ts`, and focused block tests; split the task if it exceeds five files.

## Phase 3: Preserve source and bundle compatibility

### Task 4: Preserve typed values through existing source hydration and revision checks

**Description:** Adapt the existing source-value hydration and prior-architecture reconciliation to the typed model. Preserve expressions and unsupported constructs through current guarded source APIs, and verify that stale revisions or ambiguous mappings are surfaced. Do not add a new parser, merge, or general round-trip mechanism here; that work belongs to the dependent `source-roundtrip` module.

**Acceptance criteria:**
- [ ] Existing Terraform literals, references, expressions, and mixed collections map to typed values when semantics are known.
- [ ] Dynamic blocks and other unsupported constructs remain recoverable as opaque source and are not rewritten from guessed values.
- [ ] A source-revision mismatch never overwrites newer source; the user receives a reconciliation-required outcome.
- [ ] Existing Backend `ResourceDraft`/source contracts remain sufficient for this migration, or work stops for a separately approved protocol delta.

**Verification:**
- [ ] Run focused service-adapter, source-value, and opaque-Terraform regression tests.
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** Tasks 1–3.
**Files likely touched:** `resourceValues.ts`, `serviceAdapter.ts`, `additionalTerraform.ts`, and focused adapter/source tests.

### Task 5: Version bundle serialization and migrate version 1 bundles

**Description:** Serialize the typed model in bundle format version 2 and add a version 1 migration that preserves the existing architecture, bindings, expressions, IDs, drawings, and redaction behavior.

**Acceptance criteria:**
- [ ] New bundles declare format version 2 and round-trip typed values.
- [ ] Existing version 1 bundles import through an explicit, tested migration.
- [ ] Unsupported future format versions fail clearly; malformed values are warned about or rejected, never silently normalized.
- [ ] Secret values are not copied into ordinary bundle metadata or logs.

**Verification:**
- [ ] Run focused `projectBundle` and configuration-value tests using existing fixtures.
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** Tasks 1–4.
**Files likely touched:** `projectBundle.ts`, `projectBundle.test.ts`, `variables.ts`, and bundle fixtures.

## Phase 4: Integration verification

### Task 6: Verify draft rendering, undo/redo, and service-contract compatibility

**Description:** Run the cross-path regression set for value creation, form editing, undo/redo, HCL projection, bundle round-trip, and source-revision changes; document any contract gap without silently expanding into Backend protocol work.

**Acceptance criteria:**
- [ ] One nested field edit remains one undo step and restores the exact prior value on undo.
- [ ] Redo, source hydration, HCL preview, and bundle import/export agree on each supported value kind.
- [ ] No new service-protocol behavior, expression evaluator, UI recipe catalog, or data-source/provider-settings form is introduced.
- [ ] Remaining unsupported semantics are reported as explicit gaps for the next module spec.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio test`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio build`

**Dependencies:** Tasks 1–5.
**Files likely touched:** Existing model, adapter, projection, and bundle tests; update the handoff with exact revisions and checks.

## Checkpoint: Module complete

- [ ] All six tasks meet their acceptance criteria.
- [ ] Existing source and bundle fixtures pass without loss of modeled or opaque content.
- [ ] User approval is obtained before planning `source-roundtrip` or any later module.
