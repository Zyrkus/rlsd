-- 006: Nutzerkonten für die Nutzerverwaltung (Anmeldung per E-Mail-Code, Rollen pro Workspace).
-- Mehrfach ausführbar. Im Supabase-SQL-Editor des Projekts "rlsd" ausführen.
-- Voraussetzung: 003 (Tabelle members) ist schon eingespielt.

create table if not exists app_users (
  id uuid primary key,                       -- gleich der Nutzer-ID in Supabase Auth
  email text not null,                       -- immer kleingeschrieben
  name text,
  disabled boolean not null default false,   -- gesperrt = sofort kein Zugriff mehr
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists app_users_email_idx on app_users (email);

alter table app_users enable row level security;   -- Zugriff nur über den Server (service_role)

alter table members add column if not exists created_at timestamptz not null default now();
create index if not exists members_user_idx on members (user_id);
