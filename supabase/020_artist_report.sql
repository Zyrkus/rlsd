-- 020: Artist-Report. Je Workspace und Artist ein geheimer Link, den das Label an den Artist weiterleitet.
-- artist = '' bedeutet „alle Links des Workspace“. Löschen der Zeile schaltet den Link ab. Mehrfach ausführbar.
create table if not exists report_links (
  token        text primary key check (token ~ '^[a-z0-9]{24}$'),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  artist       text not null default '',
  created_at   timestamptz not null default now(),
  unique (workspace_id, artist)
);
alter table report_links enable row level security;   -- Zugriff nur über den Server (service_role)
