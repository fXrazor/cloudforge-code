# CloudForge agent and learning: integrated handoff

## Desktop evidence on 13 December 2026

| Capability | Pinned implementation and integration | Decision |
| --- | --- | --- |
| Sessions, history, chat view and editor | Workbench chatSessionsService.ts, chatServiceImpl.ts and chatWidget.ts provide session infrastructure. CloudForge learning/chatParticipant.ts receives the active graph for individual requests and does not consume the chat history argument. | Reuse native sessions. Project routing, interruption recovery, background execution and retained decisions need runtime proof. |
| Context and tools | CloudForge passes architecture ID and source revision for topology work. learning/mcpProvider.ts conditionally registers an MCP definition. Workbench languageModelToolsService.ts owns invocation infrastructure. | Keep workspace authority with Rust. Verify tool consent, project switch and stale revision refusal before allowing edits. |
| Review and undo | Workbench chatEditingService.ts defines restoreSnapshot and undoInteraction. Learning offers proposal diffs. | Reuse native review. Do not assume editor checkpoints restore semantic architecture history. |
| Model and permissions | ai/providerRuntime.ts conditionally registers a language model provider. Model selection still requires a configured endpoint and any required authentication. Endpoint and custom model settings now have application scope so a workspace cannot override them. | Existing workspace-only definitions require reconfiguration in user settings. Removing a sole custom model requests confirmation and deletes its exclusive key. Shared provider keys stay. A settings failure after key deletion may require re-entering a key. |
| Streaming and budget | The runtime normalizes and redacts messages, passes cancellation to streaming and estimates one token per four characters. Tool IDs, names, arguments and results were previously omitted. | Estimates exclude framing and tokenizer effects. The unit fixture changed from zero to three estimated tokens. No model calls were made for that check. No input or output baseline, reduction, latency, inference price, request savings or compaction result measured. |

No custom chat surface was removed. Native feature presence does not establish activation in a particular profile, proprietary service availability or a working Agent Centre journey. Instructions, context attachment and removal, long-session decisions, provider context refresh, deployment approval and trusted-workspace behavior still need integrated verification.

**Status:** Owner-approved handoff with the blockers below retained. The owner also approved the specification baseline for handoff preparation. Handoff approval does not authorize implementation.

## Current repository reconciliation

The original handoff and companion module drafts use historical Code evidence at `a5ea542e501293db0e500e70b7dd43ddf26a4c54`. Code implementation evidence is `4b3e056cc82`; subsequent Code mainline merges were documentation-only. Since the historical snapshot, mainline has added desktop editor-buffer capture and a dirty-buffer save guard, Studio same-field conflict detection and resolution, structured-expression editing, provider-registry discovery, and Technical Graph provenance. Those are bounded Code changes, not completion of the integrated learning slice.

The separate Terraform/OpenTofu record at `docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md` and the current [decision matrix](../terraform-workspace/gate-a-decision-matrix.md) supersede the older statement below that all synchronization work is unmerged and paused. The Code-side conflict implementation is in mainline. Backend PR #15 merged the proposal and a private bounded snapshot/projection proof; PR #16 updated the Backend handoff. The proof is not wired into the public Stage 14 RPC, and does not complete the cross-repository live projection or settle the proposal's open decisions.

Live Studio projection of editor buffers, settings-first publication, and the strict stale-last-valid behavior for unrepresentable source remain incomplete or unverified. Keep those as requirements and blockers, not as shipped behavior. See the [agent and learning document index](README.md) and current [Code handoff](../../../HANDOFF.md) for reconciled scope, approvals, and next actions.

## Outcome and boundaries

The proposed first slice accepts an authorized user-provided practice question and supplies an original AZ-104-aligned Azure virtual-network-connectivity example. It guides the learner through question analysis, a transient architecture preview, a conceptual lesson and an optional reviewed Terraform text export. Hints and solution visibility follow the selected teaching preference.

The first export is a new, reviewed network-only example. Virtual machines are diagram-only; example values are proposals; the export does not fully reproduce or validate the scenario. Exact resources, provider versions, output and validation boundaries remain open. No automatic initialization, validation, planning, apply, destroy, scripts or cloud operations are part of the slice.

Repository learning ingestion follows joint acceptance of this complete slice, including the reviewed export. Other capabilities remain separately gated. Simulation is deferred. Qdrant is an evaluation candidate only for local CloudForge product/resource knowledge, never personal user knowledge; no engine or performance gain is approved or assumed.

## Approval and delivery order

The two accompanying workstream drafts contain the detailed task IDs, acceptance criteria, likely components, requirements references, validation commands and checkpoints. They are part of this handoff; this index does not replace them.

```mermaid
flowchart TD
    A["Approved requirements baseline"] --> B["Resolve blocking decisions"]
    B --> C["Approve execution plan"]
    C --> D["Trust and scope foundations"]
    D --> E["Draft service contract"]
    E --> F["Approve service contract"]
    F --> G["Question and learning flow"]
    F --> H["Reviewed network-only export"]
    G --> I["Paired Code and Backend evidence"]
    H --> I
    I --> J["Joint first-slice acceptance"]
    J --> K["Repository ingestion review"]
    J --> L["Retrieval baseline review"]
```

The diagram is an overview, not the complete task graph. The named integration owner must verify the combined workstream dependencies, paired fixture prerequisites and current repository state before execution. Human reviews and exact dependency edges are defined in the workstream drafts.

## Cross-repository coordination

| Backend label | Code/product scope |
|---|---|
| `CODE-QX-01` | `CP-01`–`CP-04`: question input, scenario and reveal behavior, authorized context and disclosure. |
| `CODE-QX-02` | `CP-02`, `CP-03`, `CP-05`, `CP-06`: original scenario, topology presentation and guided lesson. |
| `CODE-QX-03` | `CP-07`, `CP-08`: network-only text preview and explicitly reviewed export/save. |

`BE-05` produces a proposed service contract; `BE-H1` reviews it before consumers use it. `BE-08` produces paired evidence before `BE-H2` reviews it. Joint first-slice acceptance requires Code `CP-R2` and Backend `BE-08`/`BE-H2`; only then may the later repository-ingestion gate be considered. Acceptance does not approve later implementation or infrastructure execution.

## Blocking decisions and evidence

1. **Identity and authorization:** Establish the caller identity and active learning-project boundary, revocation and support for external agents. Verify and reconcile the reported read-only MCP mutation and prompt grant-check discrepancies; existing client labels are not enforcement.
2. **Protected context:** Prevent credentials, Terraform/OpenTofu state and state-derived summaries, and agent grant tokens from reaching AI context. The existing MCP architecture-context state summary is incompatible with this requirement. Define eligible progress fields; agents may receive task-relevant progress by default only within the active Learning project.
3. **Consent and revision:** Resolve project/provider/data-category remote-disclosure consent, its revocation and separate agent-write approvals. Define revision coverage for each relevant input; the existing top-level Terraform source revision is not a complete project revision.
4. **First export and content:** Review rights for user-provided questions and author the original scenario. Approve precise Azure network resources, provider/version, initial versus solution views, output, provenance, disclosure and destination before enabling export.
5. **Contracts and release evidence:** Choose and review the service protocol/client contract, limits and failure behavior; establish real Code/Backend revisions, owner responsibilities, installed-product accessibility and end-to-end security evidence.
6. **Later ingestion and retrieval:** Review source rights, endpoint and credential handling, content bounds, cache/retention and safe acquisition; measure exact/lexical retrieval against representative product/resource data before considering a semantic engine.

Unresolved choices must remain visible and block the dependent implementation or release, not be filled in implicitly. Security and performance targets in the drafts are proposals until measured and approved.

## Existing work and preservation

Discovery examined Code commit `a5ea542e501293db0e500e70b7dd43ddf26a4c54` and Backend commit `2129722b2f9ac31b29a6e3fb8df1d2e3224f69d9`. Refresh both handoffs and the canonical service protocol before work starts. Neither discovery checkout proves current packaged-product behavior.

Backend's private proof and its handoff update are merged in PRs #15 and #16, respectively. PR #15 does not wire the proof into public Stage 14 RPC. This Code documentation integration did not verify unrelated deployment tasks; preserve them and coordinate shared contracts through the named CloudForge Project integration owner. Do not infer completion of the integrated feature from the private proof.

## Review gate

The owner approved this handoff with its stated blockers. Approval of the document is not approval to implement, install dependencies, migrate data, open a PR or operate infrastructure. Any implementation requires separate explicit authorization after its relevant blockers, contracts and review gates are satisfied.
