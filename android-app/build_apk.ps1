param(
    [ValidateSet("all", "mobile", "tv")]
    [string]$Target = "all"
)

$ErrorActionPreference = "Stop"

$AndroidDir = $PSScriptRoot
$ProjectRoot = Split-Path -Parent $AndroidDir
$WwwDir = Join-Path $AndroidDir "app\src\main\assets\www"
$ResDir = Join-Path $AndroidDir "app\src\main\res"
$TvBannerDir = Join-Path $AndroidDir "app\src\tv\res\drawable-xhdpi"
$DistDir = Join-Path $ProjectRoot "dist"

New-Item -ItemType Directory -Force -Path $DistDir, $TvBannerDir | Out-Null

# 1. Sync clean web assets into android-app/app/src/main/assets/www
if (Test-Path $WwwDir) {
    Remove-Item -Recurse -Force $WwwDir
}
New-Item -ItemType Directory -Force -Path $WwwDir | Out-Null

$WebFiles = @(
    "index.html",
    "manifest.webmanifest",
    "sw.js",
    "live_epg_cache.json",
    "mytelly_epg_cache.json"
)
foreach ($File in $WebFiles) {
    $Src = Join-Path $ProjectRoot $File
    if (Test-Path $Src) {
        Copy-Item -Path $Src -Destination $WwwDir -Force
    }
}

foreach ($Folder in @("css", "js", "assets")) {
    $Src = Join-Path $ProjectRoot $Folder
    if (Test-Path $Src) {
        Copy-Item -Path $Src -Destination $WwwDir -Recurse -Force
    }
}

# Remove unused backup/debug assets
foreach ($Ex in @(
    (Join-Path $WwwDir "assets\New folder"),
    (Join-Path $WwwDir "assets\videos\ivtv-intro-original.mp4"),
    (Join-Path $WwwDir "assets\images\debug_top_nav.png")
)) {
    if (Test-Path $Ex) {
        Remove-Item -Path $Ex -Recurse -Force
    }
}

# 2. Replace default template launcher icons with IVTV icon
$IconSrc = Join-Path $ProjectRoot "assets\icon-512.png"
if (Test-Path $IconSrc) {
    foreach ($Density in @("mipmap-mdpi", "mipmap-hdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi")) {
        $Dir = Join-Path $ResDir $Density
        if (Test-Path $Dir) {
            Get-ChildItem $Dir -Filter "ic_launcher*.webp" | Remove-Item -Force
            Copy-Item $IconSrc (Join-Path $Dir "ic_launcher.png") -Force
            Copy-Item $IconSrc (Join-Path $Dir "ic_launcher_round.png") -Force
        }
    }
}

# 3. Generate 320x180 Android TV Leanback banner (tv_banner.png)
Add-Type -AssemblyName System.Drawing
$BannerPath = Join-Path $TvBannerDir "tv_banner.png"
$LogoSrc = Join-Path $ProjectRoot "assets\images\ivtv-logo.png"
$Bmp = New-Object System.Drawing.Bitmap(320, 180)
$G = [System.Drawing.Graphics]::FromImage($Bmp)
$G.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$G.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$BgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0, 0)),
    (New-Object System.Drawing.Point(320, 180)),
    ([System.Drawing.Color]::FromArgb(255, 8, 16, 13)),
    ([System.Drawing.Color]::FromArgb(255, 14, 34, 24))
)
$G.FillRectangle($BgBrush, 0, 0, 320, 180)
if (Test-Path $LogoSrc) {
    $LogoImg = [System.Drawing.Image]::FromFile($LogoSrc)
    $MaxW = 210.0
    $MaxH = 88.0
    $Scale = [Math]::Min($MaxW / $LogoImg.Width, $MaxH / $LogoImg.Height)
    $DrawW = [int]($LogoImg.Width * $Scale)
    $DrawH = [int]($LogoImg.Height * $Scale)
    $DrawX = [int]((320 - $DrawW) / 2)
    $DrawY = [int]((135 - $DrawH) / 2)
    $G.DrawImage($LogoImg, $DrawX, $DrawY, $DrawW, $DrawH)
    $LogoImg.Dispose()
}
$Font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
$TextBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 240, 118))
$Fmt = New-Object System.Drawing.StringFormat
$Fmt.Alignment = [System.Drawing.StringAlignment]::Center
$G.DrawString("SMART TV EDITION", $Font, $TextBrush, (New-Object System.Drawing.RectangleF(0, 136, 320, 28)), $Fmt)
$Bmp.Save($BannerPath, [System.Drawing.Imaging.ImageFormat]::Png)
$TextBrush.Dispose(); $Font.Dispose(); $BgBrush.Dispose(); $G.Dispose(); $Bmp.Dispose()

# 4. Locate JDK 17 and Android SDK
$JdkDir = Get-ChildItem "C:\Program Files\Microsoft" -Directory -Filter "jdk-17*" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $JdkDir) {
    throw "JDK 17 not found under C:\Program Files\Microsoft"
}
$env:JAVA_HOME = $JdkDir.FullName
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$SdkEscaped = $env:ANDROID_HOME.Replace("\", "\\")
Set-Content -Path (Join-Path $AndroidDir "local.properties") -Value "sdk.dir=$SdkEscaped" -Encoding ASCII

# 5. Build requested flavor(s) as properly signed Release APKs (V1 + V2)
$Tasks = @()
if ($Target -eq "all" -or $Target -eq "mobile") { $Tasks += "assembleMobileRelease" }
if ($Target -eq "all" -or $Target -eq "tv") { $Tasks += "assembleTvRelease" }

Write-Host "Building Release Android APK ($Target)..." -ForegroundColor Cyan
Push-Location $AndroidDir
try {
    & .\gradlew.bat @Tasks --no-daemon
    if ($LASTEXITCODE -ne 0) {
        throw "Gradle build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

$BuildNumFile = Join-Path $ProjectRoot "installer\build_number.txt"
$BuildNum = if (Test-Path $BuildNumFile) { (Get-Content $BuildNumFile -Raw).Trim() } else { "160" }
$AppVer = "2.0.$BuildNum"

if ($Target -eq "all" -or $Target -eq "mobile") {
    $BuiltMobile = Join-Path $AndroidDir "app\build\outputs\apk\mobile\release\app-mobile-release.apk"
    $DestMobile = Join-Path $DistDir "IVTV-v$AppVer.apk"
    Copy-Item -Path $BuiltMobile -Destination $DestMobile -Force
    $SizeMB = [Math]::Round((Get-Item $DestMobile).Length / 1MB, 2)
    Write-Host "SUCCESS! Tablet/Mobile Release APK: $DestMobile ($SizeMB MB)" -ForegroundColor Green
}

if ($Target -eq "all" -or $Target -eq "tv") {
    $BuiltTv = Join-Path $AndroidDir "app\build\outputs\apk\tv\release\app-tv-release.apk"
    $DestTv = Join-Path $DistDir "IVTV-v$AppVer-XGODY-TV.apk"
    Copy-Item -Path $BuiltTv -Destination $DestTv -Force
    $SizeMB = [Math]::Round((Get-Item $DestTv).Length / 1MB, 2)
    Write-Host "SUCCESS! XGODY / Android Smart TV Release APK: $DestTv ($SizeMB MB)" -ForegroundColor Green
}
