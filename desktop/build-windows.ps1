$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

function Refresh-ToolPath {
    $paths = @(
        "$env:ProgramFiles\nodejs",
        "$env:ProgramFiles\dotnet",
        "$env:LOCALAPPDATA\Programs\nodejs"
    )
    foreach ($path in $paths) {
        if ((Test-Path $path) -and ($env:Path -notlike "*$path*")) {
            $env:Path = "$path;$env:Path"
        }
    }
}

function Install-WingetPackage([string]$Id) {
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if (-not $winget) {
        throw "Windows Package Manager (winget) is required to install missing build tools. Install Node.js 22 LTS and .NET SDK 8, then run this file again."
    }

    & $winget.Source install --id $Id --exact --silent --accept-package-agreements --accept-source-agreements --disable-interactivity --force
    if ($LASTEXITCODE -ne 0) {
        throw "winget failed to install $Id (exit code $LASTEXITCODE)."
    }
    Refresh-ToolPath
}

Write-Host "[1/6] Checking Node.js..."
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$nodeVersion = $null
if ($node) {
    $nodeVersion = [version]((& node.exe --version).TrimStart('v'))
}
if (-not $nodeVersion -or $nodeVersion -lt [version]'22.12.0') {
    Write-Host "Installing or updating Node.js LTS..."
    Install-WingetPackage 'OpenJS.NodeJS.LTS'
    $node = Get-Command node.exe -ErrorAction Stop
    $nodeVersion = [version]((& node.exe --version).TrimStart('v'))
}
if ($nodeVersion -lt [version]'22.12.0') {
    throw "Node.js 22.12 or newer is required. Detected $nodeVersion."
}

Write-Host "[2/6] Checking .NET SDK..."
$dotnet = Get-Command dotnet.exe -ErrorAction SilentlyContinue
$hasNet8 = $false
if ($dotnet) {
    $sdkList = & dotnet.exe --list-sdks
    $hasNet8 = [bool]($sdkList | Where-Object { $_ -match '^8\.' })
}
if (-not $hasNet8) {
    Write-Host "Installing .NET SDK 8..."
    Install-WingetPackage 'Microsoft.DotNet.SDK.8'
    $dotnet = Get-Command dotnet.exe -ErrorAction Stop
    $sdkList = & dotnet.exe --list-sdks
    if (-not ($sdkList | Where-Object { $_ -match '^8\.' })) {
        throw ".NET SDK 8 was not detected after installation."
    }
}

Write-Host "[3/6] Installing project dependencies..."
& npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) {
    throw "npm ci failed with exit code $LASTEXITCODE."
}

Write-Host "[4/6] Building the map..."
& npm.cmd run build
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
& dotnet.exe @publishArgs
if ($LASTEXITCODE -ne 0) {
    throw "The Windows desktop publish failed with exit code $LASTEXITCODE."
}

$runtime = Join-Path $publish 'runtime'
$runtimeProject = Join-Path $runtime 'project'
New-Item -ItemType Directory -Force -Path $runtimeProject | Out-Null
Copy-Item $node.Source (Join-Path $runtime 'node.exe')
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
Set-Content -Encoding Ascii $launcherContent -Path $launcher

Write-Host "[6/6] Creating the portable ZIP..."
$zipPath = Join-Path $projectRoot 'Kamchatka-Desktop-win-x64.zip'
if (Test-Path $zipPath) {
    Remove-Item $zipPath -Force
}
Compress-Archive -Path (Join-Path $publish '*') -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host ""
Write-Host "BUILD COMPLETED"
Write-Host "Application: $publish\Kamchatka.Desktop.exe"
Write-Host "Portable ZIP: $zipPath"
Write-Host "Starting the desktop application..."
Start-Process (Join-Path $publish 'Kamchatka.Desktop.exe')
