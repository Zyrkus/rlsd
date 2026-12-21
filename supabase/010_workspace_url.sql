-- 010: Workspace-URL (Kurzname) änderbar. Alte URLs leiten dauerhaft auf die neue weiter.
-- Mehrfach ausführbar.
create table if not exists workspace_slug_aliases (
  slug         text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists workspace_slug_aliases_ws_idx on workspace_slug_aliases (workspace_id);
alter table workspace_slug_aliases enable row level security;   -- Zugriff nur über den Server (service_role)
