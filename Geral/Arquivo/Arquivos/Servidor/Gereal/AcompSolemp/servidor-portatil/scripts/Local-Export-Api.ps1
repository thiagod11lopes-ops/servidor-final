# API local sempre ligada com o servidor: export CSV (DadosOMPS).
# Uso: .\Local-Export-Api.ps1
# Porta: 9788 (apenas 127.0.0.1). Nginx/Vite fazem proxy same-origin.

param(
  [int]$Port = 9788
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\App-Session.ps1"

$root = Get-ServidorRoot
$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$pidFile = Join-Path $logDir 'local-export-api.pid'

if (Test-Path -LiteralPath $pidFile) {
  $old = Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($old) {
    $oldId = 0
    [void][int]::TryParse("$old", [ref]$oldId)
    if ($oldId -gt 8) {
      $proc = Get-Process -Id $oldId -ErrorAction SilentlyContinue
      if ($proc) {
        try { Stop-Process -Id $oldId -Force -ErrorAction SilentlyContinue } catch { }
        Start-Sleep -Milliseconds 400
      }
    }
  }
}
Set-Content -LiteralPath $pidFile -Value "$PID" -Encoding ASCII

$prefix = "http://127.0.0.1:$Port/"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  $msg = $_.Exception.Message
  throw "Nao foi possivel ouvir em $prefix - $msg"
}

function Set-CorsHeaders([System.Net.HttpListenerResponse]$Res) {
  # Sem CORS de proposito: o app chama /api/export-dados same-origin (nginx/Vite).
  # Antes havia Access-Control-Allow-Origin '*', permitindo que qualquer pagina web
  # disparasse exportacoes pelo navegador de quem esta na LAN.
}

function Get-HostOnly([string]$HostPort) {
  $h = ([string]$HostPort).Trim()
  if (-not $h) { return '' }
  if ($h.StartsWith('[')) {
    $end = $h.IndexOf(']')
    if ($end -gt 0) { return $h.Substring(0, $end + 1).ToLowerInvariant() }
  }
  $i = $h.LastIndexOf(':')
  if ($i -gt 0 -and $h.IndexOf(':') -eq $i) { $h = $h.Substring(0, $i) }
  return $h.ToLowerInvariant()
}

# Bloqueia disparo cross-site vindo de navegador: se houver Origin, o host dele deve ser o
# mesmo do Host da requisicao (same-origin). Sem Origin (curl/scripts) segue para o throttle.
function Test-SameOriginRequest([System.Net.HttpListenerRequest]$Req) {
  $origin = ([string]$Req.Headers['Origin']).Trim()
  if (-not $origin -or $origin -eq 'null') { return ($origin -ne 'null') }
  try {
    $originHost = Get-HostOnly ([Uri]::new($origin).Authority)
  } catch {
    return $false
  }
  $reqHost = Get-HostOnly ([string]$Req.Headers['Host'])
  return ($originHost -and $originHost -eq $reqHost)
}

function Send-Text([System.Net.HttpListenerResponse]$Res, [string]$Text, [string]$ContentType, [int]$Status = 200) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
  $Res.StatusCode = $Status
  $Res.ContentType = $ContentType
  $Res.Headers['Cache-Control'] = 'no-store'
  Set-CorsHeaders $Res
  $Res.ContentLength64 = $bytes.Length
  $Res.OutputStream.Write($bytes, 0, $bytes.Length)
  $Res.OutputStream.Close()
}

$script:ExportMinGapSec = 10
$script:ExportLastReadAt = $null

function Start-ExportDadosCsvJob {
  $scriptPath = Join-Path $PSScriptRoot 'Exportar-Dados-Csv.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }
  # Throttle/coalescencia: no maximo uma exportacao a cada $script:ExportMinGapSec segundos,
  # sem perder dados. O CSV le o banco no instante da execucao; entao um job ja agendado
  # (ainda nao executado) cobre qualquer pedido que chegue antes dele rodar.
  $now = Get-Date
  if ($script:ExportLastReadAt -and $script:ExportLastReadAt -gt $now) {
    return @{
      ok        = $true
      started   = $false
      coalesced = $true
      message   = 'Exportacao CSV ja agendada.'
    }
  }
  # Aguarda flush do app_state no Postgres (2 s) e respeita o intervalo minimo entre jobs.
  $readAt = $now.AddSeconds(2)
  if ($script:ExportLastReadAt) {
    $earliest = ([datetime]$script:ExportLastReadAt).AddSeconds($script:ExportMinGapSec)
    if ($earliest -gt $readAt) { $readAt = $earliest }
  }
  $sleepSec = [int][math]::Ceiling(($readAt - $now).TotalSeconds)
  if ($sleepSec -lt 2) { $sleepSec = 2 }
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-Command', "Start-Sleep -Seconds $sleepSec; & '$scriptPath'"
  ) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden | Out-Null
  $script:ExportLastReadAt = $now.AddSeconds($sleepSec)
  return @{
    ok      = $true
    started = $true
    message = 'Exportacao CSV iniciada.'
  }
}

Write-Host "Local Export API em $prefix"

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
      $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
      if ($path -eq '/') { $path = '/api/health' }

      if ($req.HttpMethod -eq 'OPTIONS') {
        Set-CorsHeaders $res
        $res.StatusCode = 204
        $res.ContentLength64 = 0
        $res.OutputStream.Close()
        continue
      }

      if ($path -eq '/api/health' -and $req.HttpMethod -eq 'GET') {
        Send-Text $res '{"ok":true,"service":"local-export"}' 'application/json; charset=utf-8'
        continue
      }

      if ($path -eq '/api/export-dados' -and $req.HttpMethod -eq 'POST') {
        if (-not (Test-SameOriginRequest $req)) {
          Send-Text $res '{"ok":false,"error":"Origem nao permitida."}' 'application/json; charset=utf-8' 403
          continue
        }
        if (-not (Test-AppRequestSession $req)) {
          Send-Text $res '{"ok":false,"error":"Login do sistema necessario para exportar."}' 'application/json; charset=utf-8' 401
          continue
        }
        try {
          $result = Start-ExportDadosCsvJob
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        continue
      }

      Send-Text $res 'Not found' 'text/plain; charset=utf-8' 404
    } catch {
      try { Send-Text $res $_.Exception.Message 'text/plain; charset=utf-8' 500 } catch { }
    }
  }
} finally {
  try { $listener.Stop() } catch { }
  try { $listener.Close() } catch { }
  try { Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue } catch { }
}
