# Copyright (c) Microsoft Corporation. All rights reserved.
# Licensed under the MIT License. See LICENSE.txt in the project root for license information.
#
# sync-extension.ps1 — hot-swap the CloudForge extension into an installed desktop (rolling update)
# ------------------------------------------------------------------------------------------------
# PURPOSE
#   Most CloudForge changes are in the extension + Studio webview (extensions/cloudforge), not in
#   the Code OSS desktop core. Rebuilding the full installer for those changes is slow (~13 min) and
#   unnecessary. This script rebuilds ONLY the extension and Studio webview and copies the built
#   artifacts over the ones in an already-installed CloudForge, so you can reload the window
#   (Ctrl+R) and see the change in seconds.
#
#   It does NOT touch the desktop core, the bundled Rust service (cloudforge-service.exe), or any
#   user data. It is a developer convenience for your own installed app — not a release mechanism.
#
# USAGE
#   From the repository root:
#     pwsh build/cloudforge/sync-extension.ps1
#     pwsh build/cloudforge/sync-extension.ps1 -InstallDir 'C:\path\to\CloudForge'
#     pwsh build/cloudforge/sync-extension.ps1 -SkipBuild        # copy existing build output only
#     pwsh build/cloudforge/sync-extension.ps1 -DryRun           # show what would happen, change nothing
#
#   After it finishes, run CloudForge and press Ctrl+R (reload window) to load the new extension.
#
# WHAT IT COPIES (runtime artifacts only — never src/test/studio/tsconfig/esbuild.mts)
#   dist/  media/  resources/  scripts/  syntaxes/
#   package.json  package.nls.json  terraform.language-configuration.json
#
# REMOVAL / ROLLBACK (for release: others may need to undo this tooling)
#   This script is standalone and self-contained. To remove it entirely:
#     1. Delete this file (build/cloudforge/sync-extension.ps1).
#     2. Nothing else references it — no package.json script, no gulp task, no installer hook.
#   To undo a hot-swap already applied to an installed app, reinstall the released
#   CloudForgeSetup-x64.exe (it replaces resources\app\extensions\cloudforge as a unit), or run
#   this script again after checking out the desired revision.
#
# REQUIREMENTS
#   Node + pnpm (versions in .nvmrc / package.json), the repo's root node_modules installed, and an
#   installed CloudForge under %LOCALAPPDATA%\Programs\CloudForge (default; override with -InstallDir).

[CmdletBinding()]
param(
    # Installed app root that contains resources\app\extensions\cloudforge.
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\CloudForge'),
    # Copy the current build output without rebuilding first.
    [switch]$SkipBuild,
    # Report the plan and the resolved paths without building or copying.
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).ProviderPath
$srcExt = Join-Path $repo 'extensions/cloudforge'
$destExt = Join-Path $InstallDir 'resources/app/extensions/cloudforge'

# Runtime folders/files copied into the installed extension. Source-only entries (src, test, studio,
# tsconfig.json, esbuild.mts, canvas-src, *.tsbuildinfo) are deliberately excluded.
$copyItems = @(
    'dist', 'media', 'resources', 'scripts', 'syntaxes',
    'package.json', 'package.nls.json', 'terraform.language-configuration.json'
)

function Write-Step($message) { Write-Host "==> $message" -ForegroundColor Cyan }

if (-not (Test-Path -LiteralPath $srcExt)) {
    throw "Source extension not found: $srcExt"
}
if (-not $DryRun -and -not (Test-Path -LiteralPath $destExt)) {
    throw "Installed extension not found: $destExt`nPass -InstallDir with the CloudForge app root, or install CloudForge first."
}

Write-Step "Repo:      $repo"
Write-Step "Source:    $srcExt"
Write-Step "Installed: $destExt"

if (-not $SkipBuild) {
    Write-Step "Building extension (esbuild)…"
    if (-not $DryRun) {
        Push-Location $repo
        try {
            & node (Join-Path $srcExt 'esbuild.mts')
            if ($LASTEXITCODE -ne 0) { throw "Extension esbuild failed (exit $LASTEXITCODE)." }
        } finally {
            Pop-Location
        }
    }

    Write-Step "Building Studio webview (stage-media)…"
    if (-not $DryRun) {
        Push-Location (Join-Path $srcExt 'studio')
        try {
            & node 'build.ts' '--stage-media'
            if ($LASTEXITCODE -ne 0) { throw "Studio webview build failed (exit $LASTEXITCODE)." }
        } finally {
            Pop-Location
        }
    }
} else {
    Write-Step "Skipping build (-SkipBuild); copying existing output."
}

foreach ($item in $copyItems) {
    $source = Join-Path $srcExt $item
    $target = Join-Path $destExt $item
    if (-not (Test-Path -LiteralPath $source)) {
        Write-Warning "Missing build output, skipping: $source"
        continue
    }
    if ($DryRun) {
        Write-Host "    would copy $item -> $target"
        continue
    }
    Write-Step "Copying $item…"
    if (Test-Path -LiteralPath $target) {
        Remove-Item -LiteralPath $target -Recurse -Force
    }
    Copy-Item -LiteralPath $source -Destination $target -Recurse -Force
}

if ($DryRun) {
    Write-Step "Dry run complete — nothing was built or copied."
} else {
    Write-Step "Done. Start CloudForge and press Ctrl+R (reload window) to load the update."
}