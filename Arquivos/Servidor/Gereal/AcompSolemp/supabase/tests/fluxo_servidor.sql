-- Testes do passo 9 (migration_fluxo_servidor.sql). Roda tudo numa transação e faz ROLLBACK.
-- Uso (local):
--   docker cp supabase/tests/fluxo_servidor.sql supabase-db:/tmp/fluxo_servidor.sql
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/fluxo_servidor.sql
-- Saída: "PASS:" / "FAIL:" e "RESUMO: n falhas de m".
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

-- ---- Dados (como postgres: auth.uid() nulo, triggers não restringem)
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','g@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000002','ca@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000003','cb@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000004','aud@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000005','imh@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000006','fin@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000007','cons@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000008','conf@f.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000009','semperfil@f.invalid','authenticated','authenticated','{}');
insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('b0000000-0000-0000-0000-000000000001','FL-A','a0000000-0000-0000-0000-000000000001','g@f.invalid');
insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('a0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','u-g','g@f.invalid','GESTOR'),
 ('a0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000001','u-ca','ca@f.invalid','CLINICA'),
 ('a0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000001','u-cb','cb@f.invalid','CLINICA'),
 ('a0000000-0000-0000-0000-000000000004','b0000000-0000-0000-0000-000000000001','u-aud','aud@f.invalid','AUDITORIA'),
 ('a0000000-0000-0000-0000-000000000005','b0000000-0000-0000-0000-000000000001','u-imh','imh@f.invalid','CONTABILIDADE_IMH'),
 ('a0000000-0000-0000-0000-000000000006','b0000000-0000-0000-0000-000000000001','u-fin','fin@f.invalid','FINANCEIRO'),
 ('a0000000-0000-0000-0000-000000000007','b0000000-0000-0000-0000-000000000001','u-cons','cons@f.invalid','CONSULTA'),
 ('a0000000-0000-0000-0000-000000000008','b0000000-0000-0000-0000-000000000001','u-conf','conf@f.invalid','CONFECCAO_SOLEMP');

insert into public.usuarios (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','u-ca','{"id":"u-ca","email":"ca@f.invalid","perfil":"CLINICA","perfis":["CLINICA"],"clinicaId":"clin-A"}');
insert into public.email_access (email, tenant_id, app_user_id, perfil, clinica_id)
values ('cb@f.invalid','b0000000-0000-0000-0000-000000000001','u-cb','CLINICA','clin-B');

insert into public.workflow_etapas (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','etapa-solicitacao','{"id":"etapa-solicitacao","chave":"SOLICITACAO","ordem":1,"perfilResponsavel":"CLINICA","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_auditoria','{"id":"etapa-div_mat_auditoria","chave":"DIV_MAT_AUDITORIA","ordem":2,"perfilResponsavel":"AUDITORIA","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_contabilidade_imh','{"id":"etapa-div_mat_contabilidade_imh","chave":"DIV_MAT_CONTABILIDADE_IMH","ordem":3,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_indenizado','{"id":"etapa-div_mat_indenizado","chave":"DIV_MAT_INDENIZADO","ordem":4,"perfilResponsavel":"CONTABILIDADE_IMH","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_confeccao_solemp','{"id":"etapa-div_mat_confeccao_solemp","chave":"DIV_MAT_CONFECCAO_SOLEMP","ordem":5,"perfilResponsavel":"CONFECCAO_SOLEMP","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_financas','{"id":"etapa-div_mat_financas","chave":"DIV_MAT_FINANCAS","ordem":6,"perfilResponsavel":"FINANCEIRO","ativo":true}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_empenhado','{"id":"etapa-div_mat_empenhado","chave":"DIV_MAT_EMPENHADO","ordem":7,"perfilResponsavel":"EMPENHADO","ativo":true}');

-- helper: JSON de pedido
create or replace function pg_temp.ped(p_id text, p_clinica text, p_atual text, p_ativas text[], p_concluido boolean, p_v int default 1)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'numero', 'N-' || p_id, 'clinicaId', p_clinica, 'etapaAtualId', p_atual,
    'etapasAtivasIds', to_jsonb(p_ativas), 'etapasHistorico', '[]'::jsonb, 'concluido', p_concluido, 'v', p_v);
$$;
grant execute on function pg_temp.ped(text, text, text, text[], boolean, int) to public;

insert into public.pedidos (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','pAud', pg_temp.ped('pAud','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pAud2',pg_temp.ped('pAud2','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pAud3',pg_temp.ped('pAud3','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pAud4',pg_temp.ped('pAud4','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pAud5',pg_temp.ped('pAud5','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pPar', pg_temp.ped('pPar','clin-A','etapa-div_mat_confeccao_solemp',array['etapa-div_mat_confeccao_solemp','etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pImh', pg_temp.ped('pImh','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false)),
 ('b0000000-0000-0000-0000-000000000001','pImh2',pg_temp.ped('pImh2','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false)),
 ('b0000000-0000-0000-0000-000000000001','pFin2',pg_temp.ped('pFin2','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false)),
 ('b0000000-0000-0000-0000-000000000001','pFin', pg_temp.ped('pFin','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false)),
 ('b0000000-0000-0000-0000-000000000001','pSol', pg_temp.ped('pSol','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false)),
 ('b0000000-0000-0000-0000-000000000001','pFim', pg_temp.ped('pFim','clin-A','etapa-div_mat_empenhado',array[]::text[],true));

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  if p_uid is null then perform set_config('request.jwt.claims', '', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
  end if;
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- Chama advance_pedido_etapa / revert_pedido_etapa como o usuário; devolve 'status:mensagem' ou 'error:...'.
create or replace function pg_temp.rpc(p_fn text, p_user text, p_pedido text, p_rev bigint, p_payload jsonb) returns text language plpgsql as $$
declare
  v_uid uuid := ('a0000000-0000-0000-0000-00000000000' || p_user)::uuid;
  v_email text;
  v text;
begin
  select email into v_email from auth.users where id = v_uid;
  perform pg_temp.as_user(v_uid, v_email);
  set local role authenticated;
  begin
    execute format('select s.result_status || '':'' || coalesce(s.result_message, '''') from public.%I(%L, %L, %L, %L) s',
      p_fn, 'b0000000-0000-0000-0000-000000000001', p_pedido, p_rev, p_payload) into v;
  exception when others then
    v := 'error:' || sqlerrm;
  end;
  reset role;
  return coalesce(v, 'nada');
end $$;
grant execute on function pg_temp.rpc(text, text, text, bigint, jsonb) to public;

create or replace function pg_temp.adv(p_user text, p_pedido text, p_rev bigint, p_payload jsonb) returns text language sql as $$
  select pg_temp.rpc('advance_pedido_etapa', p_user, p_pedido, p_rev, p_payload);
$$;
grant execute on function pg_temp.adv(text, text, bigint, jsonb) to public;
create or replace function pg_temp.rev(p_user text, p_pedido text, p_rev bigint, p_payload jsonb) returns text language sql as $$
  select pg_temp.rpc('revert_pedido_etapa', p_user, p_pedido, p_rev, p_payload);
$$;
grant execute on function pg_temp.rev(text, text, bigint, jsonb) to public;

-- save_rows_with_rev (caminho do cliente atual) => status
create or replace function pg_temp.tr(p_user text, p_table text, p_row jsonb) returns text language plpgsql as $$
declare
  v_uid uuid := ('a0000000-0000-0000-0000-00000000000' || p_user)::uuid;
  v_email text;
  v text;
begin
  select email into v_email from auth.users where id = v_uid;
  perform pg_temp.as_user(v_uid, v_email);
  set local role authenticated;
  begin
    select s.status into v from public.save_rows_with_rev('b0000000-0000-0000-0000-000000000001', p_table, jsonb_build_array(p_row)) s limit 1;
  exception when others then
    v := 'error:' || sqlerrm;
  end;
  reset role;
  return coalesce(v, 'nada');
end $$;
grant execute on function pg_temp.tr(text, text, jsonb) to public;

create or replace function pg_temp.chk(p_nome text, p_got text, p_exp text) returns void language plpgsql as $$
begin
  insert into t_res values (p_nome || ' [esperado ' || p_exp || ', veio ' || p_got || ']', p_got like p_exp || '%');
end $$;
grant execute on function pg_temp.chk(text, text, text) to public;

create or replace function pg_temp.rev_de(p_pedido text) returns bigint language sql as $$
  select rev from public.pedidos where tenant_id = 'b0000000-0000-0000-0000-000000000001' and id = p_pedido;
$$;
grant execute on function pg_temp.rev_de(text) to public;

-- usuários: 1 gestor, 2 clínica A, 3 clínica B, 4 auditoria, 5 IMH, 6 financeiro, 7 consulta, 8 confecção, 9 sem profile

-- =========================== avançar: caminho feliz
select pg_temp.chk('avancar: auditoria conclui sua etapa e abre IMH',
  pg_temp.adv('4','pAud',1, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2),
    'historico', jsonb_build_array(jsonb_build_object('id','h-aud-1','pedidoId','pAud','observacao','Auditoria concluida')),
    'notificacoes', jsonb_build_array(jsonb_build_object('id','n-aud-1','pedidoId','pAud','tipo','ETAPA'))
  )), 'ok');
select pg_temp.chk('avancar: pedido gravado com nova etapa e rev incrementada',
  (select data->>'etapaAtualId' || '/' || rev from public.pedidos where id = 'pAud'), 'etapa-div_mat_contabilidade_imh/2');
select pg_temp.chk('avancar: historico gravado na mesma transacao',
  (select count(*)::text from public.pedido_historico where id = 'h-aud-1'), '1');
select pg_temp.chk('avancar: notificacao gravada na mesma transacao',
  (select count(*)::text from public.notificacoes where id = 'n-aud-1'), '1');
select pg_temp.chk('avancar: fluxo paralelo (auditoria conclui, confeccao segue ativa)',
  pg_temp.adv('4','pPar',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pPar','clin-A','etapa-div_mat_confeccao_solemp',array['etapa-div_mat_confeccao_solemp','etapa-div_mat_contabilidade_imh'],false,2))), 'ok');
select pg_temp.chk('avancar: confeccao conclui e abre financas (perfil por funcoes/profile)',
  pg_temp.adv('8','pPar',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pPar','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas','etapa-div_mat_contabilidade_imh'],false,3))), 'ok');
select pg_temp.chk('avancar: financeiro conclui o ultimo passo e encerra o pedido',
  pg_temp.adv('6','pFin',1, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pFin','clin-A','etapa-div_mat_financas',array[]::text[],true,2))), 'ok');
select pg_temp.chk('avancar: gestor pode avancar qualquer etapa',
  pg_temp.adv('1','pAud2',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud2','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'ok');

-- =========================== avançar: negações
select pg_temp.chk('avancar: perfil errado (IMH tenta concluir etapa da Auditoria)',
  pg_temp.adv('5','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:Seu perfil');
select pg_temp.chk('avancar: etapa errada (Auditoria tenta concluir pedido que esta na IMH)',
  pg_temp.adv('4','pImh',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pImh','clin-A','etapa-div_mat_confeccao_solemp',array['etapa-div_mat_confeccao_solemp'],false,2))), 'denied:Seu perfil');
select pg_temp.chk('avancar: clinica nao avanca etapa de setor',
  pg_temp.adv('2','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:');
select pg_temp.chk('avancar: pedido encerrado e negado',
  pg_temp.adv('6','pFim',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pFim','clin-A','etapa-div_mat_empenhado',array['etapa-div_mat_financas'],false,2))), 'denied:Processo já encerrado');
select pg_temp.chk('avancar: pedido encerrado e negado ate para o gestor',
  pg_temp.adv('1','pFim',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pFim','clin-A','etapa-div_mat_empenhado',array['etapa-div_mat_financas'],false,2))), 'denied:Processo já encerrado');
select pg_temp.chk('avancar: nao pode voltar etapa por "avancar" (destino nao vem depois)',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,2))), 'denied:');
select pg_temp.chk('avancar: etapa inexistente no fluxo',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-fantasma',array['etapa-fantasma'],false,2))), 'denied:Etapa inexistente');
select pg_temp.chk('avancar: nao muda a clinica dona',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-B','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:A identificação');
select pg_temp.chk('avancar: sem nenhuma etapa concluida (so reescreve)',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,9))), 'denied:Nenhuma etapa');
select pg_temp.chk('avancar: conflito de rev',
  pg_temp.adv('4','pAud3',99, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'conflict:');
select pg_temp.chk('avancar: conflito nao altera o pedido',
  (select data->>'etapaAtualId' from public.pedidos where id = 'pAud3'), 'etapa-div_mat_auditoria');
select pg_temp.chk('avancar: consulta (somente leitura) nao avanca etapa',
  pg_temp.adv('7','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:');
select pg_temp.chk('avancar: usuario sem profile nao grava',
  pg_temp.adv('9','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'error:');
select pg_temp.chk('avancar: pedido inexistente',
  pg_temp.adv('4','pNaoExiste',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pNaoExiste','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:Pedido não encontrado');
select pg_temp.chk('avancar: acao invalida',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','destruir',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:Ação de fluxo inválida');
select pg_temp.chk('avancar: historico de outro pedido derruba tudo (atomicidade)',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2),
    'historico', jsonb_build_array(jsonb_build_object('id','h-forja','pedidoId','pOutro')))), 'error:');
select pg_temp.chk('avancar: apos erro o pedido nao foi alterado (rollback)',
  (select data->>'etapaAtualId' from public.pedidos where id = 'pAud3'), 'etapa-div_mat_auditoria');
select pg_temp.chk('avancar: reversao nao e aceita em "avancar"',
  pg_temp.adv('4','pAud3',null, jsonb_build_object('acao','avancar',
    'pedido', pg_temp.ped('pAud3','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2),
    'reversao', jsonb_build_object('id','rv-x','pedidoId','pAud3','status','PENDENTE'))), 'error:');

-- =========================== devolver
select pg_temp.chk('devolver: IMH devolve a planilha para a clinica (com reversao PENDENTE)',
  pg_temp.adv('5','pImh',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pImh','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,2),
    'reversao', jsonb_build_object('id','rv-dev-1','pedidoId','pImh','status','PENDENTE','motivo','faltou assinatura'))), 'ok');
select pg_temp.chk('devolver: reversao gravada pela RPC',
  (select count(*)::text from public.reversoes where id = 'rv-dev-1'), '1');
select pg_temp.chk('devolver: perfil sem etapa ativa no pedido e negado',
  pg_temp.adv('4','pImh2',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pImh2','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,2))), 'denied:Seu perfil');
select pg_temp.chk('devolver: destino precisa ser anterior',
  pg_temp.adv('5','pImh2',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pImh2','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false,2))), 'denied:A devolução precisa');
select pg_temp.chk('devolver: nao encerra o processo',
  pg_temp.adv('5','pImh2',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pImh2','clin-A','etapa-solicitacao',array['etapa-solicitacao'],true,2))), 'denied:');
select pg_temp.chk('devolver: reversao com status diferente de PENDENTE e rejeitada',
  pg_temp.adv('5','pImh2',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pImh2','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,2),
    'reversao', jsonb_build_object('id','rv-dev-2','pedidoId','pImh2','status','RESPONDIDO'))), 'error:');
select pg_temp.chk('devolver: pedido encerrado e negado',
  pg_temp.adv('5','pFim',null, jsonb_build_object('acao','devolver',
    'pedido', pg_temp.ped('pFim','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,2))), 'denied:Processo já encerrado');

-- =========================== reenviar (clinica)
select pg_temp.chk('reenviar: clinica dona reabre o fluxo para a IMH',
  pg_temp.adv('2','pSol',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pSol','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'ok');
select pg_temp.chk('reenviar: clinica de outra clinica e negada',
  pg_temp.adv('3','pAud4',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pAud4','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria','etapa-div_mat_confeccao_solemp'],false,2))), 'denied:Somente a clínica dona');
select pg_temp.chk('reenviar: setor nao reenvia pela clinica',
  pg_temp.adv('4','pAud4',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pAud4','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria','etapa-div_mat_confeccao_solemp'],false,2))), 'denied:Somente a clínica dona');
select pg_temp.chk('reenviar: clinica dona abre paralelo (Auditoria ja ativa + Confeccao)',
  pg_temp.adv('2','pAud4',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pAud4','clin-A','etapa-div_mat_confeccao_solemp',array['etapa-div_mat_confeccao_solemp','etapa-div_mat_auditoria'],false,2))), 'ok');
select pg_temp.chk('reenviar: nao pode abrir Financas',
  pg_temp.adv('2','pAud5',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pAud5','clin-A','etapa-div_mat_financas',array['etapa-div_mat_auditoria','etapa-div_mat_financas'],false,2))), 'denied:O reenvio só pode abrir');
select pg_temp.chk('reenviar: nao pode encerrar etapa de setor',
  pg_temp.adv('2','pAud5',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pAud5','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,2))), 'denied:O reenvio só pode encerrar');
select pg_temp.chk('reenviar: pedido encerrado e negado',
  pg_temp.adv('2','pFim',null, jsonb_build_object('acao','reenviar',
    'pedido', pg_temp.ped('pFim','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,2))), 'denied:Processo já encerrado');

-- =========================== reverter
-- pAud2 foi avancado pelo gestor para a IMH (etapa 3); pAud4 esta em Confeccao + Auditoria (usa-se pImh2 na IMH)
select pg_temp.chk('reverter: responsavel pela etapa atual volta exatamente uma etapa',
  pg_temp.rev('5','pImh2',null, jsonb_build_object(
    'pedido', pg_temp.ped('pImh2','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,2),
    'historico', jsonb_build_array(jsonb_build_object('id','h-rev-1','pedidoId','pImh2')),
    'reversao', jsonb_build_object('id','rv-rev-1','pedidoId','pImh2','status','PENDENTE','motivo','erro'))), 'ok');
select pg_temp.chk('reverter: reversao e historico gravados',
  (select count(*)::text from public.reversoes where id = 'rv-rev-1') || '/' || (select count(*)::text from public.pedido_historico where id = 'h-rev-1'), '1/1');
select pg_temp.chk('reverter: perfil que nao e dono da etapa atual e negado',
  pg_temp.rev('4','pImh',null, jsonb_build_object(
    'pedido', pg_temp.ped('pImh','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-2','pedidoId','pImh','status','PENDENTE'))), 'denied:');
select pg_temp.chk('reverter: nao volta duas etapas',
  pg_temp.rev('1','pFin2',null, jsonb_build_object(
    'pedido', pg_temp.ped('pFin2','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-3','pedidoId','pFin2','status','PENDENTE'))), 'denied:A reversão só pode');
select pg_temp.chk('reverter: primeira etapa nao tem anterior',
  pg_temp.rev('1','pSol',null, jsonb_build_object(
    'pedido', pg_temp.ped('pSol','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-4','pedidoId','pSol','status','PENDENTE'))), 'denied:');
select pg_temp.chk('reverter: sem registro de reversao e negado',
  pg_temp.rev('1','pAud5',null, jsonb_build_object(
    'pedido', pg_temp.ped('pAud5','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,3))), 'denied:A reversão exige');
select pg_temp.chk('reverter: pedido encerrado e negado',
  pg_temp.rev('1','pFim',null, jsonb_build_object(
    'pedido', pg_temp.ped('pFim','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-5','pedidoId','pFim','status','PENDENTE'))), 'denied:Processo já encerrado');
select pg_temp.chk('reverter: conflito de rev',
  pg_temp.rev('1','pAud5',77, jsonb_build_object(
    'pedido', pg_temp.ped('pAud5','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-6','pedidoId','pAud5','status','PENDENTE'))), 'conflict:');
select pg_temp.chk('reverter: gestor reverte (Auditoria -> Solicitacao)',
  pg_temp.rev('1','pAud5',null, jsonb_build_object(
    'pedido', pg_temp.ped('pAud5','clin-A','etapa-solicitacao',array['etapa-solicitacao'],false,3),
    'reversao', jsonb_build_object('id','rv-rev-7','pedidoId','pAud5','status','PENDENTE'))), 'ok');

-- =========================== trigger: mudar etapa fora das RPCs
-- pedidos de teste dedicados (setor dono da etapa)
insert into public.pedidos (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','pTrg', pg_temp.ped('pTrg','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false)),
 ('b0000000-0000-0000-0000-000000000001','pTrg2',pg_temp.ped('pTrg2','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false));

select pg_temp.chk('trigger: setor dono da etapa NAO muda a etapa direto (save_rows_with_rev)',
  pg_temp.tr('4','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,1))), 'denied');
select pg_temp.chk('trigger: setor NAO encerra o pedido direto',
  pg_temp.tr('4','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_auditoria',array[]::text[],true,1))), 'denied');
select pg_temp.chk('trigger: clinica dona NAO muda etapa direto',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false,1))), 'denied');
select pg_temp.chk('trigger: etapa do pedido continua intacta apos tentativa',
  (select data->>'etapaAtualId' from public.pedidos where id = 'pTrg'), 'etapa-div_mat_auditoria');
select pg_temp.chk('compat: setor altera campo que nao e etapa/status (mesma etapa)',
  pg_temp.tr('4','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,5))), 'ok');
select pg_temp.chk('compat: clinica dona altera campo que nao e etapa/status',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,6))), 'ok');
select pg_temp.chk('compat: gestor ainda ajusta etapa direto (manutencao)',
  pg_temp.tr('1','pedidos', jsonb_build_object('id','pTrg2','data',
    pg_temp.ped('pTrg2','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false,1))), 'ok');

-- INSERT
select pg_temp.chk('insert: clinica cria pedido novo na etapa de entrada (IMH)',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pN1','data',
    pg_temp.ped('pN1','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,1))), 'ok');
select pg_temp.chk('insert: clinica cria pedido novo em fluxo paralelo',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pN2','data',
    pg_temp.ped('pN2','clin-A','etapa-div_mat_confeccao_solemp',array['etapa-div_mat_confeccao_solemp','etapa-div_mat_auditoria'],false,1))), 'ok');
select pg_temp.chk('insert: pedido novo ja encerrado e negado',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pN3','data',
    pg_temp.ped('pN3','clin-A','etapa-div_mat_contabilidade_imh',array[]::text[],true,1))), 'denied');
select pg_temp.chk('insert: pedido novo ja em Financas e negado',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pN4','data',
    pg_temp.ped('pN4','clin-A','etapa-div_mat_financas',array['etapa-div_mat_financas'],false,1))), 'denied');
select pg_temp.chk('insert: pedido novo em etapa inexistente e negado',
  pg_temp.tr('2','pedidos', jsonb_build_object('id','pN5','data',
    pg_temp.ped('pN5','clin-A','etapa-fantasma',array['etapa-fantasma'],false,1))), 'denied');

-- reversoes: nao se grava direto
select pg_temp.chk('reversoes: setor NAO insere direto (so via RPC)',
  pg_temp.tr('4','reversoes','{"id":"rv-direto","data":{"id":"rv-direto","pedidoId":"pAud","status":"PENDENTE"}}'), 'denied');
select pg_temp.chk('reversoes: clinica NAO insere direto (so via RPC)',
  pg_temp.tr('2','reversoes','{"id":"rv-direto2","data":{"id":"rv-direto2","pedidoId":"pAud","status":"PENDENTE"}}'), 'denied');
select pg_temp.chk('reversoes: gestor responde/insere',
  pg_temp.tr('1','reversoes','{"id":"rv-direto3","data":{"id":"rv-direto3","pedidoId":"pAud","status":"PENDENTE"}}'), 'ok');

-- interruptor de emergência
select public.set_workflow_enforce(false);
select pg_temp.chk('interruptor OFF: setor muda etapa direto (modo legado)',
  pg_temp.tr('4','pedidos', jsonb_build_object('id','pTrg','data',
    pg_temp.ped('pTrg','clin-A','etapa-div_mat_contabilidade_imh',array['etapa-div_mat_contabilidade_imh'],false,7))), 'ok');
select public.set_workflow_enforce(true);
select pg_temp.chk('interruptor ON de novo: setor volta a ser bloqueado',
  pg_temp.tr('4','pedidos', jsonb_build_object('id','pTrg2','data',
    pg_temp.ped('pTrg2','clin-A','etapa-div_mat_auditoria',array['etapa-div_mat_auditoria'],false,1))), 'denied');

-- =========================== catálogo
select pg_temp.chk('catalogo: RPCs de fluxo executaveis por authenticated e nao por anon',
  (has_function_privilege('authenticated','public.advance_pedido_etapa(uuid,text,bigint,jsonb)','execute')
   and has_function_privilege('authenticated','public.revert_pedido_etapa(uuid,text,bigint,jsonb)','execute')
   and not has_function_privilege('anon','public.advance_pedido_etapa(uuid,text,bigint,jsonb)','execute')
   and not has_function_privilege('anon','public.revert_pedido_etapa(uuid,text,bigint,jsonb)','execute'))::text, 'true');
select pg_temp.chk('catalogo: validadores/helpers nao executaveis por authenticated nem anon',
  (select (not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))::text
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('workflow_check_transition','workflow_check_revert','workflow_check_insert','workflow_resolve_stages',
     'workflow_stage_refs','workflow_write_side_rows','set_workflow_enforce','workflow_enforce_enabled','enforce_pedido_workflow')), 'true');
select pg_temp.chk('catalogo: trigger enforce_pedido_workflow existe em pedidos',
  (select count(*)::text from pg_trigger where tgrelid = 'public.pedidos'::regclass and tgname = 'enforce_pedido_workflow' and not tgisinternal), '1');
select pg_temp.chk('catalogo: server_flags sem acesso para authenticated/anon',
  (not has_table_privilege('authenticated','public.server_flags','select') and not has_table_privilege('anon','public.server_flags','select'))::text, 'true');

-- ---- resultado
select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) from t_res;

rollback;
