-- 017: Label-Konten. Ein Konto fasst die Workspaces eines Labels zusammen, hat ein Artist-Limit und eigene
-- Verwalter. Nur neue Tabellen und eine neue Spalte. Mehrfach ausführbar.
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  workspace_limit int not null default 10 check (workspace_limit between 0 and 1000),
  created_at timestamptz not null default now()
);
create table if not exists account_members (
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid not null references app_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
alter table workspaces add column if not exists account_id uuid references accounts(id) on delete set null;
create index if not exists workspaces_account_idx on workspaces (account_id);
create index if not exists account_members_user_idx on account_members (user_id);
alter table accounts enable row level security;
alter table account_members enable row level security;
