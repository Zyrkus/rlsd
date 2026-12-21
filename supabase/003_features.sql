-- 003: Datenmodell für den erweiterten Funktionsumfang.
-- Sofort genutzt: Tags, Fallback-URL, Social Cards, Einstellungen, Designs (theme).
-- Vorbereitet (Tabellen stehen, Oberfläche folgt): Shows, Kanäle, Dienst-Standards pro Workspace,
-- bedingte Weiterleitungen, Pixel/Integrationen, Bio-Blöcke, Fans (E-Mail), Pre-Saves, Nutzer & Rollen.
-- Mehrfach ausführbar.

-- ---------- Links: neue Felder ----------
alter table links add column if not exists tags text[] not null default '{}';
alter table links add column if not exists fallback_url text check (fallback_url is null or fallback_url ~ '^https://');
alter table links add column if not exists og_title text;
alter table links add column if not exists og_description text;
alter table links add column if not exists og_image text check (og_image is null or og_image ~ '^https://');
alter table links add column if not exists settings jsonb not null default '{}'::jsonb;  -- z. B. {"redirect_returning": true}
alter table links add column if not exists release_at timestamptz;                       -- Pre-Release mit Uhrzeit
alter table links add column if not exists release_source text;                          -- URL/UPC, die zum Release gescannt wird
alter table links add column if not exists rescan_at timestamptz;                        -- geplanter Neu-Scan
create index if not exists links_tags_idx on links using gin (tags);

-- Link-Typen erweitern (Reward, Content)
alter table links drop constraint if exists links_type_check;
alter table links add constraint links_type_check
  check (type in ('release','prerelease','playlist','bio','podcast','tour','content','reward'));

-- ---------- Shows (Tour-Links) ----------
create table if not exists link_shows (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  starts_on date not null,
  title text not null,            -- meist die Stadt
  venue text,
  ticket_url text check (ticket_url is null or ticket_url ~ '^https://'),
  action_text text,               -- z. B. "Tickets kaufen", bei vergangenen "Info"
  visible boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists link_shows_link_idx on link_shows (link_id, starts_on);

-- ---------- Kanäle (Paid/Owned) für Kanal-Links wie /song10 ----------
create table if not exists channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{2}$'),    -- wird an den Slug gehängt
  name text not null,
  kind text not null default 'paid' check (kind in ('paid','owned')),
  position int not null default 0,
  unique (workspace_id, code)
);
alter table visits add column if not exists channel_code text;
alter table clicks add column if not exists channel_code text;

-- ---------- Standard-Dienste pro Workspace (Reihenfolge, Button-Text, pro Land) ----------
create table if not exists workspace_services (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  service text not null,
  country text not null default '',                 -- '' = Standard
  position int not null default 0,
  action_text text,
  enabled boolean not null default true,
  primary key (workspace_id, service, country)
);

-- ---------- Bedingte Weiterleitungen ----------
create table if not exists link_conditions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  position int not null default 0,
  match jsonb not null default '{}'::jsonb,   -- {"country":["AT"],"channel":["10"],"device":["mobile"],"os":["android"]}
  target_service text,                        -- entweder ein Dienst des Links …
  target_url text check (target_url is null or target_url ~ '^https://'),  -- … oder eine URL
  starts_at timestamptz,
  ends_at timestamptz
);

-- ---------- Pixel und Integrationen (pro Workspace, optional pro Link überschreibbar) ----------
create table if not exists integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  link_id uuid references links(id) on delete cascade,     -- null = gilt für alle Links des Workspace
  provider text not null check (provider in ('meta','tiktok','google_analytics','google_ads','snapchat','pinterest','x','reddit')),
  external_id text not null,                                -- Pixel-ID / Mess-ID
  country text not null default '',
  secret_ref text,                                          -- Name des Cloudflare-Secrets für Server-Events (kein Token in der DB)
  created_at timestamptz not null default now()
);

-- ---------- Bio-Seiten: Blöcke ----------
create table if not exists link_blocks (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  position int not null default 0,
  kind text not null check (kind in ('header','release','release_embed','podcast','image','custom_link','merch','video','email_signup','socials','text','heading','shows')),
  data jsonb not null default '{}'::jsonb,
  visible boolean not null default true
);
create index if not exists link_blocks_link_idx on link_blocks (link_id, position);

-- ---------- Fans: E-Mail-Anmeldungen (nur mit ausdrücklicher Einwilligung) ----------
create table if not exists fans (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  link_id uuid references links(id) on delete set null,
  email text not null,
  consent_text text not null,          -- genauer Wortlaut der Einwilligung
  confirmed_at timestamptz,            -- Double-Opt-in
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

-- ---------- Pre-Saves (erst nach Freigabe der Dienste nutzbar) ----------
create table if not exists presaves (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references links(id) on delete cascade,
  service text not null,
  status text not null default 'pending' check (status in ('pending','delivered','failed','revoked')),
  token_ref text,                      -- verschlüsselt/extern gespeichert, nie im Klartext
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

-- ---------- Nutzer & Rollen (für Abo-Plattform) ----------
create table if not exists members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null,               -- später Supabase Auth
  role text not null default 'editor' check (role in ('owner','admin','editor','viewer')),
  primary key (workspace_id, user_id)
);

-- Workspace-Profil (Artist-Profile der Dienste, Logo)
alter table workspaces add column if not exists image_url text;
alter table workspaces add column if not exists profiles jsonb not null default '{}'::jsonb;  -- {"spotify":"https://…"}

-- RLS auch für neue Tabellen an (Zugriff nur über den Server)
alter table link_shows enable row level security;
alter table channels enable row level security;
alter table workspace_services enable row level security;
alter table link_conditions enable row level security;
alter table integrations enable row level security;
alter table link_blocks enable row level security;
alter table fans enable row level security;
alter table presaves enable row level security;
alter table members enable row level security;

-- Auswertung pro Kanal (letzte 30 Tage)
create or replace view link_channels_30d with (security_invoker = true) as
select v.link_id, v.channel_code,
       count(*)::int as visits,
       coalesce((select count(*) from clicks c
                 where c.link_id = v.link_id and c.channel_code is not distinct from v.channel_code
                   and c.ts > now() - interval '30 days'), 0)::int as clicks
from visits v
where v.ts > now() - interval '30 days'
group by v.link_id, v.channel_code;
