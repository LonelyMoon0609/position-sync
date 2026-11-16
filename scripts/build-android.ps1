param(
    [Parameter(Mandatory)] [string] $JavaHome,
    [Parameter(Mandatory)] [string] $AndroidJar,
    [Parameter(Mandatory)] [string] $BuildTools
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$java = (Resolve-Path $JavaHome).Path
$platform = (Resolve-Path $AndroidJar).Path
$tools = (Resolve-Path $BuildTools).Path
$output = Join-Path $root 'release'
$buildDir = Join-Path ([System.IO.Path]::GetTempPath()) ('PositionSync-build-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force $output, (Join-Path $buildDir 'classes'), (Join-Path $buildDir 'dex') | Out-Null

function Invoke-Compiler {
    param([string] $program, [string[]] $arguments)
    & $program @arguments
    if ($LASTEXITCODE) { throw "Build command failed: $program ($LASTEXITCODE)" }
}

try {
    $resources = Join-Path $buildDir 'resources.zip'
    $unaligned = Join-Path $buildDir 'unaligned.apk'
    $aligned = Join-Path $buildDir 'aligned.apk'
    $classes = Join-Path $buildDir 'classes'
    $classArchive = Join-Path $buildDir 'classes.jar'
    $dex = Join-Path $buildDir 'dex'
    Invoke-Compiler (Join-Path $tools 'aapt2.exe') @('compile', '--dir', (Join-Path $root 'android/res'), '-o', $resources)
    Invoke-Compiler (Join-Path $tools 'aapt2.exe') @('link', '--manifest', (Join-Path $root 'android/AndroidManifest.xml'), '-I', $platform, '-o', $unaligned, $resources)
    Invoke-Compiler (Join-Path $java 'bin/javac.exe') @('--release', '8', '-encoding', 'UTF-8', '-cp', $platform, '-d', $classes, (Join-Path $root 'android/src/MainActivity.java'))
    Invoke-Compiler (Join-Path $java 'bin/jar.exe') @('cf', $classArchive, '-C', $classes, '.')
    Invoke-Compiler (Join-Path $java 'bin/java.exe') @('-classpath', (Join-Path $tools 'lib/d8.jar'), 'com.android.tools.r8.D8', '--release', '--lib', $platform, '--min-api', '26', '--output', $dex, $classArchive)

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::Open($unaligned, 'Update')
    try {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $dex 'classes.dex'), 'classes.dex') | Out-Null
    } finally { $zip.Dispose() }
    Invoke-Compiler (Join-Path $tools 'zipalign.exe') @('-f', '4', $unaligned, $aligned)

    $keys = Join-Path $env:LOCALAPPDATA 'PositionSyncSigning'
    New-Item -ItemType Directory -Force $keys | Out-Null
    $key = Join-Path $keys 'position-sync.p12'
    $passwordFile = Join-Path $keys 'key-password.txt'
    if (!(Test-Path -LiteralPath $key)) {
        $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
        $env:POSITION_SYNC_SIGNING_PASSWORD = $password
        Invoke-Compiler (Join-Path $java 'bin/keytool.exe') @('-genkeypair', '-keystore', $key, '-storetype', 'PKCS12',
            '-storepass:env', 'POSITION_SYNC_SIGNING_PASSWORD', '-alias', 'position-sync',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Position Sync')
        Set-Content -LiteralPath $passwordFile -Encoding ascii -NoNewline -Value $password
    }
    $env:POSITION_SYNC_SIGNING_PASSWORD = (Get-Content -LiteralPath $passwordFile -Raw).Trim()
    $signer = Join-Path $tools 'lib/apksigner.jar'
    $final = Join-Path $output 'PositionSync-Android.apk'
    Invoke-Compiler (Join-Path $java 'bin/java.exe') @('-jar', $signer, 'sign', '--ks', $key, '--ks-pass', 'env:POSITION_SYNC_SIGNING_PASSWORD', '--out', $final, $aligned)
    Invoke-Compiler (Join-Path $java 'bin/java.exe') @('-jar', $signer, 'verify', '--verbose', $final)
} finally {
    Remove-Item Env:POSITION_SYNC_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    $createdPath = (Resolve-Path -LiteralPath $buildDir).Path
    $parent = (Resolve-Path -LiteralPath ([System.IO.Path]::GetTempPath())).Path.TrimEnd('\')
    if ($createdPath.StartsWith($parent + '\PositionSync-build-', [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $createdPath -Recurse -Force
    }
}
