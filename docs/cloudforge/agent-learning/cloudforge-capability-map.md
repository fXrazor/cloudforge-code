# CloudForge agent and learning capability map

**Status:** Capability boundaries and initial specification order approved by the owner on 2026-12-02. This is not a specification or implementation approval.

**Handoff gate:** On 2026-12-02 the owner approved the module specifications as the requirements baseline for a draft engineering handoff, with unresolved decisions explicitly blocking dependent work. This does not approve the handoff or application implementation.

## Evidence and assumptions

Discovery reviewed Code commit `a5ea542e501293db0e500e70b7dd43ddf26a4c54` and Backend commit `2129722b2f9ac31b29a6e3fb8df1d2e3224f69d9`, plus current official documentation. The separately paused, unmerged Terraform synchronization work is not included in those baselines. Its later recorded decisions must be reconciled, not treated as absent.

CloudForge already has architecture-scoped learning records, data-only skills, provider configuration, project and Terraform import workflows, guarded architecture tools, and reviewable proposals. These are foundations, not proof of a complete Agent Builder, general knowledge retrieval, exam system, or repository learning pipeline. Preserve existing project and architecture ownership and existing supported workflows.

The user also requested a built-in backend AI logic layer for faster builds, responses and knowledge retrieval. Its exact build and latency goals, deployment constraints and data boundaries need clarification. Retrieval technology and any performance improvement remain unproven: do not assume a vector database, new service, specific provider, or that RAG makes responses faster.

The owner also requested an internal API that maps CloudForge for agents, aiming to reduce AI/token usage and improve speed. Investigate versioned, permission-scoped capability descriptions and targeted project context using existing contracts; validate any efficiency claim with measurements.

## Proposed modules

Dependencies describe specification boundaries, not a mandate for separate services, tables or sequential delivery of every feature. Existing capabilities may already satisfy parts of a dependency.

| Module ID | Responsibility | Depends on |
|---|---|---|
| `workspace-policy` | Project/workspace identity, Work and Learning operating contexts, approval and deterministic permissions, isolation and transitions. | Existing project and authorization foundations |
| `agent-context` | Agent profiles, bounded project-aware context, tool access, knowledge retrieval, provenance and measured performance. Evaluate existing systems before adding infrastructure. | `workspace-policy` |
| `agent-integrations` | Capability-negotiated integration with external agent harnesses; CloudForge retains authority over projects and domain operations. | `workspace-policy`, `agent-context` |
| `question-learning` | Authorized question intake, scenario analysis, classification, progressive hints, evidence and learning records. | `workspace-policy`, `agent-context` |
| `learning-labs` | Reviewable architecture proposals, isolated learning projects, exercises, cost and validation disclosures, and approved manual IaC export. | `workspace-policy`, `agent-context`, `question-learning` |
| `source-ingestion` | Controlled repository and document selection, provenance, licensing checks, inspection, bounded caching and revision-aware retrieval. | `workspace-policy`, `agent-context` |
| `repository-lessons` | Turn approved source snapshots into attributable lessons and, where supported, architecture and lab proposals. | `source-ingestion`, `question-learning`, `learning-labs` |

Security, privacy, accessibility, performance, and source governance apply to every module rather than being deferred to a final module.

## Proposed initial order

1. Establish workspace policy and the minimal context/tool boundaries.
2. Specify a small question-to-learning path: approved practice question, analysis, architecture preview, guided lesson and reviewed Terraform/OpenTofu export. Only supported scenarios and representations qualify; no automatic infrastructure operations.
3. Address repository ingestion and repository-derived lessons after the initial learning path. External agent integrations can be specified against the same approved boundaries without assuming harness equivalence.

This is a proposed specification order, not permission to implement. Per-module specifications, architectural decisions, and the engineering hand-off remain subject to their own review gates. The owner interview may change module boundaries or priorities.

## Cross-cutting boundaries and unresolved decisions

- **Owner decision, 2026-12-02:** Work and Learning modes should use a shared configurable workspace, rather than separate layouts.
- **Owner decision, 2026-12-02:** Certification paths should use a shared core with separately versioned content packages. Package format and governance remain open.
- **Owner decision, 2026-12-02:** Repository imports should default to an individual lesson; broader learning-path imports remain available.
- **Owner decision, 2026-12-02:** Learning progress should be local by default, with optional synchronization considered later.
- **Owner decision, 2026-12-02:** Agents should receive a CloudForge capability map and authorized project context by default, not unrestricted application source.
- **Owner decision, 2026-12-02:** Learning paths should use a curated foundation with AI-assisted personalization.
- **Owner decision, 2026-12-02:** Repository discovery should present official sources first, with community sources opt-in.
- **Owner decision, 2026-12-02:** Preserve imported infrastructure in its original language and offer reviewed conversion where supported.
- **Owner decision, 2026-12-02:** Require a budget acknowledgement for deployable laboratories; a budget is not a guaranteed spending limit.
- **Owner clarification, 2026-12-02:** Faster "build" means creating CloudForge projects and infrastructure artifacts, rather than compiling CloudForge itself.
- **Owner decision, 2026-12-02:** Notify users about source updates, but require user-initiated reanalysis and approval before updating projects.
- **Owner decision, 2026-12-02:** Allow users to save selected lessons for offline use.
- **Owner decision, 2026-12-02:** Learning from a Work project may use either a separate learning copy or a temporary read-only view, each requiring explicit approval.
- **Owner decision, 2026-12-02:** Credentials, Terraform state and agent grant tokens must always be excluded from AI context in the first version.
- **Owner decision, 2026-12-02:** Remote-model disclosure of authorized project content requires approval scoped to the project, provider and data categories; excluded sensitive data remains barred.
- **Owner decision, 2026-12-02:** The first question-to-export slice should accept a user-provided practice question and include an original AZ-104-aligned example, without copying official assessment questions.
- **Owner decision, 2026-12-02:** The first original example should cover Azure virtual-network connectivity; example lab values must remain clearly identified as proposals.
- **Owner decision, 2026-12-02:** After source selection, retrieve repository metadata and license evidence first; acquire lesson content only after scope and rights review.
- **Owner decision, 2026-12-02:** Initial Terraform export is limited to a new, reviewed Azure VNet example, not arbitrary conversion of imported infrastructure.
- **Owner decision, 2026-12-02:** The first export contains network resources only; scenario virtual machines are diagram-only and the export must not imply a complete reproduction.
- **Owner decision, 2026-12-02:** External agents may access learning progress by default within the learning project. Existing project-scope, data-minimization, protected-data exclusions and remote-disclosure requirements still apply.
- **Owner decision, 2026-12-02:** Learning projects may be shared as reviewed copies; progress is excluded by default. Credentials and state remain excluded.
- **Owner decision, 2026-12-02:** Start with conceptual exercises and consider simulation later.
- **Owner decision, 2026-12-02:** Block future deployable-lab handoff until a cost estimate is available; conceptual learning and non-deployable exports remain available.
- **Owner decision, 2026-12-02:** Agents may suggest deployment commands only after an explicit request; commands remain for manual review and are never automatically executed.
- Never automatically initialize, plan, apply or destroy infrastructure, execute imported scripts, or promote laboratory faults and credentials into professional projects.
- Treat repositories, documentation, models, skill metadata and tool results as untrusted. Do not equate public access with redistribution permission. Bind approvals to the specific action, target and revision.
- Preserve original question content separately from interpretations; respect exam restrictions and don't reveal answers against the chosen teaching mode.
- Represent unsupported and unverified architecture reconstruction explicitly; an architecture preview is not proof of deployment or source equivalence.
- Resolve the backend discovery's reported read-only-grant discrepancy before using existing grants as a security guarantee.
- Research the owner-interview questions against existing evidence before asking them individually; do not infer decisions from this map.

## Sources

- Product discovery: `extensions/cloudforge/src/learning/model.ts`, `extensions/cloudforge/src/project/controller.ts`, `extensions/cloudforge/src/ai/model.ts`, and `AGENTS.md` in Code at the revision above.
- Service discovery: `docs/protocol/cloudforge-service-v1.md`, `service/src/mcp_grants.rs`, `service/src/mcp_server.rs`, and `HANDOFF.md` in Backend at the revision above.
- Research: https://code.visualstudio.com/docs/agents/run/agent-harnesses ; https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-104 ; https://developer.hashicorp.com/terraform/cli/commands/validate ; https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository

Detailed evidence and limits are in the published product discovery, backend discovery, and agent and learning research reports.
