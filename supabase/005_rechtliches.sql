-- Rechtliche Angaben pro Workspace (optional). Erscheinen im Seitenfuß der Landingpages.
-- Ohne Angaben verlinken die Seiten auf Impressum und Datenschutz von RLSD.
alter table workspaces add column if not exists legal_name text;
alter table workspaces add column if not exists imprint_url text;
alter table workspaces add column if not exists privacy_url text;
alter table workspaces drop constraint if exists workspaces_legal_urls_https;
alter table workspaces add constraint workspaces_legal_urls_https check (
  (imprint_url is null or imprint_url ~ '^https://') and (privacy_url is null or privacy_url ~ '^https://')
);

-- Für Kunden ohne eigene Website: Impressum direkt in RLSD anlegen (wird unter /{workspace}/impressum angezeigt,
-- dazu eine passende Datenschutzerklärung unter /{workspace}/datenschutz).
alter table workspaces add column if not exists imprint jsonb;

-- Tarif je Workspace (bis Konten/Abos kommen). Steuert z. B. den Daten-Export (nur Label Pro und Enterprise).
alter table workspaces add column if not exists plan text not null default 'label_pro';
