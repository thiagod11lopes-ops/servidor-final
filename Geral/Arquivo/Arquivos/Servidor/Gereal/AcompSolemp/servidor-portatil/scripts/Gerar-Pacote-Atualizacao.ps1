# Compara o programa atual com a versao anterior e monta o pacote
# somente com os arquivos novos, alterados ou removidos.
# Uso:
#   .\Gerar-Pacote-Atualizacao.ps1
#   .\Gerar-Pacote-Atualizacao.ps1 -CriarBase
#
# A primeira execucao, sem base, grava a versao anterior e nao gera pacote.
# As seguintes comparam com essa base. A base so muda com -CriarBase
# ou depois, quando a instalacao confirmar a atualizacao.
# Com diferencas, o gerador tambem grava o executavel com o proximo numero.

param(
  [switch]$CriarBase,
  [string]$Saida = ''
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Atualizacao-Registro.ps1"
. "$PSScriptRoot\Atualizacao-Programa.ps1"

function New-AtualizacaoExecutavel {
  param(
    [Parameter(Mandatory = $true)][string]$PastaPacote,
    [Parameter(Mandatory = $true)][string]$ExePath
  )

  $csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (-not (Test-Path -LiteralPath $csc)) {
    throw 'Nao encontrei o compilador do Windows para gerar o executavel da atualizacao.'
  }
  $fonte = Join-Path $PSScriptRoot 'Atualizacao-Executavel.cs'
  if (-not (Test-Path -LiteralPath $fonte)) {
    throw "Arquivo ausente: $fonte"
  }

  $trabalho = Join-Path $env:TEMP ('AcompOPMS-gerar-exe-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $trabalho | Out-Null
  try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zipPath = Join-Path $trabalho 'pacote.zip'
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory($PastaPacote, $zipPath)

    $icone = Join-Path (Get-ServidorRoot) 'icons\opms.ico'
    $argsCsc = @(
      '/nologo',
      '/target:exe',
      '/optimize+',
      ("/out:{0}" -f $ExePath),
      ("/resource:{0},AcompOPMS.Atualizacao.pacote.zip" -f $zipPath),
      '/reference:System.Windows.Forms.dll',
      '/reference:System.IO.Compression.dll',
      '/reference:System.IO.Compression.FileSystem.dll',
      $fonte
    )
    if (Test-Path -LiteralPath $icone) {
      $argsCsc = @("/win32icon:{0}" -f $icone) + $argsCsc
    }

    if (Test-Path -LiteralPath $ExePath) {
      Remove-Item -LiteralPath $ExePath -Force
    }
    & $csc @argsCsc
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $ExePath)) {
      throw 'Falha ao gerar o executavel da atualizacao.'
    }
    return $ExePath
  } finally {
    Remove-Item -LiteralPath $trabalho -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$raiz = Get-AtualizacaoPacoteRaiz
Write-Host '========================================'
Write-Host '  Gerar pacote de atualizacao'
Write-Host '========================================'
Write-Host ("Programa: {0}" -f $raiz)
Write-Host 'Lendo arquivos do programa...'

$atuais = Get-AtualizacaoHashes $raiz
$base = Read-AtualizacaoBase

if ($CriarBase -or $null -eq $base) {
  $basePath = Write-AtualizacaoBase $raiz $atuais
  Write-Host ''
  Write-Host ("Base da versao anterior gravada: {0} arquivo(s)." -f $atuais.Count) -ForegroundColor Green
  Write-Host ("Arquivo: {0}" -f $basePath)
  Write-Host 'Altere o sistema e rode este gerador de novo para montar o pacote so com o que mudou.'
  exit 0
}

$alterados = New-Object System.Collections.Generic.List[string]
$removidos = New-Object System.Collections.Generic.List[string]

foreach ($rel in @($atuais.Keys | Sort-Object)) {
  if (-not $base.arquivos.ContainsKey($rel) -or $base.arquivos[$rel] -ne $atuais[$rel]) {
    [void]$alterados.Add($rel)
  }
}
foreach ($rel in @($base.arquivos.Keys | Sort-Object)) {
  if (-not $atuais.Contains($rel)) {
    [void]$removidos.Add($rel)
  }
}

if (-not $Saida) {
  $Saida = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atualizacao-AcompOPMS'
}

if (Test-Path -LiteralPath $Saida) {
  Remove-Item -LiteralPath $Saida -Recurse -Force
}
$payload = Join-Path $Saida 'payload'
New-Item -ItemType Directory -Force -Path $payload | Out-Null

$programa = Get-AtualizacaoArquivosPrograma $raiz
foreach ($rel in $alterados) {
  $destino = Join-Path $payload $rel
  $pasta = Split-Path -Parent $destino
  if (-not (Test-Path -LiteralPath $pasta)) {
    New-Item -ItemType Directory -Force -Path $pasta | Out-Null
  }
  Copy-Item -LiteralPath $programa[$rel] -Destination $destino -Force
}

$manifesto = [ordered]@{
  geradoEm   = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
  baseEm     = [string]$base.geradoEm
  alterados  = @($alterados)
  removidos  = @($removidos)
  quantidade = ($alterados.Count + $removidos.Count)
}
Write-Utf8File (Join-Path $Saida 'manifesto.json') (($manifesto | ConvertTo-Json -Depth 4) + "`r`n")

$linhas = @(
  'PACOTE DE ATUALIZACAO ACOMPOPMS'
  '==============================='
  ("Gerado em: {0}" -f $manifesto.geradoEm)
  ("Base anterior: {0}" -f $manifesto.baseEm)
  ("Arquivos alterados ou novos: {0}" -f $alterados.Count)
  ("Arquivos removidos: {0}" -f $removidos.Count)
  ''
  'Este pacote leva somente o que mudou em relacao a versao anterior.'
  'Banco, certificados, config.env e cadastros ficam de fora.'
)
if ($manifesto.quantidade -eq 0) {
  Write-Utf8File (Join-Path $Saida 'LEIA-ME.txt') (($linhas -join "`r`n") + "`r`n")
  Write-Host ''
  Write-Host 'Nenhuma diferenca em relacao a versao anterior.' -ForegroundColor Yellow
  Write-Host ("Pasta: {0}" -f $Saida)
  Write-Host 'Alterados: 0'
  Write-Host 'Removidos: 0'
  exit 0
}

$registro = Ensure-AtualizacaoRegistro
$numero = Get-ProximaAtualizacaoNumero $registro.atual
$exeNome = 'Atualizacao-AcompOPMS-{0}.exe' -f $numero
$exeDir = Split-Path -Parent $Saida
if (-not $exeDir) { $exeDir = [Environment]::GetFolderPath('Desktop') }
$exePath = Join-Path $exeDir $exeNome

$manifesto = [ordered]@{
  numero     = $numero
  arquivo    = $exeNome
  geradoEm   = [string]$manifesto.geradoEm
  baseEm     = [string]$manifesto.baseEm
  alterados  = @($alterados)
  removidos  = @($removidos)
  quantidade = ($alterados.Count + $removidos.Count)
}
Write-Utf8File (Join-Path $Saida 'manifesto.json') (($manifesto | ConvertTo-Json -Depth 4) + "`r`n")

$linhas = @(
  'ATUALIZACAO ACOMPOPMS'
  '====================='
  ("Numero: {0}" -f $numero)
  ("Executavel: {0}" -f $exeNome)
  ("Gerado em: {0}" -f $manifesto.geradoEm)
  ("Base anterior: {0}" -f $manifesto.baseEm)
  ("Arquivos alterados ou novos: {0}" -f $alterados.Count)
  ("Arquivos removidos: {0}" -f $removidos.Count)
  ''
  'O executavel leva somente o que mudou em relacao a versao anterior.'
  'Ao rodar no servidor, ele grava esses arquivos e registra o numero.'
  'Banco, certificados, config.env e cadastros ficam de fora.'
)
Write-Utf8File (Join-Path $Saida 'LEIA-ME.txt') (($linhas -join "`r`n") + "`r`n")

$instaladorDir = Join-Path $Saida 'instalador'
New-Item -ItemType Directory -Force -Path $instaladorDir | Out-Null
foreach ($nomeInst in @(
    'Instalar-Atualizacao.ps1',
    'Atualizacao-Registro.ps1',
    'Atualizacao-Programa.ps1',
    '_common.ps1'
  )) {
  $origemInst = Join-Path $PSScriptRoot $nomeInst
  if (-not (Test-Path -LiteralPath $origemInst)) {
    throw "Arquivo do instalador ausente: $origemInst"
  }
  Copy-Item -LiteralPath $origemInst -Destination (Join-Path $instaladorDir $nomeInst) -Force
}

$exeGerado = New-AtualizacaoExecutavel -PastaPacote $Saida -ExePath $exePath

Write-Host ''
Write-Host ("Pacote gerado com {0} alteracao(oes)." -f $manifesto.quantidade) -ForegroundColor Green
Write-Host ("Atualizacao: {0}" -f $numero)
Write-Host ("Executavel: {0}" -f $exeGerado)
Write-Host ("Pasta: {0}" -f $Saida)
Write-Host ("Alterados: {0}" -f $alterados.Count)
Write-Host ("Removidos: {0}" -f $removidos.Count)
