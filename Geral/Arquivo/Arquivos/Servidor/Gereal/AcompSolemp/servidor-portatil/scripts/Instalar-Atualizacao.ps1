# Instala o pacote extraido do executavel de atualizacao no Servidor-final.
# Grava somente arquivos do programa. Nao mexe em banco de dados, certificados,
# config.env nem cadastros.
#
# Uso:
#   .\Instalar-Atualizacao.ps1 -Pacote <pasta-extraida> -Raiz <Servidor-final>

param(
  [Parameter(Mandatory = $true)][string]$Pacote,
  [Parameter(Mandatory = $true)][string]$Raiz,
  [string]$Arquivo = '',
  [switch]$Quiet,
  [switch]$SemSql,
  [switch]$SemBuild,
  [switch]$SemReinicio,
  [switch]$SemReinicioDashboard
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Atualizacao-Registro.ps1"
. "$PSScriptRoot\Atualizacao-Programa.ps1"

function Write-AtualizacaoPasso([string]$Texto) {
  Write-Host $Texto
}

function Get-AtualizacaoCaminhoSeguro([string]$RaizFinal, [string]$Rel) {
  $norm = ([string]$Rel -replace '/', '\').Trim()
  if (-not $norm) { throw 'O pacote traz um caminho vazio.' }
  if ($norm -match '^[a-zA-Z]:' -or $norm.StartsWith('\') -or $norm.Contains('..')) {
    throw ("Caminho invalido no pacote: {0}" -f $Rel)
  }
  if (Test-AtualizacaoArquivoIgnorado $norm) {
    throw ("O pacote tenta gravar um arquivo protegido: {0}" -f $norm)
  }
  $destino = [System.IO.Path]::GetFullPath((Join-Path $RaizFinal $norm))
  $raizFull = [System.IO.Path]::GetFullPath($RaizFinal).TrimEnd('\') + '\'
  if (-not $destino.StartsWith($raizFull, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw ("Caminho fora do servidor: {0}" -f $Rel)
  }
  return $destino
}

function Test-AtualizacaoSqlAplicavel([string]$Rel) {
  $norm = ($Rel -replace '/', '\')
  if ($norm -notmatch '\.sql$') { return $false }
  $nome = Split-Path -Leaf $norm
  if ($nome -match '(?i)wipe|zerar') { return $false }
  if ($norm -match '\\supabase\\') { return $true }
  if ($norm -match '\\servidor-portatil\\sql\\') { return $true }
  return $false
}

function Invoke-AtualizacaoSqlArquivo([string]$Caminho) {
  $name = 'supabase-db'
  docker inspect $name 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) {
    throw 'Container supabase-db nao esta em execucao. Inicie o servidor antes de instalar a atualizacao.'
  }

  $id = [guid]::NewGuid().ToString('N')
  $tmpSql = Join-Path $env:TEMP "acomp-atualizacao-$id.sql"
  $tmpOut = Join-Path $env:TEMP "acomp-atualizacao-$id.out"
  $tmpErr = Join-Path $env:TEMP "acomp-atualizacao-$id.err"
  $remoteSql = "/tmp/acomp-atualizacao-$id.sql"
  $utf8 = New-Object System.Text.UTF8Encoding $false
  try {
    $sql = [System.IO.File]::ReadAllText($Caminho, $utf8)
    [System.IO.File]::WriteAllText($tmpSql, $sql.Trim() + "`n", $utf8)
    docker cp $tmpSql "${name}:$remoteSql" 1>$null
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao copiar SQL para o container supabase-db.' }

    $p = Start-Process -FilePath 'docker' -ArgumentList @(
      'exec', '-e', 'PGCLIENTENCODING=UTF8', $name,
      'psql', '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-f', $remoteSql
    ) -RedirectStandardOutput $tmpOut -RedirectStandardError $tmpErr -Wait -PassThru -NoNewWindow

    docker exec $name rm -f $remoteSql 1>$null 2>$null
    if ($p.ExitCode -ne 0) {
      $errTxt = ''
      if (Test-Path -LiteralPath $tmpErr) { $errTxt = [System.IO.File]::ReadAllText($tmpErr, $utf8) }
      throw ("Falha ao aplicar {0}: {1}" -f (Split-Path -Leaf $Caminho), $errTxt.Trim())
    }
  } finally {
    Remove-Item -LiteralPath $tmpSql, $tmpOut, $tmpErr -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-AtualizacaoSqlTexto([string]$Sql) {
  $tmp = Join-Path $env:TEMP ('acomp-atualizacao-texto-' + [guid]::NewGuid().ToString('N') + '.sql')
  $utf8 = New-Object System.Text.UTF8Encoding $false
  try {
    [System.IO.File]::WriteAllText($tmp, $Sql, $utf8)
    Invoke-AtualizacaoSqlArquivo $tmp
  } finally {
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  }
}

function Test-AtualizacaoProcesso([string]$Padrao) {
  $hit = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -match $Padrao) } |
    Select-Object -First 1
  return [bool]$hit
}

function Restart-AtualizacaoDashboard([string]$Scripts) {
  if (-not (Test-AtualizacaoProcesso 'Abrir-Dashboard\.ps1')) { return }
  $dash = Join-Path $Scripts 'Abrir-Dashboard.ps1'
  if (-not (Test-Path -LiteralPath $dash)) { return }
  Write-AtualizacaoPasso 'Reiniciando o Dashboard...'
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $dash, '-NoBrowser'
  ) -WorkingDirectory $Scripts -WindowStyle Hidden | Out-Null
}

function Restart-AtualizacaoGateway([string]$Portatil) {
  $compose = Join-Path $Portatil 'docker-compose.gateway.yml'
  if (-not (Test-Path -LiteralPath $compose)) { return }
  docker inspect acomp-gateway 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) { return }
  Write-AtualizacaoPasso 'Reiniciando o gateway...'
  Push-Location $Portatil
  try {
    docker compose -f $compose up -d --force-recreate
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao reiniciar o gateway.' }
  } finally {
    Pop-Location
  }
}

function Restart-AtualizacaoExport([string]$Scripts, [string]$Portatil) {
  if (-not (Test-AtualizacaoProcesso 'Local-Export-Api\.ps1')) { return }
  $api = Join-Path $Scripts 'Local-Export-Api.ps1'
  if (-not (Test-Path -LiteralPath $api)) { return }
  Write-AtualizacaoPasso 'Reiniciando a API de exportacao...'
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -match 'Local-Export-Api\.ps1') } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  $logDir = Join-Path $Portatil 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $api
  ) -WorkingDirectory $Scripts -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'local-export-api.out.log') `
    -RedirectStandardError (Join-Path $logDir 'local-export-api.err.log') | Out-Null
}

$Raiz = [System.IO.Path]::GetFullPath($Raiz)
$Pacote = [System.IO.Path]::GetFullPath($Pacote)
if (-not (Test-Path -LiteralPath $Raiz)) { throw "Servidor nao encontrado: $Raiz" }
if (-not (Test-Path -LiteralPath $Pacote)) { throw "Pacote nao encontrado: $Pacote" }

$manifestoPath = Join-Path $Pacote 'manifesto.json'
$payloadDir = Join-Path $Pacote 'payload'
if (-not (Test-Path -LiteralPath $manifestoPath)) { throw 'O pacote nao tem manifesto.json.' }
if (-not (Test-Path -LiteralPath $payloadDir)) { throw 'O pacote nao tem a pasta payload.' }

$manifesto = (Get-Content -LiteralPath $manifestoPath -Raw -Encoding UTF8) | ConvertFrom-Json
$numero = Normalize-AtualizacaoNumero $manifesto.numero
if (-not (Test-AtualizacaoNumero $numero)) { throw 'O pacote nao traz o numero da atualizacao.' }

$alterados = @()
if ($null -ne $manifesto.alterados) { $alterados = @($manifesto.alterados | ForEach-Object { [string]$_ } | Where-Object { $_ }) }
$removidos = @()
if ($null -ne $manifesto.removidos) { $removidos = @($manifesto.removidos | ForEach-Object { [string]$_ } | Where-Object { $_ }) }
if (($alterados.Count + $removidos.Count) -eq 0) { throw 'O pacote nao tem arquivos para instalar.' }

$portatil = Get-AtualizacaoPortatilDaRaiz $Raiz
if (-not (Test-Path -LiteralPath $portatil)) { throw "Pasta do servidor ausente: $portatil" }
Set-AtualizacaoPortatilRoot $portatil

$registro = Ensure-AtualizacaoRegistro
$esperado = Get-ProximaAtualizacaoNumero $registro.atual
if ($numero -ne $esperado) {
  throw ("A atualizacao precisa ser o numero {0}. O servidor esta na atualizacao {1}." -f $esperado, $registro.atual)
}

Write-Host '========================================'
Write-Host ("  Instalar atualizacao {0}" -f $numero)
Write-Host '========================================'
Write-Host ("Servidor: {0}" -f $Raiz)

$sqls = @()
foreach ($rel in $alterados) {
  $null = Get-AtualizacaoCaminhoSeguro $Raiz $rel
  $origem = Join-Path $payloadDir ($rel -replace '/', '\')
  if (-not (Test-Path -LiteralPath $origem)) {
    throw ("Arquivo ausente no pacote: {0}" -f $rel)
  }
  if (Test-AtualizacaoSqlAplicavel $rel) { $sqls += $rel }
}
foreach ($rel in $removidos) {
  $null = Get-AtualizacaoCaminhoSeguro $Raiz $rel
}

if (-not $SemSql -and $sqls.Count -gt 0) {
  docker inspect supabase-db 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) {
    throw 'Container supabase-db nao esta em execucao. Inicie o servidor antes de instalar a atualizacao.'
  }
}

Write-AtualizacaoPasso 'Gravando arquivos do programa...'
foreach ($rel in $alterados) {
  $destino = Get-AtualizacaoCaminhoSeguro $Raiz $rel
  $pasta = Split-Path -Parent $destino
  if (-not (Test-Path -LiteralPath $pasta)) {
    New-Item -ItemType Directory -Force -Path $pasta | Out-Null
  }
  Copy-Item -LiteralPath (Join-Path $payloadDir ($rel -replace '/', '\')) -Destination $destino -Force
}
foreach ($rel in $removidos) {
  $destino = Get-AtualizacaoCaminhoSeguro $Raiz $rel
  if (Test-Path -LiteralPath $destino) {
    Remove-Item -LiteralPath $destino -Force
  }
}

if (-not $SemSql -and $sqls.Count -gt 0) {
  Write-AtualizacaoPasso ("Aplicando {0} arquivo(s) SQL..." -f $sqls.Count)
  foreach ($rel in $sqls) {
    Write-AtualizacaoPasso ("SQL: {0}" -f (Split-Path -Leaf $rel))
    Invoke-AtualizacaoSqlArquivo (Get-AtualizacaoCaminhoSeguro $Raiz $rel)
  }
  Invoke-AtualizacaoSqlTexto "NOTIFY pgrst, 'reload schema';"
}

$mudouTela = $false
foreach ($rel in @($alterados + $removidos)) {
  $norm = ($rel -replace '/', '\')
  if ($norm -match '\\frontend\\(src|public|scripts)\\' -or $norm -match '\\frontend\\(index\.html|package\.json|package-lock\.json|vite\.config\.ts|tsconfig.*\.json|vitest\.config\.ts)$') {
    $mudouTela = $true
    break
  }
}

if ($mudouTela -and -not $SemBuild) {
  $frontend = Join-Path $Raiz 'Geral\Arquivo\Arquivos\Servidor\Gereal\AcompSolemp\frontend'
  if (-not (Test-Path -LiteralPath $frontend)) { throw "Frontend ausente: $frontend" }
  Write-AtualizacaoPasso 'Gerando o frontend da rede...'
  Push-Location $frontend
  try {
    if (-not (Test-Path -LiteralPath 'node_modules')) { npm install }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build falhou' }
  } finally {
    Pop-Location
  }
  $aplicarHost = Join-Path $portatil 'scripts\Aplicar-Host.ps1'
  if (Test-Path -LiteralPath $aplicarHost) {
    & $aplicarHost
  }
}

if (-not $SemReinicio) {
  $scripts = Join-Path $portatil 'scripts'
  $todos = @($alterados + $removidos)
  $mudouDashboard = $false
  $mudouGateway = $false
  $mudouExport = $false
  $mudouVite = $false
  foreach ($rel in $todos) {
    $norm = ($rel -replace '/', '\')
    if ($norm -match '\\dashboard\\' -or $norm -match '\\scripts\\(Abrir-Dashboard|Dashboard-|Usuarios-Hnmd|Setores-Hnmd|Gestor-Config|Atualizacao-)') {
      $mudouDashboard = $true
    }
    if ($norm -match '\\nginx\\' -or $norm -match 'docker-compose\.gateway\.yml$' -or $norm -match '\\scripts\\Iniciar-Gateway\.ps1$') {
      $mudouGateway = $true
    }
    if ($norm -match '\\scripts\\Local-Export-Api\.ps1$') { $mudouExport = $true }
    if ($norm -match '\\scripts\\Start-Vite\.ps1$') { $mudouVite = $true }
  }
  if ($mudouDashboard -and -not $SemReinicioDashboard) { Restart-AtualizacaoDashboard $scripts }
  if ($mudouGateway) { Restart-AtualizacaoGateway $portatil }
  if ($mudouExport) { Restart-AtualizacaoExport $scripts $portatil }
  if ($mudouVite -and (Test-AtualizacaoProcesso 'Start-Vite\.ps1|vite')) {
    $startVite = Join-Path $scripts 'Start-Vite.ps1'
    if (Test-Path -LiteralPath $startVite) {
      Write-AtualizacaoPasso 'Reiniciando o Vite...'
      & $startVite
    }
  }
}

$hashes = Get-AtualizacaoHashes $Raiz
[void](Write-AtualizacaoBase $Raiz $hashes $portatil)

$arquivosRegistro = @($alterados + $removidos)
$nomeArquivo = $Arquivo
if (-not $nomeArquivo) { $nomeArquivo = [string]$manifesto.arquivo }
[void](Register-AtualizacaoInstalada -Numero $numero -Arquivo $nomeArquivo -Detalhe 'Instalada pelo executavel de atualizacao.' -Arquivos $arquivosRegistro)

Write-Host ''
Write-Host ("Atualizacao {0} instalada." -f $numero) -ForegroundColor Green
if (-not $Quiet) {
  Write-Host 'Banco, certificados, config.env e cadastros foram preservados.'
}
