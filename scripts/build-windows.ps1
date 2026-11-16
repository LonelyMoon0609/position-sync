param(
    [Parameter(Mandatory)] [string] $WebView2Package
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$webView = Join-Path $WebView2Package 'lib/net462'
$core = Join-Path $webView 'Microsoft.Web.WebView2.Core.dll'
$winForms = Join-Path $webView 'Microsoft.Web.WebView2.WinForms.dll'
$native = Join-Path $WebView2Package 'build/native/x64/WebView2Loader.dll'
$output = Join-Path $root 'release/windows-x64'
New-Item -ItemType Directory -Force $output | Out-Null

$exe = Join-Path $output 'PositionSync.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$exe" "/r:$core" "/r:$winForms" (Join-Path $root 'windows/Client.cs')
if ($LASTEXITCODE) { throw "Windows build failed with code $LASTEXITCODE" }
Copy-Item -LiteralPath $core, $winForms, $native -Destination $output
Copy-Item -LiteralPath (Join-Path $WebView2Package 'LICENSE.txt') -Destination (Join-Path $output 'WebView2-LICENSE.txt')
Compress-Archive -Path (Join-Path $output '*') -DestinationPath (Join-Path $root 'release/PositionSync-Windows-x64.zip') -Force
