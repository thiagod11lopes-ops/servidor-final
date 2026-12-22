# Auditoria de acessos HNMD — gravação e consulta no Postgres local.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"

function Get-AccessAuditSqlPath {
  return (Join-Path (Get-ServidorRoot) 'sql\access_audit_log.sql')
}

function Ensure-AccessAuditLog {
  # docker+psql por request deixava o Dashboard lento; cacheia após a 1ª aplicação
  if ($script:AccessAuditEnsured) { return $true }
  # Runspaces do Dashboard compartilham o flag (nao reaplica o SQL em cada um).
  if ($script:DashShared -and $script:DashShared.AuditEnsured) {
    $script:AccessAuditEnsured = $true
    return $true
  }
  $sqlPath = Get-AccessAuditSqlPath
  if (-not (Test-Path -LiteralPath $sqlPath)) {
    throw "SQL de auditoria nao encontrado: $sqlPath"
  }
  $sql = [System.IO.File]::ReadAllText($sqlPath, [System.Text.UTF8Encoding]::new($false))
  [void](Invoke-SupabaseSql $sql)
  $script:AccessAuditEnsured = $true
  if ($script:DashShared) { $script:DashShared.AuditEnsured = $true }
  return $true
}

function Escape-SqlLiteral([string]$Value) {
  return ([string]$Value).Replace("'", "''")
}

function Add-AccessAuditEvent {
  param(
    [Parameter(Mandatory = $true)][string]$Event,
    [string]$Codigo = '',
    [string]$SetorNome = '',
    [string]$PessoaNome = '',
    [string]$AuthEmail = '',
    [string]$UserId = '',
    [bool]$Success = $true,
    [string]$Detail = '',
    [string]$ClientIp = '',
    [string]$UserAgent = ''
  )

  $ev = ([string]$Event).Trim().ToLowerInvariant()
  $allowed = @('login_ok', 'login_fail', 'logout', 'password_change', 'user_register', 'user_update', 'user_remove')
  if ($allowed -notcontains $ev) {
    throw "Evento de auditoria invalido: $Event"
  }

  try { [void](Ensure-AccessAuditLog) } catch { }

  $codigo = ([string]$Codigo).Trim()
  $setor = ([string]$SetorNome).Trim()
  $pessoa = ([string]$PessoaNome).Trim()
  $email = ([string]$AuthEmail).Trim()
  $detail = ([string]$Detail).Trim()
  if ($detail.Length -gt 400) { $detail = $detail.Substring(0, 400) }
  $ip = ([string]$ClientIp).Trim()
  $ua = ([string]$UserAgent).Trim()
  if ($ua.Length -gt 400) { $ua = $ua.Substring(0, 400) }

  $uidSql = 'NULL'
  if ([string]$UserId -match '^[0-9a-fA-F-]{36}$') {
    $uidSql = ("'{0}'::uuid" -f $UserId)
  }

  $successSql = if ($Success) { 'TRUE' } else { 'FALSE' }
  $ipSql = if ($ip) { ("'{0}'" -f (Escape-SqlLiteral $ip)) } else { 'NULL' }
  $uaSql = if ($ua) { ("'{0}'" -f (Escape-SqlLiteral $ua)) } else { 'NULL' }

  $sql = @"
INSERT INTO public.access_audit_log (
  event, codigo, setor_nome, pessoa_nome, auth_email, user_id, success, detail, client_ip, user_agent
) VALUES (
  '$(Escape-SqlLiteral $ev)',
  '$(Escape-SqlLiteral $codigo)',
  '$(Escape-SqlLiteral $setor)',
  '$(Escape-SqlLiteral $pessoa)',
  '$(Escape-SqlLiteral $email)',
  $uidSql,
  $successSql,
  '$(Escape-SqlLiteral $detail)',
  $ipSql,
  $uaSql
)
RETURNING id::text;
"@
  $rows = @(Invoke-SupabaseSql $sql)
  return @{
    ok = $true
    id = if ($rows.Count -gt 0) { [string]$rows[0] } else { '' }
  }
}

function Get-AccessAuditEvents {
  param(
    [string]$Codigo = '',
    [string]$Setor = '',
    [string]$Pessoa = '',
    # Evita conflito com a variável automática $Event do PowerShell
    [Alias('Event')][string]$EventName = '',
    [string]$From = '',
    [string]$To = '',
    [bool]$OnlySwaps = $false,
    [int]$Limit = 300
  )

  try { [void](Ensure-AccessAuditLog) } catch {
    return @{
      items = @()
      error = $_.Exception.Message
    }
  }

  $lim = [Math]::Max(1, [Math]::Min(2000, $Limit))
  $where = New-Object System.Collections.Generic.List[string]
  $where.Add('1=1')

  if ($Codigo) {
    $c = Escape-SqlLiteral ($Codigo.Trim())
    $where.Add("codigo = '$c'")
  }
  if ($Setor) {
    $s = Escape-SqlLiteral $Setor.Trim()
    $where.Add("setor_nome = '$s'")
  }
  if ($Pessoa) {
    $p = Escape-SqlLiteral $Pessoa.Trim()
    $where.Add("pessoa_nome ILIKE '%' || '$p' || '%'")
  }
  $eventFilter = ([string]$EventName).Trim().ToLowerInvariant()
  if ($eventFilter) {
    $e = Escape-SqlLiteral $eventFilter
    $where.Add("event = '$e'")
  }
  if ($OnlySwaps) {
    $where.Add("event IN ('password_change', 'user_register', 'user_update', 'user_remove')")
  }
  if ($From) {
    $f = Escape-SqlLiteral $From.Trim()
    $where.Add("occurred_at >= ('$f')::timestamptz")
  }
  if ($To) {
    $t = Escape-SqlLiteral $To.Trim()
    $where.Add("occurred_at < (('$t')::date + INTERVAL '1 day')")
  }

  $sql = @"
SELECT
  id::text,
  to_char(occurred_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'),
  event,
  codigo,
  setor_nome,
  pessoa_nome,
  auth_email,
  coalesce(user_id::text, ''),
  CASE WHEN success THEN '1' ELSE '0' END,
  detail,
  coalesce(client_ip, ''),
  coalesce(user_agent, '')
FROM public.access_audit_log
WHERE $($where -join ' AND ')
ORDER BY occurred_at DESC
LIMIT $lim;
"@

  try {
    $rows = @(Invoke-SupabaseSql $sql)
  } catch {
    return @{
      items = @()
      error = $_.Exception.Message
    }
  }

  $items = @()
  foreach ($line in $rows) {
    $parts = [string]$line -split '\|', 12
    if ($parts.Count -lt 6) { continue }
    $ev = [string]$parts[2]
    $items += [pscustomobject]@{
      id         = [string]$parts[0]
      occurredAt = [string]$parts[1]
      event      = $ev
      codigo     = [string]$parts[3]
      setorNome  = [string]$parts[4]
      pessoaNome = [string]$parts[5]
      authEmail  = [string]$parts[6]
      userId     = [string]$parts[7]
      success    = ([string]$parts[8] -eq '1')
      detail     = [string]$parts[9]
      clientIp   = [string]$parts[10]
      userAgent  = [string]$parts[11]
      isSwap     = ($ev -in @('password_change', 'user_register', 'user_update', 'user_remove'))
    }
  }

  return @{
    items = @($items)
    error = ''
  }
}

function Get-AccessAuditFacets {
  try { [void](Ensure-AccessAuditLog) } catch {
    return @{
      codigos = @()
      setores = @()
      pessoas = @()
      error = $_.Exception.Message
    }
  }

  $sql = @"
SELECT kind, value FROM (
  SELECT 'codigo'::text AS kind, codigo AS value
  FROM public.access_audit_log
  WHERE coalesce(nullif(btrim(codigo), ''), '') <> ''
  GROUP BY codigo
  UNION ALL
  SELECT 'setor'::text, setor_nome
  FROM public.access_audit_log
  WHERE coalesce(nullif(btrim(setor_nome), ''), '') <> ''
  GROUP BY setor_nome
  UNION ALL
  SELECT 'pessoa'::text, pessoa_nome
  FROM public.access_audit_log
  WHERE coalesce(nullif(btrim(pessoa_nome), ''), '') <> ''
  GROUP BY pessoa_nome
) q
ORDER BY kind, value;
"@

  $codigos = New-Object System.Collections.Generic.List[string]
  $setores = New-Object System.Collections.Generic.List[string]
  $pessoas = New-Object System.Collections.Generic.List[string]

  try {
    $rows = @(Invoke-SupabaseSql $sql)
    foreach ($line in $rows) {
      $parts = [string]$line -split '\|', 2
      if ($parts.Count -lt 2) { continue }
      $kind = [string]$parts[0]
      $value = [string]$parts[1]
      if (-not $value) { continue }
      switch ($kind) {
        'codigo' { if (-not $codigos.Contains($value)) { [void]$codigos.Add($value) } }
        'setor'  { if (-not $setores.Contains($value)) { [void]$setores.Add($value) } }
        'pessoa' { if (-not $pessoas.Contains($value)) { [void]$pessoas.Add($value) } }
      }
    }
  } catch {
    return @{
      codigos = @()
      setores = @()
      pessoas = @()
      error = $_.Exception.Message
    }
  }

  return @{
    codigos = @($codigos)
    setores = @($setores)
    pessoas = @($pessoas)
    error = ''
  }
}

function Format-AccessAuditCsv($Items) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine('occurred_at;event;codigo;setor_nome;pessoa_nome;success;detail;client_ip;auth_email')
  foreach ($it in @($Items)) {
    $cols = @(
      $it.occurredAt,
      $it.event,
      $it.codigo,
      $it.setorNome,
      $it.pessoaNome,
      $(if ($it.success) { '1' } else { '0' }),
      $it.detail,
      $it.clientIp,
      $it.authEmail
    ) | ForEach-Object {
      $v = [string]$_
      if ($v -match '[;"\r\n]') { '"' + $v.Replace('"', '""') + '"' } else { $v }
    }
    [void]$sb.AppendLine(($cols -join ';'))
  }
  return $sb.ToString()
}
