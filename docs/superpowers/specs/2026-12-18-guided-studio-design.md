# Guided architecture in CloudForge AI Studio

Design for review • 18 December 2026 • Desktop e3127bf00bb

## Intent and approaches

A first-time user connects AI, describes a goal, answers relevant questions and explores an explained architecture on the existing canvas. Dale selected a canvas-first guided assistant. A fixed wizard makes progress explicit but repeats answered questions. Free chat handles unexpected needs but hides readiness and next steps. The selected approach keeps progress in a collapsible assistant beside the actual design. The browser example is illustrative. Its Azure topology, provider choices and fixed answers are not product defaults.

## Capability map and acceptance criteria

Each row is independently testable. Codex owns integration. The first four rows form the initial user journey. The remaining rows cover unfinished desktop handoff work.

| Capability | Observable result | Boundary |
| --- | --- | --- |
| Connect | From an empty profile, choose a configured model or open CloudForge AI Providers, return automatically, test with a disclosed minimal request and see the selected model. Missing engine, no models, denied access, offline and failed tests each give a recovery action. | Existing AI Studio and model bridge. Keys stay in provider storage. Never ask for credentials in chat. |
| Describe and refine | With no workspace, collect a plain-English brief without file tools. Ask one material question at a time about unresolved choices such as provider, audience, data, budget or recovery. Explain why it matters, accept free text or an explicit suggested assumption, allow back, cancel and skip to chat. Summarize decisions and assumptions for correction before generation. | Existing engine session. No project data sent before the user chooses the scope and sees the model destination. |
| Preview and explain | Show a read-only proposed change on the Infrastructure Studio canvas. Selecting a node explains its purpose, related requirement, connections and trade-off. Changing an answer regenerates the affected proposal and highlights differences. Discard restores the original view. | Desktop renders a validated delta against one architecture revision. Rust owns guarded reads and checks. |
| Review | Show added, modified and removed resources, file diffs, unresolved assumptions and actual validation results. Send to review once, show the returned receipt and open existing Proposals. Recheck the base revision before submission. | Explicit review action only. No direct edits, apply or deployment from the assistant. |
| Conversation continuity | Sidebar, wide editor and detached canvas share the selected session, streaming status, permission prompts and comments. Search and resume by project. Queue, reorder or cancel unsent prompts. Rewind to a completed turn or fork into a separate conversation without reversing any workspace changes. | Scope by workspace and architecture. Preserve the original branch. Never replay tools, grants or approvals. |
| Agent Host | When available and explicitly selected, Claude and Codex can inspect the same scoped context and comment threads through MCP. Unsupported or disconnected agents explain what is missing. | Agent Host adapters and bundled context server. Keep the existing engine usable independently and preserve the user's Copilot preference. |

## Proposed engineering decisions

- Extend extensions/cloudforge/src/aiStudio and the Studio canvas. Reuse the current engine, model bridge and provider settings. Avoid introducing another model runtime. Confirm engine bundle capabilities against the paired cloudforge-agent revision before enabling actions.
- Before preview, offer Create architecture or Open existing through the standard project flow when no scope exists. Explain any project creation separately. Carry only the user-confirmed brief into a new scoped session. Never infer an empty project from a failed read.
- Require structured proposed operations with stable resource references, relationships and rationale. Validate lengths, types, addresses, provider catalogue support and references before rendering. Escape all model output. Unresolved entries stay in the assistant with a correction action. Display costs only from the existing estimator with coverage and assumptions. Missing values remain unknown.
- Use existing guarded verification and projection where supported. If a needed operation is absent, record the protocol change for approval before adding it in a separate CloudForge-Backend worktree. Never bypass a service restriction. Keep the preview out of saved files and semantic undo. Preserve viewport, grid and theme across renderer switches.
- Bind every response, pending prompt, comment and proposal to its originating session and scope. On revision changes invalidate previews, reload context and block stale submissions. On scope changes cancel streams, revoke grants and isolate history. Stop the queue on failure or permission requests. Never silently change providers or transmit a queued prompt to a different model.
- Keep setup dismissible. Provide keyboard navigation, visible focus, announced progress and errors, and a text equivalent of canvas relationships. Restore focus on close. Show the same controls in narrow and wide layouts.

### Proposed safeguards for approval

Selecting a project alone gives the model no access. Before the first scoped request, show the provider, model, architecture and a summary of the data to be shared. Start with the confirmed brief and a sanitized architecture summary. Require separate explicit selection for additional service-filtered blocks or comment threads. Never expose raw workspace files, credentials, state or unrelated history. Restrict tools at the service and engine boundary. If a harness cannot enforce this scope, keep it unavailable for guided work.

Preview may show an incomplete draft with warnings. Block submission on failed or missing mandatory service checks, unresolved material choices or stale context. Require confirmation of assumptions that affect cost, security, availability or data location. Optional estimates and non-blocking warnings can remain unknown with an explicit acknowledgement. Preserve the draft on failure and offer correction or retry.

## Evidence required for completion

Exercise a clean Windows profile and an existing architecture. Cover local and remote provider configuration, invalid credentials, cancellation, unsupported resource output, scope switches during generation, stale and duplicate submissions, and discard with unchanged files and undo. Demonstrate two distinct briefs and a requirement change with real model responses. Verify conversation recovery after restart, both harnesses, comment round trips and detached-window focus. Record failures separately from simulated checks. Run targeted extension, canvas, agent and applicable service tests plus type checks. Record paired revisions and Windows evidence in HANDOFF.md.

## Limits and builder discretion

No copied chat shell, silent cloud writes, invented prices, fabricated model responses or automatic infrastructure changes. Installer signing and third-party licence decisions remain release dependencies. The builder chooses internal event names, layout breakpoints and test fixtures within these constraints.

## Native guided providers

Claude Code and Codex are direct choices in guided design. Use the installed CLI and its configured account, a fresh empty directory, ephemeral prompts over stdin and no architecture tools. Test the selected destination before sharing. Changing providers retains the brief and clears the draft. Keep regular chat independent. Never fall back to another model on failure.
