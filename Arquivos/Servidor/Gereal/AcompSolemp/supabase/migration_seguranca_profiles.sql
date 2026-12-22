-- Segurança de perfil/organização (auditoria, passo 3). Idempotente.
--
-- Problemas corrigidos:
--   1) ensure_hnmd_member_profile aceitava o perfil do cliente e alterava o perfil de um profile
--      já existente (qualquer autenticado virava GESTOR/ADMINISTRADOR) e vinculava o usuário ao
--      tenant do app_state mais recente.
--   2) profiles era gravável pelo próprio usuário (update de tenant_id/perfil).
--
-- Modelo de confiança do setor HNMD:
--   * O Dashboard (service role) grava auth.users.raw_app_meta_data = { hnmd, funcoes[], isGestor }.
--     app_metadata NÃO é editável pelo usuário (user_metadata é, e por isso não é usado aqui).
--   * Com app_metadata.hnmd = true ("confiável"): o perfil pedido precisa estar em funcoes[].
--   * Sem app_metadata (conta ainda não sincronizada pelo Dashboard): o perfil de um profile
--     existente NUNCA muda; um profile novo só pode ser criado com perfil não privilegiado.
--     (Risco residual: troca lateral de setor até o Dashboard sincronizar a conta.)
--   * GESTOR/ADMINISTRADOR/SUPER_ADMIN nunca são concedidos por esta função.
--   * Tenant: app_metadata.tenant_id (se houver) ou, se existir exatamente 1 organização, ela.
--     Com várias organizações e sem app_metadata.tenant_id, a função recusa (ambíguo).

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
  v_meta jsonb;
  v_trusted boolean := false;
  v_is_gestor boolean := false;
  v_funcoes text[] := '{}';
  v_perfil text;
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
  v_is_gestor := lower(coalesce(v_meta->>'isGestor', 'false')) = 'true';

  if v_trusted and jsonb_typeof(v_meta->'funcoes') = 'array' then
    select coalesce(array_agg(upper(btrim(x))), '{}')
      into v_funcoes
    from jsonb_array_elements_text(v_meta->'funcoes') as x;
  end if;

  select p.* into v_prof from public.profiles p where p.id = v_uid;

  -- Gestor não é gerenciado por esta função: devolve o profile existente sem alterar.
  if v_is_gestor then
    if v_prof.id is null then
      raise exception 'Perfil de gestor não é criado por esta função';
    end if;
    return query
    select p.tenant_id, p.app_user_id, p.perfil from public.profiles p where p.id = v_uid;
    return;
  end if;

  v_perfil := coalesce(nullif(upper(btrim(p_perfil)), ''), 'CLINICA');
  if v_perfil in ('GESTOR', 'ADMINISTRADOR', 'SUPER_ADMIN') then
    raise exception 'Perfil não permitido para setor HNMD';
  end if;
  if v_trusted and not (v_perfil = any (v_funcoes)) then
    raise exception 'Perfil não autorizado para este usuário';
  end if;

  -- app_user_id: só o próprio uid (ou vazio). Nunca o id de outra pessoa.
  if nullif(btrim(coalesce(p_app_user_id, '')), '') is not null
     and btrim(p_app_user_id) <> v_uid::text then
    raise exception 'app_user_id inválido';
  end if;
  v_app := coalesce(nullif(btrim(coalesce(p_app_user_id, '')), ''), 'user-hnmd-' || replace(v_uid::text, '-', ''));

  -- Já tem profile.
  if v_prof.id is not null then
    -- Perfil privilegiado existente nunca é alterado aqui.
    if upper(coalesce(v_prof.perfil, '')) in ('GESTOR', 'ADMINISTRADOR') then
      return query
      select p.tenant_id, p.app_user_id, p.perfil from public.profiles p where p.id = v_uid;
      return;
    end if;

    update public.profiles p
    set
      perfil = case when v_trusted then v_perfil else p.perfil end,
      app_user_id = coalesce(nullif(btrim(p.app_user_id), ''), v_app),
      email = coalesce(nullif(btrim(v_email), ''), p.email)
    where p.id = v_uid;

    return query
    select p.tenant_id, p.app_user_id, p.perfil from public.profiles p where p.id = v_uid;
    return;
  end if;

  -- Profile novo: resolve a organização por fonte confiável.
  if nullif(v_meta->>'tenant_id', '') is not null then
    select t.id into v_tenant
    from public.tenants t
    where t.id::text = v_meta->>'tenant_id';
  end if;

  if v_tenant is null then
    select count(*) into v_count from public.tenants;
    if v_count = 1 then
      select t.id into v_tenant from public.tenants t limit 1;
    elsif v_count > 1 then
      raise exception 'Organização ambígua: o cadastro do setor não informa a organização.';
    end if;
  end if;

  if v_tenant is null then
    raise exception 'Nenhuma organização encontrada para vincular o setor HNMD.';
  end if;

  insert into public.profiles (id, tenant_id, app_user_id, email, perfil)
  values (
    v_uid,
    v_tenant,
    v_app,
    coalesce(nullif(btrim(v_email), ''), v_uid::text || '@hnmd.local'),
    v_perfil
  )
  on conflict (id) do nothing;

  return query
  select p.tenant_id, p.app_user_id, p.perfil from public.profiles p where p.id = v_uid;
end;
$$;

grant execute on function public.ensure_hnmd_member_profile(text, text) to authenticated;
grant execute on function public.ensure_hnmd_member_profile(text, text) to service_role;

-- profiles: o usuário não atualiza o próprio registro (tenant_id/perfil só mudam por RPC security definer).
drop policy if exists profiles_update_own on public.profiles;
revoke all on public.profiles from anon;
revoke update, truncate, references, trigger on public.profiles from authenticated;

-- Criação do próprio profile só em dois casos legítimos:
--   a) convite do gestor (email_access) que bate com e-mail, organização, app_user_id e perfil;
--   b) o próprio dono criando o profile GESTOR da organização que ele é dono.
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check (
    id = auth.uid()
    and (
      exists (
        select 1
        from public.email_access ea
        where lower(ea.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and lower(ea.email) = lower(profiles.email)
          and ea.tenant_id = profiles.tenant_id
          and ea.app_user_id = profiles.app_user_id
          and upper(coalesce(ea.perfil, '')) = upper(coalesce(profiles.perfil, ''))
      )
      or (
        upper(coalesce(profiles.perfil, '')) = 'GESTOR'
        and exists (
          select 1
          from public.tenants t
          where t.id = profiles.tenant_id
            and t.owner_user_id = auth.uid()
        )
      )
    )
  );
