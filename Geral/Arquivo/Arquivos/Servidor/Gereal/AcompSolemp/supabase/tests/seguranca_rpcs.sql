-- Teste de segurança das RPCs (passo 4). Tudo em transação com ROLLBACK.
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/seguranca_rpcs.sql
-- Saída: linhas "PASS:" / "FAIL:" e "RESUMO: n falhas de m".
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

-- ---- 1) Grants por papel (catálogo)
insert into t_res
select 'anon NAO executa ' || f, not has_function_privilege('anon', 'public.' || f, 'EXECUTE')
from unnest(array[
  'save_app_state_for_tenant(uuid,text,jsonb,bigint)',
  'sync_pedidos_from_appdata(uuid,jsonb,jsonb)',
  'sync_domain_rows_from_appdata(uuid,text,jsonb)',
  'save_planilha_livre_for_clinica(uuid,text,jsonb,bigint)',
  'fetch_planilhas_livres_for_tenant(uuid)',
  'ensure_hnmd_member_profile(text,text)',
  'wipe_tenant_data()',
  'admin_save_app_state(uuid,text,jsonb)',
  'admin_get_app_state(uuid)',
  'admin_delete_gestor_tenant(text)',
  'admin_delete_team_email(text)',
  'set_account_paused(text,boolean)',
  'list_active_gestores()',
  'transfer_gestor_tenant_ownership(text,text)',
  'is_super_admin()',
  'can_write_app_state(uuid)',
  'upsert_email_access_for_tenant(text,uuid,text,text,text,text)',
  'remove_email_access_for_tenant(text,uuid)'
]) as f;

insert into t_res
select 'anon EXECUTA (pre-login) ' || f, has_function_privilege('anon', 'public.' || f, 'EXECUTE')
from unnest(array[
  'lookup_email_access(text)',
  'lookup_login_email_status(text)',
  'is_account_paused(text)',
  'decline_team_email_invite(text)'
]) as f;

-- toda RPC chamada pelo frontend continua executável por authenticated
insert into t_res
select 'authenticated EXECUTA (frontend) ' || f, has_function_privilege('authenticated', 'public.' || f, 'EXECUTE')
from unnest(array[
  'sync_domain_rows_from_appdata(uuid,text,jsonb)',
  'sync_pedidos_from_appdata(uuid,jsonb,jsonb)',
  'save_planilha_livre_for_clinica(uuid,text,jsonb,bigint)',
  'fetch_planilhas_livres_for_tenant(uuid)',
  'fetch_planilha_livre_for_clinica(uuid,text)',
  'admin_delete_gestor_tenant(text)',
  'admin_delete_team_email(text)',
  'admin_get_app_state(uuid)',
  'admin_resolve_impersonation(text)',
  'admin_save_app_state(uuid,text,jsonb)',
  'is_account_paused(text)',
  'list_active_gestores()',
  'list_gestor_team_emails(text)',
  'set_account_paused(text,boolean)',
  'save_app_state_for_tenant(uuid,text,jsonb,bigint)',
  'claim_gestor_tenant_for_current_user()',
  'clear_orphan_team_profile_for_gestor()',
  'decline_team_email_invite(text)',
  'lookup_email_access(text)',
  'lookup_login_email_status(text)',
  'remove_email_access_for_tenant(text,uuid)',
  'upsert_email_access_for_tenant(text,uuid,text,text,text,text)',
  'ensure_hnmd_member_profile(text,text)',
  'wipe_tenant_data()',
  'can_write_app_state(uuid)',
  'current_tenant_id()',
  'is_app_state_admin(uuid)'
]) as f;

insert into t_res values ('authenticated NAO executa transfer_gestor_tenant_ownership',
  not has_function_privilege('authenticated', 'public.transfer_gestor_tenant_ownership(text,text)', 'EXECUTE'));
insert into t_res values ('service_role executa save_app_state_for_tenant',
  has_function_privilege('service_role', 'public.save_app_state_for_tenant(uuid,text,jsonb,bigint)', 'EXECUTE'));
insert into t_res values ('nenhuma funcao public com EXECUTE para PUBLIC',
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where a.grantee = 0 and a.privilege_type = 'EXECUTE')));
insert into t_res values ('nenhuma funcao public traz o e-mail do super admin fixo',
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, public.super_admins s
    where n.nspname = 'public' and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ilike '%' || s.email || '%'));
insert into t_res values ('super_admins semeada (>= 1 linha)', (select count(*) from public.super_admins) >= 1);

-- ---- 2) Dados de teste
insert into auth.users (id, email, aud, role) values
 ('cccccccc-0000-0000-0000-000000000001','gestor-r@example.invalid','authenticated','authenticated'),
 ('cccccccc-0000-0000-0000-000000000002','membro-r@example.invalid','authenticated','authenticated'),
 ('cccccccc-0000-0000-0000-000000000003','super-r@example.invalid','authenticated','authenticated'),
 ('cccccccc-0000-0000-0000-000000000004','comum-r@example.invalid','authenticated','authenticated');
insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('dddddddd-0000-0000-0000-000000000001','R-A','cccccccc-0000-0000-0000-000000000001','gestor-r@example.invalid');
insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('cccccccc-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001','owner-r','gestor-r@example.invalid','GESTOR'),
 ('cccccccc-0000-0000-0000-000000000002','dddddddd-0000-0000-0000-000000000001','membro-r','membro-r@example.invalid','CLINICA'),
 ('cccccccc-0000-0000-0000-000000000004','dddddddd-0000-0000-0000-000000000001','comum-r','comum-r@example.invalid','CLINICA');
insert into public.super_admins (email) values ('super-r@example.invalid');
-- convites: um de e-mail COM conta (membro), um pendente SEM conta, um de e-mail com conta para o gestor remover
insert into public.email_access (email, tenant_id, app_user_id, perfil) values
 ('membro-r@example.invalid','dddddddd-0000-0000-0000-000000000001','membro-r','CLINICA'),
 ('pendente-r@example.invalid','dddddddd-0000-0000-0000-000000000001','pend-r','CLINICA'),
 ('comum-r@example.invalid','dddddddd-0000-0000-0000-000000000001','comum-r','CLINICA');

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  if p_uid is null then
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
  end if;
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- ---- 3) Comportamento
-- anon não executa RPC de escrita (permission denied)
do $$
declare v_ok boolean := false;
begin
  perform pg_temp.as_user(null, null);
  set local role anon;
  begin
    perform public.save_app_state_for_tenant('dddddddd-0000-0000-0000-000000000001', 'v1', '{}'::jsonb);
  exception when insufficient_privilege then v_ok := true;
  end;
  reset role;
  insert into t_res values ('anon: save_app_state_for_tenant negado (permission denied)', v_ok);
end $$;

-- usuário comum não é super admin e não executa admin_*
do $$
declare v_super boolean; v_ok boolean := false;
begin
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000004','comum-r@example.invalid');
  set local role authenticated;
  v_super := public.is_super_admin();
  begin
    perform public.admin_save_app_state('dddddddd-0000-0000-0000-000000000001', 'v1', '{}'::jsonb);
  exception when others then v_ok := true;
  end;
  reset role;
  insert into t_res values ('comum: is_super_admin() = false', not v_super);
  insert into t_res values ('comum: admin_save_app_state negado', v_ok);
end $$;

-- super admin (tabela) funciona
do $$
declare v_super boolean; v_n int;
begin
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000003','super-r@example.invalid');
  set local role authenticated;
  v_super := public.is_super_admin();
  select count(*) into v_n from public.list_active_gestores();
  reset role;
  insert into t_res values ('super admin (tabela): is_super_admin() = true', v_super);
  insert into t_res values ('super admin: list_active_gestores() funciona', v_n >= 1);
end $$;

-- decline_team_email_invite: autorização
do $$
declare v_anon_registered boolean := false; v_other_auth boolean := false;
        v_anon_pending boolean; v_self boolean; v_gestor boolean;
begin
  -- anon tentando apagar convite de e-mail COM conta: negado
  perform pg_temp.as_user(null, null);
  set local role anon;
  begin
    perform * from public.decline_team_email_invite('membro-r@example.invalid');
  exception when others then v_anon_registered := true;
  end;
  reset role;

  -- outro usuário autenticado (sem ser o convidado nem admin) apagando convite de conta existente: negado
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000004','comum-r@example.invalid');
  set local role authenticated;
  begin
    perform * from public.decline_team_email_invite('membro-r@example.invalid');
  exception when others then v_other_auth := true;
  end;
  reset role;

  -- anon recusando convite PENDENTE (e-mail sem conta): permitido (fluxo da tela de login)
  perform pg_temp.as_user(null, null);
  set local role anon;
  select d.removed into v_anon_pending from public.decline_team_email_invite('pendente-r@example.invalid') d;
  reset role;

  -- o próprio convidado autenticado remove o seu convite
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000002','membro-r@example.invalid');
  set local role authenticated;
  select d.removed into v_self from public.decline_team_email_invite('membro-r@example.invalid') d;
  reset role;

  -- gestor (dono) remove convite de membro com conta
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000001','gestor-r@example.invalid');
  set local role authenticated;
  select d.removed into v_gestor from public.decline_team_email_invite('comum-r@example.invalid') d;
  reset role;

  insert into t_res values ('decline: anon NAO apaga convite de e-mail com conta', v_anon_registered);
  insert into t_res values ('decline: outro usuario NAO apaga convite alheio', v_other_auth);
  insert into t_res values ('decline: anon recusa convite pendente (sem conta)', coalesce(v_anon_pending, false));
  insert into t_res values ('decline: proprio convidado autenticado remove o convite', coalesce(v_self, false));
  insert into t_res values ('decline: gestor remove convite de membro', coalesce(v_gestor, false));
end $$;

-- save_app_state_for_tenant continua funcionando para membro (merge protege chaves)
do $$
declare v_ok boolean := false;
begin
  perform pg_temp.as_user('cccccccc-0000-0000-0000-000000000004','comum-r@example.invalid');
  set local role authenticated;
  begin
    perform public.save_app_state_for_tenant('dddddddd-0000-0000-0000-000000000001', 'v1', '{"x":1,"usuarios":[]}'::jsonb);
    v_ok := true;
  exception when others then v_ok := false;
  end;
  reset role;
  insert into t_res values ('membro: save_app_state_for_tenant continua funcionando', v_ok);
end $$;

select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) as resumo from t_res;
rollback;
