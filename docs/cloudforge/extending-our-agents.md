# Extending CloudForge's agents

CloudForge owns two forks. Both stay close to the original project, so that new versions can be merged and our own part stays small.

| | Ours | Original | What it does in CloudForge |
| --- | --- | --- | --- |
| CloudForge Agent | fXrazor/cloudforge-agent, branch `dev` | OpenCode, `anomalyco/opencode` `dev` | The engine behind the AI chat, the canvas AI and "CloudForge Agent" in the agents window |
| CloudForge Orca | fXrazor/cloudforge-orca, branch `main` | Orca, `stablyai/orca` `main` | The window with several agents beside each other |

People who use CloudForge see "CloudForge Agents", never the name Orca. Licence notices keep the original names. Inside the code the names `orca`, `orcad` and `ORCA_EDITION` stay: changing them would make every merge from the original a conflict.

## Which fork a feature belongs in

One agent at work is CloudForge Agent, in the chat. Several agents beside each other, one leading others, Codex or Claude Code taking part: that is CloudForge Orca, in the CloudForge Agents window, with what Orca has for it. Do not build a second orchestrator in the chat (decision 73).

## What to change where

| I want to | Change | Needs a build of the engine? |
| --- | --- | --- |
| Add an agent for myself | Agent settings, "Add an agent". It is one Markdown file in OpenCode's format, in the `my-agents` folder. Agents written for OpenCode can be copied in. | No |
| Add an agent for everyone | `agents` in cloudforge-agent `packages/cloudforge-plugin/index.ts` | Yes |
| Add know-how | A folder with a `SKILL.md` in `packages/cloudforge-plugin/skills/`. A `workflows.json` beside it adds steps to CloudForge Superpower. | Yes |
| Add a tool that reads the project | `packages/cloudforge-context` | Yes |
| Add a tool that changes the project | The Rust service, `service/src/live/`. It has to end in a change a person applies. | Service |
| Change what CloudForge does before the model gets a message, or what is drawn while it writes | cloudforge-agent `packages/cloudforge-plugin/door.ts`, `src/aiStudio/directBuild.ts` and `buildDraft.ts` in `extensions/cloudforge` | Yes |
| Add what the provider schemas do not say: name rules, what goes with what, how many | Service `src/design/facts.json`, and a check in `src/design/review.rs` | Service |
| Change what counts as hard to read on the canvas | `studio/src/boardQuality.ts`, and the sentence for agents in `agentCanvas.ts` | No |
| Change how a whole project is built | cloudforge-agent `packages/cloudforge-plugin/project.ts`, service `src/live/parts.rs` | Both |
| Add a provider of models | `src/ai/providerRuntime.ts` and `src/ai/model.ts` in `extensions/cloudforge` | No |
| Change which OpenRouter models are offered | `src/ai/openRouter.ts`. A person chooses their own with "Choose models". | No |
| Change the look of the agents window | CloudForge Orca `src/renderer/src/lib/edition/` and `cloudforge-edition.css` | Agents bundle |

## When agents can do something new

An agent only uses what it is told about, and the next agent session only knows what is written down. A change to what agents can do, or to how CloudForge treats their work, is finished when these say so too, in the same change:

1. The description of the tool in the service (`service/src/mcp_server.rs`), and its guide (`render_guide_markdown`) when the way of working changes. Every model reads these. A new canvas ability belongs in the abilities map, so that `cloudforge_live_canvas` with op "how" finds it; `node scripts/canvas-abilities.ts <file>` in `studio` writes `canvas-abilities.json` of cloudforge-agent. Agents in the Agents window start with `INSTRUCTIONS` only: keep it under 2 KB, with what matters first.
2. The skill it belongs to in cloudforge-agent `packages/cloudforge-plugin/skills/`: `cloudforge-mcp-workflow` for building, `cloudforge-live-editing` for work on one canvas, `cloudforge-visual-layout` for how it should look.
3. [agent-and-quiz-studio.md](agent-and-quiz-studio.md): where it is, why, and what it measured.
4. When templates, provider schemas, or reviewed modules change, refresh the bundled local search vectors in `cloudforge-backend/service`: `cargo test --lib -j 2 knowledge::recall::tests::write_the_vectors -- --ignored --nocapture` and `cargo test --lib -j 2 knowledge::catalogue::tests::write_the_directions -- --ignored --nocapture`, and keep `service/src/knowledge/normalize.rs` shorthands in sync with any new common acronyms.
5. The top of `HANDOFF.md`: state, branch and what was not tried.

Try it with a small free model as well. What a large model guesses right, a small one has to be told.

## Rules that keep merging easy

1. In cloudforge-agent, write only in `packages/cloudforge`, `packages/cloudforge-context` and `packages/cloudforge-plugin`. Use OpenCode's plugin hooks and config, not changes to its core.
2. In CloudForge Orca, keep differences behind `ORCA_EDITION=cloudforge` and in the `edition` folder.
3. Keys of models never go to the engine. It asks through the bridge in `modelBridge.ts`.
4. An agent file from somewhere else is text a stranger wrote. It can switch tools off, never on, and Terraform still changes only through CloudForge's own checks and, when something is taken out, a person's yes.

## Taking in a new version

OpenCode, about once a month:

```sh
git remote add upstream https://github.com/anomalyco/opencode   # once
git fetch upstream dev && git merge upstream/dev
bun install
bun test                       # in packages/cloudforge, cloudforge-context and cloudforge-plugin
bun run typecheck
```

Then, in `packages/cloudforge`, `bun run build`, `bun run bundle` and `bun run smoke`. The README there lists the four places that a new version can break.

Orca:

```sh
git fetch --unshallow          # only in a shallow clone, otherwise the merge has no common history
git remote add upstream https://github.com/stablyai/orca        # once
git fetch upstream main && git merge upstream/main
pnpm install && pnpm tc:web
pnpm run build:cloudforge-agents
```

Last taken in: 28 December 2026, `e299b6c6f8`. The conflicts were in four files that hold a line of ours: the terminal projection, `i18n.ts`, the agent catalogue and `web/main.tsx`. Afterwards start the bundle and let one agent start another (`orca orchestration worker-start --environment local --spec "Say hello" --worktree current --agent opencode2` in a terminal of the window), because the build does not show whether the engine and Orca still understand each other.

Merge, never rebase: other threads and people have these branches. An installer needs matching versions of all four repositories.

## OpenRouter

- The list of models with their prices is read from OpenRouter when it is connected and again after 12 hours. Nothing in it is written into the code, so new models appear by themselves. By default all tool-capable models (paid, free, and `openrouter/auto`) are offered; a person can narrow the list with "Choose models".
- `cloudforge.ai.openRouter.routing`: `balanced` (OpenRouter decides), `fastest` or `cheapest`.
- `cloudforge.ai.openRouter.privateOnly`: only providers that do not keep or train on what is sent. On from the start.
- "Skills and tokens" in Agent settings: what each message carries, with a switch for every installed skill and tool. A new skill in `packages/cloudforge-plugin/skills` appears there by itself. A new tool of the service appears under "Other tools" until it is added to `TOOL_GROUPS` in `aiStudio/agentParts.ts`.
- "Helper model" in Agent settings: the Builders can use a quicker or cheaper model than the chat. CloudForge asks once per architecture before that model reads it.

## Measuring

The speed test runs the real engine and the real service with a stand-in for the model that has a fixed speed, so numbers from two days can be compared. It is in the project files under `whole-projects/harness`. Results: [agent-and-quiz-studio.md](agent-and-quiz-studio.md), "Building speed".
