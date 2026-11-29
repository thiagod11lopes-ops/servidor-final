-- Garante profile+tenant para usuários HNMD (setores) após Auth.
-- Sem profile, current_tenant_id() é null e o RLS esconde app_state/pedidos/planilhas
-- (só o gestor via owner_user_id enxergava os dados).

create or replace function public.ensure_hnmd_member_profile(
  p_perfil text default 'CLINICA',
  p_app_user_id text default null
)
returns table (
  tenant_id uuid,
  app_user_id text,
  perfil text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_tenant uuid;
  v_perfil text;
  v_app text;
begin
  if v_uid is null then
    raise exception 'Não autenticado';
  end if;

  select u.email into v_email
  from auth.users u
  where u.id = v_uid;

  v_perfil := coalesce(nullif(upper(trim(p_perfil)), ''), 'CLINICA');
  v_app := coalesce(nullif(trim(p_app_user_id), ''), 'user-hnmd-' || replace(v_uid::text, '-', ''));

  -- Já tem profile: atualiza perfil/app_user_id e devolve.
  if exists (select 1 from public.profiles p where p.id = v_uid) then
    update public.profiles p
    set
      perfil = v_perfil,
      app_user_id = coalesce(nullif(trim(p_app_user_id), ''), p.app_user_id),
      email = coalesce(nullif(trim(v_email), ''), p.email)
    where p.id = v_uid;

    return query
    select p.tenant_id, p.app_user_id, p.perfil
    from public.profiles p
    where p.id = v_uid;
    return;
  end if;

  -- Tenant da organização (app_state ativo → único tenant).
  select a.tenant_id into v_tenant
  from public.app_state a
  order by a.updated_at desc nulls last
  limit 1;

  if v_tenant is null then
    select t.id into v_tenant
    from public.tenants t
    order by t.created_at nulls last
    limit 1;
  end if;

  if v_tenant is null then
    raise exception 'Nenhuma organização encontrada para vincular o setor HNMD.';
  end if;

  insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
  values (
    v_uid,
    v_tenant,
    v_app,
    coalesce(nullif(trim(v_email), ''), v_uid::text || '@hnmd.local'),
    v_perfil
  )
  on conflict (id) do update
    set tenant_id = excluded.tenant_id,
        app_user_id = excluded.app_user_id,
        email = excluded.email,
        perfil = excluded.perfil;

  return query
  select p.tenant_id, p.app_user_id, p.perfil
  from public.profiles p
  where p.id = v_uid;
end;
$$;

grant execute on function public.ensure_hnmd_member_profile(text, text)
  to authenticated;

-- Backfill: Auth HNMD sem profile → vincula ao tenant do app_state.
do $$
declare
  v_tenant uuid;
  r record;
begin
  select a.tenant_id into v_tenant
  from public.app_state a
  order by a.updated_at desc nulls last
  limit 1;

  if v_tenant is null then
    select t.id into v_tenant from public.tenants t order by t.created_at limit 1;
  end if;

  if v_tenant is null then
    return;
  end if;

  for r in
    select u.id, u.email, coalesce(u.raw_user_meta_data->>'isGestor', 'false') as is_gestor
    from auth.users u
    left join public.profiles p on p.id = u.id
    where p.id is null
      and (
        lower(coalesce(u.email, '')) like '%@hnmd.local'
        or coalesce(u.raw_user_meta_data->>'codigo', '') <> ''
      )
  loop
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values (
      r.id,
      v_tenant,
      'user-hnmd-' || replace(r.id::text, '-', ''),
      coalesce(nullif(trim(r.email), ''), r.id::text || '@hnmd.local'),
      case when r.is_gestor in ('true', 't', '1') then 'GESTOR' else 'CLINICA' end
    )
    on conflict (id) do nothing;
  end loop;
end;
$$;
