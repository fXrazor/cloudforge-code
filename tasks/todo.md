# Task List: Guided Provider & Registry Discovery (M5)

Plan: [plan.md](plan.md)  
Spec: [SPEC-provider-package-discovery.md](../spec/SPEC-provider-package-discovery.md)

## Task 1: Build pure multi-registry model, constraint-fit, purpose metadata, and strict message parser (TDD)

**Description:** Extend `extensions/cloudforge/src/providers/model.ts` with canonical registry host helpers (`registry.terraform.io` and `registry.opentofu.org`), curated browse groups generated for both registries with concise purpose copy and explicit Studio-form boundaries (AzureRM, AzAPI, Microsoft Entra ID `azuread`), version constraint-fit classification (`fits` / `outside` / `none`), artifact taxonomy metadata (`provider`, `schema`, `module`, `template`), and host-aware strict `parseProviderLibraryMessage`. Write failing tests first in `extensions/cloudforge/test/providersView.test.ts`, confirm RED, then implement to GREEN.

**Acceptance criteria:**
- [x] `browseGroupsForRegistry('registry.terraform.io')` and `browseGroupsForRegistry('registry.opentofu.org')` each return valid lowercase canonical addresses with zero duplicates, non-empty purpose copy, and accurate Entra ID (`azuread`) Studio-form boundary wording.
- [x] `registryHostOf`, `registryDisplayName`, and `classifyVersionConstraintFit` accurately distinguish hosts and constraint fit (`fits`, `outside`, `none`) including prereleases and invalid constraints.
- [x] `parseProviderLibraryMessage` strictly validates optional `registry` on `browseOther` and continues rejecting invalid actions, addresses, and versions.
- [x] `PROVIDER_ARTIFACT_TAXONOMY` separates Provider, Provider Schema, Terraform Module, and CloudForge Template with zero conflation.

**Verification:**
- [x] Tests pass: `node --test extensions\cloudforge\test\providersView.test.ts`
- [x] Typecheck succeeds: `.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit`

**Dependencies:** None

**Files likely touched:**
- `extensions/cloudforge/src/providers/model.ts`
- `extensions/cloudforge/test/providersView.test.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Task 1
- [x] Focused provider tests pass (RED → GREEN verified)
- [x] Extension TypeScript check passes

---

## Task 2: Wire four split sidebar views, neutral brand-free icon, manifest menus, and extension commands

**Description:** Create a neutral monochrome `resources/providers/providers-mark.svg`, update `package.json` and `package.nls.json` to contribute four collapsible views under `cloudforge-providers` (`cloudforge.providers` "In This Architecture", `cloudforge.providers.installed` "Downloaded", `cloudforge.providers.terraformRegistry` "Terraform Registry", `cloudforge.providers.opentofuRegistry` "OpenTofu Registry"), refactor `providersView.ts` so one shared data controller drives four focused `TreeDataProvider` views with host provenance and constraint-fit hints, and wire all four views + host-scoped `browseOther` and browse-node `openRegistry` in `extension.ts`.

**Acceptance criteria:**
- [x] `cloudforge-providers` Activity Bar container uses neutral `resources/providers/providers-mark.svg` and hosts all four views without breaking `cloudforge.providers.focus`.
- [x] Expanding a provider in `Terraform Registry` queries `registry.terraform.io/...`; expanding one in `OpenTofu Registry` queries `registry.opentofu.org/...`; `Show in Registry` opens `registry.terraform.io` or `search.opentofu.org` for both project/installed and browse nodes.
- [x] `In This Architecture` and `Downloaded` show exact registry host provenance and remain unified (not duplicated).
- [x] `Browse Another Provider…` pre-fills the chosen registry host (`registry.terraform.io/` or `registry.opentofu.org/`).

**Verification:**
- [x] Typecheck succeeds: `.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit`
- [x] JSON manifests valid: `node -e "JSON.parse(require('fs').readFileSync('extensions/cloudforge/package.json','utf8')); JSON.parse(require('fs').readFileSync('extensions/cloudforge/package.nls.json','utf8'));"`
- [x] Tests pass: `node --test extensions\cloudforge\test\*.test.ts`

**Dependencies:** Task 1

**Files likely touched:**
- `extensions/cloudforge/resources/providers/providers-mark.svg`
- `extensions/cloudforge/package.json`
- `extensions/cloudforge/package.nls.json`
- `extensions/cloudforge/src/providers/providersView.ts`
- `extensions/cloudforge/src/extension.ts`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: After Task 2
- [x] Extension typecheck and full test suite pass
- [x] All four views and context menu rules are valid in `package.json`

---

## Task 3: Upgrade Provider Library webview to 4 tabs, guided lifecycle/constraint badges, and artifact taxonomy

**Description:** Update `libraryPanel.ts`, `resources/providers/library.js`, and `resources/providers/library.css` to expose four tabs (`In This Architecture`, `Downloaded`, `Terraform Registry`, `OpenTofu Registry`), use the neutral `providers-mark.svg` header icon, display curated provider purpose and Studio-form boundary notes (including AzureRM/AzAPI/Entra ID), show `Fits constraint` / `Outside constraint` alongside `Used here`, `Latest listed`, `Package cached` / `Schema only`, `Schema ready` / `Schema pending`, host provenance, and stale-list status, and include a compact collapsible Artifact Guide separating Providers, Schemas, Modules, and Templates.

**Acceptance criteria:**
- [x] Provider Library shows 4 distinct tabs and passes host-scoped `browseOther` messages cleanly.
- [x] Every provider view shows canonical registry host provenance, purpose/boundary note where known, and separate lifecycle/constraint badges without equating `Latest listed` with recommended or compatible.
- [x] A collapsible Artifact Guide distinguishes Provider, Provider Schema, Terraform Module, and CloudForge Template without adding persistent clutter.
- [x] Focus is preserved on tab switch and search typing; zero browse/select interactions trigger downloads or side effects.

**Verification:**
- [x] Webview JS syntax clean: `node --check extensions\cloudforge\resources\providers\library.js`
- [x] Typecheck succeeds: `.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit`
- [x] Full extension suite passes: `node --test extensions\cloudforge\test\*.test.ts`
- [x] Diff hygiene passes: `git diff --check`

**Dependencies:** Task 2

**Files likely touched:**
- `extensions/cloudforge/src/providers/libraryPanel.ts`
- `extensions/cloudforge/resources/providers/library.js`
- `extensions/cloudforge/resources/providers/library.css`
- `extensions/cloudforge/test/providersView.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-provider-package-discovery.md` met
- [x] Full extension test suite, `tsc --noEmit`, `node --check`, JSON validation, and `git diff --check` pass freshly
- [x] `HANDOFF.md` updated with worktree, branch, revision, files changed, verified checks, and remaining live-Workbench checks
