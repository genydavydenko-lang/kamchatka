$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot
$toolsRoot = Join-Path $env:LOCALAPPDATA 'KamchatkaBuildTools'
New-Item -ItemType Directory -Force -Path $toolsRoot | Out-Null

Write-Host "[1/6] Checking Node.js..."
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
$nodePath = $null
$nodeVersion = $null
if ($nodeCommand) {
    $nodePath = $nodeCommand.Source
    $nodeVersion = [version]((& $nodePath --version).TrimStart('v'))
}

if (-not $nodeVersion -or $nodeVersion -lt [version]'22.12.0') {
    Write-Host "Downloading a portable Node.js LTS runtime..."
    $nodeIndex = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json'
    $nodeRelease = $nodeIndex |
        Where-Object { $_.version -match '^v24\.' -and $_.lts -and $_.files -contains 'win-x64-zip' } |
        Sort-Object { [version]$_.version.TrimStart('v') } -Descending |
        Select-Object -First 1

    if (-not $nodeRelease) {
        throw "A compatible Node.js LTS release could not be found."
    }

    $nodeArchiveName = "node-$($nodeRelease.version)-win-x64.zip"
    $nodeArchive = Join-Path $toolsRoot $nodeArchiveName
    $nodeFolder = Join-Path $toolsRoot "node-$($nodeRelease.version)-win-x64"

    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$($nodeRelease.version)/$nodeArchiveName" -OutFile $nodeArchive

    if (Test-Path $nodeFolder) {
        Remove-Item $nodeFolder -Recurse -Force
    }
    Expand-Archive -Path $nodeArchive -DestinationPath $toolsRoot -Force
    $nodePath = Join-Path $nodeFolder 'node.exe'
    $env:Path = "$nodeFolder;$env:Path"
    $nodeVersion = [version]((& $nodePath --version).TrimStart('v'))
}

if ($nodeVersion -lt [version]'22.12.0') {
    throw "Node.js 22.12 or newer is required. Detected $nodeVersion."
}
$npmCommand = Join-Path (Split-Path $nodePath -Parent) 'npm.cmd'
if (-not (Test-Path $npmCommand)) {
    throw "npm.cmd was not found beside the selected Node.js runtime."
}

Write-Host "[2/6] Checking .NET SDK 8..."
$dotnetCommand = Get-Command dotnet.exe -ErrorAction SilentlyContinue
$dotnetPath = $null
$hasNet8 = $false
if ($dotnetCommand) {
    $dotnetPath = $dotnetCommand.Source
    $sdkList = & $dotnetPath --list-sdks
    $hasNet8 = [bool]($sdkList | Where-Object { $_ -match '^8\.' })
}

if (-not $hasNet8) {
    Write-Host "Installing a private .NET SDK 8 into the user profile..."
    $dotnetRoot = Join-Path $toolsRoot 'dotnet'
    $installer = Join-Path $toolsRoot 'dotnet-install.ps1'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://dot.net/v1/dotnet-install.ps1' -OutFile $installer
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -Channel 8.0 -InstallDir $dotnetRoot -Architecture x64 -NoPath
    if ($LASTEXITCODE -ne 0) {
        throw "The .NET SDK installer failed with exit code $LASTEXITCODE."
    }

    $dotnetPath = Join-Path $dotnetRoot 'dotnet.exe'
    if (-not (Test-Path $dotnetPath)) {
        throw "The private .NET SDK installation did not produce dotnet.exe."
    }
    $sdkList = & $dotnetPath --list-sdks
    if (-not ($sdkList | Where-Object { $_ -match '^8\.' })) {
        throw ".NET SDK 8 was not detected after installation."
    }
}

Write-Host "[3/6] Installing project dependencies..."
& $npmCommand ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) {
    throw "npm ci failed with exit code $LASTEXITCODE."
}

Write-Host "[4/6] Building the map..."
& $npmCommand run build
if ($LASTEXITCODE -ne 0) {
    throw "The map build failed with exit code $LASTEXITCODE."
}

Write-Host "[5/6] Publishing the Windows x64 application..."
$publish = Join-Path $PSScriptRoot 'publish'
if (Test-Path $publish) {
    Remove-Item $publish -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $publish | Out-Null

$publishArgs = @(
    'publish',
    (Join-Path $PSScriptRoot 'Kamchatka.Desktop.csproj'),
    '--configuration', 'Release',
    '--runtime', 'win-x64',
    '--self-contained', 'true',
    '-p:IncludeNativeLibrariesForSelfExtract=true',
    '--output', $publish
)
& $dotnetPath @publishArgs
if ($LASTEXITCODE -ne 0) {
    throw "The Windows desktop publish failed with exit code $LASTEXITCODE."
}

$runtime = Join-Path $publish 'runtime'
$runtimeProject = Join-Path $runtime 'project'
New-Item -ItemType Directory -Force -Path $runtimeProject | Out-Null
Copy-Item $nodePath (Join-Path $runtime 'node.exe')
Copy-Item (Join-Path $projectRoot 'node_modules') (Join-Path $runtimeProject 'node_modules') -Recurse
Copy-Item (Join-Path $projectRoot 'dist') (Join-Path $runtimeProject 'dist') -Recurse
Copy-Item (Join-Path $projectRoot 'server') (Join-Path $runtimeProject 'server') -Recurse
Copy-Item (Join-Path $projectRoot 'vite.config.js') (Join-Path $runtimeProject 'vite.config.js')
Copy-Item (Join-Path $projectRoot 'package.json') (Join-Path $runtimeProject 'package.json')

Write-Host "Downloading the Microsoft WebView2 Runtime bootstrapper..."
Invoke-WebRequest -UseBasicParsing -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile (Join-Path $publish 'MicrosoftEdgeWebView2Setup.exe')

$launcher = Join-Path $publish 'START-KAMCHATKA.bat'
$launcherContent = @'
@echo off
start "" "%~dp0Kamchatka.Desktop.exe"
'@
Set-Content -Encoding Ascii -Path $launcher -Value $launcherContent

Write-Host "[6/6] Creating the portable ZIP..."
$zipPath = Join-Path $projectRoot 'Kamchatka-Desktop-win-x64.zip'
if (Test-Path $zipPath) {
    Remove-Item $zipPath -Force
}
Compress-Archive -Path (Join-Path $publish '*') -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host ""
Write-Host "BUILD COMPLETED"
Write-Host "Application: $(Join-Path $publish 'Kamchatka.Desktop.exe')"
Write-Host "Portable ZIP: $zipPath"
Write-Host "Starting the desktop application..."
Start-Process (Join-Path $publish 'Kamchatka.Desktop.exe')
