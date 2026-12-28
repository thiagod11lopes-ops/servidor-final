# Abre o Dashboard do Servidor OMPS (HTTP local + pagina web).
# Uso: .\Abrir-Dashboard.ps1

param(
  [int]$Port = 9787,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Coletar-Metricas-Dashboard.ps1"
. "$PSScriptRoot\Resolver-Check-Dashboard.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"
. "$PSScriptRoot\Usuarios-Hnmd.ps1"
. "$PSScriptRoot\Setores-Hnmd.ps1"
. "$PSScriptRoot\Access-Audit.ps1"
. "$PSScriptRoot\Dashboard-Auth.ps1"
. "$PSScriptRoot\App-Session.ps1"
. "$PSScriptRoot\Dashboard-ReadOnly.ps1"
. "$PSScriptRoot\Atualizacao-Registro.ps1"

$root = Get-ServidorRoot
$webRoot = Join-Path $root 'dashboard'
if (-not (Test-Path (Join-Path $webRoot 'index.html'))) {
  throw "Pasta dashboard nao encontrada: $webRoot"
}

$script:ServerActionStatePath = Join-Path $root 'state\server-action.json'
$script:NetworkAliasJobPath = Join-Path $root 'state\network-alias-job.json'
$script:DashboardBrowserPidPath = Join-Path $root 'state\dashboard-browser.pid'
$script:DashboardChromeProfile = Join-Path $env:LOCALAPPDATA 'AcompOPMS\dashboard-chrome'
$script:ScriptsDir = $PSScriptRoot
$script:DashboardBrowserPid = $null
$script:BrowserWatchAfter = $null
$script:NoBrowser = [bool]$NoBrowser

$script:DashboardSelfPath = $PSCommandPath

# Estado compartilhado entre o laco principal e os runspaces (RunspacePool) que atendem as
# requisicoes. Tudo aqui precisa ser thread-safe (hashtables sincronizadas / semaforos).
$script:DashShared = [hashtable]::Synchronized(@{
    Stop          = $false
    SessionSecret = $script:DashboardSessionSecret
    SessionHours  = $script:DashboardSessionHours
    CookieName    = $script:DashboardCookieName
    RateBuckets   = [hashtable]::Synchronized(@{})
    Metrics       = [hashtable]::Synchronized(@{})
    MetricsError  = [hashtable]::Synchronized(@{ Light = ''; Full = '' })
    MetricsSem    = @{
      Light = [System.Threading.SemaphoreSlim]::new(1, 1)
      Full  = [System.Threading.SemaphoreSlim]::new(1, 1)
    }
    IntervalSec   = @{ Light = 20; Full = 90 }
    DataLock      = [System.Threading.SemaphoreSlim]::new(1, 1)
    AuditEnsured  = $false
    GestorUsage   = [hashtable]::Synchronized(@{})
    ViewSessions  = [hashtable]::Synchronized(@{})
    LoginListCache = [hashtable]::Synchronized(@{})
  })
$script:DashboardRateBuckets = $script:DashShared.RateBuckets

function Get-NetworkAliasJobState {
  $fallback = [ordered]@{
    status    = 'idle'
    alias     = ''
    ip        = ''
    message   = ''
    updatedAt = $null
    pid       = $null
    steps     = @()
  }
  if (-not (Test-Path -LiteralPath $script:NetworkAliasJobPath)) {
    return [pscustomobject]$fallback
  }
  try {
    $raw = Get-Content -LiteralPath $script:NetworkAliasJobPath -Raw -Encoding UTF8
    $obj = $raw | ConvertFrom-Json
    if (-not $obj) { return [pscustomobject]$fallback }
    $pidVal = $null
    try { $pidVal = [int]$obj.pid } catch { $pidVal = $null }
    if ($pidVal -and ([string]$obj.status -eq 'running')) {
      $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      if (-not $proc) {
        $obj.status = 'error'
        if (-not $obj.message) { $obj.message = 'Processo de aplicacao do alias encerrou sem concluir.' }
        $obj.pid = $null
        $obj.updatedAt = (Get-Date).ToString('o')
        try {
          ($obj | ConvertTo-Json -Depth 6 -Compress) | Set-Content -LiteralPath $script:NetworkAliasJobPath -Encoding UTF8
        } catch { }
      }
    }
    return $obj
  } catch {
    return [pscustomobject]$fallback
  }
}

function Start-NetworkAliasJob([string]$Alias) {
  $current = Get-NetworkAliasJobState
  if ([string]$current.status -eq 'running') {
    throw 'Ja existe uma alteracao de endereco em andamento.'
  }

  $scriptPath = Join-Path $script:ScriptsDir 'Aplicar-Network-Alias.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }

  $aliasSafe = $Alias.Replace("'", "''")
  $statePath = $script:NetworkAliasJobPath.Replace("'", "''")
  $scriptSafe = $scriptPath.Replace("'", "''")

  # Estado inicial imediato para o modal abrir com os passos.
  $initialSteps = @(
    @{ id = 'aplicar-host'; label = 'Aplicar-Host (config, hosts local, URLs do app/Supabase)'; status = 'pending'; detail = '' },
    @{ id = 'preparar-https'; label = 'Preparar-Https (gerar cert com o novo alias + IP)'; status = 'pending'; detail = '' },
    @{ id = 'reiniciar-gateway'; label = 'Reiniciar o gateway (passar a usar o cert novo)'; status = 'pending'; detail = '' },
    @{ id = 'dns-local'; label = 'Atualizar DNS local do alias (porta 53), se estiver ativo'; status = 'pending'; detail = '' },
    @{ id = 'supabase-url'; label = 'Recriar/reiniciar servicos Supabase que dependem da URL publica'; status = 'pending'; detail = '' }
  )
  $dir = Split-Path -Parent $script:NetworkAliasJobPath
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }
  $seed = [ordered]@{
    status    = 'running'
    alias     = $Alias
    ip        = ''
    message   = 'Iniciando…'
    updatedAt = (Get-Date).ToString('o')
    pid       = $null
    steps     = $initialSteps
  }
  ($seed | ConvertTo-Json -Depth 6 -Compress) | Set-Content -LiteralPath $script:NetworkAliasJobPath -Encoding UTF8

  $runner = @"
`$ErrorActionPreference = 'Stop'
try {
  & '$scriptSafe' -Alias '$aliasSafe'
  exit `$LASTEXITCODE
} catch {
  `$statePath = '$statePath'
  try {
    `$obj = Get-Content -LiteralPath `$statePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not `$obj) { `$obj = [pscustomobject]@{ steps = @() } }
    `$obj.status = 'error'
    `$obj.message = `$_.Exception.Message
    `$obj.pid = `$null
    `$obj.updatedAt = (Get-Date).ToString('o')
    (`$obj | ConvertTo-Json -Depth 6 -Compress) | Set-Content -LiteralPath `$statePath -Encoding UTF8
  } catch { }
  exit 1
}
"@
  $tmp = Join-Path $env:TEMP ("acomp-omps-alias-{0}.ps1" -f [guid]::NewGuid().ToString('N'))
  Set-Content -LiteralPath $tmp -Value $runner -Encoding UTF8
  $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $tmp
  ) -WindowStyle Minimized -PassThru

  try {
    $cur = Get-Content -LiteralPath $script:NetworkAliasJobPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $cur.pid = $proc.Id
    $cur.updatedAt = (Get-Date).ToString('o')
    ($cur | ConvertTo-Json -Depth 6 -Compress) | Set-Content -LiteralPath $script:NetworkAliasJobPath -Encoding UTF8
  } catch { }

  return (Get-NetworkAliasJobState)
}

function Get-ServerActionState {
  $fallback = [ordered]@{
    action    = 'idle'
    status    = 'idle'
    message   = ''
    updatedAt = (Get-Date).ToString('o')
    pid       = $null
  }
  if (-not (Test-Path -LiteralPath $script:ServerActionStatePath)) {
    return [pscustomobject]$fallback
  }
  try {
    $raw = Get-Content -LiteralPath $script:ServerActionStatePath -Raw -Encoding UTF8
    $obj = $raw | ConvertFrom-Json
    if (-not $obj) { return [pscustomobject]$fallback }
    $pidVal = $null
    try { $pidVal = [int]$obj.pid } catch { $pidVal = $null }
    if ($pidVal -and ($obj.status -eq 'running')) {
      $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      if (-not $proc) {
        $obj.status = 'idle'
        $obj.action = 'idle'
        if (-not $obj.message) { $obj.message = 'Processo finalizado.' }
        $obj.pid = $null
        $obj.updatedAt = (Get-Date).ToString('o')
        if (-not $script:DashboardReadOnly) {
          Set-ServerActionState $obj.action $obj.status $obj.message $null
        }
      }
    }
    return $obj
  } catch {
    return [pscustomobject]$fallback
  }
}

function Set-ServerActionState(
  [string]$Action,
  [string]$Status,
  [string]$Message = '',
  $ProcessId = $null
) {
  $dir = Split-Path -Parent $script:ServerActionStatePath
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }
  $payload = [ordered]@{
    action    = $Action
    status    = $Status
    message   = $Message
    updatedAt = (Get-Date).ToString('o')
    pid       = $ProcessId
  }
  ($payload | ConvertTo-Json -Compress) | Set-Content -LiteralPath $script:ServerActionStatePath -Encoding UTF8
  return [pscustomobject]$payload
}

function Test-OmpsStackRunning {
  # Stack "iniciado" = frontend + API auth respondendo (auth pode ser 401).
  try {
    $appCode = & curl.exe -sk -o NUL -w '%{http_code}' --max-time 1 'http://127.0.0.1:5173/login' 2>$null
    $authCode = & curl.exe -sk -o NUL -w '%{http_code}' --max-time 1 'http://127.0.0.1:8000/auth/v1/health' 2>$null
    $appOk = ("$appCode" -match '^(200|301|302|304)$')
    $authOk = ("$authCode" -match '^(200|301|302|304|401)$')
    return ($appOk -and $authOk)
  } catch {
    return $false
  }
}

function Get-ServerControlSnapshot {
  $state = Get-ServerActionState
  $running = Test-OmpsStackRunning
  # Se a stack já responde, descarta erro antigo de "inicio cancelado" (Abrir-Tudo exit 2).
  if (
    $running -and
    [string]$state.status -eq 'error' -and
    [string]$state.action -eq 'start'
  ) {
    if (-not $script:DashboardReadOnly) {
      $state = Set-ServerActionState 'idle' 'idle' '' $null
    }
  }
  return [ordered]@{
    running   = $running
    action    = [string]$state.action
    status    = [string]$state.status
    message   = [string]$state.message
    updatedAt = [string]$state.updatedAt
    busy      = ([string]$state.status -eq 'running')
    canStart  = (-not $running) -and ([string]$state.status -ne 'running')
    canStop   = $running -and ([string]$state.status -ne 'running')
  }
}

function Start-OmpsServerJob([ValidateSet('start', 'stop')][string]$Action) {
  $state = Get-ServerActionState
  if ([string]$state.status -eq 'running') {
    throw "Ja existe uma operacao em andamento ($($state.action))."
  }

  $target = if ($Action -eq 'start') {
    Join-Path $script:ScriptsDir 'Abrir-Tudo.ps1'
  } else {
    Join-Path $script:ScriptsDir 'Parar-Servidor.ps1'
  }
  if (-not (Test-Path -LiteralPath $target)) {
    throw "Script nao encontrado: $target"
  }

  $statePath = $script:ServerActionStatePath
  $label = if ($Action -eq 'start') { 'Iniciando Servidor OMPS…' } else { 'Parando Servidor OMPS…' }
  Set-ServerActionState $Action 'running' $label $null | Out-Null

  $runner = @"
`$ErrorActionPreference = 'Stop'
`$statePath = '$($statePath.Replace("'", "''"))'
`$action = '$Action'
`$target = '$($target.Replace("'", "''"))'
function Save-State([string]`$Status, [string]`$Message, `$PidValue = `$null) {
  `$dir = Split-Path -Parent `$statePath
  if (-not (Test-Path -LiteralPath `$dir)) { New-Item -ItemType Directory -Force -Path `$dir | Out-Null }
  `$payload = [ordered]@{
    action    = `$action
    status    = `$Status
    message   = `$Message
    updatedAt = (Get-Date).ToString('o')
    pid       = `$PidValue
  }
  (`$payload | ConvertTo-Json -Compress) | Set-Content -LiteralPath `$statePath -Encoding UTF8
}
try {
  if (`$action -eq 'start') {
    # Mesmo fluxo do icone Iniciar Servidor OMPS: painel unificado + sobe servicos.
    & `$target
    `$code = `$LASTEXITCODE
    if (`$null -ne `$code -and `$code -ne 0) {
      `$msg = if (`$code -eq 2) {
        'Inicio interrompido ou cancelado antes dos servicos subirem.'
      } else {
        ("Falha ao iniciar (codigo {0})." -f `$code)
      }
      Save-State 'error' `$msg `$null
      exit `$code
    }
    Save-State 'done' 'Fluxo de inicio concluido.' `$null
  } else {
    & `$target
    Save-State 'done' 'Servidor parado.' `$null
  }
} catch {
  Save-State 'error' `$_.Exception.Message `$null
  exit 1
} finally {
  Start-Sleep -Milliseconds 400
  try {
    `$cur = Get-Content -LiteralPath `$statePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (`$cur -and `$cur.status -ne 'running') {
      # Mantem action start/stop para o Dashboard saber qual operacao terminou.
      if (-not `$cur.action -or `$cur.action -eq 'idle') { `$cur.action = `$action }
      `$cur.pid = `$null
      `$cur.updatedAt = (Get-Date).ToString('o')
      (`$cur | ConvertTo-Json -Compress) | Set-Content -LiteralPath `$statePath -Encoding UTF8
    }
  } catch { }
}
"@

  $tmp = Join-Path $env:TEMP ("acomp-omps-{0}-{1}.ps1" -f $Action, [guid]::NewGuid().ToString('N'))
  Set-Content -LiteralPath $tmp -Value $runner -Encoding UTF8

  # Start precisa de janela STA/normal para WinForms (painel + countdown), como o atalho.
  $argList = if ($Action -eq 'start') {
    @('-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', $tmp)
  } else {
    @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $tmp)
  }
  $windowStyle = if ($Action -eq 'start') { 'Normal' } else { 'Minimized' }
  $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -WindowStyle $windowStyle -PassThru

  Set-ServerActionState $Action 'running' $label $proc.Id | Out-Null
  return (Get-ServerControlSnapshot)
}

# Encerra instancia anterior do Dashboard.
# No Windows o HttpListener costuma aparecer como PID 4 (System) na porta,
# entao matar so pelo dono da porta nao basta — procura o PowerShell do script.
function Stop-PreviousDashboardInstances {
  $killIds = New-Object 'System.Collections.Generic.HashSet[int]'

  # Evita Get-NetTCPConnection: neste host pode travar dezenas de segundos.
  try {
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object {
        $_.ProcessId -ne $PID -and
        $_.Name -match '^(powershell|pwsh)\.exe$' -and
        $_.CommandLine -and
        ($_.CommandLine -match 'Abrir-Dashboard\.ps1')
      } |
      ForEach-Object { [void]$killIds.Add([int]$_.ProcessId) }
  } catch { }

  foreach ($pidOwn in @($killIds)) {
    $procName = $null
    try { $procName = (Get-Process -Id $pidOwn -ErrorAction SilentlyContinue).ProcessName } catch { }
    if ($procName -match '^(powershell|pwsh)$') {
      Stop-Process -Id $pidOwn -Force -ErrorAction SilentlyContinue
    }
  }

  Start-Sleep -Milliseconds 400
}

Stop-PreviousDashboardInstances

$listener = [System.Net.HttpListener]::new()
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)
$started = $false
$lastStartError = ''
for ($attempt = 1; $attempt -le 5; $attempt++) {
  try {
    $listener.Start()
    $started = $true
    break
  } catch {
    $lastStartError = $_.Exception.Message
    if ($attempt -lt 5) {
      Stop-PreviousDashboardInstances
      try { $listener.Close() } catch { }
      $listener = [System.Net.HttpListener]::new()
      $listener.Prefixes.Add($prefix)
      Start-Sleep -Milliseconds 500
    }
  }
}
if (-not $started) {
  $msg = "Nao foi possivel abrir a porta $Port. Feche outro Dashboard e tente de novo. $lastStartError"
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
    [System.Windows.Forms.MessageBox]::Show(
      $msg,
      'Dashboard AcompOPMS',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
  } catch { }
  throw $msg
}

Write-Host "Dashboard AcompOPMS em $prefix"
Write-Host 'Protegido com senha de Administrador do Windows (login no navegador).'
Write-Host 'A janela do navegador e este PowerShell ficam vinculados: feche o Dashboard para encerrar os dois.'
try {
  [void](Ensure-AccessAuditLog)
  Write-Host 'Auditoria de acessos: tabela pronta.'
} catch {
  Write-Host ("Auditoria de acessos: aviso - {0}" -f $_.Exception.Message)
}
try {
  $regAtualizacao = Ensure-AtualizacaoRegistro
  Write-Host ("Registro de atualizacao: {0}." -f $regAtualizacao.rotulo)
} catch {
  Write-Host ("Registro de atualizacao: aviso - {0}" -f $_.Exception.Message)
}

function Get-ContentType([string]$Path) {
  switch ([IO.Path]::GetExtension($Path).ToLowerInvariant()) {
    '.html' { return 'text/html; charset=utf-8' }
    '.css'  { return 'text/css; charset=utf-8' }
    '.js'   { return 'application/javascript; charset=utf-8' }
    '.svg'  { return 'image/svg+xml' }
    '.png'  { return 'image/png' }
    '.jpg'  { return 'image/jpeg' }
    '.jpeg' { return 'image/jpeg' }
    '.webp' { return 'image/webp' }
    '.ico'  { return 'image/x-icon' }
    '.json' { return 'application/json; charset=utf-8' }
    default { return 'application/octet-stream' }
  }
}

function Set-CorsHeaders([System.Net.HttpListenerResponse]$Res) {
  # Sem CORS de proposito: o Dashboard e o app (via gateway nginx / proxy do Vite) chamam
  # sempre same-origin. Antes havia Access-Control-Allow-Origin '*', que deixava qualquer
  # pagina web chamar as rotas publicas do Dashboard no navegador do usuario.
  # Sem esses cabecalhos o navegador bloqueia chamadas cross-origin (inclusive o preflight).
}

function Send-Bytes([System.Net.HttpListenerResponse]$Res, [byte[]]$Bytes, [string]$ContentType, [int]$Status = 200) {
  $Res.StatusCode = $Status
  $Res.ContentType = $ContentType
  $Res.Headers['Cache-Control'] = 'no-store'
  if ($script:DashboardViewEmbed) {
    $Res.Headers['Content-Security-Policy'] = "frame-ancestors 'self'"
    $Res.Headers['X-Content-Type-Options'] = 'nosniff'
  } else {
    Set-CorsHeaders $Res
  }
  $Res.ContentLength64 = $Bytes.Length
  $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
  $Res.OutputStream.Close()
}

function Start-ExportDadosCsvJob {
  $scriptPath = Join-Path $script:ScriptsDir 'Exportar-Dados-Csv.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', $scriptPath
  ) -WorkingDirectory $script:ScriptsDir -WindowStyle Hidden | Out-Null
  return @{
    ok      = $true
    started = $true
    message = 'Exportacao CSV iniciada.'
  }
}

function Get-AcompDadosDir {
  $parent = Split-Path (Get-ServidorRoot) -Parent
  $dados = Join-Path $parent 'Dados'
  if (-not (Test-Path -LiteralPath $dados)) {
    New-Item -ItemType Directory -Force -Path $dados | Out-Null
  }
  return (Resolve-Path -LiteralPath $dados).Path
}

function Open-AcompDadosFolder {
  $dados = Get-AcompDadosDir
  if (-not (Test-Path -LiteralPath $dados)) {
    New-Item -ItemType Directory -Force -Path $dados | Out-Null
    $dados = (Resolve-Path -LiteralPath $dados).Path
  }
  # Quote-ProcessArg + Start-Process quebra o explorer; Invoke-Item abre a pasta direto.
  try {
    Invoke-Item -LiteralPath $dados
  } catch {
    Start-Process -FilePath 'explorer.exe' -ArgumentList @($dados) | Out-Null
  }
  return @{
    ok   = $true
    path = $dados
  }
}

function Get-RestorableDadosFiles {
  $dados = Get-AcompDadosDir
  $files = New-Object System.Collections.Generic.List[object]
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

  function Add-Restorable([string]$FullPath, [string]$Source) {
    if (-not $FullPath -or -not (Test-Path -LiteralPath $FullPath -PathType Leaf)) { return }
    $resolved = (Resolve-Path -LiteralPath $FullPath).Path
    if (-not $seen.Add($resolved)) { return }
    $item = Get-Item -LiteralPath $resolved
    $ext = $item.Extension.ToLowerInvariant()
    $restorable = $ext -in @('.zip', '.json', '.csv')
    $files.Add([pscustomobject]@{
        name         = $item.Name
        path         = $resolved
        source       = $Source
        extension    = $ext
        sizeBytes    = [int64]$item.Length
        sizeLabel    = if ($item.Length -ge 1MB) { '{0:N1} MB' -f ($item.Length / 1MB) } else { '{0:N0} KB' -f ($item.Length / 1KB) }
        modifiedAt   = $item.LastWriteTime.ToString('o')
        restorable   = $restorable
      }) | Out-Null
  }

  Get-ChildItem -LiteralPath $dados -File -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Name -like 'DadosOMPS (*).csv' -or
      $_.Name -like 'AcompOPMS-Snapshot*.json' -or
      $_.Name -like 'Backup AcompOPMS*.zip' -or
      $_.Name -like 'acomp-backup*.zip'
    } |
    ForEach-Object { Add-Restorable $_.FullName 'Dados' }

  $downloads = [Environment]::GetFolderPath('UserProfile')
  if ($downloads) { $downloads = Join-Path $downloads 'Downloads' }
  if ($downloads -and (Test-Path -LiteralPath $downloads)) {
    Get-ChildItem -LiteralPath $downloads -File -ErrorAction SilentlyContinue |
      Where-Object {
        $_.Name -like 'Backup AcompOPMS*.zip' -or
        $_.Name -like 'acomp-backup*.zip'
      } |
      ForEach-Object { Add-Restorable $_.FullName 'Downloads' }
  }

  $ordered = @($files | Sort-Object { [datetime]$_.modifiedAt } -Descending)
  return @{
    ok    = $true
    dados = $dados
    files = $ordered
  }
}

function Invoke-WipeDadosSistema {
  $scriptPath = Join-Path $script:ScriptsDir 'Zerar-Dados-Sistema.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }
  try {
    & $scriptPath
  } catch {
    $msg = [string]$_.Exception.Message
    if (-not $msg) { $msg = [string]$_ }
    throw "Falha ao excluir dados: $msg"
  }
  return @{
    ok      = $true
    message = 'Dados do sistema excluidos. Atualize o AcompOPMS no navegador (F5) em cada estacao.'
  }
}

function Invoke-ExportTenantBackupZip {
  $scriptPath = Join-Path $script:ScriptsDir 'Exportar-Tenant-Backup.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }
  try {
    & $scriptPath | Out-Null
  } catch {
    $msg = [string]$_.Exception.Message
    if (-not $msg) { $msg = [string]$_ }
    throw "Falha ao gerar backup: $msg"
  }

  $downloads = Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads'
  $latest = $null
  if (Test-Path -LiteralPath $downloads) {
    $latest = Get-ChildItem -LiteralPath $downloads -File -Filter 'Backup AcompOPMS*.zip' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
  }
  if (-not $latest) {
    throw 'Backup gerado, mas o arquivo ZIP nao foi encontrado em Downloads.'
  }
  return @{
    ok       = $true
    path     = $latest.FullName
    fileName = $latest.Name
    message  = ("Backup salvo em Downloads: {0}" -f $latest.Name)
  }
}

function Invoke-RestoreDadosBackup {
  param(
    [string]$FilePath,
    [string]$UploadName,
    [string]$ContentBase64
  )

  $scriptPath = Join-Path $script:ScriptsDir 'Restaurar-Tenant-Backup.ps1'
  if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Script nao encontrado: $scriptPath"
  }

  $target = $null
  $tempUpload = $null
  try {
    if ($ContentBase64) {
      $dados = Get-AcompDadosDir
      $safeName = [IO.Path]::GetFileName($UploadName)
      if (-not $safeName) { $safeName = 'upload-restore.bin' }
      $ext = [IO.Path]::GetExtension($safeName).ToLowerInvariant()
      if ($ext -notin @('.zip', '.json', '.csv')) {
        throw 'Envie um arquivo .zip, .json ou .csv.'
      }
      $tempUpload = Join-Path $dados ("restore-upload-{0}{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $ext)
      [IO.File]::WriteAllBytes($tempUpload, [Convert]::FromBase64String($ContentBase64))
      $target = $tempUpload
      # Mantem copia permanente do ZIP de backup na pasta Dados
      if ($ext -eq '.zip' -and $safeName -match '(?i)backup|acomp-backup') {
        $keep = Join-Path $dados $safeName
        Copy-Item -LiteralPath $tempUpload -Destination $keep -Force
      }
    }
    elseif ($FilePath) {
      if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) {
        throw "Arquivo nao encontrado: $FilePath"
      }
      $target = $FilePath
    }
    else {
      throw 'Informe path ou envie o arquivo.'
    }

    # Chama no mesmo processo: Start-Process quebra paths com espaco (Backup AcompOPMS ...).
    try {
      & $scriptPath -Path $target
    } catch {
      $msg = [string]$_.Exception.Message
      if (-not $msg) { $msg = [string]$_ }
      throw "Falha ao restaurar: $msg"
    }
    return @{
      ok      = $true
      path    = $target
      message = 'Dados restaurados. Atualize o AcompOPMS no navegador (F5).'
    }
  }
  finally {
    # upload temporario csv/json pode ficar; zip ja copiado se backup
  }
}

function Send-Text([System.Net.HttpListenerResponse]$Res, [string]$Text, [string]$ContentType, [int]$Status = 200) {
  if ($script:DashboardReadOnly -and $ContentType -like 'application/json*' -and $Text) {
    $viewData = $Text | ConvertFrom-Json
    $viewData = Remove-ViewSecrets $viewData
    $Text = ConvertTo-Json -InputObject $viewData -Depth 20 -Compress
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes($Text)
  Send-Bytes $Res $bytes $ContentType $Status
}

function Read-RequestBody([System.Net.HttpListenerRequest]$Req) {
  if (-not $Req.HasEntityBody) { return '' }
  # Sempre UTF-8: ContentEncoding do HttpListener costuma ser Latin-1 e corrompe acentos (Andréia → AndrÃ©ia).
  $reader = New-Object System.IO.StreamReader($Req.InputStream, [Text.Encoding]::UTF8, $true)
  try { return $reader.ReadToEnd() } finally { $reader.Close() }
}

function Get-DashboardBrowserProfilePids {
  $profile = [string]$script:DashboardChromeProfile
  if (-not $profile) { return @() }
  $ids = @()
  try {
    $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object {
        $_.Name -match '^(chrome|msedge)\.exe$' -and
        $_.CommandLine -and
        $_.CommandLine.IndexOf($profile, [StringComparison]::OrdinalIgnoreCase) -ge 0
      }
    foreach ($p in @($procs)) {
      if ($p.ProcessId) { $ids += [int]$p.ProcessId }
    }
  } catch { }
  return $ids
}

function Stop-DashboardBrowserProcess {
  $pidVal = $script:DashboardBrowserPid
  if (-not $pidVal -and (Test-Path -LiteralPath $script:DashboardBrowserPidPath)) {
    try { $pidVal = [int](Get-Content -LiteralPath $script:DashboardBrowserPidPath -ErrorAction SilentlyContinue | Select-Object -First 1) } catch { }
  }
  $killIds = @()
  if ($pidVal -and $pidVal -gt 8) { $killIds += $pidVal }
  $killIds += @(Get-DashboardBrowserProfilePids)
  foreach ($id in ($killIds | Select-Object -Unique)) {
    try {
      & taskkill.exe /PID $id /T /F 1>$null 2>$null
    } catch {
      try { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } catch { }
    }
  }
  $script:DashboardBrowserPid = $null
  try { Remove-Item -LiteralPath $script:DashboardBrowserPidPath -Force -ErrorAction SilentlyContinue } catch { }
}

function Test-DashboardBrowserAlive {
  if ($script:NoBrowser) { return $true }
  $pidVal = $script:DashboardBrowserPid
  if ($pidVal -and (Get-Process -Id $pidVal -ErrorAction SilentlyContinue)) { return $true }
  $profilePids = @(Get-DashboardBrowserProfilePids)
  if ($profilePids.Count -gt 0) {
    if (-not $script:DashboardBrowserPid) { $script:DashboardBrowserPid = $profilePids[0] }
    return $true
  }
  return $false
}

function Save-DashboardBrowserPid([int]$ProcessId) {
  $script:DashboardBrowserPid = $ProcessId
  $dir = Split-Path -Parent $script:DashboardBrowserPidPath
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }
  Set-Content -LiteralPath $script:DashboardBrowserPidPath -Value "$ProcessId" -Encoding ASCII
}

function Find-DashboardBrowserExe {
  foreach ($c in @(
      (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
      (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
      (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
      (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
      (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
    )) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $c }
  }
  return $null
}

function Start-DashboardBrowserLinked([string]$DashboardUrl) {
  # NAO esperar health aqui: o loop GetContext ainda nao esta rodando; waiting
  # em curl bloqueava e o navegador demorava/nao abria.
  $browser = Find-DashboardBrowserExe
  if (-not $browser) {
    Write-Host 'Chrome/Edge nao encontrado; abrindo URL no navegador padrao.'
    try {
      $p = Start-Process $DashboardUrl -PassThru
      if ($p) { Save-DashboardBrowserPid ([int]$p.Id) }
    } catch {
      Write-Host ("Falha ao abrir navegador: {0}" -f $_.Exception.Message)
    }
    $script:BrowserWatchAfter = (Get-Date).AddSeconds(8)
    return
  }

  if (-not (Test-Path -LiteralPath $script:DashboardChromeProfile)) {
    New-Item -ItemType Directory -Force -Path $script:DashboardChromeProfile | Out-Null
  }

  # Remove locks de sessao anterior do perfil isolado.
  foreach ($lockName in @('SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile')) {
    $lockPath = Join-Path $script:DashboardChromeProfile $lockName
    try { if (Test-Path -LiteralPath $lockPath) { Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue } } catch { }
  }

  $argList = @(
    "--user-data-dir=$($script:DashboardChromeProfile)",
    "--app=$DashboardUrl",
    '--new-window',
    '--no-first-run',
    '--no-default-browser-check',
    '--start-maximized'
  )
  try {
    $p = Start-Process -FilePath $browser -ArgumentList $argList -PassThru
    if ($p) {
      Save-DashboardBrowserPid ([int]$p.Id)
      Write-Host ("Navegador do Dashboard (PID {0}). Feche a janela do Dashboard para encerrar este PowerShell." -f $p.Id)
    } else {
      Write-Host 'Start-Process nao retornou PID; tentando URL direta...'
      Start-Process $DashboardUrl | Out-Null
    }
  } catch {
    Write-Host ("Falha ao abrir Chrome/Edge em modo app: {0}" -f $_.Exception.Message)
    try { Start-Process $DashboardUrl | Out-Null } catch { }
  }
  # Maximiza o Dashboard e minimiza Docker/PowerShell auxiliares do boot.
  try {
    . "$PSScriptRoot\Minimizar-Janelas-Boot.ps1"
    for ($i = 1; $i -le 8; $i++) {
      Start-Sleep -Milliseconds 500
      [void](Invoke-MaximizeAcompOpmsDashboard)
      [void](Invoke-MinimizeAcompOpmsHelpers)
    }
  } catch { }
  # Margem para o Chrome spawnar processos filhos do perfil antes de vigiar o ciclo de vida.
  $script:BrowserWatchAfter = (Get-Date).AddSeconds(8)
}

# Encerra navegador orfao de sessao anterior (se houver), com pequena pausa p/ liberar perfil.
Stop-DashboardBrowserProcess
Start-Sleep -Milliseconds 600

$url = "${prefix}"
if (-not $NoBrowser) {
  Start-DashboardBrowserLinked $url
} else {
  Write-Host 'NoBrowser: servidor local ativo sem janela vinculada.'
}

# ---------------------------------------------------------------------------
# Concorrencia: o laco principal so aceita conexoes e despacha cada requisicao para um
# RunspacePool. Metricas ficam em cache (recalculadas em segundo plano).
# ---------------------------------------------------------------------------
$script:DashboardPoolSize = 16
$script:DashboardPoolWarmup = 8
$script:DashboardInflight = New-Object System.Collections.ArrayList

function Get-DashboardRequestLockKind([string]$Path, [string]$Method) {
  # Escritas que fazem ler-modificar-gravar nos cadastros ficam serializadas entre si.
  # GET, verify-access, check-nome, audit-access e metricas nao pegam trava.
  if ($Method -notin @('POST', 'PUT', 'DELETE')) { return 'none' }
  if ($Path -match '^/api/(usuarios-hnmd|usuarios-hnmd/claim-password|setores-hnmd|gestor-reset-password|gestor-config|wipe-dados|restore-dados|instalar-atualizacao)$') {
    return 'data'
  }
  return 'none'
}

function Update-DashboardMetricsCache {
  param(
    [Parameter(Mandatory = $true)][ValidateSet('Light', 'Full')][string]$Mode,
    [switch]$Force
  )
  $sem = $script:DashShared.MetricsSem[$Mode]
  $requestedAt = Get-Date
  if ($Force) {
    [void]$sem.Wait()
  } elseif (-not $sem.Wait(0)) {
    return $false
  }
  try {
    $cur = $script:DashShared.Metrics[$Mode]
    # Outra coleta terminou enquanto esperavamos a vez: reaproveita (evita coletas em fila).
    if ($Force -and $cur -and $cur.at -ge $requestedAt) { return $true }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $data = Get-DashboardMetrics -Mode $Mode
    if ($data -is [array]) { $data = $data[-1] }
    $sw.Stop()
    $script:DashShared.Metrics[$Mode] = @{
      data = $data
      at   = (Get-Date)
      ms   = [int]$sw.ElapsedMilliseconds
    }
    return $true
  } finally {
    [void]$sem.Release()
  }
}

function Get-DashboardMetricsPayload {
  param(
    [Parameter(Mandatory = $true)][ValidateSet('Light', 'Full')][string]$Mode,
    [switch]$Refresh
  )
  $entry = $script:DashShared.Metrics[$Mode]
  if ($Refresh -or -not $entry) {
    [void](Update-DashboardMetricsCache -Mode $Mode -Force)
    $entry = $script:DashShared.Metrics[$Mode]
  }
  if (-not $entry) { throw 'Metricas indisponiveis.' }
  $m = $entry.data.Clone()
  $m.cache = @{
    mode            = $Mode.ToLowerInvariant()
    computedAt      = $entry.at.ToString('o')
    ageSeconds      = [math]::Round(((Get-Date) - $entry.at).TotalSeconds, 1)
    collectMs       = $entry.ms
    refreshing      = ($script:DashShared.MetricsSem[$Mode].CurrentCount -eq 0)
    intervalSeconds = [int]$script:DashShared.IntervalSec[$Mode]
    lastError       = [string]$script:DashShared.MetricsError[$Mode]
  }
  return $m
}

function Get-DashboardServidorFinalRoot {
  $dir = Get-ServidorRoot
  while ($dir) {
    if (Test-Path -LiteralPath (Join-Path $dir 'Instalar-Servidor-AcompOPMS.exe')) { return $dir }
    if ((Split-Path -Leaf $dir) -eq 'Servidor-final') { return $dir }
    $parent = Split-Path -Parent $dir
    if (-not $parent -or $parent -eq $dir) { break }
    $dir = $parent
  }
  throw 'Nao encontrei a pasta Servidor-final para instalar a atualizacao.'
}

function Invoke-DashboardAtualizacaoExe {
  param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [Parameter(Mandatory = $true)][string[]]$Argumentos
  )
  $id = [guid]::NewGuid().ToString('N')
  $out = Join-Path $env:TEMP ("acomp-atualizacao-dash-$id.out")
  $err = Join-Path $env:TEMP ("acomp-atualizacao-dash-$id.err")
  try {
    $quoted = @($Argumentos | ForEach-Object { Quote-ProcessArg $_ })
    $p = Start-Process -FilePath $ExePath -ArgumentList $quoted -Wait -PassThru -NoNewWindow `
      -RedirectStandardOutput $out -RedirectStandardError $err
    $texto = ''
    if (Test-Path -LiteralPath $out) { $texto += [System.IO.File]::ReadAllText($out) }
    if (Test-Path -LiteralPath $err) { $texto += [System.IO.File]::ReadAllText($err) }
    return @{
      exitCode = [int]$p.ExitCode
      texto    = $texto.Trim()
    }
  } finally {
    Remove-Item -LiteralPath $out, $err -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-DashboardInstalarAtualizacao {
  param(
    [string]$FileName,
    [string]$ContentBase64
  )

  $nome = [string]$FileName
  if (-not $nome -or $nome -notmatch '\.exe$') {
    throw 'Selecione o executavel da atualizacao.'
  }
  if (-not $ContentBase64) {
    throw 'O executavel da atualizacao nao chegou ao servidor.'
  }

  try {
    $bytes = [Convert]::FromBase64String($ContentBase64)
  } catch {
    throw 'Nao foi possivel ler o executavel enviado.'
  }
  if ($bytes.Length -lt 2 -or $bytes[0] -ne 0x4D -or $bytes[1] -ne 0x5A) {
    throw 'Selecione o executavel da atualizacao.'
  }
  if ($bytes.Length -gt 150MB) {
    throw 'O executavel da atualizacao e grande demais.'
  }

  $exePath = Join-Path $env:TEMP ('Atualizacao-AcompOPMS-' + [guid]::NewGuid().ToString('N') + '.exe')
  [System.IO.File]::WriteAllBytes($exePath, $bytes)
  try {
    $check = Invoke-DashboardAtualizacaoExe -ExePath $exePath -Argumentos @('/verificar', '/quiet')
    if ($check.exitCode -ne 0 -or $check.texto -notmatch 'Atualizacao\s+(\d+(?:\.\d+)?)') {
      $detalhe = $check.texto
      if (-not $detalhe) { $detalhe = 'O arquivo nao e o executavel de atualizacao do AcompOPMS.' }
      throw $detalhe
    }
    $numero = Normalize-AtualizacaoNumero $Matches[1]
    $registro = Ensure-AtualizacaoRegistro
    $esperado = Get-ProximaAtualizacaoNumero $registro.atual
    if ($numero -ne $esperado) {
      throw ("A atualizacao precisa ser o numero {0}. O servidor esta na atualizacao {1}." -f $esperado, $registro.atual)
    }

    $raiz = Get-DashboardServidorFinalRoot
    $install = Invoke-DashboardAtualizacaoExe -ExePath $exePath -Argumentos @(
      '/quiet',
      ('/raiz=' + $raiz),
      '/sem-reinicio-dashboard'
    )
    if ($install.exitCode -ne 0) {
      $detalhe = $install.texto
      if (-not $detalhe) { $detalhe = 'A instalacao da atualizacao nao foi concluida.' }
      throw $detalhe
    }

    $depois = Ensure-AtualizacaoRegistro
    return @{
      ok                  = $true
      numero              = [string]$depois.atual
      rotulo              = [string]$depois.rotulo
      message             = ("Atualizacao {0} instalada." -f $depois.atual)
      reiniciarDashboard  = $true
    }
  } finally {
    Remove-Item -LiteralPath $exePath -Force -ErrorAction SilentlyContinue
  }
}

function New-DashboardRunspaceBootstrap {
  $sq = { param($s) "'" + ([string]$s).Replace("'", "''") + "'" }
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine('if (-not $global:DashBooted) {')
  [void]$sb.AppendLine('  $global:DashBooted = $true')
  [void]$sb.AppendLine('  $ErrorActionPreference = ''Stop''')
  # O Add-Type do LogonUser ja foi carregado neste processo (tipo e global ao AppDomain).
  [void]$sb.AppendLine('  $script:DashboardAuthLoaded = $true')
  foreach ($m in @('_common', 'Coletar-Metricas-Dashboard', 'Resolver-Check-Dashboard', 'Gestor-Config', 'Usuarios-Hnmd', 'Setores-Hnmd', 'Access-Audit', 'Dashboard-Auth', 'App-Session', 'Dashboard-ReadOnly', 'Atualizacao-Registro')) {
    [void]$sb.AppendLine('  . ' + (& $sq (Join-Path $script:ScriptsDir ($m + '.ps1'))))
  }
  # Segredo da sessao e limite de taxa compartilhados: o cookie vale em qualquer runspace.
  [void]$sb.AppendLine('  $script:DashboardSessionSecret = $script:DashShared.SessionSecret')
  [void]$sb.AppendLine('  $script:DashboardSessionHours = $script:DashShared.SessionHours')
  [void]$sb.AppendLine('  $script:DashboardCookieName = $script:DashShared.CookieName')
  [void]$sb.AppendLine('  $script:DashboardRateBuckets = $script:DashShared.RateBuckets')
  [void]$sb.AppendLine('  $script:ViewSessions = $script:DashShared.ViewSessions')
  # Funcoes definidas neste arquivo (Send-Text, Start-OmpsServerJob, ...).
  $tokens = $null
  $errs = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseFile($script:DashboardSelfPath, [ref]$tokens, [ref]$errs)
  $funcs = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)
  foreach ($f in $funcs) { [void]$sb.AppendLine($f.Extent.Text) }
  [void]$sb.AppendLine('}')
  return $sb.ToString().Replace('$PSScriptRoot', '$script:ScriptsDir')
}

function Start-DashboardRequestAsync($Ctx) {
  $ps = [powershell]::Create()
  $ps.RunspacePool = $script:DashboardPool
  [void]$ps.AddScript($script:DashboardRequestScript).AddArgument($Ctx)
  $async = $ps.BeginInvoke()
  [void]$script:DashboardInflight.Add(@{ ps = $ps; async = $async; ctx = $Ctx })
}

function Clear-DashboardInflight {
  for ($i = $script:DashboardInflight.Count - 1; $i -ge 0; $i--) {
    $it = $script:DashboardInflight[$i]
    if (-not $it.async.IsCompleted) { continue }
    try { [void]$it.ps.EndInvoke($it.async) } catch { }
    if ($it.ctx -and $it.ps.HadErrors) {
      # Falha fora do try/catch do handler (ex.: bootstrap): garante resposta para o cliente.
      $errMsg = 'Erro interno do Dashboard.'
      try { $errMsg = [string]$it.ps.Streams.Error[0].Exception.Message } catch { }
      Write-Host ("Dashboard: falha ao atender requisicao: {0}" -f $errMsg)
      try {
        Send-Text $it.ctx.Response (@{ error = $errMsg } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
      } catch {
        try { $it.ctx.Response.Abort() } catch { }
      }
    }
    try { $it.ps.Dispose() } catch { }
    $script:DashboardInflight.RemoveAt($i)
  }
}

# Loop de coleta em segundo plano (um runspace por modo): Light a cada 20 s, Full a cada 90 s.
$script:MetricsLoop = {
  param([string]$Mode)
  $interval = [int]$script:DashShared.IntervalSec[$Mode]
  while (-not $script:DashShared.Stop) {
    $e = $script:DashShared.Metrics[$Mode]
    $due = (-not $e) -or (((Get-Date) - $e.at).TotalSeconds -ge $interval)
    if ($due) {
      try {
        [void](Update-DashboardMetricsCache -Mode $Mode)
        $script:DashShared.MetricsError[$Mode] = ''
      } catch {
        $script:DashShared.MetricsError[$Mode] = [string]$_.Exception.Message
      }
    }
    for ($i = 0; $i -lt 10 -and -not $script:DashShared.Stop; $i++) { Start-Sleep -Milliseconds 500 }
  }
}

# Atende UMA requisicao (roda dentro de um runspace do pool). 'return' substitui o antigo
# 'continue' do laco unico.
$script:HandleDashboardRequest = {
  param($ctx)
    $req = $ctx.Request
    $res = $ctx.Response
    $dataLockHeld = $false
    try {
      $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
      $rawPath = $path
      if ($path -eq '/') { $path = '/index.html' }


      $script:DashboardReadOnly = $false
      $script:DashboardViewEmbed = $false
      $script:DashboardViewAdmin = $false
      if ($path -ceq '/painel-servidor' -or $path.StartsWith('/painel-servidor/', [StringComparison]::Ordinal)) {
        $script:DashboardViewEmbed = $true
        $script:DashboardReadOnly = $true
        $path = $path.Substring('/painel-servidor'.Length)
        if (-not $path -or $path -eq '/') { $path = '/index.html' }
        $rawPath = $path
        $viewMethod = [string]$req.HttpMethod

        if ($viewMethod -eq 'POST' -and ($path -ceq '/api/view-session' -or $path -ceq '/api/view-logout')) {
          $origin = [string]$req.Headers['Origin']
          if ($origin) {
            $originOk = $false
            try {
              $originUri = [Uri]$origin
              $requestHost = ([string]$req.Headers['Host']) -replace ':\d+$', ''
              $originOk = $originUri.Host -eq $requestHost
            } catch { }
            if (-not $originOk) {
              Send-Text $res '{"error":"Origem nao autorizada."}' 'application/json; charset=utf-8' 403
              return
            }
          }
          $oldViewToken = Get-ViewCookie $req
          if ($path -ceq '/api/view-logout') {
            if ($oldViewToken) { $script:ViewSessions.Remove($oldViewToken) }
            Set-ViewCookie $req $res
            Send-Text $res '{"ok":true}' 'application/json; charset=utf-8'
            return
          }
          $authorization = [string]$req.Headers['Authorization']
          $accessToken = ''
          if ($authorization -match '^Bearer\s+(.+)$') { $accessToken = $Matches[1].Trim() }
          $createdView = New-ViewSession $accessToken
          if ($createdView.status -ne 200) {
            if ($oldViewToken) { $script:ViewSessions.Remove($oldViewToken) }
            Set-ViewCookie $req $res
            $viewError = if ($createdView.status -eq 403) { 'Apenas o Admin pode abrir o painel do servidor.' } else { 'Sessao do Admin expirada. Entre novamente no sistema.' }
            Send-Text $res (@{ error = $viewError } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' ([int]$createdView.status)
            return
          }
          if ($oldViewToken) { $script:ViewSessions.Remove($oldViewToken) }
          Set-ViewCookie $req $res ([string]$createdView.token)
          Send-Text $res '{"ok":true}' 'application/json; charset=utf-8'
          return
        }

        $viewSess = Get-ViewSession $req
        if (-not $viewSess) {
          if ($path -ceq '/index.html') {
            Send-Text $res '<!DOCTYPE html><html lang="pt-BR"><meta charset="UTF-8"><title>Servidor</title><p>Abra o painel pelo acesso do Admin.</p><a href="/gestor/servidor" target="_top">Ir para o painel do servidor</a></html>' 'text/html; charset=utf-8' 401
          } else {
            Send-Text $res '{"ok":false,"error":"Sessao do painel expirada.","code":"dashboard_auth_required"}' 'application/json; charset=utf-8' 401
          }
          return
        }
        if ($viewSess.fullAccess) {
          $script:DashboardViewAdmin = $true
          $script:DashboardReadOnly = $false
          if ($viewMethod -notin @('GET', 'HEAD', 'OPTIONS')) {
            $origin = [string]$req.Headers['Origin']
            if ($origin) {
              $originOk = $false
              try {
                $originUri = [Uri]$origin
                $requestHost = ([string]$req.Headers['Host']) -replace ':\d+$', ''
                $originOk = $originUri.Host -eq $requestHost
              } catch { }
              if (-not $originOk) {
                Send-Text $res '{"ok":false,"error":"Origem nao autorizada."}' 'application/json; charset=utf-8' 403
                return
              }
            }
          }
        } else {
          if ($viewMethod -cne 'GET') {
            Send-Text $res '{"ok":false,"error":"Modo somente visualizacao: alteracoes nao permitidas.","code":"dashboard_read_only"}' 'application/json; charset=utf-8' 403
            return
          }
          if (-not (Test-ViewAllowedRead $path)) {
            Send-Text $res '{"ok":false,"error":"Recurso indisponivel no modo somente visualizacao.","code":"dashboard_read_only"}' 'application/json; charset=utf-8' 403
            return
          }
        }
      }
      if ($req.HttpMethod -eq 'OPTIONS') {
        Set-CorsHeaders $res
        $res.StatusCode = 204
        $res.ContentLength64 = 0
        $res.OutputStream.Close()
        return
      }

      if ($path -eq '/api/dashboard-session' -and $req.HttpMethod -eq 'GET') {
        $sess = Test-DashboardSession $req
        Send-Text $res (@{
            authenticated = [bool]$sess
            userName      = $(if ($sess) { [string]$sess.userName } else { '' })
            defaultUser   = [string]$env:USERNAME
          } | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        return
      }

      if ($path -eq '/api/dashboard-login' -and $req.HttpMethod -eq 'POST') {
        try {
          $loginIp = Get-DashboardClientIp $req
          if (-not (Test-DashboardRateLimit -Key "dash-login:$loginIp" -Max 8 -WindowSec 600)) {
            $res.Headers['Retry-After'] = '600'
            Send-Text $res '{"ok":false,"error":"Muitas tentativas. Aguarde alguns minutos."}' 'application/json; charset=utf-8' 429
            return
          }
          $body = Read-RequestBody $req | ConvertFrom-Json
          $check = Test-WindowsAdminCredentials -UserName ([string]$body.username) -Password ([string]$body.password)
          if (-not $check.ok) {
            Send-Text $res (@{ ok = $false; error = [string]$check.error } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 401
            return
          }
          $token = New-DashboardSessionToken ([string]$check.userName)
          Set-DashboardSessionCookie -Res $res -Token $token
          Send-Text $res (@{
              ok       = $true
              userName = [string]$check.userName
            } | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
        }
        return
      }

      if ($path -eq '/api/dashboard-logout' -and $req.HttpMethod -eq 'POST') {
        Set-DashboardSessionCookie -Res $res -Clear
        Send-Text $res '{"ok":true}' 'application/json; charset=utf-8'
        return
      }

      $authPath = if ($rawPath -eq '/') { '/index.html' } else { $path }
      $isPublic = $script:DashboardViewEmbed -or (Test-DashboardPublicPath -Path $authPath -Method $req.HttpMethod)
      if (-not $isPublic) {
        $sess = Test-DashboardSession $req
        if (-not $sess) {
          $accept = [string]$req.Headers['Accept']
          $wantsHtml = ($authPath.EndsWith('.html') -or $accept -match 'text/html')
          if ($wantsHtml -and $req.HttpMethod -eq 'GET') {
            $res.StatusCode = 302
            $res.RedirectLocation = '/login.html'
            $res.ContentLength64 = 0
            $res.OutputStream.Close()
          } else {
            Send-Text $res (@{
                ok    = $false
                error = 'Autenticacao necessaria. Entre com usuario e senha de Administrador do Windows.'
                code  = 'dashboard_auth_required'
              } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 401
          }
          return
        }
      }

      # Escritas nos cadastros: uma por vez (leituras e verify-access seguem livres).
      if ((Get-DashboardRequestLockKind $path $req.HttpMethod) -eq 'data') {
        [void]$script:DashShared.DataLock.Wait()
        $dataLockHeld = $true
      }
      if ($path -eq '/api/export-dados' -and $req.HttpMethod -eq 'POST') {
        try {
          $result = Start-ExportDadosCsvJob
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/open-dados' -and $req.HttpMethod -eq 'POST') {
        try {
          $result = Open-AcompDadosFolder
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/dados-files' -and $req.HttpMethod -eq 'GET') {
        try {
          $result = Get-RestorableDadosFiles
          Send-Text $res ($result | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message; files = @() } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/restore-dados' -and $req.HttpMethod -eq 'POST') {
        try {
          $bodyRaw = Read-RequestBody $req
          $body = $null
          if ($bodyRaw) { $body = $bodyRaw | ConvertFrom-Json }
          $result = Invoke-RestoreDadosBackup `
            -FilePath ([string]$body.path) `
            -UploadName ([string]$body.fileName) `
            -ContentBase64 ([string]$body.contentBase64)
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/wipe-dados' -and $req.HttpMethod -eq 'POST') {
        try {
          $result = Invoke-WipeDadosSistema
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/backup-dados' -and $req.HttpMethod -eq 'POST') {
        try {
          $result = Invoke-ExportTenantBackupZip
          Send-Text $res ($result | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/metrics') {
        $qs = [string]$req.Url.Query
        $light = $qs -match '(^|[?&])light=1(&|$)'
        $refresh = $qs -match '(^|[?&])refresh=1(&|$)'
        # Responde na hora com o cache (campo "cache" traz a idade). refresh=1 forca recalculo.
        $metrics = Get-DashboardMetricsPayload -Mode $(if ($light) { 'Light' } else { 'Full' }) -Refresh:$refresh
        $json = $metrics | ConvertTo-Json -Depth 8 -Compress
        Send-Text $res $json 'application/json; charset=utf-8'
        return
      }

      if ($path -eq '/api/health') {
        Send-Text $res '{"ok":true}' 'application/json; charset=utf-8'
        return
      }

      if ($path -eq '/api/atualizacao' -and $req.HttpMethod -eq 'GET') {
        try {
          $registro = Ensure-AtualizacaoRegistro
          Send-Text $res (($registro | ConvertTo-Json -Depth 6 -Compress)) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/instalar-atualizacao' -and $req.HttpMethod -eq 'POST') {
        try {
          $bodyRaw = Read-RequestBody $req
          $body = $null
          if ($bodyRaw) { $body = $bodyRaw | ConvertFrom-Json }
          $result = Invoke-DashboardInstalarAtualizacao `
            -FileName ([string]$body.fileName) `
            -ContentBase64 ([string]$body.contentBase64)
          Send-Text $res ($result | ConvertTo-Json -Compress -Depth 6) 'application/json; charset=utf-8'
          if ($result.ok -and $result.reiniciarDashboard) {
            Start-Sleep -Milliseconds 400
            $dash = Join-Path $script:ScriptsDir 'Abrir-Dashboard.ps1'
            Start-Process -FilePath 'powershell.exe' -ArgumentList @(
              '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote-ProcessArg $dash), '-NoBrowser'
            ) -WorkingDirectory $script:ScriptsDir -WindowStyle Hidden | Out-Null
          }
        } catch {
          Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/server') {
        if ($req.HttpMethod -eq 'GET') {
          Send-Text $res ((Get-ServerControlSnapshot) | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/server/start' -and $req.HttpMethod -eq 'POST') {
        try {
          $snap = Start-OmpsServerJob -Action start
          Send-Text $res ($snap | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 409
        }
        return
      }

      if ($path -eq '/api/server/stop' -and $req.HttpMethod -eq 'POST') {
        try {
          $snap = Start-OmpsServerJob -Action stop
          Send-Text $res ($snap | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 409
        }
        return
      }

      if ($path -eq '/api/fix-check' -and $req.HttpMethod -eq 'POST') {
        try {
          $body = Read-RequestBody $req | ConvertFrom-Json
          $checkId = [string]$body.id
          $result = Invoke-DashboardFixCheck -Id $checkId
          Send-Text $res ($result | ConvertTo-Json -Depth 4 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{
              id       = ''
              started  = $false
              message  = 'Falha ao tentar solucionar.'
              guidance = $_.Exception.Message
              error    = $_.Exception.Message
            } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
        }
        return
      }

      if ($path -eq '/api/gestor-config') {
        if ($req.HttpMethod -eq 'GET') {
          $cfg = Get-GestorConfig
          Send-Text $res ($cfg | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
          return
        }
        if ($req.HttpMethod -eq 'POST') {
          try {
            $body = Read-RequestBody $req | ConvertFrom-Json
            $email = [string]$body.gestorEmail
            $saved = Set-GestorConfig $email
            Send-Text $res ($saved | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/network-alias') {
        if ($req.HttpMethod -eq 'GET') {
          try {
            $cfg = Import-ServidorConfig
            $job = Get-NetworkAliasJobState
            Send-Text $res (@{
                alias = [string]$cfg.SERVER_ALIAS
                ip    = [string]$cfg.SERVER_HOST
                job   = $job
              } | ConvertTo-Json -Depth 8 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
          }
          return
        }
        if ($req.HttpMethod -eq 'POST') {
          try {
            $body = Read-RequestBody $req | ConvertFrom-Json
            $rawAlias = ([string]$body.alias).Trim()
            if (-not $rawAlias -or $rawAlias.Length -lt 3) {
              throw 'Informe um endereco valido (ex.: sistema.acompomps.rede).'
            }
            $alias = Normalize-AliasInput $rawAlias
            if ($alias -notmatch '^[a-z0-9]([a-z0-9\-\.]*[a-z0-9])?$') {
              throw 'Use apenas letras, numeros, ponto e hifen (sem http:// ou porta).'
            }
            $job = Start-NetworkAliasJob -Alias $alias
            Send-Text $res (@{
                started = $true
                alias   = $alias
                job     = $job
                message = 'Aplicacao do endereco iniciada.'
              } | ConvertTo-Json -Depth 8 -Compress) 'application/json; charset=utf-8'
          } catch {
            $code = if ($_.Exception.Message -match 'em andamento') { 409 } else { 400 }
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' $code
          }
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/setores-hnmd') {
        if ($req.HttpMethod -eq 'GET') {
          try {
            . "$PSScriptRoot\Setores-Hnmd.ps1"
            $lists = Get-SetoresHnmdLists
            Send-Text $res ($lists | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ setores = @(); error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
          }
          return
        }
        if ($req.HttpMethod -eq 'POST') {
          try {
            . "$PSScriptRoot\Setores-Hnmd.ps1"
            $body = Read-RequestBody $req | ConvertFrom-Json
            $saved = Save-SetorHnmd `
              -Codigo ([string]$body.codigo) `
              -Nome ([string]$body.nome) `
              -PreviousCodigo ([string]$body.previousCodigo)
            Send-Text $res ($saved | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        if ($req.HttpMethod -eq 'DELETE') {
          try {
            . "$PSScriptRoot\Setores-Hnmd.ps1"
            $body = Read-RequestBody $req | ConvertFrom-Json
            $removed = Remove-SetorHnmd -Codigo ([string]$body.codigo)
            Send-Text $res ($removed | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/gestor-emails' -and $req.HttpMethod -eq 'GET') {
        try {
          $lists = Get-UsuariosHnmdLists
          Send-Text $res ($lists | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{
              gestorCodigo = ''
              gestorNome   = ''
              cadastrados  = @()
              error        = $_.Exception.Message
            } | ConvertTo-Json -Depth 4 -Compress) 'application/json; charset=utf-8' 200
        }
        return
      }

      if ($path -eq '/api/usuarios-hnmd/check-nome' -and $req.HttpMethod -eq 'GET') {
        try {
          $nome = [string]$req.QueryString['nome']
          $ignore = [string]$req.QueryString['codigo']
          $hits = @(Find-UsuariosHnmdByNome -Nome $nome -IgnoreCodigo $ignore)
          Send-Text $res (@{ matches = @($hits) } | ConvertTo-Json -Depth 5 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ matches = @(); error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 200
        }
        return
      }

      if ($path -eq '/api/usuarios-hnmd/verify-access' -and $req.HttpMethod -eq 'POST') {
        try {
          $accessIp = Get-DashboardClientIp $req
          if (-not (Test-DashboardRateLimit -Key "access-code:$accessIp" -Max 8 -WindowSec 600)) {
            $res.Headers['Retry-After'] = '600'
            Send-Text $res '{"error":"Muitas tentativas. Aguarde alguns minutos."}' 'application/json; charset=utf-8' 429
            return
          }
          . "$PSScriptRoot\Usuarios-Hnmd.ps1"
          $body = Read-RequestBody $req | ConvertFrom-Json
          $verified = Test-UsuarioHnmdAccessCode -Codigo ([string]$body.codigo) -AccessCode ([string]$body.accessCode)
          Send-Text $res ($verified | ConvertTo-Json -Depth 5 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
        }
        return
      }

      if ($path -eq '/api/usuarios-hnmd/claim-password' -and $req.HttpMethod -eq 'POST') {
        try {
          $claimIp = Get-DashboardClientIp $req
          if (-not (Test-DashboardRateLimit -Key "claim-password:$claimIp" -Max 5 -WindowSec 900)) {
            $res.Headers['Retry-After'] = '900'
            Send-Text $res '{"error":"Muitas tentativas. Aguarde alguns minutos."}' 'application/json; charset=utf-8' 429
            return
          }
          . "$PSScriptRoot\Usuarios-Hnmd.ps1"
          $body = Read-RequestBody $req | ConvertFrom-Json
          $claimed = Claim-UsuarioHnmdPassword -Codigo ([string]$body.codigo) -AccessCode ([string]$body.accessCode) -Password ([string]$body.password) -NomeGuerra ([string]$body.nomeGuerra)
          try {
            [void](Add-AccessAuditEvent `
              -Event 'password_change' `
              -Codigo ([string]$claimed.codigo) `
              -SetorNome ([string]$claimed.setorNome) `
              -PessoaNome ([string]$claimed.nome) `
              -AuthEmail ([string]$claimed.authEmail) `
              -UserId ([string]$claimed.userId) `
              -Success $true `
              -Detail 'Primeiro acesso: senha definida com codigo' `
              -ClientIp (Get-DashboardClientIp $req) `
              -UserAgent ([string]$req.UserAgent))
          } catch { }
          if ($script:DashShared.LoginListCache) { $script:DashShared.LoginListCache.Clear() }
          Send-Text $res ($claimed | ConvertTo-Json -Depth 5 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
        }
        return
      }

      if ($path -eq '/api/usuarios-hnmd') {
        if ($req.HttpMethod -eq 'GET') {
          try {
            . "$PSScriptRoot\Usuarios-Hnmd.ps1"
            # Nao roda Ensure-UsuariosHnmdAuthAccounts aqui: faz N chamadas ao Auth
            # e deixa a aba Cadastro do AcompOPMS extremamente lenta.
            # Sem sessao, a lista fica no minimo do login. Com sessao do app, o bate-papo
            # recebe userId. A sessao de admin do Dashboard continua vendo o cadastro completo.
            $adminSession = [bool]($script:DashboardViewEmbed -or (Test-DashboardSession $req))
            $appSession = Test-AppRequestSession $req
            $cacheKey = if ($adminSession) { 'admin' } elseif ($appSession) { 'public' } else { 'login' }
            $cache = $script:DashShared.LoginListCache
            $cached = $null
            if ($cache -and $cache.ContainsKey($cacheKey)) { $cached = $cache[$cacheKey] }
            if ($cached -and $cached.json -and ((Get-Date) - [datetime]$cached.at).TotalSeconds -lt 5) {
              Send-Text $res ([string]$cached.json) 'application/json; charset=utf-8'
              return
            }
            $lists = if ($adminSession) {
              Get-UsuariosHnmdLists
            } elseif ($appSession) {
              Get-UsuariosHnmdLists -Public
            } else {
              Get-UsuariosHnmdLists -LoginOnly
            }
            $json = $lists | ConvertTo-Json -Depth 6 -Compress
            if ($cache) { $cache[$cacheKey] = @{ at = Get-Date; json = $json } }
            Send-Text $res $json 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{
                gestorCodigo = ''
                gestorNome   = ''
                cadastrados  = @()
                error        = $_.Exception.Message
              } | ConvertTo-Json -Depth 4 -Compress) 'application/json; charset=utf-8' 500
          }
          return
        }
        if ($req.HttpMethod -eq 'POST') {
          try {
            # Recarrega Usuarios-Hnmd a cada POST (posto/graduação incluso sem depender de versão antiga do listener).
            . "$PSScriptRoot\Usuarios-Hnmd.ps1"
            $body = Read-RequestBody $req | ConvertFrom-Json
            $confirmMulti = $false
            if ($null -ne $body.confirmMultiSetor) { $confirmMulti = [bool]$body.confirmMultiSetor }
            $saved = Register-UsuarioHnmdFromBody -Body $body -ConfirmMultiSetor $confirmMulti
            if ($saved -and $saved.error -eq 'multi_setor') {
              Send-Text $res ($saved | ConvertTo-Json -Depth 5 -Compress) 'application/json; charset=utf-8' 409
              return
            }
            try {
              $isGestorSaved = $false
              try { if ($null -ne $body.isGestor) { $isGestorSaved = [bool]$body.isGestor } } catch { }
              $nome = [string]$body.nome
              $codigo = [string]$body.codigo
              $setorNome = [string]$body.setorNome
              $password = [string]$body.password
              $detailReg = if ($isGestorSaved) { 'Inclusao de cadastro (gestor)' } else { 'Inclusao de cadastro no setor' }
              if ($confirmMulti) { $detailReg = "$detailReg; multi-setor confirmado" }
              if (-not $password) { $detailReg = "$detailReg; token gerado" }
              [void](Add-AccessAuditEvent -Event 'user_register' -Codigo $codigo -SetorNome $setorNome -PessoaNome $nome -Success $true -Detail $detailReg -ClientIp ([string]$req.RemoteEndPoint.Address) -UserAgent ([string]$req.UserAgent))
            } catch { }
            if ($script:DashShared.LoginListCache) { $script:DashShared.LoginListCache.Clear() }
            Send-Text $res ($saved | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        if ($req.HttpMethod -eq 'PUT') {
          try {
            . "$PSScriptRoot\Usuarios-Hnmd.ps1"
            $body = Read-RequestBody $req | ConvertFrom-Json
            $confirmMulti = $false
            if ($null -ne $body.confirmMultiSetor) { $confirmMulti = [bool]$body.confirmMultiSetor }
            $saved = Update-UsuarioHnmdFromBody -Body $body -ConfirmMultiSetor $confirmMulti
            if ($saved -and $saved.error -eq 'multi_setor') {
              Send-Text $res ($saved | ConvertTo-Json -Depth 5 -Compress) 'application/json; charset=utf-8' 409
              return
            }
            try {
              $isGestorSaved = $false
              try { if ($null -ne $body.isGestor) { $isGestorSaved = [bool]$body.isGestor } } catch { }
              $nome = [string]$body.nome
              $codigo = [string]$body.codigo
              $setorNome = [string]$body.setorNome
              $orig = [string]$body.originalCodigo
              if (-not $orig) { $orig = [string]$body.editCodigo }
              $detailUpd = if ($isGestorSaved) { 'Edicao de cadastro (gestor)' } else { 'Edicao de cadastro no setor' }
              if ($orig -and $codigo -and ($orig.Trim().ToUpperInvariant() -ne $codigo.Trim().ToUpperInvariant())) {
                $detailUpd = "$detailUpd; codigo $orig -> $codigo"
              }
              if ($confirmMulti) { $detailUpd = "$detailUpd; multi-setor confirmado" }
              [void](Add-AccessAuditEvent -Event 'user_update' -Codigo $codigo -SetorNome $setorNome -PessoaNome $nome -Success $true -Detail $detailUpd -ClientIp ([string]$req.RemoteEndPoint.Address) -UserAgent ([string]$req.UserAgent))
            } catch { }
            if ($script:DashShared.LoginListCache) { $script:DashShared.LoginListCache.Clear() }
            Send-Text $res ($saved | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        if ($req.HttpMethod -eq 'DELETE') {
          try {
            . "$PSScriptRoot\Usuarios-Hnmd.ps1"
            $body = Read-RequestBody $req | ConvertFrom-Json
            $codigo = [string]$body.codigo
            $removed = Remove-UsuarioHnmd -Codigo $codigo
            try {
              $detailRem = if ([bool]$removed.wasGestor) { 'Exclusao de cadastro (gestor)' } else { 'Exclusao de cadastro do setor' }
              [void](Add-AccessAuditEvent `
                -Event 'user_remove' `
                -Codigo ([string]$removed.codigo) `
                -SetorNome ([string]$removed.setorNome) `
                -PessoaNome ([string]$removed.nome) `
                -AuthEmail ([string]$removed.authEmail) `
                -UserId ([string]$removed.userId) `
                -Success $true `
                -Detail $detailRem `
                -ClientIp ([string]$req.RemoteEndPoint.Address) `
                -UserAgent ([string]$req.UserAgent))
            } catch { }
            if ($script:DashShared.LoginListCache) { $script:DashShared.LoginListCache.Clear() }
            Send-Text $res ((Get-UsuariosHnmdLists) | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/audit-access') {
        if ($req.HttpMethod -eq 'GET') {
          try {
            $q = $req.QueryString
            $onlySwaps = $false
            if ([string]$q['onlySwaps'] -in @('1', 'true', 'True', 'yes')) { $onlySwaps = $true }
            $limit = 300
            try { if ($q['limit']) { $limit = [int]$q['limit'] } } catch { $limit = 300 }
            $format = ([string]$q['format']).Trim().ToLowerInvariant()
            # eventType evita ambiguidade; event permanece por compatibilidade
            $eventName = ([string]$q['eventType']).Trim()
            if (-not $eventName) { $eventName = ([string]$q['event']).Trim() }
            $result = Get-AccessAuditEvents `
              -Codigo ([string]$q['codigo']) `
              -Setor ([string]$q['setor']) `
              -Pessoa ([string]$q['pessoa']) `
              -EventName $eventName `
              -From ([string]$q['from']) `
              -To ([string]$q['to']) `
              -OnlySwaps:$onlySwaps `
              -Limit $limit
            if ($format -eq 'csv') {
              $csv = Format-AccessAuditCsv @($result.items)
              Send-Text $res $csv 'text/csv; charset=utf-8'
            } else {
              # Sem facets: Nome/setor vêm dos cadastrados e do combo do regimento
              $payload = @{
                items = @($result.items)
                error = $result.error
              }
              $auditStatus = if ($result.error) { 500 } else { 200 }
              Send-Text $res ($payload | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8' $auditStatus
            }
          } catch {
            Send-Text $res (@{ items = @(); error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 500
          }
          return
        }
        if ($req.HttpMethod -eq 'POST') {
          try {
            # Falha de login pode ser gravada sem sessao. Os demais eventos exigem sessao.
            # IP e user-agent vem da requisicao, nunca do corpo.
            $auditIp = Get-DashboardClientIp $req
            $body = Read-RequestBody $req | ConvertFrom-Json
            if ($null -eq $body) { throw 'Corpo invalido.' }
            $clip = { param($v, $n) $s = [string]$v; if ($s.Length -gt $n) { $s.Substring(0, $n) } else { $s } }
            $eventName = (& $clip $body.event 40).Trim().ToLowerInvariant()
            $hasSession = [bool](Test-AppRequestSession $req)
            if (-not $hasSession -and $eventName -ne 'login_fail') {
              Send-Text $res '{"error":"Sessao necessaria para gravar o registro de acesso."}' 'application/json; charset=utf-8' 401
              return
            }
            $auditMax = if ($hasSession) { 30 } else { 12 }
            if (-not (Test-DashboardRateLimit -Key "audit:$auditIp" -Max $auditMax -WindowSec 60)) {
              $res.Headers['Retry-After'] = '60'
              Send-Text $res '{"error":"Muitas requisicoes. Tente novamente em instantes."}' 'application/json; charset=utf-8' 429
              return
            }
            $auditUserId = ''
            if ($hasSession) { $auditUserId = & $clip $body.userId 40 }
            $auditSuccess = $true
            if ($eventName -eq 'login_fail') { $auditSuccess = $false }
            elseif ($null -ne $body.success) { $auditSuccess = [bool]$body.success }
            $saved = Add-AccessAuditEvent `
              -Event $eventName `
              -Codigo (& $clip $body.codigo 40) `
              -SetorNome (& $clip $body.setorNome 200) `
              -PessoaNome (& $clip $body.pessoaNome 200) `
              -AuthEmail (& $clip $body.authEmail 200) `
              -UserId $auditUserId `
              -Success $auditSuccess `
              -Detail (& $clip $body.detail 400) `
              -ClientIp $auditIp `
              -UserAgent (& $clip $req.UserAgent 400)
            Send-Text $res ($saved | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
          } catch {
            Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
          }
          return
        }
        Send-Text $res '{"error":"Method not allowed"}' 'application/json; charset=utf-8' 405
        return
      }

      if ($path -eq '/api/gestor-reset-password' -and $req.HttpMethod -eq 'POST') {
        try {
          $body = Read-RequestBody $req | ConvertFrom-Json
          $codigo = [string]$body.codigo
          if (-not $codigo) { $codigo = [string]$body.email }
          $password = [string]$body.password
          $saved = Set-UsuarioHnmdPassword -Codigo $codigo -Password $password
          try {
            $store = Read-UsuariosHnmdStore
            $row = @($store.users) | Where-Object {
              (Normalize-HnmdCodigo ([string]$_.codigo)) -eq (Normalize-HnmdCodigo $codigo)
            } | Select-Object -First 1
            [void](Add-AccessAuditEvent `
              -Event 'password_change' `
              -Codigo $(if ($row) { [string]$row.codigo } else { $codigo }) `
              -SetorNome $(if ($row) { [string]$row.setorNome } else { '' }) `
              -PessoaNome $(if ($row) { [string]$row.nome } else { '' }) `
              -AuthEmail $(if ($row) { [string]$row.authEmail } else { '' }) `
              -UserId $(if ($row) { [string]$row.userId } else { '' }) `
              -Success $true `
              -Detail 'Alteracao de senha no Dashboard' `
              -ClientIp ([string]$req.RemoteEndPoint.Address) `
              -UserAgent ([string]$req.UserAgent))
          } catch { }
          Send-Text $res ($saved | ConvertTo-Json -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress) 'application/json; charset=utf-8' 400
        }
        return
      }

      if ($path -eq '/api/gestor-usage' -and $req.HttpMethod -eq 'GET') {
        try {
          $usage = Get-GestorUsageByUser -Force:([string]$req.QueryString['refresh'] -eq '1')
          Send-Text $res ($usage | ConvertTo-Json -Depth 6 -Compress) 'application/json; charset=utf-8'
        } catch {
          Send-Text $res (@{
              gestorEmail = (Get-GestorConfig).gestorEmail
              users       = @()
              error       = $_.Exception.Message
            } | ConvertTo-Json -Depth 4 -Compress) 'application/json; charset=utf-8' 200
        }
        return
      }

      $safe = $path.TrimStart('/').Replace('/', [IO.Path]::DirectorySeparatorChar)
      if ($safe.Contains('..')) {
        Send-Text $res 'Forbidden' 'text/plain; charset=utf-8' 403
        return
      }
      $file = Join-Path $webRoot $safe
      if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        Send-Text $res 'Not found' 'text/plain; charset=utf-8' 404
        return
      }
      $bytes = [IO.File]::ReadAllBytes($file)
      if ($script:DashboardViewEmbed) { $bytes = ConvertTo-ViewFile $path $bytes }
      Send-Bytes $res $bytes (Get-ContentType $file)
    } catch {
      try { Send-Text $res $_.Exception.Message 'text/plain; charset=utf-8' 500 } catch { }
    } finally {
      if ($dataLockHeld) { [void]$script:DashShared.DataLock.Release() }
    }
}

# Pool de runspaces + coleta de metricas em segundo plano.
$script:DashboardBootstrap = New-DashboardRunspaceBootstrap
$script:DashboardHandlerText = $script:HandleDashboardRequest.ToString().Replace('$PSScriptRoot', '$script:ScriptsDir')
$script:MetricsLoopText = $script:MetricsLoop.ToString().Replace('$PSScriptRoot', '$script:ScriptsDir')
# Um unico script por runspace (AddStatement trava no RunspacePool): param + bootstrap + handler.
$script:DashboardRequestScript = "param(`$ctx)`n" + $script:DashboardBootstrap + "`n& {`n" + $script:DashboardHandlerText + "`n} `$ctx"
$script:MetricsLoopScript = "param([string]`$Mode)`n" + $script:DashboardBootstrap + "`n& {`n" + $script:MetricsLoopText + "`n} `$Mode"
$dashIss = [System.Management.Automation.Runspaces.InitialSessionState]::CreateDefault()
try { $dashIss.ExecutionPolicy = [Microsoft.PowerShell.ExecutionPolicy]::Bypass } catch { }
$dashVars = @{
  DashShared             = $script:DashShared
  ScriptsDir             = $script:ScriptsDir
  root                   = $root
  webRoot                = $webRoot
  prefix                 = $prefix
  ServerActionStatePath  = $script:ServerActionStatePath
  NetworkAliasJobPath    = $script:NetworkAliasJobPath
  DashboardBrowserPidPath = $script:DashboardBrowserPidPath
  DashboardChromeProfile = $script:DashboardChromeProfile
  NoBrowser              = $script:NoBrowser
}
foreach ($k in $dashVars.Keys) {
  $dashIss.Variables.Add([System.Management.Automation.Runspaces.SessionStateVariableEntry]::new($k, $dashVars[$k], ''))
}
$script:DashboardPool = [runspacefactory]::CreateRunspacePool(1, $script:DashboardPoolSize, $dashIss, $Host)
$script:DashboardPool.Open()
# Aquece alguns runspaces (carrega os scripts) para a primeira requisicao nao pagar o bootstrap.
for ($w = 0; $w -lt $script:DashboardPoolWarmup; $w++) {
  $wps = [powershell]::Create()
  $wps.RunspacePool = $script:DashboardPool
  [void]$wps.AddScript($script:DashboardBootstrap + "`nStart-Sleep -Milliseconds 400")
  [void]$script:DashboardInflight.Add(@{ ps = $wps; async = $wps.BeginInvoke(); ctx = $null })
}
$script:DashboardMetricsRunspaces = @()
foreach ($metricsMode in @('Light', 'Full')) {
  $mrs = [runspacefactory]::CreateRunspace($dashIss)
  $mrs.Open()
  $mps = [powershell]::Create()
  $mps.Runspace = $mrs
  [void]$mps.AddScript($script:MetricsLoopScript).AddArgument($metricsMode)
  [void]$mps.BeginInvoke()
  $script:DashboardMetricsRunspaces += , @($mrs, $mps)
}

try {
  while ($listener.IsListening) {
    $ar = $listener.BeginGetContext($null, $null)
    while (-not $ar.AsyncWaitHandle.WaitOne(500)) {
      Clear-DashboardInflight
      if (-not $script:NoBrowser) {
        if ($script:BrowserWatchAfter -and (Get-Date) -lt $script:BrowserWatchAfter) { continue }
        if (-not (Test-DashboardBrowserAlive)) {
          Write-Host 'Janela do Dashboard fechada - encerrando servidor local...'
          try { $listener.Stop() } catch { }
          break
        }
      }
    }
    if (-not $listener.IsListening) { break }
    try {
      $ctx = $listener.EndGetContext($ar)
    } catch {
      break
    }
    Start-DashboardRequestAsync $ctx
    Clear-DashboardInflight
  }
} finally {
  $script:DashShared.Stop = $true
  try { $listener.Stop() } catch { }
  try { $listener.Close() } catch { }
  try { Stop-DashboardBrowserProcess } catch { }
  Write-Host 'Dashboard encerrado.'
}
