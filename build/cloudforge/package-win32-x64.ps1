# Copyright (c) Microsoft Corporation. All rights reserved.
# Licensed under the MIT License. See LICENSE.txt in the project root for license information.

[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ServiceExecutable,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$ServiceCommit,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{64}$')][string]$ServiceSha256,
    [string]$WindowsSdkBin = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.26100.0\x64",
    [ValidatePattern('^$|^[0-9a-fA-F]{40}$')][string]$SignCertificateThumbprint = '',
    [string]$SignTimestampUrl = 'https://timestamp.digicert.com',
    [switch]$RequireSignedService,
    [switch]$UseBuiltDesktop,
    # CloudForge AI Studio engine: cloudforge-agent/packages/cloudforge/dist after `bun run build` and
    # `bun run bundle` (cloudforge-agent.exe, studio/, plugin/, context/). Copied to resources/app/cloudforge-agent.
    [string]$AgentEngineDir = '',
    # CloudForge Agents window: the folder that `pnpm run build:cloudforge-agents` in CloudForge Orca (fXrazor/cloudforge-orca) prints as "bundle",
    # built on Windows x64. Copied to resources/app/cloudforge-agents. Without it the window says it is not installed.
    [string]$AgentStudioDir = ''
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).ProviderPath
# Gulp emits the payload beside the checkout and Inno writes under the checkout.
$stageRoot = 'E:\CFStage'
if ((Split-Path -Parent $repo) -ne $stageRoot) {
    throw "Package from a clean checkout directly under $stageRoot (for example $stageRoot\code-<shortsha>)."
}
$service = (Resolve-Path -LiteralPath $ServiceExecutable).ProviderPath
if (-not $service.StartsWith("$stageRoot\", [StringComparison]::OrdinalIgnoreCase)) {
    throw "Pass a service executable staged under $stageRoot."
}
$hash = (Get-FileHash -LiteralPath $service).Hash.ToLowerInvariant()
if ($hash -cne $ServiceSha256) {
    throw "The service SHA-256 is $hash. Expected $ServiceSha256."
}
$signTool = Join-Path $WindowsSdkBin 'signtool.exe'
if (-not (Test-Path -LiteralPath $signTool -PathType Leaf)) {
    throw 'Pass the installed Windows SDK x64 bin directory containing signtool.exe.'
}

$stageService = $service
$signedTemp = $null
$serviceSigned = $false

$oldPath = $env:PATH
Push-Location -LiteralPath $repo
try {
    $env:PATH = "$WindowsSdkBin;$oldPath"
    if ($SignCertificateThumbprint) {
        if (-not $SignTimestampUrl -or $SignTimestampUrl -notmatch '^https://') {
            throw 'Pass an https:// RFC 3161 timestamp server URL in -SignTimestampUrl.'
        }
        $signedTemp = Join-Path $stageRoot ("cloudforge-service-signed-" + [guid]::NewGuid().ToString('N') + '.exe')
        Copy-Item -LiteralPath $service -Destination $signedTemp -Force
        & $signTool sign /fd SHA256 /sha1 $SignCertificateThumbprint /tr $SignTimestampUrl /td SHA256 /v $signedTemp
        if ($LASTEXITCODE -ne 0) {
            throw 'Authenticode signing of cloudforge-service.exe failed.'
        }
        $signature = Get-AuthenticodeSignature -LiteralPath $signedTemp
        if ($signature.Status -ne 'Valid') {
            throw "Signed cloudforge-service.exe failed Authenticode verification: $($signature.Status)."
        }
        $stageService = $signedTemp
        $hash = (Get-FileHash -LiteralPath $stageService).Hash.ToLowerInvariant()
        $serviceSigned = $true
    } elseif ($RequireSignedService) {
        $signature = Get-AuthenticodeSignature -LiteralPath $service
        if ($signature.Status -ne 'Valid') {
            throw "Expected a valid Authenticode signature on cloudforge-service.exe (status: $($signature.Status)). Pass -SignCertificateThumbprint to sign before staging."
        }
        $serviceSigned = $true
    } else {
        $signature = Get-AuthenticodeSignature -LiteralPath $service
        $serviceSigned = ($signature.Status -eq 'Valid')
    }
    $productCommit = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $productCommit -cnotmatch '^[0-9a-f]{40}$') {
        throw 'Could not resolve the desktop source revision.'
    }
    $changes = git status --porcelain
    if ($LASTEXITCODE -ne 0 -or $changes) {
        throw 'Package the desktop from a clean checkout.'
    }
    $product = Get-Content -LiteralPath 'product.json' -Raw | ConvertFrom-Json
    if (($product.applicationName -cnotin @('cloudforge', 'cloudforge-proof')) -or $product.win32VersionedUpdate) {
        throw 'This script packages the unversioned CloudForge Windows x64 desktop.'
    }

    $sample = $product.builtInExtensions | Where-Object name -eq 'ms-vscode.js-debug'
    if ($sample.version -ne '1.151.0' -or $sample.vsix -ne '.build/cloudforge/ms-vscode.js-debug.1.151.0.vsix') {
        throw 'The package must declare the reviewed JavaScript Debugger VSIX.'
    }
    $vsix = Join-Path $repo $sample.vsix
    if (-not (Test-Path -LiteralPath $vsix -PathType Leaf)) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $vsix) -Force | Out-Null
        Invoke-WebRequest -Uri 'https://github.com/microsoft/vscode-js-debug/releases/download/v1.151.0/ms-vscode.js-debug.1.151.0.vsix' -OutFile $vsix -TimeoutSec 60
    }
    $vsixHash = (Get-FileHash -LiteralPath $vsix).Hash.ToLowerInvariant()
    if ($vsixHash -cne $sample.sha256) {
        throw "The VSIX SHA-256 is $vsixHash. Expected $($sample.sha256)."
    }

    # JSON Crack (MIT, Open VSX) is pinned by build/cloudforge/pinOpenVsx.ts. Fetch the pinned
    # archive when it is absent; the upstream bundler checks the digest again while packaging.
    $jsonCrack = $product.builtInExtensions | Where-Object name -eq 'AykutSarac.jsoncrack-vscode'
    $jsonCrackHash = $null
    if (-not $jsonCrack) {
        Write-Warning 'JSON Crack is not pinned in product.json. Run "node build/cloudforge/pinOpenVsx.ts", commit product.json, then package again to bundle it.'
    } else {
        if ($jsonCrack.vsix -cne ".build/cloudforge/AykutSarac.jsoncrack-vscode.$($jsonCrack.version).vsix" -or $jsonCrack.sha256 -cnotmatch '^[0-9a-f]{64}$') {
            throw 'The JSON Crack entry in product.json was not written by pinOpenVsx.ts.'
        }
        $jsonCrackVsix = Join-Path $repo $jsonCrack.vsix
        if (-not (Test-Path -LiteralPath $jsonCrackVsix -PathType Leaf)) {
            New-Item -ItemType Directory -Path (Split-Path -Parent $jsonCrackVsix) -Force | Out-Null
            $v = $jsonCrack.version
            Invoke-WebRequest -Uri "https://open-vsx.org/api/AykutSarac/jsoncrack-vscode/$v/file/AykutSarac.jsoncrack-vscode-$v.vsix" -OutFile $jsonCrackVsix -TimeoutSec 60
        }
        $jsonCrackHash = (Get-FileHash -LiteralPath $jsonCrackVsix).Hash.ToLowerInvariant()
        if ($jsonCrackHash -cne $jsonCrack.sha256) {
            throw "The JSON Crack VSIX SHA-256 is $jsonCrackHash. Expected $($jsonCrack.sha256)."
        }
    }

    if (-not $UseBuiltDesktop) {
        $studioDir = Join-Path $repo 'extensions/cloudforge/studio'
        if ((Test-Path -LiteralPath (Join-Path $studioDir 'package.json') -PathType Leaf) -and
            -not (Test-Path -LiteralPath (Join-Path $studioDir 'node_modules') -PathType Container)) {
            Push-Location -LiteralPath $studioDir
            try {
                corepack pnpm install --frozen-lockfile
                if ($LASTEXITCODE -ne 0) { throw 'CloudForge Studio dependency install failed.' }
            } finally {
                Pop-Location
            }
        }
        corepack pnpm run gulp vscode-win32-x64-min
        if ($LASTEXITCODE -ne 0) { throw 'CloudForge desktop packaging failed.' }
    }

    $payload = Join-Path (Split-Path -Parent $repo) 'VSCode-win32-x64'
    $app = Join-Path $payload 'resources/app'
    $packedProduct = Get-Content -LiteralPath (Join-Path $app 'product.json') -Raw | ConvertFrom-Json
    if ($packedProduct.commit -cne $productCommit -or $packedProduct.applicationName -cne $product.applicationName) {
        throw 'The staged desktop does not match the current proof checkout.'
    }

    $packedApp = Get-Content -LiteralPath (Join-Path $app 'package.json') -Raw | ConvertFrom-Json
    $engine = Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json
    $exeVersion = (Get-Item -LiteralPath (Join-Path $payload ($product.nameShort + '.exe'))).VersionInfo.ProductVersion
    if ($product.cloudforgeVersion -cnotmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' -or
        $packedProduct.cloudforgeVersion -cne $product.cloudforgeVersion -or $packedApp.version -cne $product.cloudforgeVersion -or
        $exeVersion -cnotin @($product.cloudforgeVersion, ($product.cloudforgeVersion + '.0')) -or ($packedProduct.version -split '-')[0] -cne $engine.version) {
        throw 'CloudForge application, executable or Code OSS compatibility version mismatch.'
    }

    $packedCloudForge = Join-Path $app 'extensions/cloudforge'
    foreach ($requiredRel in @(
        'dist/extension.js',
        'terraform.language-configuration.json',
        'syntaxes/terraform.tmLanguage.json',
        'media/studio/studio.js',
        'media/studio/studio.css',
        'media/studio/assets/catalogue/azure.json',
        'media/studio/assets/icon-library/thesvg/kubernetes.svg',
        'media/studio/assets/icon-library/thesvg/k8s-deployment.svg',
        'media/studio/assets/icon-library/ATTRIBUTION.md',
        'media/studio/assets/icon-library/LICENSE-theSVG.txt',
        'media/studio/assets/monaco/vs/loader.js'
    )) {
        if (-not (Test-Path -LiteralPath (Join-Path $packedCloudForge $requiredRel) -PathType Leaf)) {
            throw "Missing required CloudForge packaged asset: $requiredRel"
        }
    }
    foreach ($forbiddenRel in @('studio', 'canvas-src', 'src', 'test', 'media/canvas.js', 'media/canvas-style.css', 'tsconfig.typecheck.tsbuildinfo')) {
        if (Test-Path -LiteralPath (Join-Path $packedCloudForge $forbiddenRel)) {
            throw "Unexpected source or legacy classic canvas artifact in packaged CloudForge extension: $forbiddenRel"
        }
    }

    $packedSample = Join-Path $app 'extensions/ms-vscode.js-debug'
    $sampleManifest = Get-Content -LiteralPath (Join-Path $packedSample 'package.json') -Raw | ConvertFrom-Json
    if ($sampleManifest.version -ne $sample.version -or $sampleManifest.license -ne 'MIT' -or
        -not (Test-Path -LiteralPath (Join-Path $packedSample 'LICENSE.txt') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $packedSample 'ThirdPartyNotices.txt') -PathType Leaf)) {
        throw 'The reviewed extension version or notices are missing from the desktop payload.'
    }
    if ($jsonCrack) {
        $packedJsonCrack = Join-Path $app 'extensions/AykutSarac.jsoncrack-vscode'
        $jsonCrackManifest = Get-Content -LiteralPath (Join-Path $packedJsonCrack 'package.json') -Raw | ConvertFrom-Json
        if ($jsonCrackManifest.version -ne $jsonCrack.version -or $jsonCrackManifest.license -ne 'MIT' -or
            -not (Get-ChildItem -LiteralPath $packedJsonCrack -Filter 'LICENSE*' -File)) {
            throw 'The JSON Crack extension version or MIT licence is missing from the desktop payload.'
        }
    }

    # A reused desktop payload may still hold the previous run's service. Remove it only when it
    # contains exactly the files this script stages; anything else needs a fresh desktop build.
    $sidecar = Join-Path $app 'cloudforge-service'
    if (Test-Path -LiteralPath $sidecar) {
        $existing = Get-Item -LiteralPath $sidecar -Force
        if (-not $existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "The staged service path is not a regular directory: $sidecar"
        }
        $children = @(Get-ChildItem -LiteralPath $sidecar -Force)
        foreach ($child in $children) {
            if ($child.PSIsContainer -or ($child.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
                $child.Name -cnotin @('cloudforge-service.exe', 'manifest.json')) {
                throw "The staged service directory has unexpected content. Rebuild the desktop without -UseBuiltDesktop: $sidecar"
            }
        }
        foreach ($child in $children) { Remove-Item -LiteralPath $child.FullName -Force }
        Remove-Item -LiteralPath $sidecar
    }

    # The shared stager rechecks the digest and packaged desktop commit, copies the service, verifies
    # the copied bytes, and writes the runtime manifest last. Stage final (signed) service bytes.
    node build/cloudforge/serviceArtifact.ts --artifact $stageService --sha256 $hash --service-commit $ServiceCommit `
        --protocol 1 --desktop-commit $productCommit --app-directory $app
    if ($LASTEXITCODE -ne 0) { throw 'CloudForge service staging failed.' }

    if ($AgentEngineDir) {
        $agentSource = (Resolve-Path -LiteralPath $AgentEngineDir).ProviderPath
        foreach ($requiredRel in @('cloudforge-agent.exe', 'cloudforge-agent.json', 'THIRD-PARTY-NOTICES.txt', 'studio/cloudforge-agent-studio.cjs', 'plugin/index.js', 'context/cloudforge-context-mcp.mjs')) {
            if (-not (Test-Path -LiteralPath (Join-Path $agentSource $requiredRel) -PathType Leaf)) {
                throw "Missing AI Studio engine file: $requiredRel in $agentSource"
            }
        }
        $agentManifest = Get-Content -LiteralPath (Join-Path $agentSource 'cloudforge-agent.json') -Raw | ConvertFrom-Json
        if ($agentManifest.target -cne 'windows-x64') {
            throw "The AI Studio engine was built for $($agentManifest.target), not windows-x64."
        }
        $agentTarget = Join-Path $app 'cloudforge-agent'
        if (Test-Path -LiteralPath $agentTarget) { Remove-Item -LiteralPath $agentTarget -Recurse -Force }
        New-Item -ItemType Directory -Path $agentTarget | Out-Null
        foreach ($item in @('cloudforge-agent.exe', 'cloudforge-agent.json', 'THIRD-PARTY-NOTICES.txt', 'studio', 'plugin', 'context')) {
            Copy-Item -LiteralPath (Join-Path $agentSource $item) -Destination $agentTarget -Recurse
        }
        $agentHash = (Get-FileHash -LiteralPath (Join-Path $agentTarget 'cloudforge-agent.exe')).Hash.ToLowerInvariant()
        if ($agentHash -cne $agentManifest.sha256) {
            throw "The copied AI Studio engine SHA-256 is $agentHash. Expected $($agentManifest.sha256)."
        }
    }

    if ($AgentStudioDir) {
        $studioSource = (Resolve-Path -LiteralPath $AgentStudioDir).ProviderPath
        $studioManifest = Get-Content -LiteralPath (Join-Path $studioSource 'cloudforge-agents.json') -Raw | ConvertFrom-Json
        if ($studioManifest.target -cne 'win32-x64') {
            throw "Agent Studio was built for $($studioManifest.target), not win32-x64."
        }
        $studioNode = "runtimes/node-$($studioManifest.nodeSha256)/node.exe"
        foreach ($requiredRel in @('LICENSE', 'THIRD-PARTY-NOTICES.txt', 'orcad/orcad.js', 'web/web-index.html', $studioNode)) {
            if (-not (Test-Path -LiteralPath (Join-Path $studioSource $requiredRel) -PathType Leaf)) {
                throw "Missing Agent Studio file: $requiredRel in $studioSource"
            }
        }
        $studioTarget = Join-Path $app 'cloudforge-agents'
        if (Test-Path -LiteralPath $studioTarget) { Remove-Item -LiteralPath $studioTarget -Recurse -Force }
        New-Item -ItemType Directory -Path $studioTarget | Out-Null
        foreach ($item in @('cloudforge-agents.json', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'orcad', 'runtimes', 'web')) {
            Copy-Item -LiteralPath (Join-Path $studioSource $item) -Destination $studioTarget -Recurse
        }
        # The server is CommonJS; without this Node reads it as a module because of resources/app/package.json.
        Set-Content -LiteralPath (Join-Path $studioTarget 'package.json') -Value '{ "type": "commonjs", "private": true }'
        foreach ($copied in @(@($studioNode, $studioManifest.nodeSha256), @('orcad/orcad.js', $studioManifest.serverSha256))) {
            $copiedHash = (Get-FileHash -LiteralPath (Join-Path $studioTarget $copied[0])).Hash.ToLowerInvariant()
            if ($copiedHash -cne $copied[1]) {
                throw "The copied Agent Studio file $($copied[0]) has SHA-256 $copiedHash. Expected $($copied[1])."
            }
        }
    }

    # Every file can be in place and AI Studio still not start. Start both programs from the staged
    # application and let each do its work once.
    $studioParts = @()
    if ($AgentEngineDir) { $studioParts += 'engine' }
    if ($AgentStudioDir) { $studioParts += 'agents' }
    if ($studioParts.Count) {
        node build/cloudforge/checkAiStudio.ts $app --require ($studioParts -join ',')
        if ($LASTEXITCODE -ne 0) { throw 'AI Studio does not work from the staged application.' }
    }

    # Gate the payload immediately before Inno packages it. Any step that rewrites the staged
    # executable (such as the optional Authenticode signing pass above) must run before this check,
    # which fails if the executable no longer matches its manifest or the pinned build inputs.
    node build/cloudforge/serviceArtifact.ts --verify --app-directory $app --sha256 $hash `
        --service-commit $ServiceCommit --protocol 1 --desktop-commit $productCommit
    if ($LASTEXITCODE -ne 0) { throw 'CloudForge service verification failed before packaging.' }

    foreach ($task in @('vscode-win32-x64-inno-updater', 'vscode-win32-x64-user-setup')) {
        corepack pnpm run gulp $task
        if ($LASTEXITCODE -ne 0) { throw "Packaging task failed: $task" }
    }

    $installerName = if ($product.applicationName -ceq 'cloudforge') { 'CloudForgeSetup-x64.exe' } else { 'CloudForgeProofSetup-x64.exe' }
    $installer = Get-Item -LiteralPath ".build/win32-x64/user-setup/$installerName"
    [pscustomobject]@{
        Installer = $installer.FullName
        Size = $installer.Length
        InstallerSha256 = (Get-FileHash -LiteralPath $installer.FullName).Hash.ToLowerInvariant()
        ProductCommit = $productCommit
        ServiceCommit = $ServiceCommit
        ServiceSha256 = $hash
        ServiceSigned = $serviceSigned
        AgentEngineSha256 = if ($AgentEngineDir) { $agentHash } else { '' }
        AgentStudioCommit = if ($AgentStudioDir) { $studioManifest.commit } else { '' }
        VsixSha256 = $vsixHash
        JsonCrackSha256 = $jsonCrackHash
    } | ConvertTo-Json
}
finally {
    if ($signedTemp -and (Test-Path -LiteralPath $signedTemp -PathType Leaf)) {
        Remove-Item -LiteralPath $signedTemp -Force -ErrorAction SilentlyContinue
    }
    Pop-Location
    $env:PATH = $oldPath
}
