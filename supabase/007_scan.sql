-- 007: Automatischer Link-Scan
-- 1) Cache: gefundene Streaming-Links je UPC (spart Anfragen)
-- 2) Scan-Status je Link für das Nachziehen per Zeitplan (Worker in /worker)
-- Mehrfach ausführbar.

create table if not exists release_cache (
  upc        text primary key,
  services   jsonb not null default '{}'::jsonb,   -- { "apple_music": "https://…", … }
  updated_at timestamptz not null default now()
);
alter table release_cache enable row level security;  -- ohne Policy: nur der service_role-Key darf zugreifen

alter table links add column if not exists scan_missing text[] not null default '{}';  -- Dienste, die beim letzten Scan fehlten
alter table links add column if not exists last_scan_at timestamptz;
alter table links add column if not exists scan_attempts int not null default 0;
alter table links add column if not exists scan_found jsonb not null default '[]'::jsonb; -- zuletzt neu gefunden: [{service, at}]
create index if not exists links_rescan_idx on links (rescan_at) where rescan_at is not null;
