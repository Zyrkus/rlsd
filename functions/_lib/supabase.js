// Zugriff auf die Supabase REST-API (PostgREST) mit dem service_role key.
// Läuft nur serverseitig in Cloudflare Functions – der Key gelangt nie in den Browser.

// Neue Supabase-Schlüssel (sb_secret_…) gehen nur in den apikey-Header, alte service_role-Schlüssel (JWT) zusätzlich als Bearer.
function headers(env, extra = {}) {
  const key = (env.SUPABASE_SERVICE_KEY || "").trim();
  return {
    apikey: key,
    ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
    ...extra,
  };
}

async function call(env, method, path, { body, prefer } = {}) {
  const res = await fetch(`${(env.SUPABASE_URL || "").trim().replace(/\/+$/, "")}/rest/v1/${path}`, {
    method,
    headers: headers(env, prefer ? { Prefer: prefer } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Supabase ${method} ${path.split("?")[0]}: ${res.status} ${text}`);
    err.status = res.status;
    err.detail = text;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

export const select = (env, table, query) => call(env, "GET", `${table}?${query}`);
export const insert = (env, table, rows) => call(env, "POST", table, { body: rows, prefer: "return=minimal" });
export const insertReturning = (env, table, rows) =>
  call(env, "POST", table, { body: rows, prefer: "return=representation" });
export const upsert = (env, table, rows, onConflict) =>
  call(env, "POST", `${table}?on_conflict=${onConflict}`, { body: rows, prefer: "resolution=merge-duplicates,return=minimal" });
export const update = (env, table, filter, patch) =>
  call(env, "PATCH", `${table}?${filter}`, { body: patch, prefer: "return=representation" });
export const remove = (env, table, filter) => call(env, "DELETE", `${table}?${filter}`, { prefer: "return=minimal" });

// Lädt einen veröffentlichten Link samt Zielen über Workspace-Slug + Link-Slug.
export async function loadLink(env, workspaceSlug, linkSlug) {
  const rows = await select(
    env,
    "links",
    `select=id,slug,type,title,artist,cover_url,release_date,theme,fallback_url,og_title,og_description,og_image,settings,workspace_id,workspaces!inner(slug,name,legal_name,imprint_url,privacy_url,imprint),link_destinations(id,service,label,url,country,position),link_shows(id,starts_on,title,venue,ticket_url,action_text,visible)` +
      `&workspaces.slug=eq.${encodeURIComponent(workspaceSlug)}&slug=eq.${encodeURIComponent(linkSlug)}&status=eq.published&limit=1`
  );
  return rows[0] || null;
}

// Neueste veröffentlichte Releases eines Workspace (für Bio-Seiten)
export async function loadReleases(env, workspaceId, excludeId, limit = 6) {
  return select(
    env,
    "links",
    `select=id,slug,title,artist,cover_url,type&workspace_id=eq.${workspaceId}&status=eq.published` +
      `&type=in.(release,prerelease,playlist)&id=neq.${excludeId}&order=created_at.desc&limit=${limit}`
  );
}

export async function loadWorkspaceLegal(env, slug) {
  const rows = await select(env, "workspaces", `select=slug,name,legal_name,imprint&slug=eq.${encodeURIComponent(slug)}&limit=1`);
  return rows[0] || null;
}
