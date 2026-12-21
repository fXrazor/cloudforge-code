# Recovered Studio patches (21 Dec 2026)

Uncommitted CloudForge Studio edits recovered from local worktrees that were orphaned when the project folders moved. Each patch is `git diff HEAD --binary` from its worktree (the yellowtail one is a stash). Apply with `git apply -3 <patch>` on a current checkout; this branch already contains the parts that applied cleanly on main (see the "Recover …" commits). Files that conflicted were kept as main and still need a manual merge from these patches.

| Patch | Source branch | Base commit | Newest edit | Notes |
|---|---|---|---|---|
| z-stash-yellowtail-rename.patch | fXrazor/yellowtail (stash) | 1d4f2a32f95f | 2026-12-07 | already on main except extension.ts |
| cf-issues.patch | codex/issue-tracking-and-template-review | 4b3e056cc821 | 2026-12-02 | contains list-entry format validation for template parameters (parameters.ts, naming-prefix); kept as main, needs manual merge |
| cf-studio-next.patch | codex/studio-refresh-dependencies | 4b3e056cc821 | 2026-12-02 | DesignCanvas.tsx needs manual merge |
| cf-recovery.patch | codex/cloudforge-service-recovery | 4b3e056cc821 | 2026-12-02 | applied |
| murex.patch | fXrazor/cloudlab-ui-ux-modernization | 2c35e2867464 | 2026-12-08 | 8 studio files need manual merge |
| canvas-code-sync.patch | codex/app-audit-dec10 | 8aa68bebf01c | 2026-12-11 | only App.tsx still differs |
| 1682.patch | codex/cloudforge-audit-1213 | e42eba9a1f40 | 2026-12-13 | most already on main; 11 files need manual merge, technicalGraph.ts differs |
| snipefish.patch | fXrazor/snipefish | 434e85b1437a | 2026-12-14 | contains describeInputConflicts (extension.ts / sidePanel/model.ts); kept as main, needs manual merge |
| d3f9.patch | codex/build-20261213 | 00d8ed45c1f7 | 2026-12-15 | main has a newer Deployment Centre; only cloudForgeService.contribution.ts differs |

Not included: backend and legacy-app patches (they belong to a private repository), and the in-progress guided-studio work, which is still being edited.
