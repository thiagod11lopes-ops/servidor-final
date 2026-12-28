-- Permite à IMH devolver a planilha a partir de Indenizado,
-- inclusive quando o processo já foi encerrado automaticamente nessa etapa.
-- Mantém a devolução de Empenhado pelo Aguardando NE.
-- Idempotente: create or replace.

create or replace function public.workflow_pedido_indenizado_concluido(
  p_tenant_id uuid,
  p_pedido jsonb
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from jsonb_array_elements(coalesce(p_pedido->'etapasHistorico', '[]'::jsonb)) h
    join public.workflow_etapas w
      on w.tenant_id = p_tenant_id
     and (
       w.id = h->>'etapaId'
       or w.data->>'chave' = h->>'etapaId'
     )
    where w.data->>'chave' = 'DIV_MAT_INDENIZADO'
      and coalesce(h->>'dataConclusao', '') <> ''
  )
  or exists (
    select 1
    from public.workflow_etapas w
    where w.tenant_id = p_tenant_id
      and w.data->>'chave' = 'DIV_MAT_INDENIZADO'
      and (
        w.id = p_pedido->>'etapaAtualId'
        or w.data->>'chave' = p_pedido->>'etapaAtualId'
      )
      and coalesce((p_pedido->>'concluido')::boolean, false)
  );
$$;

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
  v_devolver_empenhado boolean := false;
  v_devolver_indenizado boolean := false;
  r record;
begin
  select * into c from public.app_caller_ctx(p_tenant_id);
  v_perfis := coalesce(c.perfis, '{}');

  if not exists (select 1 from public.workflow_etapas where tenant_id = p_tenant_id) then
    return 'Fluxo de etapas não configurado no servidor.';
  end if;

  v_devolver_empenhado :=
    p_acao = 'devolver'
    and public.workflow_pedido_empenhado_concluido(p_tenant_id, p_old)
    and (
      coalesce(c.is_admin, false)
      or 'FINANCEIRO' = any (v_perfis)
    );

  v_devolver_indenizado :=
    p_acao = 'devolver'
    and public.workflow_pedido_indenizado_concluido(p_tenant_id, p_old)
    and (
      coalesce(c.is_admin, false)
      or 'CONTABILIDADE_IMH' = any (v_perfis)
    );

  if coalesce((p_old->>'concluido')::boolean, false)
     and not v_devolver_empenhado
     and not v_devolver_indenizado then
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
    if v_devolver_empenhado then
      select greatest(
        coalesce(v_max_old, 0),
        coalesce((
          select max(x.ordem)
          from public.workflow_resolve_stages(p_tenant_id, array['DIV_MAT_EMPENHADO']) x
        ), 0)
      ) into v_max_old;
    end if;
    if v_devolver_indenizado then
      select greatest(
        coalesce(v_max_old, 0),
        coalesce((
          select max(x.ordem)
          from public.workflow_resolve_stages(p_tenant_id, array['DIV_MAT_INDENIZADO']) x
        ), 0)
      ) into v_max_old;
    end if;
    for r in select * from public.workflow_resolve_stages(p_tenant_id, v_added) loop
      if r.ordem >= v_max_old then
        return 'A devolução precisa voltar para uma etapa anterior (' || r.chave || ').';
      end if;
    end loop;
    if not coalesce(c.is_admin, false) then
      if not v_devolver_empenhado
         and not v_devolver_indenizado
         and not exists (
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

revoke all on function public.workflow_pedido_indenizado_concluido(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.workflow_pedido_indenizado_concluido(uuid, jsonb) to service_role;
revoke all on function public.workflow_check_transition(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.workflow_check_transition(uuid, text, jsonb, jsonb) to service_role;
