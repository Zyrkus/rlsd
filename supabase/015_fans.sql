-- 015: Fan-Mailliste (Double-Opt-in)
--   * Tabelle fans (seit 003) bekommt Status, Token, Herkunft; Block-Art email_signup gibt es schon
--   * E-Mail-Adressen werden klein geschrieben gespeichert, je Workspace nur einmal
--   * Unbestätigte Eintragungen werden nach 14 Tagen gelöscht (pg_cron)
-- Mehrfach ausführbar.

alter table fans add column if not exists status text not null default 'pending';
alter table fans add column if not exists token text not null default encode(gen_random_bytes(16), 'hex');
alter table fans add column if not exists block_id uuid;
alter table fans add column if not exists country text;
alter table fans add column if not exists channel_code text;
alter table fans add column if not exists unsubscribed_at timestamptz;
alter table fans add column if not exists mail_sent_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fans_status_check') then
    alter table fans add constraint fans_status_check check (status in ('pending','confirmed','unsubscribed'));
  end if;
end $$;
create unique index if not exists fans_token_idx on fans (token);
create index if not exists fans_ws_idx on fans (workspace_id, created_at desc);

create or replace function purge_unconfirmed_fans() returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from fans where status = 'pending' and created_at < now() - interval '14 days';
$$;
revoke all on function purge_unconfirmed_fans() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'purge-fans';
select cron.schedule('purge-fans', '30 3 * * *', $$select purge_unconfirmed_fans()$$);
