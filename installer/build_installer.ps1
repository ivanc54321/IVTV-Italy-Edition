$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$InstallerDir = $PSScriptRoot
$CacheDir = Join-Path $InstallerDir "cache"
$StagingDir = Join-Path $InstallerDir "staging"
$RuntimeDir = Join-Path $StagingDir "runtime"
$DistDir = Join-Path $ProjectRoot "dist"

$PythonVersion = "3.13.5"
$PythonZipName = "python-$PythonVersion-embed-amd64.zip"
$PythonZipUrl = "https://www.python.org/ftp/python/$PythonVersion/$PythonZipName"
$PythonZipPath = Join-Path $CacheDir $PythonZipName
$FFmpegArchiveName = "ffmpeg-master-latest-win64-lgpl-shared.zip"
$FFmpegArchiveUrl = "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/$FFmpegArchiveName"
$FFmpegArchivePath = Join-Path $CacheDir $FFmpegArchiveName
# Keep the LGPL runtime pinned; refresh the checksum and notice together when upgrading it.
$FFmpegArchiveSha256 = "f6b6e5f8eb45baef9a8c1f0c58b5e18082e0d80b1cfd624b24f50e917a270430"
$FFmpegExtractDir = Join-Path $CacheDir "ffmpeg-lgpl-extracted"
$FFmpegBuildRoot = Join-Path $FFmpegExtractDir "ffmpeg-master-latest-win64-lgpl-shared"

New-Item -ItemType Directory -Force -Path $CacheDir, $DistDir | Out-Null

# 0. Auto-increment build number (installer\build_number.txt) -> version 2.0.<N>
$BuildNumberFile = Join-Path $InstallerDir "build_number.txt"
$BuildNumber = 0
if (Test-Path $BuildNumberFile) { $BuildNumber = [int]((Get-Content $BuildNumberFile -Raw).Trim()) }
$BuildNumber++
$AppVersion = "2.0.$BuildNumber"
Set-Content -Path $BuildNumberFile -Value $BuildNumber
Write-Host "Building IVTV version $AppVersion" -ForegroundColor Magenta

# 1. Download official signed Python Windows Embeddable Package (cached)
if (-not (Test-Path $PythonZipPath)) {
    Write-Host "Downloading Python $PythonVersion embeddable runtime..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $PythonZipUrl -OutFile $PythonZipPath -UseBasicParsing
} else {
    Write-Host "Using cached $PythonZipName" -ForegroundColor Green
}

# 2. Download and verify the LGPL shared FFmpeg build used for local thumbnails/transcoding
if (-not (Test-Path $FFmpegArchivePath)) {
    Write-Host "Downloading LGPL FFmpeg runtime..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $FFmpegArchiveUrl -OutFile $FFmpegArchivePath -UseBasicParsing
} else {
    Write-Host "Using cached $FFmpegArchiveName" -ForegroundColor Green
}
$ActualFFmpegSha256 = (Get-FileHash -Path $FFmpegArchivePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($ActualFFmpegSha256 -ne $FFmpegArchiveSha256) {
    throw "FFmpeg archive checksum mismatch: $ActualFFmpegSha256"
}

# 3. Prepare clean staging directory
if (Test-Path $StagingDir) {
    Remove-Item -Recurse -Force $StagingDir
}
New-Item -ItemType Directory -Force -Path $StagingDir, $RuntimeDir | Out-Null

Write-Host "Extracting Python embeddable runtime..." -ForegroundColor Cyan
Expand-Archive -Path $PythonZipPath -DestinationPath $RuntimeDir -Force

# Allow embedded Python to import sibling modules (user_db.py, youtube_provider.py, etc.) from parent app directory
$PthFile = Get-ChildItem -Path $RuntimeDir -Filter "python*._pth" | Select-Object -First 1
if (-not $PthFile) {
    throw "Could not find python*._pth in $RuntimeDir"
}
$PthContent = Get-Content -Path $PthFile.FullName -Raw
if ($PthContent -notmatch "(?m)^\.\.$") {
    Add-Content -Path $PthFile.FullName -Value "`r`n.."
}

# 4. Compile clean native Windows launcher IVTV.exe (zero VBScript / WMI / BAT triggers)
$CscExe = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $CscExe)) {
    $CscExe = "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path $CscExe)) {
    throw ".NET Framework C# compiler (csc.exe) not found."
}

$LauncherCs = Join-Path $InstallerDir "IVTVLauncher.cs"
$IconPath = Join-Path $ProjectRoot "assets\ivtv.ico"
$StagedLauncherExe = Join-Path $StagingDir "IVTV.exe"
$RootLauncherExe = Join-Path $ProjectRoot "IVTV.exe"

Write-Host "Compiling native IVTV.exe Windows launcher..." -ForegroundColor Cyan
& $CscExe /nologo /optimize+ /target:winexe /platform:x64 "/win32icon:$IconPath" "/out:$StagedLauncherExe" /r:System.dll /r:System.Windows.Forms.dll $LauncherCs
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile IVTV.exe!"
}
Copy-Item -Path $StagedLauncherExe -Destination $RootLauncherExe -Force

# 5. Copy clean runtime files (no .vbs or .bat scripts inside packaged app to prevent AV false positives)
$RuntimeFiles = @(
    "index.html",
    "manifest.webmanifest",
    "sw.js",
    "server.py",
    "local_media.py",
    "user_db.py",
    "us_epg_generator.py",
    "plex_provider.py",
    "radio_provider.py",
    "youtube_provider.py",
    "hydra_provider.py",
    "local_media.py",
    "mytelly_epg_cache.json"
)

foreach ($File in $RuntimeFiles) {
    $Src = Join-Path $ProjectRoot $File
    if (Test-Path $Src) {
        Copy-Item -Path $Src -Destination $StagingDir -Force
    }
}

$RuntimeFolders = @("css", "js", "assets")
foreach ($Folder in $RuntimeFolders) {
    $Src = Join-Path $ProjectRoot $Folder
    if (Test-Path $Src) {
        Copy-Item -Path $Src -Destination $StagingDir -Recurse -Force
    }
}

# Include only the FFmpeg CLI tools and their shared runtime libraries.
if (-not (Test-Path (Join-Path $FFmpegBuildRoot "bin\ffmpeg.exe"))) {
    if (Test-Path $FFmpegExtractDir) {
        Remove-Item -Recurse -Force $FFmpegExtractDir
    }
    Expand-Archive -Path $FFmpegArchivePath -DestinationPath $FFmpegExtractDir -Force
}
$FFmpegBinSource = Join-Path $FFmpegBuildRoot "bin"
if (-not (Test-Path (Join-Path $FFmpegBinSource "ffmpeg.exe")) -or
    -not (Test-Path (Join-Path $FFmpegBinSource "ffprobe.exe"))) {
    throw "Verified FFmpeg archive did not contain ffmpeg.exe and ffprobe.exe."
}
$StagedBin = Join-Path $StagingDir "bin"
New-Item -ItemType Directory -Force -Path $StagedBin | Out-Null
Copy-Item -Path (Join-Path $FFmpegBinSource "*.dll") -Destination $StagedBin -Force
Copy-Item -Path (Join-Path $FFmpegBinSource "ffmpeg.exe"), (Join-Path $FFmpegBinSource "ffprobe.exe") -Destination $StagedBin -Force
$LicenseDir = Join-Path $StagingDir "licenses"
New-Item -ItemType Directory -Force -Path $LicenseDir | Out-Null
Copy-Item -Path (Join-Path $FFmpegBuildRoot "LICENSE.txt") -Destination (Join-Path $LicenseDir "FFmpeg-LICENSE.txt") -Force
Copy-Item -Path (Join-Path $InstallerDir "FFmpeg-THIRD-PARTY-NOTICE.txt") -Destination $StagingDir -Force

# Remove unused backup/debug assets from staging
$ExcludePaths = @(
    (Join-Path $StagingDir "assets\New folder"),
    (Join-Path $StagingDir "assets\videos\ivtv-intro-original.mp4"),
    (Join-Path $StagingDir "assets\images\debug_top_nav.png")
)
foreach ($Ex in $ExcludePaths) {
    if (Test-Path $Ex) {
        Remove-Item -Path $Ex -Recurse -Force
    }
}

# 6. Smoke-test embedded Python and FFmpeg runtimes
Write-Host "Verifying bundled Python runtime..." -ForegroundColor Cyan
$EmbeddedPython = Join-Path $RuntimeDir "python.exe"
$SmokeTest = & $EmbeddedPython -c "import sys, sqlite3, http.server, urllib.request, subprocess, local_media, user_db, youtube_provider, radio_provider, plex_provider, hydra_provider; assert local_media.has_ffmpeg(); assert local_media.find_h264_encoder(); subprocess.run([local_media.find_tool('ffmpeg'), '-version'], capture_output=True, check=True); subprocess.run([local_media.find_tool('ffprobe'), '-version'], capture_output=True, check=True); print('EMBEDDED_PYTHON_AND_FFMPEG_OK', sys.version.split()[0])"
if ($LASTEXITCODE -ne 0) {
    throw "Embedded Python runtime smoke test failed!"
}
Write-Host "  $SmokeTest" -ForegroundColor Green

# Clean artifacts created by the smoke test so target PCs start fresh (note: youtube_provider has built-in OAuth Client IDs)
foreach ($TempArtifact in @("ivtv_users.db", "youtube_auth.json", "ivtv_app_state.json", "__pycache__")) {
    $P = Join-Path $StagingDir $TempArtifact
    if (Test-Path $P) {
        Remove-Item -Path $P -Recurse -Force
    }
}

# 7. Build Zero-Installer Portable ZIP (bypasses browser single-EXE download blocks on other PCs)
$PortableZip = Join-Path $DistDir "IVTV-v$AppVersion-Portable.zip"
if (Test-Path $PortableZip) {
    Remove-Item -Force $PortableZip
}
Write-Host "Creating portable ZIP package (IVTV-2.0-Portable.zip)..." -ForegroundColor Cyan
$PortableWrapperDir = Join-Path $InstallerDir "portable_root"
if (Test-Path $PortableWrapperDir) {
    Remove-Item -Recurse -Force $PortableWrapperDir
}
$PortableAppDir = Join-Path $PortableWrapperDir "IVTV 2.0"
New-Item -ItemType Directory -Force -Path $PortableAppDir | Out-Null
Copy-Item -Path (Join-Path $StagingDir "*") -Destination $PortableAppDir -Recurse -Force
Compress-Archive -Path $PortableAppDir -DestinationPath $PortableZip -CompressionLevel Optimal -Force
Remove-Item -Recurse -Force $PortableWrapperDir
$ZipSizeMB = [Math]::Round((Get-Item $PortableZip).Length / 1MB, 2)
Write-Host "  Portable ZIP built at: $PortableZip ($ZipSizeMB MB)" -ForegroundColor Green
Set-Content -Path (Join-Path $StagingDir "version.txt") -Value $AppVersion

# 8. Locate Inno Setup Compiler (ISCC.exe)
$IsccCandidates = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe"
)
$IsccExe = $IsccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $IsccExe) {
    throw "Inno Setup 6 (ISCC.exe) not found."
}

# 9. Build IVTV-2.0-Final.exe
$IssPath = Join-Path $InstallerDir "ivtv_setup.iss"
Write-Host "Compiling Windows installer with Inno Setup..." -ForegroundColor Cyan
& $IsccExe "/DMyAppVersion=$AppVersion" $IssPath
if ($LASTEXITCODE -ne 0) {
    throw "Inno Setup compilation failed with exit code $LASTEXITCODE"
}

$OutputExe = Join-Path $DistDir "LeoTV-v$AppVersion-Setup.exe"
$SizeMB = [Math]::Round((Get-Item $OutputExe).Length / 1MB, 2)
Write-Host "`nSUCCESS! Installer built at: $OutputExe ($SizeMB MB)" -ForegroundColor Green
