// Fan-Mailliste: Block, Anmeldung mit Double-Opt-in, Bestätigung, Abmeldung (Supabase und Mail-Dienst werden nachgestellt)
import assert from "node:assert/strict";
import { sanitizeBlocks, renderBlocks } from "../functions/_lib/blocks.js";
import { validFanEmail, normalizeEmail, consentText, handleSignup, handleConfirm } from "../functions/_lib/fans.js";

const LINK = "11111111-1111-4111-8111-111111111111";
const BLOCK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS = "99999999-9999-4999-8999-999999999999";

// Block-Prüfung und Darstellung
const sb = sanitizeBlocks([{ id: BLOCK, kind: "email_signup", data: { title: "Neuigkeiten", button: "Los" } }]);
assert.equal(sb.errors.length, 0);
assert.equal(sb.blocks[0].data.button, "Los");
const html = renderBlocks(sb.blocks, { goHref: () => "#", signup: { linkId: LINK, privacyHref: "/ws/datenschutz", sender: "Test <Label>", channel: null } });
assert.ok(html.includes(`action="/go/signup/${LINK}/${BLOCK}"`));
assert.ok(html.includes('name="consent"') && html.includes("Test &lt;Label&gt;"), "Einwilligung mit maskiertem Namen");
assert.ok(html.includes('name="website"'), "Honeypot");
assert.equal(renderBlocks(sb.blocks, { goHref: () => "#" }), "", "ohne Kontext keine Anzeige");

// Adressen
assert.equal(normalizeEmail("  Fan@Example.COM "), "fan@example.com");
assert.ok(validFanEmail("fan@example.com"));
for (const bad of ["fan", "a@b", "a b@c.de", "a@@c.de", "a..b@c..de", "<x>@c.de"]) assert.ok(!validFanEmail(bad), bad);

// Datenbank und Mail nachstellen
const db = {
  fans: [],
  link_blocks: [{ id: BLOCK, kind: "email_signup", visible: true, link_id: LINK, links: { id: LINK, slug: "bio", status: "published", workspace_id: WS, workspaces: { id: WS, slug: "ws", name: "Mein Label", legal_name: null, imprint: null } } }],
};
const mails = [];
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b, status = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status });
  if (u.host === "api.resend.com") { mails.push(JSON.parse(init.body)); return res({ id: "x" }); }
  const table = u.pathname.replace("/rest/v1/", "");
  const method = init.method || "GET";
  const eq = (k) => (u.searchParams.get(k) || "").replace(/^eq\./, "");
  if (method === "GET" && table === "link_blocks") return res(db.link_blocks.filter((b) => b.id === eq("id")));
  if (method === "GET" && table === "fans") {
    let rows = db.fans;
    for (const k of ["email", "token", "workspace_id"]) if (u.searchParams.get(k)) rows = rows.filter((r) => r[k] === eq(k));
    return res(rows.map((r) => ({ ...r, workspaces: { name: "Mein Label", legal_name: null } })));
  }
  if (method === "POST" && table === "fans") { db.fans.push(...JSON.parse(init.body).map((r) => ({ id: "f" + db.fans.length, created_at: new Date().toISOString(), ...r }))); return res(); }
  if (method === "PATCH" && table === "fans") {
    const k = u.searchParams.has("token") ? "token" : "id";
    db.fans.filter((r) => r[k] === eq(k)).forEach((r) => Object.assign(r, JSON.parse(init.body)));
    return res([]);
  }
  return res([]);
};

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "k", BRAND_NAME: "RLSD" };
const post = (body, extra = {}) => ({ request: new Request("https://rlsd.me/go/signup/x", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", ...extra }, body: JSON.stringify(body) }), env, waitUntil() {} });
const call = async (ctx, ...a) => { const r = await handleSignup(ctx, ...a); return [r.status, await r.json()]; };

// Ohne Einwilligung, ungültige Adresse, Honeypot
assert.equal((await call(post({ email: "fan@example.com" }), LINK, BLOCK))[0], 400);
assert.equal((await call(post({ email: "kaputt", consent: true }), LINK, BLOCK))[0], 400);
assert.equal(db.fans.length, 0);
await call(post({ email: "bot@example.com", consent: true, website: "http://spam" }), LINK, BLOCK);
assert.equal(db.fans.length, 0, "Honeypot speichert nichts");

// Ohne Mail-Dienst: gespeichert als unbestätigt, keine Mail
let [st, out] = await call(post({ email: "Fan@Example.com", consent: true }), LINK, BLOCK);
assert.equal(st, 200); assert.ok(out.ok);
assert.equal(db.fans.length, 1);
assert.equal(db.fans[0].email, "fan@example.com");
assert.equal(db.fans[0].status, "pending");
assert.equal(db.fans[0].consent_text, consentText("Mein Label"));
assert.equal(mails.length, 0);

// Mit Mail-Dienst: gleiche Adresse bekommt die Bestätigung
env.RESEND_API_KEY = "re_test"; env.MAIL_FROM = "RLSD <no-reply@rlsd.me>";
[st, out] = await call(post({ email: "fan@example.com", consent: true }), LINK, BLOCK);
assert.equal(db.fans.length, 1, "keine Doppel-Eintragung");
assert.equal(mails.length, 1);
assert.equal(mails[0].to[0], "fan@example.com");
const token = db.fans[0].token;
assert.ok(mails[0].text.includes(`https://rlsd.me/go/confirm/${token}`));
// Gleich noch einmal: keine zweite Mail innerhalb von 2 Minuten
await call(post({ email: "fan@example.com", consent: true }), LINK, BLOCK);
assert.equal(mails.length, 1);

// Fremde Herkunft wird in der Route abgewiesen; hier: Bestätigung braucht POST, GET ändert nichts
const confirmCtx = (method) => ({ request: new Request(`https://rlsd.me/go/confirm/${token}`, { method }), env });
let r = await handleConfirm(confirmCtx("GET"), token, "confirm");
assert.equal(r.status, 200);
assert.equal(db.fans[0].status, "pending", "GET bestätigt nicht");
r = await handleConfirm(confirmCtx("POST"), token, "confirm");
assert.equal(db.fans[0].status, "confirmed");
assert.ok(db.fans[0].confirmed_at);
assert.equal((await handleConfirm(confirmCtx("GET"), "zzz", "confirm")).status, 404);

// Abmelden
r = await handleConfirm({ request: new Request(`https://rlsd.me/go/unsub/${token}`, { method: "POST" }), env }, token, "unsub");
assert.equal(db.fans[0].status, "unsubscribed");

console.log("fans.test.mjs ok");
