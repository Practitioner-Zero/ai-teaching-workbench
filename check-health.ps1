$ErrorActionPreference = 'SilentlyContinue'

Write-Host "`n=== 教时账本 · 本地全栈健康巡检 ===" -ForegroundColor Cyan

$checks = @(
    @{ Name = 'PostgreSQL DB';   Port = 5434;  Url = $null;                                    Expect = @() },
    @{ Name = 'Spring Boot API'; Port = 18080; Url = 'http://127.0.0.1:18080/api/auth/me';     Expect = @(200, 401) },
    @{ Name = 'Agent Runtime';   Port = 18081; Url = 'http://127.0.0.1:18081/health';          Expect = @(200) },
    @{ Name = 'Local Reranker';  Port = 18082; Url = 'http://127.0.0.1:18082/health';          Expect = @(200) },
    @{ Name = 'Doc Parser/VLM';  Port = 18083; Url = 'http://127.0.0.1:18083/health';          Expect = @(200) },
    @{ Name = 'LlamaIndex BM25'; Port = 18084; Url = 'http://127.0.0.1:18084/health';          Expect = @(200) },
    @{ Name = 'Vector Store';    Port = 19530; Url = 'http://127.0.0.1:19530/health';          Expect = @(200) },
    @{ Name = 'Ollama Models';   Port = 11434; Url = 'http://127.0.0.1:11434/api/tags';        Expect = @(200) },
    @{ Name = 'Frontend Preview';Port = 4173;  Url = 'http://127.0.0.1:4173/';                 Expect = @(200) }
)

$allOk = $true
foreach ($svc in $checks) {
    $listening = Get-NetTCPConnection -LocalPort $svc.Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $listening) {
        Write-Host ("  [DOWN] {0,-18} :{1,-5} 未监听" -f $svc.Name, $svc.Port) -ForegroundColor Red
        $allOk = $false
        continue
    }
    if (-not $svc.Url) {
        Write-Host ("  [ UP ] {0,-18} :{1,-5} TCP Listening (PID {2})" -f $svc.Name, $svc.Port, $listening.OwningProcess) -ForegroundColor Green
        continue
    }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $code = 0
    $detail = ''
    try {
        $resp = Invoke-WebRequest -Uri $svc.Url -UseBasicParsing -TimeoutSec 3
        $code = [int]$resp.StatusCode
        if ($svc.Port -eq 18083) {
            $json = $resp.Content | ConvertFrom-Json
            $detail = "vlm=$($json.vlmModel) ready=$($json.vlmReady)"
        } elseif ($svc.Port -eq 11434) {
            $json = $resp.Content | ConvertFrom-Json
            $names = ($json.models | ForEach-Object { $_.name }) -join ', '
            $detail = "models=[$names]"
        }
    } catch {
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode.value__ }
    }
    $sw.Stop()
    if ($svc.Expect -contains $code) {
        Write-Host ("  [ UP ] {0,-18} :{1,-5} HTTP {2} ({3}ms) {4}" -f $svc.Name, $svc.Port, $code, $sw.ElapsedMilliseconds, $detail) -ForegroundColor Green
    } else {
        Write-Host ("  [WARN] {0,-18} :{1,-5} HTTP {2} ({3}ms)" -f $svc.Name, $svc.Port, $code, $sw.ElapsedMilliseconds) -ForegroundColor Yellow
        $allOk = $false
    }
}

Write-Host ""
if ($allOk) {
    Write-Host "全栈服务全部在线 -> http://localhost:4173" -ForegroundColor Green
} else {
    Write-Host "部分服务未就绪，可运行 .\start-all.ps1 一键拉起。" -ForegroundColor Yellow
}
