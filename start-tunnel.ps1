param(
  [string]$ProxyUrl = "",
  [int]$Port = 4173
)

$ErrorActionPreference = "Stop"
$cloudflared = "D:/Dev/Cloudflare/cloudflared.exe"
$node = "D:/nvm/nvm/v20.19.0/node.exe"
if (-not (Test-Path -LiteralPath $cloudflared)) { throw "找不到 cloudflared：$cloudflared" }
$tunnelArgs = @("tunnel", "--url", "http://127.0.0.1:$Port", "--protocol", "http2", "--edge-ip-version", "4", "--no-autoupdate")
$helper = $null
try {
  if ($ProxyUrl) {
    $proxyUri = [uri]$ProxyUrl
    if ($proxyUri.Scheme -notin @("http", "https", "socks5", "socks5h") -or -not $proxyUri.Host -or $proxyUri.UserInfo) {
      throw "请提供不含账号密码的有效代理地址。"
    }
    if (-not (Test-Path -LiteralPath $node)) { throw "找不到 Node 20：$node" }
    # cloudflared 的 Quick Tunnel 申请不读取 HTTPS_PROXY；仅通过本机转发申请。
    # 凭据响应只在两个本机进程之间传递，不写入日志或文件。
    $helperCode = @'
const http = require("node:http");
const { spawn } = require("node:child_process");
const server = http.createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/tunnel") { res.writeHead(404); res.end(); return; }
  const child = spawn("curl.exe", ["--silent", "--show-error", "--fail-with-body", "--proxy", process.argv[1], "--max-time", "20", "-X", "POST", "-H", "Content-Type: application/json", "https://api.trycloudflare.com/tunnel"]);
  const chunks = [];
  child.stdout.on("data", chunk => chunks.push(chunk));
  child.stderr.resume();
  child.on("error", () => { res.writeHead(502); res.end(); });
  child.on("close", code => { if (!res.writableEnded) { res.writeHead(code === 0 ? 200 : 502, { "Content-Type": "application/json" }); res.end(Buffer.concat(chunks)); } });
});
server.listen(18761, "127.0.0.1");
'@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($helperCode))
    $bootstrap = "eval(Buffer.from('$encoded','base64').toString())"
    $helper = Start-Process -FilePath $node -ArgumentList @("-e", $bootstrap, $ProxyUrl) -PassThru -WindowStyle Hidden
    $listening = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
      if ($helper.HasExited) { throw "本机代理转发启动失败，请检查 18761 端口是否被占用。" }
      $client = New-Object Net.Sockets.TcpClient
      try { $client.Connect("127.0.0.1", 18761); $listening = $true; break } catch { Start-Sleep -Milliseconds 100 } finally { $client.Dispose() }
    }
    if (-not $listening) { throw "本机代理转发未就绪。" }
    $tunnelArgs += @("--quick-service", "http://127.0.0.1:18761")
  }
  Write-Host "正在建立试用通道，请保持本窗口运行；停止后临时地址将失效。"
  & $cloudflared @tunnelArgs
  if ($LASTEXITCODE -ne 0) { throw "通道启动失败，退出码：$LASTEXITCODE" }
} finally {
  if ($helper -and -not $helper.HasExited) { Stop-Process -Id $helper.Id }
}
