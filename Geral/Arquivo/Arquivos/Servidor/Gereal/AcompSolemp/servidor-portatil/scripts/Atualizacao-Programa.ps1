# Arquivos do programa usados para comparar e gravar a base da atualizacao.

function Get-AtualizacaoPacoteRaiz {
  $dir = $PSScriptRoot
  while ($dir) {
    $exe = Join-Path $dir 'Instalar-Servidor-AcompOPMS.exe'
    if (Test-Path -LiteralPath $exe) { return $dir }
    if ((Split-Path -Leaf $dir) -eq 'Servidor-final') { return $dir }
    $parent = Split-Path -Parent $dir
    if (-not $parent -or $parent -eq $dir) { break }
    $dir = $parent
  }
  throw 'Nao encontrei a pasta Servidor-final para comparar a atualizacao.'
}

function Get-AtualizacaoPortatilDaRaiz([string]$Raiz) {
  return (Join-Path $Raiz 'Geral\Arquivo\Arquivos\Servidor\Gereal\AcompSolemp\servidor-portatil')
}

function Get-AtualizacaoBasePath([string]$Portatil = '') {
  if (-not $Portatil) { $Portatil = Get-ServidorRoot }
  $state = Join-Path $Portatil 'state'
  if (-not (Test-Path -LiteralPath $state)) {
    New-Item -ItemType Directory -Force -Path $state | Out-Null
  }
  return (Join-Path $state 'atualizacao-base.json')
}

function Test-AtualizacaoArquivoIgnorado([string]$Rel) {
  $norm = ($Rel -replace '/', '\').TrimStart('\')
  $parts = @($norm -split '\\')
  $pastas = @(
    'node_modules', 'dist', 'dist-ssr', '.git', '.vite', 'logs', 'state',
    'backups', 'Dados', 'certs', 'instaladores', 'volumes', 'coverage'
  )
  foreach ($pasta in $pastas) {
    if ($parts -contains $pasta) { return $true }
  }
  $nome = [string]$parts[-1]
  if ($nome -in @('config.env', '.env', 'server-config.js', 'hosts-map.env', 'Thumbs.db', 'Desktop.ini')) {
    return $true
  }
  if ($nome -like '.env.*' -and $nome -ne '.env.example') { return $true }
  if ($nome -match '\.(pem|key|crt|log|pid|tsbuildinfo)$') { return $true }
  return $false
}

function Get-AtualizacaoArquivosPrograma([string]$Raiz) {
  $acomps = Join-Path $Raiz 'Geral\Arquivo\Arquivos\Servidor\Gereal\AcompSolemp'
  $portatil = Join-Path $acomps 'servidor-portatil'
  $alvos = @(
    (Join-Path $acomps 'frontend\src'),
    (Join-Path $acomps 'frontend\public'),
    (Join-Path $acomps 'frontend\scripts'),
    (Join-Path $acomps 'frontend\index.html'),
    (Join-Path $acomps 'frontend\package.json'),
    (Join-Path $acomps 'frontend\package-lock.json'),
    (Join-Path $acomps 'frontend\vite.config.ts'),
    (Join-Path $acomps 'frontend\tsconfig.json'),
    (Join-Path $acomps 'frontend\tsconfig.app.json'),
    (Join-Path $acomps 'frontend\tsconfig.node.json'),
    (Join-Path $acomps 'frontend\vitest.config.ts'),
    (Join-Path $acomps 'supabase'),
    (Join-Path $portatil 'scripts'),
    (Join-Path $portatil 'dashboard'),
    (Join-Path $portatil 'nginx'),
    (Join-Path $portatil 'painel'),
    (Join-Path $portatil 'cliente'),
    (Join-Path $portatil 'sql'),
    (Join-Path $portatil 'icons'),
    $portatil
  )

  $map = @{}
  foreach ($alvo in $alvos) {
    if (-not (Test-Path -LiteralPath $alvo)) { continue }
    $item = Get-Item -LiteralPath $alvo -Force
    $arquivos = @()
    if ($item.PSIsContainer) {
      # A raiz do servidor-portatil entra so com os arquivos dela, sem varrer de novo as subpastas ja listadas.
      if ($alvo -eq $portatil) {
        $arquivos = @(Get-ChildItem -LiteralPath $alvo -File -Force)
      } else {
        $arquivos = @(Get-ChildItem -LiteralPath $alvo -Recurse -File -Force)
      }
    } else {
      $arquivos = @($item)
    }
    foreach ($arq in $arquivos) {
      $rel = $arq.FullName.Substring($Raiz.Length).TrimStart('\')
      if (Test-AtualizacaoArquivoIgnorado $rel) { continue }
      $map[$rel] = $arq.FullName
    }
  }
  return $map
}

function Get-AtualizacaoHashes([string]$Raiz) {
  $arquivos = Get-AtualizacaoArquivosPrograma $Raiz
  $hashes = [ordered]@{}
  foreach ($rel in @($arquivos.Keys | Sort-Object)) {
    $hashes[$rel] = (Get-FileHash -LiteralPath $arquivos[$rel] -Algorithm SHA256).Hash
  }
  return $hashes
}

function Read-AtualizacaoBase([string]$Portatil = '') {
  $path = Get-AtualizacaoBasePath $Portatil
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  $obj = (Get-Content -LiteralPath $path -Raw -Encoding UTF8) | ConvertFrom-Json
  $hashes = @{}
  if ($null -ne $obj.arquivos) {
    foreach ($prop in $obj.arquivos.PSObject.Properties) {
      $hashes[[string]$prop.Name] = [string]$prop.Value
    }
  }
  return @{
    geradoEm = [string]$obj.geradoEm
    arquivos = $hashes
  }
}

function Write-AtualizacaoBase([string]$Raiz, $Hashes, [string]$Portatil = '') {
  $path = Get-AtualizacaoBasePath $Portatil
  $payload = [ordered]@{
    geradoEm = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
    raiz     = $Raiz
    arquivos = $Hashes
  }
  Write-Utf8File $path (($payload | ConvertTo-Json -Depth 4) + "`r`n")
  return $path
}
