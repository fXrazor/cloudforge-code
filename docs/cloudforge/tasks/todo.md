# Task List: Editable Forms Expansion & Non-Technical UI — V1

> **Reconciled 4 December 2026 (Q19).** This is a historical V1 planning checklist; the checkboxes below are **not** a current status signal. Shipped work includes: A1–A4 catalogue/metadata (merged via `d77b2ab4e9f`), E1/E3 progressive 4-tier disclosure (`74092e1d46c`), E2 contextual help with risk guidance + validated doc/tutorial links (`217c447c155`), E4 nested-field impact by exact path (`9f060167354`). The authoritative open queue is [outstanding-work.md](../outstanding-work.md); do not reopen shipped items as new work. Preserved for evidence.

## A. Catalog & Types (Foundation)
- [x] **A1**: Add help metadata fields to `AttrDef` in `cloudlab-core/catalog/types.ts`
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

## H. Bug Fixes (Discovered During Audit)
- [ ] **BUG-001**: Critical - `azurerm_linux_virtual_machine` missing `managed_disk_id` in `os_disk` block
- [ ] **BUG-002**: Critical - `azurerm_linux_virtual_machine` missing `managed_disk_id` in `data_disk` block
- [ ] **BUG-003**: Critical - Missing `azurerm_managed_disk` resource
- [ ] **BUG-004**: Critical - Missing `azurerm_snapshot` resource
- [ ] **BUG-004**: Critical - Missing `azurerm_image` resource
- [ ] **BUG-006**: Critical - Missing `azurerm_disk_encryption_set` resource
- [ ] **BUG-007**: High - `azurerm_linux_virtual_machine` missing `data_disk` block
- [ ] **BUG-008**: High - `azurerm_linux_virtual_machine` missing `os_disk` fields
- [ ] **BUG-009**: Medium - Missing new metadata fields on all attributes
- [ ] **BUG-010**: Medium - `azurerm_network_interface` missing fields in `ip_configuration`
- [ ] **BUG-011**: Medium - `azurerm_kubernetes_cluster` missing `default_node_pool` fields
- [ ] **BUG-012**: Medium - `azurerm_storage_account` missing blocks
- [ ] **BUG-013**: Low - Missing new metadata fields on all attributes
- [ ] **BUG-014**: Critical - Missing `azurerm_managed_disk` resource
- [ ] **BUG-015**: Critical - Missing `azurerm_snapshot` resource
- [ ] **BUG-016**: Critical - Missing `azurerm_image` resource
- [ ] **BUG-017**: Critical - Missing `azurerm_disk_encryption_set` resource
- [ ] **BUG-018**: Critical - Missing `azurerm_windows_virtual_machine` resource
- [ ] **BUG-019**: Critical - Missing `azurerm_linux_virtual_machine_scale_set` resource
- [ ] **BUG-019**: Critical - Missing `azurerm_availability_set` resource
- [ ] **BUG-020**: Critical - Missing `azurerm_lb` resource
- [ ] **BUG-021**: Critical - Missing `azurerm_application_gateway` resource
- [ ] **BUG-022**: Critical - Missing `azurerm_private_endpoint` resource
- [ ] **BUG-023**: Critical - Missing `azurerm_route_table` resource
- [ ] **BUG-024**: Critical - Missing `azurerm_bastion_host` resource
- [ ] **BUG-025**: Critical - Missing `azurerm_virtual_network_gateway` resource
- [ ] **BUG-026**: Critical - Missing `azurerm_dns_zone` resource
- [ ] **BUG-027**: Critical - Missing `azurerm_private_link_service` resource