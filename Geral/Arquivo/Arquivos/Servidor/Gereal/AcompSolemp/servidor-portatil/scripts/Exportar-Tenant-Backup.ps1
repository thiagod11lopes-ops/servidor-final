# Gera ZIP de backup do tenant (appdata.json + manifest.json) na pasta Downloads.
# Formato compativel com Restaurar-Tenant-Backup.ps1 / Carregar dados ZIP.
#
# Uso: .\Exportar-Tenant-Backup.ps1

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"

function Get-HydratedAppStatePayloadText {
  $name = 'supabase-db'
  docker inspect $name 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) { throw 'Container supabase-db nao esta em execucao. Inicie o servidor OMPS.' }

  $id = [guid]::NewGuid().ToString('N')
  $remote = "/tmp/acomp-backup-payload-$id.json"
  $remoteSql = "/tmp/acomp-backup-payload-$id.sql"
  $local = Join-Path $env:TEMP "acomp-backup-payload-$id.json"
  $tmpSql = Join-Path $env:TEMP "acomp-backup-payload-$id.sql"
  $utf8 = New-Object System.Text.UTF8Encoding $false
  try {
    $copySql = @"
CREATE TEMP TABLE acomp_backup_hydrated AS
WITH base AS (
  SELECT tenant_id, payload
  FROM public.app_state
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1
),
agg AS (
  SELECT
    b.payload
      || jsonb_build_object(
        'usuarios', COALESCE((SELECT jsonb_agg(u.data ORDER BY u.updated_at) FROM public.usuarios u WHERE u.tenant_id = b.tenant_id), '[]'::jsonb),
        'clinicas', COALESCE((SELECT jsonb_agg(c.data ORDER BY c.updated_at) FROM public.clinicas c WHERE c.tenant_id = b.tenant_id), '[]'::jsonb),
        'empresas', COALESCE((SELECT jsonb_agg(e.data ORDER BY e.updated_at) FROM public.empresas e WHERE e.tenant_id = b.tenant_id), '[]'::jsonb),
        'materiais', COALESCE((SELECT jsonb_agg(m.data ORDER BY m.updated_at) FROM public.materiais m WHERE m.tenant_id = b.tenant_id), '[]'::jsonb),
        'pedidos', COALESCE((SELECT jsonb_agg(p.data ORDER BY p.updated_at) FROM public.pedidos p WHERE p.tenant_id = b.tenant_id), '[]'::jsonb),
        'historico', COALESCE((SELECT jsonb_agg(h.data ORDER BY h.updated_at) FROM public.pedido_historico h WHERE h.tenant_id = b.tenant_id), '[]'::jsonb),
        'workflowEtapas', COALESCE((SELECT jsonb_agg(w.data ORDER BY w.updated_at) FROM public.workflow_etapas w WHERE w.tenant_id = b.tenant_id), '[]'::jsonb),
        'arquivos', COALESCE((SELECT jsonb_agg(a.data ORDER BY a.updated_at) FROM public.anexos a WHERE a.tenant_id = b.tenant_id), '[]'::jsonb),
        'chatMensagens', COALESCE((SELECT jsonb_agg(ch.data ORDER BY ch.updated_at) FROM public.chat_mensagens ch WHERE ch.tenant_id = b.tenant_id), '[]'::jsonb),
        'reversoes', COALESCE((SELECT jsonb_agg(r.data ORDER BY r.updated_at) FROM public.reversoes r WHERE r.tenant_id = b.tenant_id), '[]'::jsonb),
        'notificacoes', COALESCE((SELECT jsonb_agg(n.data ORDER BY n.updated_at) FROM public.notificacoes n WHERE n.tenant_id = b.tenant_id), '[]'::jsonb),
        'processosArquivados', COALESCE((SELECT jsonb_agg(pa.data ORDER BY pa.updated_at) FROM public.processos_arquivados pa WHERE pa.tenant_id = b.tenant_id), '[]'::jsonb),
        'solemp', COALESCE((SELECT jsonb_agg(s.data ORDER BY s.updated_at) FROM public.solemp s WHERE s.tenant_id = b.tenant_id), '[]'::jsonb),
        'notasFiscais', COALESCE((SELECT jsonb_agg(nf.data ORDER BY nf.updated_at) FROM public.notas_fiscais nf WHERE nf.tenant_id = b.tenant_id), '[]'::jsonb),
        'pedidoPlanilhaEnvio', COALESCE((
          SELECT jsonb_object_agg(ppe.pedido_id, ppe.data)
          FROM public.pedido_planilha_envio ppe
          WHERE ppe.tenant_id = b.tenant_id
        ), '{}'::jsonb),
        'planilhasLivres', COALESCE((
          SELECT jsonb_object_agg(pl.clinica_id, pl.data)
          FROM public.planilhas_livres pl
          WHERE pl.tenant_id = b.tenant_id
        ), COALESCE(b.payload->'planilhasLivres', '{}'::jsonb)),
        'auditoria', COALESCE((SELECT jsonb_agg(au.data ORDER BY au.updated_at) FROM public.auditoria au WHERE au.tenant_id = b.tenant_id), '[]'::jsonb),
        'medicamentosPrecos', COALESCE((SELECT jsonb_agg(mp.data ORDER BY mp.updated_at) FROM public.medicamentos_precos mp WHERE mp.tenant_id = b.tenant_id), '[]'::jsonb),
        'consumoPlanilha', COALESCE((
          SELECT jsonb_object_agg(cp.clinica_id, cp.data)
          FROM public.consumo_planilha cp
          WHERE cp.tenant_id = b.tenant_id
        ), COALESCE(b.payload->'consumoPlanilha', '{}'::jsonb))
      ) AS hydrated
    FROM base b
  )
SELECT hydrated::text AS body FROM agg;
\copy (SELECT body FROM acomp_backup_hydrated) TO '$remote'
"@
    [IO.File]::WriteAllText($tmpSql, $copySql, $utf8)
    docker cp $tmpSql "${name}:$remoteSql" 1>$null
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao copiar SQL para o container supabase-db.' }
    $p = Start-Process -FilePath 'docker' -ArgumentList @(
      'exec', '-e', 'PGCLIENTENCODING=UTF8', $name,
      'psql', '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-f', $remoteSql
    ) -Wait -PassThru -NoNewWindow
    if ($p.ExitCode -ne 0) { throw 'Falha ao ler app_state hidratado para backup.' }
    docker cp "${name}:$remote" $local 1>$null
    $raw = [IO.File]::ReadAllText($local, $utf8).Trim()
    if (-not $raw) { throw 'app_state vazio — nada para backup.' }
    return $raw
  }
  finally {
    docker exec $name rm -f $remote $remoteSql 1>$null 2>$null
    Remove-Item $local, $tmpSql -Force -ErrorAction SilentlyContinue
  }
}

function Get-ActiveTenantIdText {
  . "$PSScriptRoot\Gestor-Config.ps1"
  try {
    $out = Invoke-SupabaseSql @"
SELECT tenant_id::text
FROM public.app_state
ORDER BY updated_at DESC NULLS LAST
LIMIT 1;
"@
    $line = @($out) | Where-Object { $_ -and $_.Trim() -ne '' } | Select-Object -First 1
    if ($line) { return [string]$line.Trim() }
  } catch { }
  return $null
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$appDataJson = Get-HydratedAppStatePayloadText
$tenantId = Get-ActiveTenantIdText

# Evita ZIP "vazio" (apos wipe) que depois parece nao carregar no AcompOPMS.
try {
  $probe = $appDataJson | ConvertFrom-Json
  $nPedidos = @($probe.pedidos).Count
  $nUsuarios = @($probe.usuarios).Count
  $nClinicas = @($probe.clinicas).Count
  $nPlanilhas = 0
  try { $nPlanilhas = @($probe.planilhasLivres.PSObject.Properties).Count } catch { }
  if (($nPedidos + $nUsuarios + $nClinicas + $nPlanilhas) -eq 0) {
    throw 'Nada util para backup (sistema vazio). Cadastre dados ou restaure um ZIP completo antes de exportar.'
  }
} catch {
  if ("$($_.Exception.Message)" -match 'Nada util para backup') { throw }
}

$orgCode = $null
try {
  if ($appDataJson -match '"orgCode"\s*:\s*"([^"]*)"') {
    $orgCode = $Matches[1]
  }
} catch { }

$now = Get-Date
$stamp = '{0:dd}-{0:MM}-{0:yyyy}' -f $now
$fileName = "Backup AcompOPMS $stamp.zip"

$downloads = [Environment]::GetFolderPath('UserProfile')
if ($downloads) { $downloads = Join-Path $downloads 'Downloads' }
if (-not $downloads -or -not (Test-Path -LiteralPath $downloads)) {
  $downloads = [Environment]::GetFolderPath('Desktop')
}
if (-not $downloads -or -not (Test-Path -LiteralPath $downloads)) {
  throw 'Pasta Downloads nao encontrada.'
}

$destZip = Join-Path $downloads $fileName
if (Test-Path -LiteralPath $destZip) {
  $stamp2 = '{0:dd}-{0:MM}-{0:yyyy} {0:HH}-{0:mm}-{0:ss}' -f $now
  $fileName = "Backup AcompOPMS $stamp2.zip"
  $destZip = Join-Path $downloads $fileName
}

$manifest = [ordered]@{
  format     = 'acomp-tenant-backup-v1'
  version    = 'v15'
  exportedAt = $now.ToUniversalTime().ToString('o')
  tenantId   = $tenantId
  orgCode    = $orgCode
}
$manifestJson = ($manifest | ConvertTo-Json -Compress)

$work = Join-Path $env:TEMP ("acomp-backup-zip-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
try {
  [IO.File]::WriteAllText((Join-Path $work 'appdata.json'), $appDataJson, $utf8NoBom)
  [IO.File]::WriteAllText((Join-Path $work 'manifest.json'), $manifestJson, $utf8NoBom)

  $stateDir = Join-Path (Get-ServidorRoot) 'state'
  $acessoDir = Join-Path $work 'acesso'
  New-Item -ItemType Directory -Force -Path $acessoDir | Out-Null
  foreach ($nome in @('usuarios-hnmd.json', 'setores-hnmd.json', 'gestor-config.json')) {
    $origem = Join-Path $stateDir $nome
    if (Test-Path -LiteralPath $origem) {
      Copy-Item -LiteralPath $origem -Destination (Join-Path $acessoDir $nome) -Force
    }
  }

  if (Test-Path -LiteralPath $destZip) {
    Remove-Item -LiteralPath $destZip -Force
  }
  [IO.Compression.ZipFile]::CreateFromDirectory($work, $destZip, [IO.Compression.CompressionLevel]::Optimal, $false)
}
finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

try {
  $parent = Split-Path (Get-ServidorRoot) -Parent
  $dados = Join-Path $parent 'Dados'
  if (-not (Test-Path -LiteralPath $dados)) {
    New-Item -ItemType Directory -Force -Path $dados | Out-Null
  }
  Copy-Item -LiteralPath $destZip -Destination (Join-Path $dados $fileName) -Force
} catch { }

Write-Host ("Backup salvo:`n  {0}" -f $destZip)
