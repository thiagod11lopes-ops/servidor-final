-- Etapa 6: publica estado, pedidos e envio no tempo real.
-- REPLICA IDENTITY FULL permite filtrar UPDATE/DELETE por tenant_id.

alter table public.app_state replica identity full;
alter table public.pedidos replica identity full;
alter table public.pedido_planilha_envio replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_state'
  ) then
    alter publication supabase_realtime add table public.app_state;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedidos'
  ) then
    alter publication supabase_realtime add table public.pedidos;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedido_planilha_envio'
  ) then
    alter publication supabase_realtime add table public.pedido_planilha_envio;
  end if;
end $$;
