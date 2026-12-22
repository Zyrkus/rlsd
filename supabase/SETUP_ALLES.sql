-- RLSD: komplette Einrichtung in einem Schritt (001 + 003 + 005 + Testdaten Treegarten 004).
-- In Supabase: SQL Editor -> New query -> alles einfügen -> Run.

-- ===== 001_init.sql =====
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

-- ===== 003_features.sql =====
-- 003: Datenmodell für den erweiterten Funktionsumfang.
-- Sofort genutzt: Tags, Fallback-URL, Social Cards, Einstellungen, Designs (theme).
-- Vorbereitet (Tabellen stehen, Oberfläche folgt): Shows, Kanäle, Dienst-Standards pro Workspace,
-- bedingte Weiterleitungen, Pixel/Integrationen, Bio-Blöcke, Fans (E-Mail), Pre-Saves, Nutzer & Rollen.
-- Mehrfach ausführbar.

-- ---------- Links: neue Felder ----------
alter table links add column if not exists tags text[] not null default '{}';
alter table links add column if not exists fallback_url text check (fallback_url is null or fallback_url ~ '^https://');
alter table links add column if not exists og_title text;
alter table links add column if not exists og_description text;
alter table links add column if not exists og_image text check (og_image is null or og_image ~ '^https://');
alter table links add column if not exists settings jsonb not null default '{}'::jsonb;  -- z. B. {"redirect_returning": true}
alter table links add column if not exists release_at timestamptz;                       -- Pre-Release mit Uhrzeit
alter table links add column if not exists release_source text;                          -- URL/UPC, die zum Release gescannt wird
alter table links add column if not exists rescan_at timestamptz;                        -- geplanter Neu-Scan
create index if not exists links_tags_idx on links using gin (tags);

-- Link-Typen erweitern (Reward, Content)
alter table links drop constraint if exists links_type_check;
alter table links add constraint links_type_check
  check (type in ('release','prerelease','playlist','bio','podcast','tour','content','reward'));

-- ---------- Shows (Tour-Links) ----------
create table if not exists link_shows (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  starts_on date not null,
  title text not null,            -- meist die Stadt
  venue text,
  ticket_url text check (ticket_url is null or ticket_url ~ '^https://'),
  action_text text,               -- z. B. "Tickets kaufen", bei vergangenen "Info"
  visible boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists link_shows_link_idx on link_shows (link_id, starts_on);

-- ---------- Kanäle (Paid/Owned) für Kanal-Links wie /song10 ----------
create table if not exists channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{2}$'),    -- wird an den Slug gehängt
  name text not null,
  kind text not null default 'paid' check (kind in ('paid','owned')),
  position int not null default 0,
  unique (workspace_id, code)
);
alter table visits add column if not exists channel_code text;
alter table clicks add column if not exists channel_code text;

-- ---------- Standard-Dienste pro Workspace (Reihenfolge, Button-Text, pro Land) ----------
create table if not exists workspace_services (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  service text not null,
  country text not null default '',                 -- '' = Standard
  position int not null default 0,
  action_text text,
  enabled boolean not null default true,
  primary key (workspace_id, service, country)
);

-- ---------- Bedingte Weiterleitungen ----------
create table if not exists link_conditions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  position int not null default 0,
  match jsonb not null default '{}'::jsonb,   -- {"country":["AT"],"channel":["10"],"device":["mobile"],"os":["android"]}
  target_service text,                        -- entweder ein Dienst des Links …
  target_url text check (target_url is null or target_url ~ '^https://'),  -- … oder eine URL
  starts_at timestamptz,
  ends_at timestamptz
);

-- ---------- Pixel und Integrationen (pro Workspace, optional pro Link überschreibbar) ----------
create table if not exists integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  link_id uuid references links(id) on delete cascade,     -- null = gilt für alle Links des Workspace
  provider text not null check (provider in ('meta','tiktok','google_analytics','google_ads','snapchat','pinterest','x','reddit')),
  external_id text not null,                                -- Pixel-ID / Mess-ID
  country text not null default '',
  secret_ref text,                                          -- Name des Cloudflare-Secrets für Server-Events (kein Token in der DB)
  created_at timestamptz not null default now()
);

-- ---------- Bio-Seiten: Blöcke ----------
create table if not exists link_blocks (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  position int not null default 0,
  kind text not null check (kind in ('header','release','release_embed','podcast','image','custom_link','merch','video','email_signup','socials','text','heading','shows')),
  data jsonb not null default '{}'::jsonb,
  visible boolean not null default true
);
create index if not exists link_blocks_link_idx on link_blocks (link_id, position);

-- ---------- Fans: E-Mail-Anmeldungen (nur mit ausdrücklicher Einwilligung) ----------
create table if not exists fans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  link_id uuid references links(id) on delete set null,
  email text not null,
  consent_text text not null,          -- genauer Wortlaut der Einwilligung
  confirmed_at timestamptz,            -- Double-Opt-in
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

-- ---------- Pre-Saves (erst nach Freigabe der Dienste nutzbar) ----------
create table if not exists presaves (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  service text not null,
  status text not null default 'pending' check (status in ('pending','delivered','failed','revoked')),
  token_ref text,                      -- verschlüsselt/extern gespeichert, nie im Klartext
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

-- ---------- Nutzer & Rollen (für Abo-Plattform) ----------
create table if not exists members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null,               -- später Supabase Auth
  role text not null default 'editor' check (role in ('owner','admin','editor','viewer')),
  primary key (workspace_id, user_id)
);

-- Workspace-Profil (Artist-Profile der Dienste, Logo)
alter table workspaces add column if not exists image_url text;
alter table workspaces add column if not exists profiles jsonb not null default '{}'::jsonb;  -- {"spotify":"https://…"}

-- RLS auch für neue Tabellen an (Zugriff nur über den Server)
alter table link_shows enable row level security;
alter table channels enable row level security;
alter table workspace_services enable row level security;
alter table link_conditions enable row level security;
alter table integrations enable row level security;
alter table link_blocks enable row level security;
alter table fans enable row level security;
alter table presaves enable row level security;
alter table members enable row level security;

-- Auswertung pro Kanal (letzte 30 Tage)
create or replace view link_channels_30d with (security_invoker = true) as
select v.link_id, v.channel_code,
       count(*)::int as visits,
       coalesce((select count(*) from clicks c
                 where c.link_id = v.link_id and c.channel_code is not distinct from v.channel_code
                   and c.ts > now() - interval '30 days'), 0)::int as clicks
from visits v
where v.ts > now() - interval '30 days'
group by v.link_id, v.channel_code;

-- ===== 005_rechtliches.sql =====
-- Rechtliche Angaben pro Workspace (optional). Erscheinen im Seitenfuß der Landingpages.
-- Ohne Angaben verlinken die Seiten auf Impressum und Datenschutz von RLSD.
alter table workspaces add column if not exists legal_name text;
alter table workspaces add column if not exists imprint_url text;
alter table workspaces add column if not exists privacy_url text;
alter table workspaces drop constraint if exists workspaces_legal_urls_https;
alter table workspaces add constraint workspaces_legal_urls_https check (
  (imprint_url is null or imprint_url ~ '^https://') and (privacy_url is null or privacy_url ~ '^https://')
);

-- Für Kunden ohne eigene Website: Impressum direkt in RLSD anlegen (wird unter /{workspace}/impressum angezeigt,
-- dazu eine passende Datenschutzerklärung unter /{workspace}/datenschutz).
alter table workspaces add column if not exists imprint jsonb;

-- Tarif je Workspace (bis Konten/Abos kommen). Steuert z. B. den Daten-Export (nur Label Pro und Enterprise).
alter table workspaces add column if not exists plan text not null default 'label_pro';

-- ===== 004_testdaten_treegarten.sql =====
-- 004: OPTIONALE TESTDATEN – Treegarten als erster Test-Workspace in RLSD (mehrfach ausführbar).
-- Treegarten ist nur ein Kunde/Workspace im Tool, nicht der Betreiber.
-- Legt Standard-Kanäle und eine Bio-Seite /treegarten/links an.
-- Die Releases kommen über den Sammel-Import im Admin (Liste: scripts/treegarten-releases.txt).

insert into workspaces (slug, name) values ('treegarten', 'Treegarten') on conflict (slug) do nothing;

insert into channels (workspace_id, code, name, kind, position)
select w.id, c.code, c.name, c.kind, c.code::int
from workspaces w
cross join (values
  ('01','Instagram','owned'), ('02','TikTok','owned'), ('03','Facebook','owned'), ('04','YouTube','owned'),
  ('05','Newsletter','owned'), ('06','Website','owned'), ('07','Plakat / Flyer','owned'), ('08','QR / Offline','owned'),
  ('10','Meta Ads','paid'), ('11','TikTok Ads','paid'), ('12','Spotify Ads','paid'), ('13','YouTube Ads','paid')
) as c(code, name, kind)
where w.slug = 'treegarten'
on conflict (workspace_id, code) do nothing;

with ws as (select id from workspaces where slug = 'treegarten'),
bio as (
  insert into links (workspace_id, slug, type, status, title, artist, theme, settings, tags)
  select id, 'links', 'bio', 'published', 'Treegarten', null,
         '{"style":"cards","scheme":"light","accent":"#2F7D5B"}'::jsonb,
         '{"show_releases":true,"description":"Neue Musik aus dem Treegarten."}'::jsonb,
         '{bio}'
  from ws
  on conflict (workspace_id, slug) do nothing
  returning id
)
insert into link_destinations (link_id, service, label, url, position, source)
select bio.id, d.service, d.label, d.url, d.pos, 'manual'
from bio cross join (values
  ('spotify', null, 'https://open.spotify.com/artist/7btXeeLL6ZG62YNvply4Di', 10),
  ('website', null, 'https://www.treegarten.com', 20)
) as d(service, label, url, pos);


-- ===== 009_kurzlinks_domains.sql =====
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

-- ===== 010_workspace_url.sql =====
create table if not exists workspace_slug_aliases (
  slug         text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists workspace_slug_aliases_ws_idx on workspace_slug_aliases (workspace_id);
alter table workspace_slug_aliases enable row level security;   -- Zugriff nur über den Server (service_role)

-- ===== 011_tracking.sql =====
-- 011: Tracking-Ausbau
--   * Eindeutige Besucher: täglich wechselnder anonymer Code (kein Cookie, keine IP gespeichert)
--   * Quellen-Erkennung (Instagram, Meta Ads, TikTok …) für Besuche und Klicks
--   * Kanal-Kürzel aus Buchstaben (ig, fb, meta …) zusätzlich zu den zweistelligen Nummern
--   * Pixel und Server-Ereignisse (Meta, TikTok) je Workspace; Zugriffstoken verschlüsselt gespeichert
--   * Auswertung als eine Datenbankfunktion (Besucher, Quellen, Kampagnen, Länder, Geräte, Server-Ereignisse)
--   * Täglicher Aufräumjob (pg_cron, kostenlos): Kennungen nach 90 Tagen entfernen
-- Mehrfach ausführbar.

alter table visits add column if not exists visitor text;
alter table visits add column if not exists source text;
alter table clicks add column if not exists visitor text;
alter table clicks add column if not exists source text;
alter table clicks add column if not exists utm_source text;
alter table clicks add column if not exists utm_medium text;
alter table clicks add column if not exists capi_detail text;

-- Kanal-Codes: zwei Ziffern (alt) oder 2–12 Kleinbuchstaben/Ziffern (z. B. ig, meta, plakat1)
alter table channels drop constraint if exists channels_code_check;
alter table channels add constraint channels_code_check check (code ~ '^[a-z0-9]{2,12}$');

-- Integrationen je Workspace: Pixel-ID, verschlüsseltes Token, Test-Code, Optionen
alter table integrations add column if not exists secret_enc text;
alter table integrations add column if not exists test_code text;
alter table integrations add column if not exists settings jsonb not null default '{}'::jsonb;
alter table integrations add column if not exists enabled boolean not null default true;
alter table integrations add column if not exists updated_at timestamptz not null default now();
create unique index if not exists integrations_ws_provider_uniq on integrations (workspace_id, provider) where link_id is null and country = '';

-- Auswertung für Dashboard und Link-Statistik in einem Aufruf (Tage in Berliner Zeit)
create or replace function rlsd_breakdown(p_links uuid[], p_since timestamptz, p_until timestamptz default now())
returns jsonb language sql stable as $$
with v as (
  select link_id, (ts at time zone 'Europe/Berlin')::date as day, visitor, coalesce(channel_code, '') as channel_code,
         coalesce(source, 'direct') as source, coalesce(country, '') as country, coalesce(device, '') as device,
         referrer_host, utm_campaign, consent
  from visits where link_id = any(p_links) and ts >= p_since and ts < p_until
), c as (
  select link_id, (ts at time zone 'Europe/Berlin')::date as day, visitor, coalesce(channel_code, '') as channel_code,
         coalesce(source, 'direct') as source, service, coalesce(country, '') as country, coalesce(device, '') as device,
         utm_campaign, consent, capi_status
  from clicks where link_id = any(p_links) and ts >= p_since and ts < p_until
)
select jsonb_build_object(
  'totals', jsonb_build_object(
    'visits', (select count(*) from v),
    'visitors', (select count(distinct (day, visitor)) from v where visitor is not null),
    'clicks', (select count(*) from c),
    'clickers', (select count(distinct (day, visitor)) from c where visitor is not null),
    'spotify_clicks', (select count(*) from c where service = 'spotify'),
    'consent_visits', (select count(*) from v where consent)),
  'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'visits', coalesce(a.visits, 0), 'visitors', coalesce(a.visitors, 0),
                     'clicks', coalesce(b.clicks, 0), 'spotify_clicks', coalesce(b.spotify_clicks, 0)) order by day) from
      (select day, count(*) as visits, count(distinct visitor) as visitors from v group by day) a
      full join (select day, count(*) as clicks, count(*) filter (where service = 'spotify') as spotify_clicks from c group by day) b using (day)), '[]'::jsonb),
  'links', coalesce((select jsonb_agg(jsonb_build_object('link_id', link_id, 'visits', coalesce(a.visits, 0), 'visitors', coalesce(a.visitors, 0),
                     'clicks', coalesce(b.clicks, 0), 'spotify_clicks', coalesce(b.spotify_clicks, 0))) from
      (select link_id, count(*) as visits, count(distinct (day, visitor)) filter (where visitor is not null) as visitors from v group by link_id) a
      full join (select link_id, count(*) as clicks, count(*) filter (where service = 'spotify') as spotify_clicks from c group by link_id) b using (link_id)), '[]'::jsonb),
  'sources', coalesce((select jsonb_agg(jsonb_build_object('channel_code', channel_code, 'source', source, 'visits', coalesce(a.visits, 0),
                     'visitors', coalesce(a.visitors, 0), 'clicks', coalesce(b.clicks, 0)) order by coalesce(a.visits, 0) desc) from
      (select channel_code, source, count(*) as visits, count(distinct (day, visitor)) filter (where visitor is not null) as visitors from v group by 1, 2) a
      full join (select channel_code, source, count(*) as clicks from c group by 1, 2) b using (channel_code, source)), '[]'::jsonb),
  'services', coalesce((select jsonb_agg(jsonb_build_object('service', service, 'clicks', n) order by n desc) from
      (select service, count(*) as n from c group by service) x), '[]'::jsonb),
  'campaigns', coalesce((select jsonb_agg(jsonb_build_object('utm_campaign', utm_campaign, 'visits', coalesce(a.visits, 0), 'clicks', coalesce(b.clicks, 0))
                     order by coalesce(a.visits, 0) desc) from
      (select utm_campaign, count(*) as visits from v where utm_campaign is not null group by 1) a
      full join (select utm_campaign, count(*) as clicks from c where utm_campaign is not null group by 1) b using (utm_campaign)), '[]'::jsonb),
  'countries', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'visits', coalesce(a.visits, 0), 'clicks', coalesce(b.clicks, 0))
                     order by coalesce(a.visits, 0) desc) from
      (select country, count(*) as visits from v group by 1) a
      full join (select country, count(*) as clicks from c group by 1) b using (country)), '[]'::jsonb),
  'devices', coalesce((select jsonb_agg(jsonb_build_object('device', device, 'visits', coalesce(a.visits, 0), 'clicks', coalesce(b.clicks, 0))
                     order by coalesce(a.visits, 0) desc) from
      (select device, count(*) as visits from v group by 1) a
      full join (select device, count(*) as clicks from c group by 1) b using (device)), '[]'::jsonb),
  'referrers', coalesce((select jsonb_agg(jsonb_build_object('host', host, 'visits', n) order by n desc) from
      (select referrer_host as host, count(*) as n from v where referrer_host is not null group by 1 order by 2 desc limit 15) x), '[]'::jsonb),
  'server_events', coalesce((select jsonb_agg(jsonb_build_object('status', status, 'n', n) order by n desc) from
      (select coalesce(capi_status, 'unbekannt') as status, count(*) as n from c group by 1) x), '[]'::jsonb)
);
$$;

-- Nur der Server (service_role) darf die Auswertung aufrufen, nicht der öffentliche Schlüssel
revoke all on function rlsd_breakdown(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function rlsd_breakdown(uuid[], timestamptz, timestamptz) to service_role;

-- Datenschutz: Kennungen nach 90 Tagen entfernen (Besucher-Code, Klick-ID, Herkunfts-Website, Ereignis-ID)
create or replace function purge_tracking_details() returns void language sql as $$
  update visits set fbclid = null, referrer_host = null, visitor = null
  where ts < now() - interval '90 days' and (fbclid is not null or referrer_host is not null or visitor is not null);
  update clicks set visitor = null, event_id = null
  where ts < now() - interval '90 days' and (visitor is not null or event_id is not null);
$$;
revoke all on function purge_tracking_details() from public, anon, authenticated;

-- Täglich 03:15 (UTC) ausführen. pg_cron ist in Supabase kostenlos enthalten.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'purge-tracking';
select cron.schedule('purge-tracking', '15 3 * * *', $$select purge_tracking_details()$$);


-- 012: Indizes für Fremdschlüssel und feste search_path-Werte für Funktionen (Supabase-Hinweise vom 21.12.2026)
create index if not exists fans_link_idx on fans (link_id);
create index if not exists integrations_link_idx on integrations (link_id);
create index if not exists link_conditions_link_idx on link_conditions (link_id);
create index if not exists link_short_aliases_link_idx on link_short_aliases (link_id);
create index if not exists presaves_link_idx on presaves (link_id);

alter function touch_updated_at() set search_path = public, pg_temp;
alter function gen_short_code() set search_path = public, pg_temp;
alter function purge_tracking_details() set search_path = public, pg_temp;
alter function rlsd_breakdown(uuid[], timestamptz, timestamptz) set search_path = public, pg_temp;

-- 013: Bio-Baukasten
--   * Klicks auf Bio-Blöcke werden je Block gezählt (clicks.block_id, bei Icon-Leisten zusätzlich die Nummer des Icons)
--   * Auswertung je Block in einer Datenbankfunktion
-- Die Blöcke selbst liegen in link_blocks (seit 003). Mehrfach ausführbar.

alter table clicks add column if not exists block_id uuid;
alter table clicks add column if not exists block_item smallint;
create index if not exists clicks_block_idx on clicks (block_id) where block_id is not null;

create or replace function rlsd_block_clicks(p_link uuid, p_since timestamptz)
returns table (block_id uuid, item int, clicks bigint)
language sql stable
set search_path = public, pg_temp
as $$
  select c.block_id, c.block_item::int, count(*)
  from clicks c
  where c.link_id = p_link and c.block_id is not null and c.ts >= p_since
  group by c.block_id, c.block_item
$$;
revoke all on function rlsd_block_clicks(uuid, timestamptz) from public, anon, authenticated;
grant execute on function rlsd_block_clicks(uuid, timestamptz) to service_role;

-- ===== 014_workspace_logo.sql =====
alter table workspaces add column if not exists logo_url text;

-- ===== 019_import.sql =====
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
