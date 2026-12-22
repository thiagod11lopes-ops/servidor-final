-- Passo 8: regras de escrita por clínica/perfil (aplicadas NO SERVIDOR). Idempotente.
-- Aplicar DEPOIS de migration_seguranca_escrita.sql e migration_rev_registros.sql.
--
-- Como funciona: as tabelas de dados só são gravadas por RPCs security definer (passo 5). Em vez de repetir a
-- regra em cada RPC, um trigger BEFORE INSERT OR UPDATE em cada tabela chama row_write_allowed(); como o trigger
-- roda dentro das RPCs (auth.uid() continua sendo o do chamador), TODAS as RPCs de escrita ficam cobertas
-- (sync_pedidos_from_appdata, sync_domain_rows_from_appdata, save_rows_with_rev, sync_consumo_planilha_from_appdata,
-- save_planilha_livre_for_clinica). Sem auth.uid() (service role / psql / Dashboard) o trigger não restringe.
-- Leitura continua por tenant (políticas SELECT inalteradas). Matriz: diag-supabase/passo8-matriz.md.
--
-- Contexto do chamador (app_caller_ctx), só de fontes confiáveis (nunca do cliente):
--   admin   = is_app_state_admin (dono do tenant, GESTOR, ADMINISTRADOR)
--   perfis  = profiles.perfil + app_metadata.funcoes (HNMD) + email_access.perfil + usuarios.perfis
--   clinica = email_access.clinica_id, senão usuarios.data->>'clinicaId' (linha do próprio usuário, por e-mail/app_user_id)

-- ---------------------------------------------------------------------------
-- 1) Contexto do chamador (memoizado por transação)
-- ---------------------------------------------------------------------------
create or replace function public.app_caller_ctx(p_tenant_id uuid)
returns table (is_admin boolean, perfis text[], clinica_id text)
language plpgsql
security definer
set search_path = public
as $$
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

  -- Perfis HNMD: só do app_metadata (gravado pelo Dashboard via service role).
  v_perfis := v_perfis || coalesce((
    select array_agg(upper(f))
    from auth.users u, jsonb_array_elements_text(
      case when jsonb_typeof(u.raw_app_meta_data->'funcoes') = 'array' then u.raw_app_meta_data->'funcoes' else '[]'::jsonb end
    ) f
    where u.id = v_uid and u.raw_app_meta_data->>'hnmd' = 'true'
  ), '{}');

  if v_has_prof then
    -- Acesso por e-mail liberado pelo gestor.
    select ea.clinica_id into v_clinica
    from public.email_access ea
    where lower(ea.email) = lower(coalesce(v_prof.email, '')) and ea.tenant_id = p_tenant_id;
    v_perfis := v_perfis || coalesce((
      select array[upper(ea.perfil)]
      from public.email_access ea
      where lower(ea.email) = lower(coalesce(v_prof.email, '')) and ea.tenant_id = p_tenant_id
    ), '{}');

    -- Cadastro de usuários (tabela só gravável pelo gestor depois deste passo).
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

  perform set_config(v_key,
    jsonb_build_object('a', v_admin, 'p', to_jsonb(v_perfis), 'c', v_clinica)::text, true);

  return query select v_admin, v_perfis, nullif(v_clinica, '');
end;
$$;

revoke all on function public.app_caller_ctx(uuid) from public, anon, authenticated;
grant execute on function public.app_caller_ctx(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2) Regra de gravação de um pedido (usada por pedidos, pedido_planilha_envio e anexos)
--    clínica (portal): só pedidos da PRÓPRIA clínica (clinicaId), em qualquer etapa;
--    setor: só pedidos que estão numa etapa cujo perfilResponsavel é um perfil do usuário,
--           e sem mudar a clínica dona do pedido.
--    p_include_history (dados acessórios: pedido_planilha_envio e anexos): o setor que JÁ passou pelo pedido
--           (etapa concluída no histórico) também pode gravar — o cliente grava o pedido (já avançado) antes
--           da planilha/anexos do mesmo envio.
-- ---------------------------------------------------------------------------
create or replace function public.pedido_write_allowed(
  p_tenant_id uuid,
  p_perfis text[],
  p_clinica_id text,
  p_old jsonb,
  p_new jsonb,
  p_include_history boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refs text[];
begin
  if p_new is null or jsonb_typeof(p_new) <> 'object' then
    return false;
  end if;

  -- Clínica / Medicamento / Empenhado
  if p_perfis && array['CLINICA','MEDICAMENTO','EMPENHADO']
     and p_clinica_id is not null
     and p_new->>'clinicaId' = p_clinica_id
     and (p_old is null or p_old->>'clinicaId' = p_clinica_id) then
    return true;
  end if;

  -- Setores de etapa (precisa existir o pedido: setor não cria pedido)
  if p_old is not null
     and p_perfis && array['AUDITORIA','CONTABILIDADE_IMH','CONFECCAO_SOLEMP','FINANCEIRO']
     and p_new->>'clinicaId' is not distinct from p_old->>'clinicaId' then
    v_refs := array[coalesce(p_old->>'etapaAtualId', '')];
    if jsonb_typeof(p_old->'etapasAtivasIds') = 'array' then
      v_refs := v_refs || array(select jsonb_array_elements_text(p_old->'etapasAtivasIds'));
    end if;
    if jsonb_typeof(p_old->'etapasHistorico') = 'array' then
      v_refs := v_refs || array(
        select h->>'etapaId'
        from jsonb_array_elements(p_old->'etapasHistorico') h
        where jsonb_typeof(h) = 'object' and h->>'etapaId' is not null
          and (p_include_history or h->>'dataConclusao' is null)
      );
    end if;
    return exists (
      select 1 from public.workflow_etapas w
      where w.tenant_id = p_tenant_id
        and upper(coalesce(w.data->>'perfilResponsavel', '')) = any (p_perfis)
        and (w.id = any (v_refs) or w.data->>'chave' = any (v_refs))
    );
  end if;

  return false;
end;
$$;

drop function if exists public.pedido_write_allowed(uuid, text[], text, jsonb, jsonb);
revoke all on function public.pedido_write_allowed(uuid, text[], text, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.pedido_write_allowed(uuid, text[], text, jsonb, jsonb, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3) Regra de gravação de uma linha (por tabela)
-- ---------------------------------------------------------------------------
create or replace function public.row_write_allowed(
  p_tenant_id uuid,
  p_table text,
  p_id text,
  p_old jsonb,
  p_new jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_portal boolean;
  v_setor boolean;
  v_ped_id text;
  v_ped jsonb;
begin
  select * into c from public.app_caller_ctx(p_tenant_id);
  if coalesce(c.is_admin, false) then
    return true;
  end if;

  -- Regravar exatamente o mesmo conteúdo nunca é uma mudança (reenvio completo de segurança do cliente).
  if p_old is not null
     and (p_old - 'rev' - 'updated_at' - 'updated_by') = (p_new - 'rev' - 'updated_at' - 'updated_by') then
    return true;
  end if;

  v_portal := coalesce(c.perfis, '{}') && array['CLINICA','MEDICAMENTO','EMPENHADO'];
  v_setor := coalesce(c.perfis, '{}') && array['AUDITORIA','CONTABILIDADE_IMH','CONFECCAO_SOLEMP','FINANCEIRO'];
  if not (v_portal or v_setor) then
    return false; -- CONSULTA, SDA, ASSINANTE, ASSINATURA_*, sem perfil confiável: somente leitura
  end if;

  if p_table in ('workflow_etapas','clinicas','empresas','materiais','usuarios','app_kv') then
    return false; -- cadastros e configuração: só gestor
  end if;

  if p_table in ('notificacoes','pedido_historico','chat_mensagens','auditoria','notas_fiscais','solemp','processos_arquivados') then
    return true; -- escrita cruzada entre setores (avisos, histórico, bate-papo): por tenant
  end if;

  if p_table = 'medicamentos_precos' then
    return v_portal;
  end if;

  if p_table = 'reversoes' then
    -- Passo 9: reversões nascem só dentro de advance_pedido_etapa/revert_pedido_etapa (devolução de
    -- planilha por setor, reversão de etapa); a flag é transação-local e só as RPCs a ligam.
    -- Só o gestor responde/altera.
    return p_old is null and coalesce(current_setting('app.workflow_rpc', true), '') <> '';
  end if;

  if p_table in ('planilhas_livres','consumo_planilha') then
    return v_portal and c.clinica_id is not null and p_id = c.clinica_id;
  end if;

  if p_table = 'pedidos' then
    return public.pedido_write_allowed(p_tenant_id, c.perfis, c.clinica_id, p_old->'data', p_new->'data');
  end if;

  if p_table in ('pedido_planilha_envio','anexos') then
    v_ped_id := case when p_table = 'anexos'
      then coalesce(nullif(p_new->>'pedido_id',''), nullif(p_new->'data'->>'pedidoId',''))
      else p_new->>'pedido_id' end;
    if v_ped_id is null then
      return false;
    end if;
    select pd.data into v_ped from public.pedidos pd where pd.tenant_id = p_tenant_id and pd.id = v_ped_id;
    if v_ped is null then
      return false; -- pedido ainda não existe (o cliente grava pedidos antes)
    end if;
    return public.pedido_write_allowed(p_tenant_id, c.perfis, c.clinica_id, v_ped, v_ped, true);
  end if;

  return false;
end;
$$;

revoke all on function public.row_write_allowed(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.row_write_allowed(uuid, text, text, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4) Trigger
-- ---------------------------------------------------------------------------
create or replace function public.enforce_row_write_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_id text;
begin
  if auth.uid() is null then
    return new; -- serviço (Dashboard / service role / psql): sem restrição por perfil
  end if;

  v_id := coalesce(v_new->>'id', v_new->>'pedido_id', v_new->>'clinica_id', v_new->>'key');
  if not coalesce(public.row_write_allowed(new.tenant_id, tg_table_name, v_id, v_old, v_new), false) then
    raise exception 'Sem permissão para gravar % (%) com o seu perfil', tg_table_name, v_id
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_row_write_rules() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'pedidos','pedido_planilha_envio','consumo_planilha','app_kv',
    'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
    'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
    'auditoria','medicamentos_precos','planilhas_livres'
  ] loop
    execute format('drop trigger if exists enforce_row_write_rules on public.%I', t);
    -- Nome "enforce_..." dispara ANTES de rev_bump_row / planilhas_livres_bump_rev (ordem alfabética).
    execute format(
      'create trigger enforce_row_write_rules before insert or update on public.%I
         for each row execute function public.enforce_row_write_rules()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Exclusão de planilha (não passa por trigger de INSERT/UPDATE): só a própria clínica ou gestor
-- ---------------------------------------------------------------------------
create or replace function public.delete_planilha_livre_for_clinica(
  p_tenant_id uuid,
  p_clinica_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  if p_tenant_id is null or nullif(btrim(coalesce(p_clinica_id, '')), '') is null then
    raise exception 'tenant_id e clinica_id são obrigatórios';
  end if;
  if not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para excluir planilha do tenant';
  end if;
  select * into c from public.app_caller_ctx(p_tenant_id);
  if not (
    coalesce(c.is_admin, false)
    or (coalesce(c.perfis, '{}') && array['CLINICA','MEDICAMENTO','EMPENHADO']
        and c.clinica_id is not null and c.clinica_id = p_clinica_id)
  ) then
    raise exception 'Sem permissão para excluir a planilha desta clínica' using errcode = '42501';
  end if;

  delete from public.planilhas_livres pl
  where pl.tenant_id = p_tenant_id and pl.clinica_id = p_clinica_id;
end;
$$;

revoke all on function public.delete_planilha_livre_for_clinica(uuid, text) from public, anon;
grant execute on function public.delete_planilha_livre_for_clinica(uuid, text) to authenticated;
grant execute on function public.delete_planilha_livre_for_clinica(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6) save_rows_with_rev: linha negada vira status 'denied' (não derruba o lote inteiro)
-- ---------------------------------------------------------------------------
create or replace function public.save_rows_with_rev(
  p_tenant_id uuid,
  p_table text,
  p_rows jsonb
)
returns table (row_id text, status text, rev bigint, data jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  elem jsonb;
  v_key text;
  v_id text;
  v_data jsonb;
  v_base bigint;
  v_rev bigint;
  v_cur jsonb;
  v_pedido text;
  v_path text;
begin
  if p_tenant_id is null or not coalesce(public.can_write_app_state(p_tenant_id), false) then
    raise exception 'Sem permissão para gravar registros do tenant';
  end if;

  if p_table not in (
    'pedidos','pedido_planilha_envio','consumo_planilha',
    'anexos','pedido_historico','chat_mensagens','reversoes','notificacoes','processos_arquivados',
    'clinicas','empresas','materiais','usuarios','workflow_etapas','solemp','notas_fiscais',
    'auditoria','medicamentos_precos'
  ) then
    raise exception 'Tabela não permitida: %', p_table;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return;
  end if;

  v_key := case p_table
    when 'pedido_planilha_envio' then 'pedido_id'
    when 'consumo_planilha' then 'clinica_id'
    else 'id'
  end;

  for elem in select * from jsonb_array_elements(p_rows)
  loop
    v_id := nullif(btrim(coalesce(elem->>'id', '')), '');
    if v_id is null or jsonb_typeof(elem->'data') <> 'object' then
      continue;
    end if;
    v_data := elem->'data';
    v_base := case when jsonb_typeof(elem->'base_rev') = 'number' then (elem->>'base_rev')::bigint end;

    if p_table = 'anexos' then
      v_data := v_data - 'conteudoBase64';
      v_pedido := coalesce(elem->>'pedido_id', v_data->>'pedidoId');
      v_path := coalesce(elem->>'storage_path', v_data->>'storagePath');
    end if;

    begin
      v_rev := null;
      v_cur := null;
      execute format(
        'select t.rev, t.data from public.%I t where t.tenant_id = $1 and t.%I = $2 for update',
        p_table, v_key
      ) into v_rev, v_cur using p_tenant_id, v_id;

      if v_rev is null then
        if coalesce(v_base, 0) > 0 then
          return query select v_id, 'conflict'::text, 0::bigint, null::jsonb;
          continue;
        end if;

        if p_table = 'anexos' then
          insert into public.anexos as t (tenant_id, id, pedido_id, storage_path, data, updated_at)
          values (p_tenant_id, v_id, v_pedido, v_path, v_data, now())
          on conflict (tenant_id, id) do nothing
          returning t.rev into v_rev;
        else
          execute format(
            'insert into public.%I as t (tenant_id, %I, data, updated_at)
             values ($1, $2, $3, now())
             on conflict (tenant_id, %I) do nothing
             returning t.rev', p_table, v_key, v_key
          ) into v_rev using p_tenant_id, v_id, v_data;
        end if;

        if v_rev is null then
          execute format(
            'select t.rev, t.data from public.%I t where t.tenant_id = $1 and t.%I = $2', p_table, v_key
          ) into v_rev, v_cur using p_tenant_id, v_id;
          if v_base is not null then
            return query select v_id, 'conflict'::text, coalesce(v_rev, 0), v_cur;
            continue;
          end if;
        else
          return query select v_id, 'ok'::text, v_rev, null::jsonb;
          continue;
        end if;
      end if;

      if v_base is not null and v_base <> v_rev then
        return query select v_id, 'conflict'::text, v_rev, v_cur;
        continue;
      end if;

      if p_table = 'anexos' then
        update public.anexos as t
        set pedido_id = v_pedido, storage_path = v_path, data = v_data, updated_at = now()
        where t.tenant_id = p_tenant_id and t.id = v_id
        returning t.rev into v_rev;
      else
        execute format(
          'update public.%I as t set data = $3, updated_at = now()
           where t.tenant_id = $1 and t.%I = $2 returning t.rev', p_table, v_key
        ) into v_rev using p_tenant_id, v_id, v_data;
      end if;

      return query select v_id, 'ok'::text, v_rev, null::jsonb;
    exception when insufficient_privilege then
      -- Regra por perfil/clínica (trigger enforce_row_write_rules): só esta linha é recusada.
      return query select v_id, 'denied'::text, 0::bigint, null::jsonb;
    end;
  end loop;
end;
$$;

revoke all on function public.save_rows_with_rev(uuid, text, jsonb) from public, anon;
grant execute on function public.save_rows_with_rev(uuid, text, jsonb) to authenticated;
grant execute on function public.save_rows_with_rev(uuid, text, jsonb) to service_role;
