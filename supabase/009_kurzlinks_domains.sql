-- 009: Kurz-URLs (links.short_code) und eigene Domains pro Workspace.
-- Mehrfach ausführbar.

-- Kurzcode: 6 Zeichen, nur Kleinbuchstaben/Ziffern ohne leicht verwechselbare (kein i, l, o, 0, 1)
create or replace function gen_short_code() returns text language plpgsql as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from links where short_code = code);
  end loop;
  return code;
end $$;

alter table links add column if not exists short_code text;
update links set short_code = gen_short_code() where short_code is null;
alter table links alter column short_code set default gen_short_code();
alter table links alter column short_code set not null;
do $$ begin
  alter table links add constraint links_short_code_format check (short_code ~ '^[a-z0-9][a-z0-9-]{1,39}$');
exception when duplicate_object then null; end $$;
create unique index if not exists links_short_code_idx on links (short_code);

-- Alte Kurzcodes bleiben nach einer Änderung gültig (gedruckte QR-Codes laufen nie ins Leere)
create table if not exists link_short_aliases (
  code     text primary key check (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  link_id  uuid not null references links(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table link_short_aliases enable row level security;

-- Eigene Domains: ein Host gehört genau einem Workspace
create table if not exists workspace_domains (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  host         text not null unique check (host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  status       text not null default 'pending' check (status in ('pending','dns_ok','active')),
  checked_at   timestamptz,
  activated_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists workspace_domains_ws_idx on workspace_domains (workspace_id);
alter table workspace_domains enable row level security;   -- Zugriff nur über den Server (service_role)
