-- O setor não pode INSERT em pedidos. O sync antigo fazia INSERT ... ON CONFLICT,
-- e o gatilho BEFORE INSERT recusava a gravação antes do UPDATE.
create or replace function public.sync_pedidos_from_appdata(
  p_tenant_id uuid,
  p_pedidos jsonb,
  p_planilha_envio jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  elem jsonb;
  key text;
  val jsonb;
begin
  if p_tenant_id is null or not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para sincronizar pedidos';
  end if;

  if jsonb_typeof(p_pedidos) = 'array' then
    for elem in select * from jsonb_array_elements(p_pedidos)
    loop
      if nullif(elem->>'id', '') is null then
        continue;
      end if;
      if exists (
        select 1 from public.pedidos
        where tenant_id = p_tenant_id and id = elem->>'id'
      ) then
        update public.pedidos
          set data = elem,
              updated_at = now()
        where tenant_id = p_tenant_id and id = elem->>'id';
      else
        insert into public.pedidos (tenant_id, id, data, updated_at)
        values (p_tenant_id, elem->>'id', elem, now());
      end if;
    end loop;
  end if;

  if jsonb_typeof(p_planilha_envio) = 'object' then
    for key, val in select * from jsonb_each(p_planilha_envio)
    loop
      if exists (
        select 1 from public.pedido_planilha_envio
        where tenant_id = p_tenant_id and pedido_id = key
      ) then
        update public.pedido_planilha_envio
          set data = val,
              updated_at = now()
        where tenant_id = p_tenant_id and pedido_id = key;
      else
        insert into public.pedido_planilha_envio (tenant_id, pedido_id, data, updated_at)
        values (p_tenant_id, key, val, now());
      end if;
    end loop;
  end if;
end;
$function$;

grant execute on function public.sync_pedidos_from_appdata(uuid, jsonb, jsonb)
  to authenticated, service_role;
