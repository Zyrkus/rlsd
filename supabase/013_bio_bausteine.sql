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
