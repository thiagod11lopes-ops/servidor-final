# Atualiza IP/hostname no Supabase + server-config.js (sem rebuild).
# Uso: .\Aplicar-Host.ps1
#      .\Aplicar-Host.ps1 -HostAddress 192.168.0.50
#      .\Aplicar-Host.ps1 -Alias sistema.acompomps.rede

param(
  [string]$HostAddress = '',
  [string]$Alias = ''
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"

function Normalize-ServerAlias([string]$Raw) {
  $a = [string]$Raw
  $a = $a.Trim()
  $a = $a -replace '^\s*https?://', ''
  $a = $a.Split('/')[0]
  $a = $a.Split(':')[0]
  $a = $a.Trim().ToLowerInvariant().TrimEnd('.')
  if (-not $a) { $a = 'sistema.acompomps.rede' }
  return $a
}

$cfgPath = Join-Path (Get-ServidorRoot) 'config.env'
$cfg = Import-ServidorConfig

# IP fixo escolhido no assistente (IP_MODE=fixed) nao pode ser sobrescrito pelo IP "detectado"
if (-not $HostAddress) {
  $mode = ([string]$cfg.IP_MODE).Trim().ToLowerInvariant()
  $configured = ([string]$cfg.SERVER_HOST).Trim()
  $persist = ([string]$cfg.IP_PERSIST).Trim()
  if (($mode -eq 'fixed' -or $persist -eq '1') -and $configured -match '^\d{1,3}(\.\d{1,3}){3}$') {
    $HostAddress = $configured
    Write-Host "Mantendo IP fixo do config: $HostAddress (IP_MODE=$mode)"
  } else {
    $detected = Get-PreferredLanIPv4
    if ($detected) {
      $HostAddress = $detected
    } elseif ($configured -match '^\d{1,3}(\.\d{1,3}){3}$') {
      $HostAddress = $configured
    }
  }
}

if ($HostAddress) {
  $cfg.SERVER_HOST = $HostAddress
  Set-EnvKey $cfgPath 'SERVER_HOST' $HostAddress
}

if ($Alias) {
  $Alias = Normalize-ServerAlias $Alias
  Set-EnvKey $cfgPath 'SERVER_ALIAS' $Alias
  $cfg.SERVER_ALIAS = $Alias
}

$cfg = Import-ServidorConfig
$dockerDir = $cfg.SUPABASE_DOCKER_DIR
$frontendDir = $cfg.FRONTEND_DIR
$ip = $cfg.SERVER_HOST
$alias = Normalize-ServerAlias ([string]$cfg.SERVER_ALIAS)
Set-EnvKey $cfgPath 'SERVER_ALIAS' $alias

# URL publica = HTTPS no IP (gateway :443) — evita mixed content no navegador.
# HTTP :80 permanece nas redirect URLs. Sem :5173 / :8000.
$publicHost = $ip
$httpUrl = "http://${publicHost}"
$httpsUrl = "https://${publicHost}"
$publicUrl = $httpsUrl
$appPort = $cfg.APP_PORT
$anon = Get-AnonKeyFromSupabase $dockerDir

Write-Host "IP LAN: $ip"
Write-Host "URL publica (IP): $publicUrl"
Write-Host "HTTP (alternativo): $httpUrl"
if ($alias) { Write-Host "Alias legado (nao usado na barra): $alias" }

$supabaseEnv = Join-Path $dockerDir '.env'
Set-EnvKey $supabaseEnv 'SUPABASE_PUBLIC_URL' $publicUrl
Set-EnvKey $supabaseEnv 'API_EXTERNAL_URL' "$publicUrl/auth/v1"
Set-EnvKey $supabaseEnv 'SITE_URL' $publicUrl
Set-EnvKey $supabaseEnv 'ADDITIONAL_REDIRECT_URLS' (
  "$httpUrl,$httpUrl/redefinir-senha,$httpUrl/login," +
  "$httpsUrl,$httpsUrl/redefinir-senha,$httpsUrl/login," +
  "http://${ip},http://${ip}/redefinir-senha,http://${ip}/login," +
  "https://${ip},https://${ip}/redefinir-senha,https://${ip}/login," +
  "http://${ip}:${appPort},http://${ip}:${appPort}/redefinir-senha," +
  "http://localhost:${appPort},http://127.0.0.1:${appPort},http://127.0.0.1:${appPort}/login," +
  "https://127.0.0.1,https://127.0.0.1/login,https://127.0.0.1/redefinir-senha," +
  "http://127.0.0.1,http://127.0.0.1/login,http://127.0.0.1/redefinir-senha"
)

$feEnv = Join-Path $frontendDir '.env'
if (Test-Path $feEnv) {
  Set-EnvKey $feEnv 'VITE_DATA_SOURCE' 'supabase'
  Set-EnvKey $feEnv 'VITE_SUPABASE_URL' $publicUrl
  Set-EnvKey $feEnv 'VITE_SUPABASE_ANON_KEY' $anon
}

$gestorEmailCfg = ''
$gestorCodigoCfg = ''
$gestorNomeCfg = ''
try {
  . "$PSScriptRoot\Gestor-Config.ps1"
  $gestorEmailCfg = [string](Get-GestorConfig).gestorEmail
} catch { }
try {
  . "$PSScriptRoot\Usuarios-Hnmd.ps1"
  $hnmd = Get-UsuariosHnmdLists
  $gestorCodigoCfg = [string]$hnmd.gestorCodigo
  $gestorNomeCfg = [string]$hnmd.gestorNome
  if (-not $gestorEmailCfg -and $gestorCodigoCfg) {
    $gestorEmailCfg = Get-HnmdAuthEmail $gestorCodigoCfg
  }
} catch { }

$js = @(
  '/* Gerado por Aplicar-Host.ps1 - nao editar a mao */'
  'window.__ACOMP_SERVER__ = {'
  "  dataSource: 'supabase',"
  "  supabaseUrl: '$publicUrl',"
  "  supabaseAnonKey: '$anon',"
  "  serverAlias: '$ip',"
  "  serverIp: '$ip',"
  "  publicUrl: '$publicUrl',"
  "  gestorEmail: '$gestorEmailCfg',"
  "  gestorCodigo: '$gestorCodigoCfg',"
  "  gestorNome: '$gestorNomeCfg',"
  '};'
) -join [Environment]::NewLine

$jsPath = Join-Path $frontendDir 'public\server-config.js'
Set-Content -Path $jsPath -Value $js -Encoding UTF8
Write-Host "Atualizado: $jsPath"

$distJs = Join-Path $frontendDir 'dist\server-config.js'
if (Test-Path (Join-Path $frontendDir 'dist')) {
  Set-Content -Path $distJs -Value $js -Encoding UTF8
}

$clienteDir = Join-Path (Get-ServidorRoot) 'cliente'
New-Item -ItemType Directory -Force -Path $clienteDir | Out-Null
@(
  "ALIAS=$ip"
  "IP=$ip"
  "APP_PORT=80"
  "PUBLIC_URL=https://$ip"
) | Set-Content -Path (Join-Path $clienteDir 'hosts-map.env') -Encoding ASCII

# hosts local (esta maquina) — necessario para https://alias resolver neste PC
$hostsResult = Set-AcompOmpsHostsAlias -Ip $ip -Alias $alias -AllowElevate:$false
if (-not $hostsResult.ok) {
  Write-Host "Aviso hosts local: $($hostsResult.error)"
  Write-Host 'Sem Admin o Dashboard marca Gateway/Auth offline no nome novo. Rode Liberar-Firewall.cmd (Admin) ou aceite o UAC na alteracao de endereco.'
  $script:AcompOmpsHostsApplyOk = $false
  $script:AcompOmpsHostsApplyError = [string]$hostsResult.error
} else {
  $script:AcompOmpsHostsApplyOk = $true
  $script:AcompOmpsHostsApplyError = ''
}

Write-Host ''
Write-Host 'Nos outros PCs: Instalar-Certificado-Confianca.cmd (Admin, uma vez), depois digite EXATAMENTE:'
Write-Host "  $alias"
