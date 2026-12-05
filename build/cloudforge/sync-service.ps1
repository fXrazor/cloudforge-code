# Copyright (c) Microsoft Corporation. All rights reserved.
# Licensed under the MIT License. See LICENSE.txt in the project root for license information.
#
# sync-service.ps1 — hot-swap the Rust service into an installed desktop (rolling update)
# --------------------------------------------------------------------------------------
# PURPOSE
#   Backend changes live in the Rust service (cloudforge-service.exe), a child process the desktop
#   launches and verifies at startup against a signed manifest (serviceCommit + protocolVersion +
#   architecture + sha256). You cannot just copy a new exe in: the manifest must be rewritten to
#   match the new bytes, or the desktop rejects the service at launch. This script builds the Rust
#   service with its commit stamped in and re-stages it (exe + matching manifest) into an already
#   installed CloudForge, so you can restart the app and run the new backend in seconds — no
#   installer rebuild.
#
#   It does NOT touch the desktop core or user data. It is a developer convenience for your own
#   installed app, not a release mechanism.
#
# HARD LIMIT — PROTOCOL VERSION
#   The desktop is built against one service protocol version. A same-protocol backend change
#   hot-swaps fine. If a change BUMPS the protocol version, the desktop core must be rebuilt and
#   reinstalled — this script cannot bridge that. The default protocol is 1; override with
#   -Protocol only when you know the desktop core already speaks it.
#
# USAGE
#   From the repository root (defaults match the local gate-b backend checkout):
#     pwsh build/cloudforge/sync-service.ps1
#     pwsh build/cloudforge/sync-service.ps1 -ServiceRepo 'Z:\CloudForge-Backend'
#     pwsh build/cloudforge/sync-service.ps1 -SkipBuild                 # stage an already-built exe
#     pwsh build/cloudforge/sync-service.ps1 -DryRun                    # show the plan, change nothing
#
#   After it finishes, FULLY QUIT and relaunch CloudForge (the service is a child process, so a
#   window reload / Ctrl+R is not enough).
#
# WHAT IT DOES
#   1. cargo build --release --locked  (with CLOUDFORGE_SERVICE_COMMIT=<service commit>)
#   2. node build/cloudforge/serviceArtifact.ts --artifact <exe> --sha256 <sha> --service-commit
#      <commit> --protocol <n> --desktop-commit <desktop commit> --app-directory <installed app>
#      (stages cloudforge-service.exe + manifest.json, then verifies the staged bytes)
#
# REMOVAL / ROLLBACK (for release: others may need to undo this tooling)
#   This script is standalone and self-contained. To remove it entirely:
#     1. Delete this file (build/cloudforge/sync-service.ps1).
#     2. Nothing else references it — no package.json script, no gulp task, no installer hook.
#   To undo a hot-swap already applied to an installed app, reinstall the released
#   CloudForgeSetup-x64.exe (it replaces resources\app\cloudforge-service as a unit), or run this
#   script again after checking out the desired backend revision.
#
# REQUIREMENTS
#   Rust toolchain (cargo/rustc on PATH), Node + pnpm, the repo's root node_modules installed, a
#   CloudForge-Backend checkout, and an installed CloudForge (default %LOCALAPPDATA%\Programs\CloudForge).

[CmdletBinding()]
param(
    # CloudForge-Backend checkout that holds service\Cargo.toml.
    [string]$ServiceRepo = 'E:\Orca\CloudForge-Backend',
    # Installed app root that contains resources\app.
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\CloudForge'),
    # Service protocol version the desktop core speaks. Only change if you know it matches.
    [int]$Protocol = 1,
    # Stage an already-built service exe without running cargo first.
    [switch]$SkipBuild,
    # Report the plan and resolved paths without building or staging.
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).ProviderPath
$appDir = Join-Path $InstallDir 'resources/app'
$serviceManifest = Join-Path $ServiceRepo 'service/Cargo.toml'
$stager = Join-Path $repo 'build/cloudforge/serviceArtifact.ts'

function Write-Step($message) { Write-Host "==> $message" -ForegroundColor Cyan }

if (-not (Test-Path -LiteralPath $serviceManifest)) {
    throw "Backend service manifest not found: $serviceManifest`nPass -ServiceRepo with a CloudForge-Backend checkout."
}
if (-not $DryRun -and -not (Test-Path -LiteralPath (Join-Path $appDir 'product.json'))) {
    throw "Installed app not found: $appDir`nPass -InstallDir with the CloudForge app root, or install CloudForge first."
}
if ($Protocol -lt 1) { throw "-Protocol must be a positive integer." }

# The desktop source revision the installed app was built from (product.json › commit).
$desktopCommit = if (Test-Path -LiteralPath (Join-Path $appDir 'product.json')) {
    (Get-Content -LiteralPath (Join-Path $appDir 'product.json') -Raw | ConvertFrom-Json).commit
} else { $null }
if (-not $desktopCommit -or $desktopCommit -notmatch '^[0-9a-f]{40}$') {
    throw "Could not read a 40-hex desktop commit from the installed product.json."
}

# The service commit to stamp into the binary. Use the backend checkout's current HEAD.
$serviceCommit = (& git -C $ServiceRepo rev-parse HEAD 2>$null | Out-String).Trim()
if (-not $serviceCommit -or $serviceCommit -notmatch '^[0-9a-f]{40}$') {
    throw "Could not resolve the backend service commit from $ServiceRepo."
}

Write-Step "Repo:         $repo"
Write-Step "Backend:      $ServiceRepo (commit $serviceCommit)"
Write-Step "Installed app:$appDir (desktop commit $desktopCommit, protocol $Protocol)"

$exe = Join-Path $ServiceRepo 'service/target/release/cloudforge-service.exe'

if (-not $SkipBuild) {
    Write-Step "Building Rust service (cargo build --release --locked)…"
    if (-not $DryRun) {
        Push-Location $ServiceRepo
        try {
            $env:CLOUDFORGE_SERVICE_COMMIT = $serviceCommit
            & cargo build --release --locked
            if ($LASTEXITCODE -ne 0) { throw "cargo build failed (exit $LASTEXITCODE)." }
        } finally {
            Remove-Item Env:\CLOUDFORGE_SERVICE_COMMIT -ErrorAction SilentlyContinue
            Pop-Location
        }
    }
} else {
    Write-Step "Skipping build (-SkipBuild); staging existing exe."
}

if (-not (Test-Path -LiteralPath $exe)) {
    if ($DryRun) {
        Write-Warning "Service exe not present yet (expected in -DryRun without -SkipBuild): $exe"
    } else {
        throw "Service executable not found: $exe"
    }
}
$sha = if (Test-Path -LiteralPath $exe) { (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant() } else { '<built by cargo>' }
Write-Step "Service exe:  $exe"
Write-Step "SHA-256:      $sha"

if ($DryRun) {
    Write-Step "Dry run complete — nothing was built or staged."
    Write-Host "    would run: node build/cloudforge/serviceArtifact.ts --artifact <exe> --sha256 $sha --service-commit $serviceCommit --protocol $Protocol --desktop-commit $desktopCommit --app-directory <app>"
    return
}

Write-Step "Staging service into the installed app (writes exe + manifest, then verifies)…"
Push-Location $repo
try {
    & node $stager --artifact $exe --sha256 $sha --service-commit $serviceCommit --protocol $Protocol --desktop-commit $desktopCommit --app-directory $appDir
    if ($LASTEXITCODE -ne 0) { throw "Service staging failed (exit $LASTEXITCODE)." }
} finally {
    Pop-Location
}

Write-Step "Done. FULLY QUIT and relaunch CloudForge to load the new service (Ctrl+R is not enough)."