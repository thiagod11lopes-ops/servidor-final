-- Leitura de UMA clínica de planilhas_livres (evita baixar todas as clínicas do tenant).
-- Requer migration_planilhas_livres_rev.sql (coluna rev). Idempotente.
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
  if not (
    p_tenant_id = public.current_tenant_id()
    or public.can_write_app_state(p_tenant_id)
  ) then
    raise exception 'Sem permissão para ler planilhas do tenant';
  end if;

  return query
  select pl.clinica_id::text, pl.data, pl.rev
  from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id
    and pl.clinica_id = p_clinica_id;
end;
$$;

grant execute on function public.fetch_planilha_livre_for_clinica(uuid, text) to authenticated;
grant execute on function public.fetch_planilha_livre_for_clinica(uuid, text) to service_role;
