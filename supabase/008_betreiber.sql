-- 008: Betreiber (Superadmin) als Rolle in der Datenbank.
-- Mehrfach ausführbar. Die Adressen im Secret OPERATOR_EMAILS bleiben immer Betreiber (Notzugang).
alter table app_users add column if not exists is_operator boolean not null default false;
