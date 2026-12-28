-- AcompOPMS — schema inicial (Fase 1: snapshot AppData em JSONB)
-- Execute no SQL Editor do Supabase Dashboard (idempotente: pode rodar de novo).

-- Extensões
create extension if not exists "pgcrypto";

-- Organização (tenant)
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  org_code text not null unique,
  owner_user_id uuid references auth.users (id) on delete set null,
  owner_email text not null,
  created_at timestamptz not null default now(),
  gestor_since date
);

alter table public.tenants add column if not exists gestor_since date;

create index if not exists tenants_owner_user_id_idx on public.tenants (owner_user_id);
create index if not exists tenants_org_code_idx on public.tenants (org_code);

-- Snapshot completo do AppData (mesmo modelo do IndexedDB / antigo Firestore)
create table if not exists public.app_state (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  version text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- Perfil do usuário autenticado → tenant + id interno do AppData
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  app_user_id text not null,
  email text not null,
  perfil text not null default 'GESTOR',
  created_at timestamptz not null default now()
);

create index if not exists profiles_tenant_id_idx on public.profiles (tenant_id);
create index if not exists profiles_email_idx on public.profiles (lower(email));
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));

-- Compatível com bancos que ainda tenham a coluna legado recovery_email
alter table public.profiles add column if not exists recovery_email text;

-- Acesso Timeline por e-mail (usuários cadastrados pelo gestor)
create table if not exists public.email_access (
  email text primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  app_user_id text not null,
  perfil text not null,
  clinica_id text,
  nome text,
  created_at timestamptz not null default now()
);

create index if not exists email_access_tenant_id_idx on public.email_access (tenant_id);

-- RLS
alter table public.tenants enable row level security;
alter table public.app_state enable row level security;
alter table public.profiles enable row level security;
alter table public.email_access enable row level security;

-- Helpers
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select tenant_id from public.profiles where id = auth.uid()
$$;

-- Recria policies (seguro em reexecução)
drop policy if exists "tenants_select_own" on public.tenants;
drop policy if exists "tenants_insert_authenticated" on public.tenants;
drop policy if exists "tenants_update_own" on public.tenants;
drop policy if exists "app_state_select_own" on public.app_state;
drop policy if exists "app_state_insert_own" on public.app_state;
drop policy if exists "app_state_update_own" on public.app_state;
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
drop policy if exists "email_access_select" on public.email_access;
drop policy if exists "email_access_insert_tenant" on public.email_access;
drop policy if exists "email_access_update_tenant" on public.email_access;
drop policy if exists "email_access_delete_tenant" on public.email_access;

-- tenants: dono lê/atualiza; insert no bootstrap do gestor
create policy "tenants_select_own"
  on public.tenants for select
  using (id = public.current_tenant_id() or owner_user_id = auth.uid());

create policy "tenants_insert_authenticated"
  on public.tenants for insert
  with check (auth.uid() is not null and owner_user_id = auth.uid());

create policy "tenants_update_own"
  on public.tenants for update
  using (owner_user_id = auth.uid());

-- app_state: leitura/escrita do próprio tenant (dono ou gestor com profile)
create or replace function public.can_write_app_state(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and p_tenant_id is not null
    and (
      p_tenant_id = public.current_tenant_id()
      or exists (
        select 1
        from public.tenants t
        where t.id = p_tenant_id
          and (
            t.owner_user_id = auth.uid()
            or lower(coalesce(t.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
          )
      )
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.tenant_id = p_tenant_id
          and upper(coalesce(p.perfil, '')) in ('GESTOR', 'ADMINISTRADOR')
      )
      or exists (
        select 1
        from public.profiles p
        where p.tenant_id = p_tenant_id
          and upper(coalesce(p.perfil, '')) in ('GESTOR', 'ADMINISTRADOR')
          and lower(coalesce(p.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and coalesce(auth.jwt() ->> 'email', '') <> ''
      )
    );
$$;

-- Perfil de equipe órfão (sem email_access) → libera bootstrap de gestor
create or replace function public.clear_orphan_team_profile_for_gestor()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_perfil text;
  v_has_access boolean := false;
begin
  if v_uid is null then
    return false;
  end if;

  if v_email <> '' then
    select exists (
      select 1 from public.email_access e where lower(e.email) = v_email
    ) into v_has_access;
  end if;

  if v_has_access then
    return false;
  end if;

  select upper(coalesce(p.perfil, ''))
    into v_perfil
  from public.profiles p
  where p.id = v_uid;

  if v_perfil is null then
    return false;
  end if;

  if v_perfil in ('GESTOR', 'ADMINISTRADOR') then
    return false;
  end if;

  delete from public.profiles where id = v_uid;
  return true;
end;
$$;

grant execute on function public.clear_orphan_team_profile_for_gestor()
  to authenticated, service_role;

create policy "app_state_select_own"
  on public.app_state for select
  using (
    tenant_id = public.current_tenant_id()
    or exists (
      select 1 from public.tenants t
      where t.id = app_state.tenant_id
        and (
          t.owner_user_id = auth.uid()
          or lower(coalesce(t.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
        )
    )
  );

create policy "app_state_insert_own"
  on public.app_state for insert
  with check (public.can_write_app_state(tenant_id));

create policy "app_state_update_own"
  on public.app_state for update
  using (public.can_write_app_state(tenant_id))
  with check (public.can_write_app_state(tenant_id));

-- profiles: próprio usuário
create policy "profiles_select_own"
  on public.profiles for select
  using (id = auth.uid() or tenant_id = public.current_tenant_id());

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (id = auth.uid());

create policy "profiles_update_own"
  on public.profiles for update
  using (id = auth.uid());

create policy "profiles_delete_own"
  on public.profiles for delete
  using (id = auth.uid());

-- email_access: membros do tenant (gestor cadastra; timeline consulta o próprio e-mail)
create policy "email_access_select"
  on public.email_access for select
  using (
    tenant_id = public.current_tenant_id()
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or exists (
      select 1 from public.tenants t
      where t.id = email_access.tenant_id and t.owner_user_id = auth.uid()
    )
  );

create policy "email_access_insert_tenant"
  on public.email_access for insert
  with check (
    tenant_id = public.current_tenant_id()
    or exists (
      select 1 from public.tenants t
      where t.id = email_access.tenant_id and t.owner_user_id = auth.uid()
    )
  );

create policy "email_access_update_tenant"
  on public.email_access for update
  using (
    tenant_id = public.current_tenant_id()
    or exists (
      select 1 from public.tenants t
      where t.id = email_access.tenant_id and t.owner_user_id = auth.uid()
    )
  )
  with check (
    tenant_id = public.current_tenant_id()
    or exists (
      select 1 from public.tenants t
      where t.id = email_access.tenant_id and t.owner_user_id = auth.uid()
    )
  );

create policy "email_access_delete_tenant"
  on public.email_access for delete
  using (
    tenant_id = public.current_tenant_id()
    or exists (
      select 1 from public.tenants t
      where t.id = email_access.tenant_id and t.owner_user_id = auth.uid()
    )
  );

-- Lookup público (security definer) para o portão da Timeline antes da sessão
drop function if exists public.lookup_email_access(text);
drop function if exists public.decline_team_email_invite(text);

create or replace function public.lookup_email_access(p_email text)
returns table (
  email text,
  tenant_id uuid,
  app_user_id text,
  perfil text,
  clinica_id text,
  nome text,
  gestor_email text,
  perfis text[]
)
language sql
security definer
set search_path = public
as $$
  select
    e.email,
    e.tenant_id,
    e.app_user_id,
    e.perfil,
    e.clinica_id,
    e.nome,
    t.owner_email as gestor_email,
    coalesce(
      (
        select case
          when jsonb_typeof(u->'perfis') = 'array'
            and jsonb_array_length(u->'perfis') > 0
            then (
              select array_agg(trim(both from p) order by ord)
              from jsonb_array_elements_text(u->'perfis') with ordinality as arr(p, ord)
              where trim(both from p) <> ''
            )
          when coalesce(nullif(trim(both from u->>'perfil'), ''), '') <> ''
            then array[trim(both from u->>'perfil')]
          else null
        end
        from public.app_state s
        cross join lateral jsonb_array_elements(
          coalesce(s.payload->'usuarios', '[]'::jsonb)
        ) as u
        where s.tenant_id = e.tenant_id
          and (
            u->>'id' = e.app_user_id
            or lower(trim(both from coalesce(u->>'email', ''))) = lower(e.email)
          )
        order by case when u->>'id' = e.app_user_id then 0 else 1 end
        limit 1
      ),
      array[e.perfil]
    ) as perfis
  from public.email_access e
  join public.tenants t on t.id = e.tenant_id
  where lower(e.email) = lower(trim(p_email))
  limit 1
$$;

grant execute on function public.lookup_email_access(text) to anon, authenticated;

-- Usuário recusa convite de equipe (remove e-mail do Cadastros do gestor)
create or replace function public.decline_team_email_invite(p_email text)
returns table (
  removed boolean,
  gestor_email text
)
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

  delete from public.email_access where lower(email) = v_email;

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

grant execute on function public.decline_team_email_invite(text) to anon, authenticated;

-- Upsert/remoção de email_access pelo gestor (security definer — evita falha de RLS no ON CONFLICT)
create or replace function public.upsert_email_access_for_tenant(
  p_email text,
  p_tenant_id uuid,
  p_app_user_id text,
  p_perfil text,
  p_clinica_id text default null,
  p_nome text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(p_email));
  v_jwt_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_existing_tenant uuid;
  v_allowed boolean := false;
begin
  if v_uid is null then
    raise exception 'Não autenticado';
  end if;

  if v_email is null or v_email = '' then
    raise exception 'E-mail inválido';
  end if;

  if p_tenant_id is null then
    raise exception 'Organização não encontrada';
  end if;

  select
    exists (
      select 1
      from public.tenants t
      where t.id = p_tenant_id
        and (
          t.owner_user_id = v_uid
          or (v_jwt_email <> '' and lower(t.owner_email) = v_jwt_email)
          or t.id = public.current_tenant_id()
        )
    )
    or exists (
      select 1
      from public.profiles p
      where p.id = v_uid
        and p.tenant_id = p_tenant_id
        and upper(coalesce(p.perfil, '')) in ('GESTOR', 'ADMINISTRADOR')
    )
  into v_allowed;

  if not v_allowed then
    raise exception 'Sem permissão para cadastrar nesta organização';
  end if;

  select e.tenant_id
    into v_existing_tenant
  from public.email_access e
  where lower(e.email) = v_email;

  if v_existing_tenant is not null
     and v_existing_tenant is distinct from p_tenant_id then
    -- Realoca se o gestor controla o tenant antigo OU se não há usuário ativo
    -- com esse e-mail lá (vínculo órfão após exclusão incompleta).
    if not (
      exists (
        select 1
        from public.tenants t
        where t.id = v_existing_tenant
          and (
            t.owner_user_id = v_uid
            or (v_jwt_email <> '' and lower(t.owner_email) = v_jwt_email)
            or t.id = public.current_tenant_id()
          )
      )
      or exists (
        select 1
        from public.profiles p
        where p.id = v_uid
          and p.tenant_id = v_existing_tenant
      )
      or not exists (
        select 1
        from public.app_state s
        cross join lateral jsonb_array_elements(
          coalesce(s.payload->'usuarios', '[]'::jsonb)
        ) u
        where s.tenant_id = v_existing_tenant
          and lower(coalesce(u->>'email', '')) = v_email
          and coalesce((u->>'ativo')::boolean, false) = true
      )
    ) then
      raise exception 'Este e-mail já está vinculado a outra organização';
    end if;
  end if;

  insert into public.email_access (
    email,
    tenant_id,
    app_user_id,
    perfil,
    clinica_id,
    nome
  )
  values (
    v_email,
    p_tenant_id,
    p_app_user_id,
    p_perfil,
    nullif(trim(coalesce(p_clinica_id, '')), ''),
    nullif(trim(coalesce(p_nome, '')), '')
  )
  on conflict (email) do update
  set
    tenant_id = excluded.tenant_id,
    app_user_id = excluded.app_user_id,
    perfil = excluded.perfil,
    clinica_id = excluded.clinica_id,
    nome = excluded.nome;
end;
$$;

grant execute on function public.upsert_email_access_for_tenant(text, uuid, text, text, text, text)
  to authenticated;

drop function if exists public.remove_email_access_for_tenant(text);
drop function if exists public.remove_email_access_for_tenant(text, uuid);

create or replace function public.remove_email_access_for_tenant(
  p_email text,
  p_tenant_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(p_email));
  v_jwt_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_tenant uuid;
  v_app_user text;
  v_payload jsonb;
  v_allowed boolean := false;
begin
  if v_uid is null then
    raise exception 'Não autenticado';
  end if;

  if v_email is null or v_email = '' then
    return;
  end if;

  select e.tenant_id, e.app_user_id
    into v_tenant, v_app_user
  from public.email_access e
  where lower(e.email) = v_email;

  if v_tenant is null then
    v_tenant := p_tenant_id;
  elsif p_tenant_id is not null and p_tenant_id is distinct from v_tenant then
    raise exception 'Este e-mail pertence a outra organização';
  end if;

  if v_tenant is null then
    return;
  end if;

  select
    exists (
      select 1
      from public.tenants t
      where t.id = v_tenant
        and (
          t.owner_user_id = v_uid
          or (v_jwt_email <> '' and lower(t.owner_email) = v_jwt_email)
          or t.id = public.current_tenant_id()
        )
    )
    or exists (
      select 1
      from public.profiles p
      where p.id = v_uid
        and p.tenant_id = v_tenant
    )
  into v_allowed;

  if not v_allowed then
    raise exception 'Sem permissão para remover este e-mail';
  end if;

  delete from public.email_access where lower(email) = v_email;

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
              then u || jsonb_build_object('ativo', false)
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
end;
$$;

grant execute on function public.remove_email_access_for_tenant(text, uuid) to authenticated;

-- Admin do app_state: dono do tenant ou perfil GESTOR/ADMINISTRADOR.
create or replace function public.is_app_state_admin(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and p_tenant_id is not null
    and (
      exists (
        select 1
        from public.tenants t
        where t.id = p_tenant_id
          and (
            t.owner_user_id = auth.uid()
            or lower(coalesce(t.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
          )
      )
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.tenant_id = p_tenant_id
          and upper(coalesce(p.perfil, '')) in ('GESTOR', 'ADMINISTRADOR')
      )
      or exists (
        select 1
        from public.profiles p
        where p.tenant_id = p_tenant_id
          and upper(coalesce(p.perfil, '')) in ('GESTOR', 'ADMINISTRADOR')
          and lower(coalesce(p.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and coalesce(auth.jwt() ->> 'email', '') <> ''
      )
    );
$$;

create or replace function public.merge_app_state_usuarios(
  p_existing jsonb,
  p_incoming jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_ex jsonb;
  v_in jsonb;
  v_id text;
  v_seen text[] := array[]::text[];
  v_ex_perfil text;
  v_merged jsonb;
begin
  if p_incoming is null or jsonb_typeof(p_incoming) <> 'array' then
    return coalesce(p_existing, '[]'::jsonb);
  end if;
  if p_existing is null or jsonb_typeof(p_existing) <> 'array' then
    return p_incoming;
  end if;

  for v_in in select value from jsonb_array_elements(p_incoming) as t(value)
  loop
    v_id := coalesce(v_in->>'id', '');
    if v_id = '' then
      continue;
    end if;
    v_seen := array_append(v_seen, v_id);

    v_ex := null;
    select e.value
      into v_ex
    from jsonb_array_elements(p_existing) as e(value)
    where e.value->>'id' = v_id
    limit 1;

    if v_ex is null then
      v_out := v_out || jsonb_build_array(v_in);
      continue;
    end if;

    v_ex_perfil := upper(coalesce(v_ex->>'perfil', ''));
    if v_ex_perfil in ('GESTOR', 'ADMINISTRADOR') then
      v_merged := v_ex
        || jsonb_build_object(
          'nome', coalesce(nullif(v_in->>'nome', ''), v_ex->>'nome'),
          'posto', coalesce(v_in->>'posto', v_ex->>'posto'),
          'email', coalesce(nullif(v_in->>'email', ''), v_ex->>'email'),
          'login', coalesce(nullif(v_in->>'login', ''), v_ex->>'login'),
          'setorNome', coalesce(v_in->>'setorNome', v_ex->>'setorNome'),
          'ativo', coalesce((v_ex->>'ativo')::boolean, true),
          'perfil', v_ex->>'perfil'
        );
      if v_ex ? 'perfis' then
        v_merged := v_merged || jsonb_build_object('perfis', v_ex->'perfis');
      end if;
      v_out := v_out || jsonb_build_array(v_merged);
    else
      v_out := v_out || jsonb_build_array(v_in);
    end if;
  end loop;

  for v_ex in select value from jsonb_array_elements(p_existing) as t(value)
  loop
    v_id := coalesce(v_ex->>'id', '');
    if v_id = '' then
      continue;
    end if;
    if not (v_id = any (v_seen)) then
      v_out := v_out || jsonb_build_array(v_ex);
    end if;
  end loop;

  return v_out;
end;
$$;

create or replace function public.merge_app_state_payload_for_role(
  p_existing jsonb,
  p_incoming jsonb,
  p_is_admin boolean
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_merged jsonb;
  v_key text;
  v_protected text[] := array[
    'tenantMeta',
    'credenciais',
    'workflowEtapas',
    'pedidosExcluidosIds',
    'systemWipeId',
    'systemWipeAt',
    'systemRestoreId',
    'systemRestoreAt'
  ];
begin
  if p_is_admin or p_existing is null then
    return coalesce(p_incoming, '{}'::jsonb);
  end if;

  v_merged := coalesce(p_incoming, '{}'::jsonb);
  if jsonb_typeof(v_merged) <> 'object' then
    v_merged := '{}'::jsonb;
  end if;

  foreach v_key in array v_protected
  loop
    if p_existing ? v_key then
      v_merged := jsonb_set(v_merged, array[v_key], p_existing->v_key, true);
    else
      v_merged := v_merged - v_key;
    end if;
  end loop;

  v_merged := jsonb_set(
    v_merged,
    array['usuarios'],
    public.merge_app_state_usuarios(p_existing->'usuarios', v_merged->'usuarios'),
    true
  );

  return v_merged;
end;
$$;

-- Membros sincronizam o fluxo; admin grava tudo; setor não sobrescreve config sensível.
-- NOTA: definicao substituida por migration_seguranca_rpcs.sql (canonica, com merge por papel).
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

grant execute on function public.can_write_app_state(uuid) to authenticated, anon, service_role;
grant execute on function public.is_app_state_admin(uuid) to authenticated, service_role;
grant execute on function public.merge_app_state_usuarios(jsonb, jsonb) to authenticated, service_role;
grant execute on function public.merge_app_state_payload_for_role(jsonb, jsonb, boolean)
  to authenticated, service_role;
grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb)
  to authenticated, service_role;

-- Privileges for Data API (necessário quando "Automatically expose new tables" está desligado)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.tenants to authenticated;
grant select, insert, update, delete on table public.app_state to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.email_access to authenticated;
grant select on table public.tenants to anon;
grant select on table public.email_access to anon;
