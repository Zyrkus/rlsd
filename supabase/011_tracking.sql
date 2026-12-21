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
