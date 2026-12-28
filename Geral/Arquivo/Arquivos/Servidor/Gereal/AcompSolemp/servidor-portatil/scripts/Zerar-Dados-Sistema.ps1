# Zera app_state e tabelas normalizadas do tenant ativo (dados do sistema).
# Mantem cadastros HNMD do Dashboard. Clientes devem atualizar (F5) apos o wipe.
#
# Uso:
#   .\Zerar-Dados-Sistema.ps1

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_common.ps1"
. "$PSScriptRoot\Gestor-Config.ps1"

$wipeId = [guid]::NewGuid().ToString('N')
$wipeAt = (Get-Date).ToUniversalTime().ToString('o')

$emptyPayload = @"
{
  "systemWipeId": "$wipeId",
  "systemWipeAt": "$wipeAt",
  "usuarios": [],
  "clinicas": [],
  "empresas": [],
  "materiais": [],
  "workflowEtapas": [
    {"id":"etapa-solicitacao","chave":"SOLICITACAO","nome":"Solicitação da Clínica","ordem":1,"prazoDias":2,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CLINICA","ativo":true},
    {"id":"etapa-div_mat_auditoria","chave":"DIV_MAT_AUDITORIA","nome":"Auditoria","ordem":2,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"AUDITORIA","ativo":true},
    {"id":"etapa-div_mat_contabilidade_imh","chave":"DIV_MAT_CONTABILIDADE_IMH","nome":"IMH","ordem":3,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true},
    {"id":"etapa-div_mat_indenizado","chave":"DIV_MAT_INDENIZADO","nome":"Indenizado","ordem":4,"prazoDias":1,"alertaVencimentoDias":1,"prazoCorrecaoDias":3,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true},
    {"id":"etapa-div_mat_confeccao_solemp","chave":"DIV_MAT_CONFECCAO_SOLEMP","nome":"Confecção de Solemp","ordem":5,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CONFECCAO_SOLEMP","ativo":true},
    {"id":"etapa-div_mat_financas","chave":"DIV_MAT_FINANCAS","nome":"Aguardando NE","ordem":6,"prazoDias":4,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"FINANCEIRO","ativo":true},
    {"id":"etapa-div_mat_empenhado","chave":"DIV_MAT_EMPENHADO","nome":"Empenhado","ordem":7,"prazoDias":4,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"EMPENHADO","ativo":true}
  ],
  "pedidos": [],
  "solemp": [],
  "notasFiscais": [],
  "historico": [],
  "auditoria": [],
  "arquivos": [],
  "notificacoes": [],
  "reversoes": [],
  "credenciais": {},
  "consumoPlanilha": {},
  "planilhasLivres": {},
  "pedidoPlanilhaEnvio": {},
  "planilhaAnexosPorPedido": {},
  "processosArquivados": [],
  "pedidosExcluidosIds": [],
  "chatMensagens": [],
  "medicamentosPrecos": []
}
"@

# Compacta / valida
$emptyObj = $emptyPayload | ConvertFrom-Json
$payloadJson = ($emptyObj | ConvertTo-Json -Depth 40 -Compress)

$tables = @(
  'pedidos_excluidos', 'pedidos', 'pedido_planilha_envio', 'anexos', 'planilhas_livres', 'consumo_planilha',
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

$tag = 'acomp' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$dollarPayload = '$' + $tag + '$' + $payloadJson + '$' + $tag + '$'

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
[void]$sb.AppendLine("    RAISE EXCEPTION 'Nenhum tenant em app_state para zerar.';")
[void]$sb.AppendLine('  END IF;')
[void]$sb.AppendLine('')
[void]$sb.AppendLine('  UPDATE public.app_state')
[void]$sb.AppendLine('  SET')
[void]$sb.AppendLine("    payload = $dollarPayload::jsonb,")
[void]$sb.AppendLine('    updated_at = now()')
[void]$sb.AppendLine('  WHERE tenant_id = tid;')
[void]$sb.AppendLine('')
[void]$sb.Append($deleteBlocks.ToString())
[void]$sb.AppendLine('  IF to_regclass(''public.workflow_etapas'') IS NOT NULL THEN')
[void]$sb.AppendLine('    INSERT INTO public.workflow_etapas (tenant_id, id, data, updated_at)')
[void]$sb.AppendLine('    SELECT s.tenant_id, e->>''id'', e, now()')
[void]$sb.AppendLine('    FROM public.app_state s')
[void]$sb.AppendLine('    CROSS JOIN LATERAL jsonb_array_elements(s.payload->''workflowEtapas'') e')
[void]$sb.AppendLine('    WHERE s.tenant_id = tid;')
[void]$sb.AppendLine('  END IF;')
[void]$sb.AppendLine('END;')
[void]$sb.AppendLine('$$;')
[void]$sb.AppendLine("SELECT 'ok';")

Write-Host '==> Zerando dados do sistema (servidor / todos os usuarios do app)...'
[void](Invoke-SupabaseSql $sb.ToString())
Write-Host 'Dados zerados. Atualize o AcompOPMS no navegador (F5) em cada estacao.'
