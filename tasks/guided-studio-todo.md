# Guided Studio tasks

[Plan](../docs/superpowers/plans/2026-12-18-guided-studio.md) · Desktop paths relative to extensions/cloudforge except where noted.

- [ ] Isolate sessions in src/aiStudio/aiStudio.ts and aiStudioModel.ts. Test late events, cancelled startup, revocation and failed refresh in test/aiStudio.test.ts. Key by workspace, architecture, session and revision. Start unscoped work in scratch without workspace tools.
- [ ] Connect through src/aiStudio/modelBridge.ts, aiStudio.ts and aiStudioView.ts. Test missing engine, offline, denied and changed models, return from settings and a disclosed minimal probe. Verify no project data reaches the probe.
- [x] Build the brief in src/aiStudio/guidedDesign.ts, aiStudio.ts and aiStudioView.ts. Test adaptive questions, free answers, assumptions, cancellation, summary editing and explicit scoped sharing in test/guidedDesign.test.ts.
- [x] Validate structured output in guidedDesign.ts with src/agent/agentModel.ts and the existing agentVerifyChangeSet contract. Test unsupported resources, invalid dependencies, hidden or malformed data, incomplete checks and re-verification after edits.
- [ ] Route scoped preview and selection through src/extension.ts, src/canvas/canvasPanel.ts and studio/src/webviewBridge.ts. Test reject-on-stale and clear-on-discard with two projects and pending editor buffers.
- [ ] Render the delta using studio/src/App.tsx, canvasProjection.ts and DesignCanvas.tsx. Test changed edges, resource rationale, keyboard access and text equivalents in canvasProjection.test.ts. Preserve theme, grid, viewport and history.
- [x] Show diffs, approvals and real receipts in aiStudio.ts and aiStudioView.ts using submitProposal. Test double submit, stale base, missing mandatory checks, retry and opening Proposals in test/guidedDesign.test.ts.
- [x] In cloudforge-agent packages/cloudforge/src/studio.ts expose scoped session listing, reading and branching using the existing client. Verify completed-turn boundaries, cross-project rejection and no tool replay in test/studio.test.ts.
- [ ] Add history, resume, fork, rewind and editable pending queue to aiStudio.ts, aiStudioModel.ts and aiStudioView.ts. Test restart, ordering, cancellation, model changes and permission pauses in test/aiStudio.test.ts.
- [x] Connect consent-limited context and comments to Agent Host using the bundled context MCP server. Check packages/cloudforge-context and src/vs/platform/agentHost/node/{claude,codex} adapters. Test denied tools, isolation, revocation and unavailable harnesses before enabling either.
- [x] Verify both model paths, two briefs, review, restart, comment round trips and window focus in an isolated Windows desktop. Record observed results separately from fixture tests in HANDOFF.md.

- [x] Walk the six desktop steps on Pilot through the Proposals pane with a real local model. Verify the explanation, trade-off, diff, original revision and pending receipt.
- [x] Check signed-in Codex in desktop Chat and verify synthetic resource lookup and pinning separately via bundled MCP.
- [x] Verify Claude Code using the approved FreeLLMAPI auto route in the desktop and separately via bundled MCP.
- [x] Verify graph-only denial, temporary comment access, Codex pin, Claude reply on the same thread, canvas badge, detached keyboard navigation and removal of the shared context.

- [x] Run the remote guided workflow in the detached desktop with a temporary Codex CLI custom provider, inspect the rationale and pending proposal, revoke sharing and restore the test profile.

See the [20 December handoff](../HANDOFF.md) for implementation and check results. Open items include acceptance scenarios still to verify, even where code is present.

### Native guided providers, 21 December
- [x] Connect through installed Claude Code and Codex without a custom endpoint or local model. Run both in separate desktop profiles through review and verify pending proposals and unchanged Terraform.
- [x] Verify explicit first-run selection, persisted Codex selection, probe rejection and CLI output handling.

### Embedded Studio assistant, 21 December
- [x] Verify the focus-mode composer, scoped questions, shared sidebar and history on the staged desktop with Codex.
- [x] Test graph selection and budget on 1,000 nodes and restricted MCP sharing.
- [x] Run planner, builder and reviewer with native Codex and routed Claude Code through service verification and pending proposal. Exercise malformed output, review rejection and filename collisions.
- [x] Trace the disposable fixture write to its recorded canvas removal and test the save guard with the recovered file and staged service.
- [x] Verify native removal warning and keyboard cancellation in the staged desktop.
- [ ] Repeat the integrated desktop matrix described in HANDOFF.md.

### Local Orca coordination, 21 December
- [x] Connect a selected local Orca context and gate the three isolated roles on dependent tasks.
- [x] Test offline and ambiguous runtime states, cancellation, stale scope, provider failure, negative assessment and safe cleanup.
- [x] Run native Codex and Claude Code together in the staged desktop, inspect explanations and Terraform, confirm one pending receipt, and compare the source after shutdown.

### Agents and Quiz tabs, 23 December
- [x] Show Orca's interface and CloudForge Agent as the Agents tab of the same panel. Keep guided design, history, fork, rewind and comments.
- [x] Let several agents change one saved architecture: grant switch, claims, expected text, Restore Center entry per edit, marks on the canvas.
- [x] Quiz tab: question banks from PDF, text and Markdown, sessions, hints, tutor, practice architecture.
- [x] `cloudforge_superpower`: seven workflows instead of loading every skill.
- [x] One command for the Agents tab's folder and a parameter in the packaging script.
- [ ] Build the folder on Windows and package it. Open the Agents tab in the installed app.
- [ ] Two real agents (Claude Code and Codex) changing one architecture with the switch on.
- [ ] A real question PDF from Dale, start to finish, with a real model as tutor.
