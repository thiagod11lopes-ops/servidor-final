-- =============================================================================
-- Passo 9 — Validação de transição de etapa NO SERVIDOR (somente banco).
--
-- Antes: toda a regra de fluxo (avançar, devolver, reenviar, reverter) vivia no cliente
--        (frontend/src/utils/workflowAdvance.ts, devolverPlanilha.ts, clinicaPedidoService.ts).
--        Qualquer usuário com escrita em `pedidos` podia mover qualquer pedido para qualquer etapa.
-- Agora: a mudança de etapa/status (`etapaAtualId`, `etapasAtivasIds`, `concluido`) de um pedido
--        só é aceita (a) pelas RPCs abaixo ou (b) por gestor/service_role.
--
--   advance_pedido_etapa(p_tenant_id, p_pedido_id, p_rev_esperada, p_payload)
--        p_payload.acao: 'avancar' (setor conclui sua etapa) | 'devolver' (devolução de planilha)
--                        | 'reenviar' (clínica reenvia/abre fluxo paralelo ou IMH)
--   revert_pedido_etapa(p_tenant_id, p_pedido_id, p_rev_esperada, p_payload)   (volta uma etapa)
--        p_payload = { pedido: {...novo JSON do pedido...},
--                      historico:[...], notificacoes:[...], auditoria:[...],   -- opcionais (linhas {id,...})
--                      reversao:{...} }                                        -- devolver/reverter
--        Retorno: (result_status 'ok'|'conflict'|'denied', result_rev, result_data, result_message)
--
-- O servidor NÃO recalcula o roteamento (quais etapas nascem) — isso segue no cliente —, mas valida:
--   perfil REAL do chamador (app_caller_ctx: profiles/app_metadata/email_access, nunca o cliente),
--   etapa ativa e perfilResponsavel, pedido não encerrado, etapas de destino existentes/ativas e
--   coerentes (ordem), clínica dona imutável, e rev esperada. Pedido + histórico + reversão são
--   gravados na mesma transação.
--
-- Trigger `enforce_pedido_workflow` (BEFORE INSERT OR UPDATE em pedidos):
--   UPDATE que muda etapa/status fora das RPCs => 42501 (exceto gestor e service_role/psql).
--   INSERT por não gestor: concluido=false e etapas de entrada (SOLICITACAO, AUDITORIA, IMH, CONFECCAO).
-- Interruptor de emergência: select public.set_workflow_enforce(false);  (padrão: ligado)
--
-- Pré-requisitos: migration_rev_registros.sql e migration_rls_por_perfil.sql (esta já libera `reversoes`
-- apenas via RPC). Idempotente (create or replace / if not exists).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0) Interruptor (somente service_role / postgres)
-- ---------------------------------------------------------------------------
create table if not exists public.server_flags (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.server_flags enable row level security;
revoke all on public.server_flags from public, anon, authenticated;
insert into public.server_flags (key, value) values ('workflow_enforce', 'on')
on conflict (key) do nothing;

create or replace function public.workflow_enforce_enabled()
returns boolean
language sql
security definer
set search_path = public
as $$
  select coalesce((select value from public.server_flags where key = 'workflow_enforce'), 'on') <> 'off';
$$;

create or replace function public.set_workflow_enforce(p_on boolean)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.server_flags (key, value, updated_at)
  values ('workflow_enforce', case when p_on then 'on' else 'off' end, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
$$;

revoke all on function public.workflow_enforce_enabled() from public, anon, authenticated;
revoke all on function public.set_workflow_enforce(boolean) from public, anon, authenticated;
grant execute on function public.workflow_enforce_enabled() to service_role;
grant execute on function public.set_workflow_enforce(boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 1) Helpers de etapa
-- ---------------------------------------------------------------------------
-- Referências de etapas "ativas" de um pedido: etapasAtivasIds; se vazio e p_fallback, etapaAtualId.
create or replace function public.workflow_stage_refs(p_pedido jsonb, p_fallback boolean)
returns text[]
language plpgsql
immutable
as $$
declare
  v_arr jsonb := case when jsonb_typeof(p_pedido->'etapasAtivasIds') = 'array' then p_pedido->'etapasAtivasIds' else '[]'::jsonb end;
  v_refs text[];
begin
  select coalesce(array_agg(distinct x) filter (where x <> ''), '{}') into v_refs
  from jsonb_array_elements_text(v_arr) x;
  if cardinality(v_refs) = 0 and p_fallback and coalesce(p_pedido->>'etapaAtualId', '') <> '' then
    v_refs := array[p_pedido->>'etapaAtualId'];
  end if;
  return v_refs;
end;
$$;

-- Resolve referências (id ou chave) para as etapas do tenant. `id` nulo = referência inexistente.
create or replace function public.workflow_resolve_stages(p_tenant_id uuid, p_refs text[])
returns table (ref text, id text, chave text, ordem numeric, perfil text, ativo boolean)
language sql
security definer
set search_path = public
as $$
  select r,
         w.id,
         w.data->>'chave',
         case when (w.data->>'ordem') ~ '^-?[0-9]+(\.[0-9]+)?$' then (w.data->>'ordem')::numeric else 0 end,
         upper(coalesce(w.data->>'perfilResponsavel', '')),
         coalesce((w.data->>'ativo')::boolean, true)
  from unnest(coalesce(p_refs, '{}')) r
  left join public.workflow_etapas w
    on w.tenant_id = p_tenant_id and (w.id = r or w.data->>'chave' = r);
$$;

-- ---------------------------------------------------------------------------
-- 2) Validação das transições (retorna NULL se válida, senão a mensagem de negação)
-- ---------------------------------------------------------------------------
create or replace function public.workflow_check_transition(
  p_tenant_id uuid,
  p_acao text,
  p_old jsonb,
  p_new jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_portal text[] := array['CLINICA','MEDICAMENTO','EMPENHADO'];
  v_entrada text[] := array['DIV_MAT_AUDITORIA','DIV_MAT_CONTABILIDADE_IMH','DIV_MAT_CONFECCAO_SOLEMP'];
  v_perfis text[];
  v_old_ids text[];
  v_new_ids text[];
  v_removed text[];
  v_added text[];
  v_unres text;
  v_min_rem numeric;
  v_max_old numeric;
  r record;
begin
  select * into c from public.app_caller_ctx(p_tenant_id);
  v_perfis := coalesce(c.perfis, '{}');

  if not exists (select 1 from public.workflow_etapas where tenant_id = p_tenant_id) then
    return 'Fluxo de etapas não configurado no servidor.';
  end if;
  if coalesce((p_old->>'concluido')::boolean, false) then
    return 'Processo já encerrado.';
  end if;
  if (p_new->>'id') is distinct from (p_old->>'id')
     or (p_new->>'clinicaId') is distinct from (p_old->>'clinicaId') then
    return 'A identificação e a clínica do pedido não podem mudar numa transição de etapa.';
  end if;

  select string_agg(x.ref, ', ') into v_unres
  from public.workflow_resolve_stages(
    p_tenant_id,
    public.workflow_stage_refs(p_new, not coalesce((p_new->>'concluido')::boolean, false))
  ) x
  where x.id is null;
  if v_unres is not null then
    return 'Etapa inexistente no fluxo: ' || v_unres || '.';
  end if;

  select coalesce(array_agg(distinct x.id) filter (where x.id is not null), '{}') into v_old_ids
  from public.workflow_resolve_stages(p_tenant_id, public.workflow_stage_refs(p_old, true)) x;
  select coalesce(array_agg(distinct x.id) filter (where x.id is not null), '{}') into v_new_ids
  from public.workflow_resolve_stages(
    p_tenant_id,
    public.workflow_stage_refs(p_new, not coalesce((p_new->>'concluido')::boolean, false))
  ) x;

  select coalesce(array_agg(i), '{}') into v_removed from unnest(v_old_ids) i where i <> all (v_new_ids);
  select coalesce(array_agg(i), '{}') into v_added from unnest(v_new_ids) i where i <> all (v_old_ids);

  -- etapas de destino precisam estar ativas no fluxo
  for r in select * from public.workflow_resolve_stages(p_tenant_id, v_added) loop
    if not r.ativo then
      return 'A etapa de destino ' || r.chave || ' está desativada no fluxo.';
    end if;
  end loop;

  if p_acao = 'avancar' then
    if cardinality(v_removed) = 0 then
      return 'Nenhuma etapa ativa foi concluída por esta ação.';
    end if;
    select min(x.ordem) into v_min_rem from public.workflow_resolve_stages(p_tenant_id, v_removed) x;
    for r in select * from public.workflow_resolve_stages(p_tenant_id, v_added) loop
      if r.ordem <= v_min_rem then
        return 'A etapa ' || r.chave || ' não vem depois da etapa concluída.';
      end if;
    end loop;
    if not coalesce(c.is_admin, false) then
      for r in select * from public.workflow_resolve_stages(p_tenant_id, v_removed) loop
        if r.perfil = any (v_portal) then
          return 'A etapa ' || r.chave || ' é da clínica e não é avançada por esta ação.';
        end if;
        if not (r.perfil = any (v_perfis)) then
          return 'Seu perfil não é o responsável pela etapa ' || r.chave || '.';
        end if;
      end loop;
    end if;

  elsif p_acao = 'devolver' then
    if cardinality(v_added) + cardinality(v_removed) = 0 then
      return 'A devolução não altera nenhuma etapa.';
    end if;
    if coalesce((p_new->>'concluido')::boolean, false) then
      return 'Uma devolução não pode encerrar o processo.';
    end if;
    select max(x.ordem) into v_max_old from public.workflow_resolve_stages(p_tenant_id, v_old_ids) x;
    for r in select * from public.workflow_resolve_stages(p_tenant_id, v_added) loop
      if r.ordem >= v_max_old then
        return 'A devolução precisa voltar para uma etapa anterior (' || r.chave || ').';
      end if;
    end loop;
    if not coalesce(c.is_admin, false) then
      if not exists (
        select 1 from public.workflow_resolve_stages(p_tenant_id, v_old_ids) x
        where x.perfil <> all (v_portal) and x.perfil = any (v_perfis)
      ) then
        return 'Seu perfil não é responsável por nenhuma etapa ativa deste pedido.';
      end if;
    end if;

  elsif p_acao = 'reenviar' then
    if coalesce((p_new->>'concluido')::boolean, false) then
      return 'Um reenvio não pode encerrar o processo.';
    end if;
    if cardinality(v_added) = 0 then
      return 'O reenvio não ativa nenhuma etapa nova.';
    end if;
    for r in select * from public.workflow_resolve_stages(p_tenant_id, v_added) loop
      if r.chave <> all (v_entrada) then
        return 'O reenvio só pode abrir Auditoria, IMH ou Confecção de Solemp (' || r.chave || ').';
      end if;
    end loop;
    for r in select * from public.workflow_resolve_stages(p_tenant_id, v_removed) loop
      if r.chave <> 'SOLICITACAO' then
        return 'O reenvio só pode encerrar a etapa Solicitação (' || r.chave || ').';
      end if;
    end loop;
    if not coalesce(c.is_admin, false) then
      if not (v_perfis && v_portal)
         or c.clinica_id is null
         or c.clinica_id is distinct from (p_old->>'clinicaId') then
        return 'Somente a clínica dona do pedido pode reenviá-lo.';
      end if;
    end if;

  else
    return 'Ação de fluxo inválida: ' || coalesce(p_acao, 'null') || '.';
  end if;

  return null;
end;
$$;

create or replace function public.workflow_check_revert(
  p_tenant_id uuid,
  p_old jsonb,
  p_new jsonb
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_portal text[] := array['CLINICA','MEDICAMENTO','EMPENHADO'];
  v_ids text[];
  v_cur text;
  v_idx int;
  v_prev text;
  v_cur_perfil text;
  v_new_cur text;
  v_new_ids text[];
begin
  select * into c from public.app_caller_ctx(p_tenant_id);

  if coalesce((p_old->>'concluido')::boolean, false) then
    return 'Processo já encerrado.';
  end if;
  if (p_new->>'id') is distinct from (p_old->>'id')
     or (p_new->>'clinicaId') is distinct from (p_old->>'clinicaId') then
    return 'A identificação e a clínica do pedido não podem mudar numa reversão.';
  end if;
  if coalesce((p_new->>'concluido')::boolean, false) then
    return 'Uma reversão não pode encerrar o processo.';
  end if;

  select array_agg(w.id order by case when (w.data->>'ordem') ~ '^-?[0-9]+(\.[0-9]+)?$' then (w.data->>'ordem')::numeric else 0 end, w.id)
  into v_ids
  from public.workflow_etapas w where w.tenant_id = p_tenant_id;
  if v_ids is null then
    return 'Fluxo de etapas não configurado no servidor.';
  end if;

  select x.id, x.perfil into v_cur, v_cur_perfil
  from public.workflow_resolve_stages(p_tenant_id, array[coalesce(p_old->>'etapaAtualId', '')]) x limit 1;
  if v_cur is null then
    return 'Etapa atual do pedido não encontrada.';
  end if;
  v_idx := array_position(v_ids, v_cur);
  if v_idx is null or v_idx <= 1 then
    return 'Não é possível voltar nesta etapa.';
  end if;
  v_prev := v_ids[v_idx - 1];

  select x.id into v_new_cur
  from public.workflow_resolve_stages(p_tenant_id, array[coalesce(p_new->>'etapaAtualId', '')]) x limit 1;
  select coalesce(array_agg(distinct x.id) filter (where x.id is not null), '{}') into v_new_ids
  from public.workflow_resolve_stages(p_tenant_id, public.workflow_stage_refs(p_new, false)) x;
  if v_new_cur is distinct from v_prev or v_new_ids <> array[v_prev] then
    return 'A reversão só pode voltar exatamente uma etapa (para a etapa imediatamente anterior).';
  end if;

  if not coalesce(c.is_admin, false) then
    if v_cur_perfil = any (v_portal) or not (v_cur_perfil = any (coalesce(c.perfis, '{}'))) then
      return 'Somente o gestor ou o responsável pela etapa atual pode reverter.';
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.workflow_check_insert(p_tenant_id uuid, p_new jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entrada text[] := array['SOLICITACAO','DIV_MAT_AUDITORIA','DIV_MAT_CONTABILIDADE_IMH','DIV_MAT_CONFECCAO_SOLEMP'];
  r record;
begin
  if coalesce((p_new->>'concluido')::boolean, false) then
    return 'Um pedido novo não pode nascer encerrado.';
  end if;
  -- sem fluxo cadastrado no servidor (tenant novo) só valida o estado "aberto"
  if not exists (select 1 from public.workflow_etapas where tenant_id = p_tenant_id) then
    return null;
  end if;
  for r in
    select * from public.workflow_resolve_stages(p_tenant_id, public.workflow_stage_refs(p_new, true))
  loop
    if r.id is null then
      return 'Etapa inexistente no fluxo: ' || r.ref || '.';
    end if;
    if r.chave <> all (v_entrada) then
      return 'Um pedido novo só pode nascer em Solicitação, Auditoria, IMH ou Confecção de Solemp (' || r.chave || ').';
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.workflow_stage_refs(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.workflow_resolve_stages(uuid, text[]) from public, anon, authenticated;
revoke all on function public.workflow_check_transition(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.workflow_check_revert(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.workflow_check_insert(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.workflow_stage_refs(jsonb, boolean) to service_role;
grant execute on function public.workflow_resolve_stages(uuid, text[]) to service_role;
grant execute on function public.workflow_check_transition(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.workflow_check_revert(uuid, jsonb, jsonb) to service_role;
grant execute on function public.workflow_check_insert(uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 3) Trigger em pedidos
-- ---------------------------------------------------------------------------
create or replace function public.enforce_pedido_workflow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_msg text;
  v_mudou boolean;
begin
  if auth.uid() is null or not public.workflow_enforce_enabled() then
    return new; -- service_role / Dashboard / psql, ou interruptor desligado
  end if;

  select * into c from public.app_caller_ctx(new.tenant_id);
  if coalesce(c.is_admin, false) then
    return new; -- gestor: mantém a manutenção manual de pedidos
  end if;

  if tg_op = 'INSERT' then
    v_msg := public.workflow_check_insert(new.tenant_id, new.data);
    if v_msg is not null then
      raise exception '%', v_msg using errcode = '42501';
    end if;
    return new;
  end if;

  v_mudou :=
    (old.data->'etapaAtualId') is distinct from (new.data->'etapaAtualId')
    or coalesce(old.data->'etapasAtivasIds', '[]'::jsonb) is distinct from coalesce(new.data->'etapasAtivasIds', '[]'::jsonb)
    or coalesce((old.data->>'concluido')::boolean, false) is distinct from coalesce((new.data->>'concluido')::boolean, false);
  if not v_mudou then
    return new;
  end if;

  if coalesce(current_setting('app.workflow_rpc', true), '') = new.tenant_id::text || ':' || new.id then
    return new;
  end if;

  raise exception 'Mudança de etapa/status do pedido só é permitida pelas rotinas de fluxo do servidor.'
    using errcode = '42501';
end;
$$;

revoke all on function public.enforce_pedido_workflow() from public, anon, authenticated;

drop trigger if exists enforce_pedido_workflow on public.pedidos;
create trigger enforce_pedido_workflow
before insert or update on public.pedidos
for each row execute function public.enforce_pedido_workflow();

-- ---------------------------------------------------------------------------
-- 4) Linhas auxiliares (histórico, notificações, auditoria, reversão) na mesma transação
-- ---------------------------------------------------------------------------
create or replace function public.workflow_write_side_rows(
  p_tenant_id uuid,
  p_pedido_id text,
  p_payload jsonb,
  p_allow_reversao boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pair text[];
  v_el jsonb;
  v_id text;
  v_rev jsonb := p_payload->'reversao';
begin
  foreach v_pair slice 1 in array array[
    array['historico', 'pedido_historico'],
    array['notificacoes', 'notificacoes'],
    array['auditoria', 'auditoria']
  ] loop
    if p_payload ? v_pair[1] and jsonb_typeof(p_payload->v_pair[1]) = 'array' then
      for v_el in select * from jsonb_array_elements(p_payload->v_pair[1]) loop
        v_id := nullif(v_el->>'id', '');
        if jsonb_typeof(v_el) <> 'object' or v_id is null then
          raise exception 'Registro de % sem id.', v_pair[1] using errcode = '22023';
        end if;
        if coalesce(v_el->>'pedidoId', p_pedido_id) <> p_pedido_id then
          raise exception 'Registro de % pertence a outro pedido.', v_pair[1] using errcode = '42501';
        end if;
        execute format(
          'insert into public.%I (tenant_id, id, data) values ($1, $2, $3)
           on conflict (tenant_id, id) do update set data = excluded.data',
          v_pair[2]
        ) using p_tenant_id, v_id, v_el;
      end loop;
    end if;
  end loop;

  if v_rev is not null and jsonb_typeof(v_rev) = 'object' then
    if not p_allow_reversao then
      raise exception 'Esta ação não grava reversão.' using errcode = '42501';
    end if;
    v_id := nullif(v_rev->>'id', '');
    if v_id is null or v_rev->>'pedidoId' is distinct from p_pedido_id
       or coalesce(v_rev->>'status', '') <> 'PENDENTE' then
      raise exception 'Reversão inválida (id, pedido e status PENDENTE são obrigatórios).' using errcode = '22023';
    end if;
    insert into public.reversoes (tenant_id, id, data) values (p_tenant_id, v_id, v_rev)
    on conflict (tenant_id, id) do nothing;
  end if;
end;
$$;

revoke all on function public.workflow_write_side_rows(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.workflow_write_side_rows(uuid, text, jsonb, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 5) RPCs públicas
-- ---------------------------------------------------------------------------
create or replace function public.advance_pedido_etapa(
  p_tenant_id uuid,
  p_pedido_id text,
  p_rev_esperada bigint,
  p_payload jsonb
)
returns table (result_status text, result_rev bigint, result_data jsonb, result_message text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.pedidos%rowtype;
  v_new jsonb := p_payload->'pedido';
  v_acao text := lower(coalesce(p_payload->>'acao', 'avancar'));
  v_msg text;
  v_rev bigint;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;
  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para gravar neste tenant.' using errcode = '42501';
  end if;
  if v_new is null or jsonb_typeof(v_new) <> 'object' then
    return query select 'denied', 0::bigint, null::jsonb, 'Payload sem o pedido atualizado.';
    return;
  end if;

  select * into v_row from public.pedidos where tenant_id = p_tenant_id and id = p_pedido_id for update;
  if not found then
    return query select 'denied', 0::bigint, null::jsonb, 'Pedido não encontrado.';
    return;
  end if;

  if p_rev_esperada is not null and v_row.rev <> p_rev_esperada then
    return query select 'conflict', v_row.rev, v_row.data, 'O pedido foi alterado por outra pessoa. Recarregue e tente de novo.';
    return;
  end if;

  v_msg := public.workflow_check_transition(p_tenant_id, v_acao, v_row.data, v_new);
  if v_msg is not null then
    return query select 'denied', v_row.rev, v_row.data, v_msg;
    return;
  end if;

  perform set_config('app.workflow_rpc', p_tenant_id::text || ':' || p_pedido_id, true);
  update public.pedidos set data = v_new where tenant_id = p_tenant_id and id = p_pedido_id
  returning rev into v_rev;
  perform public.workflow_write_side_rows(p_tenant_id, p_pedido_id, p_payload, v_acao = 'devolver');
  perform set_config('app.workflow_rpc', '', true);

  return query select 'ok', v_rev, v_new, null::text;
end;
$$;

create or replace function public.revert_pedido_etapa(
  p_tenant_id uuid,
  p_pedido_id text,
  p_rev_esperada bigint,
  p_payload jsonb
)
returns table (result_status text, result_rev bigint, result_data jsonb, result_message text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.pedidos%rowtype;
  v_new jsonb := p_payload->'pedido';
  v_msg text;
  v_rev bigint;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.' using errcode = '42501';
  end if;
  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para gravar neste tenant.' using errcode = '42501';
  end if;
  if v_new is null or jsonb_typeof(v_new) <> 'object' then
    return query select 'denied', 0::bigint, null::jsonb, 'Payload sem o pedido atualizado.';
    return;
  end if;
  if p_payload->'reversao' is null or jsonb_typeof(p_payload->'reversao') <> 'object' then
    return query select 'denied', 0::bigint, null::jsonb, 'A reversão exige o registro da reversão (motivo).';
    return;
  end if;

  select * into v_row from public.pedidos where tenant_id = p_tenant_id and id = p_pedido_id for update;
  if not found then
    return query select 'denied', 0::bigint, null::jsonb, 'Pedido não encontrado.';
    return;
  end if;

  if p_rev_esperada is not null and v_row.rev <> p_rev_esperada then
    return query select 'conflict', v_row.rev, v_row.data, 'O pedido foi alterado por outra pessoa. Recarregue e tente de novo.';
    return;
  end if;

  v_msg := public.workflow_check_revert(p_tenant_id, v_row.data, v_new);
  if v_msg is not null then
    return query select 'denied', v_row.rev, v_row.data, v_msg;
    return;
  end if;

  perform set_config('app.workflow_rpc', p_tenant_id::text || ':' || p_pedido_id, true);
  update public.pedidos set data = v_new where tenant_id = p_tenant_id and id = p_pedido_id
  returning rev into v_rev;
  perform public.workflow_write_side_rows(p_tenant_id, p_pedido_id, p_payload, true);
  perform set_config('app.workflow_rpc', '', true);

  return query select 'ok', v_rev, v_new, null::text;
end;
$$;

revoke all on function public.advance_pedido_etapa(uuid, text, bigint, jsonb) from public, anon;
revoke all on function public.revert_pedido_etapa(uuid, text, bigint, jsonb) from public, anon;
grant execute on function public.advance_pedido_etapa(uuid, text, bigint, jsonb) to authenticated, service_role;
grant execute on function public.revert_pedido_etapa(uuid, text, bigint, jsonb) to authenticated, service_role;
