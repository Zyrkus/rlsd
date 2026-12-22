-- 018: Werbung (vorerst nur Superadmin). Meta-Werbekonto je Workspace, angelegte Kampagnen, Budgetregeln und Protokoll.
-- Nur neue Tabellen und ein stündlicher Aufruf für die Budgetregeln. Mehrfach ausführbar.
create table if not exists ad_accounts (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  ad_account_id text not null,
  page_id text not null,
  instagram_id text,
  token_enc text not null,
  currency text not null default 'EUR',
  dsa_name text not null,
  max_cost_per_fan numeric(10,2) not null default 1.00,
  min_spend numeric(10,2) not null default 10.00,
  max_total numeric(10,2) not null default 100.00,
  auto_pause boolean not null default false,
  checked_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  link_id uuid references links(id) on delete set null,
  name text not null,
  utm text not null,
  meta_campaign_id text not null,
  daily_budget numeric(10,2) not null,
  countries text not null,
  status text not null default 'PAUSED',
  spend numeric(10,2) not null default 0,
  fans int not null default 0,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists ad_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  campaign_id uuid references ad_campaigns(id) on delete cascade,
  action text not null,
  detail text,
  ts timestamptz not null default now()
);
create index if not exists ad_campaigns_ws_idx on ad_campaigns (workspace_id, created_at desc);
create index if not exists ad_log_ws_idx on ad_log (workspace_id, ts desc);
alter table ad_accounts enable row level security;
alter table ad_campaigns enable row level security;
alter table ad_log enable row level security;

-- Stündlich die Budgetregeln prüfen. Der Endpunkt tut nur etwas für Workspaces mit eingeschaltetem Pausieren.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.schedule('rlsd-ads-tick', '17 * * * *', $$select net.http_post(url := 'https://rlsd.me/api/ads-tick', body := '{}'::jsonb)$$);
