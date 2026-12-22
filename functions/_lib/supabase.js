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
    `select=id,slug,type,title,artist,cover_url,release_date,theme,fallback_url,og_title,og_description,og_image,settings,workspace_id,workspaces!inner(slug,name,legal_name,imprint_url,privacy_url,imprint),link_destinations(id,service,label,url,country,position),link_shows(id,starts_on,title,venue,ticket_url,action_text,visible),link_blocks(id,position,kind,data,visible)` +
      `&workspaces.slug=eq.${encodeURIComponent(workspaceSlug)}&slug=eq.${encodeURIComponent(linkSlug)}&status=eq.published&limit=1`
  );
  return rows[0] || null;
}

// Link über den Kurzcode (aktueller Code oder früherer Code aus link_short_aliases)
export async function loadLinkByShort(env, code) {
  const sel =
    `select=id,slug,type,title,artist,cover_url,release_date,theme,fallback_url,og_title,og_description,og_image,settings,workspace_id,workspaces!inner(slug,name,legal_name,imprint_url,privacy_url,imprint),link_destinations(id,service,label,url,country,position),link_shows(id,starts_on,title,venue,ticket_url,action_text,visible),link_blocks(id,position,kind,data,visible)`;
  let rows = await select(env, "links", `${sel}&short_code=eq.${encodeURIComponent(code)}&status=eq.published&limit=1`);
  if (rows[0]) return rows[0];
  const al = await select(env, "link_short_aliases", `select=link_id&code=eq.${encodeURIComponent(code)}&limit=1`);
  if (!al[0]) return null;
  rows = await select(env, "links", `${sel}&id=eq.${al[0].link_id}&status=eq.published&limit=1`);
  return rows[0] || null;
}

// Neueste veröffentlichte Releases eines Workspace (für Bio-Seiten)
// kind: "release" (Release, Pre-Release), "playlist" oder leer (alles)
export const RELEASE_KINDS = { release: "release,prerelease", playlist: "playlist" };
export async function loadReleases(env, workspaceId, excludeId, limit = 6, offset = 0, kind = "") {
  return select(
    env,
    "links",
    `select=id,slug,short_code,title,artist,cover_url,type&workspace_id=eq.${workspaceId}&status=eq.published` +
      `&type=in.(${RELEASE_KINDS[kind] || "release,prerelease,playlist"})&id=neq.${excludeId}&order=created_at.desc&limit=${limit}${offset ? `&offset=${offset}` : ""}`
  );
}

export async function loadWorkspaceLegal(env, slug) {
  const rows = await select(env, "workspaces", `select=slug,name,legal_name,imprint&slug=eq.${encodeURIComponent(slug)}&limit=1`);
  return rows[0] || null;
}

// Eigene Cover im öffentlichen Storage-Bucket „covers“ ablegen. Der Bucket wird beim ersten Upload automatisch angelegt.
export async function uploadCover(env, name, bytes, contentType) {
  const base = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const put = () =>
    fetch(`${base}/storage/v1/object/covers/${name}`, {
      method: "POST",
      headers: { ...headers(env), "Content-Type": contentType, "Cache-Control": "max-age=31536000" },
      body: bytes,
    });
  let res = await put();
  if (res.status === 404 || res.status === 400) {
    const text = await res.clone().text();
    if (/bucket/i.test(text)) {
      await fetch(`${base}/storage/v1/bucket`, {
        method: "POST",
        headers: headers(env),
        body: JSON.stringify({ id: "covers", name: "covers", public: true, file_size_limit: 3_000_000, allowed_mime_types: ["image/jpeg", "image/png", "image/webp"] }),
      });
      res = await put();
    }
  }
  if (!res.ok) throw new Error(`Cover-Upload fehlgeschlagen: ${res.status} ${await res.text()}`);
  return `${base}/storage/v1/object/public/covers/${name}`;
}

// Datenbankfunktion aufrufen (PostgREST /rpc)
export const rpc = (env, fn, args) => call(env, "POST", `rpc/${fn}`, { body: args });
