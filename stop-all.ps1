$ErrorActionPreference = 'SilentlyContinue'

Write-Host "`n=== 停止「教时账本」本地全栈服务 ===" -ForegroundColor Yellow
$ports = @(4173, 18081, 18080, 18084, 18083, 18082, 19530, 11434, 5434)

foreach ($port in $ports) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
        if ($proc) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
            Write-Host ("  [STOP] :{0,-5} {1} (PID {2})" -f $port, $proc.ProcessName, $proc.Id) -ForegroundColor DarkYellow
        }
    }
}
Write-Host "已全部停止。" -ForegroundColor Green
