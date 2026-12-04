# Spec: Editable Forms Expansion & Non-Technical UI — V1

## Objective
Expand the CloudForge Studio's editable form coverage from 19 to all 58 resource types (21 Azure + 20 AWS + 17 GCP) in the cloudlab-core catalog, and improve the UI/UX for non-technical users with **progressive disclosure**, **contextual help**, and **safety-aware guidance**.

This is **Phase 1: Form Coverage Foundation** of the larger "Terraform Configuration Workspace" vision. It builds the field-level editing layer that feeds into the workspace's resource inspector, variable manager, and module configurator.

**User personas:**
- **Cloud architects/engineers** — need full Terraform control, reference picking, variable binding
- **Non-technical stakeholders** (project managers, security reviewers, compliance) — need to understand what a resource does, why fields matter, and make safe changes without knowing HCL

**Success vision:** Every resource in the architecture shows a guided form with plain-language descriptions, inline help, validation feedback, and smart defaults — while preserving unsupported constructs as read-only with clear explanations.

## Tech Stack
- **Language:** TypeScript (React 19, ES modules)
- **Test runner:** Node.js native `node --test`
- **Build:** esbuild via `build.ts`
- **Type checking:** `tsc --noEmit`
- **Schema source:** `cloudlab-core/catalog/*.ts` (Azure: 21, AWS: 20, GCP: 17 = 58 total)

## Commands
```
Build:       cd extensions/cloudforge/studio && pnpm run build
Test:        cd extensions/cloudforge/studio && pnpm run test
Type check:  cd extensions/cloudforge/studio && pnpm run check
Dev:         cd extensions/cloudforge/studio && pnpm run dev
```

## Project Structure
```
extensions/cloudforge/studio/
  src/
    canvas/
      schemaForm.ts          # Bundled FormSchema definitions (19→58 types)
    cloudlab-core/catalog/
      index.ts               # getDef(), registerFormAttributes()
      azure.ts               # 21 Azure resource definitions
      aws.ts                 # 20 AWS resource definitions
      google.ts              # 17 GCP resource definitions
      types.ts               # ResourceDef, AttrDef interfaces (add help metadata fields)
    formDefinition.ts        # editableFields(), additionalBlocks(), fieldIssue()
    liveSchema.ts            # liveSchemaAttributes(), liveSchemaBlocks()
    ResourceFields.tsx       # Main form rendering with progressive disclosure
    SchemaField.tsx          # Individual field rendering with contextual help
    fieldLabel.ts            # Human-readable field labels
    fieldImpact.ts           # Replacement/stop warnings + consequence guidance
    providerCatalogue.ts     # Live schema registration
  test/
    providerForms.test.ts    # Form coverage tests
    editable-forms-coverage.test.ts  # NEW: asserts 58 types covered
```

## Code Style
```typescript
// Pattern: Pure functions first, React components at the edge
export function editableFields(resource: Resource, liveSchemas?: LiveSchemaMap): AttrDef[] {
  // Pure, testable in Node without React
}

// Component: thin wrapper calling pure functions
export function ResourceFields({ resource, ... }) {
  const properties = editableFields(resource, liveSchemas);
  // ...
}
```

**Conventions:**
- Pure logic in `*.ts`, UI in `*.tsx`
- Zero `vscode` imports in pure modules
- `readonly` arrays, explicit generics
- Tests in `*.test.ts` alongside source
- **Raw Terraform editor remains the foundation** — Forms and expression editors are ADDITIONAL panel options that sync bidirectionally with the raw editor. Every field edited in forms/expression editors updates the underlying HCL; every HCL change in the raw editor refreshes the forms.

## Testing Strategy
| Level | Scope | Target |
|-------|-------|--------|
| Unit | Pure functions (`editableFields`, `fieldIssue`, `additionalBlocks`) | `providerForms.test.ts` |
| Integration | Form rendering + live schema merging | `providerForms.test.ts` |
| Coverage | Every catalog resource has form fields | New test: `editable-forms-coverage.test.ts` |

**Coverage requirement:** Every resource type in `cloudlab-core/catalog/{azure,aws,google}.ts` must have at least one editable field in `editableFields()` output.

## Boundaries
- **Always:** Run `pnpm test` and `pnpm check` before commit; add tests for new resource types
- **Ask first:** Adding new provider catalogs; changing `ResourceDef`/`AttrDef` interface; modifying help metadata schema
- **Never:** Remove bundled schema definitions; break backward compatibility; commit untested resource types; expose raw HCL editing; silently simplify unsupported constructs

## Success Criteria
1. **Form coverage:** `editableFields(probe(type))` returns ≥1 field for all 58 resource types in catalog
2. **No regression:** All existing 19 bundled schemas still work identically
3. **Test passes:** New `editable-forms-coverage.test.ts` asserts coverage for all 58 types
4. **Progressive disclosure (4 levels):**
   - **Essential** — Required fields shown first with inline validation
   - **Recommended** — Security/reliability options shown next
   - **Advanced** — Specialist settings, nested blocks, less frequent options
   - **Technical** — Read-only Terraform relationships, expressions, metadata
5. **Contextual help metadata** on every field: description, required/optional badge, placeholder, "Why this matters", consequence warning, doc link, tutorial link
6. **Safety-aware guidance:** Replacement/stop warnings + infrastructure consequence explanations via `fieldImpact.ts`
7. **Unsupported constructs preserved** as read-only with limitation explanations
8. **Bidirectional sync:** Forms, expression editors, and raw HCL editor stay in sync — editing any surface updates the others
9. **Expression editors on panels:** Per-field expression builder (references, variables, functions) alongside form inputs; augments (not replaces) raw editor

## Out of Scope (Deferred to Vision's Later Phases)
- **Variable management center + environment profiles** (Phase 2: Variable Workspace)
- **Module inspection/configuration workspace** (Phase 3: Module Workspace)
- **Read-only state explorer** (Phase 4: State Explorer)
- **Outputs dashboard** (Phase 4: State Explorer)
- **Human-readable change review** (Phase 5: Change Review)
- **Cross-resource validation** (e.g., subnet CIDR must fit in VNet — needs graph analysis)
- **AI-assisted field suggestions** (Copilot integration)
- **Bulk edit mode** (Edit same field across multiple resources)
- **Custom field templates** (User-defined field groups per organization)

## Open Questions
1. **Help text source:** Catalog `AttrDef.description` + curated CloudForge overrides (lean: catalog + overrides). Tutorial URLs from provider docs where available.
2. **Placeholder strategy:** Use catalog `default` as placeholder; add `placeholder` field to `AttrDef` for curated hints.
3. **Validation strictness:** Errors for invalid formats; warnings for "unusual but valid" (non-standard regions, deprecated options).
4. **Resource group scoping:** Help text references containing resource group by name where inheritance applies.
5. **Technical identifier mapping:** How to link `AttrDef.name` → Terraform argument name for doc URLs (convention: same).

## Alignment with Larger Vision
This spec delivers the **field-level editing layer** required by:
- **Resource Inspector** (Vision §2.4) — structured property editing
- **Visual Config Explorer** (Vision §2.3) — configuration summaries per file
- **Variable Management** (Vision §2.7) — field-level variable binding
- **Module Config Workspace** (Vision §2.11) — module input forms
- **Change Review** (Vision §2.15) — human-readable diffs from field changes

---

## 🐛 Bug Log (Discovered During Audit)

### Azure Catalog (`azure.ts`) — 11/21 Resources Present

| Bug ID | Severity | Resource | Issue | Fix |
|--------|----------|----------|-------|-----|
| BUG-001 | Critical | `azurerm_linux_virtual_machine` | Missing `managed_disk_id` in `os_disk` block to reference `azurerm_managed_disk` | Add `managed_disk_id` field with `refTypes: ["azurerm_managed_disk"]` in `os_disk` block children |
| BUG-002 | Critical | `azurerm_linux_virtual_machine` | Missing `managed_disk_id` in `data_disk` block to reference `azurerm_managed_disk` | Add `managed_disk_id` field with `refTypes: ["azurerm_managed_disk"]` in `data_disk` block children |
| BUG-003 | Critical | Missing Resource | `azurerm_managed_disk` resource completely missing | Add new resource definition with `source_snapshot_id`, `source_image_id`, `disk_encryption_set_id` refs |
| BUG-004 | Critical | Missing Resource | `azurerm_snapshot` resource missing | Add resource with `source_resource_id` ref to `azurerm_managed_disk`/`azurerm_linux_virtual_machine` |
| BUG-005 | Critical | Missing Resource | `azurerm_image` resource missing | Add resource with `source_virtual_machine_id` ref to VMs |
| BUG-006 | Critical | Missing Resource | `azurerm_disk_encryption_set` resource missing | Add resource with `disk_encryption_set_id` ref from managed disk |
| BUG-007 | High | `azurerm_linux_virtual_machine` | Missing `data_disk` block definition (only `os_disk` present) | Add `data_disk` block with `managed_disk_id`, `caching`, `storage_account_type` |
| BUG-008 | High | `azurerm_linux_virtual_machine` | Missing `os_disk` fields: `disk_size_gb`, `write_accelerator_enabled`, `diff_delete_option` | Add missing fields per provider schema |
| BUG-009 | Medium | Multiple resources | Missing new metadata fields (`helpUrl`, `tutorialUrl`, `riskGuidance`, `provider`, `versionApplicability`, `sensitivity`, `sourceProvenance`, `verificationDate`) on all attributes | Add 9 new metadata fields per A1 spec |
| BUG-010 | Medium | `azurerm_network_interface` | `ip_configuration` block missing `primary`, `private_ip_address_version`, `application_gateway_backend_address_pool_ids`, `application_security_group_ids` | Add missing fields per provider schema |
| BUG-011 | Medium | `azurerm_kubernetes_cluster` | `default_node_pool` missing `os_disk_size_gb`, `os_disk_type`, `ultra_ssd_enabled`, `enable_auto_scaling`, `min_count`, `max_count` | Add missing fields per provider schema |
| BUG-012 | Medium | `azurerm_storage_account` | Missing `network_rules`, `encryption`, `blob_properties`, `queue_properties`, `file_properties`, `table_properties` blocks | Add missing blocks per provider schema |
| BUG-013 | Low | All resources | Missing `helpUrl`, `tutorialUrl`, `riskGuidance`, `versionApplicability`, `sensitivity`, `sourceProvenance`, `verificationDate` on attributes | Add per A1 spec |

### Missing Azure Resources (Need 10+ More for 21 Total)

| Resource | Type | Category | Dependencies |
|----------|------|----------|--------------|
| `azurerm_managed_disk` | Resource | Storage | `azurerm_snapshot`, `azurerm_image`, `azurerm_disk_encryption_set` |
| `azurerm_snapshot` | Resource | Storage | `azurerm_managed_disk`, `azurerm_linux_virtual_machine` |
| `azurerm_image` | Resource | Storage | `azurerm_linux_virtual_machine`, `azurerm_windows_virtual_machine` |
| `azurerm_disk_encryption_set` | Resource | Security | `azurerm_managed_disk` |
| `azurerm_windows_virtual_machine` | Resource | Compute | `azurerm_network_interface`, `azurerm_managed_disk` |
| `azurerm_linux_virtual_machine_scale_set` | Resource | Compute | `azurerm_managed_disk`, `azurerm_network_interface` |
| `azurerm_availability_set` | Resource | Compute | None |
| `azurerm_lb` | Resource | Networking | `azurerm_subnet`, `azurerm_public_ip` |
| `azurerm_application_gateway` | Resource | Networking | `azurerm_subnet`, `azurerm_public_ip` |
| `azurerm_private_endpoint` | Resource | Networking | `azurerm_subnet`, `azurerm_private_link_service` |
| `azurerm_route_table` | Resource | Networking | `azurerm_subnet` |
| `azurerm_bastion_host` | Resource | Networking | `azurerm_subnet`, `azurerm_public_ip` |
| `azurerm_virtual_network_gateway` | Resource | Networking | `azurerm_subnet`, `azurerm_public_ip` |
| `azurerm_dns_zone` | Resource | Networking | `azurerm_resource_group` |
| `azurerm_private_link_service` | Resource | Networking | `azurerm_subnet` |

---

## 📝 Updated Todo.md

The todo.md has been updated to reflect completed A1 and the new bugs discovered.