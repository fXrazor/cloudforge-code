# CloudForge Windows x64 Installer

## Desktop release version

Use `cloudforgeVersion` in the repository root product.json as the single CloudForge release number. The current development release is 0.1.0. Use three decimal components. Bump the patch for fixes or the minor for a new pre-1.0 feature release. Moving to 1.0 requires a separate release decision.

The root package.json version tracks Code OSS. Packaging retains it in the generated product.json version field for the extension API. The generated application package.json uses the CloudForge number, which also stamps the Windows executable. Setup takes its version from the staged product and rejects a mismatch. The packaging script checks these fields before staging the service. Extension, Terraform provider, template and Rust protocol versions have independent lifecycles.

Treat migration from the former 1.148.0 label as an explicit upgrade test. Windows tools may order 0.1.0 below that earlier label. Preserve existing installation identity and profiles. Test an isolated upgrade, CLI version, About and extension activation before distribution. A development extension update alone cannot change shell branding.

Use PowerShell 7 on Windows x64. Use the repository's pinned Node and pnpm and run `corepack pnpm install --frozen-lockfile` in this worktree. Install the C++ x64 build prerequisites and the Windows SDK listed in the baseline handoff. Run packaging from a clean checkout of `E:\CloudForge-Code` directly under `E:\CFStage`, for example `E:\CFStage\code-<shortsha>`. Gulp writes `E:\CFStage\VSCode-win32-x64` beside it. Keep logs in `E:\CFStage`. The installer stays in the staged checkout until the user chooses a destination. Ask before copying or overwriting `E:\CFStage\CloudForgeSetup-x64.exe`.

Build `cloudforge-service.exe` from a recorded CloudForge Rust commit using the [locked service build](E:/CloudForge-Backend/service/README.md) under `E:\CFStage`. Pass the exact commit and executable SHA-256 to the installer script.

```powershell
.\build\cloudforge\package-win32-x64.ps1 -ServiceExecutable <path-to-cloudforge-service.exe> -ServiceCommit <rust-git-sha> -ServiceSha256 <exe-sha256>
```

The script verifies the service hash and fetches the [JavaScript Debugger 1.151.0 VSIX](https://github.com/microsoft/vscode-js-debug/releases/tag/v1.151.0) when the archive is absent. The upstream extension bundle checks the pinned archive digest and installs its extracted files with the MIT license and third-party notices. JSON Crack (`AykutSarac.jsoncrack-vscode`, MIT, works offline) ships as a built-in JSON graph viewer once it is pinned. Pin it once with `node build/cloudforge/pinOpenVsx.ts` (newest Open VSX version, or `--version <v>`; `--vsix <file>` pins an archive you already have). The script downloads the VSIX to `.build/cloudforge/`, checks its manifest id, version, MIT licence and licence file, and writes the `builtInExtensions` entry with its SHA-256 to `product.json`; commit that change. The installer script then fetches the same archive from Open VSX when it is absent, checks the digest, and checks that the packaged extension carries its MIT licence. Without the entry it warns and packages without JSON Crack. The Windows icon comes from `assets/branding/icon.ico` in the CloudForge Rust repository.

The script packages the desktop in the sibling `VSCode-win32-x64` directory. It then uses the [service stager](../../docs/cloudforge/service-artifact.md) to stage the executable and runtime manifest under `resources/app/cloudforge-service/`; a reused payload's previous service is replaced only if that directory holds nothing else. Immediately before the Inno tasks, the stager's `--verify` mode rechecks the staged folder against the pinned digest, service commit, protocol, and desktop commit. The script then makes the per-user Inno installer at `.build/win32-x64/user-setup/CloudForgeSetup-x64.exe` (when `product.json` declares `applicationName: "cloudforge"`). It prints the installer SHA-256 and the exact desktop and service revisions. `-UseBuiltDesktop` reuses a previously assembled desktop from the current source revision. Pass `-SignCertificateThumbprint` and `-RequireSignedService` for Authenticode-signed builds.

AI Studio has two programs of its own, each built in its own repository and passed as a folder:

| Parameter | Built with | Goes to |
| --- | --- | --- |
| `-AgentEngineDir` | `bun run build` and `bun run bundle` in `packages/cloudforge` of cloudforge-agent, folder `dist` | `resources/app/cloudforge-agent` |
| `-AgentStudioDir` | `pnpm run build:cloudforge-agents` in cloudforge-orca (`E:\cloudforge-orca`), on Windows, after the steps in [Build and package](../../docs/cloudforge/agent-and-quiz-studio.md#build-and-package) | `resources/app/cloudforge-agents` |

Before Inno runs, `checkAiStudio.ts` starts both from the staged application: the Architect has to read a small architecture with CloudForge's tools and answer (a stand-in model on this computer replies), and the Agents tab's server has to serve its page. Packaging stops when either does not. Run the same check on an installed copy with `node build/cloudforge/checkAiStudio.ts "$env:LOCALAPPDATA\Programs\CloudForge\resources\app" --require engine,agents`.

On launch, the packaged **CloudForge** desktop verifies the staged service manifest and SHA-256 digest and negotiates protocol version 1 over private stdio, powering Studio Architecture Canvas, Terraform/OpenTofu language intelligence, offline mirror readiness, guarded draft saves, and local engine validate/plan capture.

## Development service updates

`dev-update.ps1 -ServiceOnly` uses `E:\CloudForge-Backend` by default. Pass `-ServiceRepo` to select a paired worktree. The updater builds under `E:\CFStage\svc-<shortsha>` and reads the executable from that build directory.
