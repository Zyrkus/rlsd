-- 016: Sperre nach falschen Betreiber-Passwörtern. Mehrfach ausführbar.
create table if not exists login_failures (
  id bigint generated always as identity primary key,
  key text not null,
  ts timestamptz not null default now()
);
create index if not exists login_failures_key_idx on login_failures (key, ts);
alter table login_failures enable row level security;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'purge-login-failures';
select cron.schedule('purge-login-failures', '45 3 * * *', $$delete from login_failures where ts < now() - interval '1 day'$$);
