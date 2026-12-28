# Painel do servidor no portal: Gestor somente visualiza; Admin tem acesso total.
$script:DashboardReadOnly = $false
$script:DashboardViewEmbed = $false
$script:DashboardViewAdmin = $false
$script:ViewSessions = @{}
$script:ViewCookieName = 'acomp_dash_view'

function Get-ViewCookie([System.Net.HttpListenerRequest]$Req) {
  $raw = [string]$Req.Headers['Cookie']
  foreach ($part in $raw.Split(';')) {
    $kv = $part.Trim()
    $eq = $kv.IndexOf('=')
    if ($eq -lt 1) { continue }
    if ($kv.Substring(0, $eq) -ceq $script:ViewCookieName) {
      return $kv.Substring($eq + 1)
    }
  }
  return ''
}

function Set-ViewCookie($Req, $Res, [string]$Token = '') {
  $secure = ''
  if ([string]$Req.Headers['X-Forwarded-Proto'] -eq 'https') { $secure = '; Secure' }
  $age = if ($Token) { 28800 } else { 0 }
  $Res.Headers.Add('Set-Cookie', "$($script:ViewCookieName)=$Token; Path=/painel-servidor/; HttpOnly; SameSite=Strict; Max-Age=$age$secure")
}

function Get-ViewManagerPerfil([string]$UserId, [string]$SessionId) {
  $uid = [guid]::Empty
  $sid = [guid]::Empty
  if (-not [guid]::TryParse($UserId, [ref]$uid)) { return '' }
  if (-not [guid]::TryParse($SessionId, [ref]$sid)) { return '' }

  $sql = @"
SELECT lower(u.email) || '|' || upper(p.perfil)
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
JOIN auth.sessions s ON s.user_id = u.id
WHERE p.id = '$($uid.ToString())'::uuid
  AND s.id = '$($sid.ToString())'::uuid
  AND upper(p.perfil) = 'ADMINISTRADOR'
  AND (s.not_after IS NULL OR s.not_after > now())
  AND (u.banned_until IS NULL OR u.banned_until > now())
  AND u.deleted_at IS NULL
  AND coalesce(u.is_anonymous, false) = false
  AND NOT EXISTS (SELECT 1 FROM public.account_pauses a WHERE lower(a.email) = lower(u.email))
  AND NOT EXISTS (SELECT 1 FROM public.email_access e WHERE lower(e.email) = lower(u.email));
"@
  $prev = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $lines = @(& docker exec -e PGCLIENTENCODING=UTF8 supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -t -A -c $sql 2>$null)
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prev
  }
  if ($code -ne 0) { throw 'Nao foi possivel verificar o acesso do Admin.' }
  $first = $lines | Where-Object { $_ } | Select-Object -First 1
  if ($null -eq $first -or [string]::IsNullOrWhiteSpace([string]$first)) { return '' }
  $row = ([string]$first).Trim()
  if (-not $row) { return '' }
  $parts = $row.Split('|')
  $email = ([string]$parts[0]).Trim().ToLowerInvariant()
  $perfil = if ($parts.Length -gt 1) { ([string]$parts[1]).Trim().ToUpperInvariant() } else { '' }
  if (-not $email) { return '' }
  if ($perfil -eq 'ADMINISTRADOR') { return 'ADMINISTRADOR' }
  return ''
}

function Test-ViewManager([string]$UserId, [string]$SessionId) {
  return [bool](Get-ViewManagerPerfil $UserId $SessionId)
}

function Get-ViewSession([System.Net.HttpListenerRequest]$Req) {
  $token = Get-ViewCookie $Req
  if (-not $token -or -not $script:ViewSessions.ContainsKey($token)) { return $null }
  $s = $script:ViewSessions[$token]
  $now = [DateTimeOffset]::UtcNow
  if ($now -ge $s.expires) {
    $script:ViewSessions.Remove($token)
    return $null
  }
  if ($now -ge $s.checkAt) {
    try {
      $perfil = Get-ViewManagerPerfil $s.userId $s.sessionId
      if (-not $perfil) {
        $script:ViewSessions.Remove($token)
        return $null
      }
      $s.perfil = $perfil
      $s.fullAccess = ($perfil -eq 'ADMINISTRADOR')
      $s.checkAt = $now.AddSeconds(15)
    } catch {
      return $null
    }
  }
  return $s
}

function New-ViewSession([string]$AccessToken) {
  if ($AccessToken -notmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$') {
    return @{ status = 401 }
  }
  $cfg = Import-ServidorConfig
  $anon = Get-AnonKeyFromSupabase ([string]$cfg.SUPABASE_DOCKER_DIR)
  try {
    $user = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:$($cfg.SUPABASE_PORT)/auth/v1/user" -Headers @{
      apikey = $anon
      Authorization = "Bearer $AccessToken"
    } -TimeoutSec 8
  } catch {
    return @{ status = 401 }
  }
  if (-not $user -or -not $user.id) { return @{ status = 401 } }

  # O Supabase ja validou a assinatura do token.
  $part = $AccessToken.Split('.')[1].Replace('-', '+').Replace('_', '/')
  switch ($part.Length % 4) {
    2 { $part += '==' }
    3 { $part += '=' }
  }
  $claims = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json
  if ([string]$claims.sub -ne [string]$user.id) { return @{ status = 401 } }
  $perfil = Get-ViewManagerPerfil ([string]$user.id) ([string]$claims.session_id)
  if (-not $perfil) {
    return @{ status = 403 }
  }

  $now = [DateTimeOffset]::UtcNow
  foreach ($key in @($script:ViewSessions.Keys)) {
    $existing = $script:ViewSessions[$key]
    if ($existing -and $now -ge $existing.expires) { $script:ViewSessions.Remove($key) }
  }
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  $token = ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
  $script:ViewSessions[$token] = @{
    userId = [string]$user.id
    sessionId = [string]$claims.session_id
    perfil = $perfil
    fullAccess = ($perfil -eq 'ADMINISTRADOR')
    expires = $now.AddHours(8)
    checkAt = $now.AddSeconds(15)
  }
  return @{ status = 200; token = $token }
}

function Test-ViewAllowedRead([string]$Path) {
  $allowed = @(
    '/index.html', '/app.js', '/setores-hnmd.js', '/readonly.js', '/embed.js', '/styles.css',
    '/bg-forest.jpg', '/favicon.ico', '/favicon.png',
    '/api/metrics', '/api/health', '/api/server', '/api/atualizacao', '/api/setores-hnmd',
    '/api/usuarios-hnmd', '/api/audit-access', '/api/gestor-usage', '/api/dados-files'
  )
  if ($allowed -ccontains $Path) { return $true }
  return ($Path -cmatch '^/tutorial/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$')
}

function Remove-ViewSecrets($Value) {
  if ($null -eq $Value) { return $null }
  if ($Value -is [System.Collections.IDictionary]) {
    foreach ($key in @($Value.Keys)) {
      if ([string]$key -match '^(accessCode|password|senha|passwordHash|access_token|refresh_token|serviceRoleKey)$') {
        $Value[$key] = ''
      } else {
        $Value[$key] = Remove-ViewSecrets $Value[$key]
      }
    }
    return $Value
  }
  if ($Value -is [System.Management.Automation.PSCustomObject]) {
    foreach ($prop in @($Value.PSObject.Properties)) {
      if ($prop.Name -match '^(accessCode|password|senha|passwordHash|access_token|refresh_token|serviceRoleKey)$') {
        $prop.Value = ''
      } else {
        $prop.Value = Remove-ViewSecrets $prop.Value
      }
    }
    return $Value
  }
  if ($Value -is [System.Array]) {
    $list = New-Object System.Collections.ArrayList
    foreach ($item in $Value) { [void]$list.Add((Remove-ViewSecrets $item)) }
    return ,$list.ToArray()
  }
  return $Value
}

function ConvertTo-ViewFile([string]$Path, [byte[]]$Bytes) {
  if ($Path -cne '/index.html' -and $Path -cne '/styles.css') { return ,$Bytes }
  $text = [Text.Encoding]::UTF8.GetString($Bytes).TrimStart([char]0xFEFF)
  if ($Path -ceq '/styles.css') {
    $text = $text.Replace("url('/bg-forest.jpg", "url('/painel-servidor/bg-forest.jpg")
  } else {
    $text = [regex]::Replace($text, '(href|src)="/(styles\.css|setores-hnmd\.js|app\.js|tutorial/)', '$1="/painel-servidor/$2')
    $boot = if ($script:DashboardViewAdmin) { '/painel-servidor/embed.js' } else { '/painel-servidor/readonly.js' }
    $text = $text.Replace('<script src="/painel-servidor/setores-hnmd.js', ('<script src="' + $boot + '" defer></script>' + "`n    " + '<script src="/painel-servidor/setores-hnmd.js'))
  }
  return ,([Text.Encoding]::UTF8.GetBytes($text))
}
