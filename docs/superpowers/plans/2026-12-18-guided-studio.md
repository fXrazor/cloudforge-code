# Guided AI Studio implementation plan

**Goal** — From a clean profile, connect a model, refine a real brief, explore an explained proposal on the canvas and submit it for review without changing infrastructure.

**Architecture** — The extension owns session state and coordinates the model bridge, the engine and the existing Rust service. Studio projects a temporary delta on the existing graph. Guarded verification and submission stay in Rust. Codex coordinates the desktop worktree at e3127bf00bb, a separate cloudforge-agent checkout at 5c10587588 and the service at 57859b0.

**Stack** — TypeScript, Code OSS Workbench, React Studio, the existing OpenCode adapter and protocol 1.

[Approved design](../specs/2026-12-18-guided-studio-design.md) · [Task checklist](../../../tasks/guided-studio-todo.md)

## Constraints and order

Use one worktree per repository. Reuse the provider registry and credential storage. Do not add a second model runtime. Start with session isolation. The conversation adapter and guided brief can then proceed independently. Preview depends on the brief, review depends on preview, and the harnesses depend on isolation. Integrate before running live tests.

For each task add its regression test first, observe failure, implement, rerun the focused suite and commit passing changes separately. Use node --test from extensions/cloudforge, corepack pnpm check and corepack pnpm test from studio, and bun test in agent packages. Run the extension type checker with its tsconfig. Never share dependency directories. Use disposable profiles and projects in E:/CFStage.

## Review focus

1. Late results after workspace or revision changes must never repopulate an old session or submit its draft.
2. With no consent, even a model requesting tools must receive no files, grants, unselected comments or workspace context.
3. Invalid model output, unresolved choices and missing required checks must block submission. Unknown pricing stays unknown.
4. Rewind must never call a filesystem undo. Queue processing must pause on failure, permission requests or provider changes.
5. Check duplicate review clicks and ambiguous network failures against actual receipts before retry. Keep the original draft accessible.

## Completion evidence

Use two synthetic briefs with a local model and a configured remote provider when available. Compare a changed requirement to the draft, inspect resource rationale, verify discard leaves disk and undo unchanged, and inspect the pending proposal. Test keyboard navigation and focus across sidebar, editor and detached window. Record paired commits, check commands, results, unavailable external dependencies and exact remaining actions in HANDOFF.md. No publishing, signing, installation over the user profile or deployment.
