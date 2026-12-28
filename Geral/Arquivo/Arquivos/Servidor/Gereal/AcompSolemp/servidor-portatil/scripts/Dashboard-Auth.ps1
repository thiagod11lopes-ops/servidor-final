# Autenticacao do Dashboard com conta Administrador do Windows (LogonUser).
# Sessao por cookie HttpOnly; APIs publicas do app (verify/claim) ficam de fora.

$ErrorActionPreference = 'Stop'

if (-not $script:DashboardAuthLoaded) {
  $script:DashboardAuthLoaded = $true
  $script:DashboardSessionSecret = [Guid]::NewGuid().ToString('N')
  $script:DashboardSessionHours = 8
  $script:DashboardCookieName = 'acomp_dash_sess'

  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class AcompDashLogon {
  public const int LOGON32_LOGON_NETWORK = 3;
  public const int LOGON32_PROVIDER_DEFAULT = 0;

  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool LogonUser(
    string lpszUsername,
    string lpszDomain,
    string lpszPassword,
    int dwLogonType,
    int dwLogonProvider,
    out IntPtr phToken);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr hObject);
}
"@ -ErrorAction Stop
}

function Test-DashboardPublicPath {
  param(
    [string]$Path,
    [string]$Method
  )
  $m = ([string]$Method).ToUpperInvariant()
  $p = [string]$Path
  if ($m -eq 'OPTIONS') { return $true }
  if ($p -eq '/login.html') { return $true }
  if (($p -eq '/favicon.ico' -or $p -eq '/favicon.png') -and ($m -eq 'GET' -or $m -eq 'HEAD')) { return $true }
  if ($p -eq '/api/dashboard-login' -and $m -eq 'POST') { return $true }
  if ($p -eq '/api/dashboard-session' -and $m -eq 'GET') { return $true }
  if ($p -eq '/api/dashboard-logout' -and $m -eq 'POST') { return $true }
  # App Timeline (via gateway/Vite) — nao exige senha do Windows.
  if ($p -eq '/api/usuarios-hnmd/verify-access' -and $m -eq 'POST') { return $true }
  if ($p -eq '/api/usuarios-hnmd/claim-password' -and $m -eq 'POST') { return $true }
  if ($p -eq '/api/usuarios-hnmd/check-nome' -and $m -eq 'GET') { return $true }
  if ($p -eq '/api/usuarios-hnmd' -and $m -eq 'GET') { return $true }
  if ($p -eq '/api/audit-access' -and $m -eq 'POST') { return $true }
  if ($p -eq '/api/health' -and $m -eq 'GET') { return $true }
  return $false
}

function Get-DashboardClientIp {
  # O listener do Dashboard escuta so em 127.0.0.1; a LAN chega pelo gateway nginx, que
  # sobrescreve X-Real-IP com o IP real do cliente ($remote_addr). Por isso usamos X-Real-IP
  # quando valido e, senao, o endereco da conexao. Nunca confie em IP vindo do corpo.
  param([System.Net.HttpListenerRequest]$Req)
  $real = ([string]$Req.Headers['X-Real-IP']).Trim()
  $parsed = $null
  if ($real -and [System.Net.IPAddress]::TryParse($real, [ref]$parsed)) {
    return $parsed.ToString()
  }
  return [string]$Req.RemoteEndPoint.Address
}

function Test-DashboardRateLimit {
  # Janela deslizante simples em memoria. Retorna $true se a chamada e permitida.
  param(
    [Parameter(Mandatory = $true)][string]$Key,
    [int]$Max = 30,
    [int]$WindowSec = 60
  )
  if (-not $script:DashboardRateBuckets) { $script:DashboardRateBuckets = @{} }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $cut = $now - $WindowSec

  # Limpeza ocasional para o mapa nao crescer indefinidamente.
  if ($script:DashboardRateBuckets.Count -gt 500) {
    foreach ($k in @($script:DashboardRateBuckets.Keys)) {
      $alive = @($script:DashboardRateBuckets[$k] | Where-Object { $_ -gt $cut })
      if ($alive.Count -eq 0) { $script:DashboardRateBuckets.Remove($k) } else { $script:DashboardRateBuckets[$k] = $alive }
    }
  }

  $hits = @()
  if ($script:DashboardRateBuckets.ContainsKey($Key)) {
    $hits = @($script:DashboardRateBuckets[$Key] | Where-Object { $_ -gt $cut })
  }
  if ($hits.Count -ge $Max) {
    $script:DashboardRateBuckets[$Key] = $hits
    return $false
  }
  $script:DashboardRateBuckets[$Key] = @($hits + $now)
  return $true
}

function Get-DashboardCookieValue {
  param([System.Net.HttpListenerRequest]$Req)
  $raw = [string]$Req.Headers['Cookie']
  if (-not $raw) { return '' }
  foreach ($part in $raw.Split(';')) {
    $kv = $part.Trim()
    $eq = $kv.IndexOf('=')
    if ($eq -lt 1) { continue }
    $name = $kv.Substring(0, $eq).Trim()
    if ($name -ne $script:DashboardCookieName) { continue }
    return [Uri]::UnescapeDataString($kv.Substring($eq + 1).Trim())
  }
  return ''
}

function Get-DashboardHmac([string]$Payload) {
  $key = [System.Text.Encoding]::UTF8.GetBytes([string]$script:DashboardSessionSecret)
  $data = [System.Text.Encoding]::UTF8.GetBytes([string]$Payload)
  $hmac = [System.Security.Cryptography.HMACSHA256]::new($key)
  try {
    return [Convert]::ToBase64String($hmac.ComputeHash($data))
  } finally {
    $hmac.Dispose()
  }
}

function New-DashboardSessionToken([string]$UserName) {
  $exp = [DateTimeOffset]::UtcNow.AddHours([double]$script:DashboardSessionHours).ToUnixTimeSeconds()
  $userSafe = ([string]$UserName).Replace('|', '').Trim()
  if (-not $userSafe) { throw 'Usuario invalido na sessao.' }
  $payload = "$userSafe|$exp"
  $sig = Get-DashboardHmac $payload
  $token = "$payload|$sig"
  return [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($token))
}

function Read-DashboardSessionToken([string]$Token) {
  if (-not $Token) { return $null }
  try {
    $raw = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Token))
  } catch {
    return $null
  }
  $parts = $raw.Split('|')
  if ($parts.Length -ne 3) { return $null }
  $user = [string]$parts[0]
  $expStr = [string]$parts[1]
  $sig = [string]$parts[2]
  $payload = "$user|$expStr"
  $expected = Get-DashboardHmac $payload
  if ($sig -cne $expected) { return $null }
  $exp = 0L
  if (-not [long]::TryParse($expStr, [ref]$exp)) { return $null }
  if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() -gt $exp) { return $null }
  return [pscustomobject]@{
    userName = $user
    exp      = $exp
  }
}

function Test-DashboardSession {
  param([System.Net.HttpListenerRequest]$Req)
  $token = Get-DashboardCookieValue $Req
  return (Read-DashboardSessionToken $token)
}

function Set-DashboardSessionCookie {
  param(
    [System.Net.HttpListenerResponse]$Res,
    [string]$Token,
    [switch]$Clear
  )
  $name = $script:DashboardCookieName
  if ($Clear) {
    $Res.Headers.Add('Set-Cookie', "$name=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
    return
  }
  $maxAge = [int]([double]$script:DashboardSessionHours * 3600)
  $encoded = [Uri]::EscapeDataString($Token)
  $Res.Headers.Add('Set-Cookie', "$name=$encoded; Path=/; HttpOnly; SameSite=Strict; Max-Age=$maxAge")
}

function Test-LocalAdministratorsMembership {
  param([string]$AccountName)
  $short = ([string]$AccountName).Trim()
  if (-not $short) { return $false }
  if ($short.Contains('\')) { $short = $short.Split('\')[-1] }
  if ($short.Contains('@')) { $short = $short.Split('@')[0] }
  try {
    foreach ($groupName in @('Administradores', 'Administrators')) {
      try {
        $members = Get-LocalGroupMember -Group $groupName -ErrorAction Stop
        foreach ($member in @($members)) {
          $name = [string]$member.Name
          if (-not $name) { continue }
          $candidate = $name
          if ($candidate.Contains('\')) { $candidate = $candidate.Split('\')[-1] }
          if ($candidate -ieq $short) { return $true }
        }
      } catch {
        # tenta o proximo nome do grupo
      }
    }
  } catch {
    # fallback ADSI abaixo
  }
  try {
    foreach ($adsiGroup in @('Administrators', 'Administradores')) {
      try {
        $group = [ADSI]("WinNT://./{0},group" -f $adsiGroup)
        foreach ($member in @($group.Invoke('Members'))) {
          $name = $member.GetType().InvokeMember('Name', 'GetProperty', $null, $member, $null)
          if ($name -and [string]$name -ieq $short) { return $true }
        }
      } catch {
        # tenta o proximo nome
      }
    }
  } catch {
    return $false
  }
  return $false
}

function Test-LocalUserPasswordRequired {
  param([string]$AccountName)
  $short = ([string]$AccountName).Trim()
  if (-not $short) { return $true }
  if ($short.Contains('\')) { $short = $short.Split('\')[-1] }
  if ($short.Contains('@')) { $short = $short.Split('@')[0] }
  try {
    $user = Get-CimInstance Win32_UserAccount -Filter ("LocalAccount=True AND Name='{0}'" -f $short.Replace("'", "''")) -ErrorAction Stop |
      Select-Object -First 1
    if ($null -ne $user -and $null -ne $user.PasswordRequired) {
      return [bool]$user.PasswordRequired
    }
  } catch {
    # fallback abaixo
  }
  try {
    $raw = & net.exe user $short 2>$null | Out-String
    if ($raw -match 'Senha requerida\s+N.o') { return $false }
    if ($raw -match 'Password required\s+No') { return $false }
    if ($raw -match 'Senha requerida\s+Sim') { return $true }
    if ($raw -match 'Password required\s+Yes') { return $true }
  } catch {
    # ignore
  }
  return $true
}

function Test-WindowsAdminCredentials {
  param(
    [string]$UserName,
    [string]$Password
  )
  $user = ([string]$UserName).Trim()
  $pass = [string]$Password
  if (-not $user) {
    return [pscustomobject]@{ ok = $false; error = 'Informe o usuario do Windows.' }
  }

  $domain = '.'
  $account = $user
  if ($user.Contains('\')) {
    $bits = $user.Split('\', 2)
    $domain = $bits[0]
    $account = $bits[1]
  } elseif ($user.Contains('@')) {
    $domain = $null
    $account = $user
  }

  if (-not $pass) {
    $isLocalUser = ($domain -eq '.' -or -not $domain) -and -not $account.Contains('@')
    if ($isLocalUser -and (Test-LocalAdministratorsMembership $account) -and -not (Test-LocalUserPasswordRequired $account)) {
      $display = $account
      if ($domain -and $domain -ne '.') { $display = "$domain\$account" }
      return [pscustomobject]@{
        ok       = $true
        userName = $display
      }
    }
    return [pscustomobject]@{ ok = $false; error = 'Informe a senha do Windows.' }
  }

  $token = [IntPtr]::Zero
  $ok = [AcompDashLogon]::LogonUser(
    $account,
    $domain,
    $pass,
    [AcompDashLogon]::LOGON32_LOGON_NETWORK,
    [AcompDashLogon]::LOGON32_PROVIDER_DEFAULT,
    [ref]$token
  )
  if (-not $ok) {
    $err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    return [pscustomobject]@{
      ok    = $false
      error = "Usuario ou senha incorretos (Win32 $err)."
    }
  }

  try {
    $identity = New-Object System.Security.Principal.WindowsIdentity($token)
    $principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
    # UAC: token de rede pode nao vir "elevado"; confirma tambem no grupo local.
    $isAdmin = $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
      $isAdmin = Test-LocalAdministratorsMembership $account
    }
    if (-not $isAdmin) {
      $isAdmin = Test-LocalAdministratorsMembership $identity.Name
    }
    if (-not $isAdmin) {
      return [pscustomobject]@{
        ok    = $false
        error = 'A conta precisa ser Administrador deste computador.'
      }
    }
    $display = $identity.Name
    if (-not $display) { $display = $user }
    return [pscustomobject]@{
      ok       = $true
      userName = $display
    }
  } finally {
    if ($token -ne [IntPtr]::Zero) {
      [void][AcompDashLogon]::CloseHandle($token)
    }
  }
}
