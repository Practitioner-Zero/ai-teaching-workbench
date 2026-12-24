param(
  [Parameter(Mandatory = $true)][string]$ServerUrl
)

$ErrorActionPreference = "Stop"
$serverUri = [uri]$ServerUrl
if (-not $serverUri.IsAbsoluteUri -or ($serverUri.Scheme -ne "https" -and $serverUri.Scheme -ne "http") -or $serverUri.UserInfo -or $serverUri.Query -or $serverUri.Fragment) {
  throw "请填写有效的 HTTP/HTTPS 站点地址，例如 http://101.43.38.112/today 或 https://your-domain.com/today"
}
$node = if ($env:TEACHING_WORKBENCH_NODE_EXE) { $env:TEACHING_WORKBENCH_NODE_EXE } elseif (Test-Path "D:/nvm/nvm/v20.19.0/node.exe") { "D:/nvm/nvm/v20.19.0/node.exe" } else { (Get-Command node).Source }
$javaHome = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { Join-Path $env:USERPROFILE ".jdks/jbr-21.0.11" }
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "D:/Dev/Android/Sdk" }
foreach ($requiredPath in @($node, "$javaHome/bin/java.exe", $sdk)) {
  if (-not (Test-Path -LiteralPath $requiredPath)) { throw "缺少构建环境：$requiredPath" }
}
$previousJava = $env:JAVA_HOME
$previousSdk = $env:ANDROID_HOME
$previousPath = $env:Path
$previousUrl = $env:CAPACITOR_SERVER_URL
Push-Location (Join-Path $PSScriptRoot "frontend")
try {
  $env:JAVA_HOME = $javaHome
  $env:ANDROID_HOME = $sdk
  $env:Path = "$(Split-Path $node);$javaHome/bin;$env:Path"
  $env:CAPACITOR_SERVER_URL = $ServerUrl.TrimEnd("/")
  & $node "node_modules/typescript/bin/tsc" -b
  if ($LASTEXITCODE -ne 0) { throw "前端类型检查失败。" }
  & $node "node_modules/vite/bin/vite.js" build
  if ($LASTEXITCODE -ne 0) { throw "前端构建失败。" }
  & $node "node_modules/@capacitor/cli/bin/capacitor" sync android
  if ($LASTEXITCODE -ne 0) { throw "Android 资源同步失败。" }
  Push-Location android
  try {
    & ./gradlew.bat assembleDebug --console=plain
    if ($LASTEXITCODE -ne 0) { throw "Android 打包失败。" }
  } finally { Pop-Location }
  $metadata = Get-Content "android/app/build/outputs/apk/debug/output-metadata.json" -Raw -Encoding UTF8 | ConvertFrom-Json
  $version = $metadata.elements[0].versionName
  $outputDir = Join-Path $PSScriptRoot "output/apk"
  [void][IO.Directory]::CreateDirectory($outputDir)
  $destination = Join-Path $outputDir "kexu-$version-$(Get-Date -Format yyyyMMdd-HHmmss).apk"
  Copy-Item -LiteralPath "android/app/build/outputs/apk/debug/app-debug.apk" -Destination $destination -ErrorAction Stop
  $publicDownloadsDir = Join-Path $PSScriptRoot "frontend/public/downloads"
  [void][IO.Directory]::CreateDirectory($publicDownloadsDir)
  $publicApk = Join-Path $publicDownloadsDir "kexu.apk"
  Copy-Item -LiteralPath "android/app/build/outputs/apk/debug/app-debug.apk" -Destination $publicApk -Force -ErrorAction Stop
  Write-Host "APK 已生成：$destination"
  Write-Host "官网直链包已更新：$publicApk"
  Write-Host "服务地址：$($env:CAPACITOR_SERVER_URL)"
} finally {
  Pop-Location
  $env:JAVA_HOME = $previousJava
  $env:ANDROID_HOME = $previousSdk
  $env:Path = $previousPath
  $env:CAPACITOR_SERVER_URL = $previousUrl
}
