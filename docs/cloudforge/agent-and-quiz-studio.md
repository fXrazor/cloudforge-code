# Agent Studio and Quiz Studio

Dale's direction of 23 December 2026: replace what needs replacing, keep what is needed. One AI Studio panel, no extra windows. It is the ground on which CloudForge later becomes a place for DevOps work.

## What stays, what is extended, what is replaced

Written before the first change to the panel. A change that touches a row marked "Keep" needs a reason here first.

| Part | Decision | Why |
| --- | --- | --- |
| Design with AI: brief, questions, preview, planner, builder, reviewer (`guidedDesign.ts`, `guidedFlow.ts`) | Keep | The only path that goes from a plain brief to a checked proposal. Nothing in Orca does this. |
| One pending proposal, confirmed by the user, source files unchanged until then | Keep | The safety rule of the product. |
| Direct Claude Code and Codex calls without tools (`nativeModels.ts`) | Keep | Used by the guided design. Agents with tools live in the Agents tab. |
| Chat, history, fork, rewind, queue, exam questions (`aiStudio.ts`, `aiStudioModel.ts`, `examQuestion.ts`) | Keep | The Chat tab. It is also the tutor beside a quiz. |
| Comments on the canvas and model edits after Apply (`canvasComments.ts`) | Keep | Agents and people use the same comments. |
| Model bridge: provider keys stay in CloudForge (`modelBridge.ts`) | Extend | CloudForge Agent in the Agents tab gets its models through it too. |
| Context graph grants (`issueMcpGrant`) | Extend | A grant can now also allow live edits. Off until the user turns it on. |
| Rules for a coordinated run: owned run, one ready role at a time, checked receipts (`OrcaRun` in `orca.ts`) | Keep | Codex's checks are stricter than Orca's own defaults. |
| The connection behind "Coordinate with Orca" (`localOrca`) | Replace | It needed a separately installed and open Orca. It now uses the server that ships with CloudForge, and falls back to an installed Orca. |
| Quiz questions, sources, scoring, growth areas (`learning/quiz.ts`) | Extend | They become one of the sources of Quiz Studio. |
| The quiz card between chat messages (`quizFlow.ts`, `learning/quizView.ts`) | Replace | Too narrow for a scenario with tables. The Quiz tab takes over, and every "Quiz" button opens it. |
| AI Studio in an editor tab and beside the canvas | Keep | The same panel, wider. |
