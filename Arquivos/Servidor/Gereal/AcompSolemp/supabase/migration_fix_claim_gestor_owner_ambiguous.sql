-- Corrige: column reference "owner_user_id" is ambiguous
-- em public.claim_gestor_tenant_for_current_user()
-- (RETURNS TABLE declara owner_user_id e conflita com tenants.owner_user_id).

create or replace function public.claim_gestor_tenant_for_current_user()
returns table (
  tenant_id uuid,
  org_code text,
  owner_email text,
  owner_user_id uuid,
  created_at timestamptz,
  gestor_since date,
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
  v_tenant public.tenants%rowtype;
  v_app text;
begin
  if v_uid is null then
    raise exception 'Nao autenticado.';
  end if;

  select lower(u.email) into v_email
  from auth.users u
  where u.id = v_uid;

  if v_email is null or v_email = '' then
    raise exception 'E-mail do usuario autenticado nao encontrado.';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id = v_uid
      and upper(p.perfil) in ('GESTOR', 'ADMINISTRADOR')
  ) then
    return query
    select
      t.id,
      t.org_code,
      t.owner_email,
      t.owner_user_id,
      t.created_at,
      t.gestor_since,
      p.app_user_id,
      p.perfil
    from public.profiles p
    join public.tenants t on t.id = p.tenant_id
    where p.id = v_uid;
    return;
  end if;

  select t.* into v_tenant
  from public.tenants t
  where lower(t.owner_email) = v_email
  limit 1;

  if v_tenant.id is null then
    return;
  end if;

  v_app := 'user-owner-' || v_tenant.id::text;

  update public.tenants as t
  set owner_user_id = v_uid
  where t.id = v_tenant.id
    and (t.owner_user_id is null or t.owner_user_id <> v_uid);

  insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
  values (v_uid, v_tenant.id, v_app, v_email, 'GESTOR')
  on conflict (id) do update
    set tenant_id = excluded.tenant_id,
        app_user_id = excluded.app_user_id,
        email = excluded.email,
        perfil = 'GESTOR';

  return query
  select
    v_tenant.id,
    v_tenant.org_code,
    v_email,
    v_uid,
    v_tenant.created_at,
    coalesce(
      (select t2.gestor_since from public.tenants t2 where t2.id = v_tenant.id),
      v_tenant.gestor_since
    ),
    v_app,
    'GESTOR'::text;
end;
$$;

revoke all on function public.claim_gestor_tenant_for_current_user() from public;
grant execute on function public.claim_gestor_tenant_for_current_user() to authenticated;
grant execute on function public.claim_gestor_tenant_for_current_user() to service_role;
