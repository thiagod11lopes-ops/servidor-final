# Cadastro de usuarios HNMD-XXXX no Dashboard do servidor.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"

function Get-UsuariosHnmdPath {
  $dir = Join-Path (Get-ServidorRoot) 'state'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return (Join-Path $dir 'usuarios-hnmd.json')
}

function Get-UsuariosHnmdSecretsPath {
  $dir = Join-Path (Get-ServidorRoot) 'state'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return (Join-Path $dir 'usuarios-hnmd-secrets.json')
}

function Protect-HnmdSecret([string]$Plain) {
  Add-Type -AssemblyName System.Security -ErrorAction SilentlyContinue
  $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]$Plain)
  $protected = [System.Security.Cryptography.ProtectedData]::Protect(
    $bytes,
    $null,
    [System.Security.Cryptography.DataProtectionScope]::LocalMachine
  )
  return [Convert]::ToBase64String($protected)
}

function Unprotect-HnmdSecret([string]$Blob) {
  if (-not $Blob) { return '' }
  Add-Type -AssemblyName System.Security -ErrorAction SilentlyContinue
  try {
    $bytes = [Convert]::FromBase64String([string]$Blob)
    $plain = [System.Security.Cryptography.ProtectedData]::Unprotect(
      $bytes,
      $null,
      [System.Security.Cryptography.DataProtectionScope]::LocalMachine
    )
    return [System.Text.Encoding]::UTF8.GetString($plain)
  } catch {
    return ''
  }
}

function Read-UsuariosHnmdSecrets {
  $path = Get-UsuariosHnmdSecretsPath
  if (-not (Test-Path $path)) { return @{} }
  try {
    $raw = Get-Content $path -Raw -Encoding UTF8 | ConvertFrom-Json
    $map = @{}
    foreach ($p in @($raw.PSObject.Properties)) {
      if ($p.Name -eq 'updatedAt') { continue }
      $map[$p.Name] = [string]$p.Value
    }
    return $map
  } catch {
    return @{}
  }
}

function Write-UsuariosHnmdSecrets($Map) {
  $path = Get-UsuariosHnmdSecretsPath
  $obj = [ordered]@{ updatedAt = (Get-Date).ToString('o') }
  foreach ($k in @($Map.Keys)) {
    if (-not $k) { continue }
    $obj[$k] = [string]$Map[$k]
  }
  Write-Utf8File $path ($obj | ConvertTo-Json -Depth 4)
}

function Save-UsuarioHnmdPasswordSecret([string]$Codigo, [string]$Password) {
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo -or -not $Password) { return }
  $map = Read-UsuariosHnmdSecrets
  $map[$codigo] = Protect-HnmdSecret $Password
  Write-UsuariosHnmdSecrets $map
}

function Get-UsuarioHnmdPasswordSecret([string]$Codigo) {
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { return '' }
  $map = Read-UsuariosHnmdSecrets
  if (-not $map.ContainsKey($codigo)) { return '' }
  return (Unprotect-HnmdSecret ([string]$map[$codigo]))
}

function Remove-UsuarioHnmdPasswordSecret([string]$Codigo) {
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { return }
  $map = Read-UsuariosHnmdSecrets
  if ($map.ContainsKey($codigo)) {
    $map.Remove($codigo)
    Write-UsuariosHnmdSecrets $map
  }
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
    # Leituras sem trava podem pegar o arquivo no meio de uma gravacao: tenta de novo antes de falhar.
    $raw = $null
    for ($attempt = 1; $attempt -le 3; $attempt++) {
      try {
        $raw = Get-Content $path -Raw -Encoding UTF8 | ConvertFrom-Json
        break
      } catch {
        if ($attempt -ge 3) { throw }
        Start-Sleep -Milliseconds 60
      }
    }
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
    if ($changed -and -not $script:DashboardReadOnly) {
      Write-UsuariosHnmdStore $store
    }
    return $store
  } catch {
    # Arquivo existe mas nao le/parseia: erro real (nao devolve lista vazia, que parece 'nenhum usuario'
    # e levaria um proximo cadastro a sobrescrever o arquivo).
    throw ("Falha ao ler usuarios-hnmd.json: {0}" -f $_.Exception.Message)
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
  $admins = @($Users | Where-Object { -not [bool]$_.isGestor -and [bool]$_.isAdmin } | Sort-Object {
      Get-HnmdSortKey ([string]$_.codigo)
    }, { [string]$_.codigo })
  $outros = @($Users | Where-Object { -not [bool]$_.isGestor -and -not [bool]$_.isAdmin } | Sort-Object {
      Get-HnmdSortKey ([string]$_.codigo)
    }, { [string]$_.codigo })
  return @($gestor + $admins + $outros)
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

# app_metadata so pode ser gravado pela service role (admin API); o usuario nao consegue editar,
# ao contrario de user_metadata. O banco (ensure_hnmd_member_profile) usa isso para decidir o perfil.
function Get-HnmdAuthAppMetadata($Metadata) {
  $funcoes = @()
  if ($null -ne $Metadata -and $null -ne $Metadata.funcoes) { $funcoes = @($Metadata.funcoes) }
  return @{
    hnmd     = $true
    funcoes  = $funcoes
    isGestor = [bool]$Metadata.isGestor
    isAdmin  = [bool]$Metadata.isAdmin
  }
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
    app_metadata  = (Get-HnmdAuthAppMetadata $Metadata)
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
  if ($null -ne $Metadata) {
    $bodyObj.user_metadata = $Metadata
    $bodyObj.app_metadata = (Get-HnmdAuthAppMetadata $Metadata)
  }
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

function Invoke-AuthAdminUpdateUser([string]$UserId, [hashtable]$BodyObj) {
  if (-not $UserId) { return }
  if ($null -eq $BodyObj -or $BodyObj.Count -lt 1) { return }
  if ($BodyObj.ContainsKey('user_metadata') -and $BodyObj.user_metadata -is [hashtable] -and -not $BodyObj.ContainsKey('app_metadata')) {
    $BodyObj.app_metadata = (Get-HnmdAuthAppMetadata $BodyObj.user_metadata)
  }
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir
  $bodyJson = $BodyObj | ConvertTo-Json -Depth 6 -Compress
  $tmpBody = Join-Path $env:TEMP ("acomp-hnmd-upd-" + [guid]::NewGuid().ToString('N') + '.json')
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-upd-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  $tmpErr = Join-Path $env:TEMP ("acomp-hnmd-upd-err-" + [guid]::NewGuid().ToString('N') + '.txt')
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
      throw "Falha ao atualizar usuario no Auth: HTTP $code $outText"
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
  # -LoginOnly: lista minima da tela de login, sem sessao.
  # -Public: visao do app ja autenticado. Nunca expoe accessCode, authEmail, createdAt nem passwordMask.
  #   userId (UUID do Auth) so aparece para quem ja definiu senha: o bate-papo precisa dele
  #   e ele nao e credencial. Sem -Public e sem -LoginOnly (admin/uso interno) a resposta e a completa.
  param(
    [switch]$Public,
    [switch]$LoginOnly
  )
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
    if ($LoginOnly) {
      $cadastrados += [pscustomobject]@{
        nome            = $pessoaNome
        nomeGuerra      = $nomeGuerra
        codigo          = [string]$u.codigo
        setorNome       = [string]$u.setorNome
        isGestor        = [bool]$u.isGestor
        isAdmin         = [bool]$u.isAdmin
        hasPassword     = $hasPassword
        hasAccessCode   = $hasAccessCode
      }
      continue
    }
    if ($Public) {
      $cadastrados += [pscustomobject]@{
        id              = [string]$u.id
        nome            = $pessoaNome
        nomeGuerra      = $nomeGuerra
        displayNome     = if ($nomeGuerra) { $nomeGuerra } else { $pessoaNome }
        postoGraduacao  = [string]$u.postoGraduacao
        codigo          = [string]$u.codigo
        setorNome       = [string]$u.setorNome
        isGestor        = [bool]$u.isGestor
        isAdmin         = [bool]$u.isAdmin
        funcoes         = $funcoes
        setorNumero     = [long](Get-HnmdSetorNumero ([string]$u.codigo))
        hasPassword     = $hasPassword
        # Apenas o indicador (bool); o codigo em si nunca sai na lista publica.
        hasAccessCode   = $hasAccessCode
        userId          = if ($hasPassword) { [string]$u.userId } else { '' }
      }
      continue
    }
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
      isAdmin         = [bool]$u.isAdmin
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
    [bool]$IsAdmin = $false,
    [string]$SetorNome = '',
    $Funcoes = @(),
    [string]$AccessCode = ''
  )

  $nome = (Repair-Utf8Mojibake ([string]$Nome)).Trim()
  if (-not $nome) { throw 'Informe o nome.' }
  if ($IsGestor -and $IsAdmin) { throw 'O cadastro nao pode ser Gestor e Admin ao mesmo tempo.' }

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
  if (-not $IsGestor -and -not $IsAdmin) {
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
  if ($IsAdmin -and -not $existeGestor) {
    throw 'Cadastre o gestor primeiro. O Admin entra na organizacao do gestor.'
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
    isAdmin          = $IsAdmin
    funcoes          = $tiposMarcados
  }

  $userId = ''
  $hasPassword = $false
  $storedAccess = ''
  if ($createAuthNow) {
    $userId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $password -Metadata $meta
    $hasPassword = $true
    Save-UsuarioHnmdPasswordSecret -Codigo $codigo -Password $password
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
    isAdmin        = $IsAdmin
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
  $isAdmin = $false
  try {
    if ($null -ne $Body.isAdmin) { $isAdmin = [bool]$Body.isAdmin }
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
    -IsAdmin $isAdmin `
    -SetorNome $setorNome `
    -Funcoes $funcoes `
    -AccessCode $accessCode)
}

function Update-UsuarioHnmd {
  param(
    [string]$OriginalCodigo,
    [string]$Nome,
    [Alias('PostoGraduacao', 'posto')]
    [string]$PostoSigla = '',
    [string]$Codigo,
    [bool]$IsGestor = $false,
    [bool]$IsAdmin = $false,
    [string]$SetorNome = '',
    $Funcoes = @(),
    [string]$AccessCode = ''
  )

  $orig = Normalize-HnmdCodigo $OriginalCodigo
  if ($IsGestor -and $IsAdmin) { throw 'O cadastro nao pode ser Gestor e Admin ao mesmo tempo.' }
  if (-not $orig) { throw 'Informe o cadastro a editar (codigo original).' }

  $nome = (Repair-Utf8Mojibake ([string]$Nome)).Trim()
  if (-not $nome) { throw 'Informe o nome.' }

  $splitAccess = Split-HnmdAccessCodeAndPosto $AccessCode
  $accessRaw = [string]$splitAccess.accessCode
  $postoRecebido = [string]$PostoSigla
  if (-not $postoRecebido) { $postoRecebido = [string]$splitAccess.posto }
  $postoNorm = Normalize-PostoGraduacao $postoRecebido
  if (-not $postoNorm) { throw 'Selecione o Posto/Graduacao.' }

  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) {
    throw 'Use a identificacao do setor no formato do Regimento (ex.: HNMD-12.14).'
  }
  $setorNome = (Repair-Utf8Mojibake ([string]$SetorNome)).Trim()

  $funcoesRecebidas = @($Funcoes)
  $tiposMarcados = @()
  if (-not $IsGestor -and -not $IsAdmin) {
    $tiposMarcados = @(Normalize-UsuarioHnmdFuncoes $funcoesRecebidas)
    if ($tiposMarcados.Count -lt 1) {
      throw 'Marque ao menos um Tipo de cadastro (Clinica, Medicamento, Auditoria, IMH, Confeccao, Aguardando NE).'
    }
  }

  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $idx = -1
  for ($i = 0; $i -lt $users.Count; $i++) {
    if ((Normalize-HnmdCodigo ([string]$users[$i].codigo)) -eq $orig) {
      $idx = $i
      break
    }
  }
  if ($idx -lt 0) { throw "Cadastro $orig nao encontrado." }

  $row = $users[$idx]
  $wasGestor = [bool]$row.isGestor
  $hasPassword = $false
  if ($null -ne $row.hasPassword) { $hasPassword = [bool]$row.hasPassword }
  elseif ([string]$row.userId) { $hasPassword = $true }

  if ($codigo -ne $orig) {
    foreach ($u in $users) {
      if ((Normalize-HnmdCodigo ([string]$u.codigo)) -eq $codigo) {
        throw "O codigo $codigo ja esta cadastrado."
      }
    }
  }

  $outroGestor = @($users | Where-Object {
      [bool]$_.isGestor -and ((Normalize-HnmdCodigo ([string]$_.codigo)) -ne $orig)
    }).Count -gt 0
  if ($IsGestor -and -not $wasGestor -and $outroGestor) {
    throw 'Ja existe um gestor cadastrado. O gestor fica unico no topo da lista.'
  }
  if (-not $IsGestor -and $wasGestor -and -not $outroGestor) {
    # Demote do unico gestor: so permite se ainda restar ao menos um setor? Bloqueia para manter regra "gestor primeiro".
    $outros = @($users | Where-Object { (Normalize-HnmdCodigo ([string]$_.codigo)) -ne $orig }).Count
    if ($outros -gt 0) {
      throw 'Nao e possivel remover o papel de gestor enquanto houver outros setores cadastrados. Exclua os demais ou transfira o gestor.'
    }
  }

  $newAccess = Normalize-HnmdAccessCode $accessRaw
  $storedAccess = [string]$row.accessCode
  if (-not $hasPassword) {
    if ($newAccess) { $storedAccess = $newAccess }
    elseif (-not $storedAccess) {
      $storedAccess = New-HnmdAccessCode
    }
  } else {
    $storedAccess = ''
  }

  $authEmail = Get-HnmdAuthEmail $codigo
  $userId = [string]$row.userId
  $nomeGuerra = (Repair-Utf8Mojibake ([string]$row.nomeGuerra)).Trim()

  $row | Add-Member -NotePropertyName nome -NotePropertyValue $nome -Force
  $row | Add-Member -NotePropertyName postoGraduacao -NotePropertyValue $postoNorm -Force
  $row | Add-Member -NotePropertyName codigo -NotePropertyValue $codigo -Force
  $row | Add-Member -NotePropertyName setorNome -NotePropertyValue $setorNome -Force
  $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
  $row | Add-Member -NotePropertyName isGestor -NotePropertyValue $IsGestor -Force
  $row | Add-Member -NotePropertyName isAdmin -NotePropertyValue $IsAdmin -Force
  $row | Add-Member -NotePropertyName funcoes -NotePropertyValue $tiposMarcados -Force
  $row | Add-Member -NotePropertyName accessCode -NotePropertyValue $storedAccess -Force
  $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $hasPassword -Force
  $row | Add-Member -NotePropertyName updatedAt -NotePropertyValue ((Get-Date).ToString('o')) -Force
  $users[$idx] = $row
  Write-UsuariosHnmdStore @{ users = $users }

  if ($userId -and (Test-AuthAdminUserExists $userId)) {
    $meta = Get-UsuarioHnmdAuthMetadata $row
    $authBody = @{
      user_metadata = $meta
      email_confirm = $true
    }
    if ($codigo -ne $orig) {
      $authBody.email = $authEmail
    }
    try {
      Invoke-AuthAdminUpdateUser -UserId $userId -BodyObj $authBody
    } catch {
      # Cadastro local ja salvo; Auth pode falhar se e-mail novo colidir.
      Write-Host ("Aviso: falha ao sincronizar Auth apos edicao: {0}" -f $_.Exception.Message)
    }
  }

  if ($IsGestor) {
    try { [void](Set-GestorConfig $authEmail) } catch { }
    Update-ServerConfigGestorCodigo -Codigo $codigo -AuthEmail $authEmail -Nome $(if ($nomeGuerra) { $nomeGuerra } else { $nome })
    $path = Get-GestorConfigPath
    $cfgObj = @{
      gestorEmail  = $authEmail
      gestorCodigo = $codigo
      gestorNome   = $(if ($nomeGuerra) { $nomeGuerra } else { $nome })
      updatedAt    = (Get-Date).ToString('o')
      transferred  = $false
      gestorSince  = $null
    }
    Write-Utf8File $path ($cfgObj | ConvertTo-Json -Compress)
  } elseif ($wasGestor -and -not $IsGestor) {
    Update-ServerConfigGestorCodigo -Codigo '' -AuthEmail '' -Nome ''
  }

  $lists = Get-UsuariosHnmdLists
  $lists['accessCode'] = $storedAccess
  $lists['updatedCodigo'] = $codigo
  $lists['originalCodigo'] = $orig
  return $lists
}

function Update-UsuarioHnmdFromBody {
  param(
    $Body,
    [bool]$ConfirmMultiSetor = $false
  )
  if ($null -eq $Body) { throw 'Corpo da requisicao invalido.' }
  $original = Get-HnmdBodyProperty $Body @('originalCodigo', 'editCodigo', 'OriginalCodigo')
  $nome = Get-HnmdBodyProperty $Body @('nome', 'Nome')
  $posto = Get-HnmdBodyProperty $Body @('postoGraduacao', 'posto', 'PostoSigla', 'PostoGraduacao')
  $codigo = Get-HnmdBodyProperty $Body @('codigo', 'Codigo')
  $setorNome = Get-HnmdBodyProperty $Body @('setorNome', 'SetorNome')
  $accessCode = Get-HnmdBodyProperty $Body @('accessCode', 'AccessCode')
  if (-not $original) { $original = $codigo }
  $isGestor = $false
  try {
    if ($null -ne $Body.isGestor) { $isGestor = [bool]$Body.isGestor }
  } catch { }
  $isAdmin = $false
  try {
    if ($null -ne $Body.isAdmin) { $isAdmin = [bool]$Body.isAdmin }
  } catch { }
  $funcoes = @()
  if ($null -ne $Body.funcoes) { $funcoes = @($Body.funcoes) }
  elseif ($null -ne $Body.tipos) { $funcoes = @($Body.tipos) }

  $ignore = Normalize-HnmdCodigo $original
  $existing = @(Find-UsuariosHnmdByNome -Nome $nome -IgnoreCodigo $ignore)
  if ($existing.Count -gt 0 -and -not $ConfirmMultiSetor) {
    return @{
      _httpStatus    = 409
      error          = 'multi_setor'
      message        = 'Esta pessoa ja esta cadastrada em outro setor.'
      matches        = @($existing)
    }
  }

  return (Update-UsuarioHnmd `
    -OriginalCodigo $original `
    -Nome $nome `
    -PostoSigla $posto `
    -Codigo $codigo `
    -IsGestor $isGestor `
    -IsAdmin $isAdmin `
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
    isAdmin          = [bool]$row.isAdmin
    funcoes          = $funcoes
  }

  # Conta Auth pode sobrar de um cadastro anterior (JSON limpo, Auth intacto).
  # No primeiro acesso: reaproveita pelo userId ou pelo e-mail sintetico @hnmd.local.
  $userId = [string]$row.userId
  $authReady = $false
  if ($userId -and (Test-AuthAdminUserExists $userId)) {
    Invoke-AuthAdminUpdatePassword -UserId $userId -Password $Password -Metadata $meta
    $authReady = $true
  }
  if (-not $authReady) {
    $existingId = $null
    try { $existingId = Find-AuthAdminUserIdByEmail $authEmail } catch { $existingId = $null }
    if ($existingId) {
      Invoke-AuthAdminUpdatePassword -UserId $existingId -Password $Password -Metadata $meta
      $userId = [string]$existingId
      $authReady = $true
    }
  }
  if (-not $authReady) {
    try {
      $userId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $Password -Metadata $meta
      $authReady = $true
    } catch {
      $msg = [string]$_.Exception.Message
      $already = $msg -match '(?i)already registered|already been registered|user already exists|email_exists'
      if (-not $already) { throw }
      $existingId = $null
      try { $existingId = Find-AuthAdminUserIdByEmail $authEmail } catch { $existingId = $null }
      if (-not $existingId) { throw }
      Invoke-AuthAdminUpdatePassword -UserId $existingId -Password $Password -Metadata $meta
      $userId = [string]$existingId
      $authReady = $true
    }
  }
  if (-not $authReady -or -not $userId) {
    throw 'Nao foi possivel vincular a conta Auth deste setor.'
  }

  $row | Add-Member -NotePropertyName userId -NotePropertyValue $userId -Force
  $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
  $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
  $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
  $row | Add-Member -NotePropertyName nomeGuerra -NotePropertyValue $nomeGuerra -Force
  $users[$idx] = $row
  Write-UsuariosHnmdStore @{ users = $users }
  Save-UsuarioHnmdPasswordSecret -Codigo $codigo -Password $Password

  return @{
    ok              = $true
    codigo          = $codigo
    authEmail       = $authEmail
    nome            = $nomeGuerra
    nomeGuerra      = $nomeGuerra
    postoGraduacao  = $postoGraduacao
    setorNome       = [string]$meta.setorNome
    isGestor        = [bool]$row.isGestor
    isAdmin         = [bool]$row.isAdmin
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
    isAdmin         = [bool]$row.isAdmin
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

function Test-AuthAdminReady {
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  try {
    $anon = Get-AnonKeyFromSupabase $dockerDir
    $code = & curl.exe -sS -o NUL -w '%{http_code}' --max-time 5 `
      "http://127.0.0.1:$port/auth/v1/health" -H "apikey: $anon" 2>$null
    return ("$code" -eq '200')
  } catch {
    return $false
  }
}

function Test-AuthAdminUserExists([string]$UserId) {
  if (-not $UserId) { return $false }
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-get-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  $tmpErr = Join-Path $env:TEMP ("acomp-hnmd-get-err-" + [guid]::NewGuid().ToString('N') + '.txt')
  try {
    $url = "http://127.0.0.1:$port/auth/v1/admin/users/$UserId"
    $code = & curl.exe -sS -o $tmpOut -w '%{http_code}' --max-time 8 -X GET $url `
      -H "apikey: $serviceKey" `
      -H "Authorization: Bearer $serviceKey" 2>$tmpErr
    return ("$code" -eq '200')
  } catch {
    return $false
  } finally {
    Remove-Item $tmpOut, $tmpErr -Force -ErrorAction SilentlyContinue
  }
}

function Find-AuthAdminUserIdByEmail([string]$AuthEmail) {
  $email = ([string]$AuthEmail).Trim().ToLowerInvariant()
  if (-not $email) { return '' }
  $emailEsc = $email.Replace("'", "''")
  try {
    $lines = docker exec -e PGCLIENTENCODING=UTF8 supabase-db `
      psql -U postgres -d postgres -t -A -c `
      "SELECT id::text FROM auth.users WHERE lower(email) = '$emailEsc' LIMIT 1;" 2>$null
    $id = (@($lines) | Where-Object { $_ -and $_.Trim() } | Select-Object -First 1)
    if ($id) { return $id.Trim() }
  } catch { }
  return ''
}

function Get-UsuarioHnmdAuthMetadata($Row) {
  $codigo = Normalize-HnmdCodigo ([string]$Row.codigo)
  $nomeGuerra = (Repair-Utf8Mojibake ([string]$Row.nomeGuerra)).Trim()
  if (-not $nomeGuerra) {
    $nomeGuerra = (Repair-Utf8Mojibake ([string]$Row.nome)).Trim()
  }
  $pessoaNome = Repair-Utf8Mojibake ([string]$Row.nome)
  $postoGraduacao = [string]$Row.postoGraduacao
  $funcoes = @(Normalize-UsuarioHnmdFuncoes $Row.funcoes)
  return @{
    nome           = $nomeGuerra
    full_name      = $nomeGuerra
    nomeGuerra     = $nomeGuerra
    pessoaNome     = $pessoaNome
    posto          = $postoGraduacao
    postoGraduacao = $postoGraduacao
    codigo         = $codigo
    setorNome      = (Repair-Utf8Mojibake ([string]$Row.setorNome))
    empresa        = 'HNMD'
    isGestor       = [bool]$Row.isGestor
    isAdmin        = [bool]$Row.isAdmin
    funcoes        = $funcoes
  }
}

function Repair-UsuariosHnmdAuthOrphans {
  # Compat: chama o ensure completo (nao zera senha se Auth so estiver lento).
  return (Ensure-UsuariosHnmdAuthAccounts)
}

function Ensure-UsuariosHnmdAuthAccounts {
  if (-not (Test-AuthAdminReady)) {
    return [pscustomobject]@{
      ok       = $false
      skipped  = $true
      reason   = 'auth_not_ready'
      repaired = @()
      restored = @()
      count    = 0
    }
  }

  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $changed = $false
  $repaired = @()
  $restored = @()

  for ($i = 0; $i -lt $users.Count; $i++) {
    $row = $users[$i]
    if (-not $row) { continue }

    $codigo = Normalize-HnmdCodigo ([string]$row.codigo)
    if (-not $codigo) { continue }
    $authEmail = [string]$row.authEmail
    if (-not $authEmail) { $authEmail = Get-HnmdAuthEmail $codigo }

    $userId = [string]$row.userId
    $exists = $false
    if ($userId) { $exists = Test-AuthAdminUserExists $userId }
    if (-not $exists) {
      $byEmail = Find-AuthAdminUserIdByEmail $authEmail
      if ($byEmail) {
        $userId = $byEmail
        $exists = $true
        $row | Add-Member -NotePropertyName userId -NotePropertyValue $userId -Force
        $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
        $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
        $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
        $users[$i] = $row
        $changed = $true
      }
    }
    if ($exists) { continue }

    $secret = Get-UsuarioHnmdPasswordSecret $codigo
    $meta = Get-UsuarioHnmdAuthMetadata $row
    if ($secret) {
      try {
        $newId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $secret -Metadata $meta
        $row | Add-Member -NotePropertyName userId -NotePropertyValue $newId -Force
        $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
        $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
        $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
        $users[$i] = $row
        $changed = $true
        $restored += [pscustomobject]@{
          codigo    = $codigo
          authEmail = $authEmail
          userId    = $newId
        }
        continue
      } catch {
        # E-mail pode ja existir: tenta localizar e atualizar senha.
        $byEmail = Find-AuthAdminUserIdByEmail $authEmail
        if ($byEmail) {
          try {
            Invoke-AuthAdminUpdatePassword -UserId $byEmail -Password $secret -Metadata $meta
            $row | Add-Member -NotePropertyName userId -NotePropertyValue $byEmail -Force
            $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
            $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $true -Force
            $row | Add-Member -NotePropertyName accessCode -NotePropertyValue '' -Force
            $users[$i] = $row
            $changed = $true
            $restored += [pscustomobject]@{
              codigo    = $codigo
              authEmail = $authEmail
              userId    = $byEmail
            }
            continue
          } catch { }
        }
      }
    }

    # Sem segredo local: libera primeiro acesso (token), sem apagar se ja havia token.
    $access = Normalize-HnmdAccessCode ([string]$row.accessCode)
    if (-not $access) { $access = New-HnmdAccessCode }
    $row | Add-Member -NotePropertyName userId -NotePropertyValue '' -Force
    $row | Add-Member -NotePropertyName hasPassword -NotePropertyValue $false -Force
    $row | Add-Member -NotePropertyName accessCode -NotePropertyValue $access -Force
    $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
    $users[$i] = $row
    $changed = $true
    $repaired += [pscustomobject]@{
      codigo     = $codigo
      authEmail  = $authEmail
      accessCode = $access
      nome       = [string]$row.nome
    }
  }

  if ($changed) {
    Write-UsuariosHnmdStore @{ users = $users }
  }
  return [pscustomobject]@{
    ok       = $true
    skipped  = $false
    repaired = @($repaired)
    restored = @($restored)
    count    = @($repaired).Count + @($restored).Count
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

  $authEmail = [string]$row.authEmail
  if (-not $authEmail) { $authEmail = Get-HnmdAuthEmail $codigo }

  $authDeleted = $false
  if ($row.userId) {
    try {
      Invoke-AuthAdminDeleteUser -UserId ([string]$row.userId)
      $authDeleted = $true
    } catch {
      # Tenta pelo e-mail Auth abaixo antes de falhar.
    }
  }
  if (-not $authDeleted -and $authEmail) {
    $byEmail = $null
    try { $byEmail = Find-AuthAdminUserIdByEmail $authEmail } catch { $byEmail = $null }
    if ($byEmail) {
      try {
        Invoke-AuthAdminDeleteUser -UserId ([string]$byEmail)
        $authDeleted = $true
      } catch {
        throw "Nao foi possivel remover a conta Auth: $($_.Exception.Message)"
      }
    }
  }
  if ($row.userId -and -not $authDeleted) {
    throw 'Nao foi possivel remover a conta Auth vinculada a este cadastro.'
  }

  $kept = @($users | Where-Object {
      (Normalize-HnmdCodigo ([string]$_.codigo)) -ne $codigo
    })
  Write-UsuariosHnmdStore @{ users = $kept }
  Remove-UsuarioHnmdPasswordSecret -Codigo $codigo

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

  $authEmail = [string]$row.authEmail
  if (-not $authEmail) { $authEmail = Get-HnmdAuthEmail $codigo }
  $meta = Get-UsuarioHnmdAuthMetadata $row
  $userId = [string]$row.userId
  if ($userId -and (Test-AuthAdminUserExists $userId)) {
    Invoke-AuthAdminUpdatePassword -UserId $userId -Password $Password -Metadata $meta
  } else {
    $userId = Invoke-AuthAdminCreateUser -AuthEmail $authEmail -Password $Password -Metadata $meta
  }

  $row | Add-Member -NotePropertyName userId -NotePropertyValue $userId -Force
  $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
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
  Save-UsuarioHnmdPasswordSecret -Codigo $codigo -Password $Password
  return @{
    ok     = $true
    codigo = $codigo
    userId = $userId
  }
}
