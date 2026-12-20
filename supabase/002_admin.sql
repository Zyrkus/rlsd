-- Nur nötig, wenn 001_init.sql bereits VOR dem Admin-Update ausgeführt wurde.
-- Ergänzt eigene Button-Beschriftungen und die Statistik-Views fürs Admin-Backend.

alter table link_destinations add column if not exists label text;

create or replace view link_totals_30d
with (security_invoker = true) as
select l.id as link_id,
  (select count(*) from visits v where v.link_id = l.id and v.ts > now() - interval '30 days') as visits,
  (select count(*) from clicks c where c.link_id = l.id and c.ts > now() - interval '30 days') as clicks,
  (select count(*) from clicks c where c.link_id = l.id and c.service = 'spotify' and c.ts > now() - interval '30 days') as spotify_clicks
from links l;

create or replace view link_clicks_by_service_30d
with (security_invoker = true) as
select link_id, service, count(*) as clicks
from clicks where ts > now() - interval '30 days'
group by link_id, service;
