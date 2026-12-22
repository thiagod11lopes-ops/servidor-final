-- Controle de versão (otimista) por clínica em planilhas_livres.
-- Evita que uma estação com cópia velha sobrescreva planilha mais nova:
--   * rev sobe a cada UPDATE (trigger — vale também para gravações diretas antigas);
--   * save_planilha_livre_for_clinica só grava se p_base_rev == rev atual;
--     caso contrário devolve 'conflict' + a linha atual para o cliente mesclar e tentar de novo.

alter table public.planilhas_livres
  add column if not exists rev bigint not null default 1;

create or replace function public.planilhas_livres_bump_rev()
returns trigger
language plpgsql
as $$
begin
  new.rev := coalesce(old.rev, 0) + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists planilhas_livres_bump_rev on public.planilhas_livres;
create trigger planilhas_livres_bump_rev
  before update on public.planilhas_livres
  for each row execute function public.planilhas_livres_bump_rev();

-- Leitura agora também devolve rev (mudança de assinatura => drop antes).
drop function if exists public.fetch_planilhas_livres_for_tenant(uuid);

create function public.fetch_planilhas_livres_for_tenant(p_tenant_id uuid)
returns table (clinica_id text, data jsonb, rev bigint)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_tenant_id is null then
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
  where pl.tenant_id = p_tenant_id;
end;
$$;

grant execute on function public.fetch_planilhas_livres_for_tenant(uuid) to authenticated;
grant execute on function public.fetch_planilhas_livres_for_tenant(uuid) to service_role;

-- Gravação condicional. p_base_rev = rev que o cliente conhece (0 = "ainda não existe").
--   result_status = 'ok'       -> gravado; result_rev = novo rev
--   result_status = 'conflict' -> não gravou; result_rev/result_data = versão atual do servidor
--                                 (result_data null/rev 0 = a linha foi excluída por outra estação)
create or replace function public.save_planilha_livre_for_clinica(
  p_tenant_id uuid,
  p_clinica_id text,
  p_data jsonb,
  p_base_rev bigint default 0
)
returns table (result_status text, result_rev bigint, result_data jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rev bigint;
  v_data jsonb;
begin
  if p_tenant_id is null or nullif(btrim(coalesce(p_clinica_id, '')), '') is null then
    raise exception 'tenant_id e clinica_id são obrigatórios';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'data deve ser um objeto JSON';
  end if;
  if not public.can_write_app_state(p_tenant_id) then
    raise exception 'Sem permissão para gravar planilha do tenant';
  end if;

  select pl.rev, pl.data
    into v_rev, v_data
  from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id and pl.clinica_id = p_clinica_id
  for update;

  if not found then
    if coalesce(p_base_rev, 0) > 0 then
      -- O cliente conhecia uma versão, mas a linha foi excluída por outra estação.
      return query select 'conflict'::text, 0::bigint, null::jsonb;
      return;
    end if;

    insert into public.planilhas_livres as pl (tenant_id, clinica_id, data)
    values (p_tenant_id, p_clinica_id, p_data)
    on conflict (tenant_id, clinica_id) do nothing
    returning pl.rev into v_rev;

    if v_rev is null then
      -- Outra estação inseriu no mesmo instante: devolve a linha dela como conflito.
      select pl.rev, pl.data into v_rev, v_data
      from public.planilhas_livres pl
      where pl.tenant_id = p_tenant_id and pl.clinica_id = p_clinica_id;
      return query select 'conflict'::text, v_rev, v_data;
      return;
    end if;

    return query select 'ok'::text, v_rev, p_data;
    return;
  end if;

  if coalesce(p_base_rev, 0) <> v_rev then
    return query select 'conflict'::text, v_rev, v_data;
    return;
  end if;

  update public.planilhas_livres as pl
  set data = p_data
  where pl.tenant_id = p_tenant_id and pl.clinica_id = p_clinica_id
  returning pl.rev into v_rev;

  return query select 'ok'::text, v_rev, p_data;
end;
$$;

revoke all on function public.save_planilha_livre_for_clinica(uuid, text, jsonb, bigint) from public;
grant execute on function public.save_planilha_livre_for_clinica(uuid, text, jsonb, bigint) to authenticated;
grant execute on function public.save_planilha_livre_for_clinica(uuid, text, jsonb, bigint) to service_role;
