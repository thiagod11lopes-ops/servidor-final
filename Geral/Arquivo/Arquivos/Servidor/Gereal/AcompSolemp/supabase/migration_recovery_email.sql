-- AcompOPMS — remove recuperação via Gmail (rode no SQL Editor se o projeto já existe)
-- Contas Auth usam identidade sintética *@hnmd.local (sem e-mail institucional).

drop function if exists public.lookup_auth_email_by_marinha(text);

-- Coluna legado (opcional). Pode manter; o app não usa mais.
-- alter table public.profiles drop column if exists recovery_email;
