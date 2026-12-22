-- Teste: escrita direta fechada; RPCs continuam gravando. Tudo em transação com ROLLBACK.
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/seguranca_escrita.sql
-- Saída: "PASS:" / "FAIL:" e "RESUMO: n falhas de m".
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

-- ---- 1) Catálogo: privilégios nas 22 tabelas de dados
create temp table t_tabs as
select unnest(array[
  'anexos','app_kv','app_state','app_state_backup','auditoria','chat_mensagens','clinicas',
  'consumo_planilha','empresas','materiais','medicamentos_precos','notas_fiscais','notificacoes',
  'pedido_historico','pedido_planilha_envio','pedidos','planilhas_livres','processos_arquivados',
  'reversoes','solemp','usuarios','workflow_etapas']) as t;

insert into t_res
select 'authenticated sem INSERT/UPDATE/DELETE/TRUNCATE em ' || t,
  not (has_table_privilege('authenticated', 'public.' || t, 'INSERT')
    or has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
    or has_table_privilege('authenticated', 'public.' || t, 'DELETE')
    or has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE'))
from t_tabs;
insert into t_res
select 'authenticated mantem SELECT em ' || t, has_table_privilege('authenticated', 'public.' || t, 'SELECT')
from t_tabs;
insert into t_res
select 'anon sem nenhum privilegio em ' || t,
  not (has_table_privilege('anon', 'public.' || t, 'SELECT')
    or has_table_privilege('anon', 'public.' || t, 'INSERT')
    or has_table_privilege('anon', 'public.' || t, 'UPDATE')
    or has_table_privilege('anon', 'public.' || t, 'DELETE'))
from t_tabs;
insert into t_res values ('nenhuma politica de escrita restante nas 22 tabelas',
  not exists (select 1 from pg_policies p join t_tabs x on x.t = p.tablename
              where p.schemaname = 'public' and p.cmd in ('INSERT','UPDATE','DELETE','ALL')));

-- ---- 2) Dados de teste
insert into auth.users (id, email, aud, role) values
 ('eeeeeeee-0000-0000-0000-000000000001','gestor-w@example.invalid','authenticated','authenticated'),
 ('eeeeeeee-0000-0000-0000-000000000002','membro-w@example.invalid','authenticated','authenticated');
insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('ffffffff-0000-0000-0000-000000000001','W-A','eeeeeeee-0000-0000-0000-000000000001','gestor-w@example.invalid');
insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('eeeeeeee-0000-0000-0000-000000000001','ffffffff-0000-0000-0000-000000000001','owner-w','gestor-w@example.invalid','GESTOR'),
 ('eeeeeeee-0000-0000-0000-000000000002','ffffffff-0000-0000-0000-000000000001','membro-w','membro-w@example.invalid','CLINICA');
-- passo 8: a clínica do membro vem do email_access (fonte confiável)
insert into public.email_access (email, tenant_id, app_user_id, perfil, clinica_id)
values ('membro-w@example.invalid','ffffffff-0000-0000-0000-000000000001','membro-w','CLINICA','c1');

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  if p_uid is null then perform set_config('request.jwt.claims', '', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
  end if;
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- ---- 3) Escrita direta negada (permission denied) para membro
do $$
declare v_ins boolean := false; v_upd boolean := false; v_del boolean := false; v_state boolean := false; v_pl boolean := false; v_anon boolean := false;
begin
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-000000000002','membro-w@example.invalid');
  set local role authenticated;
  begin
    insert into public.pedidos (tenant_id, id, data) values ('ffffffff-0000-0000-0000-000000000001','p-direto','{}'::jsonb);
  exception when insufficient_privilege then v_ins := true; end;
  begin
    update public.pedidos set data = '{}'::jsonb where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  exception when insufficient_privilege then v_upd := true; end;
  begin
    delete from public.pedidos where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  exception when insufficient_privilege then v_del := true; end;
  begin
    insert into public.app_state (tenant_id, version, payload) values ('ffffffff-0000-0000-0000-000000000001','v1','{}'::jsonb);
  exception when insufficient_privilege then v_state := true; end;
  begin
    insert into public.planilhas_livres (tenant_id, clinica_id, data) values ('ffffffff-0000-0000-0000-000000000001','c-direta','{}'::jsonb);
  exception when insufficient_privilege then v_pl := true; end;
  reset role;

  perform pg_temp.as_user(null, null);
  set local role anon;
  begin
    perform count(*) from public.pedidos;
  exception when insufficient_privilege then v_anon := true; end;
  reset role;

  insert into t_res values ('direto: INSERT em pedidos negado', v_ins);
  insert into t_res values ('direto: UPDATE em pedidos negado', v_upd);
  insert into t_res values ('direto: DELETE em pedidos negado', v_del);
  insert into t_res values ('direto: INSERT em app_state negado (bypass do merge fechado)', v_state);
  insert into t_res values ('direto: INSERT em planilhas_livres negado', v_pl);
  insert into t_res values ('anon: SELECT em pedidos negado', v_anon);
end $$;

-- ---- 4) RPCs continuam funcionando
do $$
declare v_n int; v_ok boolean; v_status text; v_rev bigint;
begin
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-000000000002','membro-w@example.invalid');
  set local role authenticated;

  perform public.sync_pedidos_from_appdata('ffffffff-0000-0000-0000-000000000001',
    '[{"id":"p1","x":1,"clinicaId":"c1"}]'::jsonb, '{"p1":{"a":1}}'::jsonb);
  select count(*) into v_n from public.pedidos where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: sync_pedidos_from_appdata grava e SELECT le', v_n = 1);

  perform public.sync_domain_rows_from_appdata('ffffffff-0000-0000-0000-000000000001','notificacoes','[{"id":"c1","data":{"nome":"X"}}]'::jsonb);
  select count(*) into v_n from public.notificacoes where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: sync_domain_rows_from_appdata grava', v_n = 1);

  select r.result_status, r.result_rev into v_status, v_rev
    from public.save_planilha_livre_for_clinica('ffffffff-0000-0000-0000-000000000001','c1','{"a":1}'::jsonb,0) r;
  insert into t_res values ('rpc: save_planilha_livre_for_clinica ok rev 1', v_status = 'ok' and v_rev = 1);

  perform public.delete_planilha_livre_for_clinica('ffffffff-0000-0000-0000-000000000001','c1');
  select count(*) into v_n from public.planilhas_livres where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: delete_planilha_livre_for_clinica remove', v_n = 0);

  perform public.sync_consumo_planilha_from_appdata('ffffffff-0000-0000-0000-000000000001','[{"clinica_id":"c1","data":{"k":1}}]'::jsonb);
  select count(*) into v_n from public.consumo_planilha where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: sync_consumo_planilha_from_appdata grava', v_n = 1);

  -- app_kv: membro (nao admin) nao grava (no-op silencioso)
  perform public.sync_app_kv_from_appdata('ffffffff-0000-0000-0000-000000000001','[{"key":"credenciais","data":{"u":1}}]'::jsonb);
  select count(*) into v_n from public.app_kv where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: app_kv por nao-admin e ignorado', v_n = 0);

  perform public.save_app_state_for_tenant('ffffffff-0000-0000-0000-000000000001','v1','{"x":1,"usuarios":[]}'::jsonb);
  select count(*) into v_n from public.app_state where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: save_app_state_for_tenant grava', v_n = 1);
  reset role;

  -- gestor (admin): app_kv grava, chave fora da allowlist e ignorada
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-000000000001','gestor-w@example.invalid');
  set local role authenticated;
  perform public.sync_app_kv_from_appdata('ffffffff-0000-0000-0000-000000000001',
    '[{"key":"credenciais","data":{"u":1}},{"key":"qualquer","data":{"z":1}}]'::jsonb);
  select count(*) into v_n from public.app_kv where tenant_id = 'ffffffff-0000-0000-0000-000000000001';
  insert into t_res values ('rpc: app_kv por admin grava so chaves permitidas', v_n = 1);
  reset role;
end $$;

-- ---- 5) Outro tenant não grava no tenant alheio
do $$
declare v_ok boolean := false;
begin
  insert into auth.users (id, email, aud, role) values ('eeeeeeee-0000-0000-0000-000000000009','intruso-w@example.invalid','authenticated','authenticated');
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-000000000009','intruso-w@example.invalid');
  set local role authenticated;
  begin
    perform public.delete_planilha_livre_for_clinica('ffffffff-0000-0000-0000-000000000001','c1');
  exception when others then v_ok := true; end;
  reset role;
  insert into t_res values ('rpc: usuario de fora nao exclui planilha do tenant', v_ok);
  v_ok := false;
  set local role authenticated;
  begin
    perform * from public.fetch_planilhas_livres_for_tenant('ffffffff-0000-0000-0000-000000000001');
  exception when others then v_ok := true; end;
  insert into t_res values ('rpc: usuario de fora nao le planilhas do tenant', v_ok);
  v_ok := false;
  begin
    perform * from public.fetch_planilha_livre_for_clinica('ffffffff-0000-0000-0000-000000000001','c1');
  exception when others then v_ok := true; end;
  reset role;
  insert into t_res values ('rpc: usuario de fora nao le planilha da clinica', v_ok);
  v_ok := false;
  set local role authenticated;
  begin
    perform public.sync_pedidos_from_appdata('ffffffff-0000-0000-0000-000000000001','[{"id":"x"}]'::jsonb,'{}'::jsonb);
  exception when others then v_ok := true; end;
  reset role;
  insert into t_res values ('rpc: usuario de fora nao grava pedidos no tenant', v_ok);
end $$;

select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res where not ok or nome !~ '^(authenticated|anon) ' order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) as resumo from t_res;
rollback;
