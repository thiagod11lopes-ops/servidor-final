-- Segurança das RPCs (auditoria, passo 4). Idempotente. Aplicar DEPOIS de todas as outras migrations.
--
--   1) super_admins: o e-mail do super administrador deixa de ficar fixo no corpo das funções.
--      A tabela é semeada UMA vez a partir do valor que estava em is_super_admin (sem repetir o
--      e-mail aqui) e as demais funções que o continham passam a ler da tabela.
--   2) decline_team_email_invite exigia nada do chamador (anon apagava convites alheios).
--      Agora: o próprio convidado autenticado, ou o gestor/admin do tenant, ou (sem login)
--      somente convite PENDENTE de e-mail que ainda não tem conta.
--   3) save_app_state_for_tenant: definição única e canônica (as definições antigas em
--      schema.sql e migration_fix_app_state_rls_cadastro.sql ficam substituídas por esta).
--   4) EXECUTE: REVOKE de PUBLIC/anon/authenticated em todas as funções de public e GRANT só
--      para o necessário. Funções novas em public não ficam mais expostas por padrão.

-- ---------------------------------------------------------------------------
-- 1) super_admins
-- ---------------------------------------------------------------------------
create table if not exists public.super_admins (
  email text primary key,
  created_at timestamptz not null default now(),
  constraint super_admins_email_lower check (email = lower(email))
);
alter table public.super_admins enable row level security;
revoke all on public.super_admins from public, anon, authenticated;

do $$
declare
  v_def text;
  v_email text;
begin
  if exists (select 1 from public.super_admins) then
    return;
  end if;
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'is_super_admin' and p.prokind = 'f'
  limit 1;
  v_email := lower((regexp_match(coalesce(v_def, ''), '''([^'']+@[^'']+)'''))[1]);
  if v_email is not null then
    insert into public.super_admins (email) values (v_email) on conflict do nothing;
  end if;
end $$;

-- Funções que ainda trazem o e-mail fixo passam a consultar a tabela.
do $$
declare
  r record;
  v_email text;
  v_def text;
  v_repl constant text := '(select lower(s.email) from public.super_admins s order by s.email limit 1)';
begin
  select email into v_email from public.super_admins order by email limit 1;
  if v_email is null then
    return;
  end if;
  for r in
    select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'is_super_admin'
      and pg_get_functiondef(p.oid) ilike '%' || v_email || '%'
  loop
    v_def := regexp_replace(
      pg_get_functiondef(r.oid),
      '''' || regexp_replace(v_email, '([.\\^$*+?()\[\]{}|])', '\\\1', 'g') || '''',
      v_repl,
      'gi'
    );
    execute v_def;
  end loop;
end $$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.super_admins s
    where s.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;

-- ---------------------------------------------------------------------------
-- 2) decline_team_email_invite com autorização
-- ---------------------------------------------------------------------------
create or replace function public.decline_team_email_invite(p_email text)
returns table (removed boolean, gestor_email text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_tenant uuid;
  v_gestor text;
  v_app_user text;
  v_payload jsonb;
  v_allowed boolean := false;
begin
  select e.tenant_id, t.owner_email, e.app_user_id
    into v_tenant, v_gestor, v_app_user
  from public.email_access e
  join public.tenants t on t.id = e.tenant_id
  where lower(e.email) = v_email
  limit 1;

  if v_tenant is null then
    return query select false, null::text;
    return;
  end if;

  -- Autorização:
  --   * logado: o próprio convidado (e-mail do JWT) ou gestor/admin do tenant;
  --   * sem login (recusa na tela de login): só convite pendente, de e-mail sem conta no Auth.
  if auth.uid() is not null
     and (
       lower(coalesce(auth.jwt() ->> 'email', '')) = v_email
       or public.is_app_state_admin(v_tenant)
     ) then
    v_allowed := true;
  elsif not exists (select 1 from auth.users u where lower(u.email) = v_email) then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Sem permissão para recusar este convite';
  end if;

  delete from public.email_access where lower(email) = v_email;

  -- Desativa o usuário no snapshot AppData do gestor (se existir)
  select payload into v_payload
  from public.app_state
  where tenant_id = v_tenant;

  if v_payload is not null and v_payload ? 'usuarios' then
    update public.app_state
    set
      payload = jsonb_set(
        payload,
        '{usuarios}',
        (
          select coalesce(jsonb_agg(
            case
              when lower(coalesce(u->>'email', '')) = v_email
                or (v_app_user is not null and u->>'id' = v_app_user)
              then u || jsonb_build_object('ativo', false, 'email', null)
              else u
            end
          ), '[]'::jsonb)
          from jsonb_array_elements(payload->'usuarios') u
        ),
        true
      ),
      updated_at = now()
    where tenant_id = v_tenant;
  end if;

  return query select true, v_gestor;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) save_app_state_for_tenant canônica (com merge por papel)
-- ATENÇÃO: migration_rev_registros.sql (passo 6) substitui esta função pela versão com p_expected_rev
-- (4 args). Se reaplicar este arquivo depois, reaplique migration_rev_registros.sql em seguida.
-- ---------------------------------------------------------------------------
create or replace function public.save_app_state_for_tenant(
  p_tenant_id uuid,
  p_version text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing jsonb;
  v_payload jsonb;
  v_admin boolean;
begin
  if p_tenant_id is null then
    raise exception 'Organização não encontrada';
  end if;

  -- Membros do tenant continuam podendo chamar o save (fluxo de pedidos).
  if not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para salvar o estado da organização';
  end if;

  v_admin := public.is_app_state_admin(p_tenant_id);

  select a.payload
    into v_existing
  from public.app_state a
  where a.tenant_id = p_tenant_id;

  v_payload := public.merge_app_state_payload_for_role(
    v_existing,
    coalesce(p_payload, '{}'::jsonb),
    v_admin
  );

  insert into public.app_state (tenant_id, version, payload, updated_at)
  values (
    p_tenant_id,
    coalesce(nullif(trim(p_version), ''), 'v1'),
    v_payload,
    now()
  )
  on conflict (tenant_id) do update
  set
    version = excluded.version,
    payload = excluded.payload,
    updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- 4) EXECUTE explícito
-- ---------------------------------------------------------------------------
-- Funções novas criadas pelo dono (postgres) em public deixam de ser expostas por padrão.
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

do $$
declare
  r record;
  -- pré-login (anon): chamadas feitas na tela de login/cadastro antes da sessão existir
  v_anon text[] := array[
    'lookup_email_access',
    'lookup_login_email_status',
    'is_account_paused',
    'decline_team_email_invite'
  ];
  -- usuário autenticado (RPCs chamadas pelo frontend + helpers usados em políticas RLS)
  v_auth text[] := array[
    'lookup_email_access',
    'lookup_login_email_status',
    'is_account_paused',
    'decline_team_email_invite',
    'can_write_app_state',
    'current_tenant_id',
    'is_app_state_admin',
    'is_super_admin',
    'claim_gestor_tenant_for_current_user',
    'clear_orphan_team_profile_for_gestor',
    'ensure_hnmd_member_profile',
    'fetch_planilhas_livres_for_tenant',
    'fetch_planilha_livre_for_clinica',
    'save_planilha_livre_for_clinica',
    'save_app_state_for_tenant',
    'sync_pedidos_from_appdata',
    'sync_domain_rows_from_appdata',
    'upsert_email_access_for_tenant',
    'remove_email_access_for_tenant',
    'wipe_tenant_data',
    -- super admin (o corpo exige is_super_admin())
    'admin_resolve_impersonation',
    'admin_get_app_state',
    'admin_save_app_state',
    'admin_delete_team_email',
    'admin_delete_gestor_tenant',
    'set_account_paused',
    'list_active_gestores',
    'list_gestor_team_emails'
  ];
begin
  for r in
    select p.oid::regprocedure as fn, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.fn);
    if r.proname = any (v_anon) then
      execute format('grant execute on function %s to anon', r.fn);
    end if;
    if r.proname = any (v_auth) then
      execute format('grant execute on function %s to authenticated', r.fn);
    end if;
    execute format('grant execute on function %s to service_role', r.fn);
  end loop;
end $$;
