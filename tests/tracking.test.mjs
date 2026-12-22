// Tracking: Besucher-Code, Quellen-Erkennung, Bot-/Rechenzentrumsfilter, Verschlüsselung, Ampel
import assert from "node:assert/strict";
import { visitorId, detectSource, deviceType, encryptSecret, decryptSecret, metaClickEvent, combineStatus, sendCapiEvent } from "../functions/_lib/tracking.js";
import { judgeHealth, checkMeta, checkTikTok } from "../functions/api/admin/[[path]].js";

const req = (headers = {}, cf = {}) => ({ headers: new Headers(headers), cf });
const U = (q = "") => new URL("https://rlsd.me/x" + q);
const env = { ADMIN_SESSION_SECRET: "geheimnis-geheimnis-geheimnis-geheimnis" };

// Besucher-Code: gleicher Tag/gleiche Person = gleich, andere Person/anderer Workspace/anderer Tag = anders
const r1 = req({ "CF-Connecting-IP": "1.2.3.4", "User-Agent": "Mozilla/5.0 iPhone" });
const t = Date.UTC(2026, 11, 21, 12);
const a = await visitorId(env, r1, "w1", t);
assert.match(a, /^[0-9a-f]{16}$/);
assert.equal(a, await visitorId(env, r1, "w1", t + 3600e3));
assert.notEqual(a, await visitorId(env, r1, "w1", t + 86400e3));
assert.notEqual(a, await visitorId(env, r1, "w2", t));
assert.notEqual(a, await visitorId(env, req({ "CF-Connecting-IP": "1.2.3.5", "User-Agent": "Mozilla/5.0 iPhone" }), "w1", t));
assert.ok(!a.includes("1.2.3.4"));

// Quellen
const ua = (s) => req({ "User-Agent": s });
assert.equal(detectSource(U("?utm_source=ig&utm_medium=paid"), ua("x")), "meta_ads");
assert.equal(detectSource(U("?utm_source=facebook&utm_medium=cpc"), ua("x")), "meta_ads");
assert.equal(detectSource(U("?utm_source=instagram&utm_medium=social"), ua("x")), "instagram");
assert.equal(detectSource(U("?ttclid=abc"), ua("x")), "tiktok_ads");
assert.equal(detectSource(U("?gclid=abc"), ua("x")), "google_ads");
assert.equal(detectSource(U("?utm_medium=email"), ua("x")), "newsletter");
assert.equal(detectSource(U(), ua("Mozilla Instagram 300.0")), "instagram");
assert.equal(detectSource(U(), ua("Mozilla [FBAN/FBIOS;FBAV/450]")), "facebook");
assert.equal(detectSource(U(), req({ Referer: "https://l.instagram.com/?u=x", "User-Agent": "x" })), "instagram");
assert.equal(detectSource(U(), req({ Referer: "https://www.google.com/", "User-Agent": "x" })), "google");
assert.equal(detectSource(U(), req({ Referer: "https://t.co/abc", "User-Agent": "x" })), "x");
assert.equal(detectSource(U("?utm_source=newsletterx"), ua("x")), "web");
assert.equal(detectSource(U(), ua("x")), "direct");

// Bots und Rechenzentren
assert.equal(deviceType(req({ "User-Agent": "Mozilla/5.0 (iPhone) Safari" })), "mobile");
assert.equal(deviceType(req({ "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome" })), "desktop");
assert.equal(deviceType(req({ "User-Agent": "facebookexternalhit/1.1" })), "bot");
assert.equal(deviceType(req({ "User-Agent": "python-requests/2.31" })), "bot");
assert.equal(deviceType(req({ "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome" }, { asn: 16509 })), "bot");
assert.equal(deviceType(req({})), "bot");

// Token-Verschlüsselung
const enc = await encryptSecret(env, "EAAGm0PX4ZCpsBA-token");
assert.ok(enc.startsWith("v1:") && !enc.includes("EAAG"));
assert.equal(await decryptSecret(env, enc), "EAAGm0PX4ZCpsBA-token");
assert.equal(await decryptSecret({ ADMIN_SESSION_SECRET: "anderes-geheimnis-anderes-geheimnis" }, enc), null);

// Ereignis-Namen
assert.deepEqual(metaClickEvent("lead", "spotify"), { name: "Lead", custom: false });
assert.deepEqual(metaClickEvent("spotify_lead", "deezer"), { name: "ServiceClick", custom: true });
assert.deepEqual(metaClickEvent("custom", "spotify"), { name: "SpotifyClick", custom: true });
assert.equal(combineStatus({ status: "sent" }, { status: "error_400" }), "sent tt:error_400");
assert.equal(combineStatus(null, null), "disabled");

// Conversions API: Antwort und Fehlertext
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  assert.equal(body.data[0].event_id, "e1");
  assert.equal(body.test_event_code, "T1");
  assert.match(body.data[0].user_data.external_id[0], /^[0-9a-f]{64}$/);
  return new Response(JSON.stringify(url.includes("PIXELOK") ? { events_received: 1 } : { error: { message: "Invalid OAuth access token" } }), { status: url.includes("PIXELOK") ? 200 : 400 });
};
const cr = req({ "User-Agent": "x", Cookie: "sl_vid=abcdefgh-1234" }, { country: "DE" });
const ok = await sendCapiEvent(env, cr, U(), { eventName: "Lead", eventId: "e1", meta: { id: "PIXELOK", token: "t", testCode: "T1" } });
assert.equal(ok.status, "sent");
const no = await sendCapiEvent(env, cr, U(), { eventName: "Lead", eventId: "e1", meta: { id: "PIXELBAD", token: "t", testCode: "T1" } });
assert.equal(no.status, "error_400");
assert.match(no.detail, /OAuth/);
assert.equal((await sendCapiEvent(env, cr, U(), { eventName: "Lead", eventId: "e1", meta: { id: "1" } })).status, "disabled");

// Ampel
const st = (o) => ({ totals: { visits: 50, clicks: 10, consent_visits: 30, ...o.totals }, server_events: o.ev || [] });
assert.equal(judgeHealth(st({ ev: [{ status: "sent", n: 8 }] }), { meta: { id: "1", has_token: true } }).level, "green");
assert.equal(judgeHealth(st({ ev: [{ status: "error_400", n: 8 }] }), { meta: { id: "1", has_token: true } }).level, "red");
assert.equal(judgeHealth(st({ ev: [] }), {}, false).level, "grey");
assert.equal(judgeHealth(st({ totals: { visits: 0, clicks: 0 } }), { meta: { id: "1", has_token: true } }).level, "grey");
assert.equal(judgeHealth(st({ ev: [{ status: "no_consent", n: 10 }] }), { meta: { id: "1", has_token: true } }).level, "yellow");
// Einrichtungs-Prüfung: Lesen des Pixel-Namens verweigert, Testereignis geht trotzdem durch
globalThis.fetch = async (url, opts) => {
  if (url.includes("/events")) return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  return new Response(JSON.stringify({ error: { code: 100, message: "missing permissions" } }), { status: 400 });
};
const rq = new Request("https://rlsd.me/api/admin/x", { headers: { "User-Agent": "x" } });
const c1 = await checkMeta(env, rq, { id: "1930716454778055", token: "t".repeat(30) });
assert.equal(c1.ok, true);
globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 190, message: "Invalid OAuth" } }), { status: 400 });
const c2 = await checkMeta(env, rq, { id: "1930716454778055", token: "t".repeat(30) });
assert.equal(c2.ok, false);
assert.match(c2.message, /abgelaufen/);
globalThis.fetch = async () => new Response(JSON.stringify({ code: 0, message: "OK" }), { status: 200 });
const t1 = await checkTikTok(env, rq, { id: "C1AB2CD3EF4GH5IJ6KL7", token: "t".repeat(30) });
assert.equal(t1.ok, true);
globalThis.fetch = async () => new Response(JSON.stringify({ code: 40001, message: "Access token is invalid" }), { status: 200 });
const t2 = await checkTikTok(env, rq, { id: "C1AB2CD3EF4GH5IJ6KL7", token: "t".repeat(30) });
assert.equal(t2.ok, false);
console.log("tracking.test.mjs: alle Tests bestanden");
