// Tests für Nutzerkonten und Rechte – mit einer kleinen Fake-Datenbank statt echtem Supabase.
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/admin/[[path]].js";

const W1 = "11111111-1111-4111-8111-111111111111";
const W2 = "22222222-2222-4222-8222-222222222222";
const L1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const L2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U_ED = "e0000000-0000-4000-8000-000000000001";
const U_VW = "e0000000-0000-4000-8000-000000000002";
const U_OW = "e0000000-0000-4000-8000-000000000003";

const db = {
  workspaces: [{ id: W1, slug: "eins", name: "Eins" }, { id: W2, slug: "zwei", name: "Zwei" }],
  links: [{ id: L1, workspace_id: W1, slug: "a", link_destinations: [], link_shows: [], workspaces: { channels: [] } }, { id: L2, workspace_id: W2, slug: "b", link_destinations: [], link_shows: [], workspaces: { channels: [] } }],
  link_totals_30d: [], link_clicks_by_service_30d: [], link_channels_30d: [],
  channels: [],
  login_failures: [],
  app_users: [
    { id: U_ED, email: "ed@x.de", disabled: false }, { id: U_VW, email: "vw@x.de", disabled: false },
    { id: U_OW, email: "ow@x.de", disabled: false },
  ],
  members: [
    { workspace_id: W1, user_id: U_ED, role: "editor" }, { workspace_id: W1, user_id: U_VW, role: "viewer" },
    { workspace_id: W1, user_id: U_OW, role: "owner" },
  ],
};
let sentOtp = [];
const authCalls = [];

function filterRows(rows, params) {
  let out = rows;
  for (const [k, v] of params) {
    if (["select", "order", "limit"].includes(k)) continue;
    const m = /^(eq|in|neq)\.(.*)$/.exec(v);
    if (!m) continue;
    if (m[1] === "eq") out = out.filter((r) => String(r[k]) === m[2]);
    if (m[1] === "neq") out = out.filter((r) => String(r[k]) !== m[2]);
    if (m[1] === "in") { const set = new Set(m[2].replace(/^\(|\)$/g, "").split(",")); out = out.filter((r) => set.has(String(r[k]))); }
  }
  return out;
}
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b, status = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status });
  if (u.pathname === "/auth/v1/otp") { sentOtp.push(JSON.parse(init.body)); return res({}); }
  if (u.pathname === "/auth/v1/verify") {
    const b = JSON.parse(init.body);
    if (b.token !== "123456") return res({ msg: "bad" }, 403);
    const user = db.app_users.find((x) => x.email === b.email);
    return res({ user: { id: user ? user.id : "f0000000-0000-4000-8000-0000000000ff", email: b.email } });
  }
  if (u.pathname === "/auth/v1/admin/users") {
    const b = JSON.parse(init.body);
    return res({ id: "c0000000-0000-4000-8000-" + String(db.app_users.length).padStart(12, "0"), email: b.email }, 200);
  }
  if (u.pathname === "/auth/v1/admin/generate_link") return res({ email_otp: "654321", action_link: "x" });
  if (u.pathname.startsWith("/auth/v1/admin/users/")) {
    authCalls.push({ method: init.method, id: u.pathname.split("/").pop(), body: init.body ? JSON.parse(init.body) : null });
    return init.method === "PUT" && JSON.parse(init.body).email === "doppelt@x.de" ? res({ msg: "taken" }, 422) : res({});
  }
  const table = u.pathname.replace("/rest/v1/", "");
  const method = init.method || "GET";
  if (method === "GET") return res(filterRows(db[table] || [], u.searchParams).map((r) => ({ ...r })));
  if (method === "POST") { const rows = JSON.parse(init.body); db[table].push(...rows); return res(rows, 201); }
  if (method === "PATCH") { const hit = filterRows(db[table], u.searchParams); hit.forEach((r) => Object.assign(r, JSON.parse(init.body))); return res(hit); }
  if (method === "DELETE") { const hit = new Set(filterRows(db[table], u.searchParams)); db[table] = db[table].filter((r) => !hit.has(r)); return res(); }
};

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", SUPABASE_ANON_KEY: "sb_publishable_x", ADMIN_PASSWORD: "pw-pw-pw-pw-pw-pw", OPERATOR_EMAILS: "boss@zyrkus.com" };

async function call(path, { method = "GET", body, cookie } = {}) {
  const headers = { Origin: "https://t.test" };
  if (cookie) headers.Cookie = cookie;
  const r = await onRequest({ env, request: new Request("https://t.test/api/admin/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }) });
  const setCookie = r.headers.get("Set-Cookie");
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: setCookie ? setCookie.split(";")[0] : null };
}
async function loginAs(email) {
  await call("login/code", { method: "POST", body: { email } });
  const r = await call("login/verify", { method: "POST", body: { email, code: "123456" } });
  assert.equal(r.status, 200, "Login " + email);
  return r.cookie;
}

// --- Anmeldung
assert.equal((await call("workspaces")).status, 401);
sentOtp = [];
assert.equal((await call("login/code", { method: "POST", body: { email: "fremd@x.de" } })).status, 200);
assert.equal(sentOtp.length, 0, "unbekannte Adresse bekommt keinen Code, ohne es zu verraten");
assert.equal((await call("login/code", { method: "POST", body: { email: "ed@x.de" } })).status, 200);
assert.equal(sentOtp.length, 1);
assert.equal((await call("login/verify", { method: "POST", body: { email: "ed@x.de", code: "000000" } })).status, 401);
assert.equal((await call("login/verify", { method: "POST", body: { email: "fremd@x.de", code: "123456" } })).status, 401, "Code allein macht kein Konto");

const ed = await loginAs("ed@x.de");
const vw = await loginAs("vw@x.de");
const ow = await loginAs("ow@x.de");
const boss = await loginAs("boss@zyrkus.com");
assert.equal(sentOtp.at(-1).create_user, true, "Betreiber darf sich beim ersten Mal anlegen");

// --- Sichtbarkeit
assert.deepEqual((await call("workspaces", { cookie: ed })).data.map((w) => w.slug), ["eins"]);
assert.equal((await call("workspaces", { cookie: boss })).data.length, 2);
assert.equal((await call("workspaces/zwei", { cookie: ed })).status, 404, "fremder Workspace bleibt unsichtbar");
assert.equal((await call("links/" + L2, { cookie: ed })).status, 404);
assert.equal((await call("links/" + L1, { cookie: vw })).status, 200);

// --- Rechte
assert.equal((await call("links/" + L1, { method: "PUT", cookie: vw, body: {} })).status, 403, "Viewer darf nicht schreiben");
assert.equal((await call("links/" + L1, { method: "DELETE", cookie: vw })).status, 403);
assert.equal((await call("links", { method: "POST", cookie: ed, body: { workspace_id: W2 } })).status, 403);
assert.equal((await call("workspaces", { method: "POST", cookie: ow, body: { name: "Neu" } })).status, 403, "nur Betreiber legt Workspaces an");
assert.equal((await call("workspaces/eins", { method: "PUT", cookie: ed, body: { name: "x" } })).status, 403, "Editor ändert keine Einstellungen");
assert.equal((await call("workspaces/eins/members", { cookie: ed })).status, 403);
assert.equal((await call("scan", { method: "POST", cookie: vw, body: { source: "x" } })).status, 403);

// --- Team verwalten
let r = await call("workspaces/eins/members", { cookie: ow });
assert.equal(r.status, 200);
assert.equal(r.data.length, 3);
r = await call("workspaces/eins/members", { method: "POST", cookie: ow, body: { email: "Neu@X.de", role: "editor" } });
assert.equal(r.status, 201);
assert.ok(db.app_users.some((u) => u.email === "neu@x.de"), "E-Mail wird kleingeschrieben gespeichert");
assert.equal((await call("workspaces/eins/members", { method: "POST", cookie: ow, body: { email: "neu@x.de", role: "viewer" } })).status, 409);
assert.equal((await call("workspaces/eins/members", { method: "POST", cookie: ow, body: { email: "kaputt", role: "viewer" } })).status, 400);
assert.equal((await call("workspaces/eins/members", { method: "POST", cookie: ow, body: { email: "z@x.de", role: "chef" } })).status, 400);

// Admin darf keine Besitzer ernennen oder ändern
db.members.push({ workspace_id: W1, user_id: U_VW, role: "admin" }); db.members = db.members.filter((m) => !(m.user_id === U_VW && m.role === "viewer"));
const adm = vw; // U_VW ist jetzt Admin
assert.equal((await call("workspaces/eins/members", { method: "POST", cookie: adm, body: { email: "o2@x.de", role: "owner" } })).status, 403);
assert.equal((await call(`workspaces/eins/members/${U_OW}`, { method: "PUT", cookie: adm, body: { role: "viewer" } })).status, 403);
assert.equal((await call(`workspaces/eins/members/${U_OW}`, { method: "DELETE", cookie: adm })).status, 403);
assert.equal((await call(`workspaces/eins/members/${U_ED}`, { method: "PUT", cookie: adm, body: { role: "viewer" } })).status, 200);
assert.equal(db.members.find((m) => m.user_id === U_ED).role, "viewer");

// letzter Besitzer
assert.equal((await call(`workspaces/eins/members/${U_OW}`, { method: "DELETE", cookie: ow })).status, 400);
assert.equal((await call(`workspaces/eins/members/${U_OW}`, { method: "PUT", cookie: ow, body: { role: "admin" } })).status, 400);

// Entfernen wirkt sofort, auch bei bestehender Anmeldung
assert.equal((await call(`workspaces/eins/members/${U_ED}`, { method: "DELETE", cookie: ow })).status, 200);
assert.equal((await call("links/" + L1, { cookie: ed })).status, 404);
assert.deepEqual((await call("workspaces", { cookie: ed })).data, []);

// Sperren wirkt sofort
db.app_users.find((u) => u.id === U_OW).disabled = true;
assert.equal((await call("workspaces", { cookie: ow })).status, 401);

// Passwort-Notzugang bleibt
const pw = await call("login", { method: "POST", body: { password: env.ADMIN_PASSWORD } });
assert.equal(pw.status, 200);
assert.equal((await call("workspaces", { cookie: pw.cookie })).data.length, 2);
assert.equal((await call("login", { method: "POST", body: { password: "falsch" } })).status, 401);

// --- Nutzerverwaltung über alle Workspaces (nur Betreiber)
db.app_users.find((u) => u.id === U_OW).disabled = false;
assert.equal((await call("users", { cookie: ed })).status, 403, "normale Nutzer sehen die Nutzerliste nicht");
assert.equal((await call("users", { cookie: pw.cookie })).status, 200);
const all = (await call("users", { cookie: boss })).data;
assert.ok(all.length >= 4 && all.find((u) => u.id === U_OW).memberships[0].slug === "eins");
// Name und E-Mail ändern
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { name: "  Vera W.  " } })).status, 200);
assert.equal(db.app_users.find((u) => u.id === U_VW).name, "Vera W.");
r = await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { email: "Vera@Neu.de" } });
assert.equal(r.status, 200);
assert.equal(db.app_users.find((u) => u.id === U_VW).email, "vera@neu.de");
assert.deepEqual(authCalls.at(-1), { method: "PUT", id: U_VW, body: { email: "vera@neu.de", email_confirm: true } });
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { email: "ow@x.de" } })).status, 409, "Adresse schon vergeben");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { email: "boss@zyrkus.com" } })).status, 400, "keine Betreiber-Adresse vergeben");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { email: "doppelt@x.de" } })).status, 502, "Auth lehnt ab");
assert.equal(db.app_users.find((u) => u.id === U_VW).email, "vera@neu.de", "bei Auth-Fehler bleibt die alte Adresse");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { email: "kaputt" } })).status, 400);
// Sperren/Entsperren
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { disabled: true } })).status, 200);
assert.equal((await call("workspaces", { cookie: vw })).status, 401, "gesperrt wirkt sofort");
await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { disabled: false } });
// Neues Konto mit Workspace
r = await call("users", { method: "POST", cookie: boss, body: { email: "Frisch@X.de", name: "Frida", workspace: "zwei", role: "editor" } });
assert.equal(r.status, 201);
assert.ok(db.members.some((m) => m.workspace_id === W2 && m.user_id === r.data.id && m.role === "editor"));
assert.equal((await call("users", { method: "POST", cookie: boss, body: { email: "frisch@x.de" } })).status, 409);
// Löschen: letzter Besitzer geschützt
assert.equal((await call(`users/${U_OW}`, { method: "DELETE", cookie: boss })).status, 400);
assert.equal((await call(`users/${r.data.id}`, { method: "DELETE", cookie: boss })).status, 200);
assert.ok(!db.app_users.some((u) => u.id === r.data.id) && !db.members.some((m) => m.user_id === r.data.id));
assert.equal(authCalls.at(-1).method, "DELETE");

// --- Betreiber als Rolle in der Datenbank
assert.equal((await call("users", { cookie: vw })).status, 403, "ohne Rolle kein Zugriff");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { is_operator: true } })).status, 200);
assert.equal((await call("users", { cookie: vw })).status, 200, "Rolle wirkt sofort");
assert.equal((await call("workspaces", { cookie: vw })).data.length, 2, "Betreiber sieht alle Workspaces");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: vw, body: { is_operator: false } })).status, 400, "sich selbst nicht herabstufen");
assert.equal((await call(`users/${U_VW}`, { method: "PUT", cookie: boss, body: { is_operator: false } })).status, 200);
assert.equal((await call("users", { cookie: vw })).status, 403, "Entzug wirkt sofort");
db.app_users.push({ id: "e0000000-0000-4000-8000-0000000000bb", email: "boss@zyrkus.com", disabled: false });
assert.equal((await call("users/e0000000-0000-4000-8000-0000000000bb", { method: "PUT", cookie: boss, body: { is_operator: false } })).status, 400, "Secret-Betreiber bleibt Betreiber");

// Anmelde-Code ohne Mailversand
r = await call(`users/${U_OW}/code`, { method: "POST", cookie: boss });
assert.equal(r.status, 200); assert.equal(r.data.code, "654321");
assert.equal((await call(`users/${U_OW}/code`, { method: "POST", cookie: ed })).status, 403);

// Kunden veröffentlichen erst mit eigenem Impressum, Betreiber immer
const neu = { workspace_id: W1, slug: "neu", type: "release", status: "published", title: "Neu" };
db.link_destinations = []; db.link_shows = [];
db.app_users = db.app_users.filter((u) => u.id !== U_ED).concat({ id: U_ED, email: "ed@x.de", disabled: false });
db.members = db.members.filter((m) => m.user_id !== U_ED).concat({ workspace_id: W1, user_id: U_ED, role: "editor" });
const ed2 = await loginAs("ed@x.de");
let p = await call("links", { method: "POST", cookie: ed2, body: neu });
assert.equal(p.status, 400); assert.equal(p.data.field, "status");
db.workspaces[0].imprint = { name: "Eins GmbH" };
assert.notEqual((await call("links", { method: "POST", cookie: ed2, body: neu })).status, 400);

// Sperre nach falschen Betreiber-Passwörtern
db.login_failures = Array.from({ length: 8 }, () => ({ key: "k" }));
const realFilter = db.login_failures;
const gesperrt = await call("login", { method: "POST", body: { password: env.ADMIN_PASSWORD } });
assert.equal(gesperrt.status, 200, "fremde Fehlversuche sperren nicht");
const { loginKey } = await import("../functions/_lib/auth.js");
const k = await loginKey(env, new Request("https://t.test/"));
realFilter.forEach((r) => (r.key = k));
assert.equal((await call("login", { method: "POST", body: { password: env.ADMIN_PASSWORD } })).status, 429);
db.login_failures = [];
assert.equal((await call("login", { method: "POST", body: { password: "falsch" } })).status, 401);
assert.equal(db.login_failures.length, 1);

console.log("users.test.mjs: alle Tests bestanden");
