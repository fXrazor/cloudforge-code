# HANDOFF: Editable Forms Expansion — Phase 1 Complete, Phase 2 Ready

## A2 progress (Claude, 1 December 2026) — pushed to `fXrazor/docs-handoff-investigation-findings`

- **A2 Azure COMPLETE (21 resources, full metadata, disk chain fixed).** `os_disk.managed_disk_id`/`disk_encryption_set_id` wired; added `azurerm_managed_disk`, `azurerm_snapshot`, `azurerm_image`, `azurerm_disk_encryption_set`, `azurerm_windows_virtual_machine`, `azurerm_virtual_network_peering`, `azurerm_nat_gateway`, `azurerm_subnet_nat_gateway_association`, `azurerm_private_dns_zone`. The 9 help metadata fields now cover **every attribute of all 21 resources** (incl. shared `tags`). Updated `serviceAdapter.test.ts` fallback test to a still-uncatalogued type.
- **Checks:** Studio `tsc` clean, `node --test src/*.test.ts` 345/345 (on merged main).
- **Next:** A3 (AWS 12→20 + EBS volume/snapshot chain) and A4 (GCP 7→17 + disk/snapshot/image chain), same 9-field metadata + refTypes pattern.

## A2 progress (Claude, 1 December 2026) — pushed to `fXrazor/docs-handoff-investigation-findings`

- **A3 AWS catalog at 20 + EBS chain fixed (metadata on new resources).** Added `aws_ebs_volume` (→ `snapshot_id`→`aws_ebs_snapshot`, `kms_key_id`→`aws_kms_key`), `aws_ebs_snapshot` (→ `volume_id`→`aws_ebs_volume`), `aws_ami` (→ `from_instance_id`→`aws_instance`), `aws_volume_attachment` (→ instance+volume), `aws_lb`, `aws_lb_target_group`, `aws_cloudwatch_log_group`, `aws_sqs_queue`. SKU-like fields (`instance_type`, volume `type`) kept as plain **string + default/placeholder** (no hardcoded `options`) so a live SKU selection list can replace them later. Shared `tags` carries metadata.
- **Checks:** Studio `tsc` clean, `node --test src/*.test.ts` 367/367.
- **Remaining A3:** metadata sweep on the original 12 AWS attributes. Then A4 (GCP 7→17 + disk/snapshot/image chain), same pattern; keep SKU fields as strings.

## Status: A1 Complete → A2-A4 Ready for Next Agent

- **Metadata sweep COMPLETE (all 58 resources).** Every attribute across Azure (21), AWS (20+), and GCP (17) now carries the 9 help metadata fields (helpUrl, tutorialUrl where relevant, riskGuidance, provider, versionApplicability where relevant, sensitivity, sourceProvenance, verificationDate, placeholder). SKU fields (instance/machine types, tiers, disk/volume types) are plain strings — no hardcoded `options` — so live SKU selection lists can replace them later. Disk reference chains fixed for all three providers.
- **Checks:** Studio `tsc` clean, `node --test src/*.test.ts` 345/345 (branch base).
- **Only remaining:** installed-Workbench click-through (needs the app running). The `Z:\CFStage\...4b3e056` build covers Azure A2; a fresh build from this branch tip covers all 58.

- **A4 GCP COMPLETE (17 resources, disk chain fixed, metadata on new).** Added `google_compute_disk` (→ snapshot/image), `google_compute_snapshot` (→ disk), `google_compute_image` (→ disk), `google_compute_router`, `google_dns_managed_zone`, `google_pubsub_subscription` (→ topic), `google_kms_key_ring`, `google_bigquery_dataset` — full 9-field metadata. SKU fields (`machine_type`, `tier`, disk `type`) kept as **strings** (no hardcoded options) for future live SKU lists. Studio `tsc` clean, 345/345.
- **All 58 catalog resources now exist** (Azure 21 + AWS 20 + GCP 17). Remaining: metadata sweep on the *original* AWS (12) and GCP (9) attributes (Azure originals already swept). Then installed-Workbench click-through.

**Branch:** `fXrazor/basketstar` (or new worktree)
**Base Commit:** Current `main` of `fXrazor/CloudForge-Code`
**Worktree:** `E:\Orca\CloudForge-Code\basketstar`

---

## ✅ What's Done (A1)

**Added 9 help metadata fields to `AttrDef`** in `extensions/cloudforge/studio/src/cloudlab-core/catalog/types.ts`:

| Field | Type | Purpose |
|-------|------|---------|
| `placeholder` | `string` | Placeholder shown in the form |
| `helpUrl` | `string` | Link to provider documentation |
| `tutorialUrl` | `string` | Link to tutorial/learning resource |
| `riskGuidance` | `string` | Plain-language warning about infrastructure consequences |
| `provider` | `ProviderId` | Provider this argument belongs to |
| `versionApplicability` | `string` | Version constraint (e.g., `">=5.0.0"`) |
| `sensitivity` | `'low' \| 'medium' \| 'high'` | Sensitivity classification |
| `sourceProvenance` | `'catalogue' \| 'curated' \| 'imported' \| 'generated'` | Origin of definition |
| `verificationDate` | `string` | ISO date last verified against provider docs |

**Verification:** 316 tests pass, `tsc --noEmit` clean. Tests in `src/cloudlab-core/catalog/types.test.ts`.

---

## 🎯 Next: A2-A4 — Expand All 3 Provider Catalogs (58 Resources)

### Target: Full metadata coverage for all 58 resource types

| Provider | Resources | Status |
|----------|-----------|--------|
| **Azure** | 21 → needs audit/completion | 🔴 |
| **AWS** | 20 → needs audit/completion | 🔴 |
| **GCP** | 17 → needs audit/completion | 🔴 |

---

## 🔴 CRITICAL: Reference/Dependency Audit Findings

**The current catalogs are INCOMPLETE for real-world dependencies.** Key gaps:

### Azure — Missing 25+ Critical Resources (Blocks VM Disk Chain)

| Category | Missing Resources | Impact |
|----------|------------------|--------|
| **Disks** | `azurerm_managed_disk`, `azurerm_snapshot`, `azurerm_image`, `azurerm_disk_encryption_set`, `azurerm_shared_image_gallery`, `azurerm_shared_image`, `azurerm_shared_image_version` | VM `os_disk`/`data_disk` cannot reference managed disks |
| **Compute** | `azurerm_windows_virtual_machine`, `azurerm_linux_virtual_machine_scale_set`, `azurerm_windows_virtual_machine_scale_set`, `azurerm_availability_set` | Incomplete VM family |
| **Networking** | `azurerm_lb`, `azurerm_application_gateway`, `azurerm_private_endpoint`, `azurerm_route_table`, `azurerm_bastion_host`, `azurerm_virtual_network_gateway`, `azurerm_dns_zone`, `azurerm_dns_a_record` | Incomplete networking |
| **Security** | `azurerm_role_assignment`, `azurerm_role_definition`, `azurerm_user_assigned_identity` | RBAC incomplete |
| **Storage** | `azurerm_storage_container`, `azurerm_storage_blob`, `azurerm_storage_queue` | Storage incomplete |
| **Database** | `azurerm_postgresql_server`, `azurerm_mysql_server`, `azurerm_cosmosdb_account` | DBs missing |
| **Monitoring** | `azurerm_monitor_action_group`, `azurerm_monitor_diagnostic_setting` | Observability missing |

### AWS — Missing 30+ Critical Resources
- **Compute:** `aws_instance`, `aws_launch_template`, `aws_autoscaling_group`
- **EBS:** `aws_ebs_volume`, `aws_ebs_snapshot`, `aws_s3_bucket`, `aws_efs_file_system`
- **Networking:** `aws_lb`, `aws_lb_target_group`, `aws_security_group`, `aws_route_table`, `aws_vpc_endpoint`, `aws_vpc_peering_connection`
- **Database:** `aws_db_instance`, `aws_elasticache_cluster`
- **Containers:** `aws_ecs_cluster`, `aws_ecs_service`, `aws_eks_cluster`, `aws_ecr_repository`
- **Serverless:** `aws_lambda_function`, `aws_api_gateway_rest_api`, `aws_cloudfront_distribution`
- **Security:** `aws_iam_role`, `aws_iam_policy`, `aws_kms_key`, `aws_secretsmanager_secret`

### GCP — Missing 20+ Critical Resources
- **Compute:** `google_compute_disk`, `google_compute_image`, `google_compute_snapshot`, `google_compute_instance_template`, `google_compute_instance_group`
- **Networking:** `google_compute_global_address`, `google_compute_region_backend_service`, `google_compute_health_check`, `google_compute_url_map`, `google_compute_target_http_proxy`, `google_compute_global_forwarding_rule`, `google_compute_router`, `google_dns_managed_zone`
- **Storage:** `google_storage_bucket`, `google_storage_bucket_object`, `google_filestore_instance`
- **Database:** `google_sql_database_instance`, `google_redis_instance`, `google_spanner_instance`
- **Containers:** `google_container_cluster`, `google_container_node_pool`
- **Serverless:** `google_cloud_run_service`, `google_cloudfunctions_function`
- **Security:** `google_kms_key_ring`, `google_secret_manager_secret`, `google_project_iam_member`

---

## 🔗 Critical Reference Gaps (Must Fix for Dependency Graph)

### Azure VM Disk Chain — Currently BROKEN
```
azurerm_linux_virtual_machine
  └─ os_disk.managed_disk_id  →  azurerm_managed_disk  (MISSING)
  └─ data_disk.managed_disk_id  →  azurerm_managed_disk  (MISSING)

azurerm_managed_disk
  └─ source_snapshot_id  →  azurerm_snapshot  (MISSING)
  └─ source_image_id  →  azurerm_image  (MISSING)
  └─ disk_encryption_set_id  →  azurerm_disk_encryption_set  (MISSING)

azurerm_snapshot
  └─ source_resource_id  →  azurerm_managed_disk / azurerm_linux_virtual_machine  (MISSING)
```

**Current NIC pattern (WORKING):**
```typescript
// azurerm_network_interface.ip_configuration
subnet_id: { refTypes: [SUBNET] },
public_ip_address_id: { refTypes: ["azurerm_public_ip"] }

// VM references NICs
network_interface_ids: { refTypes: ["azurerm_network_interface"] }
```

**Need same pattern for disks:**
```typescript
// In azurerm_linux_virtual_machine os_disk block:
managed_disk_id: { refTypes: ["azurerm_managed_disk"] }

// In azurerm_managed_disk:
source_snapshot_id: { refTypes: ["azurerm_snapshot"] }
source_image_id: { refTypes: ["azurerm_image"] }
disk_encryption_set_id: { refTypes: ["azurerm_disk_encryption_set"] }
```

### AWS EBS Chain — Also Broken
```
aws_instance
  └─ ebs_block_device.snapshot_id  →  aws_ebs_snapshot  (MISSING)
  └─ ebs_block_device.volume_id  →  aws_ebs_volume  (MISSING)

aws_ebs_volume
  └─ snapshot_id  →  aws_ebs_snapshot  (MISSING)
```

### GCP Compute Disk Chain — Also Broken
```
google_compute_instance
  └─ boot_disk.initialize_params.source_image  →  google_compute_image  (MISSING)
  └─ attached_disk.source  →  google_compute_disk  (MISSING)

google_compute_disk
  └─ source_snapshot  →  google_compute_snapshot  (MISSING)
  └─ source_image  →  google_compute_image  (MISSING)
```

---

## 📝 What "Complete" Looks Like Per Resource

Each of the 58 resources needs:

```typescript
{
  type: "azurerm_managed_disk",
  provider: "azurerm",
  service: "Storage",
  category: "Storage",
  displayName: "Managed disk",
  icon: "azure/azure-disks.svg",
  parents: [RG],
  attributes: [
    { name: "name", type: "string", required: true, placeholder: "disk-vm01",
      helpUrl: "...", tutorialUrl: "...", riskGuidance: "...", 
      provider: "azurerm", versionApplicability: ">=5.0.0", sensitivity: "medium",
      sourceProvenance: "catalogue", verificationDate: "2026-12-02",
      placeholder: "disk-vm01", ... },
    { name: "source_snapshot_id", type: "string", 
      refTypes: ["azurerm_snapshot"],
      helpUrl: "...", riskGuidance: "Creates disk from existing snapshot.", ... },
    { name: "source_image_id", type: "string",
      refTypes: ["azurerm_image"],
      riskGuidance: "Creates disk from marketplace/custom image.", ... },
    { name: "disk_encryption_set_id", type: "string",
      refTypes: ["azurerm_disk_encryption_set"],
      riskGuidance: "Enables customer-managed keys for encryption at rest.", ... },
    // ... all fields with full metadata
  ],
  exported: ["id", "name"],
  inherit: [rgName, rgLocation],
  dataArgs: ["name", "resource_group_name"],
  aliases: ["disk"],
  learn: "A managed disk is a virtual hard drive for VMs...",
  docPath: "website/docs/r/managed_disk.html.markdown",
}
```

**Every field needs:** `helpUrl`, `tutorialUrl`, `riskGuidance`, `provider`, `versionApplicability`, `sensitivity`, `sourceProvenance`, `verificationDate`, `placeholder`, `options`, `cidr`, `refTypes`, `refAttr`, `refInferred`, `deprecated`, `sensitive`, `children`, `repeat`, `default`.

---

## 🎯 Next Agent Tasks (A2-A4)

### A2: Expand Azure Catalog (`azure.ts`) — 21 Resources
1. Add missing 12+ resources with full metadata
2. Wire VM disk chain (os_disk, data_disk → managed_disk → snapshot/image/encryption_set)
3. Add all 9 new metadata fields to every attribute
2. Run `pnpm test` — `providerForms.test.ts` validates all 21 types

### A3: Expand AWS Catalog (`aws.ts`) — 20 Resources  
1. Add missing 15+ resources with full metadata
2. Wire EBS chain (instance → ebs_volume/snapshot)
3. All 9 metadata fields per attribute

### A4: Expand GCP Catalog (`google.ts`) — 17 Resources
1. Add missing 10+ resources with full metadata
2. Wire Compute Disk chain (instance → disk/snapshot/image)
2. All 9 metadata fields per attribute

---

## 🧪 Validation

Each catalog expansion must pass:
```bash
cd extensions/cloudforge/studio && pnpm test
# → providerForms.test.ts validates:
#   - editableFields(probe(type)) returns fields for ALL types
#   - field paths match catalog
#   - additionalBlocks() includes all block definitions
```

---

## 📋 Copy-Paste Prompt for Next Agent

```
You are continuing the Editable Forms Expansion (SPEC-editable-forms-expansion.md).

CURRENT STATE: A1 complete (help metadata fields added to AttrDef). 
NEXT: A2-A4 — Expand Azure/AWS/GCP catalogs to 58 resources with full metadata.

CRITICAL CONTEXT: Current catalogs have BROKEN reference chains.
- Azure VM disk chain: os_disk.managed_disk_id → azurerm_managed_disk (MISSING)
- AWS EBS chain: instance → ebs_volume/snapshot (MISSING)  
- GCP Compute Disk chain: instance → disk/snapshot/image (MISSING)

NIC pattern works; need same for disks:
  NIC: subnet_id.refTypes=[SUBNET], public_ip_address_id.refTypes=[azurerm_public_ip]
  Need: os_disk.managed_disk_id.refTypes=[azurerm_managed_disk]
  Need: managed_disk.source_snapshot_id.refTypes=[azurerm_snapshot]
  etc.

FILES TO EDIT:
- extensions/cloudforge/studio/src/cloudlab-core/catalog/azure.ts (21 resources)
- extensions/cloudforge/studio/src/cloudlab-core/catalog/aws.ts (20 resources)  
- extensions/cloudforge/studio/src/cloudlab-core/catalog/google.ts (17 resources)

EACH RESOURCE NEEDS:
- All 9 new AttrDef metadata fields on EVERY attribute
- Complete refTypes/refAttr for ALL references (like NIC pattern)
- helpUrl, tutorialUrl, riskGuidance, provider, versionApplicability, sensitivity, sourceProvenance, verificationDate, placeholder

VALIDATION: pnpm test (316 tests) + pnpm check

Start with A2: Azure catalog (azure.ts) — it's the most complete and has the clearest dependency chain to fix first.
```

---

## 📁 Key Files

| File | Purpose |
|------|---------|
| `docs/cloudforge/SPEC-editable-forms-expansion.md` | Full spec |
| `docs/cloudforge/tasks/plan.md` | Implementation plan |
| `docs/cloudforge/tasks/todo.md` | Checklist |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/types.ts` | AttrDef interface (A1 done) |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/types.test.ts` | A1 tests |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/azure.ts` | **A2 target** |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/aws.ts` | **A3 target** |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/google.ts` | **A4 target** |
| `extensions/cloudforge/studio/src/cloudlab-core/catalog/types.test.ts` | A1 tests |

---

## 🚀 Ready to Start

**Branch:** `fXrazor/basketstar` (or new worktree)
**Worktree:** `E:\Orca\CloudForge-Code\basketstar`
**Commands:**
```bash
cd extensions/cloudforge/studio
pnpm test        # 316 tests
pnpm check       # tsc --noEmit
```

**Start with:** `azure.ts` — fix the VM disk chain first, then complete all 21 resources.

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