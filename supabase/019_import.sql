-- 019: Übernommene Statistiken aus einem früheren Smartlink-Tool
-- Eigene Tabelle, damit importierte Summen nie mit selbst gemessenen Besuchen und Klicks vermischt werden.
-- day = 1970-01-01 bedeutet „ohne Datum“ (Summe aus der Datei), service = '' bedeutet „gesamt“. Mehrfach ausführbar.
create table if not exists imported_stats (
  link_id     uuid not null references links(id) on delete cascade,
  day         date not null default '1970-01-01',
  service     text not null default '',
  visits      integer check (visits >= 0),
  clicks      integer check (clicks >= 0),
  imported_at timestamptz not null default now(),
  primary key (link_id, day, service)
);
alter table imported_stats enable row level security;
