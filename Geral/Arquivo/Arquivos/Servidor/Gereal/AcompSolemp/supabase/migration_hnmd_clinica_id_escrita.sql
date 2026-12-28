-- Clínica HNMD entra sem linha em usuarios e sem email_access.
-- O pedido nasce com clinica-hnmd-<setor>, mas app_caller_ctx devolvia clinica_id nulo
-- e o gatilho recusava a gravação em pedidos. O histórico seguia, porque essa tabela
-- aceita escrita do portal sem exigir a clínica.

create or replace function public.hnmd_slug(p_nome text)
returns text
language sql
immutable
as $$
  select left(
    regexp_replace(
      regexp_replace(
        lower(regexp_replace(normalize(trim(coalesce(p_nome, '')), NFD), U&'[\0300-\036F]', '', 'g')),
        '[^a-z0-9]+',
        '-',
        'g'
      ),
      '^-+|-+$',
      '',
      'g'
    ),
    48
  );
$$;

create or replace function public.hnmd_clinica_id_from_meta(p_meta jsonb, p_perfil text)
returns text
language plpgsql
immutable
as $$
declare
  v_nome text;
  v_tipo text := 'clinica';
  v_funcoes text[];
begin
  v_nome := nullif(trim(coalesce(p_meta->>'setorNome', '')), '');
  if v_nome is null then
    return null;
  end if;

  if jsonb_typeof(p_meta->'funcoes') = 'array' then
    select array_agg(upper(value)) into v_funcoes
    from jsonb_array_elements_text(p_meta->'funcoes');
  end if;
  v_funcoes := coalesce(v_funcoes, '{}');

  if 'MEDICAMENTO' = any (v_funcoes) or upper(coalesce(p_perfil, '')) = 'MEDICAMENTO' then
    v_tipo := 'medicamento';
  elsif 'EMPENHADO' = any (v_funcoes) or upper(coalesce(p_perfil, '')) = 'EMPENHADO' then
    v_tipo := 'empenhado';
  end if;

  return v_tipo || '-hnmd-' || coalesce(nullif(public.hnmd_slug(v_nome), ''), 'setor');
end;
$$;

create or replace function public.app_caller_ctx(p_tenant_id uuid)
returns table(is_admin boolean, perfis text[], clinica_id text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_cached text;
  v_prof public.profiles%rowtype;
  v_admin boolean;
  v_has_prof boolean;
  v_perfis text[] := '{}';
  v_clinica text;
begin
  if v_uid is null or p_tenant_id is null then
    return query select false, '{}'::text[], null::text;
    return;
  end if;

  v_key := 'app.rowctx.c' || md5(v_uid::text || p_tenant_id::text);
  v_cached := nullif(current_setting(v_key, true), '');
  if v_cached is not null then
    return query
    select (v_cached::jsonb->>'a')::boolean,
           array(select jsonb_array_elements_text(v_cached::jsonb->'p')),
           v_cached::jsonb->>'c';
    return;
  end if;

  v_admin := coalesce(public.is_app_state_admin(p_tenant_id), false);

  select * into v_prof from public.profiles p where p.id = v_uid and p.tenant_id = p_tenant_id;
  v_has_prof := found;
  if v_has_prof then
    v_perfis := array_append(v_perfis, upper(coalesce(v_prof.perfil, '')));
  end if;

  -- Perfis HNMD: app_metadata quando o Dashboard gravou; senão o metadata do próprio login.
  v_perfis := v_perfis || coalesce((
    select array_agg(upper(f))
    from auth.users u, jsonb_array_elements_text(
      case
        when jsonb_typeof(u.raw_app_meta_data->'funcoes') = 'array' then u.raw_app_meta_data->'funcoes'
        when jsonb_typeof(u.raw_user_meta_data->'funcoes') = 'array' then u.raw_user_meta_data->'funcoes'
        else '[]'::jsonb
      end
    ) f
    where u.id = v_uid
  ), '{}');

  if v_has_prof then
    select ea.clinica_id into v_clinica
    from public.email_access ea
    where lower(ea.email) = lower(coalesce(v_prof.email, '')) and ea.tenant_id = p_tenant_id;
    v_perfis := v_perfis || coalesce((
      select array[upper(ea.perfil)]
      from public.email_access ea
      where lower(ea.email) = lower(coalesce(v_prof.email, '')) and ea.tenant_id = p_tenant_id
    ), '{}');

    v_perfis := v_perfis || coalesce((
      select array_agg(upper(x))
      from public.usuarios us,
           jsonb_array_elements_text(
             case when jsonb_typeof(us.data->'perfis') = 'array' then us.data->'perfis' else '[]'::jsonb end
           ) x
      where us.tenant_id = p_tenant_id
        and (us.id = v_prof.app_user_id or lower(coalesce(us.data->>'email','')) = lower(coalesce(v_prof.email, '')))
    ), '{}');
    v_clinica := coalesce(nullif(v_clinica, ''), (
      select nullif(us.data->>'clinicaId', '')
      from public.usuarios us
      where us.tenant_id = p_tenant_id
        and (us.id = v_prof.app_user_id or lower(coalesce(us.data->>'email','')) = lower(coalesce(v_prof.email, '')))
        and nullif(us.data->>'clinicaId', '') is not null
      limit 1
    ));
  end if;

  v_perfis := coalesce((select array_agg(distinct x) from unnest(v_perfis) x where nullif(x, '') is not null), '{}');

  -- Mesmo id estável que o navegador gera em ensureClinicaLink.
  if nullif(v_clinica, '') is null
     and v_perfis && array['CLINICA', 'MEDICAMENTO', 'EMPENHADO'] then
    select public.hnmd_clinica_id_from_meta(u.raw_user_meta_data, v_prof.perfil)
      into v_clinica
    from auth.users u
    where u.id = v_uid;
  end if;

  perform set_config(v_key,
    jsonb_build_object('a', v_admin, 'p', to_jsonb(v_perfis), 'c', v_clinica)::text, true);

  return query select v_admin, v_perfis, nullif(v_clinica, '');
end;
$function$;
