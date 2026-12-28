# Restaura app_state a partir de ZIP (backup do gestor) ou JSON (snapshot da pasta Dados).
# Apos gravar o blob, recria as tabelas normalizadas a partir do payload
# (sem isso o AcompOPMS parece vazio: leitura vem do SQL e o blob sozinho nao basta apos strip).
#
# Uso:
#   .\Restaurar-Tenant-Backup.ps1 -Path "C:\...\Backup AcompOPMS 28-11-2026.zip"
#   .\Restaurar-Tenant-Backup.ps1 -Path "C:\...\AcompOPMS-Snapshot-atual.json"

param(
  [Parameter(Mandatory = $true)]
  [string]$Path,
  [switch]$RestoreAcesso
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"

if (-not (Test-Path -LiteralPath $Path)) {
  throw "Arquivo nao encontrado: $Path"
}

$ext = [IO.Path]::GetExtension($Path).ToLowerInvariant()
$work = $null
$payloadJson = $null

try {
  if ($ext -eq '.zip') {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $work = Join-Path $env:TEMP ("acomp-restore-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $work | Out-Null
    [IO.Compression.ZipFile]::ExtractToDirectory($Path, $work)
    $appdataPath = Join-Path $work 'appdata.json'
    if (-not (Test-Path -LiteralPath $appdataPath)) {
      throw 'ZIP invalido: falta appdata.json (backup do gestor AcompOPMS).'
    }
    $payloadJson = [IO.File]::ReadAllText($appdataPath, [Text.UTF8Encoding]::new($false))
  }
  elseif ($ext -eq '.json') {
    $raw = [IO.File]::ReadAllText($Path, [Text.UTF8Encoding]::new($false))
    $obj = $raw | ConvertFrom-Json
    if ($null -ne $obj.data) {
      $payloadJson = ($obj.data | ConvertTo-Json -Depth 60 -Compress)
    }
    else {
      $payloadJson = ($obj | ConvertTo-Json -Depth 60 -Compress)
    }
  }
  elseif ($ext -eq '.csv') {
    $dir = Split-Path -Parent $Path
    $snap = Join-Path $dir 'AcompOPMS-Snapshot-atual.json'
    if (-not (Test-Path -LiteralPath $snap)) {
      throw 'O CSV e so para consulta no Excel. Nao ha snapshot JSON na pasta Dados. Use o ZIP do backup do gestor ou um AcompOPMS-Snapshot-atual.json.'
    }
    Write-Host "CSV selecionado — restaurando snapshot companheiro:`n  $snap"
    $raw = [IO.File]::ReadAllText($snap, [Text.UTF8Encoding]::new($false))
    $obj = $raw | ConvertFrom-Json
    if ($null -ne $obj.data) {
      $payloadJson = ($obj.data | ConvertTo-Json -Depth 60 -Compress)
    }
    else {
      $payloadJson = ($obj | ConvertTo-Json -Depth 60 -Compress)
    }
  }
  else {
    throw "Formato nao suportado: $ext (use .zip, .json ou .csv com snapshot)."
  }

  if (-not $payloadJson -or $payloadJson.Length -lt 10) {
    throw 'Payload de restauracao vazio ou invalido.'
  }

  # Valida JSON minimo + carimba restore (clientes substituem cache local).
  $check = $payloadJson | ConvertFrom-Json
  if (-not $check) { throw 'JSON de restauracao invalido.' }

  $restoreId = [guid]::NewGuid().ToString('N')
  $restoreAt = (Get-Date).ToUniversalTime().ToString('o')
  # Remove wipe antigo do backup e marca restore autoritativo.
  if ($check.PSObject.Properties['systemWipeId']) {
    $check.PSObject.Properties.Remove('systemWipeId')
  }
  if ($check.PSObject.Properties['systemWipeAt']) {
    $check.PSObject.Properties.Remove('systemWipeAt')
  }
  $check | Add-Member -NotePropertyName systemRestoreId -NotePropertyValue $restoreId -Force
  $check | Add-Member -NotePropertyName systemRestoreAt -NotePropertyValue $restoreAt -Force

  # Re-serializa sem round-trip profundo demais no PowerShell: usa o JSON original
  # e injeta os campos via jsonb no SQL (mais seguro para payloads grandes).
  $tag = 'acomp' + [guid]::NewGuid().ToString('N').Substring(0, 8)
  $dollarPayload = '$' + $tag + '$' + $payloadJson + '$' + $tag + '$'

  $tables = @(
    'pedidos_excluidos',
    'pedidos', 'pedido_planilha_envio', 'anexos', 'planilhas_livres', 'consumo_planilha',
    'app_kv', 'pedido_historico', 'chat_mensagens', 'reversoes', 'notificacoes',
    'processos_arquivados', 'clinicas', 'empresas', 'materiais', 'usuarios',
    'workflow_etapas', 'solemp', 'notas_fiscais', 'auditoria', 'medicamentos_precos'
  )

  $deleteBlocks = New-Object System.Text.StringBuilder
  foreach ($t in $tables) {
    [void]$deleteBlocks.AppendLine("  BEGIN")
    [void]$deleteBlocks.AppendLine("    DELETE FROM public.$t WHERE tenant_id = tid;")
    [void]$deleteBlocks.AppendLine("  EXCEPTION WHEN undefined_table THEN")
    [void]$deleteBlocks.AppendLine("    NULL;")
    [void]$deleteBlocks.AppendLine("  END;")
  }

  # Repovoa tabelas a partir do blob restaurado (leitura normalizada do app).
  $reseed = @"
  -- marca restore no payload
  UPDATE public.app_state
  SET payload = (
        (payload - 'systemWipeId' - 'systemWipeAt')
        || jsonb_build_object(
             'systemRestoreId', '$restoreId',
             'systemRestoreAt', '$restoreAt'
           )
      ),
      updated_at = now()
  WHERE tenant_id = tid;

  -- arrays com id
  INSERT INTO public.usuarios (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'usuarios', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.clinicas (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'clinicas', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.empresas (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'empresas', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.materiais (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'materiais', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.workflow_etapas (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'workflowEtapas', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.pedidos (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'pedidos', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.pedido_historico (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'historico', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.anexos (tenant_id, id, pedido_id, storage_path, data, updated_at)
  SELECT tid, e->>'id', e->>'pedidoId', e->>'storagePath', (e - 'conteudoBase64'), now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'arquivos', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE
    SET pedido_id = EXCLUDED.pedido_id,
        storage_path = EXCLUDED.storage_path,
        data = EXCLUDED.data,
        updated_at = now();

  INSERT INTO public.chat_mensagens (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'chatMensagens', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.reversoes (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'reversoes', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.notificacoes (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'notificacoes', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.processos_arquivados (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'processosArquivados', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.solemp (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'solemp', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.notas_fiscais (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'notasFiscais', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.auditoria (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'auditoria', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.medicamentos_precos (tenant_id, id, data, updated_at)
  SELECT tid, e->>'id', e, now()
  FROM jsonb_array_elements(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'medicamentosPrecos', '[]'::jsonb)) e
  WHERE nullif(e->>'id', '') IS NOT NULL
  ON CONFLICT (tenant_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  -- mapas por clinica / pedido
  INSERT INTO public.planilhas_livres (tenant_id, clinica_id, data, updated_at)
  SELECT tid, key, value, now()
  FROM jsonb_each(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'planilhasLivres', '{}'::jsonb)) AS t(key, value)
  WHERE nullif(key, '') IS NOT NULL
  ON CONFLICT (tenant_id, clinica_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.consumo_planilha (tenant_id, clinica_id, data, updated_at)
  SELECT tid, key, value, now()
  FROM jsonb_each(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'consumoPlanilha', '{}'::jsonb)) AS t(key, value)
  WHERE nullif(key, '') IS NOT NULL
  ON CONFLICT (tenant_id, clinica_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.pedido_planilha_envio (tenant_id, pedido_id, data, updated_at)
  SELECT tid, key, value, now()
  FROM jsonb_each(COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'pedidoPlanilhaEnvio', '{}'::jsonb)) AS t(key, value)
  WHERE nullif(key, '') IS NOT NULL
  ON CONFLICT (tenant_id, pedido_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  -- kv auxiliar
  INSERT INTO public.app_kv (tenant_id, key, data, updated_at)
  SELECT tid, 'credenciais', COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'credenciais', '{}'::jsonb), now()
  ON CONFLICT (tenant_id, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.app_kv (tenant_id, key, data, updated_at)
  SELECT tid, 'pedidosExcluidosIds', COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'pedidosExcluidosIds', '[]'::jsonb), now()
  ON CONFLICT (tenant_id, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now();

  INSERT INTO public.app_kv (tenant_id, key, data, updated_at)
  SELECT tid, 'tenantMeta', COALESCE((SELECT payload FROM public.app_state WHERE tenant_id = tid)->'tenantMeta', '{}'::jsonb), now()
  ON CONFLICT (tenant_id, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now();
"@

  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine('DO $$')
  [void]$sb.AppendLine('DECLARE')
  [void]$sb.AppendLine('  tid uuid;')
  [void]$sb.AppendLine('BEGIN')
  [void]$sb.AppendLine('  SELECT tenant_id INTO tid')
  [void]$sb.AppendLine('  FROM public.app_state')
  [void]$sb.AppendLine('  ORDER BY updated_at DESC NULLS LAST')
  [void]$sb.AppendLine('  LIMIT 1;')
  [void]$sb.AppendLine('')
  [void]$sb.AppendLine('  IF tid IS NULL THEN')
  [void]$sb.AppendLine("    RAISE EXCEPTION 'Nenhum tenant em app_state para restaurar.';")
  [void]$sb.AppendLine('  END IF;')
  [void]$sb.AppendLine('')
  [void]$sb.AppendLine('  UPDATE public.app_state')
  [void]$sb.AppendLine('  SET')
  [void]$sb.AppendLine("    payload = $dollarPayload::jsonb,")
  [void]$sb.AppendLine('    updated_at = now()')
  [void]$sb.AppendLine('  WHERE tenant_id = tid;')
  [void]$sb.AppendLine('')
  [void]$sb.Append($deleteBlocks.ToString())
  [void]$sb.AppendLine('')
  [void]$sb.AppendLine($reseed)
  [void]$sb.AppendLine('END;')
  [void]$sb.AppendLine('$$;')
  [void]$sb.AppendLine("SELECT 'ok';")
  $sql = $sb.ToString()

  Write-Host "==> Restaurando:`n  $Path"
  [void](Invoke-SupabaseSql $sql)
  if ($RestoreAcesso -and $work) {
    $acessoDir = Join-Path $work 'acesso'
    $stateDir = Join-Path (Get-ServidorRoot) 'state'
    if (Test-Path -LiteralPath $acessoDir) {
      New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
      foreach ($nome in @('usuarios-hnmd.json', 'setores-hnmd.json', 'gestor-config.json')) {
        $origem = Join-Path $acessoDir $nome
        if (Test-Path -LiteralPath $origem) {
          Copy-Item -LiteralPath $origem -Destination (Join-Path $stateDir $nome) -Force
        }
      }
      Write-Host 'Cadastro de acesso restaurado a partir do ZIP. As senhas continuam no pacote do servidor.'
    }
  }

  Write-Host 'Restauracao concluida (blob + tabelas). Atualize o AcompOPMS no navegador (F5).'
}
finally {
  if ($work -and (Test-Path -LiteralPath $work)) {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}
