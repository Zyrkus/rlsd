-- 014: Workspace-Logo (Profilbild des Workspace). Mehrfach ausführbar.
alter table workspaces add column if not exists logo_url text;
