-- Teste de segurança de profiles / ensure_hnmd_member_profile.
-- Roda tudo em transação e termina com ROLLBACK (não deixa dados).
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/seguranca_profiles.sql
-- Resultado: linhas "PASS:" / "FAIL:"; no fim, "RESUMO: n falhas".
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

-- Organização A (dona: gestor) e usuários de teste.
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
 ('aaaaaaaa-0000-0000-0000-000000000001','gestor-t@example.invalid','authenticated','authenticated','{}'),
 ('aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local','authenticated','authenticated','{"hnmd":true,"funcoes":["CLINICA"],"isGestor":false}'),
 ('aaaaaaaa-0000-0000-0000-000000000003','m-novo@hnmd.local','authenticated','authenticated','{"hnmd":true,"funcoes":["AUDITORIA","FINANCEIRO"],"isGestor":false,"tenant_id":"bbbbbbbb-0000-0000-0000-000000000001"}'),
 ('aaaaaaaa-0000-0000-0000-000000000004','m-legado@hnmd.local','authenticated','authenticated','{"tenant_id":"bbbbbbbb-0000-0000-0000-000000000001"}'),
 ('aaaaaaaa-0000-0000-0000-000000000005','m-gestor@hnmd.local','authenticated','authenticated','{"hnmd":true,"funcoes":[],"isGestor":true}'),
 ('aaaaaaaa-0000-0000-0000-000000000006','convidado@example.invalid','authenticated','authenticated','{}'),
 ('aaaaaaaa-0000-0000-0000-000000000007','intruso@example.invalid','authenticated','authenticated','{}');

insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('bbbbbbbb-0000-0000-0000-000000000001','T-A','aaaaaaaa-0000-0000-0000-000000000001','gestor-t@example.invalid');

insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000001','user-owner','gestor-t@example.invalid','GESTOR'),
 ('aaaaaaaa-0000-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local','CLINICA');

-- Convite legítimo do gestor para um e-mail.
insert into public.email_access (email, tenant_id, app_user_id, perfil, nome)
values ('convidado@example.invalid','bbbbbbbb-0000-0000-0000-000000000001','user-conv','AUDITORIA','Convidado');

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- 1) Usuário comum (perfil CLINICA) tenta virar GESTOR via ensure: deve falhar e perfil não muda.
do $$
declare v_ok boolean := false;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('GESTOR', 'aaaaaaaa-0000-0000-0000-000000000002');
  exception when others then v_ok := true;
  end;
  reset role;
  insert into t_res values ('ensure: CLINICA pedindo GESTOR e recusado', v_ok);
  insert into t_res select 'ensure: perfil continua CLINICA', perfil = 'CLINICA' from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000002';
end $$;

-- 2) Perfil fora de funcoes (AUDITORIA) é recusado para usuário confiável CLINICA.
do $$
declare v_ok boolean := false;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('AUDITORIA', null);
  exception when others then v_ok := true;
  end;
  reset role;
  insert into t_res values ('ensure: perfil fora de funcoes e recusado', v_ok);
end $$;

-- 3) Fluxo legítimo: o próprio perfil continua funcionando.
do $$
declare v_perfil text;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local');
  set local role authenticated;
  select e.perfil into v_perfil from public.ensure_hnmd_member_profile('CLINICA', 'aaaaaaaa-0000-0000-0000-000000000002') e;
  reset role;
  insert into t_res values ('ensure: fluxo legitimo CLINICA continua ok', v_perfil = 'CLINICA');
end $$;

-- 4) Novo usuário confiável (AUDITORIA, FINANCEIRO) cria profile na única organização; app_user_id de outra pessoa é recusado.
do $$
declare v_ok boolean := false; v_perfil text; v_tenant uuid;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000003','m-novo@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('AUDITORIA', 'aaaaaaaa-0000-0000-0000-000000000002');
  exception when others then v_ok := true;
  end;
  select e.perfil, e.tenant_id into v_perfil, v_tenant
    from public.ensure_hnmd_member_profile('FINANCEIRO', 'aaaaaaaa-0000-0000-0000-000000000003') e;
  reset role;
  insert into t_res values ('ensure: app_user_id de outra pessoa e recusado', v_ok);
  insert into t_res values ('ensure: novo usuario criado com perfil permitido na organizacao do app_metadata',
    v_perfil = 'FINANCEIRO' and v_tenant = 'bbbbbbbb-0000-0000-0000-000000000001');
end $$;

-- 5) Usuário legado (sem app_metadata): não vira GESTOR; perfil existente não muda; novo profile com perfil comum é aceito.
do $$
declare v_ok boolean := false; v_perfil text;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000004','m-legado@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('ADMINISTRADOR', null);
  exception when others then v_ok := true;
  end;
  select e.perfil into v_perfil from public.ensure_hnmd_member_profile('CLINICA', null) e;
  -- agora com profile existente: pedir outro perfil não muda nada
  select e.perfil into v_perfil from public.ensure_hnmd_member_profile('AUDITORIA', null) e;
  reset role;
  insert into t_res values ('legado: ADMINISTRADOR recusado', v_ok);
  insert into t_res values ('legado: perfil de profile existente nao muda', v_perfil = 'CLINICA');
end $$;

-- 6) Conta marcada isGestor não cria profile por esta função.
do $$
declare v_ok boolean := false;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000005','m-gestor@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('CLINICA', null);
  exception when others then v_ok := true;
  end;
  reset role;
  insert into t_res values ('ensure: isGestor sem profile e recusado', v_ok);
end $$;

-- 7) UPDATE direto em profiles é negado (perfil e tenant_id).
do $$
declare v_ok1 boolean := false; v_ok2 boolean := false;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000002','m-clinica@hnmd.local');
  set local role authenticated;
  begin
    update public.profiles set perfil = 'GESTOR' where id = auth.uid();
  exception when insufficient_privilege then v_ok1 := true;
  end;
  begin
    update public.profiles set tenant_id = gen_random_uuid() where id = auth.uid();
  exception when insufficient_privilege then v_ok2 := true;
  end;
  reset role;
  insert into t_res values ('profiles: update de perfil negado', v_ok1);
  insert into t_res values ('profiles: update de tenant_id negado', v_ok2);
  insert into t_res select 'profiles: perfil permanece CLINICA', perfil = 'CLINICA' from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000002';
end $$;

-- 8) INSERT direto: intruso sem convite não cria profile GESTOR em organização alheia; convidado legítimo cria.
do $$
declare v_bad boolean := false; v_ok boolean := false; v_bad2 boolean := false;
begin
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000007','intruso@example.invalid');
  set local role authenticated;
  begin
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values ('aaaaaaaa-0000-0000-0000-000000000007','bbbbbbbb-0000-0000-0000-000000000001','x','intruso@example.invalid','GESTOR');
  exception when others then v_bad := true;
  end;
  reset role;

  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000006','convidado@example.invalid');
  set local role authenticated;
  begin
    -- perfil diferente do convite (GESTOR em vez de AUDITORIA) deve falhar
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values ('aaaaaaaa-0000-0000-0000-000000000006','bbbbbbbb-0000-0000-0000-000000000001','user-conv','convidado@example.invalid','GESTOR');
  exception when others then v_bad2 := true;
  end;
  begin
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values ('aaaaaaaa-0000-0000-0000-000000000006','bbbbbbbb-0000-0000-0000-000000000001','user-conv','convidado@example.invalid','AUDITORIA');
    v_ok := true;
  exception when others then v_ok := false;
  end;
  reset role;
  insert into t_res values ('insert direto: intruso sem convite negado', v_bad);
  insert into t_res values ('insert direto: convidado com perfil diferente do convite negado', v_bad2);
  insert into t_res values ('insert direto: convidado legitimo (bate com email_access) permitido', v_ok);
end $$;

-- 9) Dono cria o próprio profile GESTOR na organização que possui (fluxo de cadastro do gestor).
do $$
declare v_ok boolean := false; v_bad boolean := false;
begin
  insert into auth.users (id, email, aud, role) values ('aaaaaaaa-0000-0000-0000-000000000008','novo-gestor@example.invalid','authenticated','authenticated');
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000008','novo-gestor@example.invalid');
  set local role authenticated;
  begin
    insert into public.tenants (id, org_code, owner_user_id, owner_email)
    values ('bbbbbbbb-0000-0000-0000-000000000002','T-B','aaaaaaaa-0000-0000-0000-000000000008','novo-gestor@example.invalid');
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values ('aaaaaaaa-0000-0000-0000-000000000008','bbbbbbbb-0000-0000-0000-000000000002','user-owner-b','novo-gestor@example.invalid','GESTOR');
    v_ok := true;
  exception when others then v_ok := false;
  end;
  reset role;
  insert into t_res values ('insert direto: dono cria profile GESTOR da propria organizacao', v_ok);
end $$;

-- 10) Com 2 organizações e usuário sem tenant_id no app_metadata, a vinculação é recusada (ambíguo).
do $$
declare v_ok boolean := false;
begin
  insert into auth.users (id, email, aud, role, raw_app_meta_data)
  values ('aaaaaaaa-0000-0000-0000-000000000009','m-amb@hnmd.local','authenticated','authenticated','{"hnmd":true,"funcoes":["CLINICA"],"isGestor":false}');
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000009','m-amb@hnmd.local');
  set local role authenticated;
  begin
    perform * from public.ensure_hnmd_member_profile('CLINICA', null);
  exception when others then v_ok := true;
  end;
  reset role;
  insert into t_res values ('ensure: organizacao ambigua (2 tenants) e recusada', v_ok);
end $$;


-- 11) Organização única (só roda se o banco tiver exatamente 1 organização; senão registra SKIP).
do $$
declare v_perfil text;
begin
  if (select count(*) from public.tenants) <> 1 then
    insert into t_res values ('SKIP (banco com varias organizacoes): vinculo automatico a organizacao unica', true);
    return;
  end if;
  insert into auth.users (id, email, aud, role, raw_app_meta_data)
  values ('aaaaaaaa-0000-0000-0000-000000000010','m-unica@hnmd.local','authenticated','authenticated','{"hnmd":true,"funcoes":["CLINICA"],"isGestor":false}');
  perform pg_temp.as_user('aaaaaaaa-0000-0000-0000-000000000010','m-unica@hnmd.local');
  set local role authenticated;
  select e.perfil into v_perfil from public.ensure_hnmd_member_profile('CLINICA', null) e;
  reset role;
  insert into t_res values ('ensure: organizacao unica vinculada automaticamente', v_perfil = 'CLINICA');
end $$;
select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) as resumo from t_res;
rollback;
