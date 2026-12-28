-- Exclusão individual de PED. Mantém apenas identificadores técnicos para impedir
-- que uma estação desatualizada regrave o processo excluído.
create table if not exists public.pedidos_excluidos (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  pedido_id text not null,
  clinica_id text,
  row_ids jsonb not null default '[]'::jsonb,
  deleted_at timestamptz not null default now(),
  primary key (tenant_id, pedido_id)
);
alter table public.pedidos_excluidos enable row level security;
revoke all on table public.pedidos_excluidos from public, anon, authenticated;

create or replace function public.exclusao_array(p jsonb)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end;
$$;

create or replace function public.exclusao_linhas_pedido(p_id text, p_pedido jsonb, p_envio jsonb)
returns text[] language plpgsql immutable as $$
declare
  v_ids text[];
begin
  select coalesce(array_agg(distinct x.id), array[]::text[]) into v_ids
  from (
    select value as id
    from jsonb_array_elements_text(public.exclusao_array(p_pedido->'consumoRowIds'))
    union all
    select l->>'id'
    from unnest(array['imhMedicamentoLinhas','imhAbaLinhas','divMaterialLinhas']) as k(nome)
    cross join lateral jsonb_array_elements(public.exclusao_array(p_envio->k.nome)) l
  ) x
  where nullif(x.id, '') is not null;

  if cardinality(v_ids) = 0 then
    select coalesce(array_agg(distinct x.id), array[]::text[]) into v_ids
    from (
      select coalesce(nullif(l->>'pacienteGrupoId', ''), l->>'id') as id
      from jsonb_array_elements(public.exclusao_array(p_envio->'linhas')) l
    ) x
    where nullif(x.id, '') is not null;
  end if;

  if cardinality(v_ids) = 0 and p_id is not null and p_id not like 'pedido-lote-%' then
    v_ids := array[case when p_id like 'pedido-%' then substr(p_id, 8) else p_id end];
  end if;
  return v_ids;
end;
$$;

create or replace function public.exclusao_filtrar_ids(p jsonb, p_ids text[])
returns jsonb language sql immutable as $$
  select case
    when jsonb_typeof(p) = 'array' then coalesce(
      (select jsonb_agg(e.value order by e.ord)
       from jsonb_array_elements(p) with ordinality e(value, ord)
       where not ((e.value #>> '{}') = any(p_ids))),
      '[]'::jsonb)
    else p
  end;
$$;

create or replace function public.exclusao_liberar_planilha(p_data jsonb, p_ids text[], p_consumo boolean)
returns jsonb language plpgsql immutable as $$
declare
  v jsonb := p_data;
  v_key text;
  v_sub jsonb;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' or coalesce(cardinality(p_ids), 0) = 0 then
    return p_data;
  end if;

  if p_consumo then
    foreach v_key in array array['finalizedRowIds','finalizedAuditoriaRowIds','finalizedMaterialRowIds']
    loop
      if jsonb_typeof(v->v_key) = 'array' then
        v := jsonb_set(v, array[v_key], public.exclusao_filtrar_ids(v->v_key, p_ids));
      end if;
    end loop;
  else
    if jsonb_typeof(v->'finalizedDivMaterialIds') = 'array' then
      v := jsonb_set(v, '{finalizedDivMaterialIds}',
        public.exclusao_filtrar_ids(v->'finalizedDivMaterialIds', p_ids));
    end if;
    foreach v_key in array array['imh','imhMedicamento']
    loop
      v_sub := v->v_key;
      if jsonb_typeof(v_sub) = 'object' and jsonb_typeof(v_sub->'finalizedImhIds') = 'array' then
        v := jsonb_set(v, array[v_key, 'finalizedImhIds'],
          public.exclusao_filtrar_ids(v_sub->'finalizedImhIds', p_ids));
      end if;
    end loop;
    if v is distinct from p_data then
      v := jsonb_set(v, '{editedAt}', to_jsonb(
        to_char(
          greatest(
            clock_timestamp(),
            case when coalesce(p_data->>'editedAt', '') ~ '^\d{4}-\d{2}-\d{2}T'
                 then (p_data->>'editedAt')::timestamptz + interval '1 millisecond'
                 else clock_timestamp() end
          ) at time zone 'utc',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ));
    end if;
  end if;
  return v;
end;
$$;

-- Linhas liberadas por exclusão que não pertencem a outro PED existente.
create or replace function public.exclusao_linhas_liberadas(p_tenant uuid, p_clinica text)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  v_ids text[];
  v_usadas text[];
begin
  select coalesce(array_agg(distinct r.value), array[]::text[]) into v_ids
  from public.pedidos_excluidos d
  cross join lateral jsonb_array_elements_text(d.row_ids) r
  where d.tenant_id = p_tenant
    and (d.clinica_id is null or d.clinica_id = p_clinica);

  if cardinality(v_ids) = 0 then
    return v_ids;
  end if;

  select coalesce(array_agg(distinct u.id), array[]::text[]) into v_usadas
  from public.pedidos p
  left join public.pedido_planilha_envio e
    on e.tenant_id = p.tenant_id and e.pedido_id = p.id
  cross join lateral unnest(public.exclusao_linhas_pedido(p.id, p.data, e.data)) as u(id)
  where p.tenant_id = p_tenant
    and (p_clinica is null or p.data->>'clinicaId' = p_clinica);

  select coalesce(array_agg(x), array[]::text[]) into v_ids
  from unnest(v_ids) x
  where not (x = any(v_usadas));
  return v_ids;
end;
$$;

create or replace function public.exclusao_limpar_payload(p_tenant uuid, p_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := p_payload;
  v_ids text[];
  v_meta jsonb;
  v_key text;
  v_arr jsonb;
  v_obj jsonb;
  v_item record;
  v_liberadas text[];
  v_novo jsonb;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return p_payload;
  end if;

  select coalesce(array_agg(d.pedido_id order by d.deleted_at, d.pedido_id), array[]::text[]),
         coalesce(jsonb_object_agg(d.pedido_id,
           jsonb_build_object('clinicaId', d.clinica_id, 'rowIds', d.row_ids)), '{}'::jsonb)
    into v_ids, v_meta
  from public.pedidos_excluidos d
  where d.tenant_id = p_tenant;

  if cardinality(v_ids) = 0 then
    return v;
  end if;

  v := jsonb_set(v, '{pedidosExclusoes}', v_meta, true);

  select coalesce(jsonb_agg(to_jsonb(x.id) order by x.ord), '[]'::jsonb) into v_arr
  from (
    select e.value as id, min(e.ord) as ord
    from (
      select value, ordinality as ord
      from jsonb_array_elements_text(public.exclusao_array(v->'pedidosExcluidosIds')) with ordinality
      union all
      select d, 1000000 + o
      from unnest(v_ids) with ordinality t(d, o)
    ) e
    group by e.value
  ) x;
  v := jsonb_set(v, '{pedidosExcluidosIds}', v_arr, true);

  if jsonb_typeof(v->'pedidos') = 'array' then
    select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb) into v_arr
    from jsonb_array_elements(v->'pedidos') with ordinality e(value, ord)
    where not coalesce((e.value->>'id') = any(v_ids), false);
    v := jsonb_set(v, '{pedidos}', v_arr);
  end if;

  foreach v_key in array array[
    'historico','notificacoes','solemp','notasFiscais','arquivos',
    'reversoes','processosArquivados','auditoria','chatMensagens'
  ]
  loop
    if jsonb_typeof(v->v_key) = 'array' then
      select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb) into v_arr
      from jsonb_array_elements(v->v_key) with ordinality e(value, ord)
      where not coalesce((e.value->>'pedidoId') = any(v_ids), false);
      v := jsonb_set(v, array[v_key], v_arr);
    end if;
  end loop;

  foreach v_key in array array['pedidoPlanilhaEnvio','planilhaAnexosPorPedido']
  loop
    if jsonb_typeof(v->v_key) = 'object' then
      v := jsonb_set(v, array[v_key], (v->v_key) - v_ids);
    end if;
  end loop;

  foreach v_key in array array['planilhasLivres','consumoPlanilha']
  loop
    if jsonb_typeof(v->v_key) = 'object' then
      v_obj := v->v_key;
      for v_item in select key, value from jsonb_each(v_obj)
      loop
        v_liberadas := public.exclusao_linhas_liberadas(p_tenant, v_item.key);
        v_novo := public.exclusao_liberar_planilha(v_item.value, v_liberadas, v_key = 'consumoPlanilha');
        if v_novo is distinct from v_item.value then
          v_obj := jsonb_set(v_obj, array[v_item.key], v_novo);
        end if;
      end loop;
      v := jsonb_set(v, array[v_key], v_obj);
    end if;
  end loop;

  return v;
end;
$$;
create or replace function public.bloquear_regravacao_pedido_excluido()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ids text[];
  v_id text;
begin
  if tg_table_name = 'pedidos' then
    v_ids := array[new.id];
  elsif tg_table_name = 'pedido_planilha_envio' then
    v_ids := array[new.pedido_id];
  elsif tg_table_name = 'anexos' then
    v_ids := array[new.pedido_id, new.data->>'pedidoId'];
  else
    v_ids := array[new.data->>'pedidoId'];
  end if;

  foreach v_id in array v_ids
  loop
    if nullif(v_id, '') is null then continue; end if;
    perform pg_advisory_xact_lock_shared(
      hashtextextended('excluir-pedido:' || new.tenant_id::text || ':' || v_id, 0));
    if exists (
      select 1 from public.pedidos_excluidos d
      where d.tenant_id = new.tenant_id and d.pedido_id = v_id
    ) then
      return null;
    end if;
  end loop;
  return new;
end;
$$;

create or replace function public.exclusao_proteger_planilha()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ids text[];
begin
  if not exists (
    select 1
    from public.pedidos_excluidos d
    cross join lateral jsonb_array_elements_text(d.row_ids) r
    where d.tenant_id = new.tenant_id
      and (d.clinica_id is null or d.clinica_id = new.clinica_id)
      and (
        public.exclusao_array(new.data->'finalizedDivMaterialIds') ? r.value
        or public.exclusao_array(new.data->'imh'->'finalizedImhIds') ? r.value
        or public.exclusao_array(new.data->'imhMedicamento'->'finalizedImhIds') ? r.value
        or public.exclusao_array(new.data->'finalizedRowIds') ? r.value
        or public.exclusao_array(new.data->'finalizedAuditoriaRowIds') ? r.value
        or public.exclusao_array(new.data->'finalizedMaterialRowIds') ? r.value
      )
  ) then
    return new;
  end if;
  v_ids := public.exclusao_linhas_liberadas(new.tenant_id, new.clinica_id);
  new.data := public.exclusao_liberar_planilha(new.data, v_ids, tg_table_name = 'consumo_planilha');
  return new;
end;
$$;

create or replace function public.exclusao_proteger_estado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    -- Zerar o sistema ou restaurar um backup substitui o estado inteiro.
    if (
      coalesce(new.payload->>'systemWipeId', '') <> ''
      and (new.payload->>'systemWipeId') is distinct from (old.payload->>'systemWipeId')
    ) or (
      coalesce(new.payload->>'systemRestoreId', '') <> ''
      and (new.payload->>'systemRestoreId') is distinct from (old.payload->>'systemRestoreId')
    ) then
      delete from public.pedidos_excluidos where tenant_id = new.tenant_id;
      new.payload := new.payload - 'pedidosExclusoes';
      return new;
    end if;
  end if;

  if tg_table_name = 'app_state' then
    new.payload := public.exclusao_limpar_payload(new.tenant_id, new.payload);
  end if;
  return new;
end;
$$;

create or replace function public.exclusao_proteger_kv()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.key = 'pedidosExcluidosIds' and jsonb_typeof(new.data) = 'array' then
    select coalesce(jsonb_agg(to_jsonb(x.id)), '[]'::jsonb) into new.data
    from (
      select value as id from jsonb_array_elements_text(new.data)
      union
      select d.pedido_id from public.pedidos_excluidos d where d.tenant_id = new.tenant_id
    ) x;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pedidos','pedido_planilha_envio','anexos','pedido_historico','chat_mensagens',
    'reversoes','notificacoes','processos_arquivados','solemp','notas_fiscais','auditoria'
  ]
  loop
    execute format('drop trigger if exists aa_bloquear_pedido_excluido on public.%I', t);
    execute format(
      'create trigger aa_bloquear_pedido_excluido before insert or update on public.%I
       for each row execute function public.bloquear_regravacao_pedido_excluido()', t);
  end loop;
end;
$$;

drop trigger if exists aa_exclusao_proteger_planilha on public.planilhas_livres;
create trigger aa_exclusao_proteger_planilha before insert or update on public.planilhas_livres
for each row execute function public.exclusao_proteger_planilha();

drop trigger if exists aa_exclusao_proteger_planilha on public.consumo_planilha;
create trigger aa_exclusao_proteger_planilha before insert or update on public.consumo_planilha
for each row execute function public.exclusao_proteger_planilha();

drop trigger if exists aa_exclusao_proteger_estado on public.app_state;
create trigger aa_exclusao_proteger_estado before insert or update on public.app_state
for each row execute function public.exclusao_proteger_estado();

drop trigger if exists aa_exclusao_proteger_kv on public.app_kv;
create trigger aa_exclusao_proteger_kv before insert or update on public.app_kv
for each row execute function public.exclusao_proteger_kv();

create or replace function public.delete_pedido_individual(p_tenant_id uuid, p_pedido_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pedido jsonb;
  v_envio jsonb;
  v_payload jsonb;
  v_clinica text;
  v_rows text[];
  v_paths text[];
  v_table text;
  v_rec record;
  v_ids text[];
  v_novo jsonb;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;
  if p_tenant_id is null or not coalesce(public.is_app_state_admin(p_tenant_id), false)
     or not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Apenas o gestor pode excluir timelines.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_pedido_id, '')), '') is null then
    raise exception 'Timeline não encontrada.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('excluir-pedido:' || p_tenant_id::text || ':' || p_pedido_id, 0));

  select data into v_pedido from public.pedidos
  where tenant_id = p_tenant_id and id = p_pedido_id for update;

  select payload into v_payload from public.app_state where tenant_id = p_tenant_id;

  if v_pedido is null then
    select e into v_pedido
    from jsonb_array_elements(public.exclusao_array(v_payload->'pedidos')) e
    where e->>'id' = p_pedido_id
    limit 1;
  end if;

  if v_pedido is null then
    select jsonb_build_object(
      'storagePaths', '[]'::jsonb,
      'exclusao', jsonb_build_object('clinicaId', d.clinica_id, 'rowIds', d.row_ids)
    ) into v_novo
    from public.pedidos_excluidos d
    where d.tenant_id = p_tenant_id and d.pedido_id = p_pedido_id;
    if v_novo is not null then
      return v_novo;
    end if;
    raise exception 'Timeline não encontrada.';
  end if;

  select data into v_envio from public.pedido_planilha_envio
  where tenant_id = p_tenant_id and pedido_id = p_pedido_id;
  if v_envio is null then
    v_envio := v_payload->'pedidoPlanilhaEnvio'->p_pedido_id;
  end if;

  v_clinica := nullif(v_pedido->>'clinicaId', '');
  v_rows := public.exclusao_linhas_pedido(p_pedido_id, v_pedido, v_envio);

  select coalesce(array_agg(distinct x.path), array[]::text[]) into v_paths
  from (
    select a.storage_path as path from public.anexos a
    where a.tenant_id = p_tenant_id
      and (a.pedido_id = p_pedido_id or a.data->>'pedidoId' = p_pedido_id)
    union all
    select a.data->>'storagePath' from public.anexos a
    where a.tenant_id = p_tenant_id
      and (a.pedido_id = p_pedido_id or a.data->>'pedidoId' = p_pedido_id)
    union all
    select a->>'storagePath'
    from jsonb_array_elements(
      public.exclusao_array(v_envio->'anexos')
      || public.exclusao_array(v_payload->'planilhaAnexosPorPedido'->p_pedido_id)
      || public.exclusao_array(v_payload->'pedidoPlanilhaEnvio'->p_pedido_id->'anexos')
    ) a
    union all
    select a->>'storagePath'
    from jsonb_array_elements(public.exclusao_array(v_payload->'arquivos')) a
    where a->>'pedidoId' = p_pedido_id
    union all
    select o.name from storage.objects o
    where o.bucket_id = 'planilha-anexos'
      and starts_with(o.name, p_tenant_id::text || '/' || p_pedido_id || '/')
  ) x
  where nullif(x.path, '') is not null;

  insert into public.pedidos_excluidos (tenant_id, pedido_id, clinica_id, row_ids)
  values (p_tenant_id, p_pedido_id, v_clinica, to_jsonb(v_rows))
  on conflict (tenant_id, pedido_id) do nothing;

  delete from public.notificacoes n
  where n.tenant_id = p_tenant_id
    and n.data->>'reversaoId' in (
      select r.id from public.reversoes r
      where r.tenant_id = p_tenant_id and r.data->>'pedidoId' = p_pedido_id
    );

  foreach v_table in array array[
    'pedido_historico','chat_mensagens','reversoes','notificacoes',
    'processos_arquivados','solemp','notas_fiscais','auditoria'
  ]
  loop
    execute format(
      'delete from public.%I where tenant_id = $1 and data->>''pedidoId'' = $2', v_table)
      using p_tenant_id, p_pedido_id;
  end loop;

  delete from public.anexos
  where tenant_id = p_tenant_id
    and (pedido_id = p_pedido_id or data->>'pedidoId' = p_pedido_id);
  delete from public.pedido_planilha_envio
  where tenant_id = p_tenant_id and pedido_id = p_pedido_id;
  delete from public.pedidos
  where tenant_id = p_tenant_id and id = p_pedido_id;

  for v_rec in
    select clinica_id, data from public.planilhas_livres
    where tenant_id = p_tenant_id and (v_clinica is null or clinica_id = v_clinica)
    for update
  loop
    v_ids := public.exclusao_linhas_liberadas(p_tenant_id, v_rec.clinica_id);
    v_novo := public.exclusao_liberar_planilha(v_rec.data, v_ids, false);
    if v_novo is distinct from v_rec.data then
      update public.planilhas_livres set data = v_novo, updated_at = now()
      where tenant_id = p_tenant_id and clinica_id = v_rec.clinica_id;
    end if;
  end loop;

  for v_rec in
    select clinica_id, data from public.consumo_planilha
    where tenant_id = p_tenant_id and (v_clinica is null or clinica_id = v_clinica)
    for update
  loop
    v_ids := public.exclusao_linhas_liberadas(p_tenant_id, v_rec.clinica_id);
    v_novo := public.exclusao_liberar_planilha(v_rec.data, v_ids, true);
    if v_novo is distinct from v_rec.data then
      update public.consumo_planilha set data = v_novo, updated_at = now()
      where tenant_id = p_tenant_id and clinica_id = v_rec.clinica_id;
    end if;
  end loop;

  insert into public.app_kv (tenant_id, key, data, updated_at)
  values (p_tenant_id, 'pedidosExcluidosIds', jsonb_build_array(p_pedido_id), now())
  on conflict (tenant_id, key) do update
    set data = public.exclusao_array(public.app_kv.data) || jsonb_build_array(p_pedido_id),
        updated_at = now();

  update public.app_state
  set payload = public.exclusao_limpar_payload(p_tenant_id, payload) - 'syncMeta',
      updated_at = now()
  where tenant_id = p_tenant_id;

  -- Não remove arquivos ainda usados por outro processo.
  select coalesce(array_agg(p), array[]::text[]) into v_paths
  from unnest(v_paths) p
  where not exists (
    select 1 from public.anexos a
    where a.tenant_id = p_tenant_id
      and (a.storage_path = p or a.data->>'storagePath' = p)
  );

  return jsonb_build_object(
    'storagePaths', to_jsonb(v_paths),
    'exclusao', jsonb_build_object('clinicaId', v_clinica, 'rowIds', to_jsonb(v_rows))
  );
end;
$$;

revoke all on function public.delete_pedido_individual(uuid, text) from public, anon;
grant execute on function public.delete_pedido_individual(uuid, text) to authenticated;

revoke all on function public.exclusao_linhas_liberadas(uuid, text) from public, anon, authenticated;
revoke all on function public.exclusao_limpar_payload(uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
