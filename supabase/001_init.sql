-- RLSD Smartlink-Tool: Grundschema
-- In Supabase unter "SQL Editor" komplett einfügen und ausführen.

create extension if not exists pgcrypto;

-- Workspaces: ein Label, Artist oder Playlist-Netzwerk
create table if not exists workspaces (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  name        text not null,
  created_at  timestamptz not null default now()
);

-- Links: eine Landingpage (Release, Pre-Release, Bio, Playlist, Podcast, Tour, Content)
create table if not exists links (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  slug          text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  type          text not null default 'release'
                check (type in ('release','prerelease','bio','playlist','podcast','tour','content')),
  title         text,
  artist        text,
  cover_url     text,
  release_date  date,
  upc           text,
  isrc          text,
  status        text not null default 'draft' check (status in ('draft','published','archived')),
  theme         jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (workspace_id, slug)
);

-- Ziele pro Link: Dienst + URL, optional länderspezifisch
create table if not exists link_destinations (
  id        uuid primary key default gen_random_uuid(),
  link_id   uuid not null references links(id) on delete cascade,
  service   text not null check (service ~ '^[a-z_]{2,30}$'),
  label     text,
  url       text not null check (url ~ '^https://'),
  country   text check (country ~ '^[A-Z]{2}$'),
  position  int,
  source    text not null default 'manual' check (source in ('manual','scan','import')),
  created_at timestamptz not null default now()
);
create unique index if not exists link_destinations_uniq
  on link_destinations (link_id, service, coalesce(country, ''));

-- Besuche der Landingpages (keine IP, kein User-Agent gespeichert)
create table if not exists visits (
  id            bigint generated always as identity primary key,
  link_id       uuid not null references links(id) on delete cascade,
  ts            timestamptz not null default now(),
  country       text,
  device        text,
  referrer_host text,
  utm_source    text,
  utm_medium    text,
  utm_campaign  text,
  utm_content   text,
  fbclid        text,
  consent       boolean not null default false
);
create index if not exists visits_link_ts on visits (link_id, ts);

-- Klicks auf einen Dienst
create table if not exists clicks (
  id            bigint generated always as identity primary key,
  link_id       uuid not null references links(id) on delete cascade,
  ts            timestamptz not null default now(),
  service       text not null,
  country       text,
  device        text,
  utm_campaign  text,
  utm_content   text,
  event_id      text,
  consent       boolean not null default false,
  capi_status   text
);
create index if not exists clicks_link_ts on clicks (link_id, ts);

-- updated_at automatisch pflegen
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists links_touch on links;
create trigger links_touch before update on links for each row execute function touch_updated_at();

-- Sicherheit: Row Level Security an, keine öffentlichen Policies.
-- Zugriff nur über den service_role key aus den Cloudflare Functions und das Supabase-Dashboard.
alter table workspaces        enable row level security;
alter table links             enable row level security;
alter table link_destinations enable row level security;
alter table visits            enable row level security;
alter table clicks            enable row level security;

-- Auswertung: Besuche, Klicks und Klickquote pro Link und Tag
create or replace view link_stats_daily
with (security_invoker = true) as
select
  l.id as link_id,
  w.slug as workspace,
  l.slug,
  d.day,
  coalesce(v.visits, 0) as visits,
  coalesce(c.clicks, 0) as clicks,
  coalesce(c.spotify_clicks, 0) as spotify_clicks,
  case when coalesce(v.visits,0) > 0 then round(100.0 * coalesce(c.clicks,0) / v.visits, 1) end as click_rate_pct
from links l
join workspaces w on w.id = l.workspace_id
cross join lateral (
  select generate_series(date_trunc('day', l.created_at), date_trunc('day', now()), interval '1 day')::date as day
) d
left join (
  select link_id, ts::date as day, count(*) as visits from visits group by 1, 2
) v on v.link_id = l.id and v.day = d.day
left join (
  select link_id, ts::date as day, count(*) as clicks,
         count(*) filter (where service = 'spotify') as spotify_clicks
  from clicks group by 1, 2
) c on c.link_id = l.id and c.day = d.day;

-- Kennzahlen der letzten 30 Tage pro Link (für das Admin-Backend)
create or replace view link_totals_30d
with (security_invoker = true) as
select l.id as link_id,
  (select count(*) from visits v where v.link_id = l.id and v.ts > now() - interval '30 days') as visits,
  (select count(*) from clicks c where c.link_id = l.id and c.ts > now() - interval '30 days') as clicks,
  (select count(*) from clicks c where c.link_id = l.id and c.service = 'spotify' and c.ts > now() - interval '30 days') as spotify_clicks
from links l;

-- Klicks der letzten 30 Tage pro Link und Dienst
create or replace view link_clicks_by_service_30d
with (security_invoker = true) as
select link_id, service, count(*) as clicks
from clicks where ts > now() - interval '30 days'
group by link_id, service;

-- Datenschutz: fbclid und Kampagnendetails nach 90 Tagen entfernen
create or replace function purge_tracking_details() returns void language sql as $$
  update visits set fbclid = null, referrer_host = null
  where ts < now() - interval '90 days' and (fbclid is not null or referrer_host is not null);
$$;

-- Optional: täglich um 03:15 automatisch ausführen (pg_cron unter Database > Extensions aktivieren)
-- select cron.schedule('purge-tracking', '15 3 * * *', $$select purge_tracking_details()$$);

-- Startdaten
-- Keine Startdaten: Workspaces werden im Admin angelegt (Testdaten: 004_testdaten_treegarten.sql).
