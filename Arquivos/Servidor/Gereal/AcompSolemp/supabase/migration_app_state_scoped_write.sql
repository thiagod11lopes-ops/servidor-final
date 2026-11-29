-- AcompOPMS — gravação scoped do app_state
-- Objetivo: membros do tenant continuam sincronizando o fluxo (pedidos, planilhas,
-- histórico, arquivados…), mas NÃO podem sobrescrever configuração sensível
-- (tenantMeta, credenciais, workflowEtapas, exclusões, marcadores de wipe/restore)
-- nem apagar/rebaixar contas GESTOR/ADMINISTRADOR.
-- Gestor/dono da organização mantém gravação integral.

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

grant execute on function public.is_app_state_admin(uuid) to authenticated, service_role;

-- Une listas de usuarios: setor nao remove ninguem do servidor e nao altera perfil de gestor.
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

  -- Impede wipe: usuarios que sumiram no payload do setor permanecem.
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

grant execute on function public.merge_app_state_usuarios(jsonb, jsonb) to authenticated, service_role;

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

grant execute on function public.merge_app_state_payload_for_role(jsonb, jsonb, boolean)
  to authenticated, service_role;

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

grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb)
  to authenticated, service_role;

notify pgrst, 'reload schema';
