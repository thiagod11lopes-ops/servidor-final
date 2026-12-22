-- Passo 6: versão (rev) por registro, no banco. Idempotente.
-- Aplicar DEPOIS de migration_seguranca_rpcs.sql e migration_seguranca_escrita.sql
-- (reaplicar migration_seguranca_rpcs.sql depois desta recria a versão de 3 argumentos de
--  save_app_state_for_tenant e cria ambiguidade: se precisar reaplicá-la, reaplique esta em seguida).
--
-- Modelo:
--   * cada linha das tabelas normalizadas e do app_state ganha rev (começa em 1) e updated_by;
--   * trigger: rev sobe só quando o CONTEÚDO muda (regravar o mesmo dado não muda rev nem updated_at),
--     então as RPCs antigas (sync_*_from_appdata, upsert sem condição) continuam funcionando;
--   * gravação condicional: save_rows_with_rev (linhas) e save_app_state_for_tenant(..., p_expected_rev).
--     rev esperada diferente da atual => NÃO grava e devolve 'conflict' + versão atual (sem erro opaco).
--     rev esperada nula => comportamento antigo (grava sem checar).

-- ---------------------------------------------------------------------------
-- 1) Colunas
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'app_state','pedidos','pedido_planilha_envio','consumo_planilha','app_kv',
    'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
    'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
    'auditoria','medicamentos_precos','planilhas_livres'
  ] loop
    if t <> 'planilhas_livres' then
      execute format('alter table public.%I add column if not exists rev bigint not null default 1', t);
    end if;
    execute format('alter table public.%I add column if not exists updated_by uuid', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Trigger genérico (rev só sobe quando o conteúdo muda)
-- ---------------------------------------------------------------------------
create or replace function public.rev_bump_row()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.rev := 1;
    new.updated_by := auth.uid();
    return new;
  end if;

  if (to_jsonb(new) - 'rev' - 'updated_at' - 'updated_by')
     is not distinct from (to_jsonb(old) - 'rev' - 'updated_at' - 'updated_by') then
    new.rev := old.rev;
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  else
    new.rev := old.rev + 1;
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function public.rev_bump_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'app_state','pedidos','pedido_planilha_envio','consumo_planilha','app_kv',
    'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
    'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
    'auditoria','medicamentos_precos'
  ] loop
    execute format('drop trigger if exists rev_bump_row on public.%I', t);
    execute format(
      'create trigger rev_bump_row before insert or update on public.%I
         for each row execute function public.rev_bump_row()', t);
  end loop;
end $$;

-- planilhas_livres já tem rev + trigger próprio (sempre sobe); só passa a registrar quem gravou.
create or replace function public.planilhas_livres_bump_rev()
returns trigger
language plpgsql
as $$
begin
  new.rev := coalesce(old.rev, 0) + 1;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) Gravação condicional de linhas
--    p_rows = [{ "id": text, "data": object, "base_rev": bigint|null }, ...]
--      id = pk da linha (pedido_planilha_envio: pedido_id; consumo_planilha: clinica_id)
--      base_rev null  -> sem checagem (comportamento antigo)
--      base_rev 0     -> "a linha ainda não existe"
--      base_rev n > 0 -> só grava se rev atual = n
--    Retorna 1 linha por item: row_id, status ('ok'|'conflict'), rev, data
--      ok       -> rev = rev gravada; data = null
--      conflict -> rev/data = versão atual no servidor (rev 0 e data null = linha inexistente)
-- ---------------------------------------------------------------------------
create or replace function public.save_rows_with_rev(
  p_tenant_id uuid,
  p_table text,
  p_rows jsonb
)
returns table (row_id text, status text, rev bigint, data jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  elem jsonb;
  v_key text;
  v_id text;
  v_data jsonb;
  v_base bigint;
  v_rev bigint;
  v_cur jsonb;
  v_pedido text;
  v_path text;
  v_inserted boolean;
begin
  if p_tenant_id is null or not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para gravar registros do tenant';
  end if;

  if p_table not in (
    'pedidos','pedido_planilha_envio','consumo_planilha',
    'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
    'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
    'auditoria','medicamentos_precos'
  ) then
    raise exception 'Tabela não permitida: %', p_table;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return;
  end if;

  v_key := case p_table
    when 'pedido_planilha_envio' then 'pedido_id'
    when 'consumo_planilha' then 'clinica_id'
    else 'id'
  end;

  for elem in select * from jsonb_array_elements(p_rows)
  loop
    v_id := nullif(btrim(coalesce(elem->>'id', '')), '');
    if v_id is null or jsonb_typeof(elem->'data') <> 'object' then
      continue;
    end if;
    v_data := elem->'data';
    v_base := case when jsonb_typeof(elem->'base_rev') = 'number' then (elem->>'base_rev')::bigint end;

    if p_table = 'anexos' then
      v_data := v_data - 'conteudoBase64';
      v_pedido := coalesce(elem->>'pedido_id', v_data->>'pedidoId');
      v_path := coalesce(elem->>'storage_path', v_data->>'storagePath');
    end if;

    -- Lê e trava a linha atual.
    v_rev := null;
    v_cur := null;
    execute format(
      'select t.rev, t.data from public.%I t where t.tenant_id = $1 and t.%I = $2 for update',
      p_table, v_key
    ) into v_rev, v_cur using p_tenant_id, v_id;

    if v_rev is null then
      -- Linha não existe.
      if coalesce(v_base, 0) > 0 then
        return query select v_id, 'conflict'::text, 0::bigint, null::jsonb;
        continue;
      end if;

      if p_table = 'anexos' then
        insert into public.anexos as t (tenant_id, id, pedido_id, storage_path, data, updated_at)
        values (p_tenant_id, v_id, v_pedido, v_path, v_data, now())
        on conflict (tenant_id, id) do nothing
        returning t.rev into v_rev;
      else
        execute format(
          'insert into public.%I as t (tenant_id, %I, data, updated_at)
           values ($1, $2, $3, now())
           on conflict (tenant_id, %I) do nothing
           returning t.rev', p_table, v_key, v_key
        ) into v_rev using p_tenant_id, v_id, v_data;
      end if;

      if v_rev is null then
        -- Outra estação inseriu no mesmo instante: devolve a dela como conflito
        -- (só se o cliente pediu checagem; sem base_rev mantém o "último grava").
        execute format(
          'select t.rev, t.data from public.%I t where t.tenant_id = $1 and t.%I = $2', p_table, v_key
        ) into v_rev, v_cur using p_tenant_id, v_id;
        if v_base is not null then
          return query select v_id, 'conflict'::text, coalesce(v_rev, 0), v_cur;
          continue;
        end if;
        -- v_base nulo: cai para a atualização abaixo.
      else
        return query select v_id, 'ok'::text, v_rev, null::jsonb;
        continue;
      end if;
    end if;

    -- Linha existe (v_rev = rev atual).
    if v_base is not null and v_base <> v_rev then
      return query select v_id, 'conflict'::text, v_rev, v_cur;
      continue;
    end if;

    if p_table = 'anexos' then
      update public.anexos as t
      set pedido_id = v_pedido, storage_path = v_path, data = v_data, updated_at = now()
      where t.tenant_id = p_tenant_id and t.id = v_id
      returning t.rev into v_rev;
    else
      execute format(
        'update public.%I as t set data = $3, updated_at = now()
         where t.tenant_id = $1 and t.%I = $2 returning t.rev', p_table, v_key
      ) into v_rev using p_tenant_id, v_id, v_data;
    end if;

    return query select v_id, 'ok'::text, v_rev, null::jsonb;
  end loop;
end;
$$;

revoke all on function public.save_rows_with_rev(uuid, text, jsonb) from public, anon;
grant execute on function public.save_rows_with_rev(uuid, text, jsonb) to authenticated;
grant execute on function public.save_rows_with_rev(uuid, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4) app_state: save_app_state_for_tenant com p_expected_rev (default null = comportamento antigo)
--    Passa a retornar (result_status, result_rev, result_payload) em vez de void.
--    result_payload só vem preenchido em 'conflict'.
-- ---------------------------------------------------------------------------
drop function if exists public.save_app_state_for_tenant(uuid, text, jsonb);

create or replace function public.save_app_state_for_tenant(
  p_tenant_id uuid,
  p_version text,
  p_payload jsonb,
  p_expected_rev bigint default null
)
returns table (result_status text, result_rev bigint, result_payload jsonb)
language plpgsql
security definer
set search_path = public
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

  -- Membros do tenant continuam podendo chamar o save (fluxo de pedidos).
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
      return query select 'conflict'::text, coalesce(v_rev, 0::bigint), v_existing;
      return;
    end if;
  end if;

  v_payload := public.merge_app_state_payload_for_role(
    v_existing,
    coalesce(p_payload, '{}'::jsonb),
    v_admin
  );

  if not v_found and p_expected_rev is not null then
    -- Corrida na criação: só um ganha.
    insert into public.app_state as a (tenant_id, version, payload, updated_at)
    values (p_tenant_id, v_version, v_payload, now())
    on conflict (tenant_id) do nothing
    returning a.rev into v_rev;
    if v_rev is null then
      select a.rev, a.payload into v_rev, v_existing from public.app_state a where a.tenant_id = p_tenant_id;
      return query select 'conflict'::text, coalesce(v_rev, 0::bigint), v_existing;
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

revoke all on function public.save_app_state_for_tenant(uuid, text, jsonb, bigint) from public, anon;
grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb, bigint) to authenticated;
grant execute on function public.save_app_state_for_tenant(uuid, text, jsonb, bigint) to service_role;
