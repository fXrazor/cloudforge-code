# Implementation Plan: Guided Provider & Registry Discovery (M5)

Source spec: [SPEC-provider-package-discovery.md](../spec/SPEC-provider-package-discovery.md)  
Decision record: [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)

## Overview

Implement Desktop-only guided Terraform and OpenTofu provider discovery inside `extensions/cloudforge` without changing Backend Rust code or the canonical service protocol. Under one `Providers` Activity Bar container (with a neutral monochrome mark), split the sidebar into four collapsible views (`In This Architecture`, `Downloaded`, `Terraform Registry`, `OpenTofu Registry`), align the Provider Library webview to four matching tabs with purpose guidance, AzureRM/AzAPI/Entra ID boundaries, constraint-fit indicators, and a compact collapsible artifact taxonomy guide.

## Architecture Decisions

- **Preserve `cloudforge.providers` as the top view ID (`In This Architecture`):** Existing callers in `extension.ts` and `controller.ts` execute `cloudforge.providers.focus`. Keeping `cloudforge.providers` as the ID of the first view in `cloudforge-providers` preserves backwards compatibility while adding `cloudforge.providers.installed`, `cloudforge.providers.terraformRegistry`, and `cloudforge.providers.opentofuRegistry`.
- **Single canonical curated catalog projected per registry host:** Define one zero-`vscode` catalog list in `extensions/cloudforge/src/providers/model.ts` (18 common providers with purpose copy and explicit Studio-form coverage notes, e.g., `hashicorp/azuread` HCL-only) and project it cleanly for both `registry.terraform.io` and `registry.opentofu.org` so the two registries stay synchronized without duplicate definitions.
- **Neutral monochrome brand-free icon (`providers-mark.svg`):** Replace `resources/providers/terraform-mark.svg` on the `cloudforge-providers` Activity Bar container and Provider Library hero with a minimal geometric `currentColor` SVG (`resources/providers/providers-mark.svg`) until HashiCorp/OpenTofu trademark rights are cleared.
- **One shared `ProvidersStore` / `ProvidersViewProvider` controller with four focused `TreeDataProvider` views:** Keep inventory loading, version caching, and `extraBrowse` per-host state in one controller so all four views and `ProviderLibraryPanel` stay coherent with one refresh and zero duplicate RPC calls.
- **Pure-logic TDD first:** All host labeling, curated multi-registry catalog projection, constraint-fit classification (`fits` / `outside` / `none`), artifact taxonomy metadata, and strict webview message validation live in `src/providers/model.ts` (zero `vscode` imports) and are verified with `node --test`.

## Task List

### Phase 1: Pure Model & Multi-Registry Data Contract
- [x] Task 1: Add multi-registry catalog, host provenance, constraint-fit, purpose/taxonomy metadata, and strict message parsing to `src/providers/model.ts` with TDD.

### Checkpoint: Foundation
- [x] Focused `providersView.test.ts` passes (RED → GREEN verified) and `tsc --noEmit` is clean.

### Phase 2: Split Sidebar Views & Manifest
- [x] Task 2: Replace the single tree with four focused sidebar view providers (`In This Architecture`, `Downloaded`, `Terraform Registry`, `OpenTofu Registry`), neutral `providers-mark.svg`, manifest menus, and host-scoped `Browse Another Provider…` / `Show in Registry`.

### Checkpoint: Sidebar Integration
- [x] `tsc --noEmit` passes, `package.json` / `package.nls.json` validate cleanly, and all extension tests pass.

### Phase 3: Provider Library 4-Tab UI, Lifecycle Clarity & Taxonomy
- [x] Task 3: Upgrade `libraryPanel.ts`, `resources/providers/library.js`, and `resources/providers/library.css` to 4 tabs, neutral header mark, curated purpose & Entra boundaries, constraint-fit badges, host provenance, and collapsible artifact taxonomy guide.

### Checkpoint: Complete
- [x] Full extension suite (`node --test extensions/cloudforge/test/*.test.ts`), `tsc --noEmit`, `node --check`, JSON checks, and `git diff --check` all pass.
- [x] `HANDOFF.md` updated with branch, revision, files changed, checks, and remaining live-Workbench verification notes.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Existing `cloudforge.providers.focus` callers break after view split | High | Keep `cloudforge.providers` as the ID of the first view (`In This Architecture`) in `cloudforge-providers`. |
| Context menu items disappear on the 3 new views | Medium | Update `view/item/context` and `view/title` `when` clauses in `package.json` to target each view explicitly (or regex `view =~ /^cloudforge\\.providers(\\..*)?$/`). |
| `Browse Another Provider…` from OpenTofu tab defaults to `registry.terraform.io/` | Medium | Accept an optional `defaultHost` argument in `cloudforge.providers.browseOther` and strict-parse optional `registry` host in `ProviderLibraryMessage`. |
| Webview XSS from provider addresses/constraints/descriptions | High | Keep strict message validation in `model.ts` and `esc(...)` on every interpolated field in `library.js`. |
| Stale/uncached version list presented as compatible or recommended | Medium | Keep `Latest listed`, `Fits constraint`, `Outside constraint`, `Used here`, `Package cached`, `Schema ready`, and `Offline` strictly separate badges. |

## Open Questions

- Resolved with spec defaults on 2 December 2026: neutral monochrome `providers-mark.svg` for Activity Bar + Library hero; 18-provider canonical starter catalog projected across both `registry.terraform.io` and `registry.opentofu.org`.
