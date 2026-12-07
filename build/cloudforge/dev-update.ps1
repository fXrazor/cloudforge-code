# Copyright (c) Microsoft Corporation. All rights reserved.
# Licensed under the MIT License. See LICENSE.txt in the project root for license information.
#
# dev-update.ps1: put a change into your installed CloudForge without building the installer.
#
#   pwsh build/cloudforge/dev-update.ps1                  # extension + Studio, then Ctrl+R in CloudForge
#   pwsh build/cloudforge/dev-update.ps1 -Service         # also the Rust service, then quit and relaunch
#   pwsh build/cloudforge/dev-update.ps1 -ServiceOnly     # only the Rust service
#   pwsh build/cloudforge/dev-update.ps1 -Status          # what the installed app is running now
#   pwsh build/cloudforge/dev-update.ps1 -Restore         # put back what the installer shipped
#
# What it does:
#   - Finds the installed app from its uninstall entry (or -InstallDir).
#   - Extension: builds extensions/cloudforge (esbuild) and the Studio webview into a staging folder,
#     then swaps it in. A failed build changes nothing. The installer's copy is kept once, beside it,
#     as cloudforge.installer, so -Restore needs no reinstall.
#   - Service: builds the backend with its commit stamped in and stages exe + manifest through
#     serviceArtifact.ts, using the protocol version the installed app already speaks. It refuses
#     while CloudForge is running (the exe is in use). The installer's service is kept the same way.
#   - Writes <part>.dev-update.json beside each part with the source commit and time; -Status reads it.
#     It stays outside the part's folder, which must hold only what the installer ships.
#
# It never touches the desktop core or user data. A change to the desktop core (src/vs) or to the
# service protocol version still needs the installer. Replaces sync-extension.ps1 and sync-service.ps1.
#
# Needs: Node, the repo's node_modules (pnpm install), Studio's node_modules
# (pnpm install in extensions/cloudforge/studio), and for -Service a Rust toolchain and a
# CloudForge-Backend checkout (-ServiceRepo, default: ..\CloudForge-Backend beside this repo).

[CmdletBinding()]
param(
	[string]$InstallDir,
	[string]$ServiceRepo,
	[switch]$Service,
	[switch]$ServiceOnly,
	[switch]$Status,
	[switch]$Restore
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).ProviderPath

function Write-Step($message) { Write-Host "==> $message" -ForegroundColor Cyan }

function Find-InstallDir {
	if ($InstallDir) { return $InstallDir }
	foreach ($root in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall') {
		$entry = Get-ChildItem $root -ErrorAction SilentlyContinue | Get-ItemProperty -ErrorAction SilentlyContinue |
			Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'CloudForge*' -and $_.PSObject.Properties['InstallLocation'] } |
			Select-Object -First 1
		if ($entry) { return $entry.InstallLocation.TrimEnd('\') }
	}
	return Join-Path $env:LOCALAPPDATA 'Programs\CloudForge'
}

function Get-Commit($path) {
	$commit = (& git -C $path rev-parse HEAD 2>$null | Out-String).Trim()
	$dirty = (& git -C $path status --porcelain 2>$null | Out-String).Trim()
	if ($dirty) { return "$commit+local-changes" }
	return $commit
}

function Write-Stamp($folder, $commit) {
	@{ commit = $commit; updated = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath "$folder.dev-update.json" -Encoding utf8
}

function Read-Stamp($folder) {
	$file = "$folder.dev-update.json"
	if (Test-Path -LiteralPath $file) { $stamp = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json; return "dev update $($stamp.commit) at $($stamp.updated)" }
	return 'as installed'
}

function Test-AppRunning($app) {
	$exe = Join-Path $app 'CloudForge.exe'
	return [bool](Get-Process -Name 'CloudForge' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
}

# Swaps $new in for $current, keeping the installer's copy once as $current.installer.
# Renames only, so a folder in use fails before anything changes and the app is never left without one.
function Swap-Folder($current, $new) {
	$aside = if (Test-Path -LiteralPath "$current.installer") { "$current.old" } else { "$current.installer" }
	if (Test-Path -LiteralPath "$current.old") { Remove-Item -LiteralPath "$current.old" -Recurse -Force }
	try {
		Rename-Item -LiteralPath $current -NewName (Split-Path $aside -Leaf) -ErrorAction Stop
	} catch {
		throw "Could not replace $current (a file in it is in use). Quit CloudForge and run this again."
	}
	try {
		Rename-Item -LiteralPath $new -NewName (Split-Path $current -Leaf) -ErrorAction Stop
	} catch {
		Rename-Item -LiteralPath $aside -NewName (Split-Path $current -Leaf)
		throw
	}
	if ($aside -like '*.old') { Remove-Item -LiteralPath $aside -Recurse -Force -ErrorAction SilentlyContinue }
}

$app = Join-Path (Find-InstallDir) 'resources\app'
$extension = Join-Path $app 'extensions\cloudforge'
$serviceFolder = Join-Path $app 'cloudforge-service'
if (-not (Test-Path -LiteralPath (Join-Path $app 'product.json'))) {
	throw "No installed CloudForge at $app. Install it once, or pass -InstallDir with its folder."
}
Write-Step "Installed app: $app"

if ($Status) {
	Write-Host "    Extension: $(Read-Stamp $extension)"
	Write-Host "    Service:   $(Read-Stamp $serviceFolder)"
	return
}

if ($Restore) {
	if (Test-AppRunning $app) { throw 'Quit CloudForge first, then run -Restore again.' }
	foreach ($folder in $extension, $serviceFolder) {
		if (Test-Path -LiteralPath "$folder.installer") {
			Remove-Item -LiteralPath $folder -Recurse -Force
			Rename-Item -LiteralPath "$folder.installer" -NewName (Split-Path $folder -Leaf)
			Remove-Item -LiteralPath "$folder.dev-update.json", (Join-Path $folder 'dev-update.json') -ErrorAction SilentlyContinue
			Write-Step "Restored $(Split-Path $folder -Leaf) from the installer's copy."
		}
	}
	return
}

if (-not $ServiceOnly) {
	$source = Join-Path $repo 'extensions\cloudforge'
	$staging = "$extension.next"
	if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
	New-Item -ItemType Directory -Path $staging | Out-Null
	try {
		Write-Step 'Building the extension (esbuild)...'
		Push-Location $repo
		try {
			& node (Join-Path $source 'esbuild.mts')
			if ($LASTEXITCODE -ne 0) { throw "Extension build failed (exit $LASTEXITCODE)." }
		} finally { Pop-Location }
		Write-Step 'Building the Studio webview...'
		Push-Location (Join-Path $source 'studio')
		try {
			& node 'build.ts' '--stage-media' '--outdir' (Join-Path $staging 'media\studio')
			if ($LASTEXITCODE -ne 0) { throw "Studio build failed (exit $LASTEXITCODE)." }
		} finally { Pop-Location }
		# Runtime files only, the same set the installer ships.
		foreach ($item in 'dist', 'resources', 'scripts', 'syntaxes', 'package.json', 'package.nls.json', 'terraform.language-configuration.json') {
			Copy-Item -LiteralPath (Join-Path $source $item) -Destination (Join-Path $staging $item) -Recurse -Force
		}
		Get-ChildItem -LiteralPath (Join-Path $source 'media') -Exclude 'studio' -ErrorAction SilentlyContinue |
			Copy-Item -Destination (Join-Path $staging 'media') -Recurse -Force
		Swap-Folder $extension $staging
		Write-Stamp $extension (Get-Commit $repo)
	} catch {
		if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
		throw
	}
	Write-Step 'Extension updated. In CloudForge, press Ctrl+R (Developer: Reload Window).'
}

if ($Service -or $ServiceOnly) {
	if (-not $ServiceRepo) { $ServiceRepo = Join-Path (Split-Path $repo -Parent) 'CloudForge-Backend' }
	if (-not (Test-Path -LiteralPath (Join-Path $ServiceRepo 'service\Cargo.toml'))) {
		throw "No backend checkout at $ServiceRepo. Pass -ServiceRepo with the CloudForge-Backend folder."
	}
	if (Test-AppRunning $app) { throw 'Quit CloudForge before updating the service (its exe is in use), then run this again.' }
	$manifest = Get-Content -LiteralPath (Join-Path $serviceFolder 'manifest.json') -Raw | ConvertFrom-Json
	$desktopCommit = (Get-Content -LiteralPath (Join-Path $app 'product.json') -Raw | ConvertFrom-Json).commit
	$serviceCommit = (& git -C $ServiceRepo rev-parse HEAD | Out-String).Trim()
	Write-Step "Building the service at $serviceCommit (protocol $($manifest.protocolVersion))..."
	Push-Location (Join-Path $ServiceRepo 'service')
	try {
		$env:CLOUDFORGE_SERVICE_COMMIT = $serviceCommit
		& cargo build --release --locked
		if ($LASTEXITCODE -ne 0) { throw "Service build failed (exit $LASTEXITCODE)." }
	} finally {
		Remove-Item Env:\CLOUDFORGE_SERVICE_COMMIT -ErrorAction SilentlyContinue
		Pop-Location
	}
	# The service crate may have its own target folder or share the workspace's.
	$exe = 'service\target\release\cloudforge-service.exe', 'target\release\cloudforge-service.exe' |
		ForEach-Object { Join-Path $ServiceRepo $_ } | Where-Object { Test-Path -LiteralPath $_ } |
		Get-Item | Sort-Object LastWriteTime -Descending | Select-Object -First 1
	if (-not $exe) { throw "Built service exe not found under $ServiceRepo." }
	$sha = (Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
	# serviceArtifact.ts only creates a new cloudforge-service folder, so stage it beside the app
	# (with the app's product.json, which it checks) and swap it in like the extension.
	$stageApp = "$app.service-stage"
	$staging = "$serviceFolder.next"
	foreach ($folder in $stageApp, $staging) {
		if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
	}
	New-Item -ItemType Directory -Path $stageApp | Out-Null
	try {
		Copy-Item -LiteralPath (Join-Path $app 'product.json') -Destination $stageApp
		Push-Location $repo
		try {
			& node 'build/cloudforge/serviceArtifact.ts' --artifact $exe.FullName --sha256 $sha --service-commit $serviceCommit --protocol $manifest.protocolVersion --desktop-commit $desktopCommit --app-directory $stageApp
			if ($LASTEXITCODE -ne 0) { throw "Service staging failed (exit $LASTEXITCODE)." }
		} finally { Pop-Location }
		Move-Item -LiteralPath (Join-Path $stageApp 'cloudforge-service') -Destination $staging
		Swap-Folder $serviceFolder $staging
		Write-Stamp $serviceFolder (Get-Commit $ServiceRepo)
	} finally {
		foreach ($folder in $stageApp, $staging) {
			if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
		}
	}
	Write-Step 'Service updated. Start CloudForge.'
}
