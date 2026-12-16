# Implementation Plan: Deployment Targets & Local State Safety

**Integration Owner:** Current session (cross-repo coordination)  
**Desktop Worktree:** `C:/Users/dalep/.codex/worktrees/d3f9/CloudForge-Code` (`codex/build-20261213`, baseline `00d8ed45c1f7`)  
**Backend Worktree:** `C:/Users/dalep/.codex/worktrees/inputs-d3f9/CloudForge-Backend` (`codex/build-20261213`, baseline `c685007`)  
**Approved Specifications (14 December 2026):**
- [Capability Map](../spec/capability-map.md#deployment-targets-and-state-safety)
- Module 1: [SPEC-deployment-targets.md](../spec/SPEC-deployment-targets.md)
- Module 2: [SPEC-deployment-state-safety.md](../spec/SPEC-deployment-state-safety.md)
- Audit baseline: [deployment-scope-audit.md](../docs/cloudforge/deployment-scope-audit.md)

**Preserved Artifacts:** Existing unrelated Desktop `tasks/*` files and Backend Stage 13 `tasks/plan.md` remain untouched. Shared orchestration (Stage 13) and architecture batches are deferred.

---

## Architecture & Component Dependencies

```
[Module 1: Deployment Targets]
  1A. Backend Target Graph & Unified Input/Alias Review
      (service/src/deployment_targets.rs, inputs.rs, cloud_connections.rs)
         │
         ▼
  1B. Backend Scoped Identity Verification & Engine Plan Reconciliation
      (service/src/credentials.rs, deploy.rs, main.rs)
         │
         ▼
  1C. Desktop Unified varFile Selection, Review UI & Native Confirmation
      (extension.ts, sidePanel/model.ts, deploy/*, DeployPanel.tsx, cloudForgeServiceChannel.ts)
         │
         ▼
[Module 2: Deployment State Safety]
  2A. Backend Local State & Workspace Resolver + Physical Identity
      (service/src/state_safety.rs, state_summary.rs, deploy.rs)
         │
         ▼
  2B. Cross-Process State Guard (LockFileEx) & Durable Ownership Store
      (service/src/state_safety.rs, deploy.rs)
         │
         ▼
  2C. Full Immutable Approval Binding, Revalidation & Fake-Worker Failure Tests
      (service/src/deploy.rs, main.rs, cloudForgeServiceChannel.ts, deploy/*)
         │
         ▼
[Protocol, Fixtures & Cross-Engine Verification]
  - Additive Protocol v1 docs + Stage 15 / studioInput fixtures (check-fixtures.mjs)
  - Disposable Terraform & OpenTofu plan comparisons + two-process lock tests
  - Fresh evidence recorded in both HANDOFF.md files
```

---

## Implementation Order

### Phase 1 — Module 1: Verify Effective Deployment Targets (`SPEC-deployment-targets.md`)

1. **Task 1.1 — Red-First Regression Suite (Backend + Desktop):**
   - Reproduce the audit's generated `azurerm.west` alias bug (`west_subscription_id` reported missing, competing `west.tfvars` clearing the warning, `dr-east`/`dr_east` collision, alias-only root triggering default check, expired unused alias blocking plan).
2. **Task 1.2 — Effective Provider Configuration & Source Derivation (`service/src/deployment_targets.rs`):**
   - Parse granted root `.tf`/`.tf.json`/`.tofu`/`.tofu.json`, local child modules (guarded), `required_providers`, `provider` blocks + aliases, `resource`/`data`/`module` blocks (incl. `providers = { ... }` maps), and relevant prior local state (for state-only deletions/replacements/orphans).
   - Classify each used configuration as `inheritedDefault`, `explicitAlias`, or `impliedEmptyDefault` with source file/line attribution.
   - Classify overall root status as `verified`, `localOnly` (proven built-in/local only), or `unresolved` (missing link, inaccessible module, unresolvable expression, ambiguous default, incomplete graph, link error). Never classify unverified roots as `localOnly`.
3. **Task 1.3 — Unified Input & Linked-Alias Review (`service/src/inputs.rs`, `cloud_connections.rs`):**
   - Integrate linked alias variable bindings into `studioInput` (`action: "inventory"`) and `inputs::summarize` using engine precedence (`default` → `TF_VAR` → `terraform.tfvars` → `terraform.tfvars.json` → `*.auto.tfvars(.json)` → selected `-var-file=`).
   - Treat validated linked alias bindings as satisfying required alias variables (`west_subscription_id`).
   - Reject competing assignments to managed identity variables (auto-loaded `.tfvars`, selected `varFile`, protected input, non-null conflicting default), normalized name collisions (`dr-east` vs `dr_east`), Windows case collisions, and unexpected credential sources — naming both sources without echoing values. Treat `default = null` alone as non-competing.
   - Require literal/ordinary target overrides (subscription/tenant/profile/account/project/region) to agree with a verified authorized binding or block.
   - Fold linked binding/alias versions and effective target digest into `reviewRevision`.
4. **Task 1.4 — Scoped Identity Verification & Plan Reconciliation (`service/src/credentials.rs`, `deploy.rs`, `main.rs`):**
   - Update `credentials::cloud_job` to check and inject **only** the architecture's effective used `(provider, Option<alias>)` bindings — an alias-only root succeeds without signing into an unused default, and an expired unused alias has zero effect.
   - Verify immutable identity evidence per used binding (Azure cloud/tenant/subscription-or-directory/principal; AWS partition/account/effective role/region; Google scope/project/principal-with-impersonation/region-or-zone) and compute an opaque `identityDigest` (never relying on masked display labels).
   - Reconcile `show -json` plan output (provider configurations, locations, global/overridden locations, resource/data/state-only ops) against verified targets before issuing `status: "ready"`. Recheck exact identities before `startDeployment`.
5. **Task 1.5 — Desktop Unified Input Selection, Review UI & Native Confirmation:**
   - Hoist per-architecture reviewed `varFile` selection into `extensions/cloudforge/src/extension.ts` so Studio Deploy/Destroy, Deployment Center Plan/Replan/Destroy, Deployment Studio, and Command Palette commands all use the same reviewed file (standalone command without prior selection displays automatic sources and requires review; changing selection invalidates review and drops late discovery responses).
   - Remove silent `slice(0, 8)` target truncation in `extensions/cloudforge/src/deploy/deployment.ts`.
   - Render compact, expandable provider-configuration rows in existing Deployment Center (`deploymentCenterModel.ts` / `deploymentCenterHtml.ts`), Studio `DeployPanel.tsx`, and Electron-main native confirmation (`cloudForgeServiceChannel.ts`): alias, masked account + directory/role, resolved locations, operation counts, workspace, chosen file, and blockers; explicitly label `Verified`, `Local-only`, and `Unresolved` in text; add keyboard actions to open the contributing file or Cloud Accounts row and restore focus.

### Phase 2 — Module 2: Local State Ownership & Plan-Bound Approval (`SPEC-deployment-state-safety.md`)

6. **Task 2.1 — Local Backend, Workspace & Physical State Resolver (`service/src/state_safety.rs`, `state_summary.rs`):**
   - Inspect HCL & JSON `backend`/`cloud` declarations, `.terraform/terraform.tfstate` initialized backend metadata, `.terraform/environment` workspace file, `backend "local"` custom `path` & `workspace_dir`, and permitted overrides.
   - Refuse remote/cloud backends (declared OR initialized), conflicting/ambiguous initialization, invalid workspace names, path escapes, symlinks/junctions/reparse points, and untrusted/UNC storage. Never initialize, migrate, or repair implicitly.
   - Resolve physical state identity on Windows (`GetFileInformationByHandle` for existing files; verified non-reparse parent directory identity + canonical lowercase leaf for new files) → deterministic `stateKey` (SHA-256), safe path-free `stateLabel`, and `stateRevision` (SHA-256 of bytes or `"absent"`).
7. **Task 2.2 — Cross-Process State Guard (`LockFileEx`) & Durable Ownership Store (`service/src/state_safety.rs`, `deploy.rs`):**
   - Implement OS-level non-blocking exclusive lock (`<service_data_dir>/state-ownership/<state_key>.lock` via Windows `LockFileEx`, zero new crates) held across `prepareDeployment` and `startDeployment` worker execution.
   - Implement atomic durable ownership record (`<state_key>.owner.json`, with `reject_reparse` on every dir/file) tracking `ownerRootId`, `projectScope`, `workspace`, `targetFingerprint`, `lastStateRevision`, and `status: "clean" | "reconciliationRequired"`.
   - Deny competing ownership across windows/roots/engines (even sequentially), block unattributed pre-existing state without auto-adopting, block target repurposing without reconciliation, and transition `status` to `"reconciliationRequired"` before spawning `apply` (clearing to `"clean"` only on verified exit code `0`).
8. **Task 2.3 — Full Immutable Approval Binding, Revalidation & Fake-Worker Tests (`service/src/deploy.rs`, `main.rs`, `cloudForgeServiceChannel.ts`, `deploy/*`):**
   - Bind `Prepared` (15-min TTL, one-use token) to grant/root identity, operation, immutable `targetFingerprint` + locations, `stateKey` + `workspace` + prior `stateRevision`, engine + version, `sourceAndModulesDigest`, lockfile digest, ordered input files/revisions + protected binding versions, and exact `tfplan` SHA-256.
   - Reacquire lock and revalidate every bound field at `startDeployment`; consume invalid approvals; inject a test-only fake apply worker seam to assert **zero starts** on tampered plan, replayed/expired token, lost grant, raced approvals, two-process lock contention, and state/workspace/module/lock/secret/role/engine/operation drift.
   - Surface workspace, `stateLabel`, ownership/reconciliation blockers, and freshness consistently in Deployment Center, Studio `DeployPanel.tsx`, and Electron-main native confirmation.

### Phase 3 — Protocol, Fixtures, Cross-Engine Verification & Handoffs

9. **Task 3.1 — Canonical Protocol & Fixture Updates (Post-Approval):**
   - Update `docs/protocol/cloudforge-service-v1.md` (Stage 15 table + `studioInput` + Stage 13 ordered-`variableFiles` doc alignment).
   - Add `docs/protocol/fixtures/stage15/` and wire into `docs/protocol/fixtures/check-fixtures.mjs`.
10. **Task 3.2 — Full Verification & Handoff Evidence:**
    - Run all required Desktop and Backend verification commands from `spec/capability-map.md`, disposable Terraform + OpenTofu comparisons, and two-process state-lock tests.
    - Record fresh evidence, paired revisions, changed files, and remaining limitations in both `HANDOFF.md` files (no live cloud ops, no remote state changes, no installer build, no merge/push).

---

## Parallel vs. Sequential Execution

- **Sequential Gate:** Module 1 (`deployment-targets`) must complete and pass verification before Module 2 (`deployment-state-safety`) begins.
- **Within Module 1:** Task 1.1 (regression tests) → Tasks 1.2 + 1.3 (Backend target graph + unified inputs) → Task 1.4 (scoped identity + plan reconciliation) → Task 1.5 (Desktop UI + broker confirmation, can start parsing/model work once response schema is locked).
- **Within Module 2:** Task 2.1 (state/workspace resolver) → Task 2.2 (cross-process lock + durable ownership) → Task 2.3 (approval binding + fake-worker tests + Desktop state display).

---

## Key Risks & Mitigations

| Risk | Mitigation |
| --- | --- |
| Alias-only roots failing because `cloud_job` checks default binding | Scope `cloud_job` strictly to effective used `(provider, Option<alias>)` tuples derived by `deployment_targets.rs`. |
| Windows path spelling / junction aliasing bypassing state guard | Resolve physical volume serial + file/parent index via `GetFileInformationByHandle` and `reject_reparse` on every ancestor; re-verify under `LockFileEx`. |
| Crash or timeout mid-apply leaving unknown infrastructure state | Atomically mark `<state_key>.owner.json` as `reconciliationRequired` before spawning `apply`; OS kernel automatically releases `LockFileEx` on crash while durable record keeps future runs blocked until reconciled. |
| Renderer or webview leaking secrets or supplying untrusted state/account paths | Keep all path resolution, ownership checks, identity checks, and `TF_VAR_*` injection strictly inside Rust; expose only masked labels, opaque digests, and safe constant blocker codes. |
| Breaking existing Stage 13 fixtures or unrelated Desktop tests | Keep Stage 13 fixture files untouched; make all Stage 15 / `studioInput` protocol additions strictly additive under protocol v1; verify `check-fixtures.mjs` and all existing suites. |

---

## Decisions Requiring Owner Review Before Coding

1. **Additive Protocol v1 Extensions (`docs/protocol/cloudforge-service-v1.md`):**
   - Reconcile Stage 15 `prepareDeployment` / `startDeployment` table with `varFile` and `inputRevision`, and add additive fields: `targetVerification`, `stateSummary`, `inputSummary`, and structured `confirmationSummary` on `prepareDeployment`; linked-alias rows/conflicts + `targetSummary` on `studioInput` (`inventory`); reuse Stage 13's `-32020 DEPLOYMENT_UNSAFE` error kind for target/state safety blocks.
   - Update Stage 13's doc text (doc-only, no coordinator runtime) to note ordered `variableFiles` in approval identity and separate physical state identity.
2. **Protocol Fixtures (`docs/protocol/fixtures/stage15/` + `check-fixtures.mjs`):**
   - Add a `stage15` fixture suite (`studioInput` alias/conflict, `prepareDeployment` verified/localOnly/unresolved/state-blocked, `startDeployment` stale/replay, `pollDeployment`) validated by `node docs/protocol/fixtures/check-fixtures.mjs`.
3. **Durable Local State Ownership Storage (`<service_data_dir>/state-ownership/`):**
   - Persist non-secret `<state_key>.owner.json` and OS-locked `<state_key>.lock` (`LockFileEx`) under `<CLOUDFORGE_SERVICE_DATA_DIR or %LOCALAPPDATA%\CloudForge\service>\state-ownership\` with `reject_reparse`. Zero absolute OS paths, secrets, or full account IDs stored. Pre-existing unattributed state remains blocked (no auto-adoption).
   - **Reconciliation reset question:** When an interrupted/partial apply marks a state `reconciliationRequired`, should Module 2 **(A — Recommended)** keep it blocked with remediation guidance (no new RPC, minimal scope), or **(B)** add an explicit user-confirmed `acknowledgeStateReconciliation` RPC?
