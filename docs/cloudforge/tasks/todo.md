# Task List: Editable Forms Expansion & Non-Technical UI — V1

## A. Catalog & Types (Foundation)
- [ ] **A1**: Add help metadata fields to `AttrDef` in `cloudlab-core/catalog/types.ts`
  - Fields: `placeholder`, `helpUrl`, `tutorialUrl`, `riskGuidance`, `provider`, `versionApplicability`, `sensitivity`, `sourceProvenance`, `verificationDate`
- [ ] **A2**: Expand Azure catalog (`azure.ts`) — 21 types with full metadata
  - Ensure all 21 have: `description`, `placeholder`, `options`, `required`, `helpUrl`, `tutorialUrl`, `riskGuidance`
- [ ] **A3**: Expand AWS catalog (`aws.ts`) — 20 types with full metadata
- [ ] **A4**: Expand GCP catalog (`google.ts`) — 17 types with full metadata

## B. Bundled Schemas (`schemaForm.ts`)
- [ ] **B1**: Generate `FormSchema` entries for all 58 types
  - Map catalog `attributes` → `FormAttribute[]`
  - Map catalog `blocks` → `FormBlockType[]`
  - Map catalog `exported` → `SchemaOutput[]`
  - Add `docsUrl`, `exampleHcl`, `coverage` from catalog
- [ ] **B2**: Verify all 58 schemas parse and render without error

## C. Form Logic (`formDefinition.ts`, `fieldLabel.ts`)
- [ ] **C1**: Update `editableFields()` to surface all catalog fields (merge live + catalog + curated)
- [ ] **C2**: Update `additionalBlocks()` for all catalog block definitions
- [ ] **C3**: Update `fieldIssue()` for tuple, object, complex types
- [ ] **C4**: Update `fieldLabel.ts` for new naming patterns (snake_case → Title Case)

## D. Live Schema Merge (`liveSchema.ts`)
- [ ] **D1**: Verify `liveSchemaAttributes/Blocks()` merge catalog + live correctly for new types
- [ ] **D2**: Add coverage reporting in `formCoverageGaps()` for new types

## E. UI Components — Progressive Disclosure
- [ ] **E1**: `SchemaField.tsx` — 4-level disclosure rendering:
  - Essential (required fields, inline validation)
  - Recommended (security/reliability badges)
  - Advanced (specialist settings, nested blocks)
  - Technical (read-only: Terraform relationships, expressions, metadata)
- [ ] **E2**: Contextual help popover with metadata:
  - Description, why it matters, risk guidance, doc link, tutorial link
- [ ] **E3**: `ResourceFields.tsx` — Restructure sections:
  - Essential Parameters → Recommended Configuration → Advanced Configuration → Technical Inspection
- [ ] **E4**: `fieldImpact.ts` — Expand consequence guidance:
  - Replacement warnings + infrastructure consequence explanations
  - Stop-instance warnings + allow_stopping_for_update guidance
  - Region/module/provider version change consequences
- [ ] **E5**: **Per-field expression editors on panels** in `SchemaField.tsx`:
  - "Edit expression" button next to each field opens inline expression builder
  - Uses existing `ConfiguredValue`, `additionalTerraform`, `ResourceReferencePicker`, `VariablePicker`
  - Structured expression builder: reference picker, variable binder, function helper
  - Syncs bidirectionally with form value and raw HCL editor
- [ ] **E6**: **Raw HCL editor remains foundation** — verify bidirectional sync between forms, expression editors, and raw editor

## F. Unsupported Constructs Handling
- [ ] **F1**: Preserve unsupported expressions as read-only with limitation explanation
- [ ] **F2**: Dynamic blocks, conditional expressions, complex functions → read-only + docs link
- [ ] **F3**: Provider-specific constraints → read-only with "Provider validation required" notice

## G. Tests & Coverage
- [ ] **G1**: Create `editable-forms-coverage.test.ts`
  - Assert `editableFields(probe(type)).length > 0` for all 58 types
  - Use `probe()` pattern from `providerForms.test.ts`
- [ ] **G2**: Extend `providerForms.test.ts` for new catalog types
  - Verify all 58 types load without error
  - Verify field paths match catalog
- [ ] **G3**: Full suite pass
  - `pnpm test` → all 35+ tests pass
  - `pnpm check` → zero TypeScript errors