-- 019: Zählt anonym, welche Designs genutzt werden (Werbemittel, Kurzvideo, Teilen-Bilder).
-- Bewusst ohne Nutzer, Workspace, Link oder IP. Mehrfach ausführbar.
create table if not exists design_uses (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  design text not null
);
create index if not exists design_uses_at on design_uses (at);
alter table design_uses enable row level security;

create or replace function design_stats(since timestamptz)
returns table (kind text, design text, uses bigint)
language sql stable set search_path = public as $$
  select kind, design, count(*) from design_uses where at >= since group by kind, design
$$;
revoke execute on function design_stats(timestamptz) from public, anon, authenticated;
grant execute on function design_stats(timestamptz) to service_role;
