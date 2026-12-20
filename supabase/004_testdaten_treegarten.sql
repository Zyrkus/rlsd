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
