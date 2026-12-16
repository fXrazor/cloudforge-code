# Deployment Targets & State Safety — Task Checklist

Plan: [deployment-safety-plan.md](deployment-safety-plan.md) · Specs: [SPEC-deployment-targets.md](../spec/SPEC-deployment-targets.md), [SPEC-deployment-state-safety.md](../spec/SPEC-deployment-state-safety.md)

## Gate: Plan, Protocol, Fixture & Storage Review
- [x] Owner approved `tasks/deployment-safety-plan.md`, additive Protocol v1 fields, `stage15` fixtures, `<service_data_dir>/state-ownership/` durable ownership storage, and Option A (recommended) for reconciliation on 14 December 2026.

## Module 1 — `deployment-targets` (`SPEC-deployment-targets.md`)
- [x] **Task 1.1: Red-first regression tests for `azurerm.west` alias & override conflicts**
  - Acceptance: Failing tests reproduce missing `west_subscription_id` in `studioInput`, silent `west.tfvars` override, `dr-east`/`dr_east` collision, alias-only root false default requirement, and expired unused alias false block.
  - Verify: `cargo test --manifest-path service/Cargo.toml deployment_targets` & `node --test extensions/cloudforge/test/cloudAccounts.test.ts extensions/cloudforge/test/deployment.test.ts`
  - Files: `Backend/service/src/inputs.rs`, `Backend/service/src/credentials.rs`, `Desktop/extensions/cloudforge/test/deployment.test.ts`
- [x] **Task 1.2: Effective provider configuration & target graph derivation in Rust**
  - Acceptance: Derives used provider configs from root HCL/JSON, local modules, `data` blocks, `module.providers` maps, and prior local state (incl. state-only deletes/orphans); distinguishes `inheritedDefault`, `explicitAlias`, `impliedEmptyDefault` and run statuses `verified`, `localOnly`, `unresolved` with source locations; blocks inaccessible modules/unresolvable expressions without breaking editing/offline diagnostics.
  - Verify: `cargo test --manifest-path service/Cargo.toml deployment_targets`
  - Files: `Backend/service/src/deployment_targets.rs`, `Backend/service/src/lib.rs`, `Backend/service/src/cloud_connections.rs`
- [x] **Task 1.3: Unified `studioInput` + linked-alias precedence & conflict review**
  - Acceptance: Validated alias link satisfies required alias variable; competing auto/selected `.tfvars`, protected input, or non-null default conflicts name both sources and block without leaking values; `default = null` allowed; literal target overrides must match verified binding; `dr-east`/`dr_east`, Windows case, and protected collisions rejected; `reviewRevision` binds alias/target state.
  - Verify: `cargo test --manifest-path service/Cargo.toml inputs::tests`
  - Files: `Backend/service/src/inputs.rs`, `Backend/service/src/cloud_connections.rs`, `Backend/service/src/main.rs`
- [x] **Task 1.4: Scoped identity verification & `show -json` plan reconciliation**
  - Acceptance: `cloud_job` verifies and injects ONLY used `(provider, Option<alias>)` bindings; resolves immutable identity fields (Azure cloud/tenant/sub/principal, AWS partition/account/role/region, Google scope/project/principal+impersonation/region+zone); reconciles plan output & locations before `ready`; rechecks identical identities before `startDeployment`.
  - Verify: `cargo test --manifest-path service/Cargo.toml credentials::tests deploy::tests`
  - Files: `Backend/service/src/credentials.rs`, `Backend/service/src/deploy.rs`, `Backend/service/src/main.rs`
- [x] **Task 1.5: Desktop unified `varFile` selection, grouped review UI & native confirmation**
  - Acceptance: Studio, Deployment Center, Deployment Studio, replan, destroy, and Command Palette share one reviewed `varFile` selection (standalone command shows auto sources & requires review; stale discovery ignored); removes 8-target cap; renders compact expandable provider-config rows (`Verified`/`Local-only`/`Unresolved`, masked identity, locations, op counts, workspace, file, blockers, keyboard open/focus restore) consistently across Deployment Center, Studio, and Electron-main confirmation.
  - Verify: `node --test extensions/cloudforge/test/cloudAccounts.test.ts extensions/cloudforge/test/deployment.test.ts extensions/cloudforge/test/deploymentCenter.test.ts extensions/cloudforge/studio/src/outputs.test.ts` & `corepack pnpm --dir extensions/cloudforge/studio run check` & `corepack pnpm --dir extensions/cloudforge/studio run test`
  - Files: `Desktop/extensions/cloudforge/src/extension.ts`, `sidePanel/model.ts`, `deploy/deployment.ts`, `deploy/deploymentCenterModel.ts`, `deploy/deploymentCenterHtml.ts`, `studio/src/DeployPanel.tsx`, `src/vs/code/electron-main/cloudForgeServiceChannel.ts`

## Module 2 — `deployment-state-safety` (`SPEC-deployment-state-safety.md`)
- [x] **Task 2.1: Local backend, workspace & physical state identity resolver**
  - Acceptance: Resolves HCL/JSON backend/cloud blocks, `.terraform/terraform.tfstate` initialized metadata, `.terraform/environment` workspace, custom `path`, and `workspace_dir` identically to Terraform & OpenTofu; refuses remote/cloud (declared or initialized), inconsistent init, path escapes, reparse points, and untrusted storage; emits physical `stateKey`, path-free `stateLabel`, and `stateRevision`.
  - Verify: `cargo test --manifest-path service/Cargo.toml state_safety::tests` + disposable Terraform/OpenTofu probes (default, custom path, named workspace, nondefault `workspace_dir`, remote/initialized mismatch)
  - Files: `Backend/service/src/state_safety.rs`, `Backend/service/src/state_summary.rs`, `Backend/service/src/lib.rs`
- [x] **Task 2.2: Cross-process state lock (`LockFileEx`) & durable ownership store**
  - Acceptance: Exclusive OS lock held during `prepare` and `start`/apply across independent service processes; atomic `<state_key>.owner.json` with `reject_reparse` enforces single owner across windows/roots/engines (sequential and concurrent), blocks unattributed existing state & target repurposing, and marks `reconciliationRequired` before spawning `apply`.
  - Verify: `cargo test --manifest-path service/Cargo.toml state_safety::tests` + two-process integration test
  - Files: `Backend/service/src/state_safety.rs`, `Backend/service/src/deploy.rs`
- [x] **Task 2.3: Immutable plan-bound approval, revalidation, fake-worker negative tests & UI state summary**
  - Acceptance: Approval binds grant/root, op, immutable targets/locations, `stateKey`/`workspace`/`stateRevision`, engine/version, source+modules digest, lockfile digest, ordered input files/revisions + secret versions, and `tfplan` SHA-256; revalidated under lock at `start`; fake apply worker asserts zero starts on tampered plan, replay, expiry, lost grant, raced approvals, lock contention, or any bound drift; Deployment Center, Studio, and native confirmation surface workspace, `stateLabel`, and ownership/reconciliation blockers cleanly.
  - Verify: `cargo test --manifest-path service/Cargo.toml deploy::tests` + Desktop deployment/broker tests
  - Files: `Backend/service/src/deploy.rs`, `Backend/service/src/main.rs`, `Desktop/src/vs/code/electron-main/cloudForgeServiceChannel.ts`, `Desktop/extensions/cloudforge/src/deploy/*`, `Desktop/extensions/cloudforge/studio/src/DeployPanel.tsx`

## Protocol, Fixtures, Cross-Engine Verification & Handoffs
- [x] **Task 3.1: Canonical protocol & `stage15` fixture coverage**
  - Acceptance: `docs/protocol/cloudforge-service-v1.md` updated additively (Stage 15 + `studioInput` + Stage 13 ordered-file doc note); `docs/protocol/fixtures/stage15/` added and validated cleanly.
  - Verify: `node docs/protocol/fixtures/check-fixtures.mjs`
  - Files: `Backend/docs/protocol/cloudforge-service-v1.md`, `Backend/docs/protocol/fixtures/stage15/*`, `Backend/docs/protocol/fixtures/check-fixtures.mjs`
- [x] **Task 3.2: End-to-end verification (Terraform + OpenTofu) & handoff updates**
  - Acceptance: All required capability-map commands pass fresh across both worktrees; Terraform vs OpenTofu comparisons and two-process state tests pass; both `HANDOFF.md` files record fresh evidence, paired revisions, changed files, and remaining limitations (no live cloud ops, remote state changes, installer build, merge, or push).
  - Verify: All commands in `spec/capability-map.md#shared-requirements-for-the-two-deployment-safety-specifications`
  - Files: `Desktop/HANDOFF.md`, `Backend/HANDOFF.md`
