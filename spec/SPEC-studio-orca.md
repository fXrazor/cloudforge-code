# Studio AI with local Orca coordination

Status: implemented on codex/guided-studio. Changed on 23 December 2026, see below.

## Changed on 23 December 2026

- **Coordinate with Orca** now uses the Orca server that CloudForge ships for the Agents tab. No separate Orca app has to be open. The open architecture is the context, and CloudForge asks only when there are more. Without that server the option works as before, with an Orca app that runs on this computer.
- Everything else in this document stays as it is: the consent step, one ready role at a time, tool-disabled calls, one pending proposal, closing only the owned coordinator.
- Agents that work in their own terminals are a separate feature, the Agents tab. This document's boundaries are for the guided design in the Chat tab. For the Agents tab they are in [Agents and Quiz in AI Studio](../docs/cloudforge/agent-and-quiz-studio.md).

## Objective

Let an architecture designer run a provider team on a real local Orca task graph from the existing Studio composer. Keep one conversation, one canvas and one pending proposal.

## Current behavior

[Coordinated design](studio-ai-capability-map.md#coordinated-design) runs three separate calls on a single provider. CloudForge owns the sequencing. The normal flow works with Orca closed.

## New behavior

Offer an optional **Coordinate with Orca** choice at the existing consent step. Show the local runtime status, coordinator workspace and provider for each role. Default each role to the selected connection. Allow a different connected Claude Code or Codex for each role with explicit disclosure of the inputs each receives. A gateway route can choose another model. Preserve the existing native path when this option is off.

Use a dedicated local Orca coordinator terminal in a user-selected, registered context. Create a fresh Run and dependent planner, builder and reviewer Tasks. Only call a role when Orca reports that exact task ready in the owned Run. Advance its task only after CloudForge validates the response. Keep role inference in CloudForge's tool-disabled native CLI calls. Show task progress, failure and cancellation inline without opening three chats. Orca receives generic role titles and status only. No architecture folder registration is required.

## Success criteria

- Demonstrate a real local Run with one ready role at a time, mixed Claude Code and Codex execution, bounded context, one shared retry, all six service checks, canvas explanations and one user-confirmed pending receipt. Verify unchanged source files.
- Reject stale revisions, ambiguous runtime responses and incorrect task identities. Stop on provider failure, rejection, cancellation or lost runtime. Never silently change backend or rerun an uncertain mutation.
- Close only the owned coordinator on completion or cancellation. Surface incomplete cleanup. Test an unavailable runtime, a failed role, a stale graph, cancellation, a rejected review and the existing native path.
- Verify the staged desktop and retain a synthetic run identifier in the handoff.

## Boundaries

Use the local runtime only. Do not adopt another terminal or reset Orca state. Keep briefs, prompts, Terraform, credentials and graph data out of Orca task records. No shell-capable Orca workers, unattended writes, deployments, new service protocol or installer changes. The planner sees the scoped graph and brief, the builder also receives the checked plan and schema arguments, and the reviewer sees the brief and proposed Terraform. Retain human approval before proposal submission.

## Approved execution boundary

The approved option uses local Orca scheduling and separate tool-disabled native calls. CloudForge closes its coordinator after the run. Orca-hosted worker shells are outside this scope.
