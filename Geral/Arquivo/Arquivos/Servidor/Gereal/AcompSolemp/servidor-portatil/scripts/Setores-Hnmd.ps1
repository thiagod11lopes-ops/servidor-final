# Catalogo editavel de setores HNMD (fonte do cadastro no Dashboard).
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Usuarios-Hnmd.ps1"

function Get-SetoresHnmdPath {
  $dir = Join-Path (Get-ServidorRoot) 'state'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return (Join-Path $dir 'setores-hnmd.json')
}

function Get-SetoresHnmdSeedJsPath {
  $root = Get-ServidorRoot
  $p = Join-Path $root 'dashboard\setores-hnmd.js'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

function Read-SetoresHnmdSeedFromJs {
  $jsPath = Get-SetoresHnmdSeedJsPath
  if (-not $jsPath) { return @() }
  $raw = [System.IO.File]::ReadAllText($jsPath, [System.Text.UTF8Encoding]::new($false))
  $idx = $raw.IndexOf('[')
  $last = $raw.LastIndexOf(']')
  if ($idx -lt 0 -or $last -le $idx) { return @() }
  $json = $raw.Substring($idx, $last - $idx + 1)
  try {
    $arr = $json | ConvertFrom-Json
  } catch {
    return @()
  }
  $out = @()
  foreach ($item in @($arr)) {
    $codigo = Normalize-HnmdCodigo ([string]$item.codigo)
    $nome = ([string]$item.nome).Trim()
    if (-not $codigo -or -not $nome) { continue }
    $out += [pscustomobject]@{ codigo = $codigo; nome = $nome }
  }
  return @($out | Sort-Object { [string]$_.codigo })
}

function Normalize-SetoresHnmdList($Items) {
  $map = @{}
  foreach ($item in @($Items)) {
    if (-not $item) { continue }
    $codigo = Normalize-HnmdCodigo ([string]$item.codigo)
    $nome = ([string]$item.nome).Trim()
    if (-not $codigo -or -not $nome) { continue }
    $map[$codigo] = [pscustomobject]@{ codigo = $codigo; nome = $nome }
  }
  return @($map.Values | Sort-Object { [string]$_.codigo })
}

function Read-SetoresHnmdStore {
  $path = Get-SetoresHnmdPath
  if (-not (Test-Path -LiteralPath $path)) {
    $seed = Normalize-SetoresHnmdList (Read-SetoresHnmdSeedFromJs)
    $payload = [ordered]@{
      updatedAt = (Get-Date).ToString('o')
      source    = 'seed-regimento'
      setores   = @($seed)
    }
    if (-not $script:DashboardReadOnly) {
      Write-Utf8File $path ($payload | ConvertTo-Json -Depth 6)
    }
    return $payload
  }
  try {
    $raw = Get-Content -LiteralPath $path -Raw -Encoding UTF8
    $obj = $raw | ConvertFrom-Json
    $list = Normalize-SetoresHnmdList @($obj.setores)
    if (@($list).Count -eq 0) {
      $list = Normalize-SetoresHnmdList (Read-SetoresHnmdSeedFromJs)
    }
    return [ordered]@{
      updatedAt = [string]$obj.updatedAt
      source    = [string]$obj.source
      setores   = @($list)
    }
  } catch {
    $seed = Normalize-SetoresHnmdList (Read-SetoresHnmdSeedFromJs)
    return [ordered]@{
      updatedAt = (Get-Date).ToString('o')
      source    = 'seed-regimento-fallback'
      setores   = @($seed)
    }
  }
}

function Write-SetoresHnmdStore($Setores, [string]$Source = 'dashboard') {
  $path = Get-SetoresHnmdPath
  $list = Normalize-SetoresHnmdList $Setores
  $payload = [ordered]@{
    updatedAt = (Get-Date).ToString('o')
    source    = $Source
    setores   = @($list)
  }
  Write-Utf8File $path ($payload | ConvertTo-Json -Depth 6)
  return $payload
}

function Get-SetoresHnmdLists {
  $store = Read-SetoresHnmdStore
  return @{
    updatedAt = [string]$store.updatedAt
    source    = [string]$store.source
    setores   = @($store.setores)
    count     = @($store.setores).Count
  }
}

function Find-SetorHnmdInList {
  param($List, [string]$Codigo)
  $key = Normalize-HnmdCodigo $Codigo
  if (-not $key) { return $null }
  foreach ($s in @($List)) {
    if ((Normalize-HnmdCodigo ([string]$s.codigo)) -eq $key) { return $s }
  }
  return $null
}

function Update-AuthHnmdUserSetor {
  param(
    [string]$UserId,
    [string]$Codigo,
    [string]$SetorNome,
    [string]$AuthEmail = $null
  )
  if (-not $UserId) { return }
  $cfg = Import-ServidorConfig
  $dockerDir = [string]$cfg.SUPABASE_DOCKER_DIR
  $port = [string]$cfg.SUPABASE_PORT
  if (-not $port) { $port = '8000' }
  $serviceKey = Get-ServiceRoleKeyFromSupabase $dockerDir
  $bodyObj = @{
    user_metadata = @{
      codigo    = $Codigo
      setorNome = $SetorNome
    }
  }
  if ($AuthEmail) {
    $bodyObj.email = $AuthEmail
    $bodyObj.email_confirm = $true
  }
  $bodyJson = $bodyObj | ConvertTo-Json -Depth 6 -Compress
  $tmpBody = Join-Path $env:TEMP ("acomp-hnmd-setor-" + [guid]::NewGuid().ToString('N') + '.json')
  $tmpOut = Join-Path $env:TEMP ("acomp-hnmd-setor-out-" + [guid]::NewGuid().ToString('N') + '.txt')
  try {
    [System.IO.File]::WriteAllText($tmpBody, $bodyJson, [System.Text.UTF8Encoding]::new($false))
    $url = "http://127.0.0.1:$port/auth/v1/admin/users/$UserId"
    $code = & curl.exe -sS -o $tmpOut -w '%{http_code}' -X PUT $url `
      -H "apikey: $serviceKey" `
      -H "Authorization: Bearer $serviceKey" `
      -H 'Content-Type: application/json' `
      --data-binary "@$tmpBody" 2>$null
    if ("$code" -ne '200') {
      $outText = if (Test-Path $tmpOut) { [System.IO.File]::ReadAllText($tmpOut) } else { '' }
      throw "Falha ao atualizar Auth do setor: HTTP $code $outText"
    }
  } finally {
    Remove-Item $tmpBody, $tmpOut -Force -ErrorAction SilentlyContinue
  }
}

function Update-UsuariosHnmdSetorRemap {
  param(
    [string]$OldCodigo,
    [string]$NewCodigo,
    [string]$NewNome
  )
  $old = Normalize-HnmdCodigo $OldCodigo
  $new = Normalize-HnmdCodigo $NewCodigo
  $nome = ([string]$NewNome).Trim()
  if (-not $old -or -not $new) { return @{ updated = 0 } }

  $store = Read-UsuariosHnmdStore
  $users = @($store.users)
  $updated = 0
  for ($i = 0; $i -lt $users.Count; $i++) {
    $row = $users[$i]
    $cod = Normalize-HnmdCodigo ([string]$row.codigo)
    if ($cod -ne $old) { continue }

    $authEmail = Get-HnmdAuthEmail $new
    $row | Add-Member -NotePropertyName codigo -NotePropertyValue $new -Force
    $row | Add-Member -NotePropertyName setorNome -NotePropertyValue $nome -Force
    $row | Add-Member -NotePropertyName authEmail -NotePropertyValue $authEmail -Force
    $users[$i] = $row
    $updated++

    if ($old -ne $new) {
      try {
        $secret = Get-UsuarioHnmdPasswordSecret -Codigo $old
        if ($secret) {
          Save-UsuarioHnmdPasswordSecret -Codigo $new -Password $secret
          Remove-UsuarioHnmdPasswordSecret -Codigo $old
        }
      } catch { }
    }

    $userId = [string]$row.userId
    if ($userId -and $old -ne $new) {
      try {
        Update-AuthHnmdUserSetor -UserId $userId -Codigo $new -SetorNome $nome -AuthEmail $authEmail
      } catch { }
    } elseif ($userId) {
      try {
        Update-AuthHnmdUserSetor -UserId $userId -Codigo $new -SetorNome $nome -AuthEmail $null
      } catch { }
    }
  }

  if ($updated -gt 0) {
    Write-UsuariosHnmdStore @{ users = $users }
  }
  return @{ updated = $updated }
}

function Save-SetorHnmd {
  param(
    [string]$Codigo,
    [string]$Nome,
    [string]$PreviousCodigo = ''
  )
  $codigo = Normalize-HnmdCodigo $Codigo
  $nome = ([string]$Nome).Trim()
  $prev = Normalize-HnmdCodigo $PreviousCodigo
  if (-not $codigo) { throw 'Codigo HNMD invalido.' }
  if (-not $nome) { throw 'Informe o nome do setor.' }

  $store = Read-SetoresHnmdStore
  $list = @($store.setores)

  if ($prev -and $prev -ne $codigo) {
    $existingNew = Find-SetorHnmdInList -List $list -Codigo $codigo
    if ($existingNew) {
      throw "Ja existe setor com o codigo $codigo."
    }
    $found = $false
    $next = @()
    foreach ($s in $list) {
      if ((Normalize-HnmdCodigo ([string]$s.codigo)) -eq $prev) {
        $next += [pscustomobject]@{ codigo = $codigo; nome = $nome }
        $found = $true
      } else {
        $next += $s
      }
    }
    if (-not $found) { throw "Setor $prev nao encontrado no catalogo." }
    $written = Write-SetoresHnmdStore -Setores $next -Source 'dashboard-edit'
    $remap = Update-UsuariosHnmdSetorRemap -OldCodigo $prev -NewCodigo $codigo -NewNome $nome
    return @{
      ok            = $true
      setores       = @($written.setores)
      remappedUsers = [int]$remap.updated
      message       = if ([int]$remap.updated -gt 0) {
        "Setor atualizado. $($remap.updated) usuario(s) remapeado(s)."
      } else {
        'Setor atualizado.'
      }
    }
  }

  # Upsert por codigo (novo ou so nome).
  $exists = $false
  $next = @()
  foreach ($s in $list) {
    if ((Normalize-HnmdCodigo ([string]$s.codigo)) -eq $codigo) {
      $oldNome = ([string]$s.nome).Trim()
      $next += [pscustomobject]@{ codigo = $codigo; nome = $nome }
      $exists = $true
      if ($oldNome -ne $nome) {
        [void](Update-UsuariosHnmdSetorRemap -OldCodigo $codigo -NewCodigo $codigo -NewNome $nome)
      }
    } else {
      $next += $s
    }
  }
  if (-not $exists) {
    $next += [pscustomobject]@{ codigo = $codigo; nome = $nome }
  }
  $written = Write-SetoresHnmdStore -Setores $next -Source 'dashboard-edit'
  return @{
    ok            = $true
    setores       = @($written.setores)
    remappedUsers = 0
    message       = if ($exists) { 'Setor atualizado.' } else { 'Setor incluido.' }
  }
}

function Remove-SetorHnmd {
  param([string]$Codigo)
  $codigo = Normalize-HnmdCodigo $Codigo
  if (-not $codigo) { throw 'Codigo HNMD invalido.' }

  $users = @((Read-UsuariosHnmdStore).users)
  $inUse = @($users | Where-Object { (Normalize-HnmdCodigo ([string]$_.codigo)) -eq $codigo })
  if ($inUse.Count -gt 0) {
    throw "Nao e possivel excluir ${codigo}: ha $($inUse.Count) usuario(s) cadastrado(s) neste setor."
  }

  $store = Read-SetoresHnmdStore
  $before = @($store.setores).Count
  $next = @($store.setores | Where-Object { (Normalize-HnmdCodigo ([string]$_.codigo)) -ne $codigo })
  if ($next.Count -eq $before) {
    throw "Setor $codigo nao encontrado."
  }
  $written = Write-SetoresHnmdStore -Setores $next -Source 'dashboard-delete'
  return @{
    ok      = $true
    setores = @($written.setores)
    message = "Setor $codigo excluido do catalogo."
  }
}
