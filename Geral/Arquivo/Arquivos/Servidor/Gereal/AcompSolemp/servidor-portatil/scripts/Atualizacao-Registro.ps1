# Registro da atualizacao instalada no servidor.
# Guarda o numero atual e o historico. Fica em state\, fora dos arquivos do programa.

$script:AtualizacaoPortatilRoot = ''

function Set-AtualizacaoPortatilRoot([string]$Portatil) {
  $script:AtualizacaoPortatilRoot = [string]$Portatil
}

function Get-AtualizacaoRegistroRoot {
  if ($script:AtualizacaoPortatilRoot) { return $script:AtualizacaoPortatilRoot }
  return (Get-ServidorRoot)
}

function Get-AtualizacaoRegistroPath {
  $root = Get-AtualizacaoRegistroRoot
  $dir = Join-Path $root 'state'
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }
  return (Join-Path $dir 'atualizacao-registro.json')
}

function New-AtualizacaoRegistroVazio {
  return [ordered]@{
    atual        = '0'
    rotulo       = 'Sem atualizacao instalada'
    atualizadoEm = ''
    historico    = @()
  }
}

function ConvertTo-AtualizacaoNumeroTexto($Valor) {
  if ($null -eq $Valor) { return '' }
  if ($Valor -is [double] -or $Valor -is [decimal] -or $Valor -is [single] -or $Valor -is [float]) {
    return $Valor.ToString([System.Globalization.CultureInfo]::InvariantCulture)
  }
  return ([string]$Valor).Trim()
}

function ConvertFrom-AtualizacaoLegado([int]$Numero) {
  if ($Numero -le 0) { return '0' }
  if ($Numero -le 9) { return ('1.{0}' -f $Numero) }
  $deslocado = $Numero - 10
  $maior = [int][math]::Floor($deslocado / 10) + 2
  $menor = $deslocado % 10
  return ('{0}.{1}' -f $maior, $menor)
}

function Normalize-AtualizacaoNumero($Valor) {
  $texto = (ConvertTo-AtualizacaoNumeroTexto $Valor).Replace(',', '.')
  if (-not $texto -or $texto -eq '0' -or $texto -eq '0.0') { return '0' }
  if ($texto -match '^\d+$') {
    return (ConvertFrom-AtualizacaoLegado ([int]$texto))
  }
  if ($texto -match '^(\d+)\.(\d)$') {
    $maior = [int]$Matches[1]
    $menor = [int]$Matches[2]
    if ($maior -le 0) { return '0' }
    if ($maior -eq 1 -and $menor -eq 0) { return '1.1' }
    return ('{0}.{1}' -f $maior, $menor)
  }
  return ''
}

function Test-AtualizacaoNumero($Valor) {
  $numero = Normalize-AtualizacaoNumero $Valor
  return ($numero -match '^[1-9]\d*\.[0-9]$')
}

function Get-ProximaAtualizacaoNumero($Atual) {
  $numero = Normalize-AtualizacaoNumero $Atual
  if (-not $numero -or $numero -eq '0') { return '1.1' }
  $partes = $numero.Split('.')
  $maior = [int]$partes[0]
  $menor = [int]$partes[1]
  if ($menor -lt 9) { return ('{0}.{1}' -f $maior, ($menor + 1)) }
  return ('{0}.0' -f ($maior + 1))
}

function Get-AtualizacaoRotulo($Numero) {
  $normal = Normalize-AtualizacaoNumero $Numero
  if (-not $normal -or $normal -eq '0') { return 'Sem atualizacao instalada' }
  return ("Atualizacao {0}" -f $normal)
}

function ConvertTo-AtualizacaoHistoricoItem($Item) {
  if ($null -eq $Item) { return $null }
  $numero = Normalize-AtualizacaoNumero $Item.numero
  if (-not (Test-AtualizacaoNumero $numero)) { return $null }
  $arquivos = @()
  if ($null -ne $Item.arquivos) {
    $arquivos = @($Item.arquivos | ForEach-Object { [string]$_ } | Where-Object { $_ })
  }
  return [ordered]@{
    numero      = $numero
    instaladaEm = [string]$Item.instaladaEm
    arquivo     = [string]$Item.arquivo
    detalhe     = [string]$Item.detalhe
    arquivos    = $arquivos
  }
}

function Read-AtualizacaoRegistro {
  $path = Get-AtualizacaoRegistroPath
  if (-not (Test-Path -LiteralPath $path)) {
    return (Ensure-AtualizacaoRegistro)
  }
  try {
    $raw = [System.IO.File]::ReadAllText($path, [System.Text.UTF8Encoding]::new($false))
    $obj = $raw | ConvertFrom-Json
  } catch {
    throw "Registro de atualizacao ilegivel: $path"
  }

  $atualBruto = ConvertTo-AtualizacaoNumeroTexto $obj.atual
  $atual = Normalize-AtualizacaoNumero $obj.atual
  if (-not $atual) { $atual = '0' }

  $historico = @()
  if ($null -ne $obj.historico) {
    foreach ($item in @($obj.historico)) {
      $norm = ConvertTo-AtualizacaoHistoricoItem $item
      if ($null -ne $norm) { $historico += $norm }
    }
  }

  $lido = [ordered]@{
    atual        = $atual
    rotulo       = Get-AtualizacaoRotulo $atual
    atualizadoEm = [string]$obj.atualizadoEm
    historico    = @($historico)
  }
  if ($atualBruto -ne $atual) {
    return (Write-AtualizacaoRegistro $lido)
  }
  return $lido
}

function Write-AtualizacaoRegistro($Registro) {
  $path = Get-AtualizacaoRegistroPath
  $historico = @()
  if ($null -ne $Registro.historico) {
    foreach ($item in @($Registro.historico)) {
      $norm = ConvertTo-AtualizacaoHistoricoItem $item
      if ($null -ne $norm) { $historico += $norm }
    }
  }
  $atual = Normalize-AtualizacaoNumero $Registro.atual
  if (-not $atual) { $atual = '0' }
  $payload = [ordered]@{
    atual        = $atual
    rotulo       = Get-AtualizacaoRotulo $atual
    atualizadoEm = [string]$Registro.atualizadoEm
    historico    = @($historico)
  }
  Write-Utf8File $path (($payload | ConvertTo-Json -Depth 6) + "`r`n")
  return $payload
}

function Ensure-AtualizacaoRegistro {
  $path = Get-AtualizacaoRegistroPath
  if (Test-Path -LiteralPath $path) {
    return (Read-AtualizacaoRegistro)
  }
  return (Write-AtualizacaoRegistro (New-AtualizacaoRegistroVazio))
}

function Register-AtualizacaoInstalada {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Numero,
    [string]$Arquivo = '',
    [string]$Detalhe = '',
    [string[]]$Arquivos = @()
  )

  $Numero = Normalize-AtualizacaoNumero $Numero
  if (-not (Test-AtualizacaoNumero $Numero)) {
    throw 'O numero da atualizacao e invalido.'
  }

  $registro = Ensure-AtualizacaoRegistro
  $esperado = Get-ProximaAtualizacaoNumero $registro.atual
  if ($Numero -ne $esperado) {
    throw ("A atualizacao precisa ser o numero {0}. O servidor esta na atualizacao {1}." -f $esperado, $registro.atual)
  }

  $quando = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
  $entrada = [ordered]@{
    numero      = $Numero
    instaladaEm = $quando
    arquivo     = [string]$Arquivo
    detalhe     = [string]$Detalhe
    arquivos    = @($Arquivos | Where-Object { $_ })
  }
  $historico = @($registro.historico) + @($entrada)
  return (Write-AtualizacaoRegistro ([ordered]@{
        atual        = $Numero
        rotulo       = Get-AtualizacaoRotulo $Numero
        atualizadoEm = $quando
        historico    = $historico
      }))
}
