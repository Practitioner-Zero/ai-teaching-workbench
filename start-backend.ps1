$ErrorActionPreference = 'Stop'

$backendDir = Join-Path $PSScriptRoot 'backend'
$localDataDir = if ($env:TEACHING_WORKBENCH_LOCAL_DATA) { $env:TEACHING_WORKBENCH_LOCAL_DATA } else { Join-Path (Split-Path (Split-Path $PSScriptRoot)) '.local-data' }
$configScript = Join-Path $localDataDir 'teaching-workbench-backend.local.ps1'
$javaHome = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { Join-Path $env:USERPROFILE '.jdks\jbr-21.0.11' }

if (-not (Test-Path -LiteralPath (Join-Path $javaHome 'bin/java.exe'))) {
  throw "找不到 Java 21：$javaHome"
}
if (-not (Test-Path -LiteralPath (Join-Path $backendDir 'mvnw.cmd'))) {
  throw "找不到后端 Maven Wrapper：$backendDir"
}
if (-not (Test-Path -LiteralPath $configScript)) {
  throw "找不到后端本机配置脚本：$configScript"
}

$env:JAVA_HOME = $javaHome
$env:Path = "$javaHome/bin;$env:Path"
. $configScript

if (-not $env:DB_URL -or -not $env:DB_USERNAME -or -not $env:DB_PASSWORD) {
  throw '后端数据库环境变量未完整加载，请检查 backend.local.ps1。'
}

Set-Location $backendDir
Write-Host "正在启动 Spring Boot（端口 $($env:SERVER_PORT)；数据库地址已加载，不显示凭据）..."
& (Join-Path $backendDir 'mvnw.cmd') spring-boot:run
if ($LASTEXITCODE -ne 0) {
  throw "Spring Boot 已退出，退出码：$LASTEXITCODE。请查看上方启动日志。"
}
