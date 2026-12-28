<#
  Atualiza esta pasta com a versao mais recente do GitHub (branch main).
  - Preserva dados locais ignorados pelo Git: Dados/, config.env, .env, node_modules, backups, logs.
  - Descarta alteracoes locais feitas em arquivos versionados (o GitHub e a fonte da verdade).
  - Se este PC ainda nao for um repositorio Git, liga a pasta ao GitHub automaticamente.
#>
param(
  [string]$Remote = 'https://github.com/thiagod11lopes-ops/servidor-final.git',
  [string]$Branch = 'main'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$packageRoot = $PSScriptRoot
$outerRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if (((Split-Path -Leaf $PSScriptRoot) -eq 'Arquivo') -and
    (Test-Path -LiteralPath (Join-Path $outerRoot 'Instalar-Servidor-AcompOPMS.exe'))) {
  $root = $outerRoot
}
Set-Location -LiteralPath $root

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'Git nao encontrado. Instale o Git for Windows (https://git-scm.com) e tente de novo.'
}

if (-not (Test-Path -LiteralPath (Join-Path $root '.git'))) {
  Write-Host 'Ligando esta pasta ao GitHub (primeira vez)...' -ForegroundColor Cyan
  git init -b $Branch | Out-Null
  git remote add origin $Remote
}
else {
  git remote set-url origin $Remote
}

$front = Join-Path $packageRoot 'Arquivos\Servidor\Gereal\AcompSolemp\frontend'
$lock = Join-Path $front 'package-lock.json'
$lockAntes = if (Test-Path -LiteralPath $lock) { (Get-FileHash -LiteralPath $lock).Hash } else { '' }

Write-Host "Baixando a versao mais recente ($Branch)..." -ForegroundColor Cyan
git fetch origin $Branch
git reset --hard "origin/$Branch"
git branch --set-upstream-to="origin/$Branch" $Branch 2>$null | Out-Null

$lockDepois = if (Test-Path -LiteralPath $lock) { (Get-FileHash -LiteralPath $lock).Hash } else { '' }
$semModulos = -not (Test-Path -LiteralPath (Join-Path $front 'node_modules'))
if ((Test-Path -LiteralPath (Join-Path $front 'package.json')) -and ($lockAntes -ne $lockDepois -or $semModulos)) {
  if (Get-Command npm -ErrorAction SilentlyContinue) {
    Write-Host 'Dependencias mudaram: executando npm install no frontend...' -ForegroundColor Cyan
    Push-Location $front
    try { npm install } finally { Pop-Location }
  }
  else {
    Write-Warning 'npm nao encontrado; rode "npm install" na pasta frontend manualmente.'
  }
}

$commit = (git log -1 --format='%h %s').Trim()
Write-Host ''
Write-Host "Pasta atualizada. Versao atual: $commit" -ForegroundColor Green
Write-Host 'Se o Dashboard (porta 9787) estiver aberto, feche e abra de novo para carregar scripts .ps1 novos.' -ForegroundColor Yellow
