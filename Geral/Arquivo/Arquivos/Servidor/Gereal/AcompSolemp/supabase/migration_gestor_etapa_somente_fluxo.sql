-- O gestor deixa de gravar etapa/status direto em pedidos.
-- Mudança de etapa passa só pelas rotinas advance_pedido_etapa e revert_pedido_etapa.
-- service_role / psql (auth.uid() nulo) e o interruptor workflow_enforce continuam fora da trava.

create or replace function public.enforce_pedido_workflow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_msg text;
  v_mudou boolean;
begin
  if auth.uid() is null or not public.workflow_enforce_enabled() then
    return new; -- service_role / Dashboard / psql, ou interruptor desligado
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
