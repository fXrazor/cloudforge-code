# VS Code Agents Instructions

This file provides instructions for AI coding agents working with the VS Code codebase.

For detailed project overview, architecture, coding guidelines, and validation steps, see the [Copilot Instructions](.github/copilot-instructions.md).

Prefer `CancellationToken`/`CancellationTokenSource` internally and adapt `AbortSignal` only at native or third-party API boundaries; see the [cancellation guidance](.github/copilot-instructions.md#cancellation).

## CloudForge product

This repository owns the Windows Code OSS desktop, its built-in TypeScript extension, product identity, and installer. [CloudForge Backend](https://github.com/fXrazor/cloudforge-backend) owns the Rust service, workspace authorization, and guarded filesystem and process operations. The installer bundles the matching Rust executable as a child process supervised by Code OSS.

Start with [HANDOFF.md](HANDOFF.md) and the adjacent CloudForge Backend checkout at E:\CloudForge-Backend. Read the [backend handoff](E:/CloudForge-Backend/HANDOFF.md) and the [canonical service protocol](E:/CloudForge-Backend/docs/protocol/cloudforge-service-v1.md). A product build records the exact service commit, protocol version, architecture, and executable SHA-256 it packages.

Use the Node and pnpm versions pinned in this checkout. Install dependencies with `corepack pnpm install --frozen-lockfile`. Follow the upstream Copilot instructions for coding, layering, and targeted verification. Keep the two build toolchains independent. Use isolated worktrees for implementation and record the repository, branch, revision, file ownership, and checks in the handoff.

Prefer supported Workbench extension contributions for the UI. Keep workspace grants, guarded reads, and sensitive operations in Rust. Product work, the service protocol, and the installer proof need the approvals recorded in the handoff. Preserve the verified upstream baseline and existing work in the adjacent Rust checkout.

## Repository routing

- The shipped CloudForge product is one installable Code OSS desktop packaged with its Rust service. The repositories are separate source boundaries, not separate installed apps.
- New desktop UI, product UX, Workbench contributions, Code OSS product configuration, and installer work belong in this repository.
- Rust service and core changes belong in the adjacent CloudForge Backend repository at E:\CloudForge-Backend.
- The retired Tauri app is available for reference at the backend Git tag `tauri-final`. Shipped desktop behavior belongs in this Code OSS repository.
- Follow the current approval scope in the handoffs and canonical protocol.
- Cross-repository work requires one named integration owner. Keep desktop and Rust implementation in separate worktrees and coordinate only through the canonical protocol and recorded revision/manifest.

## Product source map and verification

Read the [repository map](docs/cloudforge/repository-map.md) and [service artifact staging guide](docs/cloudforge/service-artifact.md) for the additional build-tool work. The absolute local links above resolve from linked worktrees as well as the main checkout. The user's current explicit instructions supersede historical approval notes.

- Check the current branch, commit, and working tree before editing. Orca can supply an isolated worktree already; reuse it. Give parallel editing agents separate worktrees and scoped files. Preserve existing changes in the service checkout.
- Keep the pinned upstream baseline `7c72ad73f2ddda8ff3036e6e7ec7d6e1e5e7295e` (1.152, synced 20 Dec 2026; previous baseline `a3cabfed1ada486415b1d3b4fff66bb2d47771ac`, 1.148) identifiable. Test any upstream update as a separate change.
- Use the Node version in `.nvmrc` and pnpm version in `package.json`. Install dependencies only when needed, with `corepack pnpm install --frozen-lockfile`. Never share `node_modules` across worktrees.
- Use Context7 for current library, framework, SDK, API, and CLI documentation: resolve the library ID first, then query the specific concept. Source-only review of this fork can use the pinned implementation directly.
- Follow the upstream validation guidance below. Run the smallest checks appropriate to the change; documentation work does not require rebuilding Code OSS. Distinguish newly verified results from results inherited from another handoff.
- When you change what CloudForge's AI agents can do or how they edit the canvas, update their guides in the same change: see [When agents can do something new](docs/cloudforge/extending-our-agents.md#when-agents-can-do-something-new).
- Update `HANDOFF.md` with the branch/worktree, source revision, files changed, checks, remaining gaps, and exact next action. Product releases also record the Rust commit, protocol version, extension inventory, and installer checksum.

## One agent or several: where AI work belongs

Decided by the owner on 28 December 2026. Read this before you add or move an AI feature.

| Place | Job | Engine | Code |
| --- | --- | --- | --- |
| Chat in the workbench and the bar on the canvas | One agent leads: questions, building, changes, pages. It can give parts to the Reviewer, the Writer and others, who read and report | CloudForge Agent (our OpenCode) | `extensions/cloudforge/src/aiStudio`, `cloudforge-agent` |
| Quiz | A feature of the same engine | CloudForge Agent | `src/aiStudio/study*` |
| CloudForge Agents window | Everything with several agents: teams, Codex and Claude Code beside ours, one agent leading others, tasks that wait for each other, worktrees | CloudForge Orca | `cloudforge-orca`, `src/aiStudio/agents*.ts` |

- **Orchestration goes into CloudForge Agents and uses what Orca has.** Do not write a second task list, agent team, supervisor or scheduler for the chat. The chat points to the window instead.
- **The chat hands over parts, one level deep** (owner, 29 December 2026, decision 82). `cloudforge_ask_agents` runs up to four helpers that read and report. Only the leading agent changes the design. Do not let helpers edit, run commands or hand on.
- `cloudforge_project` is not orchestration. One agent writes the parts of one request at the same time, and one change comes out. Keep it that small.
- The programs a person has installed (OpenCode, Codex, Claude Code) connect in CloudForge Agents. Do not switch them off.
- People see the name "CloudForge Agents", never "Orca".

Reasons: decisions 73 and 82 in [agent-and-quiz-studio.md](docs/cloudforge/agent-and-quiz-studio.md). How the forks are kept up to date: [extending-our-agents.md](docs/cloudforge/extending-our-agents.md).

## Build, upgrade, and installer staging (`E:\CFStage`)

Always use `E:\CFStage` for desktop packaging, release service builds, upgrade staging, and installer outputs — **never** build or leave packaged desktop payloads (`VSCode-win32-x64`) or installers (`CloudForgeSetup-x64*.exe`) inside Orca worktrees on `E:`.

- **Desktop packaging worktrees & payloads:** stage clean packaging checkouts under `E:\CFStage\code-<shortsha>` (so `package-win32-x64.ps1` emits its sibling `E:\CFStage\VSCode-win32-x64`) and keep build logs in `E:\CFStage\`.
- **Installer destination prompt:** before copying or publishing a built installer, **always ask the user** where they want the installer placed (e.g., a new versioned file like `E:\CFStage\CloudForgeSetup-x64-<shortsha>.exe`, another folder, or overwriting the latest `E:\CFStage\CloudForgeSetup-x64.exe`).
- **Service release builds:** build/stage release `cloudforge-service.exe` under `E:\CFStage\svc-<shortsha>` / `E:\CFStage\service-<shortsha>`.
- **Dev upgrades & smoke:** use `E:\CFStage` for staged upgrade/smoke artifacts and record the exact `E:\CFStage` installer path, desktop commit, service commit, and SHA-256 checksums in `HANDOFF.md`.

## Repository skills

- For code changes, bug fixes, refactors, and reviews, use the repo-local [Ponytail skill](.agents/skills/ponytail/SKILL.md) at its default `full` level. Keep the solution small without skipping requested behavior, validation, tests, error handling, security, or accessibility.
- For new architecture or multi-file feature work, use the repo-local [spec-driven-development skill](.agents/skills/spec-driven-development/SKILL.md). Runner and visual workflow work must pass its capability-map and human-approval gates before module specs, implementation plans, tasks, or code.
- Use the repo-local [reverse-engineer-anything skill](.agents/skills/reverse-engineer-anything/SKILL.md) when conclusions depend on a shipped binary/package, decompilation, runtime evidence, or behavior not established by source. For complete source/documentation repositories, use normal repository tools; installing this skill does not register its optional REA MCP server.
- Before specialized work, check `.agents/skills/` and `.github/skills/` for a matching skill and use it when relevant. The [CloudForge icons skill](.agents/skills/cloudforge-icons/SKILL.md) and [launch skill](.agents/skills/launch/SKILL.md) cover product-specific assets and launch flows. Do not load unrelated skills or let skill guidance override the user's explicit scope or repository requirements.

## Icons and logos

CloudForge bundles the theSVG icon and logo library (about 6,300 brand logos, AWS/Azure/Google Cloud architecture icons and the official Kubernetes resource icons) in `extensions/cloudforge/studio/assets/icon-library/`. Before drawing, downloading or inventing an icon, search `index.json` there. The [cloudforge-icons skill](.agents/skills/cloudforge-icons/SKILL.md) explains the paths, search, licence rules and how to update it.

### CloudForge marks: editor tabs and activity bar (standard since 14 Dec 2026)

- Every CloudForge editor tab (webview `panel.iconPath`) uses a mark painted the canvas tab violet `#8B5CF6`, like the Infrastructure Studio and Restore Center tabs. Keep a `-purple.svg` copy beside the activity bar mark (for example `resources/deploy/deploy-mark-purple.svg`); never use `currentColor` for a tab icon.
- Activity bar icons stay uncoloured: VS Code masks them, so they show white in dark themes and black in light ones. The Restore clock is the one exception (always violet, Dale's choice).
- Crop every mark's `viewBox` to a square around the glyph's bounding box, so the drawing fills the whole icon slot.
- `extensions/cloudforge/test/editorTabIcons.test.ts` checks these rules.

## CloudForge canvas-first design rule

Continuously challenge persistent UI across every CloudForge workflow. A header, toolbar, panel, notification area or navigation section must directly support the current task. Otherwise make it contextual, collapsible, auto-hidden or removable. Prioritise canvas space and workflow efficiency over feature visibility. Keep essential actions keyboard discoverable and preserve focus when surfaces close.

Architecture Design View and Infrastructure Configuration View are projections of one architecture model and one semantic undo history. Renderer choice, viewport, selection and panel arrangement are presentation state. Never copy resource, configuration, dependency, validation or cost data into a second architecture for a different mode.

Canvas light/dark theme is independent of Architecture Design and Infrastructure Configuration rendering. Changing renderer must preserve the selected theme; theme and grid controls belong to presentation state and must not enter architecture undo history. Keep background grids subtle and adapt their spacing to zoom so they support orientation without competing with content.
