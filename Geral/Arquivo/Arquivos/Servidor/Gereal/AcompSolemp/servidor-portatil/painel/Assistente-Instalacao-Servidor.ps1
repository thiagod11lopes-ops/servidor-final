# Assistente unico: instalacao + endereco + rede + subir servidor + Dashboard.
# Etapas 1/N com status e erro por passo. Reutiliza funcoes do Painel-Servidor-OMPS.ps1
# e scripts reais (Aplicar-Host, Liberar-Firewall, Abrir-Tudo, Abrir-Dashboard).
# Uso: .\Assistente-Instalacao-Servidor.ps1
#      .\Assistente-Instalacao-Servidor.ps1 -CreateDesktopShortcut
#      Instalacao-do-Servidor.vbs / Hub Iniciar AcompOPMS

param(
  [switch]$CreateDesktopShortcut
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$painelHost = Join-Path $PSScriptRoot 'Painel-Servidor-OMPS.ps1'
if (-not (Test-Path -LiteralPath $painelHost)) {
  throw "Painel-Servidor-OMPS.ps1 nao encontrado em $PSScriptRoot"
}
# Dot-source: carrega Initialize-OmpsPanelPaths, Test-*, Get-Installer, Set-PackConfigEnv, etc.
# (o painel so abre sozinho quando executado com -File, nao via dot-source)
. $painelHost

Initialize-OmpsPanelPaths
$null = Import-DashThemeForPanel

$commonPs1 = Join-Path $script:ScriptsDir '_common.ps1'
if ((Test-Path -LiteralPath $commonPs1) -and -not (Get-Command Normalize-AliasInput -ErrorAction SilentlyContinue)) {
  . $commonPs1
}

# Start-Process junta ArgumentList com espacos SEM aspas.
# Paths com espaco (ex.: "Servidor final") quebram -File em "C:\...\Servidor".
function Quote-ProcessArg([string]$Value) {
  if ([string]::IsNullOrEmpty($Value)) { return '""' }
  if ($Value -match '[\s"]') {
    return '"' + ($Value.Replace('"', '\"')) + '"'
  }
  return $Value
}

function Clear-MarkOfTheWeb([string]$Path) {
  if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return }
  try { Unblock-File -LiteralPath $Path -ErrorAction SilentlyContinue } catch { }
  try {
    $zone = $Path + ':Zone.Identifier'
    if (Test-Path -LiteralPath $zone) { Remove-Item -LiteralPath $zone -Force -ErrorAction SilentlyContinue }
  } catch { }
}

function Clear-PackBlockedFiles {
  # Arquivos vindos de ZIP/pendrive/internet ficam com "marca da web" e o Windows bloqueia instalacao.
  $roots = @()
  if ($script:Instaladores) { $roots += $script:Instaladores }
  if ($script:PackRoot) { $roots += $script:PackRoot }
  if ($script:ScriptsDir) { $roots += $script:ScriptsDir }
  if ($PSScriptRoot) { $roots += $PSScriptRoot }
  foreach ($root in ($roots | Select-Object -Unique)) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    try {
      Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -match '\.(exe|msi|cmd|bat|ps1|vbs|msix|appx)$' } |
        ForEach-Object { Clear-MarkOfTheWeb $_.FullName }
    } catch { }
  }
}

function Get-AppInstallControlHint {
  # Politica "Configure App Install Control" / Escolher onde obter aplicativos.
  try {
    $p = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows Defender\SmartScreen' -ErrorAction SilentlyContinue
    if ($p -and [int]$p.ConfigureAppInstallControlEnabled -eq 1) {
      $mode = [string]$p.ConfigureAppInstallControl
      if ($mode -and $mode -ne 'Anywhere') {
        return "Windows esta restringindo instalacao de aplicativos ($mode). Em Configuracoes > Aplicativos > Configuracoes avancadas de aplicativos > Escolher onde obter aplicativos, selecione Qualquer lugar."
      }
    }
  } catch { }
  try {
    $p2 = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer' -ErrorAction SilentlyContinue
    # Alguns builds usam AicEnabled = StoreOnly / Recommendations / PreferStore / Anywhere
    if ($p2 -and $p2.AicEnabled -and [string]$p2.AicEnabled -ne 'Anywhere') {
      return 'Windows pode estar bloqueando instaladores fora da Microsoft Store. Em Configuracoes > Aplicativos > Configuracoes avancadas de aplicativos > Escolher onde obter aplicativos, selecione Qualquer lugar.'
    }
  } catch { }
  return $null
}

function Start-PackSetup([string]$SetupPath) {
  Clear-MarkOfTheWeb $SetupPath
  $ext = [IO.Path]::GetExtension($SetupPath).ToLowerInvariant()
  if ($ext -eq '.msi') {
    $p = Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', (Quote-ProcessArg $SetupPath)) -Wait -PassThru
    return $p
  }
  return (Start-Process -FilePath $SetupPath -Wait -PassThru)
}

try { Clear-PackBlockedFiles } catch { }

# --- Definicao das etapas (somente acoes reais do pacote) ---
# hint: o que e automatico vs o que o usuario precisa fazer
$script:WizardSteps = @(
  @{ id = 'pastas'; title = 'Verificar pastas do pacote'; hint = 'Automatico: confere AcompSolemp, frontend e Supabase.' },
  @{ id = 'vcredist'; title = 'Visual C++ Redistributable'; hint = 'Automatico se ja instalado; senao abre o instalador.' },
  @{ id = 'wsl'; title = 'WSL'; hint = 'Automatico / pode pedir reinicio do Windows.' },
  @{ id = 'docker'; title = 'Docker Desktop'; hint = 'Voce: conclua o instalador se abrir; depois o Docker precisa ficar Ready.' },
  @{ id = 'node'; title = 'Node.js'; hint = 'Automatico se ja instalado; senao abre o MSI.' },
  @{ id = 'npm'; title = 'Dependencias do frontend (npm)'; hint = 'Automatico: npm install no frontend.' },
  @{ id = 'ip'; title = 'Escolher IP do servidor'; hint = 'Voce: escolha IP fixo ou IP da rede abaixo, depois Continuar.' },
  @{ id = 'rede'; title = 'Firewall, hosts e HTTPS (Admin)'; hint = 'Voce: aceite o UAC na janela Liberar-Firewall.' },
  @{ id = 'servidor'; title = 'Iniciar Servidor OMPS'; hint = 'Automatico: sobe Supabase, app e gateway HTTPS.' },
  @{ id = 'cert'; title = 'Confianca do certificado neste PC'; hint = 'Automatico com UAC: instala a CA local (sem aviso no Chrome).' },
  @{ id = 'health'; title = 'Health-check app + HTTPS'; hint = 'Automatico: valida app local e https://IP/.' },
  @{ id = 'dashboard'; title = 'Abrir Dashboard e atalho'; hint = 'Abre o Dashboard e cria o icone Desktop "Servidor" (painel do servidor).' }
)

# IP fixo padrao da instalacao (opcao do assistente)
$script:FixedServerIp = '10.6.167.66'
$script:IpModeChoice = 'fixed' # fixed | network
$script:WantDesktop = [bool]$CreateDesktopShortcut
$script:HealthOk = $false

$script:StepState = @{}
foreach ($s in $script:WizardSteps) {
  $script:StepState[$s.id] = [ordered]@{
    status = 'pending'  # pending|running|ok|skip|error
    detail = ''
  }
}
$script:WizardBusy = $false
$script:WizardIndex = 0
$script:CurrentAlias = Get-OmpsServerAlias

function Set-StepUi([string]$Id, [string]$Status, [string]$Detail = '') {
  if ($script:StepState.ContainsKey($Id)) {
    $script:StepState[$Id].status = $Status
    $script:StepState[$Id].detail = $Detail
  }
  if ($script:RefreshSteps) { & $script:RefreshSteps }
  [Windows.Forms.Application]::DoEvents()
}

function Get-LiberarFirewallCmd {
  foreach ($c in @(
      (Join-Path $script:PackRoot 'Liberar-Firewall.cmd'),
      (Join-Path $script:PackRoot 'AcompSolemp\servidor-portatil\Liberar-Firewall.cmd'),
      (Join-Path $script:ScriptsDir '..\Liberar-Firewall.cmd')
    )) {
    try {
      if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path }
    } catch { }
  }
  return $null
}

function Get-AbrirDashboardPs1 {
  $p = Join-Path $script:ScriptsDir 'Abrir-Dashboard.ps1'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

function Get-AbrirTudoPs1 {
  $p = Join-Path $script:ScriptsDir 'Abrir-Tudo.ps1'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

function Get-AplicarHostPs1 {
  $p = Join-Path $script:ScriptsDir 'Aplicar-Host.ps1'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

function Invoke-StepPastas {
  Set-StepUi 'pastas' 'running' 'Checando AcompSolemp, frontend e Supabase…'
  Set-PackConfigEnv
  $problems = @()
  if (-not (Test-Path -LiteralPath $script:AcompRoot)) { $problems += 'AcompSolemp nao encontrado' }
  if (-not (Test-Path -LiteralPath (Join-Path $script:AcompRoot 'frontend'))) { $problems += 'frontend nao encontrado' }
  if (-not $script:SupabaseDocker -or -not (Test-Path -LiteralPath $script:SupabaseDocker)) {
    $problems += 'supabase-master\docker nao encontrado'
  }
  $faltamInstaladores = (-not $script:Instaladores -or -not (Test-Path -LiteralPath $script:Instaladores))
  if ($faltamInstaladores) {
    $problems += 'pasta instaladores nao encontrada'
  }
  # Sem instaladores ainda da para seguir se Docker/Node ja estiverem no PC.
  $criticos = @($problems | Where-Object { $_ -notmatch 'instaladores' })
  if ($criticos.Count -gt 0) {
    Set-StepUi 'pastas' 'error' ($problems -join '; ')
    return $false
  }
  if ($faltamInstaladores) {
    Set-StepUi 'pastas' 'ok' 'Pacote OK (pasta instaladores ausente — so importa se faltar Docker/Node)'
    return $true
  }
  Set-StepUi 'pastas' 'ok' 'Pacote localizado'
  return $true
}

function Test-DockerDesktopInstalled {
  foreach ($c in @(
      (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'),
      (Join-Path ${env:ProgramFiles(x86)} 'Docker\Docker\Docker Desktop.exe'),
      (Join-Path $env:LOCALAPPDATA 'Docker\Docker Desktop.exe')
    )) {
    if ($c -and (Test-Path -LiteralPath $c)) { return $true }
  }
  return $false
}

function Invoke-StepInstaller {
  param(
    [string]$Id,
    [string]$Pattern,
    [string]$Nome,
    [scriptblock]$AlreadyOk
  )
  if (& $AlreadyOk) {
    Set-StepUi $Id 'skip' 'Ja instalado / detectado'
    return $true
  }
  # Docker: instalado mas parado — nao reabre o setup; tenta iniciar o app.
  if ($Id -eq 'docker' -and (Test-DockerDesktopInstalled)) {
    Set-StepUi $Id 'running' 'Docker instalado. Abrindo Docker Desktop…'
    foreach ($c in @(
        (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'),
        (Join-Path $env:LOCALAPPDATA 'Docker\Docker Desktop.exe')
      )) {
      if ($c -and (Test-Path -LiteralPath $c)) {
        try { Start-Process -FilePath $c | Out-Null } catch { }
        break
      }
    }
    for ($i = 0; $i -lt 36; $i++) {
      Start-Sleep -Seconds 5
      [Windows.Forms.Application]::DoEvents()
      if (Test-DockerApp) {
        Set-StepUi $Id 'ok' 'Docker Desktop pronto'
        return $true
      }
      Set-StepUi $Id 'running' ("Aguardando Docker ficar Ready… ({0}/36)" -f ($i + 1))
    }
    Set-StepUi $Id 'error' 'Docker instalado, mas nao ficou Ready a tempo. Abra o Docker e use Tentar de novo.'
    return $false
  }
  $setup = Get-Installer $Pattern
  if (-not $setup) {
    Set-StepUi $Id 'error' ("Instalador nao encontrado em:`n{0}" -f $script:Instaladores)
    return $false
  }
  Clear-MarkOfTheWeb $setup
  $hint = Get-AppInstallControlHint
  $msg = ("Abrindo instalador: {0}`nConclua a janela e aguarde…" -f (Split-Path $setup -Leaf))
  if ($hint) { $msg = $msg + "`n`n" + $hint }
  Set-StepUi $Id 'running' $msg
  try {
    $proc = Start-PackSetup $setup
    if ($proc -and $proc.ExitCode -in @(1602, 1603, 1619, 1620, 1633, 3010)) {
      # 1602=cancelado; 1603=erro fatal; 1619/1620=pacote; 1633=plataforma; 3010=reboot
      if ($proc.ExitCode -eq 1602) {
        Set-StepUi $Id 'error' ("Instalacao cancelada ou bloqueada pelo Windows.`n{0}" -f $(if ($hint) { $hint } else { 'Em Configuracoes > Aplicativos > Configuracoes avancadas de aplicativos > Escolher onde obter aplicativos, selecione Qualquer lugar. Depois use Tentar de novo.' }))
        return $false
      }
    }
  } catch {
    $err = $_.Exception.Message
    if ($hint) { $err = $err + "`n`n" + $hint }
    else {
      $err = $err + "`n`nSe o Windows bloqueou: Configuracoes > Aplicativos > Configuracoes avancadas de aplicativos > Escolher onde obter aplicativos > Qualquer lugar."
    }
    Set-StepUi $Id 'error' $err
    return $false
  }
  if (& $AlreadyOk) {
    Set-StepUi $Id 'ok' 'Instalado'
    return $true
  }
  if ($Id -eq 'docker' -and (Test-DockerDesktopInstalled)) {
    Set-StepUi $Id 'ok' 'Instalador concluido (inicie o Docker se ainda nao estiver Ready)'
    return $true
  }
  $fail = ("Ainda nao detectado apos o instalador. Reinicie o PC se o {0} pediu, depois use Tentar de novo." -f $Nome)
  if ($hint) { $fail = $fail + "`n`n" + $hint }
  else {
    $fail = $fail + "`n`nSe o Windows bloqueou a instalacao: Configuracoes > Aplicativos > Configuracoes avancadas de aplicativos > Escolher onde obter aplicativos > Qualquer lugar."
  }
  Set-StepUi $Id 'error' $fail
  return $false
}

function Test-WslFeatureEnabled {
  try {
    $f = Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Windows-Subsystem-Linux -ErrorAction SilentlyContinue
    if ($f -and $f.State -eq 'Enabled') { return $true }
  } catch { }
  try {
    $out = & dism.exe /online /Get-FeatureInfo /FeatureName:Microsoft-Windows-Subsystem-Linux 2>$null | Out-String
    if ($out -match 'State\s*:\s*Enabled') { return $true }
  } catch { }
  return $false
}

function Invoke-StepWsl {
  if (Test-Wsl) {
    Set-StepUi 'wsl' 'skip' 'WSL ja detectado'
    return $true
  }

  Set-StepUi 'wsl' 'running' 'Ativando Windows Subsystem for Linux (Admin)…'
  # wsl_update_x64.msi SO funciona se o recurso WSL ja existir.
  # Por isso ativamos o recurso primeiro (nao abrir o MSI cedo demais).
  $enableScript = @'
$ErrorActionPreference = "Stop"
try {
  Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Windows-Subsystem-Linux -All -NoRestart -ErrorAction Stop | Out-Null
} catch {
  & dism.exe /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart
  if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 3010) { throw "Falha ao ativar WSL (dism $LASTEXITCODE)" }
}
try {
  Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All -NoRestart -ErrorAction SilentlyContinue | Out-Null
} catch {
  & dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart | Out-Null
}
exit 0
'@
  $tmp = Join-Path $env:TEMP ("acomp-enable-wsl-{0}.ps1" -f [guid]::NewGuid().ToString('N'))
  Set-Content -LiteralPath $tmp -Value $enableScript -Encoding UTF8
  try {
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @(
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote-ProcessArg $tmp)
    ) -Verb RunAs -Wait -PassThru
    if ($null -ne $p.ExitCode -and $p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) {
      Set-StepUi 'wsl' 'error' 'Nao foi possivel ativar o WSL. Aceite o UAC e use Windows Home/Pro com virtualizacao.'
      return $false
    }
  } catch {
    Set-StepUi 'wsl' 'error' ("Ativacao WSL: {0}" -f $_.Exception.Message)
    return $false
  } finally {
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  }

  # Agora sim o update do kernel (se o MSI existir)
  $setup = Get-Installer 'wsl_update*.msi'
  if ($setup -and (Test-WslFeatureEnabled -or (Test-Path 'C:\Windows\System32\wsl.exe'))) {
    Set-StepUi 'wsl' 'running' 'Aplicando atualizacao do kernel WSL…'
    try {
      Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', "`"$setup`"", '/passive', '/norestart') -Wait
    } catch {
      # Nao e fatal se o update recusar; o recurso ja pode estar ok apos reboot
      Set-StepUi 'wsl' 'running' ("Aviso update kernel: {0}" -f $_.Exception.Message)
    }
  }

  if (Test-Wsl) {
    Set-StepUi 'wsl' 'ok' 'WSL pronto'
    return $true
  }

  Set-StepUi 'wsl' 'error' 'WSL foi ativado, mas precisa REINICIAR o PC. Depois abra o assistente e use Tentar de novo nesta etapa.'
  return $false
}

function Test-ViteCliOk([string]$FrontendDir) {
  $need = @(
    'node_modules\vite\dist\node\cli.js',
    'node_modules\@rolldown\pluginutils\dist\index.mjs'
  )
  foreach ($rel in $need) {
    if (-not (Test-Path -LiteralPath (Join-Path $FrontendDir $rel))) { return $false }
  }
  return $true
}

function Invoke-StepNpm {
  $fe = Join-Path $script:AcompRoot 'frontend'
  $nm = Join-Path $fe 'node_modules'
  if ((Test-Path -LiteralPath $nm) -and (Test-ViteCliOk $fe)) {
    $n = 0
    try { $n = @(Get-ChildItem -LiteralPath $nm -Force -ErrorAction SilentlyContinue).Count } catch { }
    Set-StepUi 'npm' 'skip' ("node_modules ja existe ({0} itens) — npm install pulado" -f $n)
    return $true
  }
  if ((Test-Path -LiteralPath $nm) -and -not (Test-ViteCliOk $fe)) {
    Set-StepUi 'npm' 'running' 'node_modules incompleto (vite/rolldown) — reinstalando do zero…'
    Remove-Item -Recurse -Force $nm -ErrorAction SilentlyContinue
  }
  if (-not (Test-NodeApp)) {
    Set-StepUi 'npm' 'error' 'Node.js necessario antes do npm install'
    return $false
  }
  if (-not (Test-Path -LiteralPath $fe)) {
    Set-StepUi 'npm' 'error' "Frontend nao encontrado: $fe"
    return $false
  }

  $logDir = Join-Path $script:AcompRoot 'servidor-portatil\logs'
  if (-not (Test-Path -LiteralPath $logDir)) {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  }
  $outLog = Join-Path $logDir 'assistente-npm.out.log'
  $errLog = Join-Path $logDir 'assistente-npm.err.log'
  Remove-Item -LiteralPath $outLog, $errLog -Force -ErrorAction SilentlyContinue

  Set-StepUi 'npm' 'running' 'Iniciando npm install (sem audit/fund; atualiza a cada ~3s)…'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $p = Start-Process -FilePath 'cmd.exe' `
      -ArgumentList @('/c', 'npm install --no-audit --no-fund --loglevel=info') `
      -WorkingDirectory $fe -PassThru -WindowStyle Minimized `
      -RedirectStandardOutput $outLog -RedirectStandardError $errLog

    while (-not $p.HasExited) {
      Start-Sleep -Milliseconds 2500
      try { $p.Refresh() } catch { }
      $elapsed = [int]$sw.Elapsed.TotalSeconds
      $tail = ''
      if (Test-Path -LiteralPath $outLog) {
        $lines = @(Get-Content -LiteralPath $outLog -Tail 3 -ErrorAction SilentlyContinue)
        if ($lines) { $tail = ($lines -join ' | ') -replace '\s+', ' ' }
      }
      if ($tail.Length -gt 140) { $tail = $tail.Substring($tail.Length - 140) }
      $nmCount = 0
      if (Test-Path -LiteralPath $nm) {
        try { $nmCount = @(Get-ChildItem -LiteralPath $nm -Force -ErrorAction SilentlyContinue).Count } catch { }
      }
      $msg = ("npm install… {0}s" -f $elapsed)
      if ($nmCount -gt 0) { $msg += (" | node_modules: {0}" -f $nmCount) }
      if ($tail) { $msg += (" | {0}" -f $tail) }
      Set-StepUi 'npm' 'running' $msg
    }

    $code = [int]$p.ExitCode
    $elapsed = [int]$sw.Elapsed.TotalSeconds
    if ($code -ne 0 -and -not (Test-Path -LiteralPath $nm)) {
      $errTail = ''
      if (Test-Path -LiteralPath $errLog) {
        $errTail = ((Get-Content -LiteralPath $errLog -Tail 5 -ErrorAction SilentlyContinue) -join ' ') -replace '\s+', ' '
      }
      Set-StepUi 'npm' 'error' ("npm install falhou (codigo {0}, {1}s). {2}" -f $code, $elapsed, $errTail)
      return $false
    }
  } catch {
    Set-StepUi 'npm' 'error' $_.Exception.Message
    return $false
  } finally {
    $sw.Stop()
  }

  if (Test-Path -LiteralPath $nm) {
    if (-not (Test-ViteCliOk $fe)) {
      Set-StepUi 'npm' 'error' 'npm instalou, mas Vite ficou incompleto (falta node_modules\vite\dist\node\cli.js)'
      return $false
    }
    Set-StepUi 'npm' 'ok' ("Dependencias instaladas em {0}s" -f ([int]$sw.Elapsed.TotalSeconds))
    return $true
  }
  Set-StepUi 'npm' 'error' 'node_modules ainda ausente apos npm install'
  return $false
}

function Test-AssistenteIpv4([string]$Ip) {
  if ($Ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { return $false }
  foreach ($o in ($Ip -split '\.')) {
    $n = 0
    if (-not [int]::TryParse($o, [ref]$n)) { return $false }
    if ($n -lt 0 -or $n -gt 255) { return $false }
  }
  return $true
}

function Get-AssistenteSelectedIp {
  if ($script:rbIpFixed -and $script:rbIpFixed.Checked) {
    $script:IpModeChoice = 'fixed'
    $typed = ''
    if ($script:txtIpFixed) { $typed = ([string]$script:txtIpFixed.Text).Trim() }
    if ($typed) { return $typed }
    return [string]$script:FixedServerIp
  }
  $script:IpModeChoice = 'network'
  $detected = $null
  if (Get-Command Get-PreferredLanIPv4 -ErrorAction SilentlyContinue) {
    $detected = Get-PreferredLanIPv4
  }
  if (-not $detected) {
    try {
      $cfg = Import-ServidorConfig
      if ($cfg -and $cfg.SERVER_HOST) { $detected = [string]$cfg.SERVER_HOST }
    } catch { }
  }
  if (-not $detected) { $detected = '127.0.0.1' }
  return $detected
}

function Invoke-StepIp {
  $mode = if ($script:rbIpFixed -and $script:rbIpFixed.Checked) { 'fixed' } else { 'network' }
  $persist = [bool]($mode -eq 'fixed' -and $script:chkIpPersist -and $script:chkIpPersist.Checked)
  $script:IpModeChoice = $mode
  $ip = Get-AssistenteSelectedIp
  if (-not (Test-AssistenteIpv4 $ip)) {
    Set-StepUi 'ip' 'error' "IP invalido: $ip (use formato 10.6.167.66)"
    return $false
  }

  if ($mode -eq 'fixed') {
    $script:FixedServerIp = $ip
    if ($persist) {
      Set-StepUi 'ip' 'running' ("IP fixo {0} — gravando no sistema e na placa (persiste no reboot)…" -f $ip)
    } else {
      Set-StepUi 'ip' 'running' ("IP fixo {0} — so no sistema (placa nao alterada)…" -f $ip)
    }
  } else {
    Set-StepUi 'ip' 'running' ("IP da Rede (dinamico): {0}…" -f $ip)
  }

  Set-PackConfigEnv
  if (-not (Test-Path -LiteralPath $script:ConfigEnv)) {
    Set-StepUi 'ip' 'error' "config.env nao encontrado: $($script:ConfigEnv)"
    return $false
  }

  $persistVal = if ($persist) { '1' } else { '0' }
  if (Get-Command Set-EnvKey -ErrorAction SilentlyContinue) {
    Set-EnvKey $script:ConfigEnv 'SERVER_HOST' $ip
    Set-EnvKey $script:ConfigEnv 'SERVER_ALIAS' $ip
    Set-EnvKey $script:ConfigEnv 'IP_MODE' $mode
    Set-EnvKey $script:ConfigEnv 'IP_PERSIST' $persistVal
  } else {
    $lines = @(Get-Content $script:ConfigEnv -Encoding UTF8)
    $keys = @{ SERVER_HOST = $ip; SERVER_ALIAS = $ip; IP_MODE = $mode; IP_PERSIST = $persistVal }
    foreach ($k in $keys.Keys) {
      $found = $false
      $lines = foreach ($line in $lines) {
        if ($line -match ("^\s*{0}=" -f [regex]::Escape($k))) { $found = $true; "{0}={1}" -f $k, $keys[$k] } else { $line }
      }
      if (-not $found) { $lines += ("{0}={1}" -f $k, $keys[$k]) }
    }
    Set-Content -Path $script:ConfigEnv -Value $lines -Encoding UTF8
  }

  # So altera a placa quando o usuario marcou "manter ao reiniciar" (IP fixo persistente)
  $nicNote = ''
  if ($persist) {
    Set-StepUi 'ip' 'running' ("Fixando {0} na placa de rede (Admin/UAC; permanece apos reiniciar)…" -f $ip)
    try {
      $tmp = Join-Path $env:TEMP ("acomp-omps-set-ip-{0}.ps1" -f [guid]::NewGuid().ToString('N'))
      @"
`$ErrorActionPreference = 'Stop'
`$want = '$ip'
`$adapters = @(Get-NetIPConfiguration | Where-Object {
  `$_.IPv4Address -and
  `$_.NetAdapter.Status -eq 'Up' -and
  `$_.InterfaceAlias -notmatch 'Loopback|vEthernet|Docker|WSL|Virtual'
} | Sort-Object -Property { if (`$_.IPv4DefaultGateway) { 0 } else { 1 } })
if (-not `$adapters.Count) { throw 'Nenhuma placa Ethernet/Wi-Fi ativa encontrada.' }
`$a = `$adapters[0]
`$ifIndex = `$a.InterfaceIndex
`$gw = `$null
if (`$a.IPv4DefaultGateway) { `$gw = [string]`$a.IPv4DefaultGateway.NextHop }
`$dns = @()
try {
  `$dns = @((Get-DnsClientServerAddress -InterfaceIndex `$ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).ServerAddresses | Where-Object { `$_ })
} catch { }
`$prefix = 24
try {
  `$cur = Get-NetIPAddress -InterfaceIndex `$ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { `$_.IPAddress -notlike '169.*' } | Select-Object -First 1
  if (`$cur -and `$cur.PrefixLength) { `$prefix = [int]`$cur.PrefixLength }
} catch { }
Get-NetIPAddress -InterfaceIndex `$ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { `$_.IPAddress -notlike '169.*' } |
  ForEach-Object { Remove-NetIPAddress -InterfaceIndex `$ifIndex -IPAddress `$_.IPAddress -Confirm:`$false -ErrorAction SilentlyContinue }
try { Remove-NetRoute -InterfaceIndex `$ifIndex -DestinationPrefix '0.0.0.0/0' -Confirm:`$false -ErrorAction SilentlyContinue } catch { }
Set-NetIPInterface -InterfaceIndex `$ifIndex -Dhcp Disabled -ErrorAction SilentlyContinue
if (`$gw) {
  New-NetIPAddress -InterfaceIndex `$ifIndex -IPAddress `$want -PrefixLength `$prefix -DefaultGateway `$gw -ErrorAction Stop | Out-Null
} else {
  New-NetIPAddress -InterfaceIndex `$ifIndex -IPAddress `$want -PrefixLength `$prefix -ErrorAction Stop | Out-Null
}
if (`$dns.Count -gt 0) {
  Set-DnsClientServerAddress -InterfaceIndex `$ifIndex -ServerAddresses `$dns -ErrorAction SilentlyContinue
}
"@ | Set-Content -LiteralPath $tmp -Encoding UTF8
      $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote-ProcessArg $tmp)
      ) -Verb RunAs -Wait -PassThru -WindowStyle Minimized
      Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
      if ($p.ExitCode -eq 0) {
        $nicNote = 'IP persistente na placa (sobrevive ao reboot). '
        Start-Sleep -Seconds 2
      } else {
        $nicNote = 'Placa nao alterada (Admin/UAC). IP ficou so no sistema. '
      }
    } catch {
      $nicNote = ("Placa: {0}. " -f $_.Exception.Message)
    }
  } elseif ($mode -eq 'fixed') {
    $nicNote = 'IP so no sistema (nao marcado manter no reboot). '
  } else {
    $nicNote = 'IP dinamico da rede. '
  }

  $aplicar = Get-AplicarHostPs1
  if (-not $aplicar) {
    Set-StepUi 'ip' 'error' 'Aplicar-Host.ps1 nao encontrado'
    return $false
  }
  try {
    & $aplicar -HostAddress $ip
  } catch {
    Set-StepUi 'ip' 'error' $_.Exception.Message
    return $false
  }

  $script:CurrentAlias = $ip
  if ($script:lblIpPreview) {
    $script:lblIpPreview.Text = ("URL: https://{0}/" -f $ip)
  }
  $label = if ($mode -eq 'fixed') { 'IP fixo' } else { 'IP da Rede' }
  Set-StepUi 'ip' 'ok' ("{0}{1}: https://{2}/" -f $nicNote, $label, $ip)
  return $true
}

function Invoke-StepRede {
  $cmd = Get-LiberarFirewallCmd
  if (-not $cmd) {
    Set-StepUi 'rede' 'error' 'Liberar-Firewall.cmd nao encontrado no pacote'
    return $false
  }
  if (Test-FirewallRedeReady) {
    Set-StepUi 'rede' 'skip' 'Firewall/HTTPS ja ok'
    return $true
  }
  Set-StepUi 'rede' 'running' 'Abrindo Liberar-Firewall (Admin). Conclua a janela…'
  try {
    Start-Process -FilePath $cmd -Verb RunAs -Wait
  } catch {
    Set-StepUi 'rede' 'error' $_.Exception.Message
    return $false
  }
  if (Test-FirewallRedeReady -or (Test-HostsAliasReady)) {
    Set-StepUi 'rede' 'ok' 'Rede preparada'
    return $true
  }
  Set-StepUi 'rede' 'error' 'Ainda incompleto apos Liberar-Firewall. Rode de novo ou verifique Admin.'
  return $false
}

function Test-LocalAppReady {
  try {
    $code = & curl.exe -sk -o NUL -w '%{http_code}' --max-time 3 'http://127.0.0.1:5173/login' 2>$null
    return ("$code" -match '^(200|301|302|304)$')
  } catch { return $false }
}

function Get-LastLogSnippet([string]$Path, [int]$Lines = 8) {
  try {
    if (-not (Test-Path -LiteralPath $Path)) { return '' }
    $tail = Get-Content -LiteralPath $Path -Tail $Lines -ErrorAction SilentlyContinue
    if (-not $tail) { return '' }
    $txt = ($tail -join ' | ') -replace '\s+', ' '
    if ($txt.Length -gt 280) { $txt = $txt.Substring($txt.Length - 280) }
    return $txt
  } catch { return '' }
}

function Wait-WizardProcess {
  param(
    [System.Diagnostics.Process]$Process,
    [int]$TimeoutSec = 900,
    [scriptblock]$EarlySuccess = $null,
    [int]$EarlyGraceSec = 20
  )
  if (-not $Process) { return @{ ExitCode = -1; Early = $false } }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $readySince = $null
  while (-not $Process.HasExited) {
    [Windows.Forms.Application]::DoEvents()
    if ($EarlySuccess) {
      $ok = $false
      try { $ok = [bool](& $EarlySuccess) } catch { $ok = $false }
      if ($ok) {
        if (-not $readySince) { $readySince = [System.Diagnostics.Stopwatch]::StartNew() }
        # App ja no ar: nao fica preso se o processo filho herdou handles e nao encerra o -Wait.
        if ($readySince.Elapsed.TotalSeconds -ge $EarlyGraceSec) {
          return @{ ExitCode = 0; Early = $true }
        }
      } else {
        $readySince = $null
      }
    }
    if ($sw.Elapsed.TotalSeconds -ge $TimeoutSec) {
      return @{ ExitCode = -1; Early = $false; TimedOut = $true }
    }
    Start-Sleep -Milliseconds 400
  }
  try { return @{ ExitCode = [int]$Process.ExitCode; Early = $false } }
  catch { return @{ ExitCode = 0; Early = $false } }
}

function Start-WizardPs1NoRedirectHang {
  # Evita Start-Process -Wait -RedirectStandard*: no Windows o Vite/node pode herdar o handle
  # do log e o instalador fica eternamente na etapa 9/12 mesmo com o servidor ja no ar.
  param(
    [string]$ScriptPath,
    [string]$LogPath,
    [int]$TimeoutSec = 900,
    [scriptblock]$EarlySuccess = $null,
    [int]$EarlyGraceSec = 20
  )
  if ($LogPath) {
    Set-Content -LiteralPath $LogPath -Value ("[{0}] inicio (sem redirect herdavel)" -f (Get-Date -Format 'o')) -Encoding UTF8
  }
  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', (Quote-ProcessArg $ScriptPath)
  ) -PassThru -WindowStyle Minimized
  return (Wait-WizardProcess -Process $p -TimeoutSec $TimeoutSec -EarlySuccess $EarlySuccess -EarlyGraceSec $EarlyGraceSec)
}

function Invoke-StepServidor {
  if (-not (Test-DockerApp)) {
    Set-StepUi 'servidor' 'error' 'Docker Desktop precisa estar em execucao (Ready)'
    return $false
  }

  # Se o app local ja responde, nao precisa subir de novo.
  if (Test-LocalAppReady) {
    Set-StepUi 'servidor' 'skip' 'Servidor ja responde em http://127.0.0.1:5173'
    return $true
  }

  $iniciar = Join-Path $script:ScriptsDir 'Iniciar-Servidor.ps1'
  $startVite = Join-Path $script:ScriptsDir 'Start-Vite.ps1'
  $gateway = Join-Path $script:ScriptsDir 'Iniciar-Gateway.ps1'
  if (-not (Test-Path -LiteralPath $iniciar)) {
    Set-StepUi 'servidor' 'error' "Iniciar-Servidor.ps1 nao encontrado: $iniciar"
    return $false
  }

  $logDir = Join-Path (Split-Path $script:ScriptsDir -Parent) 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $stepLog = Join-Path $logDir 'assistente-passo-servidor.log'

  Set-StepUi 'servidor' 'running' 'Subindo Supabase + app (Iniciar-Servidor.ps1)…'
  try {
    $r1 = Start-WizardPs1NoRedirectHang -ScriptPath $iniciar -LogPath $stepLog -TimeoutSec 900 `
      -EarlySuccess { Test-LocalAppReady } -EarlyGraceSec 25
    if ($r1.TimedOut -and -not (Test-LocalAppReady)) {
      Set-StepUi 'servidor' 'error' 'Timeout ao subir o servidor. Veja logs em servidor-portatil\logs.'
      return $false
    }
    if (-not $r1.Early -and $null -ne $r1.ExitCode -and $r1.ExitCode -ne 0 -and -not (Test-LocalAppReady)) {
      $snip = Get-LastLogSnippet (Join-Path $logDir 'vite.status.txt') 12
      Set-StepUi 'servidor' 'running' ("Iniciar-Servidor codigo {0}; tentando Vite… {1}" -f $r1.ExitCode, $snip)
    }
  } catch {
    Set-StepUi 'servidor' 'running' ('Iniciar-Servidor falhou; tentando Vite… ' + $_.Exception.Message)
  }

  if (-not (Test-LocalAppReady) -and (Test-Path -LiteralPath $startVite)) {
    Set-StepUi 'servidor' 'running' 'Subindo Frontend (Vite) na porta 5173…'
    try {
      $viteMark = Join-Path $logDir 'assistente-passo-vite.log'
      $rv = Start-WizardPs1NoRedirectHang -ScriptPath $startVite -LogPath $viteMark -TimeoutSec 180 `
        -EarlySuccess { Test-LocalAppReady } -EarlyGraceSec 8
      if (-not (Test-LocalAppReady)) {
        $snip = Get-LastLogSnippet (Join-Path $logDir 'vite.err.log') 12
        if (-not $snip) { $snip = Get-LastLogSnippet (Join-Path $logDir 'vite.status.txt') 12 }
        Set-StepUi 'servidor' 'error' ("Vite nao subiu (codigo {0}). {1}" -f $rv.ExitCode, $snip)
        return $false
      }
    } catch {
      if (-not (Test-LocalAppReady)) {
        Set-StepUi 'servidor' 'error' $_.Exception.Message
        return $false
      }
    }
  }

  if ((Test-Path -LiteralPath $gateway) -and -not (Test-HttpsGatewayReady '127.0.0.1')) {
    Set-StepUi 'servidor' 'running' 'Subindo gateway HTTPS…'
    try {
      $gwOut = Join-Path $logDir 'assistente-passo-gateway.log'
      $rg = Start-WizardPs1NoRedirectHang -ScriptPath $gateway -LogPath $gwOut -TimeoutSec 180
      if ($null -ne $rg.ExitCode -and $rg.ExitCode -ne 0) {
        if (-not (Test-LocalAppReady)) {
          Set-StepUi 'servidor' 'error' ("Gateway codigo {0}. {1}" -f $rg.ExitCode, (Get-LastLogSnippet $gwOut))
          return $false
        }
      }
    } catch {
      if (-not (Test-LocalAppReady)) {
        Set-StepUi 'servidor' 'error' $_.Exception.Message
        return $false
      }
    }
  }

  if (Test-LocalAppReady) {
    Set-StepUi 'servidor' 'ok' 'Servidor no ar (Vite/app local OK)'
    return $true
  }
  Set-StepUi 'servidor' 'error' ('App local nao respondeu em :5173. Veja logs em {0} (vite.err.log / vite.status.txt)' -f $logDir)
  return $false
}

function Get-AccessHostForWizard {
  $ipAccess = $script:FixedServerIp
  try {
    $cfg = Import-ServidorConfig
    if ($cfg -and $cfg.SERVER_HOST) { $ipAccess = [string]$cfg.SERVER_HOST }
  } catch { }
  return $ipAccess
}

function Test-HttpsGatewayReady([string]$HostName) {
  if (-not $HostName) { return $false }
  try {
    $code = & curl.exe -sk -o NUL -w '%{http_code}' --connect-timeout 4 --max-time 6 ("https://{0}/" -f $HostName) 2>$null
    return ("$code" -match '^(200|301|302|304)$')
  } catch { return $false }
}

function Resolve-LocalCaPath {
  $candidates = @(
    (Join-Path $script:PackRoot 'cliente\AcompOPMS-rootCA.pem'),
    (Join-Path $script:PackRoot 'cliente\www-ca\AcompOPMS-rootCA.pem'),
    (Join-Path $script:AcompRoot 'servidor-portatil\cliente\AcompOPMS-rootCA.pem'),
    (Join-Path $script:AcompRoot 'servidor-portatil\cliente\www-ca\AcompOPMS-rootCA.pem'),
    (Join-Path $script:ScriptsDir '..\cliente\AcompOPMS-rootCA.pem')
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) {
      return (Resolve-Path -LiteralPath $c).Path
    }
  }
  return $null
}

function Invoke-StepCert {
  $ensure = Join-Path $script:ScriptsDir 'Ensure-Certificado-Confianca.ps1'
  if (-not (Test-Path -LiteralPath $ensure)) {
    Set-StepUi 'cert' 'error' "Ensure-Certificado-Confianca.ps1 nao encontrado: $ensure"
    return $false
  }
  $hostName = Get-AccessHostForWizard
  $caLocal = Resolve-LocalCaPath
  if (-not $caLocal) {
    Set-StepUi 'cert' 'error' 'CA nao encontrada (cliente\AcompOPMS-rootCA.pem). Recopie a pasta Servidor-final.'
    return $false
  }
  Set-StepUi 'cert' 'running' 'Instalando CA neste PC — aceite o UAC (Administrador)…'
  $argList = @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', (Quote-ProcessArg $ensure),
    '-ServerHost', (Quote-ProcessArg $hostName),
    '-CaPath', (Quote-ProcessArg $caLocal),
    '-Quiet'
  )
  try {
    # Eleva direto (UAC) — evita falha silenciosa do nested RunAs em janela minimizada
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Verb RunAs -Wait -PassThru
    if ($null -eq $p) {
      Set-StepUi 'cert' 'error' 'UAC cancelado ou falhou ao abrir. Clique em Sim no aviso do Windows e Tentar de novo.'
      return $false
    }
    if ($p.ExitCode -ne 0) {
      $logHint = Join-Path $script:AcompRoot 'servidor-portatil\logs\ensure-cert.log'
      Set-StepUi 'cert' 'error' ("Falha ao instalar CA (codigo {0}). Aceite o UAC. Log: {1}" -f $p.ExitCode, $logHint)
      return $false
    }
  } catch {
    Set-StepUi 'cert' 'error' ("{0} — aceite o UAC e tente de novo." -f $_.Exception.Message)
    return $false
  }
  Set-StepUi 'cert' 'ok' ("CA confiavel neste servidor ({0})" -f $hostName)
  return $true
}

function Invoke-StepHealth {
  $hostName = Get-AccessHostForWizard
  $lanIp = $null
  if (Get-Command Get-PreferredLanIPv4 -ErrorAction SilentlyContinue) {
    try { $lanIp = Get-PreferredLanIPv4 } catch { }
  }
  $candidates = @($hostName, $lanIp, '127.0.0.1') |
    Where-Object { $_ -and $_.Trim() } |
    ForEach-Object { $_.Trim() } |
    Select-Object -Unique

  Set-StepUi 'health' 'running' ("Validando app local (:5173) e HTTPS ({0})…" -f ($candidates -join ', '))
  $appOk = Test-LocalAppReady
  $httpsOk = $false
  $httpsHit = $null
  for ($i = 0; $i -lt 8; $i++) {
    foreach ($h in $candidates) {
      if (Test-HttpsGatewayReady $h) {
        $httpsOk = $true
        $httpsHit = $h
        break
      }
    }
    if ($httpsOk) { break }
    Start-Sleep -Seconds 2
    [Windows.Forms.Application]::DoEvents()
  }

  # Se o IP configurado nao e o da rede atual, avisa e usa o IP que respondeu.
  if ($httpsOk -and $hostName -and $httpsHit -and ($hostName -ne $httpsHit) -and ($httpsHit -ne '127.0.0.1')) {
    Set-StepUi 'health' 'running' ("HTTPS OK em {0}, mas config aponta {1}. Alinhando config.env…" -f $httpsHit, $hostName)
    $aplicar = Get-AplicarHostPs1
    if ($aplicar) {
      try {
        Start-Process -FilePath 'powershell.exe' -ArgumentList @(
          '-NoProfile', '-ExecutionPolicy', 'Bypass',
          '-File', (Quote-ProcessArg $aplicar), '-HostAddress', (Quote-ProcessArg $httpsHit)
        ) -Wait -WindowStyle Minimized | Out-Null
        $hostName = $httpsHit
      } catch { }
    }
  }

  $script:HealthOk = ($appOk -and $httpsOk)
  if ($script:HealthOk) {
    $show = if ($httpsHit) { $httpsHit } else { $hostName }
    Set-StepUi 'health' 'ok' ("App OK + https://{0}/ OK" -f $show)
    return $true
  }
  if ($appOk -and -not $httpsOk) {
    $tried = ($candidates | ForEach-Object { "https://$_/" }) -join ', '
    $hint = ''
    if ($lanIp -and $hostName -and ($lanIp -ne $hostName)) {
      $hint = (" IP atual da rede e {0}, nao {1}." -f $lanIp, $hostName)
    }
    Set-StepUi 'health' 'error' ("App local OK, mas HTTPS nao respondeu ({0}). Verifique gateway/firewall.{1}" -f $tried, $hint)
    return $false
  }
  if (-not $appOk -and $httpsOk) {
    Set-StepUi 'health' 'error' 'HTTPS OK, mas app local :5173 nao respondeu.'
    return $false
  }
  Set-StepUi 'health' 'error' 'App local e HTTPS falharam. Suba o servidor e tente de novo.'
  return $false
}

function New-DesktopShortcutServidor {
  # Atalho diario "Servidor" — abre o Dashboard do servidor (nao o sistema no Chrome).
  $helper = Join-Path $script:ScriptsDir 'Criar-Atalho-Desktop.ps1'
  if (-not (Test-Path -LiteralPath $helper)) { return $false }

  $desk = [Environment]::GetFolderPath('Desktop')
  $targets = @(
    (Join-Path $script:PackRoot 'Dashboard.vbs'),
    (Join-Path $desk 'Iniciar Servidor\Gereal\AcompSolemp\servidor-portatil\Dashboard.vbs'),
    (Join-Path $desk 'Iniciar Servidor\Dashboard.vbs'),
    (Join-Path $script:ScriptsDir 'Abrir-Dashboard.ps1')
  )
  $target = $targets | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $target) { return $false }

  try {
    if ($target -like '*.ps1') {
      $wsh = New-Object -ComObject WScript.Shell
      $lnk = Join-Path $desk 'Servidor.lnk'
      $sc = $wsh.CreateShortcut($lnk)
      $sc.TargetPath = 'powershell.exe'
      $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$target`""
      $sc.WorkingDirectory = (Split-Path -Parent $target)
      $sc.WindowStyle = 7
      $sc.Description = 'Abre o Dashboard do servidor AcompOPMS'
      $ico = Join-Path $script:PackRoot 'icons\opms.ico'
      if (Test-Path -LiteralPath $ico) { $sc.IconLocation = "$ico,0" }
      $sc.Save()
    } else {
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $helper `
        -Name 'Servidor' `
        -TargetPath $target `
        -WorkingDirectory (Split-Path -Parent $target) `
        -Description 'Abre o Dashboard do servidor AcompOPMS' | Out-Null
    }
    foreach ($oldName in @('AcompOPMS — Servidor.lnk')) {
      $old = Join-Path $desk $oldName
      if (Test-Path -LiteralPath $old) {
        Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue
      }
    }
    return $true
  } catch { return $false }
}

function Invoke-StepDashboard {
  $ps1 = Get-AbrirDashboardPs1
  if (-not $ps1) {
    Set-StepUi 'dashboard' 'error' 'Abrir-Dashboard.ps1 nao encontrado'
    return $false
  }
  Set-StepUi 'dashboard' 'running' 'Abrindo Dashboard…'
  try {
    Start-Process -FilePath 'powershell.exe' -ArgumentList @(
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Quote-ProcessArg $ps1)
    ) -WindowStyle Minimized
  } catch {
    Set-StepUi 'dashboard' 'error' $_.Exception.Message
    return $false
  }
  $ipAccess = Get-AccessHostForWizard
  $atalhoMsg = ''
  # Sempre cria o icone diario "Servidor" (abre o Dashboard).
  if (New-DesktopShortcutServidor) {
    $atalhoMsg = ' Atalho Desktop "Servidor" (Dashboard) criado.'
  } else {
    $atalhoMsg = ' (atalho Desktop "Servidor" nao criado)'
  }
  Set-StepUi 'dashboard' 'ok' ("Dashboard aberto. Clientes: https://{0}/{1}" -f $ipAccess, $atalhoMsg)
  return $true
}

function Invoke-WizardStep([int]$Index) {
  $step = $script:WizardSteps[$Index]
  switch ($step.id) {
    'pastas' { return Invoke-StepPastas }
    'vcredist' { return Invoke-StepInstaller -Id 'vcredist' -Pattern 'vc_redist*.exe' -Nome 'Visual C++' -AlreadyOk { Test-VcRedist } }
    'wsl' { return Invoke-StepWsl }
    'docker' { return Invoke-StepInstaller -Id 'docker' -Pattern 'Docker*Installer*.exe' -Nome 'Docker Desktop' -AlreadyOk { Test-DockerApp } }
    'node' { return Invoke-StepInstaller -Id 'node' -Pattern 'node-*.msi' -Nome 'Node.js' -AlreadyOk { Test-NodeApp } }
    'npm' { return Invoke-StepNpm }
    'ip' { return Invoke-StepIp }
    'rede' { return Invoke-StepRede }
    'servidor' { return Invoke-StepServidor }
    'cert' { return Invoke-StepCert }
    'health' { return Invoke-StepHealth }
    'dashboard' { return Invoke-StepDashboard }
    default {
      Set-StepUi $step.id 'error' 'Etapa desconhecida'
      return $false
    }
  }
}

function Show-AssistenteInstalacaoServidor {
  $themeLoaded = Get-Command New-DashPanel -ErrorAction SilentlyContinue
  $formW = 860
  $formH = 720
  $totalSteps = $script:WizardSteps.Count

  $form = New-Object Windows.Forms.Form
  $form.Text = 'Instalacao do Servidor'
  $form.StartPosition = 'CenterScreen'
  $form.FormBorderStyle = 'Sizable'
  $form.MaximizeBox = $true
  $form.MinimizeBox = $true
  $form.MinimumSize = New-Object Drawing.Size(760, 620)
  $form.ClientSize = New-Object Drawing.Size($formW, $formH)
  $form.Font = New-Object Drawing.Font('Segoe UI', 9.5)
  if ($script:IconPath -and (Test-Path -LiteralPath $script:IconPath)) {
    try { $form.Icon = New-Object Drawing.Icon $script:IconPath } catch { }
  }

  # --- Topo ---
  $top = New-Object Windows.Forms.Panel
  $top.Dock = 'Top'
  $top.Height = 88
  $form.Controls.Add($top)

  $header = New-Object Windows.Forms.Label
  $header.Text = 'Instalacao do Servidor'
  $header.Font = New-Object Drawing.Font('Segoe UI', 14, [Drawing.FontStyle]::Bold)
  $header.Location = New-Object Drawing.Point(16, 12)
  $header.Size = New-Object Drawing.Size(520, 28)
  $header.Anchor = 'Top,Left,Right'
  $top.Controls.Add($header)

  $script:lblProgress = New-Object Windows.Forms.Label
  $script:lblProgress.Text = ("Etapa 0 / {0}" -f $totalSteps)
  $script:lblProgress.Location = New-Object Drawing.Point(540, 14)
  $script:lblProgress.Size = New-Object Drawing.Size(300, 24)
  $script:lblProgress.TextAlign = 'MiddleRight'
  $script:lblProgress.Anchor = 'Top,Right'
  $top.Controls.Add($script:lblProgress)

  $script:lblHint = New-Object Windows.Forms.Label
  $script:lblHint.Text = 'Maximize para ler Detalhe. Cada etapa indica o que e automatico vs o que voce precisa fazer (UAC/instalador). Fluxo: programas → rede → servidor → CA → health → Dashboard.'
  $script:lblHint.Location = New-Object Drawing.Point(16, 44)
  $script:lblHint.Size = New-Object Drawing.Size(820, 36)
  $script:lblHint.Anchor = 'Top,Left,Right'
  $script:lblHint.ForeColor = [Drawing.Color]::FromArgb(90, 100, 95)
  $top.Controls.Add($script:lblHint)

  # --- Rodape (detalhe + IP + status + % + botoes) ---
  $bottom = New-Object Windows.Forms.Panel
  $bottom.Dock = 'Bottom'
  $bottom.Height = 318
  $form.Controls.Add($bottom)

  $detailCaption = New-Object Windows.Forms.Label
  $detailCaption.Text = 'Detalhe completo (selecione a linha na tabela):'
  $detailCaption.Location = New-Object Drawing.Point(16, 6)
  $detailCaption.Size = New-Object Drawing.Size(500, 18)
  $bottom.Controls.Add($detailCaption)

  $script:txtDetailFull = New-Object Windows.Forms.TextBox
  $script:txtDetailFull.Multiline = $true
  $script:txtDetailFull.ReadOnly = $true
  $script:txtDetailFull.ScrollBars = 'Vertical'
  $script:txtDetailFull.WordWrap = $true
  $script:txtDetailFull.Location = New-Object Drawing.Point(16, 24)
  $script:txtDetailFull.Size = New-Object Drawing.Size(820, 48)
  $script:txtDetailFull.Anchor = 'Top,Left,Right'
  $script:txtDetailFull.BackColor = [Drawing.Color]::FromArgb(250, 250, 248)
  $bottom.Controls.Add($script:txtDetailFull)

  $ipLbl = New-Object Windows.Forms.Label
  $ipLbl.Text = 'IP do servidor (etapa "Escolher IP"):'
  $ipLbl.Location = New-Object Drawing.Point(16, 78)
  $ipLbl.Size = New-Object Drawing.Size(400, 18)
  $bottom.Controls.Add($ipLbl)

  $detectedLan = $null
  if (Get-Command Get-PreferredLanIPv4 -ErrorAction SilentlyContinue) {
    $detectedLan = Get-PreferredLanIPv4
  }
  if (-not $detectedLan) { $detectedLan = '(detectar na etapa)' }

  $script:rbIpFixed = New-Object Windows.Forms.RadioButton
  $script:rbIpFixed.Text = 'IP fixo (digite ao lado)'
  $script:rbIpFixed.Location = New-Object Drawing.Point(16, 98)
  $script:rbIpFixed.Size = New-Object Drawing.Size(180, 22)
  $script:rbIpFixed.Checked = $true
  $bottom.Controls.Add($script:rbIpFixed)

  $script:txtIpFixed = New-Object Windows.Forms.TextBox
  $script:txtIpFixed.Text = [string]$script:FixedServerIp
  $script:txtIpFixed.Location = New-Object Drawing.Point(200, 96)
  $script:txtIpFixed.Size = New-Object Drawing.Size(150, 24)
  $script:txtIpFixed.Font = New-Object Drawing.Font('Consolas', 10)
  $bottom.Controls.Add($script:txtIpFixed)

  $script:rbIpNetwork = New-Object Windows.Forms.RadioButton
  $script:rbIpNetwork.Text = ("IP da Rede (aleatorio/DHCP) — atual: {0}" -f $detectedLan)
  $script:rbIpNetwork.Location = New-Object Drawing.Point(360, 98)
  $script:rbIpNetwork.Size = New-Object Drawing.Size(460, 22)
  $script:rbIpNetwork.Anchor = 'Top,Left,Right'
  $script:rbIpNetwork.Checked = $false
  $bottom.Controls.Add($script:rbIpNetwork)

  $script:chkIpPersist = New-Object Windows.Forms.CheckBox
  $script:chkIpPersist.Text = 'Manter este IP ao reiniciar a maquina e o servidor (grava na placa de rede)'
  $script:chkIpPersist.Location = New-Object Drawing.Point(16, 124)
  $script:chkIpPersist.Size = New-Object Drawing.Size(640, 22)
  $script:chkIpPersist.Checked = $false
  $bottom.Controls.Add($script:chkIpPersist)

  $script:lblIpPreview = New-Object Windows.Forms.Label
  $script:lblIpPreview.Text = ("URL: https://{0}/" -f $script:FixedServerIp)
  $script:lblIpPreview.Location = New-Object Drawing.Point(660, 124)
  $script:lblIpPreview.Size = New-Object Drawing.Size(180, 22)
  $script:lblIpPreview.Anchor = 'Top,Right'
  $script:lblIpPreview.ForeColor = [Drawing.Color]::FromArgb(40, 90, 70)
  $bottom.Controls.Add($script:lblIpPreview)

  $updateIpUi = {
    $fixedOn = [bool]$script:rbIpFixed.Checked
    $script:txtIpFixed.Enabled = $fixedOn
    $script:chkIpPersist.Enabled = $fixedOn
    if (-not $fixedOn) { $script:chkIpPersist.Checked = $false }
    if ($fixedOn) {
      $t = ([string]$script:txtIpFixed.Text).Trim()
      if (-not $t) { $t = $script:FixedServerIp }
      $script:lblIpPreview.Text = ("URL: https://{0}/" -f $t)
    } else {
      $d = if (Get-Command Get-PreferredLanIPv4 -ErrorAction SilentlyContinue) { Get-PreferredLanIPv4 } else { $null }
      if (-not $d) { $d = '…' }
      $script:lblIpPreview.Text = ("URL: https://{0}/" -f $d)
    }
  }
  $script:rbIpFixed.Add_CheckedChanged({ & $updateIpUi })
  $script:rbIpNetwork.Add_CheckedChanged({ & $updateIpUi })
  $script:txtIpFixed.Add_TextChanged({ & $updateIpUi })
  & $updateIpUi

  $script:txtAliasWizard = $null

  $script:lblStatus = New-Object Windows.Forms.Label
  $script:lblStatus.Text = 'Pronto. Na etapa de IP: digite o IP fixo ou use IP da Rede; marque manter no reboot so se quiser gravar na placa.'
  $script:lblStatus.Location = New-Object Drawing.Point(16, 150)
  $script:lblStatus.Size = New-Object Drawing.Size(820, 36)
  $script:lblStatus.Anchor = 'Top,Left,Right'
  $script:lblStatus.ForeColor = [Drawing.Color]::FromArgb(60, 70, 65)
  $bottom.Controls.Add($script:lblStatus)

  $script:lblPct = New-Object Windows.Forms.Label
  $script:lblPct.Text = '0%'
  $script:lblPct.Location = New-Object Drawing.Point(16, 190)
  $script:lblPct.Size = New-Object Drawing.Size(72, 22)
  $script:lblPct.TextAlign = 'MiddleLeft'
  $script:lblPct.Font = New-Object Drawing.Font('Segoe UI', 10, [Drawing.FontStyle]::Bold)
  $bottom.Controls.Add($script:lblPct)

  $script:barProgress = New-Object Windows.Forms.ProgressBar
  $script:barProgress.Location = New-Object Drawing.Point(92, 190)
  $script:barProgress.Size = New-Object Drawing.Size(744, 22)
  $script:barProgress.Anchor = 'Top,Left,Right'
  $script:barProgress.Minimum = 0
  $script:barProgress.Maximum = 100
  $script:barProgress.Value = 0
  $script:barProgress.Style = 'Continuous'
  $bottom.Controls.Add($script:barProgress)

  $btnRetry = New-Object Windows.Forms.Button
  $btnRetry.Text = 'Tentar de novo'
  $btnRetry.Location = New-Object Drawing.Point(360, 224)
  $btnRetry.Size = New-Object Drawing.Size(140, 36)
  $btnRetry.Anchor = 'Top,Right'
  $btnRetry.Enabled = $false
  $bottom.Controls.Add($btnRetry)

  $btnStart = New-Object Windows.Forms.Button
  $btnStart.Text = 'Continuar'
  $btnStart.Location = New-Object Drawing.Point(510, 224)
  $btnStart.Size = New-Object Drawing.Size(160, 36)
  $btnStart.Anchor = 'Top,Right'
  $bottom.Controls.Add($btnStart)

  $btnClose = New-Object Windows.Forms.Button
  $btnClose.Text = 'Fechar'
  $btnClose.Location = New-Object Drawing.Point(680, 224)
  $btnClose.Size = New-Object Drawing.Size(156, 36)
  $btnClose.Anchor = 'Top,Right'
  $btnClose.Add_Click({ $form.Close() })
  $bottom.Controls.Add($btnClose)

  # --- Tabela (preenche o restante; maximizar amplia Detalhe) ---
  $list = New-Object Windows.Forms.ListView
  $list.View = 'Details'
  $list.FullRowSelect = $true
  $list.GridLines = $true
  $list.HideSelection = $false
  $list.Dock = 'Fill'
  $list.Columns.Add('Etapa', 70) | Out-Null
  $list.Columns.Add('Descricao', 260) | Out-Null
  $list.Columns.Add('Status', 100) | Out-Null
  $list.Columns.Add('Detalhe', 400) | Out-Null
  # Ordem de Dock: Fill primeiro; Top/Bottom ja adicionados ficam nas bordas
  $form.Controls.Add($list)
  $form.Controls.SetChildIndex($list, 0)

  $tip = New-Object Windows.Forms.ToolTip
  $tip.AutoPopDelay = 20000
  $tip.InitialDelay = 400
  $tip.ReshowDelay = 200
  $tip.ShowAlways = $true

  $i = 1
  foreach ($s in $script:WizardSteps) {
    $item = New-Object Windows.Forms.ListViewItem ("{0}/{1}" -f $i, $totalSteps)
    [void]$item.SubItems.Add($s.title)
    [void]$item.SubItems.Add('Pendente')
    $hint0 = if ($s.hint) { [string]$s.hint } else { '' }
    [void]$item.SubItems.Add($hint0)
    $item.Tag = $s.id
    [void]$list.Items.Add($item)
    $i++
  }

  function Update-DetailPane {
    $idx = -1
    if ($list.SelectedIndices.Count -gt 0) {
      $idx = [int]$list.SelectedIndices[0]
    } elseif ($script:WizardIndex -ge 0 -and $script:WizardIndex -lt $script:WizardSteps.Count) {
      $idx = $script:WizardIndex
    }
    if ($idx -lt 0) {
      $script:txtDetailFull.Text = ''
      return
    }
    $id = $script:WizardSteps[$idx].id
    $st = $script:StepState[$id]
    $title = $script:WizardSteps[$idx].title
    $hint = [string]$script:WizardSteps[$idx].hint
    $detail = [string]$st.detail
    if ([string]::IsNullOrWhiteSpace($detail)) {
      if ($hint) {
        $script:txtDetailFull.Text = ("{0}`r`n{1}" -f $title, $hint)
      } else {
        $script:txtDetailFull.Text = ("{0}`r`n(sem detalhe)" -f $title)
      }
    } else {
      $script:txtDetailFull.Text = ("{0}`r`n{1}" -f $title, $detail)
    }
  }

  function Update-PercentBar {
    $done = 0
    $running = $false
    foreach ($s in $script:WizardSteps) {
      $st = $script:StepState[$s.id].status
      if ($st -eq 'ok' -or $st -eq 'skip' -or $st -eq 'error') { $done++ }
      elseif ($st -eq 'running') { $running = $true }
    }
    $frac = [double]$done
    if ($running) { $frac += 0.5 }
    if ($done -ge $totalSteps) { $frac = [double]$totalSteps }
    $pct = [int][Math]::Round(100.0 * $frac / [Math]::Max(1, $totalSteps))
    if ($pct -lt 0) { $pct = 0 }
    if ($pct -gt 100) { $pct = 100 }
    $script:barProgress.Value = $pct
    $cur = [Math]::Min($script:WizardIndex + 1, $totalSteps)
    if ($done -ge $totalSteps) {
      $script:lblPct.Text = '100%'
      $script:lblProgress.Text = ("Concluido {0}/{1}" -f $totalSteps, $totalSteps)
    } else {
      $script:lblPct.Text = ("{0}%" -f $pct)
      $script:lblProgress.Text = ("Etapa {0}/{1}  ·  {2}%" -f $cur, $totalSteps, $pct)
    }
  }

  function Fit-DetailColumn {
    $fixed = 70 + 260 + 100 + 40
    $w = $list.ClientSize.Width - $fixed
    if ($w -lt 180) { $w = 180 }
    $list.Columns[3].Width = $w
  }

  $script:RefreshSteps = {
    for ($idx = 0; $idx -lt $script:WizardSteps.Count; $idx++) {
      $id = $script:WizardSteps[$idx].id
      $st = $script:StepState[$id]
      $item = $list.Items[$idx]
      $label = switch ($st.status) {
        'pending' { 'Pendente' }
        'running' { 'Em andamento' }
        'ok' { 'OK' }
        'skip' { 'Ja ok' }
        'error' { 'Erro' }
        default { $st.status }
      }
      $item.SubItems[2].Text = $label
      $detailTxt = [string]$st.detail
      if ([string]::IsNullOrWhiteSpace($detailTxt) -and $script:WizardSteps[$idx].hint) {
        $detailTxt = [string]$script:WizardSteps[$idx].hint
      }
      $item.SubItems[3].Text = $detailTxt
      if ($st.status -eq 'error') {
        $item.BackColor = [Drawing.Color]::FromArgb(255, 235, 235)
      } elseif ($st.status -eq 'running') {
        $item.BackColor = [Drawing.Color]::FromArgb(235, 245, 255)
      } elseif ($st.status -eq 'ok' -or $st.status -eq 'skip') {
        $item.BackColor = [Drawing.Color]::FromArgb(235, 250, 240)
      } else {
        $item.BackColor = [Drawing.Color]::White
      }
    }
    Update-PercentBar
    # Destaca a etapa atual e atualiza o painel de detalhe
    if ($script:WizardIndex -ge 0 -and $script:WizardIndex -lt $list.Items.Count) {
      if ($list.SelectedIndices.Count -eq 0 -or $list.SelectedIndices[0] -ne $script:WizardIndex) {
        $list.Items[$script:WizardIndex].Selected = $true
        $list.EnsureVisible($script:WizardIndex)
      }
    }
    Update-DetailPane
    [Windows.Forms.Application]::DoEvents()
  }

  $list.Add_SelectedIndexChanged({ Update-DetailPane })
  $list.Add_DoubleClick({
      if ($list.SelectedIndices.Count -lt 1) { return }
      $idx = [int]$list.SelectedIndices[0]
      $id = $script:WizardSteps[$idx].id
      $detail = [string]$script:StepState[$id].detail
      if ([string]::IsNullOrWhiteSpace($detail)) { $detail = '(sem detalhe)' }
      [Windows.Forms.MessageBox]::Show(
        $detail,
        ("Detalhe — {0}" -f $script:WizardSteps[$idx].title),
        [Windows.Forms.MessageBoxButtons]::OK,
        [Windows.Forms.MessageBoxIcon]::Information
      ) | Out-Null
    })
  $form.Add_Resize({ Fit-DetailColumn })
  $form.Add_Shown({ Fit-DetailColumn; Update-PercentBar })

  function Set-IpChoicesEnabled([bool]$On) {
    if ($script:rbIpFixed) { $script:rbIpFixed.Enabled = $On }
    if ($script:rbIpNetwork) { $script:rbIpNetwork.Enabled = $On }
    if ($script:txtIpFixed) { $script:txtIpFixed.Enabled = ($On -and $script:rbIpFixed.Checked) }
    if ($script:chkIpPersist) { $script:chkIpPersist.Enabled = ($On -and $script:rbIpFixed.Checked) }
  }

  function Update-Buttons([string]$Mode) {
    # Mode: idle | busy | error | done
    switch ($Mode) {
      'busy' {
        $btnStart.Enabled = $false
        $btnRetry.Enabled = $false
        Set-IpChoicesEnabled $false
        $btnStart.Text = 'Continuar'
      }
      'error' {
        # Continuar fica ativo para pular a etapa com erro e seguir o maximo possivel
        $btnStart.Enabled = $true
        $btnRetry.Enabled = $true
        Set-IpChoicesEnabled ($script:WizardSteps[$script:WizardIndex].id -eq 'ip')
        if ($script:WizardIndex -lt ($script:WizardSteps.Count - 1)) {
          $btnStart.Text = 'Continuar mesmo assim'
        } else {
          $btnStart.Text = 'Finalizar mesmo assim'
        }
      }
      'done' {
        $btnRetry.Enabled = $false
        Set-IpChoicesEnabled $false
        # Concluir so habilita com health-check app + HTTPS OK
        $btnStart.Enabled = [bool]$script:HealthOk
        $btnStart.Text = 'Concluir'
      }
      default {
        $btnStart.Enabled = $true
        $btnRetry.Enabled = $false
        Set-IpChoicesEnabled $true
        $btnStart.Text = 'Continuar'
      }
    }
  }

  function Complete-WizardUi {
    $ipDone = Get-AccessHostForWizard
    $nErr = @($script:WizardSteps | Where-Object { $script:StepState[$_.id].status -eq 'error' }).Count
    if ($script:HealthOk -and $nErr -eq 0) {
      $extra = ''
      $extra = ' Use o icone Desktop "Servidor" para abrir o Dashboard.'
      $script:lblStatus.Text = ("Pronto. Dashboard aberto. Clientes: https://{0}/{1}" -f $ipDone, $extra)
      $script:lblStatus.ForeColor = [Drawing.Color]::DarkGreen
    } elseif ($nErr -gt 0) {
      $script:lblStatus.Text = ("Fluxo encerrado com {0} etapa(s) com erro. Veja a linha em vermelho. Acesso tentado: https://{1}/" -f $nErr, $ipDone)
      $script:lblStatus.ForeColor = [Drawing.Color]::DarkOrange
    } else {
      $script:lblStatus.Text = ("Etapas ok, mas health HTTPS incompleto. Confira gateway e tente de novo. https://{0}/" -f $ipDone)
      $script:lblStatus.ForeColor = [Drawing.Color]::DarkOrange
    }
    & $script:RefreshSteps
    Update-PercentBar
    Update-Buttons 'done'
    if ($script:HealthOk -and $nErr -eq 0) {
      # Fecha o assistente ao concluir (nao volta ao hub Servidor/Cliente).
      [Windows.Forms.Application]::DoEvents()
      Start-Sleep -Milliseconds 900
      $form.Close()
    }
  }

  function Start-WizardFromCurrent {
    if ($script:WizardBusy) { return }
    $script:WizardBusy = $true
    Update-Buttons 'busy'
    try {
      while ($script:WizardIndex -lt $script:WizardSteps.Count) {
        $step = $script:WizardSteps[$script:WizardIndex]
        $script:lblStatus.Text = ("Executando {0}/{1}: {2}" -f ($script:WizardIndex + 1), $script:WizardSteps.Count, $step.title)
        $script:lblStatus.ForeColor = [Drawing.Color]::FromArgb(60, 70, 65)
        & $script:RefreshSteps
        $ok = Invoke-WizardStep -Index $script:WizardIndex
        & $script:RefreshSteps
        if (-not $ok) {
          $script:lblStatus.Text = ("Erro na etapa {0}/{1}. Use Tentar de novo ou Continuar mesmo assim para pular e seguir." -f ($script:WizardIndex + 1), $script:WizardSteps.Count)
          $script:lblStatus.ForeColor = [Drawing.Color]::DarkRed
          Update-Buttons 'error'
          return
        }
        $script:WizardIndex++
      }
      Complete-WizardUi
    } finally {
      $script:WizardBusy = $false
    }
  }

  $btnStart.Add_Click({
      if ($script:WizardBusy) { return }
      if ($btnStart.Text -eq 'Concluir') {
        $form.Close()
        return
      }
      # Apos erro: Continuar avanca sem reexecutar a etapa falha
      if ($script:WizardIndex -lt $script:WizardSteps.Count) {
        $curId = $script:WizardSteps[$script:WizardIndex].id
        if ($script:StepState[$curId].status -eq 'error') {
          $detail = [string]$script:StepState[$curId].detail
          if ($detail -and $detail -notmatch '(?i)pulad') {
            Set-StepUi $curId 'error' ("(pulada) {0}" -f $detail)
          }
          $script:WizardIndex++
          & $script:RefreshSteps
          if ($script:WizardIndex -ge $script:WizardSteps.Count) {
            Complete-WizardUi
            return
          }
        }
      }
      Start-WizardFromCurrent
    })
  $btnRetry.Add_Click({
      if ($script:WizardBusy) { return }
      $id = $script:WizardSteps[$script:WizardIndex].id
      Set-StepUi $id 'pending' ''
      Start-WizardFromCurrent
    })

  & $script:RefreshSteps
  [void]$form.ShowDialog()
}

try {
  Show-AssistenteInstalacaoServidor
} catch {
  $msg = $_.Exception.Message
  try {
    [Windows.Forms.MessageBox]::Show(
      ("Falha ao abrir o assistente:`n`n{0}" -f $msg),
      'Instalacao do Servidor',
      [Windows.Forms.MessageBoxButtons]::OK,
      [Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
  } catch {
    Write-Host ("ERRO: {0}" -f $msg)
    Read-Host 'Pressione Enter para fechar'
  }
  exit 1
}
