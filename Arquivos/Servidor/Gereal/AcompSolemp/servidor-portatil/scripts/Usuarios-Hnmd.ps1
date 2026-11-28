# Cadastro de usuarios HNMD-XXXX no Dashboard do servidor.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"

function Get-UsuariosHnmdPath {
  $dir = Join-Path (Get-ServidorRoot) 'state'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return (Join-Path $dir 'usuarios-hnmd.json')
}

function Normalize-HnmdCodigo([string]$Raw) {
  $t = ([string]$Raw).Trim().ToUpperInvariant()
  $t = $t -replace '\s+', ''
  # Hífens tipográficos → ASCII
  $t = $t -replace '[\u2010-\u2015\u2212]', '-'
  # Legado HNMD(XXXX) / HNMD(12.14) → HNMD-12.14
  if ($t -match '^HNMD\((.+)\)$') {
    $t = 'HNMD-' + $Matches[1]
  }
  if ($t -match '^HNMD(\d[\d.\-A-Z]*)$') {
    $t = 'HNMD-' + $Matches[1]
  }
  if ($t -match '^(\d+(?:\.\d+)*)$') {
    $t = 'HNMD-' + $Matches[1]
  }
  # Formato do Regimento / select: HNMD-12.14, HNMD-02.2-SEC, HNMD-11.17SEC
  if ($t -match '^HNMD-([A-Z0-9]+(?:[.\-][A-Z0-9]+)*)$') {
    return ('HNMD-{0}' -f $Matches[1])
  }
  return ''
}

function Test-HnmdCodigo([string]$Codigo) {
  return ([string](Normalize-HnmdCodigo $Codigo)).Length -gt 0
}

function Get-HnmdAuthLocalPart([string]$Codigo) {
  $n = Normalize-HnmdCodigo $Codigo
  if (-not $n) { return '' }
  $rest = $n.Substring(5)
  if ($rest -match '^\d+$') {
    return ([string]([long]$rest))
  }
  $parts = $rest -split '([.\-])'
  $out = New-Object System.Collections.Generic.List[string]
  foreach ($p in $parts) {
    if ($p -match '^\d+$') {
      $out.Add(([string]([long]$p)))
    } else {
      $out.Add($p.ToLowerInvariant())
    }
  }
  return ($out -join '')
}

function Get-HnmdSetorNumero([string]$Codigo) {
  $n = Normalize-HnmdCodigo $Codigo
  if ($n -match '^HNMD-(\d+)') { return [long]$Matches[1] }
  return 0L
}

function Get-HnmdSortKey([string]$Codigo) {
  $n = Normalize-HnmdCodigo $Codigo
  if (-not $n) { return 'ZZZ' }
  return $n.Substring(5)
}

function Get-HnmdAuthEmail([string]$Codigo) {
  $n = Normalize-HnmdCodigo $Codigo
  if (-not $n) { throw 'Codigo HNMD invalido.' }
  $local = Get-HnmdAuthLocalPart $n
  if (-not $local) { throw 'Codigo HNMD invalido.' }
  return ('{0}@hnmd.local' -f $local)
}

function Read-UsuariosHnmdStore {
  $path = Get-UsuariosHnmdPath
  if (-not (Test-Path $path)) {
    return @{
      updatedAt = (Get-Date).ToString('o')
      users     = @()
    }
  }
  try {
    $raw = Get-Content $path -Raw -Encoding UTF8 | ConvertFrom-Json
    $users = @()
    $changed = $false
    foreach ($u in @($raw.users)) {
      if (-not $u) { continue }
      $nomeFix = Repair-Utf8Mojibake ([string]$u.nome)
      $setorFix = Repair-Utf8Mojibake ([string]$u.setorNome)
      if ($nomeFix -ne [string]$u.nome) {
        $u | Add-Member -NotePropertyName nome -NotePropertyValue $nomeFix -Force
        $changed = $true
      }
      if ($setorFix -ne [string]$u.setorNome) {
        $u | Add-Member -NotePropertyName setorNome -NotePropertyValue $setorFix -Force
        $changed = $true
      }
      $users += $u
    }
    $store = @{
      updatedAt = [string]$raw.updatedAt
      users     = $users
    }
    if ($changed) {
      Write-UsuariosHnmdStore $store
    }
    return $store
  } catch {
    return @{
      updatedAt = (Get-Date).ToString('o')
      users     = @()
    }
  }
}

function Write-UsuariosHnmdStore($Store) {
  $path = Get-UsuariosHnmdPath
  $obj = @{
    updatedAt = (Get-Date).ToString('o')
    users     = @($Store.users)
  }
  Write-Utf8File $path ($obj | ConvertTo-Json -Depth 8)
}

function Sort-UsuariosHnmd([object[]]$Users) {
  $gestor = @($Users | Where-Object { [bool]$_.isGestor })
  $outros = @($Users | Where-Object { -not [bool]$_.isGestor } | Sort-Object {
      Get-HnmdSortKey ([string]$_.codigo)
    }, { [string]$_.codigo })
  return @($gestor + $outros)
}

function Update-ServerConfigGestorCodigo([string]$Codigo, [string]$AuthEmail, [string]$Nome) {
  try {
    $cfg = Import-ServidorConfig
    $frontendDir = [string]$cfg.FRONTEND_DIR
  } catch { return }

  $jsPath = Join-Path $frontendDir 'public\server-config.js'
  if (-not (Test-Path $jsPath)) { return }

  $anon = ''
  $url = ''
  $alias = ''
  $ip = ''
  try {
    $txt = Get-Content $jsPath -Raw -Encoding UTF8
    if ($txt -match "supabaseAnonKey:\s*'([^']*)'") { $anon = $Matches[1] }
    if ($txt -match "supabaseUrl:\s*'([^']*)'") { $url = $Matches[1] }
    if ($txt -match "serverAlias:\s*'([^']*)'") { $alias = $Matches[1] }
    if ($txt -match "serverIp:\s*'([^']*)'") { $ip = $Matches[1] }
  } catch { }

  if (-not $url -or -not $ip) {
    try {
      $c = Import-ServidorConfig
      $ip = [string]$c.SERVER_HOST
      if (-not $ip) { $ip = Get-PreferredLanIPv4 }
      $alias = $ip
      $url = "https://$ip"
      if (-not $anon) { $anon = Get-AnonKeyFromSupabase ([string]$c.SUPABASE_DOCKER_DIR) }
    } catch { return }
  }
  if (-not $alias) { $alias = $ip }

  $codigoEsc = $Codigo.Replace("'", "\'")
  $emailEsc = $AuthEmail.Replace("'", "\'")
  $nomeEsc = ([string]$Nome).Replace("'", "\'")
  $lines = @(
    '/* Gerado por Dashboard / Aplicar-Host - nao editar a mao */',
    'window.__ACOMP_SERVER__ = {',
    "  dataSource: 'supabase',",
    "  supabaseUrl: '$url',",
    "  supabaseAnonKey: '$anon',",
    "  serverAlias: '$alias',",
    "  serverIp: '$ip',",
    "  publicUrl: 'https://$ip',",
    "  gestorEmail: '$emailEsc',",
    "  gestorCodigo: '$codigoEsc',",
    "  gestorNome: '$nomeEsc',",
    '};'
  )
  ($lines -join "`r`n") + "`r`n" | Set-Content -Path $jsPath -Encoding UTF8
}

function Invoke-AuthAdminCreateUser([string]$AuthEmail, [string]$Password, [hashtable]$Metadata) {
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir

  $bodyObj = @{
    email         = $AuthEmail
    password      = $Password
    email_confirm = $true
    user_metadata = $Metadata
  }
  $bodyJson = $bodyObj | ConvertTo-Json -Depth 6 -Compress
  $tmpBody = Join-Path $env:TEMP ("acomp-hnmd-create-" + [guid]::NewGuid().ToString('N') + '.json')
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-create-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  $tmpErr = Join-Path $env:TEMP ("acomp-hnmd-create-err-" + [guid]::NewGuid().ToString('N') + '.txt')
  try {
    [System.IO.File]::WriteAllText($tmpBody, $bodyJson, [System.Text.UTF8Encoding]::new($false))
    $url = "http://127.0.0.1:$port/auth/v1/admin/users"
    $code = & curl.exe -sS -o $tmpOut -w '%{http_code}' -X POST $url `
      -H "apikey: $serviceKey" `
      -H "Authorization: Bearer $serviceKey" `
      -H 'Content-Type: application/json' `
      --data-binary "@$tmpBody" 2>$tmpErr
    $outText = ''
    if (Test-Path $tmpOut) { $outText = [System.IO.File]::ReadAllText($tmpOut) }
    if ("$code" -notin @('200', '201')) {
      $detail = $outText
      try {
        $parsed = $outText | ConvertFrom-Json
        if ($parsed.msg) { $detail = [string]$parsed.msg }
        elseif ($parsed.message) { $detail = [string]$parsed.message }
        elseif ($parsed.error_description) { $detail = [string]$parsed.error_description }
      } catch { }
      throw "Falha ao criar usuario no Auth: $detail"
    }
    $parsed = $outText | ConvertFrom-Json
    $id = ''
    if ($parsed.id) { $id = [string]$parsed.id }
    elseif ($parsed.user -and $parsed.user.id) { $id = [string]$parsed.user.id }
    return $id
  } finally {
    Remove-Item $tmpBody, $tmpOut, $tmpErr -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-AuthAdminUpdatePassword([string]$UserId, [string]$Password, [hashtable]$Metadata = $null) {
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir
  $bodyObj = @{ password = $Password }
  if ($null -ne $Metadata) { $bodyObj.user_metadata = $Metadata }
  $bodyJson = $bodyObj | ConvertTo-Json -Depth 6 -Compress
  $tmpBody = Join-Path $env:TEMP ("acomp-hnmd-pwd-" + [guid]::NewGuid().ToString('N') + '.json')
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-pwd-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  $tmpErr = Join-Path $env:TEMP ("acomp-hnmd-pwd-err-" + [guid]::NewGuid().ToString('N') + '.txt')
  try {
    [System.IO.File]::WriteAllText($tmpBody, $bodyJson, [System.Text.UTF8Encoding]::new($false))
    $url = "http://127.0.0.1:$port/auth/v1/admin/users/$UserId"
    $code = & curl.exe -sS -o $tmpOut -w '%{http_code}' -X PUT $url `
      -H "apikey: $serviceKey" `
      -H "Authorization: Bearer $serviceKey" `
      -H 'Content-Type: application/json' `
      --data-binary "@$tmpBody" 2>$tmpErr
    if ("$code" -ne '200') {
      $outText = if (Test-Path $tmpOut) { [System.IO.File]::ReadAllText($tmpOut) } else { '' }
      throw "Falha ao alterar senha: HTTP $code $outText"
    }
  } finally {
    Remove-Item $tmpBody, $tmpOut, $tmpErr -Force -ErrorAction SilentlyContinue
  }
}

function Normalize-UsuarioHnmdFuncoes($Raw) {
  $allowed = @(
    'CLINICA',
    'MEDICAMENTO',
    'AUDITORIA',
    'CONTABILIDADE_IMH',
    'CONFECCAO_SOLEMP',
    'FINANCEIRO'
  )
  $out = New-Object System.Collections.Generic.List[string]
  foreach ($item in @($Raw)) {
    $key = ([string]$item).Trim().ToUpperInvariant()
    if (-not $key) { continue }
    if ($allowed -notcontains $key) { continue }
    if ($out -contains $key) { continue }
    $out.Add($key)
  }
  return @($out)
}

function New-HnmdAccessCode {
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $sb = New-Object System.Text.StringBuilder 8
  for ($i = 0; $i -lt 8; $i++) {
    [void]$sb.Append($alphabet[(Get-Random -Maximum $alphabet.Length)])
  }
  return $sb.ToString()
}

function Normalize-HnmdAccessCode([string]$Raw) {
  return ([string]$Raw).Trim().ToUpperInvariant() -replace '\s+', ''
}

function Get-UsuariosHnmdLists {
  $store = Read-UsuariosHnmdStore
  $sorted = Sort-UsuariosHnmd @($store.users)
  $cadastrados = @()
  foreach ($u in $sorted) {
    $funcoes = @(Normalize-UsuarioHnmdFuncoes $u.funcoes)
    $accessCode = Normalize-HnmdAccessCode ([string]$u.accessCode)
    $hasPassword = $false
    if ($null -ne $u.hasPassword) {
      $hasPassword = [bool]$u.hasPassword
    } elseif ([string]$u.userId) {
      $hasPassword = $true
    }
    $hasAccessCode = $accessCode.Length -gt 0 -and -not $hasPassword
    $pessoaNome = Repair-Utf8Mojibake ([string]$u.nome)
    $nomeGuerra = Repair-Utf8Mojibake ([string]$u.nomeGuerra)
    $cadastrados += [pscustomobject]@{
      id              = [string]$u.id
      nome            = $pessoaNome
      nomeGuerra      = $nomeGuerra
      # Exibição / bate-papo: nome de guerra do primeiro acesso, senão nome do cadastro.
      displayNome     = if ($nomeGuerra) { $nomeGuerra } else { $pessoaNome }
      postoGraduacao  = [string]$u.postoGraduacao
      codigo          = [string]$u.codigo
      setorNome       = [string]$u.setorNome
      authEmail       = [string]$u.authEmail
      isGestor        = [bool]$u.isGestor
      funcoes         = $funcoes
      setorNumero     = [long](Get-HnmdSetorNumero ([string]$u.codigo))
      hasPassword     = $hasPassword
      hasAccessCode   = $hasAccessCode
      accessCode      = if ($hasAccessCode) { $accessCode } else { '' }
      passwordMask    = if ($hasPassword) { '••••••••' } else { 'Aguardando senha' }
      userId          = [string]$u.userId
      createdAt       = [string]$u.createdAt
    }
  }
  $gestor = @($cadastrados | Where-Object { $_.isGestor } | Select-Object -First 1)
  return @{
    gestorCodigo = if ($gestor) { [string]$gestor.codigo } else { '' }
    gestorNome   = if ($gestor) { [string]$gestor.nome } else { '' }
    cadastrados  = @($cadastrados)
    error        = ''
  }
}

function Normalize-PostoGraduacao([string]$Raw) {
  $v = ([string]$Raw).Trim()
  if (-not $v) { return '' }
  $v = $v.ToUpperInvariant()
  # Alias legados → sigla oficial MB
  switch ($v) {
    '2TEN' { $v = '2T' }
    '1TEN' { $v = '1T' }
    '3ºSG' { $v = '3SG' }
    '2ºSG' { $v = '2SG' }
    '1ºSG' { $v = '1SG' }
    '3°SG' { $v = '3SG' }
    '2°SG' { $v = '2SG' }
    '1°SG' { $v = '1SG' }
    'ALTE' { $v = 'Alte' }
  }
  $allowed = @(
    'MN', 'SD', 'CB', '3SG', '2SG', '1SG', 'SO', 'GM',
    '2T', '1T', 'CT', 'CC', 'CF', 'CMG', 'CA', 'VA', 'AE', 'Alte'
  )
  foreach ($a in $allowed) {
    if ($v -ieq $a) { return $a }
  }
  throw 'Posto/Graduacao invalido. Use a sigla (ex.: MN, SD, CMG).'
}

function Get-HnmdBodyProperty($Body, [string[]]$Names) {
  if ($null -eq $Body) { return '' }
  foreach ($name in $Names) {
    try {
      $prop = $Body.PSObject.Properties[$name]
      if ($null -eq $prop) { continue }
      $val = [string]$prop.Value
      if ($val) { return $val.Trim() }
    } catch { }
  }
  return ''
}

function Split-HnmdAccessCodeAndPosto([string]$Raw) {
  $raw = [string]$Raw
  if ($raw -match '^(?<code>.+?)__POSTO__(?<posto>[A-Za-z0-9]+)\s*$') {
    return @{
      accessCode = [string]$Matches['code']
      posto      = [string]$Matches['posto']
    }
  }
  return @{
    accessCode = $raw
    posto      = ''
  }
}

function Add-UsuarioHnmd {
  param(
    [string]$Nome,
    [Alias('PostoGraduacao', 'posto')]
    [string]$PostoSigla = '',
    [string]$Codigo,
    [string]$Password = '',
    [bool]$IsGestor = $false,
    [string]$SetorNome = '',
    $Funcoes = @(),
    [string]$AccessCode = ''
  )

  $nome = (Repair-Utf8Mojibake ([string]$Nome)).Trim()
  if (-not $nome) { throw 'Informe o nome.' }

  $splitAccess = Split-HnmdAccessCodeAndPosto $AccessCode
  $accessRaw = [string]$splitAccess.accessCode
  # Param dedicado OU fallback embutido no token (servidor Dashboard antigo).
  $postoRecebido = [string]$PostoSigla
  if (-not $postoRecebido) { $postoRecebido = [string]$splitAccess.posto }
  $postoNorm = Normalize-PostoGraduacao $postoRecebido
  if (-not $postoNorm) { throw 'Selecione o Posto/Graduacao.' }
  $postoGraduacao = $postoNorm

  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) {
    throw 'Use a identificacao do setor no formato do Regimento (ex.: HNMD-12.14).'
  }
  $setorNome = (Repair-Utf8Mojibake ([string]$SetorNome)).Trim()

  # PowerShell e case-insensitive: nao zerar $funcoes antes de ler $Funcoes (mesmo nome).
  $funcoesRecebidas = @($Funcoes)
  $tiposMarcados = @()
  if (-not $IsGestor) {
    $tiposMarcados = @(Normalize-UsuarioHnmdFuncoes $funcoesRecebidas)
    if ($tiposMarcados.Count -lt 1) {
      throw 'Marque ao menos um Tipo de cadastro (Clinica, Medicamento, Auditoria, IMH, Confeccao, Aguardando NE).'
    }
  }

  $password = [string]$Password
  $accessCode = Normalize-HnmdAccessCode $accessRaw
  $createAuthNow = $password.Length -gt 0
  if ($createAuthNow) {
    Assert-StrongPassword $password
  } else {
    if (-not $accessCode) { $accessCode = New-HnmdAccessCode }
    if ($accessCode.Length -lt 6) {
      throw 'Gere um token valido (minimo 6 caracteres) antes de salvar.'
    }
  }

  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $existeGestor = @($users | Where-Object { [bool]$_.isGestor }).Count -gt 0

  if ($IsGestor -and $existeGestor) {
    throw 'Ja existe um gestor cadastrado. O gestor fica unico no topo da lista.'
  }
  if (-not $IsGestor -and -not $existeGestor) {
    throw 'Cadastre o gestor primeiro (ele fica sempre no topo).'
  }

  foreach ($u in $users) {
    if ((Normalize-HnmdCodigo ([string]$u.codigo)) -eq $codigo) {
      throw "O codigo $codigo ja esta cadastrado."
    }
  }

  $authEmail = Get-HnmdAuthEmail $codigo
  $meta = @{
    nome             = $nome
    full_name        = $nome
    postoGraduacao   = $postoGraduacao
    codigo           = $codigo
    setorNome        = $setorNome
    empresa          = 'HNMD'
    isGestor         = $IsGestor
    funcoes          = $tiposMarcados
  }

  $userId = ''
  $hasPassword = $false
  $storedAccess = ''
  if ($createAuthNow) {
    $userId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $password -Metadata $meta
    $hasPassword = $true
  } else {
    $storedAccess = $accessCode
  }

  $item = [pscustomobject]@{
    id             = [guid]::NewGuid().ToString()
    nome           = $nome
    postoGraduacao = $postoGraduacao
    codigo         = $codigo
    setorNome      = $setorNome
    authEmail      = $authEmail
    isGestor       = $IsGestor
    funcoes        = $tiposMarcados
    userId         = $userId
    hasPassword    = $hasPassword
    accessCode     = $storedAccess
    createdAt      = (Get-Date).ToString('o')
  }
  $users += $item
  Write-UsuariosHnmdStore @{ users = $users }

  if ($IsGestor) {
    try { [void](Set-GestorConfig $authEmail) } catch {
      # Mantem cadastro HNMD mesmo se a transferencia de tenant falhar sem organizacao previa.
    }
    Update-ServerConfigGestorCodigo -Codigo $codigo -AuthEmail $authEmail -Nome $nome
    $path = Get-GestorConfigPath
    $cfgObj = @{
      gestorEmail  = $authEmail
      gestorCodigo = $codigo
      gestorNome   = $nome
      updatedAt    = (Get-Date).ToString('o')
      transferred  = $false
      gestorSince  = $null
    }
    Write-Utf8File $path ($cfgObj | ConvertTo-Json -Compress)
  }

  $lists = Get-UsuariosHnmdLists
  $lists['accessCode'] = $storedAccess
  $lists['createdCodigo'] = $codigo
  return $lists
}

function Register-UsuarioHnmdFromBody {
  param(
    $Body,
    [bool]$ConfirmMultiSetor = $false
  )
  if ($null -eq $Body) { throw 'Corpo da requisicao invalido.' }
  $nome = Get-HnmdBodyProperty $Body @('nome', 'Nome')
  $posto = Get-HnmdBodyProperty $Body @('postoGraduacao', 'posto', 'PostoSigla', 'PostoGraduacao')
  $codigo = Get-HnmdBodyProperty $Body @('codigo', 'Codigo')
  $setorNome = Get-HnmdBodyProperty $Body @('setorNome', 'SetorNome')
  $password = Get-HnmdBodyProperty $Body @('password', 'Password')
  $accessCode = Get-HnmdBodyProperty $Body @('accessCode', 'AccessCode')
  $isGestor = $false
  try {
    if ($null -ne $Body.isGestor) { $isGestor = [bool]$Body.isGestor }
  } catch { }
  $funcoes = @()
  if ($null -ne $Body.funcoes) { $funcoes = @($Body.funcoes) }
  elseif ($null -ne $Body.tipos) { $funcoes = @($Body.tipos) }
  $existing = @(Find-UsuariosHnmdByNome -Nome $nome -IgnoreCodigo $codigo)
  if ($existing.Count -gt 0 -and -not $ConfirmMultiSetor) {
    return @{
      _httpStatus    = 409
      error          = 'multi_setor'
      message        = 'Esta pessoa ja esta cadastrada em outro setor.'
      matches        = @($existing)
    }
  }
  return (Add-UsuarioHnmd `
    -Nome $nome `
    -PostoSigla $posto `
    -Codigo $codigo `
    -Password $password `
    -IsGestor $isGestor `
    -SetorNome $setorNome `
    -Funcoes $funcoes `
    -AccessCode $accessCode)
}

function Claim-UsuarioHnmdPassword {
  param(
    [string]$Codigo,
    [string]$AccessCode,
    [string]$Password,
    [string]$NomeGuerra = ''
  )

  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { throw 'Codigo HNMD invalido.' }
  $access = Normalize-HnmdAccessCode $AccessCode
  if (-not $access) { throw 'Informe o token.' }
  Assert-StrongPassword $Password
  $nomeGuerra = (Repair-Utf8Mojibake ([string]$NomeGuerra)).Trim()
  if (-not $nomeGuerra) { throw 'Informe o Nome de Guerra.' }

  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $idx = -1
  for ($i = 0; $i -lt $users.Count; $i++) {
    if ((Normalize-HnmdCodigo ([string]$users[$i].codigo)) -eq $codigo) {
      $idx = $i
      break
    }
  }
  if ($idx -lt 0) { throw 'Setor nao encontrado nos cadastrados do servidor.' }

  $row = $users[$idx]
  $hasPassword = $false
  if ($null -ne $row.hasPassword) { $hasPassword = [bool]$row.hasPassword }
  elseif ([string]$row.userId) { $hasPassword = $true }
  if ($hasPassword) {
    throw 'Este setor ja possui senha. Use Entrar com a senha cadastrada.'
  }

  $stored = Normalize-HnmdAccessCode ([string]$row.accessCode)
  if (-not $stored -or $stored -ne $access) {
    throw 'Token invalido.'
  }

  $authEmail = [string]$row.authEmail
  if (-not $authEmail) { $authEmail = Get-HnmdAuthEmail $codigo }
  $funcoes = @(Normalize-UsuarioHnmdFuncoes $row.funcoes)
  $pessoaNome = Repair-Utf8Mojibake ([string]$row.nome)
  $postoGraduacao = [string]$row.postoGraduacao
  $meta = @{
    nome             = $nomeGuerra
    full_name        = $nomeGuerra
    nomeGuerra       = $nomeGuerra
    pessoaNome       = $pessoaNome
    posto            = $postoGraduacao
    postoGraduacao   = $postoGraduacao
    codigo           = $codigo
    setorNome        = (Repair-Utf8Mojibake ([string]$row.setorNome))
    empresa          = 'HNMD'
    isGestor         = [bool]$row.isGestor
    funcoes          = $funcoes
  }

  $userId = [string]$row.userId
  if ($userId) {
    Invoke-AuthAdminUpdatePassword -UserId $userId -Password $Password -Metadata $meta
  } else {
    $userId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $Password -Metadata $meta
  }

  $row | Add-Member -NotePropertyName userId -NotePropertyValue $userId -Force
  $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
  $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
  $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
  $row | Add-Member -NotePropertyName nomeGuerra -NotePropertyValue $nomeGuerra -Force
  $users[$idx] = $row
  Write-UsuariosHnmdStore @{ users = $users }

  return @{
    ok              = $true
    codigo          = $codigo
    authEmail       = $authEmail
    nome            = $nomeGuerra
    nomeGuerra      = $nomeGuerra
    postoGraduacao  = $postoGraduacao
    setorNome       = [string]$meta.setorNome
    isGestor        = [bool]$row.isGestor
    funcoes         = $funcoes
    userId          = $userId
    hasPassword     = $true
  }
}

function Test-UsuarioHnmdAccessCode {
  param(
    [string]$Codigo = '',
    [string]$AccessCode
  )
  $access = Normalize-HnmdAccessCode $AccessCode
  if (-not $access) { throw 'Informe o token.' }
  if ($access.Length -lt 6) { throw 'Token incompleto.' }

  $store = Read-UsuariosHnmdStore
  $codigoHint = Normalize-HnmdCodigo $Codigo
  $row = $null

  if ($codigoHint) {
    $row = @($store.users) | Where-Object {
      (Normalize-HnmdCodigo ([string]$_.codigo)) -eq $codigoHint
    } | Select-Object -First 1
    if (-not $row) { throw 'Setor nao encontrado nos cadastrados do servidor.' }
    $stored = Normalize-HnmdAccessCode ([string]$row.accessCode)
    if (-not $stored -or $stored -ne $access) {
      throw 'Token invalido para este setor.'
    }
  } else {
    # Só o token: resolve o setor automaticamente.
    $matches = @($store.users | Where-Object {
        (Normalize-HnmdAccessCode ([string]$_.accessCode)) -eq $access
      })
    if ($matches.Count -lt 1) { throw 'Token invalido.' }
    if ($matches.Count -gt 1) {
      throw 'Token ambiguo. Informe tambem a identificacao do setor (HNMD-…).'
    }
    $row = $matches[0]
  }

  $codigo = Normalize-HnmdCodigo ([string]$row.codigo)
  if (-not $codigo) { throw 'Cadastro sem identificacao de setor valida.' }

  $hasPassword = $false
  if ($null -ne $row.hasPassword) { $hasPassword = [bool]$row.hasPassword }
  elseif ([string]$row.userId) { $hasPassword = $true }
  if ($hasPassword) {
    throw 'Este setor ja possui senha. Use Entrar com a senha.'
  }

  return @{
    ok              = $true
    codigo          = $codigo
    nome            = [string]$row.nome
    postoGraduacao  = [string]$row.postoGraduacao
    setorNome       = [string]$row.setorNome
    isGestor        = [bool]$row.isGestor
    funcoes         = @(Normalize-UsuarioHnmdFuncoes $row.funcoes)
    needsPassword   = $true
  }
}

function Invoke-AuthAdminDeleteUser([string]$UserId) {
  if (-not $UserId) { return }
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-del-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  $tmpErr = Join-Path $env:TEMP ("acomp-hnmd-del-err-" + [guid]::NewGuid().ToString('N') + '.txt')
  try {
    $url = "http://127.0.0.1:$port/auth/v1/admin/users/$UserId"
    $code = & curl.exe -sS -o $tmpOut -w '%{http_code}' -X DELETE $url `
      -H "apikey: $serviceKey" `
      -H "Authorization: Bearer $serviceKey" 2>$tmpErr
    if ("$code" -notin @('200', '204')) {
      $outText = if (Test-Path $tmpOut) { [System.IO.File]::ReadAllText($tmpOut) } else { '' }
      throw "Falha ao remover usuario no Auth: HTTP $code $outText"
    }
  } finally {
    Remove-Item $tmpOut, $tmpErr -Force -ErrorAction SilentlyContinue
  }
}

function Normalize-PessoaNomeKey([string]$Nome) {
  $t = ([string]$Nome).Trim().ToLowerInvariant()
  $t = $t -replace '\s+', ' '
  return $t
}

function Find-UsuariosHnmdByNome([string]$Nome, [string]$IgnoreCodigo = '') {
  $key = Normalize-PessoaNomeKey $Nome
  if (-not $key) { return @() }
  $ignore = Normalize-HnmdCodigo $IgnoreCodigo
  $store = Read-UsuariosHnmdStore
  $hits = @()
  foreach ($u in @($store.users)) {
    if (-not $u) { continue }
    if ((Normalize-PessoaNomeKey ([string]$u.nome)) -ne $key) { continue }
    $cod = Normalize-HnmdCodigo ([string]$u.codigo)
    if ($ignore -and $cod -eq $ignore) { continue }
    $hits += [pscustomobject]@{
      nome      = [string]$u.nome
      codigo    = [string]$u.codigo
      setorNome = [string]$u.setorNome
      isGestor  = [bool]$u.isGestor
    }
  }
  return @($hits)
}

function Remove-UsuarioHnmd([string]$Codigo) {
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { throw 'Codigo HNMD invalido.' }
  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $row = $users | Where-Object {
    (Normalize-HnmdCodigo ([string]$_.codigo)) -eq $codigo
  } | Select-Object -First 1
  if (-not $row) { throw 'Usuario nao encontrado nos cadastrados do servidor.' }
  $wasGestor = [bool]$row.isGestor

  if ($row.userId) {
    try { Invoke-AuthAdminDeleteUser -UserId ([string]$row.userId) } catch {
      throw "Nao foi possivel remover a conta Auth: $($_.Exception.Message)"
    }
  }

  $kept = @($users | Where-Object {
      (Normalize-HnmdCodigo ([string]$_.codigo)) -ne $codigo
    })
  Write-UsuariosHnmdStore @{ users = $kept }

  if ($wasGestor) {
    try {
      $path = Get-GestorConfigPath
      $cfgObj = @{
        gestorEmail  = ''
        gestorCodigo = ''
        gestorNome   = ''
        updatedAt    = (Get-Date).ToString('o')
        transferred  = $false
        gestorSince  = $null
      }
      Write-Utf8File $path ($cfgObj | ConvertTo-Json -Depth 4)
      Update-ServerConfigGestorCodigo -Codigo '' -AuthEmail '' -Nome ''
    } catch {
      # Cadastro ja removido; limpeza de config do gestor e best-effort.
    }
  }

  return @{
    ok        = $true
    codigo    = [string]$row.codigo
    nome      = [string]$row.nome
    setorNome = [string]$row.setorNome
    authEmail = [string]$row.authEmail
    userId    = [string]$row.userId
    wasGestor = $wasGestor
  }
}

function Set-UsuarioHnmdPassword([string]$Codigo, [string]$Password) {
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { throw 'Codigo HNMD invalido.' }
  Assert-StrongPassword $Password
  $store = Read-UsuariosHnmdStore
  $row = @($store.users) | Where-Object {
    (Normalize-HnmdCodigo ([string]$_.codigo)) -eq $codigo
  } | Select-Object -First 1
  if (-not $row) { throw 'Usuario nao encontrado nos cadastrados do servidor.' }
  if (-not $row.userId) { throw 'Usuario sem conta Auth no servidor. Peça o primeiro acesso com o codigo.' }
  Invoke-AuthAdminUpdatePassword -UserId ([string]$row.userId) -Password $Password
  $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
  $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
  $users = @($store.users)
  for ($i = 0; $i -lt $users.Count; $i++) {
    if ((Normalize-HnmdCodigo ([string]$users[$i].codigo)) -eq $codigo) {
      $users[$i] = $row
      break
    }
  }
  Write-UsuariosHnmdStore @{ users = $users }
  return @{
    ok     = $true
    codigo = $codigo
  }
}
