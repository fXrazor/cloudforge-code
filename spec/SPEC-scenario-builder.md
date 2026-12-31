# Spec: Universal Question → Interactive Canvas Scenario Builder (`scenario-builder`) — V1

## Objective

Bring CloudForge's original founding vision to life: take **any** cloud certification or architecture question (pasted or imported from a PDF — e.g., an AZ-104 question about VNet peering going offline or updating a peered VNet's IP address space, NSG rule evaluation, RBAC/locks, Storage firewalls, AWS VPC peering/TGW, GCP Shared VPC), understand what is happening under the hood, and automatically build an **interactive, visual sandbox scenario on the CloudForge canvas** so the learner can inspect every block, see *why* each answer works or fails, and test the change visually.

This replaces the old hardcoded 3-rule [studyLab.ts](file:///E:/Orca/CloudForge-Code/wrasse/extensions/cloudforge/src/learning/studyLab.ts) (which only supported NSG/Route Table/NAT Gateway → VNet region matching) and runs **completely isolated** from production Workbench Chat so it never pollutes or alters real projects.

**Users:** Anyone studying cloud architecture concepts via Learning Studio who wants to *see and explore* how a question's topology behaves under the hood instead of memorizing multiple-choice letters.

## Tech Stack

- **Scenario Pipeline (isolated orchestrator):** TypeScript module in `extensions/cloudforge/src/learningWorkbench/scenarioBuilder.ts` calling the user's connected AI model via CloudForge's existing model bridge (reusing OpenRouter / OpenAI / Anthropic / Google / Ollama — zero extra API setup) with a strict, narrow toolset:
  - **Read-only cloud grounding:** `cloudforge_knowledge` (powered by `hybrid-search`) + optional official docs (`searchKnowledge`) + the question's `exhibitFacts` (from `pdf-ingestion`).
  - **Deterministic Terraform validation:** `cloudforge-service` validation (`verify_hcl` / `design::review`) so every generated scenario produces **real, valid Terraform** with zero invented resource types or broken references.
- **Sandbox Materialization & Live Canvas:**
  - Materializes into a dedicated **isolated sandbox folder** under `<LOCALAPPDATA>\CloudForge\service\learning\scenarios\<scenario_id>\` (never inside the user's open production project!) and opens in CloudForge Studio Canvas side-by-side with the **Scenario Walkthrough** pane!
  - Uses existing Studio Canvas primitives: real provider resource blocks/icons, container nesting (Resource Groups / VNets / Subnets / VPCs), drawn connections (solid for active links, dashed/red for blocked/broken/disconnected paths), frames, and "Under the Hood" annotation sticky notes.

## Commands

Run from `E:\CloudForge-Backend\service`:

```powershell
rustfmt --edition 2024 --check src\study\scenario.rs src\study\mod.rs
cargo test --lib -j 2 study::scenario:: -- --test-threads=1
```

Run from `E:\Orca\CloudForge-Code\wrasse`:

```powershell
.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit
Set-Location extensions\cloudforge
node --experimental-strip-types --test test\scenarioBuilder.test.ts test\learningWorkbench.test.ts
```

## Project Structure

```text
# cloudforge-backend
service/src/study/
  scenario.rs                      → NEW: Sandbox scenario folder materialization (`<data>/learning/scenarios/<id>/`), deterministic HCL validation gate (reusing `live::build` / `design::review` checks), Before/After state switching, and cleanup/delete

# cloudforge-code
extensions/cloudforge/src/learningWorkbench/
  scenarioBuilder.ts               → NEW: Isolated 3-stage Scenario Builder pipeline:
                                       Stage 1 (Extract): Parse question + exhibitFacts into a structured `ScenarioBlueprint` (provider, resources, exact CIDRs/names/rules from question, assumed defaults clearly tagged, core cloud mechanism being tested)
                                       Stage 2 (Synthesize & Verify): Generate real HCL (`before` state + optional `after` fix state) grounded by `hybrid-search` (`cloudforge_knowledge`), validate deterministically in Rust (auto-retry up to 2x on schema/ref error)
                                       Stage 3 (Annotate & Layout): Generate clean non-overlapping canvas `layout.json` (reusing `autoLayout` / `boardQuality` rules) with "Under the Hood" callout notes, region/concept frames, and per-option walkthrough steps
  scenarioWalkthroughView.ts       → NEW: Side-by-side interactive Learning Walkthrough companion beside the live Studio Canvas:
                                       - **State Switcher:** `Before (Question State)` ↔ `After (Solution / Fixed State)` (updates the sandbox canvas in-place, zero tab reload!)
                                       - **Under the Hood:** Step-by-step trace of what happens in the cloud control/data plane (e.g. "1. VNet1 `10.0.0.0/16` is peered to VNet2 `10.1.0.0/16` → 2. Changing VNet1 address space puts peering in `Updating` / requires Sync (`RemoteAddressSpaceOutOfSync`) → 3. If the new CIDR overlaps VNet2, Azure rejects the update")
                                       - **Explore by Option:** Click Option A / B / C / D to highlight the exact blocks on the canvas involved in that option and see why it works or fails (spoiler-gated until the learner clicks Reveal or answers!)
                                       - **Click-to-Highlight:** Clicking any resource pill in the walkthrough pans & pulses that block on the live canvas
  test/scenarioBuilder.test.ts     → NEW: Tests blueprint parsing, spoiler gating (answer hidden in `Before` mode until revealed), HCL validation retry loop, annotation generation, and sandbox isolation
```

## Code Style & Interface Contracts

### `ScenarioPackage` (persisted in `learning-db` `scenarios` table)

```ts
export interface ScenarioAnnotation {
	readonly id: string;
	readonly targetAddress?: string;      // Terraform address to anchor beside, or free canvas callout
	readonly tone: 'concept' | 'warning' | 'broken' | 'fixed';
	readonly title: string;
	readonly body: string;
	readonly visibleIn: 'before' | 'after' | 'both';
}

export interface ScenarioOptionBreakdown {
	readonly label: string;               // "A", "B", "C", "D"
	readonly verdict: 'correct' | 'incorrect';
	readonly highlightAddresses: readonly string[];
	readonly underTheHood: string;        // Plain-English explanation of what actually happens
}

export interface ScenarioWalkthrough {
	readonly conceptTitle: string;        // e.g. "Azure VNet Peering & Address Space Changes"
	readonly mechanismSteps: readonly {
		readonly title: string;
		readonly detail: string;
		readonly highlightAddresses: readonly string[];
	}[];
	readonly madeUpAssumptions: readonly string[]; // Explicitly lists any CIDRs/names filled in because the question omitted them
	readonly options: readonly ScenarioOptionBreakdown[];
	readonly verifyCommands: readonly string[];    // Optional az / aws / gcloud CLI commands to verify in a real lab
}

export interface ScenarioPackage {
	readonly id: string;
	readonly questionId: string;
	readonly title: string;
	readonly provider: 'azurerm' | 'aws' | 'google' | 'kubernetes' | 'azuread';
	readonly beforeFiles: readonly { readonly fileName: string; readonly contents: string }[];
	readonly afterFiles?: readonly { readonly fileName: string; readonly contents: string }[];
	readonly annotations: readonly ScenarioAnnotation[];
	readonly walkthrough: ScenarioWalkthrough;
}
```

### Spoiler-Safety & "Clue Map First" Invariant (Dale's Original Study Flow)
- When a learner builds a scenario **before** answering or revealing the answer:
  - Canvas opens strictly in **`Before (Clue Map)`**: every resource named in the question (e.g., `td-BackupVault`, `td-RecoveryVault`, `td-CagayanContainer`, `td-BatangasBlob`, `td-AyalaApp`, `td-SamarSQL`) is placed on the canvas with its real CloudForge icon, region/resource-group frame, and a **spoiler-free "How This Resource Works" clue note** beside each resource (plus neutral dashed candidate lines where matching/association is being tested).
  - It **never** gives away the right option or writes the solution association blocks yet — the learner inspects the topology, reads the clues on each block, and works out the answer themselves.
  - Once the learner answers or clicks **Reveal Answer**, switching to **`After (Solution Lab)`** updates the open canvas in place: real Terraform solution/association blocks appear, winning connections light up solid, and ruled-out options explain *why* they do not fit under the hood.

### Example: Dale's AZ-104 VNet Peering / IP Space Scenario
1. Learner imports/pastes an AZ-104 question about updating `VNet1`'s address space while peered to `VNet2` (or peering status going `Disconnected`).
2. Clicks **Build Interactive Scenario** in Learning Studio.
3. In the background (isolated from production chat):
   - Extracts `VNet1`, `VNet2`, their CIDRs, subnets, resource groups, and bidirectional `azurerm_virtual_network_peering` blocks (plus any details from exhibit screenshots).
   - Validates the Terraform via `cloudforge-service` (zero broken types or refs).
   - Opens the sandbox Studio Canvas on the left with `VNet1` and `VNet2` cleanly laid out, peering links drawn, and "Under the Hood" callout notes explaining peering sync & non-overlap constraints — and the **Scenario Walkthrough** pane on the right with click-to-highlight steps and spoiler-gated **Before ↔ After** switching.
4. Saved automatically in `learning.db` so reopening that question later opens the scenario instantly in `< 1 s` without re-running the AI!

## Testing Strategy

- **Backend tests (`study::scenario::tests`):**
  - Sandbox folder isolation: verify scenario files write ONLY under `<data>/learning/scenarios/<id>/`, reject path traversal, and never touch active user workspace folders.
  - Validation gate: verify invalid Terraform in `beforeFiles` / `afterFiles` is rejected with actionable schema/ref errors before saving.
- **Desktop tests (`test/scenarioBuilder.test.ts`):**
  - End-to-end mocked model pipeline covering 3 diverse cloud scenarios (Azure VNet peering IP space update, AWS VPC/Security Group routing, GCP IAM/Shared VPC) verifying:
    - Exact question details preserved and missing defaults explicitly listed in `madeUpAssumptions`.
    - Validation retry loop fixes a bad HCL draft and succeeds on attempt 2.
    - Spoiler-safety: `Before` mode omits `after`-only annotations and hides option verdicts until `revealed === true`.
    - Switching `Before` ↔ `After` updates the open Studio canvas in place (no tab close/reopen).
    - Re-opening an already-built scenario loads instantaneously from `learning-db` without calling the model again.

## Boundaries

- **Always:**
  - Materialize scenarios strictly inside CloudForge's isolated `<data>/learning/scenarios/` sandbox (never inside the user's open production Terraform project unless the user later clicks an explicit "Copy to project…" action).
  - Ground every scenario with `hybrid-search` (`cloudforge_knowledge`) and validate generated HCL deterministically via `cloudforge-service` before opening the canvas.
  - Mark every assumed value (e.g. invented CIDRs or subnet names not stated in the question) explicitly in comments and `madeUpAssumptions`.
  - Respect spoiler gating when the answer has not yet been revealed.
- **Ask first:**
  - Adding an explicit "Deploy sandbox to my live cloud account" button (V1 scenarios are purely local visual/code learning sandboxes — never deployed automatically).
- **Never:**
  - Route Scenario Builder through general Workbench Chat or load production project files/secrets into the scenario prompt.
  - Allow generated scenarios to run shell commands, `terraform apply`, or modify any user `.tf` file outside the sandbox.
  - Re-introduce hardcoded per-service templates that only work for 3 resource types.

## Success Criteria

1. Clicking **Build Interactive Scenario** works on *any* cloud question across Azure, AWS, GCP, Kubernetes, and Entra ID — including VNet peering / IP address space changes, NSG/firewall rules, RBAC/IAM, Load Balancers, Storage, and multi-VPC topologies.
2. Every built scenario opens cleanly on the live Studio Canvas with validated Terraform, zero overlapping blocks (`boardQuality` clean), and visual "Under the Hood" annotations — while leaving the user's active production project completely untouched.
3. Spoiler-safe **Before ↔ After** switching updates the live canvas in place with zero tab reload, and clicking any resource in the Walkthrough highlights it on the canvas.
4. Built scenarios are cached in `learning.db` and reopen instantly without burning AI tokens again.
5. All `study::scenario::tests`, `scenarioBuilder.test.ts`, and `tsc --noEmit` checks pass.

## Out of Scope (Deferred)

- **V2:** Interactive "What-If" live mutation challenges where the learner drags/edits a block on the sandbox canvas and CloudForge grades whether their edit fixes the scenario (e.g. resolving a CIDR overlap or fixing an NSG rule priority).
- **V2:** Exporting a Learning Scenario into a normal CloudForge project architecture ("Promote to project…").

## Open Questions

None — ready for approval.
