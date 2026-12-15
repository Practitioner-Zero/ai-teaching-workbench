$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$logDir = Join-Path $root '.logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

$venvPy = Join-Path $root '.venv\Scripts\python.exe'
$nodeDir = if ($env:TEACHING_WORKBENCH_NODE_DIR) { $env:TEACHING_WORKBENCH_NODE_DIR } elseif (Test-Path 'D:\nvm\nvm\v20.19.0') { 'D:\nvm\nvm\v20.19.0' } else { Split-Path (Get-Command node).Source }
$javaHome = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { Join-Path $env:USERPROFILE '.jdks\jbr-21.0.11' }
$localDataDir = if ($env:TEACHING_WORKBENCH_LOCAL_DATA) { $env:TEACHING_WORKBENCH_LOCAL_DATA } else { Join-Path (Split-Path (Split-Path $root)) '.local-data' }
$pgBin = if ($env:TEACHING_WORKBENCH_PG_BIN) { $env:TEACHING_WORKBENCH_PG_BIN } elseif (Test-Path 'D:\postgresql\bin\postgres.exe') { 'D:\postgresql\bin\postgres.exe' } else { (Get-Command postgres).Source }
$pgData = if ($env:PGDATA) { $env:PGDATA } else { Join-Path $localDataDir 'teaching-workbench-postgres-5434' }
$backendEnvScript = Join-Path $localDataDir 'teaching-workbench-backend.local.ps1'
$ollamaExe = if ($env:TEACHING_WORKBENCH_OLLAMA_EXE) { $env:TEACHING_WORKBENCH_OLLAMA_EXE } elseif (Test-Path 'D:\Ollama\Ollama\ollama.exe') { 'D:\Ollama\Ollama\ollama.exe' } else { (Get-Command ollama).Source }
$ollamaModels = if ($env:OLLAMA_MODELS) { $env:OLLAMA_MODELS } else { 'D:\Ollama\models' }

function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Start-Bg([string]$Title, [string]$Slug, [int]$Port, [string]$Cmd) {
    if (Test-PortListening $Port) {
        Write-Host "  [SKIP] $Title (:$Port 已在线)" -ForegroundColor DarkGray
        return
    }
    Write-Host "  [BOOT] 静默启动 $Title (:$Port)..." -ForegroundColor Cyan
    $logFile = Join-Path $logDir "$Slug.log"
    $wrapped = "& { $Cmd } *>> '$logFile'"
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($wrapped))

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'powershell.exe'
    $psi.Arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $encoded"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.WorkingDirectory = $root
    [System.Diagnostics.Process]::Start($psi) | Out-Null
}

Write-Host "`n=== 一键静默启动「教时账本」全套本地服务（无弹窗，日志见 .logs/） ===" -ForegroundColor Cyan

Start-Bg 'PostgreSQL'          'postgres'      5434  "& '$pgBin' -D '$pgData' -p 5434 -h 127.0.0.1"
Start-Bg 'Ollama'              'ollama'        11434 "`$env:OLLAMA_MODELS='$ollamaModels'; `$env:OLLAMA_HOST='127.0.0.1:11434'; & '$ollamaExe' serve"
Start-Bg 'Vector Store'        'vector-store'  19530 "Set-Location '$root\vector-store'; & '$venvPy' -m uvicorn app:app --host 127.0.0.1 --port 19530 --workers 1 --no-access-log"
Start-Bg 'Local Reranker'      'reranker'      18082 "`$env:HF_HUB_OFFLINE='1'; `$env:TRANSFORMERS_OFFLINE='1'; Set-Location '$root\reranker'; & '$venvPy' -m uvicorn app:app --host 127.0.0.1 --port 18082 --workers 1 --no-access-log"
Start-Bg 'Doc Parser & VLM'    'doc-parser'    18083 "Set-Location '$root\doc-parser'; & '$venvPy' -m uvicorn app:app --host 127.0.0.1 --port 18083 --workers 1 --no-access-log"
Start-Bg 'LlamaIndex BM25'     'bm25'          18084 "Set-Location '$root\agent-runtime\scripts'; & '$venvPy' -m uvicorn llama_retrieval.app:app --host 127.0.0.1 --port 18084 --workers 1 --no-access-log"
Start-Bg 'Spring Boot Backend' 'backend'       18080 "`$env:AUTH_COOKIE_SECURE='true'; `$env:JAVA_HOME='$javaHome'; `$env:Path='$javaHome\bin;' + `$env:Path; . '$backendEnvScript'; Set-Location '$root\backend'; & '$root\backend\mvnw.cmd' spring-boot:run"
Start-Bg 'Agent Runtime'       'agent-runtime' 18081 "`$env:Path='$nodeDir;' + `$env:Path; Set-Location '$root\agent-runtime'; & pnpm start"
Start-Bg 'Frontend Preview'    'frontend'      4173  "`$env:Path='$nodeDir;' + `$env:Path; & '$nodeDir\node.exe' '$root\frontend\node_modules\vite\bin\vite.js' preview --host 127.0.0.1 --port 4173 --strictPort --config '$root\frontend\vite.config.ts' '$root\frontend'"

Write-Host "`n等待核心服务就绪（最多 45 秒）..." -ForegroundColor DarkCyan
for ($i = 0; $i -lt 45; $i++) {
    if ((Test-PortListening 18080) -and (Test-PortListening 18081) -and (Test-PortListening 18083) -and (Test-PortListening 18084) -and (Test-PortListening 19530) -and (Test-PortListening 4173)) {
        break
    }
    Start-Sleep -Seconds 1
}

& (Join-Path $root 'check-health.ps1')
