// Tests für die Admin-API: Kurzcode ändern und eigene Domains verwalten (Fake-Datenbank statt Supabase).
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/admin/[[path]].js";

const W1 = "11111111-1111-4111-8111-111111111111";
const W2 = "22222222-2222-4222-8222-222222222222";
const L1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const L2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U_ED = "e0000000-0000-4000-8000-000000000001";
const U_AD = "e0000000-0000-4000-8000-000000000002";

const db = {
  workspaces: [{ id: W1, slug: "eins", name: "Eins", plan: "label_pro" }, { id: W2, slug: "zwei", name: "Zwei", plan: "basic" }],
  links: [{ id: L1, workspace_id: W1, slug: "a", short_code: "aaaaaa" }, { id: L2, workspace_id: W1, slug: "b", short_code: "bbbbbb" }],
  link_short_aliases: [],
  workspace_domains: [],
  workspace_slug_aliases: [],
  app_users: [{ id: U_ED, email: "ed@x.de", disabled: false }, { id: U_AD, email: "ad@x.de", disabled: false }],
  members: [{ workspace_id: W1, user_id: U_ED, role: "editor" }, { workspace_id: W1, user_id: U_AD, role: "admin" }, { workspace_id: W2, user_id: U_AD, role: "admin" }],
};
const dns = { cname: {} };

function filterRows(rows, params) {
  let out = rows;
  for (const [k, v] of params) {
    if (["select", "order", "limit"].includes(k)) continue;
    const inm = /^in\.\((.*)\)$/.exec(v);
    if (inm) { const set = new Set(inm[1].split(",")); out = out.filter((r) => set.has(String(r[k]))); continue; }
    const m = /^(eq|neq)\.(.*)$/.exec(v);
    if (!m) continue;
    out = out.filter((r) => (m[1] === "eq") === (String(r[k]) === m[2]));
  }
  return out;
}
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b, status = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status });
  if (u.hostname === "cloudflare-dns.com") {
    const name = u.searchParams.get("name"), type = u.searchParams.get("type");
    const t = dns.cname[name];
    return res({ Answer: type === "CNAME" && t ? [{ type: 5, data: t + "." }] : [] });
  }
  if (u.pathname === "/auth/v1/otp") return res({});
  if (u.pathname === "/auth/v1/verify") { const b = JSON.parse(init.body); return res({ user: { id: db.app_users.find((x) => x.email === b.email)?.id, email: b.email } }); }
  const table = u.pathname.replace("/rest/v1/", "");
  const method = init.method || "GET";
  if (method === "GET") return res(filterRows(db[table] || [], u.searchParams).map((r) => ({ ...r })));
  if (method === "POST") {
    const rows = JSON.parse(init.body).map((r) => (table === "workspace_domains" ? { id: crypto.randomUUID(), status: "pending", created_at: new Date().toISOString(), ...r } : r));
    for (const r of rows) {
      if (table === "link_short_aliases" && db[table].some((x) => x.code === r.code)) return res({ code: "23505" }, 409);
      if (table === "workspace_domains" && db[table].some((x) => x.host === r.host)) return res({ code: "23505" }, 409);
    }
    db[table].push(...rows);
    return res(rows, 201);
  }
  if (method === "PATCH") {
    const hit = filterRows(db[table], u.searchParams); const patch = JSON.parse(init.body);
    if (patch.short_code && db.links.some((l) => l.short_code === patch.short_code)) return res({ code: "23505", message: "links_short_code_idx" }, 409);
    hit.forEach((r) => Object.assign(r, patch)); return res(hit);
  }
  if (method === "DELETE") { const hit = new Set(filterRows(db[table], u.searchParams)); db[table] = db[table].filter((r) => !hit.has(r)); return res(); }
};

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", SUPABASE_ANON_KEY: "sb_publishable_x", ADMIN_PASSWORD: "pw-pw-pw-pw-pw-pw", OPERATOR_EMAILS: "boss@zyrkus.com", PUBLIC_BASE_URL: "https://rlsd.pages.dev" };
async function call(path, { method = "GET", body, cookie } = {}) {
  const headers = { Origin: "https://t.test" };
  if (cookie) headers.Cookie = cookie;
  const r = await onRequest({ env, request: new Request("https://t.test/api/admin/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }) });
  const sc = r.headers.get("Set-Cookie");
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: sc ? sc.split(";")[0] : null };
}
async function loginAs(email) {
  await call("login/code", { method: "POST", body: { email } });
  return (await call("login/verify", { method: "POST", body: { email, code: "123456" } })).cookie;
}
const ed = await loginAs("ed@x.de");
const ad = await loginAs("ad@x.de");
db.app_users.push({ id: "e0000000-0000-4000-8000-000000000009", email: "boss@zyrkus.com", disabled: false });
const boss = await loginAs("boss@zyrkus.com");

// /me liefert Kurz-Basis und CNAME-Ziel
let r = await call("me", { cookie: ad });
assert.equal(r.data.shortBase, "https://rlsd.pages.dev/s/");
assert.equal(r.data.domains.cnameTarget, "rlsd.pages.dev");

// --- Kurzcode ändern
r = await call(`links/${L1}/short`, { method: "PUT", cookie: ad, body: { short_code: "neuer-code" } });
assert.equal(r.status, 200);
assert.equal(db.links[0].short_code, "neuer-code");
assert.deepEqual(db.link_short_aliases.map((a) => a.code), ["aaaaaa"], "alter Code bleibt als Alias");
assert.equal((await call(`links/${L1}/short`, { method: "PUT", cookie: ad, body: { short_code: "bbbbbb" } })).status, 409, "Code eines anderen Links");
assert.equal((await call(`links/${L2}/short`, { method: "PUT", cookie: ad, body: { short_code: "aaaaaa" } })).status, 409, "Alias eines anderen Links bleibt reserviert");
assert.equal((await call(`links/${L1}/short`, { method: "PUT", cookie: ad, body: { short_code: "admin" } })).status, 400, "reserviert");
assert.equal((await call(`links/${L1}/short`, { method: "PUT", cookie: ad, body: { short_code: "x" } })).status, 400, "zu kurz");
r = await call(`links/${L1}/short`, { method: "PUT", cookie: ad, body: { short_code: "aaaaaa" } });
assert.equal(r.status, 200, "zurück zum früheren eigenen Code");
assert.deepEqual(db.link_short_aliases.map((a) => a.code), ["neuer-code"]);
const viewerless = await call(`links/${L1}/short`, { method: "PUT", body: { short_code: "zzzzzz" } });
assert.equal(viewerless.status, 401);

// --- Domains
assert.equal((await call("workspaces/eins/domains", { cookie: ed })).status, 403, "Editor verwaltet keine Domains");
assert.equal((await call("workspaces/zwei/domains", { method: "POST", cookie: ad, body: { host: "link.zwei.de" } })).status, 403, "Paket ohne Domains");
assert.equal((await call("workspaces/eins/domains", { method: "POST", cookie: ad, body: { host: "zwei.de" } })).status, 400, "Hauptdomain abgelehnt");
assert.equal((await call("workspaces/eins/domains", { method: "POST", cookie: ad, body: { host: "x.pages.dev" } })).status, 400);
r = await call("workspaces/eins/domains", { method: "POST", cookie: ad, body: { host: "https://Link.Eins.de/" } });
assert.equal(r.status, 201);
assert.equal(r.data.target, "rlsd.pages.dev");
const domId = r.data.id;
assert.equal(db.workspace_domains[0].host, "link.eins.de");
assert.equal((await call("workspaces/eins/domains", { method: "POST", cookie: ad, body: { host: "link.eins.de" } })).status, 409, "schon vergeben");

// Prüfen: DNS fehlt → bleibt pending
r = await call(`workspaces/eins/domains/${domId}/check`, { method: "POST", cookie: ad });
assert.equal(r.data.status, "pending");
// DNS ok → dns_ok (ohne Cloudflare-Secrets schaltet der Betreiber frei)
dns.cname["link.eins.de"] = "rlsd.pages.dev";
r = await call(`workspaces/eins/domains/${domId}/check`, { method: "POST", cookie: ad });
assert.equal(r.data.status, "dns_ok");
assert.equal((await call(`workspaces/eins/domains/${domId}/activate`, { method: "POST", cookie: ad })).status, 403, "nur Betreiber schaltet frei");
r = await call(`workspaces/eins/domains/${domId}/activate`, { method: "POST", cookie: boss });
assert.equal(r.data.status, "active");
assert.equal(db.workspace_domains[0].status, "active");

// Workspace-Daten enthalten die Domains (für Kopier-Links im Backend)
assert.equal(typeof (await call("workspaces/eins", { cookie: ad })).data, "object");

// Fremder Workspace kann die Domain nicht ändern
assert.equal((await call(`workspaces/zwei/domains/${domId}/check`, { method: "POST", cookie: ad })).status, 404);
// Entfernen
assert.equal((await call(`workspaces/eins/domains/${domId}`, { method: "DELETE", cookie: ad })).status, 200);
assert.equal(db.workspace_domains.length, 0);

// Eine nie eingerichtete Domain blockiert andere höchstens einen Tag
db.workspace_domains.push({ id: "99999999-9999-4999-8999-999999999999", workspace_id: W2, host: "alt.zwei.de", status: "pending", created_at: new Date(Date.now() - 2 * 86400e3).toISOString() });
r = await call("workspaces/eins/domains", { method: "POST", cookie: ad, body: { host: "alt.zwei.de" } });
assert.equal(r.status, 201, "veraltete, nie geprüfte Domain wird frei");

// --- Workspace umbenennen und URL ändern
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ed, body: { name: "X", slug: "x" } })).status, 403, "Editor darf nicht");
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins neu", slug: "zwei" } })).status, 409, "URL vergeben");
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins neu", slug: "admin" } })).status, 400, "reserviert");
r = await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins neu", slug: "Neue URL" } });
assert.equal(r.status, 200);
assert.equal(r.data.slug, "neue-url");
assert.equal(db.workspaces[0].slug, "neue-url");
assert.equal(db.workspaces[0].name, "Eins neu");
assert.deepEqual(db.workspace_slug_aliases.map((a) => a.slug), ["eins"], "alte URL als Alias");
assert.equal((await call("workspaces/zwei", { method: "PUT", cookie: ad, body: { name: "Zwei", slug: "eins" } })).status, 409, "alte URL bleibt reserviert");
r = await call("workspaces/neue-url", { method: "PUT", cookie: ad, body: { name: "Eins neu", slug: "eins" } });
assert.equal(r.status, 200, "zurück zur früheren URL");
assert.deepEqual(db.workspace_slug_aliases.map((a) => a.slug), ["neue-url"]);

// --- Mehrfachauswahl und Nachscannen
db.links.forEach((l) => { l.status = "published"; l.tags = []; });
db.links.push({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", workspace_id: W2, slug: "fremd", short_code: "cccccc", status: "published", tags: [] });
assert.equal((await call("workspaces/eins/bulk", { method: "POST", cookie: ed, body: { ids: [L1], action: "archive" } })).status, 200, "Editor darf");
assert.equal(db.links[0].status, "archived");
assert.equal(db.links[1].status, "published", "nur ausgewählte Links");
r = await call("workspaces/eins/bulk", { method: "POST", cookie: ed, body: { ids: [L1, L2, "cccccccc-cccc-4ccc-8ccc-cccccccccccc"], action: "tag_add", tag: " Sommer " } });
assert.equal(r.data.changed, 2, "fremder Workspace bleibt unberührt");
assert.deepEqual(db.links[0].tags, ["sommer"]);
assert.deepEqual(db.links[2].tags, []);
await call("workspaces/eins/bulk", { method: "POST", cookie: ed, body: { ids: [L1], action: "tag_remove", tag: "sommer" } });
assert.deepEqual(db.links[0].tags, []);
assert.equal((await call("workspaces/eins/bulk", { method: "POST", cookie: ed, body: { ids: [L1], action: "boom" } })).status, 400);
assert.equal((await call("workspaces/eins/bulk", { method: "POST", cookie: ed, body: { ids: [], action: "archive" } })).status, 400);
assert.equal((await call("workspaces/eins/rescan", { method: "POST", cookie: ed, body: { ids: [] } })).status, 400);
assert.equal((await call("workspaces/eins/rescan", { method: "POST", cookie: ed, body: { ids: ["cccccccc-cccc-4ccc-8ccc-cccccccccccc"] } })).status, 404, "Link aus fremdem Workspace");

// --- Eigenes Profil
assert.equal((await call("profile", { method: "PUT", cookie: ed, body: { name: "  Eddi  " } })).status, 200);
assert.equal(db.app_users.find((u) => u.id === U_ED).name, "Eddi");
assert.equal((await call("profile", { method: "PUT", body: { name: "x" } })).status, 401);
assert.equal((await call("me", { cookie: ed })).data.user.id, U_ED);

// --- Workspace-Logo
const LOGO = "https://x.supabase.co/storage/v1/object/public/covers/abc.png";
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins", logo_url: "https://evil.example/x.png" } })).status, 400, "fremde Bild-Adresse");
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins", logo_url: LOGO } })).status, 200);
assert.equal(db.workspaces[0].logo_url, LOGO);
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins" } })).status, 200);
assert.equal(db.workspaces[0].logo_url, LOGO, "ohne logo_url im Body bleibt das Logo");
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ad, body: { name: "Eins", logo_url: "" } })).status, 200);
assert.equal(db.workspaces[0].logo_url, null, "leer = entfernt");

console.log("domains-admin.test.mjs: alles ok");
