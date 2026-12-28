-- Teste: regras de escrita por clínica/perfil (passo 8). Tudo em transação com ROLLBACK.
--   docker exec supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/rls_por_perfil.sql
-- Saída: "PASS:" / "FAIL:" e "RESUMO: n falhas de m".
\set ON_ERROR_STOP 1
begin;

create temp table t_res (nome text, ok boolean);
grant all on t_res to public;

-- ---- Dados (como postgres, sem auth.uid(): o trigger não restringe)
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','g@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000002','ca@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000003','cb@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000004','aud@r.invalid','authenticated','authenticated','{"hnmd":true,"funcoes":["AUDITORIA","CONFECCAO_SOLEMP"],"isGestor":false}'),
 ('a0000000-0000-0000-0000-000000000005','imh@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000006','fin@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000007','cons@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000008','out@r.invalid','authenticated','authenticated','{}'),
 ('a0000000-0000-0000-0000-000000000009','forjado@r.invalid','authenticated','authenticated','{}');
insert into public.tenants (id, org_code, owner_user_id, owner_email)
values ('b0000000-0000-0000-0000-000000000001','RP-A','a0000000-0000-0000-0000-000000000001','g@r.invalid');
insert into public.profiles (id, tenant_id, app_user_id, email, perfil) values
 ('a0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','u-g','g@r.invalid','GESTOR'),
 ('a0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000001','u-ca','ca@r.invalid','CLINICA'),
 ('a0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000001','u-cb','cb@r.invalid','CLINICA'),
 ('a0000000-0000-0000-0000-000000000004','b0000000-0000-0000-0000-000000000001','u-aud','aud@r.invalid','AUDITORIA'),
 ('a0000000-0000-0000-0000-000000000005','b0000000-0000-0000-0000-000000000001','u-imh','imh@r.invalid','CONTABILIDADE_IMH'),
 ('a0000000-0000-0000-0000-000000000006','b0000000-0000-0000-0000-000000000001','u-fin','fin@r.invalid','FINANCEIRO'),
 ('a0000000-0000-0000-0000-000000000007','b0000000-0000-0000-0000-000000000001','u-cons','cons@r.invalid','CONSULTA'),
 -- "forjado": perfil CLINICA mas SEM clinica confiável (sem usuarios/email_access) => não escreve nada de clínica
 ('a0000000-0000-0000-0000-000000000009','b0000000-0000-0000-0000-000000000001','u-forj','forjado@r.invalid','CLINICA');

-- clínica A: via cadastro de usuários; clínica B: via email_access
insert into public.usuarios (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','u-ca','{"id":"u-ca","email":"ca@r.invalid","perfil":"CLINICA","perfis":["CLINICA"],"clinicaId":"clin-A"}');
insert into public.email_access (email, tenant_id, app_user_id, perfil, clinica_id)
values ('cb@r.invalid','b0000000-0000-0000-0000-000000000001','u-cb','CLINICA','clin-B');

insert into public.workflow_etapas (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','etapa-solicitacao','{"id":"etapa-solicitacao","chave":"SOLICITACAO","perfilResponsavel":"CLINICA"}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_auditoria','{"id":"etapa-div_mat_auditoria","chave":"DIV_MAT_AUDITORIA","perfilResponsavel":"AUDITORIA"}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_contabilidade_imh','{"id":"etapa-div_mat_contabilidade_imh","chave":"DIV_MAT_CONTABILIDADE_IMH","perfilResponsavel":"CONTABILIDADE_IMH"}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_confeccao_solemp','{"id":"etapa-div_mat_confeccao_solemp","chave":"DIV_MAT_CONFECCAO_SOLEMP","perfilResponsavel":"CONFECCAO_SOLEMP"}'),
 ('b0000000-0000-0000-0000-000000000001','etapa-div_mat_financas','{"id":"etapa-div_mat_financas","chave":"DIV_MAT_FINANCAS","perfilResponsavel":"FINANCEIRO"}');

insert into public.pedidos (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','pA1','{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":1}'),
 ('b0000000-0000-0000-0000-000000000001','pB1','{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":1}'),
 ('b0000000-0000-0000-0000-000000000001','pA2','{"id":"pA2","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_financas","etapasAtivasIds":["etapa-div_mat_financas"],"etapasHistorico":[],"concluido":false,"v":1}'),
 -- fluxo paralelo: auditoria + confecção ativas
 ('b0000000-0000-0000-0000-000000000001','pA3','{"id":"pA3","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria","etapa-div_mat_confeccao_solemp"],"etapasHistorico":[],"concluido":false,"v":1}');
insert into public.pedidos (tenant_id, id, data) values
 -- já avançado da Auditoria para a IMH (histórico com Auditoria concluída)
 ('b0000000-0000-0000-0000-000000000001','pM','{"id":"pM","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[{"etapaId":"etapa-div_mat_auditoria","dataConclusao":"2026-01-01"},{"etapaId":"etapa-div_mat_contabilidade_imh","dataConclusao":null}],"concluido":false,"v":1}');
insert into public.pedidos (tenant_id, id, data) values
 ('b0000000-0000-0000-0000-000000000001','pC','{"id":"pC","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_confeccao_solemp","etapasAtivasIds":["etapa-div_mat_confeccao_solemp"],"etapasHistorico":[],"concluido":false,"v":1}');
insert into public.reversoes (tenant_id, id, data)
values ('b0000000-0000-0000-0000-000000000001','rev0','{"id":"rev0","pedidoId":"pA1","status":"PENDENTE"}');

create or replace function pg_temp.as_user(p_uid uuid, p_email text) returns void language plpgsql as $$
begin
  if p_uid is null then perform set_config('request.jwt.claims', '', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'email', p_email, 'role', 'authenticated')::text, true);
  end if;
end $$;
grant execute on function pg_temp.as_user(uuid, text) to public;

-- Tenta gravar uma linha via save_rows_with_rev como o usuário; devolve status ('ok','denied','conflict') ou 'error:...'.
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

-- helper de asserção
create or replace function pg_temp.chk(p_nome text, p_got text, p_exp text) returns void language plpgsql as $$
begin
  insert into t_res values (p_nome || ' [esperado ' || p_exp || ', veio ' || p_got || ']', p_got like p_exp || '%');
end $$;
grant execute on function pg_temp.chk(text, text, text) to public;

-- usuários: 1 gestor, 2 clínica A, 3 clínica B, 4 auditoria+confecção (funcoes), 5 IMH, 6 financeiro, 7 consulta, 8 sem profile, 9 clínica sem clínica confiável

-- =========================== pedidos
select pg_temp.chk('pedidos: gestor altera qualquer pedido', pg_temp.tr('1','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":2}}'), 'ok');
select pg_temp.chk('pedidos: clinica A cria pedido da propria clinica', pg_temp.tr('2','pedidos','{"id":"pA-novo","data":{"id":"pA-novo","clinicaId":"clin-A","etapaAtualId":"etapa-solicitacao","etapasAtivasIds":[],"etapasHistorico":[],"concluido":false}}'), 'ok');
select pg_temp.chk('pedidos: clinica A NAO cria pedido da clinica B', pg_temp.tr('2','pedidos','{"id":"pB-forja","data":{"id":"pB-forja","clinicaId":"clin-B","etapaAtualId":"etapa-solicitacao","etapasAtivasIds":[],"etapasHistorico":[],"concluido":false}}'), 'denied');
select pg_temp.chk('pedidos: clinica A altera pedido proprio (qualquer etapa)', pg_temp.tr('2','pedidos','{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":2}}'), 'ok');
select pg_temp.chk('pedidos: clinica A NAO altera pedido da clinica B', pg_temp.tr('2','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":99}}'), 'denied');
select pg_temp.chk('pedidos: clinica A NAO muda a clinica dona do proprio pedido', pg_temp.tr('2','pedidos','{"id":"pA2","data":{"id":"pA2","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_financas","etapasAtivasIds":["etapa-div_mat_financas"],"etapasHistorico":[],"concluido":false,"v":1}}'), 'denied');
select pg_temp.chk('pedidos: clinica B NAO altera pedido da clinica A', pg_temp.tr('3','pedidos','{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":77}}'), 'denied');
select pg_temp.chk('pedidos: clinica B altera pedido proprio', pg_temp.tr('3','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":3}}'), 'ok');
select pg_temp.chk('pedidos: auditoria altera pedido na etapa Auditoria', pg_temp.tr('4','pedidos','{"id":"pA3","data":{"id":"pA3","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria","etapa-div_mat_confeccao_solemp"],"etapasHistorico":[],"concluido":false,"v":2}}'), 'ok');
select pg_temp.chk('pedidos: auditoria NAO altera pedido na etapa IMH', pg_temp.tr('4','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":55}}'), 'denied');
select pg_temp.chk('pedidos: auditoria NAO cria pedido', pg_temp.tr('4','pedidos','{"id":"pX","data":{"id":"pX","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":[],"etapasHistorico":[],"concluido":false}}'), 'denied');
select pg_temp.chk('pedidos: auditoria NAO troca a clinica do pedido', pg_temp.tr('4','pedidos','{"id":"pA3","data":{"id":"pA3","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":3}}'), 'denied');
select pg_temp.chk('pedidos: perfil extra (funcoes) CONFECCAO age na etapa Confeccao', pg_temp.tr('4','pedidos','{"id":"pC","data":{"id":"pC","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_confeccao_solemp","etapasAtivasIds":["etapa-div_mat_confeccao_solemp"],"etapasHistorico":[],"concluido":false,"v":4}}'), 'ok');
select pg_temp.chk('pedidos: IMH altera pedido na etapa IMH', pg_temp.tr('5','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":4}}'), 'ok');
select pg_temp.chk('pedidos: IMH NAO altera pedido na etapa Auditoria', pg_temp.tr('5','pedidos','{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":88}}'), 'denied');
select pg_temp.chk('pedidos: financeiro altera pedido em Aguardando NE', pg_temp.tr('6','pedidos','{"id":"pA2","data":{"id":"pA2","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_financas","etapasAtivasIds":["etapa-div_mat_financas"],"etapasHistorico":[],"concluido":false,"v":2}}'), 'ok');
select pg_temp.chk('pedidos: financeiro NAO altera pedido na etapa Auditoria', pg_temp.tr('6','pedidos','{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":66}}'), 'denied');
select pg_temp.chk('pedidos: CONSULTA NAO grava', pg_temp.tr('7','pedidos','{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":5}}'), 'denied');
select pg_temp.chk('pedidos: CONSULTA reenviar o mesmo conteudo (no-op) passa', pg_temp.tr('7','pedidos','{"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","etapaAtualId":"etapa-div_mat_contabilidade_imh","etapasAtivasIds":["etapa-div_mat_contabilidade_imh"],"etapasHistorico":[],"concluido":false,"v":4}}'), 'ok');
select pg_temp.chk('pedidos: usuario sem profile e recusado', pg_temp.tr('8','pedidos','{"id":"pA1","data":{"id":"pA1"}}'), 'error');
select pg_temp.chk('pedidos: perfil CLINICA sem clinica confiavel NAO grava', pg_temp.tr('9','pedidos','{"id":"pF","data":{"id":"pF","clinicaId":"clin-A","etapaAtualId":"etapa-solicitacao","etapasAtivasIds":[],"etapasHistorico":[],"concluido":false}}'), 'denied');

-- =========================== pedido_planilha_envio
select pg_temp.chk('planilha_envio: clinica A no pedido proprio', pg_temp.tr('2','pedido_planilha_envio','{"id":"pA1","data":{"a":1}}'), 'ok');
select pg_temp.chk('planilha_envio: clinica A NAO no pedido da B', pg_temp.tr('2','pedido_planilha_envio','{"id":"pB1","data":{"a":1}}'), 'denied');
select pg_temp.chk('planilha_envio: auditoria no pedido da sua etapa', pg_temp.tr('4','pedido_planilha_envio','{"id":"pA3","data":{"a":2}}'), 'ok');
select pg_temp.chk('planilha_envio: IMH NAO no pedido da Auditoria', pg_temp.tr('5','pedido_planilha_envio','{"id":"pA1","data":{"a":9}}'), 'denied');
select pg_temp.chk('planilha_envio: pedido inexistente negado', pg_temp.tr('2','pedido_planilha_envio','{"id":"pZ","data":{"a":1}}'), 'denied');
select pg_temp.chk('planilha_envio: gestor', pg_temp.tr('1','pedido_planilha_envio','{"id":"pB1","data":{"a":3}}'), 'ok');

-- planilha/anexos do envio depois que o pedido ja avancou (setor que ja passou pelo pedido)
select pg_temp.chk('planilha_envio: auditoria grava apos o pedido avancar para IMH', pg_temp.tr('4','pedido_planilha_envio','{"id":"pM","data":{"a":5}}'), 'ok');
select pg_temp.chk('planilha_envio: IMH (etapa atual) grava', pg_temp.tr('5','pedido_planilha_envio','{"id":"pM","data":{"a":6}}'), 'ok');
select pg_temp.chk('planilha_envio: financeiro (nunca passou) NAO grava', pg_temp.tr('6','pedido_planilha_envio','{"id":"pM","data":{"a":7}}'), 'denied');
select pg_temp.chk('anexos: auditoria grava apos o pedido avancar', pg_temp.tr('4','anexos','{"id":"anM","pedido_id":"pM","data":{"id":"anM","pedidoId":"pM"}}'), 'ok');
select pg_temp.chk('pedidos: auditoria NAO altera o pedido ja avancado (so dados acessorios)', pg_temp.tr('4','pedidos','{"id":"pM","data":{"id":"pM","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":9}}'), 'denied');

-- =========================== anexos
select pg_temp.chk('anexos: clinica A em pedido proprio', pg_temp.tr('2','anexos','{"id":"an1","pedido_id":"pA1","data":{"id":"an1","pedidoId":"pA1"}}'), 'ok');
select pg_temp.chk('anexos: clinica A NAO em pedido da B', pg_temp.tr('2','anexos','{"id":"an2","pedido_id":"pB1","data":{"id":"an2","pedidoId":"pB1"}}'), 'denied');
select pg_temp.chk('anexos: auditoria em pedido da sua etapa', pg_temp.tr('4','anexos','{"id":"an3","pedido_id":"pA3","data":{"id":"an3","pedidoId":"pA3"}}'), 'ok');
select pg_temp.chk('anexos: financeiro NAO em pedido da Auditoria', pg_temp.tr('6','anexos','{"id":"an4","pedido_id":"pA1","data":{"id":"an4","pedidoId":"pA1"}}'), 'denied');
select pg_temp.chk('anexos: sem pedido existente negado', pg_temp.tr('2','anexos','{"id":"an5","pedido_id":"pNao","data":{"id":"an5","pedidoId":"pNao"}}'), 'denied');
select pg_temp.chk('anexos: gestor', pg_temp.tr('1','anexos','{"id":"an6","pedido_id":"pB1","data":{"id":"an6","pedidoId":"pB1"}}'), 'ok');

-- =========================== consumo_planilha
select pg_temp.chk('consumo: clinica A na propria clinica', pg_temp.tr('2','consumo_planilha','{"id":"clin-A","data":{"q":1}}'), 'ok');
select pg_temp.chk('consumo: clinica A NAO na clinica B', pg_temp.tr('2','consumo_planilha','{"id":"clin-B","data":{"q":1}}'), 'denied');
select pg_temp.chk('consumo: clinica B (email_access) na propria', pg_temp.tr('3','consumo_planilha','{"id":"clin-B","data":{"q":1}}'), 'ok');
select pg_temp.chk('consumo: auditoria NAO grava', pg_temp.tr('4','consumo_planilha','{"id":"clin-A","data":{"q":2}}'), 'denied');
select pg_temp.chk('consumo: gestor', pg_temp.tr('1','consumo_planilha','{"id":"clin-A","data":{"q":3}}'), 'ok');

-- =========================== workflow_etapas e cadastros: só gestor
select pg_temp.chk('workflow_etapas: gestor', pg_temp.tr('1','workflow_etapas','{"id":"etapa-nova","data":{"id":"etapa-nova","chave":"X","perfilResponsavel":"AUDITORIA"}}'), 'ok');
select pg_temp.chk('workflow_etapas: clinica NAO', pg_temp.tr('2','workflow_etapas','{"id":"etapa-x","data":{"id":"etapa-x","chave":"X","perfilResponsavel":"CLINICA"}}'), 'denied');
select pg_temp.chk('workflow_etapas: auditoria NAO altera etapa existente', pg_temp.tr('4','workflow_etapas','{"id":"etapa-div_mat_auditoria","data":{"id":"etapa-div_mat_auditoria","chave":"DIV_MAT_AUDITORIA","perfilResponsavel":"AUDITORIA","prazoDias":99}}'), 'denied');
select pg_temp.chk('usuarios: gestor', pg_temp.tr('1','usuarios','{"id":"u-novo","data":{"id":"u-novo"}}'), 'ok');
select pg_temp.chk('usuarios: clinica NAO forja clinicaId no proprio cadastro', pg_temp.tr('2','usuarios','{"id":"u-ca","data":{"id":"u-ca","email":"ca@r.invalid","perfil":"CLINICA","perfis":["CLINICA"],"clinicaId":"clin-B"}}'), 'denied');
select pg_temp.chk('usuarios: setor NAO grava', pg_temp.tr('5','usuarios','{"id":"u-imh","data":{"id":"u-imh","perfis":["GESTOR"]}}'), 'denied');
select pg_temp.chk('clinicas: gestor', pg_temp.tr('1','clinicas','{"id":"clin-C","data":{"id":"clin-C"}}'), 'ok');
select pg_temp.chk('clinicas: clinica NAO', pg_temp.tr('2','clinicas','{"id":"clin-D","data":{"id":"clin-D"}}'), 'denied');
select pg_temp.chk('empresas: setor NAO', pg_temp.tr('4','empresas','{"id":"e1","data":{"id":"e1"}}'), 'denied');
select pg_temp.chk('materiais: clinica NAO', pg_temp.tr('2','materiais','{"id":"m1","data":{"id":"m1"}}'), 'denied');

-- =========================== reversoes
select pg_temp.chk('reversoes: clinica NAO insere direto (passo 9: so via RPC de fluxo)', pg_temp.tr('2','reversoes','{"id":"rev1","data":{"id":"rev1","pedidoId":"pA1","status":"PENDENTE"}}'), 'denied');
select pg_temp.chk('reversoes: setor NAO insere', pg_temp.tr('4','reversoes','{"id":"rev2","data":{"id":"rev2","pedidoId":"pA1","status":"PENDENTE"}}'), 'denied');
select pg_temp.chk('reversoes: clinica NAO altera/responde existente', pg_temp.tr('2','reversoes','{"id":"rev0","data":{"id":"rev0","pedidoId":"pA1","status":"RESPONDIDO"}}'), 'denied');
select pg_temp.chk('reversoes: gestor responde', pg_temp.tr('1','reversoes','{"id":"rev0","data":{"id":"rev0","pedidoId":"pA1","status":"RESPONDIDO"}}'), 'ok');

-- =========================== tabelas de escrita cruzada
select pg_temp.chk('notificacoes: clinica', pg_temp.tr('2','notificacoes','{"id":"n1","data":{"id":"n1"}}'), 'ok');
select pg_temp.chk('notificacoes: setor (auditoria)', pg_temp.tr('4','notificacoes','{"id":"n2","data":{"id":"n2"}}'), 'ok');
select pg_temp.chk('notificacoes: CONSULTA NAO', pg_temp.tr('7','notificacoes','{"id":"n3","data":{"id":"n3"}}'), 'denied');
select pg_temp.chk('pedido_historico: setor (IMH)', pg_temp.tr('5','pedido_historico','{"id":"h1","data":{"id":"h1"}}'), 'ok');
select pg_temp.chk('pedido_historico: CONSULTA NAO', pg_temp.tr('7','pedido_historico','{"id":"h2","data":{"id":"h2"}}'), 'denied');
select pg_temp.chk('chat_mensagens: clinica', pg_temp.tr('3','chat_mensagens','{"id":"c1","data":{"id":"c1"}}'), 'ok');
select pg_temp.chk('chat_mensagens: CONSULTA NAO', pg_temp.tr('7','chat_mensagens','{"id":"c2","data":{"id":"c2"}}'), 'denied');
select pg_temp.chk('auditoria: financeiro', pg_temp.tr('6','auditoria','{"id":"au1","data":{"id":"au1"}}'), 'ok');
select pg_temp.chk('auditoria: CONSULTA NAO', pg_temp.tr('7','auditoria','{"id":"au2","data":{"id":"au2"}}'), 'denied');
select pg_temp.chk('solemp: auditoria(confeccao)', pg_temp.tr('4','solemp','{"id":"s1","data":{"id":"s1"}}'), 'ok');
select pg_temp.chk('solemp: CONSULTA NAO', pg_temp.tr('7','solemp','{"id":"s2","data":{"id":"s2"}}'), 'denied');
select pg_temp.chk('notas_fiscais: financeiro', pg_temp.tr('6','notas_fiscais','{"id":"nf1","data":{"id":"nf1"}}'), 'ok');
select pg_temp.chk('notas_fiscais: CONSULTA NAO', pg_temp.tr('7','notas_fiscais','{"id":"nf2","data":{"id":"nf2"}}'), 'denied');
select pg_temp.chk('processos_arquivados: clinica', pg_temp.tr('2','processos_arquivados','{"id":"pa1","data":{"id":"pa1"}}'), 'ok');
select pg_temp.chk('processos_arquivados: CONSULTA NAO', pg_temp.tr('7','processos_arquivados','{"id":"pa2","data":{"id":"pa2"}}'), 'denied');
select pg_temp.chk('medicamentos_precos: clinica (portal)', pg_temp.tr('2','medicamentos_precos','{"id":"mp1","data":{"id":"mp1"}}'), 'ok');
select pg_temp.chk('medicamentos_precos: setor NAO', pg_temp.tr('4','medicamentos_precos','{"id":"mp2","data":{"id":"mp2"}}'), 'denied');

-- =========================== RPCs antigas (o trigger cobre todas): negação = erro
do $$
declare
  t constant uuid := 'b0000000-0000-0000-0000-000000000001';
  v_ok boolean; v_den boolean; v_den2 boolean; v_den3 boolean; v_den4 boolean; v_ok2 boolean; v_den5 boolean; v_ok3 boolean; v_den6 boolean; v_ok4 boolean;
begin
  -- sync_pedidos_from_appdata
  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000002','ca@r.invalid');
  set local role authenticated;
  v_ok := false;
  begin
    perform public.sync_pedidos_from_appdata(t,'[{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":9}]'::jsonb,'{}'::jsonb);
    v_ok := true;
  exception when others then v_ok := false; end;
  reset role;
  insert into t_res values ('sync_pedidos (RPC antiga): clinica A grava pedido proprio', v_ok);

  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000003','cb@r.invalid');
  set local role authenticated;
  v_den := false;
  begin
    perform public.sync_pedidos_from_appdata(t,'[{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":1000}]'::jsonb,'{}'::jsonb);
  exception when insufficient_privilege then v_den := true; when others then v_den := false; end;
  reset role;
  insert into t_res values ('sync_pedidos (RPC antiga): clinica B negada no pedido da A (42501)', v_den);

  -- sync_domain_rows_from_appdata
  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000002','ca@r.invalid');
  set local role authenticated;
  v_den2 := false;
  begin
    perform public.sync_domain_rows_from_appdata(t,'workflow_etapas','[{"id":"etapa-div_mat_auditoria","data":{"id":"etapa-div_mat_auditoria","perfilResponsavel":"CLINICA"}}]'::jsonb);
  exception when insufficient_privilege then v_den2 := true; when others then v_den2 := false; end;
  v_ok2 := false;
  begin
    perform public.sync_domain_rows_from_appdata(t,'notificacoes','[{"id":"n-legacy","data":{"id":"n-legacy"}}]'::jsonb);
    v_ok2 := true;
  exception when others then v_ok2 := false; end;
  reset role;
  insert into t_res values ('sync_domain (RPC antiga): clinica NAO muda workflow_etapas', v_den2);
  insert into t_res values ('sync_domain (RPC antiga): clinica grava notificacoes', v_ok2);

  -- planilhas_livres: save / delete
  set local role authenticated;
  v_ok3 := false;
  begin
    perform * from public.save_planilha_livre_for_clinica(t,'clin-A','{"x":1}'::jsonb,0);
    v_ok3 := true;
  exception when others then v_ok3 := false; end;
  v_den3 := false;
  begin
    perform * from public.save_planilha_livre_for_clinica(t,'clin-B','{"x":1}'::jsonb,0);
  exception when insufficient_privilege then v_den3 := true; when others then v_den3 := false; end;
  v_den4 := false;
  begin
    perform public.delete_planilha_livre_for_clinica(t,'clin-B');
  exception when insufficient_privilege then v_den4 := true; when others then v_den4 := false; end;
  reset role;
  insert into t_res values ('planilhas_livres: clinica A grava a propria', v_ok3);
  insert into t_res values ('planilhas_livres: clinica A negada na clinica B (grava)', v_den3);
  insert into t_res values ('planilhas_livres: clinica A negada ao excluir a da B', v_den4);

  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000004','aud@r.invalid');
  set local role authenticated;
  v_den5 := false;
  begin
    perform * from public.save_planilha_livre_for_clinica(t,'clin-A','{"x":2}'::jsonb,1);
  exception when insufficient_privilege then v_den5 := true; when others then v_den5 := false; end;
  v_den6 := false;
  begin
    perform public.delete_planilha_livre_for_clinica(t,'clin-A');
  exception when insufficient_privilege then v_den6 := true; when others then v_den6 := false; end;
  reset role;
  insert into t_res values ('planilhas_livres: setor negado ao gravar', v_den5);
  insert into t_res values ('planilhas_livres: setor negado ao excluir', v_den6);

  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000002','ca@r.invalid');
  set local role authenticated;
  v_ok4 := false;
  begin
    perform public.delete_planilha_livre_for_clinica(t,'clin-A');
    v_ok4 := true;
  exception when others then v_ok4 := false; end;
  reset role;
  insert into t_res values ('planilhas_livres: clinica A exclui a propria', v_ok4 and not exists (select 1 from public.planilhas_livres where tenant_id = t and clinica_id='clin-A'));

  -- sync_consumo_planilha_from_appdata
  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000002','ca@r.invalid');
  set local role authenticated;
  v_den := false;
  begin
    perform public.sync_consumo_planilha_from_appdata(t,'[{"clinica_id":"clin-B","data":{"q":5}}]'::jsonb);
  exception when insufficient_privilege then v_den := true; when others then v_den := false; end;
  reset role;
  insert into t_res values ('sync_consumo (RPC antiga): clinica A negada na clinica B', v_den);
end $$;

-- =========================== lote misto: uma linha negada não derruba as outras
do $$
declare v_ok int; v_den int;
begin
  perform pg_temp.as_user('a0000000-0000-0000-0000-000000000002','ca@r.invalid');
  set local role authenticated;
  select count(*) filter (where status='ok'), count(*) filter (where status='denied') into v_ok, v_den
  from public.save_rows_with_rev('b0000000-0000-0000-0000-000000000001','pedidos',
    '[{"id":"pA1","data":{"id":"pA1","clinicaId":"clin-A","etapaAtualId":"etapa-div_mat_auditoria","etapasAtivasIds":["etapa-div_mat_auditoria"],"etapasHistorico":[],"concluido":false,"v":50}},
      {"id":"pB1","data":{"id":"pB1","clinicaId":"clin-B","v":50}}]'::jsonb);
  reset role;
  insert into t_res values ('lote misto: 1 ok + 1 denied', v_ok = 1 and v_den = 1);
  insert into t_res values ('lote misto: linha ok foi gravada, a negada nao', (select (data->>'v')::int from public.pedidos where tenant_id='b0000000-0000-0000-0000-000000000001' and id='pA1') = 50
    and (select (data->>'v')::int from public.pedidos where tenant_id='b0000000-0000-0000-0000-000000000001' and id='pB1') <> 50);
end $$;

-- =========================== catálogo
insert into t_res
select 'trigger enforce_row_write_rules em ' || t, exists (
  select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'enforce_row_write_rules' and not g.tgisinternal)
from unnest(array['pedidos','pedido_planilha_envio','consumo_planilha','app_kv','anexos','pedido_historico','chat_mensagens',
  'reversoes','notificacoes','processos_arquivados','clinicas','empresas','materiais','usuarios','workflow_etapas','solemp',
  'notas_fiscais','auditoria','medicamentos_precos','planilhas_livres']) as t;
insert into t_res values ('helpers sem EXECUTE para authenticated/anon', not (
  has_function_privilege('authenticated','public.row_write_allowed(uuid,text,text,jsonb,jsonb)','EXECUTE')
  or has_function_privilege('anon','public.row_write_allowed(uuid,text,text,jsonb,jsonb)','EXECUTE')
  or has_function_privilege('authenticated','public.app_caller_ctx(uuid)','EXECUTE')
  or has_function_privilege('anon','public.app_caller_ctx(uuid)','EXECUTE')
  or has_function_privilege('authenticated','public.pedido_write_allowed(uuid,text[],text,jsonb,jsonb,boolean)','EXECUTE')));
insert into t_res values ('serviço (sem auth.uid) grava sem restrição de perfil', (
  select count(*) from public.pedidos where tenant_id='b0000000-0000-0000-0000-000000000001') >= 4);

select case when ok then 'PASS: ' else 'FAIL: ' end || nome as resultado from t_res order by ok, nome;
select 'RESUMO: ' || count(*) filter (where not ok) || ' falhas de ' || count(*) as resumo from t_res;

rollback;
