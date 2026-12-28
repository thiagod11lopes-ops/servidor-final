-- Perfil ADMINISTRADOR só nasce do cadastro HNMD gravado pelo Dashboard (app_metadata).
-- O cliente não escolhe este perfil: ensure_hnmd_member_profile continua recusando ADMINISTRADOR.
-- Idempotente.

create or replace function public.ensure_hnmd_admin_profile(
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
  v_meta jsonb;
  v_trusted boolean := false;
  v_is_admin boolean := false;
  v_is_gestor boolean := false;
  v_app text;
  v_tenant uuid;
  v_count integer;
  v_prof record;
begin
  if v_uid is null then
    raise exception 'Não autenticado';
  end if;

  select u.email, coalesce(u.raw_app_meta_data, '{}'::jsonb)
    into v_email, v_meta
  from auth.users u
  where u.id = v_uid;

  v_trusted := lower(coalesce(v_meta->>'hnmd', 'false')) = 'true';
  v_is_admin := lower(coalesce(v_meta->>'isAdmin', 'false')) = 'true';
  v_is_gestor := lower(coalesce(v_meta->>'isGestor', 'false')) = 'true';

  if not v_trusted or not v_is_admin or v_is_gestor then
    raise exception 'Perfil de administrador não autorizado para esta conta';
  end if;

  if nullif(btrim(coalesce(p_app_user_id, '')), '') is not null
     and btrim(p_app_user_id) <> v_uid::text then
    raise exception 'app_user_id inválido';
  end if;
  v_app := coalesce(nullif(btrim(coalesce(p_app_user_id, '')), ''), 'user-hnmd-' || replace(v_uid::text, '-', ''));

  select p.* into v_prof from public.profiles p where p.id = v_uid;

  if v_prof.id is not null and upper(coalesce(v_prof.perfil, '')) = 'GESTOR' then
    raise exception 'Conta de gestor não pode ser convertida em administrador';
  end if;

  if nullif(v_meta->>'tenant_id', '') is not null then
    select t.id into v_tenant
    from public.tenants t
    where t.id::text = v_meta->>'tenant_id';
  end if;

  if v_tenant is null and v_prof.id is not null then
    v_tenant := v_prof.tenant_id;
  end if;

  if v_tenant is null then
    select count(*) into v_count from public.tenants;
    if v_count = 1 then
      select t.id into v_tenant from public.tenants t limit 1;
    elsif v_count > 1 then
      raise exception 'Organização ambígua: o cadastro do administrador não informa a organização.';
    end if;
  end if;

  if v_tenant is null then
    raise exception 'Nenhuma organização encontrada para vincular o administrador.';
  end if;

  if v_prof.id is null then
    insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
    values (
      v_uid,
      v_tenant,
      v_app,
      coalesce(nullif(btrim(v_email), ''), v_uid::text || '@hnmd.local'),
      'ADMINISTRADOR'
    )
    on conflict (id) do nothing;
  else
    update public.profiles p
    set
      tenant_id = v_tenant,
      perfil = 'ADMINISTRADOR',
      app_user_id = coalesce(nullif(btrim(p.app_user_id), ''), v_app),
      email = coalesce(nullif(btrim(v_email), ''), p.email)
    where p.id = v_uid
      and upper(coalesce(p.perfil, '')) <> 'GESTOR';
  end if;

  return query
  select p.tenant_id, p.app_user_id, p.perfil from public.profiles p where p.id = v_uid;
end;
$$;

revoke all on function public.ensure_hnmd_admin_profile(text) from public, anon;
grant execute on function public.ensure_hnmd_admin_profile(text) to authenticated;
grant execute on function public.ensure_hnmd_admin_profile(text) to service_role;
