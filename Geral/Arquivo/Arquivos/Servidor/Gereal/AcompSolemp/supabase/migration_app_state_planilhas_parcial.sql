-- Envia somente as planilhas alteradas e recompõe as demais no servidor.
-- A gravação final continua usando as permissões e regras de save_app_state_for_tenant.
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
declare
  v_existing jsonb;
  v_rev bigint;
  v_planilhas jsonb;
  v_payload jsonb;
  v_id text;
begin
  if p_tenant_id is null then
    raise exception 'Organização não encontrada';
  end if;

  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para salvar o estado da organização';
  end if;

  select a.rev, a.payload
    into v_rev, v_existing
    from public.app_state a
   where a.tenant_id = p_tenant_id
   for update;

  if not found
     or p_expected_rev is null
     or v_rev <> p_expected_rev
     or jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(p_payload -> 'planilhasLivres') is distinct from 'object'
     or jsonb_typeof(v_existing -> 'planilhasLivres') is distinct from 'object'
  then
    return query select 'conflict'::text, coalesce(v_rev, 0::bigint), null::jsonb;
    return;
  end if;

  v_planilhas := p_payload -> 'planilhasLivres';
  foreach v_id in array coalesce(p_preservar, array[]::text[])
  loop
    if not ((v_existing -> 'planilhasLivres') ? v_id) or v_planilhas ? v_id then
      return query select 'conflict'::text, v_rev, null::jsonb;
      return;
    end if;
    v_planilhas := v_planilhas || jsonb_build_object(v_id, v_existing -> 'planilhasLivres' -> v_id);
  end loop;

  v_payload := jsonb_set(p_payload, array['planilhasLivres'], v_planilhas, true);

  return query
    select s.result_status, s.result_rev, s.result_payload
      from public.save_app_state_for_tenant(
        p_tenant_id,
        p_version,
        v_payload,
        p_expected_rev
      ) s;
end;
$$;

revoke all on function public.save_app_state_planilhas_parcial(uuid, text, jsonb, text[], bigint) from public;
grant execute on function public.save_app_state_planilhas_parcial(uuid, text, jsonb, text[], bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
