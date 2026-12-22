-- Fecha a escrita direta (passo 5). Idempotente. Aplicar DEPOIS de publicar o frontend que usa
-- apenas RPCs (ver passo5-mapa.md) e DEPOIS de migration_seguranca_rpcs.sql.
--
-- Depois desta migration, authenticated só LÊ as tabelas abaixo; toda gravação passa por RPC
-- security definer (sync_pedidos_from_appdata, sync_domain_rows_from_appdata,
-- save_app_state_for_tenant, save/delete_planilha_livre_for_clinica,
-- sync_consumo_planilha_from_appdata, sync_app_kv_from_appdata, wipe_tenant_data, ...).
-- anon perde todo acesso direto a elas. Os donos das tabelas (postgres) continuam escrevendo
-- via as RPCs, que ignoram RLS.

-- ---------------------------------------------------------------------------
-- CORREÇÃO: can_write_app_state / is_app_state_admin devolviam NULL (e não false) para quem não
-- tem profile no tenant. Nas RPCs, `if not <NULL>` não dispara o `raise` => a checagem era
-- ignorada. Agora sempre booleano. (Em RLS NULL já equivalia a falso.)
-- ---------------------------------------------------------------------------
create or replace function public.can_write_app_state(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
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
    ),
    false
  );
$$;

create or replace function public.is_app_state_admin(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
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
    ),
    false
  );
$$;
-- Mesmo problema de NULL nas leituras de planilhas: `not (p = current_tenant_id() or can_write(...))`
-- dava NULL para quem não tem profile e deixava ler planilhas de qualquer tenant.
create or replace function public.fetch_planilhas_livres_for_tenant(p_tenant_id uuid)
returns table (clinica_id text, data jsonb, rev bigint)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_tenant_id is null then
    return;
  end if;
  if not coalesce(
    p_tenant_id = public.current_tenant_id() or public.can_write_app_state(p_tenant_id),
    false
  ) then
    raise exception 'Sem permissão para ler planilhas do tenant';
  end if;

  return query
  select pl.clinica_id::text, pl.data, pl.rev
  from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id;
end;
$$;

create or replace function public.fetch_planilha_livre_for_clinica(
  p_tenant_id uuid,
  p_clinica_id text
)
returns table (clinica_id text, data jsonb, rev bigint)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_tenant_id is null or nullif(p_clinica_id, '') is null then
    return;
  end if;
  if not coalesce(
    p_tenant_id = public.current_tenant_id() or public.can_write_app_state(p_tenant_id),
    false
  ) then
    raise exception 'Sem permissão para ler planilhas do tenant';
  end if;

  return query
  select pl.clinica_id::text, pl.data, pl.rev
  from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id
    and pl.clinica_id = p_clinica_id;
end;
$$;
-- ---------------------------------------------------------------------------
-- RPCs que faltavam (antes o cliente gravava direto na tabela)
-- ---------------------------------------------------------------------------
create or replace function public.delete_planilha_livre_for_clinica(
  p_tenant_id uuid,
  p_clinica_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_tenant_id is null or nullif(btrim(coalesce(p_clinica_id, '')), '') is null then
    raise exception 'tenant_id e clinica_id são obrigatórios';
  end if;
  if not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para excluir planilha do tenant';
  end if;
  delete from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id and pl.clinica_id = p_clinica_id;
end;
$$;

create or replace function public.sync_consumo_planilha_from_appdata(
  p_tenant_id uuid,
  p_rows jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  elem jsonb;
  v_clinica text;
begin
  if p_tenant_id is null or not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para sincronizar consumo';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    return;
  end if;
  for elem in select * from jsonb_array_elements(p_rows)
  loop
    v_clinica := nullif(btrim(coalesce(elem->>'clinica_id', '')), '');
    if v_clinica is null or jsonb_typeof(elem->'data') <> 'object' then
      continue;
    end if;
    insert into public.consumo_planilha (tenant_id, clinica_id, data, updated_at)
    values (p_tenant_id, v_clinica, elem->'data', now())
    on conflict (tenant_id, clinica_id) do update
      set data = excluded.data,
          updated_at = now();
  end loop;
end;
$$;

-- app_kv espelha chaves protegidas (credenciais / pedidosExcluidosIds / tenantMeta): só admin grava.
-- Não-admin: ignora em silêncio (mesma regra do merge de app_state para essas chaves).
create or replace function public.sync_app_kv_from_appdata(
  p_tenant_id uuid,
  p_rows jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  elem jsonb;
  v_key text;
begin
  if p_tenant_id is null or not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para sincronizar app_kv';
  end if;
  if not public.is_app_state_admin(p_tenant_id) then
    return;
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    return;
  end if;
  for elem in select * from jsonb_array_elements(p_rows)
  loop
    v_key := elem->>'key';
    if v_key is null or v_key not in ('credenciais', 'pedidosExcluidosIds', 'tenantMeta') then
      continue;
    end if;
    if elem->'data' is null then
      continue;
    end if;
    insert into public.app_kv (tenant_id, key, data, updated_at)
    values (p_tenant_id, v_key, elem->'data', now())
    on conflict (tenant_id, key) do update
      set data = excluded.data,
          updated_at = now();
  end loop;
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'delete_planilha_livre_for_clinica(uuid,text)',
    'sync_consumo_planilha_from_appdata(uuid,jsonb)',
    'sync_app_kv_from_appdata(uuid,jsonb)',
    'fetch_planilhas_livres_for_tenant(uuid)',
    'fetch_planilha_livre_for_clinica(uuid,text)'
  ]
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', fn);
    execute format('grant execute on function public.%s to authenticated, service_role', fn);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Revoga escrita direta nas tabelas de dados
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  pol record;
  v_tables text[] := array[
    'anexos', 'app_kv', 'app_state', 'app_state_backup', 'auditoria', 'chat_mensagens',
    'clinicas', 'consumo_planilha', 'empresas', 'materiais', 'medicamentos_precos',
    'notas_fiscais', 'notificacoes', 'pedido_historico', 'pedido_planilha_envio', 'pedidos',
    'planilhas_livres', 'processos_arquivados', 'reversoes', 'solemp', 'usuarios',
    'workflow_etapas'
  ];
begin
  foreach t in array v_tables
  loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);

    -- Políticas de escrita ficam sem efeito (sem grant) e seriam um risco se o grant voltasse.
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = t and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
  end loop;
end $$;

-- Tabelas novas do dono (postgres) em public não nascem com escrita aberta.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from authenticated;
