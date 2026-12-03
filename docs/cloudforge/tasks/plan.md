# Plan: Editable Forms Expansion & Non-Technical UI — V1

## Overview
Expand form coverage from 19 → 58 resource types and implement progressive disclosure UI with contextual help. This is the form coverage foundation for the larger Terraform Configuration Workspace vision.

## Component Dependencies
```
cloudlab-core/catalog/types.ts (help metadata)
       │
       ▼
cloudlab-core/catalog/{azure,aws,google}.ts (58 resource defs)
       │
       ▼
canvas/schemaForm.ts (bundled FormSchema per type) ──────► liveSchema.ts (merge logic)
       │                                                      │
       ▼                                                      ▼
formDefinition.ts (editableFields, additionalBlocks) ◄─────┘
       │
       ▼
ResourceFields.tsx + SchemaField.tsx (progressive disclosure UI)
       │
       ▼
fieldLabel.ts, fieldImpact.ts, providerCatalogue.ts (help + safety)
```

## Implementation Order (Dependency-Driven)

### Phase A: Catalog & Types (Foundation)
1. **Add help metadata to `AttrDef`** (`types.ts`)
2. **Expand Azure catalog** (`azure.ts`) — 21 types, ensure all have `description`, `placeholder`, `options`, `required`, `helpUrl`, `tutorialUrl`, `riskGuidance`
3. **Expand AWS catalog** (`aws.ts`) — 20 types, same metadata
4. **Expand GCP catalog** (`google.ts`) — 17 types, same metadata

### Phase B: Bundled Schemas (SchemaForm)
5. **Generate `FormSchema` entries** in `schemaForm.ts` for all 58 types
   - Reuse catalog attributes → `FormAttribute[]`
   - Reuse catalog blocks → `FormBlockType[]`
   - Map catalog `exported` → `SchemaOutput[]`
   - Add `docsUrl`, `exampleHcl`, `coverage` from catalog

### Phase C: Form Logic (Pure Functions)
6. **Update `editableFields()`** (`formDefinition.ts`) to surface all catalog fields
7. **Update `additionalBlocks()`** to include all catalog block definitions
8. **Update `fieldIssue()`** for new field types (tuples, objects, etc.)
9. **Update `fieldLabel.ts`** for new field naming patterns

### Phase D: Live Schema Merge
10. **Verify `liveSchemaAttributes/Blocks()`** merge catalog + live correctly
11. **Add coverage reporting** for new types in `formCoverageGaps()`

### Phase E: UI Components (Progressive Disclosure)
12. **`SchemaField.tsx`** — Add 4-level disclosure rendering:
    - Essential (required fields)
    - Recommended (security/reliability)
    - Advanced (specialist settings)
    - Technical (read-only metadata)
13. **Add contextual help popover** with metadata: description, why it matters, risk guidance, doc link, tutorial link
14. **`ResourceFields.tsx`** — Restructure sections: Essential → Recommended → Advanced → Technical
15. **`fieldImpact.ts`** — Expand consequence guidance beyond replacement/stop
16. **Per-field expression editors on panels** in `SchemaField.tsx`:
    - "Edit expression" button next to each field opens inline expression builder
    - Uses existing `ConfiguredValue`, `additionalTerraform`, `ResourceReferencePicker`, `VariablePicker`
    - Structured expression builder: reference picker, variable binder, function helper
    - Syncs bidirectionally with form value and raw HCL editor
17. **Raw HCL editor remains foundation** — verify bidirectional sync between forms, expression editors, and raw editor

### Phase F: Unsupported Constructs Handling
17. **Preserve unsupported expressions** as read-only with limitation explanation
18. **Dynamic blocks, conditional expressions, complex functions** → read-only with docs link
19. **Provider-specific constraints** → read-only with "Provider validation required" notice

### Phase G: Tests & Coverage
19. **New test file:** `editable-forms-coverage.test.ts` — asserts `editableFields(probe(type)).length > 0` for all 58 types
20. **Extend `providerForms.test.ts`** — verify new catalog types render without error
21. **Run full test suite** — `pnpm test` + `pnpm check`

## Risk Mitigation
| Risk | Mitigation |
|------|------------|
| Catalog metadata incomplete for some types | Start with types that have full docs; stub others with `description: 'Documentation pending'` |
| Live schema merge breaks existing 19 types | Run `providerForms.test.ts` after each catalog addition |
| Progressive disclosure adds UI complexity | Build as CSS-only collapsible sections; no new state |
| Help metadata schema changes | Version the metadata in `types.ts`; backward-compatible defaults |

## Parallelization Opportunities
- **Azure/AWS/GCP catalog expansion** can run in parallel (independent files)
- **SchemaForm generation** can start after each provider catalog is done
- **UI components** can be built against stubbed data while catalog completes

## Verification Checkpoints
| Checkpoint | Command | Must Pass |
|------------|---------|-----------|
| Type check | `pnpm check` | Zero errors |
| Unit tests | `pnpm test` | All existing + new coverage test |
| Coverage assertion | `node --test editable-forms-coverage.test.ts` | 58 types |
| No regression | `pnpm test` (full) | All 35+ existing tests |

## Task List (for `tasks/todo.md`)

### A. Catalog & Types
- [ ] A1: Add help metadata fields to `AttrDef` in `types.ts`
- [ ] A2: Expand Azure catalog (`azure.ts`) — 21 types with full metadata
- [ ] A3: Expand AWS catalog (`aws.ts`) — 20 types with full metadata
- [ ] A4: Expand GCP catalog (`google.ts`) — 17 types with full metadata

### B. Bundled Schemas
- [ ] B1: Generate `FormSchema` for all 58 types in `schemaForm.ts`
- [ ] B2: Add `docsUrl`, `exampleHcl`, `coverage` from catalog

### C. Form Logic
- [ ] C1: Update `editableFields()` to surface all catalog fields
- [ ] C2: Update `additionalBlocks()` for all catalog block defs
- [ ] C3: Update `fieldIssue()` for new field types
- [ ] C4: Update `fieldLabel.ts` for new naming patterns

### D. Live Schema
- [ ] D1: Verify live schema merge for new types
- [ ] D2: Add coverage reporting

### E. UI Components
- [ ] E1: `SchemaField.tsx` 4-level disclosure + help popover
- [ ] E2: `ResourceFields.tsx` section restructure
- [ ] E3: `fieldImpact.ts` expanded consequence guidance
- [ ] E4: **`ConfiguredInTerraform.tsx`** — New guided Terraform configuration component:
  - Hidden in Essential/Recommended
  - Available in Advanced/Technical
  - Uses existing `ConfiguredValue`, `additionalTerraform`, `ResourceReferencePicker`, `VariablePicker`
  - Structured expression builder, reference picker, variable binder — NOT a raw HCL editor

### F. Unsupported Constructs
- [ ] F1: Read-only preservation with limitation explanations
- [ ] F2: Dynamic blocks/conditionals → read-only + docs link

### G. Tests
- [ ] G1: Create `editable-forms-coverage.test.ts`
- [ ] G2: Extend `providerForms.test.ts` for new types
- [ ] G3: Full suite pass: `pnpm test && pnpm check`