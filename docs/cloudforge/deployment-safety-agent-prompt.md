Take over CloudForge deployment safety as the integration owner across both repositories.

Desktop    https://github.com/fXrazor/cloudforge-code
Backend    https://github.com/fXrazor/cloudforge-backend

Fetch origin/main in both repositories. Use a separate clean worktree based on each current main, or reuse an isolated checkout that includes the handoff. Check branch, HEAD and status in both. Preserve unrelated work. Read both AGENTS.md and HANDOFF.md files, the backend docs/protocol/cloudforge-service-v1.md and the following desktop documents.

- docs/cloudforge/deployment-scope-audit.md
- spec/capability-map.md under Deployment targets and state safety
- spec/SPEC-deployment-targets.md
- spec/SPEC-deployment-state-safety.md

The owner approved the map and both specs on 14 December 2026. Do not reopen those decisions. Take both modules through implementation and verification in the approved order. The next step is implementation planning under the repository workflow. Preserve the existing unrelated desktop tasks and the backend Stage 13 plan. Present the new plan together with any necessary protocol, fixture or durable ownership storage decisions for review before coding.

1. Verify the effective deployment targets. Start with a regression test for the generated azurerm.west alias. The linked west_subscription_id currently appears missing, and a competing tfvars assignment clears the warning. Rust must verify actual provider, module, alias, identity and region bindings, detect conflicts and block unverified destinations. Keep the same reviewed input selection across Studio, Deployment Center, replan and destroy. Show actionable, masked details in the existing UI.
2. Verify local state ownership and bind approval to the exact saved plan. Cover custom paths, named workspaces, conflicting roots and two service processes. Reject ambiguous ownership and stale or replayed approvals. Keep engine locking, refresh and native confirmation intact.

Use disposable roots, simulated identities and a fake apply worker. Compare Terraform and OpenTofu plans. Run the focused tests and verification commands in the approved specs and map. The previous audit results are a baseline only. Record fresh evidence, paired revisions, changed files and remaining limitations in both handoffs.

Keep this work to the two approved safety modules. Leave shared orchestration and architecture batches for later. No live cloud operations, remote state changes, installer build, merge or push under this handoff.
