$ErrorActionPreference = 'Stop'
$rerankPython = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $rerankPython)) {
    throw '请先安装项目独立 Python 环境和 reranker/requirements.txt 中的依赖。'
}
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
Push-Location (Join-Path $PSScriptRoot 'reranker')
try {
    & $rerankPython -m uvicorn app:app --host 127.0.0.1 --port 18082 --workers 1 --no-access-log
    if ($LASTEXITCODE -ne 0) { throw '本地重排服务启动失败，请查看上方日志。' }
} finally {
    Pop-Location
}
