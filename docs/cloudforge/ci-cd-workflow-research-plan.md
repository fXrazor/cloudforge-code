# Visual CI/CD workflows — research and specification brief

**Status:** Deferred research and planning. This document records a candidate direction from the supplied CloudLab Forge documentation and user-provided screenshot. It is not an approved feature specification, protocol change, implementation plan, or authorization to add runtime behavior.

## Objective

Investigate whether CloudForge should add a visual workflow for composing and observing infrastructure validation and deployment tasks. The goal is to make the sequence and approval boundaries understandable without requiring users to write pipeline YAML, while keeping administration and persistent resource use low.

The workflow view is a task/stage diagram, not a second cloud-resource topology. Keep architecture topology in the existing canvas and keep deployment resource operations in the list-first Deployment Center.

## Local evidence reviewed

The files below are user-supplied Brainboard documentation in `Z:\CLOUDLAB FORGE 3.0\docs`. Their currentness, completeness, and behavior against the live Brainboard product have not been independently verified.

| Documented area | Observation from the supplied docs | Source |
|---|---|---|
| Workflow composition | A workflow contains ordered stages; tasks within a stage may run in parallel. Tasks can have manual approvals, and some tasks can be configured to ignore failure for stage progression. | `automation/ci-cd-designer.md` |
| Infrastructure commands | The Terraform task documents validate, plan, apply, and destroy, with version selection, regex resource targeting, failure handling, and approvals. These options are reference material, not CloudForge requirements. | `automation/supported-plugins/terraform.md` |
| Checks and integrations | The docs list security, policy, cost-estimation, notification, and webhook plugins. The installed files include examples such as Checkov, OPA, Terrascan, tfsec, Trivy, Infracost, email, Teams, and Slack. | `automation/supported-plugins/` |
| Run history and output | Pipeline history shows status, a short ID, initiator, date, compact stage/task visualization, task output, and a stop action. The docs describe scheduled, pending, running, succeeded, failed, terminated, and manual states. | `automation/pipelines.md` |
| Reuse | Workflow templates can be created from a workflow and cloned to another architecture. | `automation/workflow-templates.md` |
| Runner operations | The self-hosted runner is described as organization-wide, with multiple runners, outbound API communication, token enrollment, configurable concurrency, and Docker Compose or Kubernetes installation. The documented Docker Compose example mounts the Docker socket. | `automation/self-hosted-runner/README.md`, `runner-docker-compose.md`, `runner-kubernetes.md` |
| Failure presentation | The screenshot supplied with the request shows a visual Plan task and a log panel with initialization output, file/line diagnostics, and a final non-zero exit status. It is UI evidence only; it does not establish Brainboard's internal execution design or validate the displayed Terraform failure. | User-provided screenshot |

## CloudForge boundaries to preserve

- The approved Stage 13 V1 is an app-scoped deployment coordinator with ephemeral supervised Terraform/OpenTofu workers. It supports exact-plan approval, safe capture, explicit run control, and dependency-aware batches; it is not a generic workflow engine.
- The existing validation Runner and deployment run lifecycle remain distinct. A workflow must call the appropriate validated service capability rather than treat a validation result as deployment authorization.
- A source edit, target/context change, stale plan, or changed dependency must invalidate the affected approval. Apply must remain bound to the exact reviewed plan and its captured inputs.
- Do not add a permanent service, user-managed container, or per-operation daemon merely to represent workflow nodes. Investigate low-administration local execution first; assess remote or self-hosted runners only if a stated workflow need requires them.
- Do not copy Brainboard's destroy, resource-targeting, arbitrary webhook, ignore-failure, or plugin behavior into CloudForge by default. Each has distinct safety and authorization implications.
- Preserve the list-first Deployment Center and resource-operation display. Pipeline visualization may show workflow stages and tasks, but must not duplicate the architecture graph or render every cloud resource again.
- Keep run output bounded, redacted, cursor-readable, cancellable where safe, and truthful about incomplete, interrupted, or unreconciled outcomes. Never invent progress or ETA.
- Treat provider form/catalog coverage as authoring assistance, not the set of Terraform configurations a workflow may validate or plan. A workflow must preserve and capture the complete supported source inputs, lock provider versions, surface incomplete coverage, and delegate provider semantics to the selected Terraform/OpenTofu engine. Data sources are a known first-class Studio gap; do not silently omit Terraform `data` blocks from workflow inputs or validation scope.
- Provider requirements and lock files are already inspectable by Backend dependency tooling, while the Studio canvas does not retain provider-version state and its scaffolder uses broad default constraints. Workflow inputs must use actual Terraform source and lock data, not infer versions from form metadata; the separate Studio plan tracks reconciling schema provenance and generated defaults.

## Provisional capability map — approval required before module specifications

This is a proposal for the Phase 0 review, not a settled decomposition. Confirm the boundaries and build order with the product owner before writing feature/module specs.

| Module id | Responsibility | Depends on |
|---|---|---|
| `workflow-definition` | Versioned stages, task definitions, ordering/parallelism, and explicit task configuration in a compact visual editor | — |
| `validation-tasks` | Use existing offline and future engine-backed validation capabilities as explicit workflow tasks with structured coverage/results | `workflow-definition`, Phase 3 validation Runner |
| `deployment-tasks` | Compose planning, approval, apply, and post-run reconciliation through the Stage 13 contract without bypassing exact-plan gates | `workflow-definition`, approved Phase 8/Stage 13 capabilities |
| `pipeline-observability` | Run history, stage/task status, bounded logs, cancellation, and recovery/reconciliation links | `validation-tasks`, `deployment-tasks` |
| `workflow-templates` | Reuse, version, scope, and safely update reviewed workflows across architectures | `workflow-definition`, persistence/identity decisions |
| `external-triggers` | Optional Git/PR/webhook/remote scheduling integration | Deferred; requires separate security, identity, and execution-host decisions |

Proposed order: approve the map → specify `workflow-definition` → build and verify validation/deployment task adapters as independently gated slices → add `pipeline-observability` → consider templates → assess external triggers separately. This does not imply a new microservice or approve any listed implementation.

## Research questions for the later investigation

1. **User need and scope:** Which workflows CloudForge users need first; whether the initial target is local manual runs, pull-request checks, scheduled jobs, or a mix; and what must continue after the desktop closes.
2. **Execution ownership:** How multiple CloudForge windows/apps coordinate runs, how the app-scoped coordinator is reused, and what the minimum-administration execution model is. Compare local ephemeral workers with optional remote/self-hosted execution without assuming Brainboard's organization-global runner model.
3. **Workflow semantics:** How ordered stages, parallel tasks, dependencies, concurrency limits, failure propagation, approvals, cancellation, idempotency, retries, and interrupted-run recovery should behave. Do not assume "ignore failure" or retry is safe for infrastructure operations.
4. **Validation contract:** Which checks are deterministic/offline, which require Terraform/OpenTofu or provider/module initialization, how check provenance and partial coverage are shown, and which outputs may gate planning or apply.
5. **Deployment handoff:** How a workflow binds a captured source revision, target/environment, backend/state identity, retained plan digest, approval, apply, and observed-state reconciliation. Confirm that workflow editing cannot weaken Stage 13 guarantees.
6. **Security and integrations:** Credential boundaries, approval identities, permissions, secret handling in logs/artifacts, plugin trust and versioning, network access, webhooks, and whether arbitrary user scripts are excluded from an initial release.
7. **Workflow persistence and reuse:** Per-architecture/workspace/team scope, schema versioning, import/export, template provenance, update/upgrade behavior, and conflict handling.
8. **Run history and resources:** Retention limits, local disk budgets, logs/artifact paging, cleanup under pressure, telemetry, CPU/memory bounds, and truthful status after restart or shutdown.
9. **UX and accessibility:** Task/stage layout, compact log panel, readable source diagnostics, resource list linkage, keyboard navigation, narrow layouts, reduced motion, and the distinction between workflow failures and resource findings.
10. **Product evidence:** Which Brainboard behaviors are valuable versus merely observed, and whether any user workflow requirements justify adding an optional managed runner or external trigger.

## Later research and approval sequence

1. Establish the canonical Brainboard documentation version and access date; verify current official documentation and record sources, observations, and unknowns. Treat the supplied local docs and screenshot as historical input, not proof of current service behavior.
2. Read the relevant CloudForge design, protocol, implementation, security, and handoff docs, especially the Backend `tasks/plan.md`, Stage 13 protocol, Code Phase 3/8/9 plans, Runner design, and the [provider form coverage and gap review](../../extensions/cloudforge/studio/research/provider-form-coverage.md). Map each proposed feature to existing capabilities or explicit gaps; distinguish the 4,271 captured resource forms from the 1,561 captured-but-not-first-class data-source schemas, and record provider configuration and engine-validation boundaries.
3. Produce an evidence ledger and update the provisional capability map. Mark each claim observed, inferred, unknown, or out of scope.
4. Review the capability map with the product owner. Do not write module specs before the module boundaries and build order are approved.
5. For each approved module, use the repo-local `reverse-engineer-anything` skill for evidence-based product/source investigation and `spec-driven-development` for the gated specification, human approval, implementation plan, and tasks. Stop at each approval gate.
6. Only after an approved spec and plan, revise the Backend protocol/fixtures where necessary and implement across separate Backend and Code worktrees. Keep Stage 13 compatibility, targeted verification, and installed Windows evidence explicit.

## Candidate V1 success criteria to validate during specification

- A user can understand the workflow's task order, parallel branches, approval gates, current step, and result without opening the architecture resource graph.
- Validation findings identify their check, scope, source/revision, coverage, and actionable location where available.
- Apply cannot start until the exact current plan is explicitly approved; stale inputs require a new plan and approval.
- Failure, cancellation, process exit, and incomplete coverage remain distinguishable; no success-shaped fallback hides a failed task.
- Logs and artifacts are bounded and redacted, and visible history survives the window changes required by the approved execution-lifetime model.
- The default design adds no continuously running user-managed infrastructure; any exception requires evidence and separate approval.

## Out of scope until separately researched and approved

- A generic third-party plugin marketplace or arbitrary shell/script tasks.
- Destroy, automatic apply, automatic retry of state-changing operations, or blind "continue on error".
- Resource-targeted planning as a normal workflow action.
- Git-provider triggers, scheduled cloud jobs, or a hosted control plane.
- Mandatory Docker/Kubernetes installation, a permanent self-hosted runner, or a second microservice fleet.
- A full duplicate resource topology in the workflow or deployment views.
