-- Etapa 7: o bloqueio de pedido excluido nao pode ler new.id na planilha de envio.
-- Essa tabela usa pedido_id. A leitura direta de new.id impedia gravar a planilha.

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
