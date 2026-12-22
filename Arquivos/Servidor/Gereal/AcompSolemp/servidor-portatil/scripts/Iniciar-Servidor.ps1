# Sobe Supabase (Docker) + frontend na rede.
# Uso: .\Iniciar-Servidor.ps1
#      .\Iniciar-Servidor.ps1 -Build   # gera dist e serve com nginx (modo producao)

param(
  [switch]$Build
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"

$cfg = Import-ServidorConfig
Assert-DockerRunning

$applyHost = ([string]$cfg.SERVER_HOST).Trim()
Write-Host "==> Aplicando host $applyHost..."
if ($applyHost -match '^\d{1,3}(\.\d{1,3}){3}$') {
  & "$PSScriptRoot\Aplicar-Host.ps1" -HostAddress $applyHost
} else {
  & "$PSScriptRoot\Aplicar-Host.ps1"
}

$dockerDir = $cfg.SUPABASE_DOCKER_DIR
$frontendDir = $cfg.FRONTEND_DIR

Write-Host "==> Parando stacks antigos do Supabase CLI (se estiverem rodando)..."
$oldCli = docker ps --format "{{.Names}}" |
  Where-Object { $_ -match 'supabase_.*_(sm|workspace)$' -or $_ -like 'supabase_*_workspace' }
if ($oldCli) {
  $oldCli | ForEach-Object {
    Write-Host "  stop $_"
    docker stop $_ 2>$null | Out-Null
  }
} else {
  Write-Host "  nenhum stack antigo em execucao."
}

Write-Host "==> Subindo Supabase..."
Push-Location $dockerDir
try {
  $ok = $false
  for ($i = 1; $i -le 3; $i++) {
    Write-Host "  tentativa $i/3..."
    docker compose up -d
    if ($LASTEXITCODE -eq 0) { $ok = $true; break }
    Start-Sleep -Seconds 8
  }
  if (-not $ok) {
    # As vezes o compose marca falha no studio/envoy, mas a API ja responde.
    $anon = Get-AnonKeyFromSupabase $dockerDir
    $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 12 `
      "http://127.0.0.1:$($cfg.SUPABASE_PORT)/auth/v1/health" -H "apikey: $anon"
    if ($code -ne '200') {
      throw "docker compose up falhou e Auth nao respondeu (HTTP $code). Abra o Docker Desktop e tente de novo."
    }
    Write-Host "Aviso: compose reportou erro, mas Auth esta OK - seguindo."
  }
} finally {
  Pop-Location
}

Write-Host "==> Aguardando Auth..."
$anon = Get-AnonKeyFromSupabase $dockerDir
$ready = $false
for ($i = 1; $i -le 20; $i++) {
  $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 8 `
    "http://127.0.0.1:$($cfg.SUPABASE_PORT)/auth/v1/health" -H "apikey: $anon"
  if ($code -eq '200') { $ready = $true; break }
  Start-Sleep -Seconds 3
}
if (-not $ready) {
  Write-Host "Aviso: Auth ainda nao respondeu a tempo. O app pode falhar ate o Docker terminar de subir."
}

Write-Host "==> Garantindo schema AcompOPMS / planilhas_livres..."
try {
  . "$PSScriptRoot\Gestor-Config.ps1"
  Ensure-AcompCoreSchema
  Ensure-HnmdMemberProfileSchema
  Ensure-PlanilhasLivresSchema
  Ensure-RestantesSchema
  Ensure-AppStateScopedWriteSchema
  Ensure-WipeTenantDataSchema
} catch {
  Write-Host ("Aviso: schema AcompOPMS nao aplicado: {0}" -f $_.Exception.Message)
}
try {
  . "$PSScriptRoot\Usuarios-Hnmd.ps1"
  # Espera Auth admin estabilizar antes de sincronizar contas HNMD.
  for ($w = 1; $w -le 10; $w++) {
    if (Test-AuthAdminReady) { break }
    Start-Sleep -Seconds 2
  }
  $sync = Ensure-UsuariosHnmdAuthAccounts
  if ($sync -and -not $sync.skipped -and [int]$sync.count -gt 0) {
    $restoredN = @($sync.restored).Count
    $tokenN = @($sync.repaired).Count
    if ($restoredN -gt 0) {
      Write-Host ("Auth HNMD: {0} conta(s) recriada(s) com a senha salva neste servidor." -f $restoredN)
    }
    if ($tokenN -gt 0) {
      Write-Host ("Auth HNMD: {0} conta(s) sem senha salva — use Primeiro acesso com o token do Dashboard." -f $tokenN)
    }
  }
} catch {
  Write-Host ("Aviso: sincronizacao Auth HNMD nao aplicada: {0}" -f $_.Exception.Message)
}

# Firewall (melhor esforco; pode exigir admin)
try {
  $rules = @(
    @{ Name = "AcompOPMS App $($cfg.APP_PORT)"; Port = $cfg.APP_PORT },
    @{ Name = "AcompOPMS Supabase $($cfg.SUPABASE_PORT)"; Port = $cfg.SUPABASE_PORT }
  )
  foreach ($r in $rules) {
    $exists = netsh advfirewall firewall show rule name="$($r.Name)" 2>$null
    if (-not ($exists -match $r.Name)) {
      netsh advfirewall firewall add rule name="$($r.Name)" dir=in action=allow protocol=TCP localport=$($r.Port) | Out-Null
    }
  }
} catch {
  Write-Host "Aviso: nao foi possivel criar regra de firewall (rode PowerShell como Admin se o outro PC nao conectar)."
}

if ($Build) {
  Write-Host "==> Build do frontend..."
  Push-Location $frontendDir
  try {
    if (-not (Test-Path 'node_modules')) { npm install }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build falhou" }
  } finally {
    Pop-Location
  }

  # reaplicar server-config no dist
  & "$PSScriptRoot\Aplicar-Host.ps1"

  Write-Host "==> Subindo nginx (porta $($cfg.APP_PORT))..."
  $compose = Join-Path (Get-ServidorRoot) 'docker-compose.frontend.yml'
  $env:ACOMP_FRONTEND_DIR = $frontendDir
  $env:ACOMP_APP_PORT = $cfg.APP_PORT
  docker compose -f $compose up -d
  if ($LASTEXITCODE -ne 0) { throw "frontend compose falhou" }
} else {
  Write-Host "==> Subindo Vite (dev) na porta $($cfg.APP_PORT)..."
  & "$PSScriptRoot\Start-Vite.ps1" -Port ([int]$cfg.APP_PORT)
}

Write-Host "==> Subindo API local de export CSV (9788)..."
try {
  $exportApi = Join-Path $PSScriptRoot 'Local-Export-Api.ps1'
  $exportOut = Join-Path (Get-ServidorRoot) 'logs\local-export-api.out.log'
  $exportErr = Join-Path (Get-ServidorRoot) 'logs\local-export-api.err.log'
  $qExport = if ($exportApi -match '[\s"]') { '"' + ($exportApi.Replace('"', '\"')) + '"' } else { $exportApi }
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', $qExport
  ) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden `
    -RedirectStandardOutput $exportOut -RedirectStandardError $exportErr | Out-Null
} catch {
  Write-Host ('Aviso: API de export CSV nao iniciou - ' + $_.Exception.Message)
}

Write-Host "==> Subindo gateway HTTPS (:443)..."
try {
  & "$PSScriptRoot\Iniciar-Gateway.ps1"
} catch {
  Write-Host ("Aviso: gateway HTTPS nao subiu: {0}" -f $_.Exception.Message)
  Write-Host '  Rode Iniciar-Gateway.ps1 ou Liberar-Firewall.cmd se https://IP/ nao abrir.'
}

Write-Host ''
Write-Host 'Servidor pronto.'
Write-Host ('  Neste PC:     http://localhost:' + $cfg.APP_PORT)
Write-Host ('  Na rede:      https://' + $cfg.SERVER_HOST + '/')
Write-Host ('  Alternativa:  http://' + $cfg.SERVER_HOST + ':' + $cfg.APP_PORT)
Write-Host ('  Studio:       http://' + $cfg.SERVER_HOST + ':' + $cfg.SUPABASE_PORT)
Write-Host ('  Studio login: ' + $cfg.DASHBOARD_USER + ' / (senha em config.env)')
