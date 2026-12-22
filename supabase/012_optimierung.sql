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
