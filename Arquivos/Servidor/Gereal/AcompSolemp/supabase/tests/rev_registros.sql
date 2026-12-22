-- Teste: rev por registro (duas sessões simuladas). Tudo em transação com ROLLBACK.
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/rev_registros.sql
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

insert into auth.users (id, email, aud, role) values
 ('dddddddd-0000-0000-0000-000000000001','gestor-r@example.invalid','authenticated','authenticated'),
 ('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid','authenticated','authenticated'),
 ('dddddddd-0000-0000-0000-000000000003','sessao-b@example.invalid','authenticated','authenticated'),
 ('dddddddd-0000-0000-0000-000000000004','fora-r@example.invalid','authenticated','authenticated');
insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('cccccccc-0000-0000-0000-000000000001','R-A','dddddddd-0000-0000-0000-000000000001','gestor-r@example.invalid');
insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('dddddddd-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','owner-r','gestor-r@example.invalid','GESTOR'),
 ('dddddddd-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000001','a-r','sessao-a@example.invalid','ADMINISTRADOR'),
 ('dddddddd-0000-0000-0000-000000000003','cccccccc-0000-0000-0000-000000000001','b-r','sessao-b@example.invalid','ADMINISTRADOR');

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  if p_uid is null then perform set_config('request.jwt.claims', '', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
  end if;
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- ---- 1) Catálogo
create temp table t_tabs as
select unnest(array[
  'app_state','pedidos','pedido_planilha_envio','consumo_planilha','app_kv',
  'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
  'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
  'auditoria','medicamentos_precos']) as t;
insert into t_res
select 'coluna rev bigint not null default 1 em ' || t, exists (
  select 1 from information_schema.columns c
  where c.table_schema='public' and c.table_name=t and c.column_name='rev'
    and c.data_type='bigint' and c.is_nullable='NO' and c.column_default='1')
from t_tabs;
insert into t_res
select 'coluna updated_by uuid em ' || t, exists (
  select 1 from information_schema.columns c
  where c.table_schema='public' and c.table_name=t and c.column_name='updated_by' and c.data_type='uuid')
from t_tabs;
insert into t_res
select 'trigger rev_bump_row em ' || t, exists (
  select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'rev_bump_row' and not g.tgisinternal)
from t_tabs;
insert into t_res values ('planilhas_livres tem rev e updated_by', (
  select count(*) = 2 from information_schema.columns where table_schema='public' and table_name='planilhas_livres' and column_name in ('rev','updated_by')));
insert into t_res values ('save_rows_with_rev: authenticated sim, anon nao',
  has_function_privilege('authenticated','public.save_rows_with_rev(uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.save_rows_with_rev(uuid,text,jsonb)','EXECUTE'));
insert into t_res values ('save_app_state_for_tenant (4 args): authenticated sim, anon nao',
  has_function_privilege('authenticated','public.save_app_state_for_tenant(uuid,text,jsonb,bigint)','EXECUTE')
  and not has_function_privilege('anon','public.save_app_state_for_tenant(uuid,text,jsonb,bigint)','EXECUTE'));
insert into t_res values ('nao existe a versao de 3 args (sem ambiguidade)',
  to_regprocedure('public.save_app_state_for_tenant(uuid,text,jsonb)') is null);
insert into t_res values ('save_rows_with_rev usa FOR UPDATE',
  position('for update' in lower(pg_get_functiondef('public.save_rows_with_rev(uuid,text,jsonb)'::regprocedure))) > 0);
insert into t_res values ('save_app_state_for_tenant usa FOR UPDATE',
  position('for update' in lower(pg_get_functiondef('public.save_app_state_for_tenant(uuid,text,jsonb,bigint)'::regprocedure))) > 0);

-- ---- 2) Linhas: duas sessões
do $$
declare
  t constant uuid := 'cccccccc-0000-0000-0000-000000000001';
  r record; v_rev bigint; v_n int; v_ok boolean; v_by uuid; v_ts timestamptz; v_ts2 timestamptz;
begin
  -- Sessão A cria (base_rev 0 = não existe)
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":1},"base_rev":0}]'::jsonb);
  insert into t_res values ('A cria p1 (base_rev 0) => ok rev 1', r.status='ok' and r.rev=1 and r.data is null);
  reset role;
  select updated_by into v_by from public.pedidos where tenant_id=t and id='p1';
  insert into t_res values ('updated_by = sessao A na criacao', v_by = 'dddddddd-0000-0000-0000-000000000002');

  -- Sessões A e B leram rev 1. A grava primeiro.
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":2,"por":"A"},"base_rev":1}]'::jsonb);
  insert into t_res values ('A grava com rev 1 => ok rev 2', r.status='ok' and r.rev=2);
  reset role;

  -- B tenta com rev antiga (1)
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000003','sessao-b@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":3,"por":"B"},"base_rev":1}]'::jsonb);
  insert into t_res values ('B com rev antiga => conflict', r.status='conflict');
  insert into t_res values ('conflict devolve rev atual (2) e dados de A', r.rev=2 and r.data->>'por'='A');
  reset role;
  insert into t_res values ('conflict NAO gravou (continua o dado de A)', (select data->>'por' from public.pedidos where tenant_id=t and id='p1') = 'A');

  -- B regrava com a rev correta
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000003','sessao-b@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":3,"por":"B"},"base_rev":2}]'::jsonb);
  insert into t_res values ('B com rev correta (2) => ok rev 3', r.status='ok' and r.rev=3);
  reset role;
  select updated_by into v_by from public.pedidos where tenant_id=t and id='p1';
  insert into t_res values ('updated_by = sessao B apos grava-la', v_by = 'dddddddd-0000-0000-0000-000000000003');

  -- Sem base_rev: comportamento antigo (último grava)
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":4}}]'::jsonb);
  insert into t_res values ('sem base_rev grava (ok, rev 4)', r.status='ok' and r.rev=4);

  -- base_rev 0 em linha existente => conflict
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p1","data":{"id":"p1","v":5},"base_rev":0}]'::jsonb);
  insert into t_res values ('base_rev 0 em linha existente => conflict rev 4', r.status='conflict' and r.rev=4);

  -- base_rev > 0 em linha inexistente => conflict rev 0
  select * into r from public.save_rows_with_rev(t,'pedidos','[{"id":"p-excluido","data":{"id":"p-excluido"},"base_rev":3}]'::jsonb);
  insert into t_res values ('base_rev>0 em linha inexistente => conflict rev 0 data null', r.status='conflict' and r.rev=0 and r.data is null);
  reset role;

  -- Lote misto: uma ok e uma conflict
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000003','sessao-b@example.invalid');
  set local role authenticated;
  select count(*) filter (where status='ok'), count(*) filter (where status='conflict') into v_n, v_rev
  from public.save_rows_with_rev(t,'pedidos',
    '[{"id":"p1","data":{"id":"p1","v":9},"base_rev":1},{"id":"p2","data":{"id":"p2"},"base_rev":0}]'::jsonb);
  insert into t_res values ('lote misto: 1 ok + 1 conflict', v_n = 1 and v_rev = 1);
  reset role;

  -- Mesmo conteúdo => rev e updated_at não mudam (RPC antiga)
  select rev, updated_at into v_rev, v_ts from public.pedidos where tenant_id=t and id='p2';
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  perform public.sync_pedidos_from_appdata(t,'[{"id":"p2"}]'::jsonb,'{}'::jsonb);
  reset role;
  select rev, updated_at into v_n, v_ts2 from public.pedidos where tenant_id=t and id='p2';
  insert into t_res values ('regravar o mesmo conteudo nao muda rev nem updated_at', v_n = v_rev and v_ts2 = v_ts);

  -- RPC antiga com conteúdo novo => rev sobe
  set local role authenticated;
  perform public.sync_pedidos_from_appdata(t,'[{"id":"p2","novo":true}]'::jsonb,'{}'::jsonb);
  reset role;
  select rev into v_n from public.pedidos where tenant_id=t and id='p2';
  insert into t_res values ('sync_pedidos antigo com dado novo => rev sobe (2)', v_n = 2);

  -- Domínio via RPC antiga também sobe rev
  set local role authenticated;
  perform public.sync_domain_rows_from_appdata(t,'clinicas','[{"id":"c1","data":{"nome":"X"}}]'::jsonb);
  perform public.sync_domain_rows_from_appdata(t,'clinicas','[{"id":"c1","data":{"nome":"Y"}}]'::jsonb);
  reset role;
  select rev into v_n from public.clinicas where tenant_id=t and id='c1';
  insert into t_res values ('sync_domain antigo: rev sobe a cada mudanca (2)', v_n = 2);

  -- Outras tabelas pela RPC nova
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'pedido_planilha_envio','[{"id":"p1","data":{"a":1},"base_rev":0}]'::jsonb);
  insert into t_res values ('pedido_planilha_envio (pk pedido_id) ok', r.status='ok' and r.rev=1);
  select * into r from public.save_rows_with_rev(t,'pedido_planilha_envio','[{"id":"p1","data":{"a":2},"base_rev":0}]'::jsonb);
  insert into t_res values ('pedido_planilha_envio base_rev 0 duplicado => conflict', r.status='conflict' and r.data->>'a'='1');
  select * into r from public.save_rows_with_rev(t,'consumo_planilha','[{"id":"cl1","data":{"q":1},"base_rev":0}]'::jsonb);
  insert into t_res values ('consumo_planilha (pk clinica_id) ok', r.status='ok' and r.rev=1);
  select * into r from public.save_rows_with_rev(t,'anexos',
    '[{"id":"an1","pedido_id":"p1","data":{"id":"an1","pedidoId":"p1","storagePath":"x/y","conteudoBase64":"AAAA"},"base_rev":0}]'::jsonb);
  insert into t_res values ('anexos ok', r.status='ok' and r.rev=1);
  reset role;
  insert into t_res values ('anexos: base64 removido e colunas preenchidas', exists (
    select 1 from public.anexos where tenant_id=t and id='an1' and pedido_id='p1' and storage_path='x/y' and not (data ? 'conteudoBase64')));
  set local role authenticated;
  select * into r from public.save_rows_with_rev(t,'anexos','[{"id":"an1","data":{"id":"an1","z":1},"base_rev":99}]'::jsonb);
  insert into t_res values ('anexos com rev errada => conflict', r.status='conflict' and r.rev=1);
  reset role;
end $$;

-- ---- 3) Permissões
do $$
declare t constant uuid := 'cccccccc-0000-0000-0000-000000000001'; v1 boolean := false; v2 boolean := false; v3 boolean := false; v4 boolean := false;
begin
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000004','fora-r@example.invalid');
  set local role authenticated;
  begin perform * from public.save_rows_with_rev(t,'pedidos','[{"id":"x","data":{}}]'::jsonb);
  exception when others then v1 := true; end;
  begin perform * from public.save_app_state_for_tenant(t,'v1','{}'::jsonb,0);
  exception when others then v2 := true; end;
  reset role;
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000002','sessao-a@example.invalid');
  set local role authenticated;
  begin perform * from public.save_rows_with_rev(t,'app_kv','[{"id":"x","data":{}}]'::jsonb);
  exception when others then v3 := true; end;
  begin perform * from public.save_rows_with_rev(t,'profiles','[{"id":"x","data":{}}]'::jsonb);
  exception when others then v4 := true; end;
  reset role;
  insert into t_res values ('usuario de fora nao grava linhas', v1);
  insert into t_res values ('usuario de fora nao grava app_state', v2);
  insert into t_res values ('tabela app_kv fora da allowlist da RPC', v3);
  insert into t_res values ('tabela profiles fora da allowlist da RPC', v4);
  begin
    set local role anon;
    perform * from public.save_rows_with_rev(t,'pedidos','[]'::jsonb);
    insert into t_res values ('anon nao executa save_rows_with_rev', false);
  exception when insufficient_privilege then
    reset role;
    insert into t_res values ('anon nao executa save_rows_with_rev', true);
  end;
end $$;

-- ---- 4) app_state
do $$
declare
  t constant uuid := 'cccccccc-0000-0000-0000-000000000001';
  r record; v_rev bigint; v_by uuid;
begin
  -- Sem p_expected_rev (chamada de 3 args, como o frontend atual): continua funcionando
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000001','gestor-r@example.invalid');
  set local role authenticated;
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":1}'::jsonb);
  insert into t_res values ('app_state: 3 args (sem rev) cria => ok rev 1', r.result_status='ok' and r.result_rev=1);
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":2}'::jsonb);
  insert into t_res values ('app_state: 3 args (sem rev) atualiza => ok rev 2', r.result_status='ok' and r.result_rev=2);
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":2}'::jsonb);
  insert into t_res values ('app_state: mesmo payload nao sobe rev (2)', r.result_status='ok' and r.result_rev=2);

  -- Duas sessões com rev 2
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":3}'::jsonb, 2);
  insert into t_res values ('app_state: sessao 1 com rev 2 => ok rev 3', r.result_status='ok' and r.result_rev=3 and r.result_payload is null);
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":4}'::jsonb, 2);
  insert into t_res values ('app_state: sessao 2 com rev 2 (antiga) => conflict', r.result_status='conflict');
  insert into t_res values ('app_state: conflict devolve rev 3 e payload atual', r.result_rev=3 and r.result_payload->>'a'='3');
  reset role;
  insert into t_res values ('app_state: conflict nao gravou', (select payload->>'a' from public.app_state where tenant_id=t) = '3');
  select rev, updated_by into v_rev, v_by from public.app_state where tenant_id=t;
  insert into t_res values ('app_state: rev 3 e updated_by = gestor', v_rev=3 and v_by='dddddddd-0000-0000-0000-000000000001');

  -- expected 0 com linha existente => conflict
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000001','gestor-r@example.invalid');
  set local role authenticated;
  select * into r from public.save_app_state_for_tenant(t,'v1','{"a":5}'::jsonb, 0);
  insert into t_res values ('app_state: expected 0 com linha existente => conflict', r.result_status='conflict' and r.result_rev=3);
  reset role;

  -- Criação condicional num tenant sem app_state
  insert into auth.users (id, email, aud, role) values ('dddddddd-0000-0000-0000-000000000009','g2-r@example.invalid','authenticated','authenticated');
  insert into public.tenants (id, org_code, owner_user_id, owner_email)
  values ('cccccccc-0000-0000-0000-000000000002','R-B','dddddddd-0000-0000-0000-000000000009','g2-r@example.invalid');
  insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
  values ('dddddddd-0000-0000-0000-000000000009','cccccccc-0000-0000-0000-000000000002','owner-r2','g2-r@example.invalid','GESTOR');
  perform pg_temp.as_user('dddddddd-0000-0000-0000-000000000009','g2-r@example.invalid');
  set local role authenticated;
  select * into r from public.save_app_state_for_tenant('cccccccc-0000-0000-0000-000000000002','v1','{"b":1}'::jsonb, 5);
  insert into t_res values ('app_state: expected 5 em tenant sem linha => conflict rev 0', r.result_status='conflict' and r.result_rev=0);
  select * into r from public.save_app_state_for_tenant('cccccccc-0000-0000-0000-000000000002','v1','{"b":1}'::jsonb, 0);
  insert into t_res values ('app_state: expected 0 em tenant sem linha => ok rev 1', r.result_status='ok' and r.result_rev=1);
  reset role;
end $$;

select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) as resumo from t_res;

rollback;
