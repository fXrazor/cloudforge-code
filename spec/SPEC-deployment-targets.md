# Verify deployment targets for one architecture

Approved by the owner · 14 December 2026 · Module 1 of the [approved order](capability-map.md#deployment-targets-and-state-safety)

## Outcome

An operator opening Plan or Plan destroy from Studio, a command or Deployment Center can see which account and location each operation will reach, how the inputs were chosen and what remains uncertain. A managed deployment cannot proceed on the strength of a project label, current SDK selection or masked account name. This applies to existing code imported into Studio as well as generated code.

## Scope and behavior

- Rust derives the used provider configuration set from granted root and module sources, provider source addresses, aliases, module provider maps, data reads and relevant prior state. Include state-only deletion and replacement. Track source locations for correction. Distinguish an inherited default, an explicitly mapped alias and an implied empty default. Resolve only the credentials actually required. An alias-only root can succeed without signing in a default it never uses.
- For every used binding, verify the identity that the engine will actually use. Resolve Azure cloud, tenant, subscription where applicable and principal, AWS partition, account and effective role, Google scope, project where applicable and principal including impersonation. Account for provider and resource overrides, provider versions, global, regional and zonal scope. Preserve multiple destinations in a single plan. Treat directory-only operations separately. A verified sign-in that cannot be tied to the provider's credential source is insufficient.
- Use one service review for linked variables, project and scoped protected inputs, declarations, auto-loaded files and the explicitly selected file. Determine precedence for the chosen engine. A validated link satisfies a required alias input. Reject competing assignments to managed identity inputs, including automatic or selected files, conflicting defaults that change the effective target, normalized name collisions and credentials from an unexpected source. Do not silently edit HCL or tfvars. Ordinary unprotected overrides show the winning source. A declared null fallback alone is not a competing identity.
- When a target comes from a literal or ordinary variable, require agreement with a verified authorized binding. A missing link, inaccessible module, unsupported provider behavior, unresolvable expression, ambiguous default, mismatched account or incomplete graph blocks a managed cloud plan. Keep editing and non-deploying diagnostics available. Permit proven local-only roots without cloud connections. An empty provider list alone proves nothing.
- Check before any credentialed deployment plan or refresh and reconcile with the engine plan before offering approval. Reject disagreement or incomplete evidence. Recheck the same identities before apply. Changes to the selection, root, bindings, account, granted scope or relevant inputs invalidate the review. Reject late discovery responses from previous selections.

## Operator experience

Show a compact summary in the existing Deployment Center with expandable rows grouped by provider configuration. Show alias, masked account and directory or role, resource locations, operation counts when available, workspace, chosen file and blockers. Distinguish verified, local-only and unresolved in text. Never call an unverified run local. Provide keyboard actions to open the contributing file or account and restore focus after correction. Keep Studio and native confirmation consistent with this review.

Plan, replan and destroy must retain the same reviewed file or explicitly require reselection. A standalone command with no prior selection shows the automatic sources and requires review. Switching the resource palette never rewrites existing bindings. Discovery and availability hints must identify their account scope and distinguish offline data. A default account's discovery cannot validate another alias.

## Ownership and verification

The [shared stack, executable commands, conventions, example and boundaries](capability-map.md#shared-requirements-for-the-two-deployment-safety-specifications) apply. Desktop owns `extensions/cloudforge/src/extension.ts`, `src/sidePanel/model.ts` and `src/deploy/` within that extension, its Studio review surfaces and the Electron main confirmation. Backend owns `service/src/inputs.rs`, `cloud_connections.rs`, `credentials.rs`, `main.rs` and `deploy.rs` under the service source tree, plus the canonical protocol and fixtures. Rust alone handles sensitive resolution. The host may display a safe summary and forward opaque references.

Acceptance requires deterministic service fixtures, host and Studio tests, and disposable Terraform and OpenTofu plan comparisons.

| Case | Required observation |
| --- | --- |
| Generated `azurerm.west` with only its alias linked | The link satisfies `west_subscription_id`. No spurious default target. An expired unused alias has no effect. |
| Add a different subscription in an auto file or explicit `west.tfvars` | The review names both sources, blocks before a cloud plan and offers correction. Removing the override restores eligibility. |
| `dr-east` plus `dr_east`, case collision on Windows, protected collision | Reject before environment construction. No values in diagnostics. |
| Two Azure directories with similarly named subscriptions, AWS role change or Google impersonation mismatch | Show distinct safe bindings. A wrong principal or destination blocks even when display text matches. |
| Aliased module, data-only use, orphaned state resource, cross-provider root and global or overridden location | Every used scope is represented or has a specific blocker. No default fallback. |
| Link listing fails, links disabled, unknown module, built-in-only root | Unverified cloud use is blocked. Proven local roots remain usable. |
| Replan from another surface, switch account during discovery, then review destroy | Preserve the input selection, ignore stale results and require new review on changes. Keyboard focus returns to the relevant row. |

**Always** minimize credential exposure. **Ask first** before changing the canonical service contract or adding authentication methods. **Never** solve a conflict by silently overriding code or exporting credentials. Out of scope are new sign-in flows, automatic account migration, batch execution and support for arbitrary executable provider logic. No unresolved product questions. Unsupported configurations stay explicitly blocked pending evidence.
