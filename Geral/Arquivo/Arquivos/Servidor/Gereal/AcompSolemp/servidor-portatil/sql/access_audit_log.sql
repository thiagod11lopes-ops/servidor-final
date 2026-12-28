-- Auditoria de acessos HNMD (Port. 163 / AcompOPMS) — append-only
CREATE TABLE IF NOT EXISTS public.access_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL,
  codigo text NOT NULL DEFAULT '',
  setor_nome text NOT NULL DEFAULT '',
  pessoa_nome text NOT NULL DEFAULT '',
  auth_email text NOT NULL DEFAULT '',
  user_id uuid NULL,
  success boolean NOT NULL DEFAULT true,
  detail text NOT NULL DEFAULT '',
  client_ip text NULL,
  user_agent text NULL,
  CONSTRAINT access_audit_log_event_chk CHECK (
    event = ANY (ARRAY[
      'login_ok',
      'login_fail',
      'logout',
      'password_change',
      'user_register',
      'user_remove'
    ])
  )
);

-- Migração: inclui user_remove em bases já criadas
ALTER TABLE public.access_audit_log DROP CONSTRAINT IF EXISTS access_audit_log_event_chk;
ALTER TABLE public.access_audit_log ADD CONSTRAINT access_audit_log_event_chk CHECK (
  event = ANY (ARRAY[
    'login_ok',
    'login_fail',
    'logout',
    'password_change',
    'user_register',
    'user_remove'
  ])
);

CREATE INDEX IF NOT EXISTS access_audit_log_occurred_at_idx
  ON public.access_audit_log (occurred_at DESC);

CREATE INDEX IF NOT EXISTS access_audit_log_codigo_occurred_idx
  ON public.access_audit_log (codigo, occurred_at DESC);

CREATE INDEX IF NOT EXISTS access_audit_log_event_occurred_idx
  ON public.access_audit_log (event, occurred_at DESC);

ALTER TABLE public.access_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS access_audit_insert_anon ON public.access_audit_log;
DROP POLICY IF EXISTS access_audit_insert_authenticated ON public.access_audit_log;
CREATE POLICY access_audit_insert_authenticated
  ON public.access_audit_log
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS access_audit_select_authenticated ON public.access_audit_log;
-- Leitura pela app autenticada (Dashboard usa SQL/service_role).
CREATE POLICY access_audit_select_authenticated
  ON public.access_audit_log
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE INSERT ON public.access_audit_log FROM anon;
GRANT INSERT ON public.access_audit_log TO authenticated;
GRANT SELECT ON public.access_audit_log TO authenticated;
GRANT ALL ON public.access_audit_log TO service_role, postgres;

NOTIFY pgrst, 'reload schema';
