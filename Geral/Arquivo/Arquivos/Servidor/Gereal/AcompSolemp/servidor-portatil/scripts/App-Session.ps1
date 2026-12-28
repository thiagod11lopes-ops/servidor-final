# Valida a sessao do AcompOPMS pelo token do Auth local.
# Nao registra o token.

function Get-RequestBearerToken {
  param([System.Net.HttpListenerRequest]$Req)
  $header = [string]$Req.Headers['Authorization']
  if ($header -match '^\s*Bearer\s+(\S+)\s*$') { return [string]$Matches[1] }
  return ''
}

function Test-AppAccessToken {
  param([string]$Token)
  $token = ([string]$Token).Trim()
  if (-not $token) { return $false }
  try {
    if (-not (Get-Command Import-ServidorConfig -ErrorAction SilentlyContinue)) {
      . "$PSScriptRoot\_common.ps1"
    }
    $cfg = Import-ServidorConfig
    $anon = Get-AnonKeyFromSupabase ([string]$cfg.SUPABASE_DOCKER_DIR)
    $req = [System.Net.HttpWebRequest]::Create('http://127.0.0.1:8000/auth/v1/user')
    $req.Method = 'GET'
    $req.Timeout = 5000
    $req.Headers.Add('apikey', $anon)
    $req.Headers.Add('Authorization', "Bearer $token")
    $resp = $req.GetResponse()
    try {
      $code = [int]$resp.StatusCode
      return ($code -ge 200 -and $code -lt 300)
    } finally {
      $resp.Close()
    }
  } catch {
    return $false
  }
}

function Test-AppRequestSession {
  param([System.Net.HttpListenerRequest]$Req)
  return (Test-AppAccessToken -Token (Get-RequestBearerToken $Req))
}
