-- Fase 10 — domínios restantes no servidor (backup SQL):
-- auditoria, medicamentos_precos, consumo_planilha, app_kv (credenciais/excluidos/tenantMeta).

create table if not exists public.auditoria (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);

create table if not exists public.medicamentos_precos (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);

create table if not exists public.consumo_planilha (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  clinica_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, clinica_id)
);

create index if not exists consumo_planilha_tenant_updated_at_idx
  on public.consumo_planilha (tenant_id, updated_at desc);

-- Chaves pequenas que ficam no blob e também no SQL (backup / dump de tabelas).
create table if not exists public.app_kv (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  key text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, key)
);

alter table public.auditoria enable row level security;
alter table public.medicamentos_precos enable row level security;
alter table public.consumo_planilha enable row level security;
alter table public.app_kv enable row level security;

do $$
declare t text;
begin
  foreach t in array array['auditoria','medicamentos_precos','consumo_planilha','app_kv'] loop
    execute format('drop policy if exists %I on public.%I', t||'_select_tenant', t);
    execute format('drop policy if exists %I on public.%I', t||'_write_tenant', t);
    execute format('drop policy if exists %I on public.%I', t||'_update_tenant', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete_tenant', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))',
      t||'_select_tenant', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.can_write_app_state(tenant_id))',
      t||'_write_tenant', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.can_write_app_state(tenant_id)) with check (public.can_write_app_state(tenant_id))',
      t||'_update_tenant', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.can_write_app_state(tenant_id))',
      t||'_delete_tenant', t
    );
  end loop;
end $$;

grant select, insert, update, delete on table public.auditoria to authenticated;
grant select, insert, update, delete on table public.medicamentos_precos to authenticated;
grant select, insert, update, delete on table public.consumo_planilha to authenticated;
grant select, insert, update, delete on table public.app_kv to authenticated;
grant select, insert, update, delete on table public.auditoria to service_role;
grant select, insert, update, delete on table public.medicamentos_precos to service_role;
grant select, insert, update, delete on table public.consumo_planilha to service_role;
grant select, insert, update, delete on table public.app_kv to service_role;

-- Amplia allowlist do dual-write genérico (arrays com id).
create or replace function public.sync_domain_rows_from_appdata(
  p_tenant_id uuid,
  p_table text,
  p_rows jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  elem jsonb;
  v_id text;
  v_data jsonb;
  v_pedido text;
  v_path text;
begin
  if p_tenant_id is null or not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para sincronizar domínio';
  end if;

  if p_table not in (
    'anexos',
    'pedido_historico',
    'chat_mensagens',
    'reversoes',
    'notificacoes',
    'processos_arquivados',
    'clinicas',
    'empresas',
    'materiais',
    'usuarios',
    'workflow_etapas',
    'solemp',
    'notas_fiscais',
    'auditoria',
    'medicamentos_precos'
  ) then
    raise exception 'Tabela normalizada não permitida: %', p_table;
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    return;
  end if;

  for elem in select * from jsonb_array_elements(p_rows)
  loop
    v_id := coalesce(elem->>'id', elem->'data'->>'id');
    if nullif(v_id, '') is null then
      continue;
    end if;
    v_data := coalesce(elem->'data', elem);

    if p_table = 'anexos' then
      v_data := v_data - 'conteudoBase64';
      v_pedido := coalesce(elem->>'pedido_id', v_data->>'pedidoId');
      v_path := coalesce(elem->>'storage_path', v_data->>'storagePath');
      insert into public.anexos (tenant_id, id, pedido_id, storage_path, data, updated_at)
      values (p_tenant_id, v_id, v_pedido, v_path, v_data, now())
      on conflict (tenant_id, id) do update
        set pedido_id = excluded.pedido_id,
            storage_path = excluded.storage_path,
            data = excluded.data,
            updated_at = now();
    else
      execute format(
        'insert into public.%I (tenant_id, id, data, updated_at)
         values ($1, $2, $3, now())
         on conflict (tenant_id, id) do update
           set data = excluded.data,
               updated_at = now()',
        p_table
      )
      using p_tenant_id, v_id, v_data;
    end if;
  end loop;
end;
$$;

grant execute on function public.sync_domain_rows_from_appdata(uuid, text, jsonb)
  to authenticated, service_role;

-- Backfill one-shot a partir do blob ainda presente em app_state.
insert into public.auditoria (tenant_id, id, data, updated_at)
select s.tenant_id, e->>'id', e, now()
from public.app_state s
cross join lateral jsonb_array_elements(coalesce(s.payload->'auditoria', '[]'::jsonb)) e
where nullif(e->>'id', '') is not null
on conflict (tenant_id, id) do update set data = excluded.data, updated_at = now();

insert into public.medicamentos_precos (tenant_id, id, data, updated_at)
select s.tenant_id, e->>'id', e, now()
from public.app_state s
cross join lateral jsonb_array_elements(coalesce(s.payload->'medicamentosPrecos', '[]'::jsonb)) e
where nullif(e->>'id', '') is not null
on conflict (tenant_id, id) do update set data = excluded.data, updated_at = now();

insert into public.consumo_planilha (tenant_id, clinica_id, data, updated_at)
select s.tenant_id, kv.key, kv.value, now()
from public.app_state s
cross join lateral jsonb_each(coalesce(s.payload->'consumoPlanilha', '{}'::jsonb)) kv
where nullif(kv.key, '') is not null
on conflict (tenant_id, clinica_id) do update set data = excluded.data, updated_at = now();

insert into public.app_kv (tenant_id, key, data, updated_at)
select s.tenant_id, 'credenciais', coalesce(s.payload->'credenciais', '{}'::jsonb), now()
from public.app_state s
where s.payload ? 'credenciais'
on conflict (tenant_id, key) do update set data = excluded.data, updated_at = now();

insert into public.app_kv (tenant_id, key, data, updated_at)
select s.tenant_id, 'pedidosExcluidosIds', coalesce(s.payload->'pedidosExcluidosIds', '[]'::jsonb), now()
from public.app_state s
where s.payload ? 'pedidosExcluidosIds'
on conflict (tenant_id, key) do update set data = excluded.data, updated_at = now();

insert into public.app_kv (tenant_id, key, data, updated_at)
select s.tenant_id, 'tenantMeta', s.payload->'tenantMeta', now()
from public.app_state s
where s.payload ? 'tenantMeta' and s.payload->'tenantMeta' is not null
on conflict (tenant_id, key) do update set data = excluded.data, updated_at = now();
