# Unified Studio AI

Approved order and dependencies

1. **context-graph** From the saved graph, rank explicitly named and selected nodes, direct edges and relevant addresses. Bound context size and describe omissions. Keep private diagnostics out of MCP. Depends on the saved graph.
1. **shared-conversations** Use one host controller per window. Scope architecture questions to provider and revision. Cancel stale turns. Preserve history in memory for this session. Depends on context-graph.
1. **embedded-assistant** Open the bottom composer beside icon-only Save. Show selection, context estimate, answers, design actions and an optional history rail. Restore keyboard focus on close. Depends on shared-conversations.
1. **agent-consolidation** Keep one architecture view. Route legacy entry points to Studio and keep general coding chat separate. Depends on embedded-assistant.

Verify each in extensions/cloudforge with node --test "test/*.test.ts", ../../node_modules/.bin/tsc6.cmd --noEmit, node esbuild.mts and node esbuild.webview.mts. In studio run corepack pnpm check and corepack pnpm test. In cloudforge-context run bun test. Exercise selection, keyboard, history, consent and stale revision handling on the staged desktop.

## Coordinated design

After consent, Plan, build and review runs three separate calls with the selected provider. The planner lists up to 32 new addresses. CloudForge looks up required schema arguments once per resource type. The builder returns Terraform and per-resource rationale. The three roles share a single retry for an invalid plan, incomplete build or unreadable assessment. An explicit rejection is final for that draft. The reviewer checks the brief against generated Terraform. A negative or unclear assessment stops the draft. Preserve existing files, verify the change set through the service and compare the projected resources with the explanations before offering submission for human review.

Verify with a new Azure lab resource group, a virtual network and standalone web and data subnets. Inspect both subnet references and every rationale. Check that the proposal stays pending and the source revision is unchanged. Include a lighter native model, a failed review and an existing guided.tf in coverage.

Graph excerpts use up to 24 addresses and 12 links in 3,600 characters. The token estimate covers only this excerpt. Questions can also include three clipped exchanges. Changing the provider or saved architecture revision resets the conversation. External clients can use an explicitly shared MCP graph. Native design roles have no direct tool access and do not require an Orca daemon.

With [local Orca coordination](SPEC-studio-orca.md) enabled, a dedicated local Run gates the same three roles. Users choose the native provider for each role before sharing. CloudForge checks the selected architecture revision and records only generic task names and status in Orca. Native mode still works without Orca. Since 23 December 2026 the runs use the Orca server that CloudForge ships, so no separate Orca app is needed.
