-- Etapa 4: leitura por clínica/setor, planilha livre isolada, histórico restrito,
-- exclusão de timeline com confirmação e trilha.
-- Idempotente. Não altera o pedido em produção.

-- ---------------------------------------------------------------------------
-- 1) Quem pode ver um pedido
-- ---------------------------------------------------------------------------
create or replace function public.pedido_visible(p_tenant_id uuid, p_pedido jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c record;
begin
  if auth.uid() is null or p_tenant_id is null or p_pedido is null then
    return false;
  end if;
  if p_tenant_id is distinct from public.current_tenant_id()
     and not coalesce(public.is_app_state_admin(p_tenant_id), false) then
    return false;
  end if;

  select * into c from public.app_caller_ctx(p_tenant_id);
  if coalesce(c.is_admin, false) then
    return true;
  end if;

  return coalesce(public.pedido_write_allowed(
    p_tenant_id, c.perfis, c.clinica_id, p_pedido, p_pedido, true
  ), false);
end;
$$;

revoke all on function public.pedido_visible(uuid, jsonb) from public, anon;
grant execute on function public.pedido_visible(uuid, jsonb) to authenticated, service_role;

create or replace function public.pedido_id_visible(p_tenant_id uuid, p_pedido_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ped jsonb;
begin
  if nullif(btrim(coalesce(p_pedido_id, '')), '') is null then
    return false;
  end if;
  select p.data into v_ped
  from public.pedidos p
  where p.tenant_id = p_tenant_id and p.id = p_pedido_id;
  if v_ped is null then
    return false;
  end if;
  return public.pedido_visible(p_tenant_id, v_ped);
end;
$$;

revoke all on function public.pedido_id_visible(uuid, text) from public, anon;
grant execute on function public.pedido_id_visible(uuid, text) to authenticated, service_role;

create or replace function public.planilha_livre_visible(p_tenant_id uuid, p_clinica_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c record;
begin
  if auth.uid() is null or p_tenant_id is null or nullif(p_clinica_id, '') is null then
    return false;
  end if;
  if p_tenant_id is distinct from public.current_tenant_id()
     and not coalesce(public.is_app_state_admin(p_tenant_id), false) then
    return false;
  end if;

  select * into c from public.app_caller_ctx(p_tenant_id);
  if coalesce(c.is_admin, false) then
    return true;
  end if;

  return c.clinica_id is not null
    and c.clinica_id = p_clinica_id
    and coalesce(c.perfis, '{}') && array['CLINICA', 'MEDICAMENTO', 'EMPENHADO'];
end;
$$;

revoke all on function public.planilha_livre_visible(uuid, text) from public, anon;
grant execute on function public.planilha_livre_visible(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2) SELECT isolado
-- ---------------------------------------------------------------------------
drop policy if exists "pedidos_select_tenant" on public.pedidos;
create policy "pedidos_select_tenant"
  on public.pedidos for select to authenticated
  using (
    (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))
    and public.pedido_visible(tenant_id, data)
  );

drop policy if exists "pedido_historico_select_tenant" on public.pedido_historico;
create policy "pedido_historico_select_tenant"
  on public.pedido_historico for select to authenticated
  using (
    (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))
    and public.pedido_id_visible(tenant_id, data->>'pedidoId')
  );

drop policy if exists "anexos_select_tenant" on public.anexos;
create policy "anexos_select_tenant"
  on public.anexos for select to authenticated
  using (
    (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))
    and public.pedido_id_visible(
      tenant_id,
      coalesce(nullif(pedido_id, ''), nullif(data->>'pedidoId', ''))
    )
  );

drop policy if exists "pedido_planilha_envio_select_tenant" on public.pedido_planilha_envio;
create policy "pedido_planilha_envio_select_tenant"
  on public.pedido_planilha_envio for select to authenticated
  using (
    (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))
    and public.pedido_id_visible(tenant_id, pedido_id)
  );

drop policy if exists planilhas_livres_select_tenant on public.planilhas_livres;
create policy planilhas_livres_select_tenant on public.planilhas_livres
  for select to authenticated
  using (
    (tenant_id = public.current_tenant_id() or public.can_write_app_state(tenant_id))
    and public.planilha_livre_visible(tenant_id, clinica_id)
  );

-- ---------------------------------------------------------------------------
-- 3) RPCs de leitura da planilha livre
-- ---------------------------------------------------------------------------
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
  where pl.tenant_id = p_tenant_id
    and public.planilha_livre_visible(p_tenant_id, pl.clinica_id);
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
  if not public.planilha_livre_visible(p_tenant_id, p_clinica_id) then
    return;
  end if;

  return query
  select pl.clinica_id::text, pl.data, pl.rev
  from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id
    and pl.clinica_id = p_clinica_id;
end;
$$;

grant execute on function public.fetch_planilhas_livres_for_tenant(uuid) to authenticated, service_role;
grant execute on function public.fetch_planilha_livre_for_clinica(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4) Histórico só pelo setor ou clínica que atua no processo
-- ---------------------------------------------------------------------------
create or replace function public.row_write_allowed(
  p_tenant_id uuid,
  p_table text,
  p_id text,
  p_old jsonb,
  p_new jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_portal boolean;
  v_setor boolean;
  v_ped_id text;
  v_ped jsonb;
begin
  select * into c from public.app_caller_ctx(p_tenant_id);
  if coalesce(c.is_admin, false) then
    return true;
  end if;

  if p_old is not null
     and (p_old - 'rev' - 'updated_at' - 'updated_by') = (p_new - 'rev' - 'updated_at' - 'updated_by') then
    return true;
  end if;

  v_portal := coalesce(c.perfis, '{}') && array['CLINICA','MEDICAMENTO','EMPENHADO'];
  v_setor := coalesce(c.perfis, '{}') && array['AUDITORIA','CONTABILIDADE_IMH','CONFECCAO_SOLEMP','FINANCEIRO'];
  if not (v_portal or v_setor) then
    return false;
  end if;

  if p_table in ('workflow_etapas','clinicas','empresas','materiais','usuarios','app_kv') then
    return false;
  end if;

  if p_table = 'pedido_historico' then
    v_ped_id := coalesce(nullif(p_new->'data'->>'pedidoId', ''), nullif(p_new->>'pedidoId', ''));
    if v_ped_id is null then
      return false;
    end if;
    if p_old is not null
       and coalesce(nullif(p_old->'data'->>'pedidoId', ''), nullif(p_old->>'pedidoId', '')) is distinct from v_ped_id then
      return false;
    end if;
    select pd.data into v_ped from public.pedidos pd where pd.tenant_id = p_tenant_id and pd.id = v_ped_id;
    if v_ped is null then
      return false;
    end if;
    return public.pedido_write_allowed(p_tenant_id, c.perfis, c.clinica_id, v_ped, v_ped, true);
  end if;

  if p_table in ('notificacoes','chat_mensagens','auditoria','notas_fiscais','solemp','processos_arquivados') then
    return true;
  end if;

  if p_table = 'medicamentos_precos' then
    return v_portal;
  end if;

  if p_table = 'reversoes' then
    return p_old is null and coalesce(current_setting('app.workflow_rpc', true), '') <> '';
  end if;

  if p_table in ('planilhas_livres','consumo_planilha') then
    return v_portal and c.clinica_id is not null and p_id = c.clinica_id;
  end if;

  if p_table = 'pedidos' then
    return public.pedido_write_allowed(p_tenant_id, c.perfis, c.clinica_id, p_old->'data', p_new->'data');
  end if;

  if p_table in ('pedido_planilha_envio','anexos') then
    v_ped_id := case when p_table = 'anexos'
      then coalesce(nullif(p_new->>'pedido_id',''), nullif(p_new->'data'->>'pedidoId',''))
      else p_new->>'pedido_id' end;
    if v_ped_id is null then
      return false;
    end if;
    select pd.data into v_ped from public.pedidos pd where pd.tenant_id = p_tenant_id and pd.id = v_ped_id;
    if v_ped is null then
      return false;
    end if;
    return public.pedido_write_allowed(p_tenant_id, c.perfis, c.clinica_id, v_ped, v_ped, true);
  end if;

  return false;
end;
$$;

revoke all on function public.row_write_allowed(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.row_write_allowed(uuid, text, text, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5) Rascunho da planilha livre vai para a tabela; o blob deixa de carregá-lo
-- ---------------------------------------------------------------------------
insert into public.planilhas_livres (tenant_id, clinica_id, data, updated_at, rev)
select a.tenant_id, e.key, e.value, now(), 1
from public.app_state a
cross join lateral jsonb_each(
  case
    when jsonb_typeof(a.payload->'planilhasLivres') = 'object' then a.payload->'planilhasLivres'
    else '{}'::jsonb
  end
) e
where nullif(e.key, '') is not null
  and jsonb_typeof(e.value) = 'object'
on conflict (tenant_id, clinica_id) do update
set data = excluded.data,
    updated_at = now(),
    rev = public.planilhas_livres.rev + 1
where public.planilhas_livres.data is distinct from excluded.data;

update public.app_state
set payload = payload - 'planilhasLivres',
    updated_at = now()
where payload ? 'planilhasLivres';

create or replace function public.save_app_state_for_tenant(
  p_tenant_id uuid,
  p_version text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path to 'public'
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
  ) - 'planilhasLivres';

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

create or replace function public.save_app_state_for_tenant(
  p_tenant_id uuid,
  p_version text,
  p_payload jsonb,
  p_expected_rev bigint default null
)
returns table(result_status text, result_rev bigint, result_payload jsonb)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_existing jsonb;
  v_payload jsonb;
  v_admin boolean;
  v_rev bigint;
  v_found boolean;
  v_version text;
begin
  if p_tenant_id is null then
    raise exception 'Organização não encontrada';
  end if;

  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para salvar o estado da organização';
  end if;

  v_admin := coalesce(public.is_app_state_admin(p_tenant_id), false);
  v_version := coalesce(nullif(trim(p_version), ''), 'v1');

  select a.rev, a.payload
    into v_rev, v_existing
  from public.app_state a
  where a.tenant_id = p_tenant_id
  for update;
  v_found := found;

  if p_expected_rev is not null then
    if (v_found and p_expected_rev <> v_rev) or (not v_found and p_expected_rev > 0) then
      return query select 'conflict'::text, coalesce(v_rev, 0::bigint), (v_existing - 'planilhasLivres');
      return;
    end if;
  end if;

  v_payload := public.merge_app_state_payload_for_role(
    v_existing,
    coalesce(p_payload, '{}'::jsonb),
    v_admin
  ) - 'planilhasLivres';

  if not v_found and p_expected_rev is not null then
    insert into public.app_state as a (tenant_id, version, payload, updated_at)
    values (p_tenant_id, v_version, v_payload, now())
    on conflict (tenant_id) do nothing
    returning a.rev into v_rev;
    if v_rev is null then
      select a.rev, a.payload into v_rev, v_existing from public.app_state a where a.tenant_id = p_tenant_id;
      return query select 'conflict'::text, coalesce(v_rev, 0::bigint), (v_existing - 'planilhasLivres');
      return;
    end if;
    return query select 'ok'::text, v_rev, null::jsonb;
    return;
  end if;

  insert into public.app_state as a (tenant_id, version, payload, updated_at)
  values (p_tenant_id, v_version, v_payload, now())
  on conflict (tenant_id) do update
  set
    version = excluded.version,
    payload = excluded.payload,
    updated_at = now()
  returning a.rev into v_rev;

  return query select 'ok'::text, v_rev, null::jsonb;
end;
$$;

create or replace function public.admin_save_app_state(p_tenant_id uuid, p_version text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Acesso restrito ao super administrador';
  end if;

  insert into public.app_state (tenant_id, version, payload, updated_at)
  values (p_tenant_id, p_version, coalesce(p_payload, '{}'::jsonb) - 'planilhasLivres', now())
  on conflict (tenant_id) do update
    set version = excluded.version,
        payload = excluded.payload,
        updated_at = now();
end;
$$;

create or replace function public.save_app_state_planilhas_parcial(
  p_tenant_id uuid,
  p_version text,
  p_payload jsonb,
  p_preservar text[],
  p_expected_rev bigint
)
returns table(result_status text, result_rev bigint, result_payload jsonb)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_tenant_id is null then
    raise exception 'Organização não encontrada';
  end if;

  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para salvar o estado da organização';
  end if;

  return query
    select s.result_status, s.result_rev, s.result_payload
      from public.save_app_state_for_tenant(
        p_tenant_id,
        p_version,
        coalesce(p_payload, '{}'::jsonb) - 'planilhasLivres',
        p_expected_rev
      ) s;
end;
$$;

grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb, bigint) to authenticated, service_role;
grant execute on function public.admin_save_app_state(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.save_app_state_planilhas_parcial(uuid, text, jsonb, text[], bigint) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6) Exclusão exige confirmação e deixa trilha fora das linhas apagadas
-- ---------------------------------------------------------------------------
-- A trilha da exclusão cita o pedido já marcado como excluído. O bloqueio de
-- regravação continua valendo para o restante e libera só essa linha.
create or replace function public.bloquear_regravacao_pedido_excluido()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_ids text[];
  v_id text;
begin
  if tg_table_name = 'auditoria'
     and to_jsonb(new)->>'id' = 'exclusao-' || coalesce(new.data->>'pedidoId', '')
     and new.data->>'tipo' = 'exclusao_timeline' then
    return new;
  end if;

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

drop function if exists public.delete_pedido_individual(uuid, text);

create or replace function public.delete_pedido_individual(
  p_tenant_id uuid,
  p_pedido_id text,
  p_confirmacao text
)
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
  v_numero text;
  v_trilha_id text;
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

  v_numero := nullif(btrim(coalesce(v_pedido->>'numero', '')), '');
  if nullif(btrim(coalesce(p_confirmacao, '')), '') is null
     or btrim(p_confirmacao) not in (p_pedido_id, coalesce(v_numero, p_pedido_id)) then
    raise exception 'Confirme a exclusão informando o número da timeline.' using errcode = '42501';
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
  set payload = public.exclusao_limpar_payload(p_tenant_id, payload) - 'syncMeta' - 'planilhasLivres',
      updated_at = now()
  where tenant_id = p_tenant_id;

  select coalesce(array_agg(p), array[]::text[]) into v_paths
  from unnest(v_paths) p
  where not exists (
    select 1 from public.anexos a
    where a.tenant_id = p_tenant_id
      and (a.storage_path = p or a.data->>'storagePath' = p)
  );

  v_trilha_id := 'exclusao-' || p_pedido_id;
  insert into public.auditoria (tenant_id, id, data, updated_at)
  values (
    p_tenant_id,
    v_trilha_id,
    jsonb_build_object(
      'id', v_trilha_id,
      'pedidoId', p_pedido_id,
      'tipo', 'exclusao_timeline',
      'numero', coalesce(v_numero, p_pedido_id),
      'clinicaId', v_clinica,
      'usuarioId', auth.uid()::text,
      'data', now()
    ),
    now()
  )
  on conflict (tenant_id, id) do update
    set data = excluded.data,
        updated_at = now();

  return jsonb_build_object(
    'storagePaths', to_jsonb(v_paths),
    'exclusao', jsonb_build_object('clinicaId', v_clinica, 'rowIds', to_jsonb(v_rows))
  );
end;
$$;

revoke all on function public.delete_pedido_individual(uuid, text, text) from public, anon;
grant execute on function public.delete_pedido_individual(uuid, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
