$ErrorActionPreference = 'Stop'

$pgCtl = 'D:/postgresql/bin/pg_ctl.exe'
$dataDir = 'D:/AI study plan/.local-data/teaching-workbench-postgres-5434'
$logFile = 'D:/AI study plan/.local-data/teaching-workbench-postgres-start.log'

if (-not (Test-Path -LiteralPath $pgCtl)) {
  throw "找不到 PostgreSQL 启动程序：$pgCtl"
}
if (-not (Test-Path -LiteralPath (Join-Path $dataDir 'PG_VERSION'))) {
  throw "不是有效的 PostgreSQL 数据目录：$dataDir"
}

& $pgCtl -D $dataDir status 2>$null
if ($LASTEXITCODE -eq 0) {
  Write-Host '教培项目 PostgreSQL 已经在运行（127.0.0.1:5434）。'
  return
}

& $pgCtl -D $dataDir -l $logFile -o '-p 5434 -h 127.0.0.1' start
if ($LASTEXITCODE -ne 0) {
  throw 'PostgreSQL 启动失败，请查看 .local-data/teaching-workbench-postgres-start.log。'
}

Write-Host '教培项目 PostgreSQL 已启动：127.0.0.1:5434/teaching_workbench'
