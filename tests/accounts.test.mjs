// Label-Konten: Rechte, Artist-Limit und Roster-Übersicht (Supabase wird nachgestellt)
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/admin/[[path]].js";

const W1 = "11111111-1111-4111-8111-111111111111";
const W2 = "22222222-2222-4222-8222-222222222222";
const A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U = "e0000000-0000-4000-8000-000000000001";
const L1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const db = {
  workspaces: [{ id: W1, slug: "eins", name: "Eins", account_id: A1 }, { id: W2, slug: "fremd", name: "Fremd", account_id: null }],
  workspace_slug_aliases: [],
  accounts: [{ id: A1, name: "Label", workspace_limit: 2 }],
  account_members: [{ account_id: A1, user_id: U }],
  app_users: [{ id: U, email: "label@x.de", disabled: false }],
  members: [],
  links: [{ id: L1, workspace_id: W1, status: "published" }],
  login_failures: [],
};
let nextId = 3;
function filterRows(rows, params) {
  let out = rows;
  for (const [k, v] of params) {
    const m = /^(eq|in)\.(.*)$/.exec(v);
    if (!m || ["select", "order", "limit", "offset"].includes(k)) continue;
    if (m[1] === "eq") out = out.filter((r) => String(r[k]) === m[2]);
    else { const set = new Set(m[2].replace(/^\(|\)$/g, "").split(",")); out = out.filter((r) => set.has(String(r[k]))); }
  }
  return out;
}
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b, status = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status });
  if (u.pathname === "/auth/v1/otp") return res({});
  if (u.pathname === "/auth/v1/verify") return res({ user: { id: U, email: JSON.parse(init.body).email } });
  if (u.pathname === "/rest/v1/rpc/rlsd_breakdown") {
    const b = JSON.parse(init.body);
    return res({ links: [{ link_id: L1, visits: b.p_until ? 5 : 10, clicks: b.p_until ? 1 : 4 }] });
  }
  const table = u.pathname.replace("/rest/v1/", "");
  const method = init.method || "GET";
  if (method === "GET") return res(filterRows(db[table] || [], u.searchParams).map((r) => ({ ...r })));
  if (method === "POST") {
    const rows = JSON.parse(init.body).map((r) => ({ id: `0000000${nextId++}-0000-4000-8000-000000000000`, ...r }));
    db[table].push(...rows);
    return res(rows, 201);
  }
  if (method === "PATCH") { const hit = filterRows(db[table], u.searchParams); hit.forEach((r) => Object.assign(r, JSON.parse(init.body))); return res(hit); }
  if (method === "DELETE") { const hit = new Set(filterRows(db[table], u.searchParams)); db[table] = db[table].filter((r) => !hit.has(r)); return res(); }
};

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", SUPABASE_ANON_KEY: "sb_publishable_x", ADMIN_PASSWORD: "pw-pw-pw-pw-pw-pw", OPERATOR_EMAILS: "boss@zyrkus.com" };
async function call(path, { method = "GET", body, cookie } = {}) {
  const headers = { Origin: "https://t.test" };
  if (cookie) headers.Cookie = cookie;
  const r = await onRequest({ env, request: new Request("https://t.test/api/admin/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }) });
  const set = r.headers.get("Set-Cookie");
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: set ? set.split(";")[0] : null };
}

const label = (await call("login/verify", { method: "POST", body: { email: "label@x.de", code: "123456" } })).cookie;
assert.ok(label);

// Sieht nur die Artists des eigenen Kontos, als Besitzer
let r = await call("workspaces", { cookie: label });
assert.deepEqual(r.data.map((w) => w.slug), ["eins"]);
assert.equal(r.data[0].my_role, "owner");
assert.equal((await call("workspaces/fremd", { cookie: label })).status, 404);
assert.equal((await call("accounts", { cookie: label })).status, 403, "Konten verwaltet nur der Betreiber");

// Roster: Zahlen und Vergleich
r = await call("roster?days=30", { cookie: label });
assert.equal(r.status, 200);
assert.deepEqual(r.data.rows.map((x) => [x.slug, x.published, x.visits, x.clicks, x.previous_visits, x.imprint]), [["eins", 1, 10, 4, 5, false]]);

// Neue Artists bis zum Limit
r = await call("workspaces", { method: "POST", cookie: label, body: { name: "Zwei", account_id: "fremdes-konto" } });
assert.equal(r.status, 201);
assert.equal(db.workspaces.at(-1).account_id, A1, "immer im eigenen Konto");
r = await call("workspaces", { method: "POST", cookie: label, body: { name: "Drei" } });
assert.equal(r.status, 403, "Limit erreicht");

// Entzug wirkt sofort
db.account_members = [];
assert.equal((await call("workspaces", { cookie: label })).data.length, 0);
assert.equal((await call("workspaces", { method: "POST", cookie: label, body: { name: "Vier" } })).status, 403);

// Betreiber verwaltet Konten
const boss = (await call("login", { method: "POST", body: { password: env.ADMIN_PASSWORD } })).cookie;
r = await call("accounts", { method: "POST", cookie: boss, body: { name: "Neu", limit: 5 } });
assert.equal(r.status, 201);
assert.equal((await call("accounts", { method: "POST", cookie: boss, body: { name: "x", limit: -1 } })).status, 400);
assert.equal((await call(`accounts/${A1}/workspaces`, { method: "POST", cookie: boss, body: { slug: "fremd" } })).status, 200);
assert.equal(db.workspaces[1].account_id, A1);
assert.equal((await call(`accounts/${A1}/workspaces/fremd`, { method: "DELETE", cookie: boss })).status, 200);
assert.equal(db.workspaces[1].account_id, null);
r = await call("accounts", { cookie: boss });
assert.equal(r.data.accounts.length, 2);

console.log("accounts.test.mjs ok");
