-- Exclui TODOS os dados do sistema da organização do gestor (app_state + tabelas normalizadas).
-- Equivale ao Zerar-Dados-Sistema.ps1, mas chamável pelo app (Configurações do gestor).
-- Somente gestor/administrador/dono da organização (is_app_state_admin). Não remove contas
-- do Auth nem os cadastros HNMD do Dashboard. Estações devem dar F5 depois (systemWipeId).

create or replace function public.wipe_tenant_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_table text;
  v_tables text[] := array[
    'pedidos', 'pedido_planilha_envio', 'anexos', 'planilhas_livres', 'consumo_planilha',
    'app_kv', 'pedido_historico', 'chat_mensagens', 'reversoes', 'notificacoes',
    'processos_arquivados', 'clinicas', 'empresas', 'materiais', 'usuarios',
    'workflow_etapas', 'solemp', 'notas_fiscais', 'auditoria', 'medicamentos_precos'
  ];
  v_etapas jsonb := $etapas$[
    {"id":"etapa-solicitacao","chave":"SOLICITACAO","nome":"Solicitação da Clínica","ordem":1,"prazoDias":2,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CLINICA","ativo":true},
    {"id":"etapa-div_mat_auditoria","chave":"DIV_MAT_AUDITORIA","nome":"Auditoria","ordem":2,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"AUDITORIA","ativo":true},
    {"id":"etapa-div_mat_contabilidade_imh","chave":"DIV_MAT_CONTABILIDADE_IMH","nome":"IMH","ordem":3,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true},
    {"id":"etapa-div_mat_indenizado","chave":"DIV_MAT_INDENIZADO","nome":"Indenizado","ordem":4,"prazoDias":1,"alertaVencimentoDias":1,"prazoCorrecaoDias":3,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true},
    {"id":"etapa-div_mat_confeccao_solemp","chave":"DIV_MAT_CONFECCAO_SOLEMP","nome":"Confecção de Solemp","ordem":5,"prazoDias":3,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"CONFECCAO_SOLEMP","ativo":true},
    {"id":"etapa-div_mat_financas","chave":"DIV_MAT_FINANCAS","nome":"Aguardando NE","ordem":6,"prazoDias":4,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"FINANCEIRO","ativo":true},
    {"id":"etapa-div_mat_empenhado","chave":"DIV_MAT_EMPENHADO","nome":"Empenhado","ordem":7,"prazoDias":4,"alertaVencimentoDias":2,"prazoCorrecaoDias":3,"perfilResponsavel":"EMPENHADO","ativo":true}
  ]$etapas$::jsonb;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'Não autenticado';
  end if;

  select p.tenant_id into v_tenant
  from public.profiles p
  where p.id = v_uid;

  if v_tenant is null then
    select t.id into v_tenant
    from public.tenants t
    where t.owner_user_id = v_uid
    limit 1;
  end if;

  if v_tenant is null then
    raise exception 'Organização não encontrada para este usuário.';
  end if;

  if not public.is_app_state_admin(v_tenant) then
    raise exception 'Somente o gestor pode excluir os dados do sistema.';
  end if;

  v_payload :=
    jsonb_build_object(
      'systemWipeId', replace(gen_random_uuid()::text, '-', ''),
      'systemWipeAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'usuarios', '[]'::jsonb,
      'clinicas', '[]'::jsonb,
      'empresas', '[]'::jsonb,
      'materiais', '[]'::jsonb,
      'workflowEtapas', v_etapas,
      'pedidos', '[]'::jsonb,
      'solemp', '[]'::jsonb,
      'notasFiscais', '[]'::jsonb,
      'historico', '[]'::jsonb,
      'auditoria', '[]'::jsonb,
      'arquivos', '[]'::jsonb,
      'notificacoes', '[]'::jsonb,
      'reversoes', '[]'::jsonb
    )
    || jsonb_build_object(
      'credenciais', '{}'::jsonb,
      'consumoPlanilha', '{}'::jsonb,
      'planilhasLivres', '{}'::jsonb,
      'pedidoPlanilhaEnvio', '{}'::jsonb,
      'planilhaAnexosPorPedido', '{}'::jsonb,
      'processosArquivados', '[]'::jsonb,
      'pedidosExcluidosIds', '[]'::jsonb,
      'chatMensagens', '[]'::jsonb,
      'medicamentosPrecos', '[]'::jsonb
    );

  update public.app_state
  set payload = v_payload,
      updated_at = now()
  where tenant_id = v_tenant;

  foreach v_table in array v_tables
  loop
    begin
      execute format('delete from public.%I where tenant_id = $1', v_table) using v_tenant;
    exception
      when undefined_table then
        null;
    end;
  end loop;

  -- Mantém no servidor o fluxo padrão para os novos processos.
  if to_regclass('public.workflow_etapas') is not null then
    insert into public.workflow_etapas (tenant_id, id, data, updated_at)
    select v_tenant, e->>'id', e, now()
    from jsonb_array_elements(v_etapas) e;
  end if;
end;
$$;

revoke all on function public.wipe_tenant_data() from public;
grant execute on function public.wipe_tenant_data() to authenticated;
