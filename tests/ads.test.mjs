// Werbung: nur Superadmin, alles pausiert, Regeln pausieren nur eigene aktive Kampagnen (Supabase und Meta nachgestellt)
import assert from "node:assert/strict";
import { judge, campaignPayloads, createCampaign, checkWorkspace, tick } from "../functions/_lib/ads.js";
import { encryptSecret } from "../functions/_lib/tracking.js";

const rules = { max_cost_per_fan: 1, min_spend: 10, max_total: 100 };
assert.equal(judge({ spend: 5, fans: 0 }, rules).pause, false);
assert.equal(judge({ spend: 10, fans: 0 }, rules).pause, true);
assert.equal(judge({ spend: 20, fans: 40 }, rules).pause, false);
assert.equal(judge({ spend: 20, fans: 10 }, rules).pause, true);
assert.equal(judge({ spend: 100, fans: 1000 }, rules).pause, true);

const base = { name: "x", pixelId: "1", daily: 5.5, countries: ["DE"], ageMin: 18, ageMax: 45, dsaName: "Z" };
for (const goal of ["traffic", "conversions"]) {
  const p = campaignPayloads({ ...base, goal, clickEvent: "custom" });
  assert.equal(p.campaign.status, "PAUSED");
  assert.equal(p.adset.status, "PAUSED");
  assert.equal(p.adset.daily_budget, 550);
}
assert.equal(campaignPayloads({ ...base, goal: "conversions", clickEvent: "lead" }).adset.promoted_object.custom_event_type, "LEAD");

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_KEY: "k", ADMIN_SESSION_SECRET: "s" };
const account = { workspace_id: "w", ad_account_id: "123456", page_id: "654321", token_enc: await encryptSecret(env, "t"), currency: "EUR", dsa_name: "Z", auto_pause: true, ...rules };
const db = { ad_accounts: [account], ad_campaigns: [], ad_log: [], clicks: [] };
const meta = [];
let failStep = null;
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b, status = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status });
  const method = init.method || "GET";
  if (u.hostname === "graph.facebook.com") {
    const path = u.pathname.split("/").slice(2).join("/");
    const body = Object.fromEntries(new URLSearchParams(init.body || ""));
    meta.push({ method, path, body });
    if (failStep && path.endsWith(failStep)) return res({ error: { message: "kaputt" } }, 400);
    if (method === "GET") return res({ data: ["c-on", "c-off"].map((id) => ({ id, status: id === "c-off" ? "PAUSED" : "ACTIVE", insights: { data: [{ spend: "25" }] } })) });
    if (path.endsWith("adimages")) return res({ images: { a: { hash: "h" } } });
    return res({ id: "c1" });
  }
  const table = u.pathname.replace("/rest/v1/", "");
  if (method === "GET") return res(db[table] || []);
  if (method === "PATCH") return res(table === "ad_accounts" ? db.ad_accounts : []);
  const rows = JSON.parse(init.body).map((r, i) => ({ id: "r" + i, ...r }));
  db[table].push(...rows);
  return res(rows, 201);
};

const body = { goal: "traffic", daily_budget: "5", countries: ["DE", "XX"], text: "t", headline: "h", image: "A".repeat(2000) };
const link = { id: "l", slug: "song", title: "Song" };
await createCampaign(env, { id: "w" }, link, "https://rlsd.me/abc", body, { meta: null });
assert.ok(meta.every((m) => m.body.status !== "ACTIVE"));
assert.match(meta.find((m) => m.path.endsWith("adcreatives")).body.object_story_spec, /utm_medium=paid/);
assert.equal(db.ad_campaigns.length, 1);
await assert.rejects(createCampaign(env, { id: "w" }, link, "u", { ...body, daily_budget: "101" }, { meta: null }), /Tagesbudget/);

// Mit Video: video_data mit Titelbild statt link_data
meta.length = 0;
await createCampaign(env, { id: "w" }, link, "https://rlsd.me/abc", { ...body, video_id: "1234567" }, { meta: null });
const spec = JSON.parse(meta.find((m) => m.path.endsWith("adcreatives")).body.object_story_spec);
assert.equal(spec.video_data.video_id, "1234567");
assert.equal(spec.video_data.image_hash, "h");
assert.ok(!spec.link_data);
await assert.rejects(createCampaign(env, { id: "w" }, link, "u", { ...body, video_id: "../x" }, { meta: null }), /ungültig/);
db.ad_campaigns.pop();

// Fehler mitten im Anlegen: die halbe Kampagne wird entfernt
meta.length = 0; failStep = "adsets";
await assert.rejects(createCampaign(env, { id: "w" }, link, "u", body, { meta: null }), /kaputt/);
assert.equal(meta.at(-1).method, "DELETE");
failStep = null;

// Prüfen ohne apply ändert nichts, mit apply wird nur die aktive Kampagne pausiert
db.ad_campaigns = [{ id: "a", workspace_id: "w", link_id: "l", utm: "u", meta_campaign_id: "c-on" }, { id: "b", workspace_id: "w", link_id: "l", utm: "v", meta_campaign_id: "c-off" }];
meta.length = 0;
let r = await checkWorkspace(env, account);
assert.equal(r[0].would_pause, true);
assert.ok(meta.every((m) => m.method === "GET"));
meta.length = 0;
assert.equal(await tick(env), 1);
assert.deepEqual(meta.filter((m) => m.method === "POST").map((m) => [m.path, m.body.status]), [["c-on", "PAUSED"]]);

// Nur der Superadmin kommt an die Werbung
const { onRequest } = await import("../functions/api/admin/[[path]].js");
const anon = await onRequest({ request: new Request("https://rlsd.me/api/admin/workspaces/x/ads"), env });
assert.equal(anon.status, 401);
// Stock-Suche: ohne Schlüssel keine Anfrage, mit Schlüssel laufen die Bilder über den Proxy
const { stockSearch } = await import("../functions/_lib/ads.js");
assert.deepEqual(await stockSearch(env, "meer", (u) => u), { configured: false, photos: [] });
globalThis.fetch = async () => new Response(JSON.stringify({ photos: [{ src: { medium: "https://i/m", large2x: "https://i/l" }, photographer: "A", url: "https://p/1", alt: "x" }] }));
const found = await stockSearch({ PEXELS_API_KEY: "k" }, "meer", (u) => "/img/" + u);
assert.equal(found.photos[0].full, "/img/https://i/l");
console.log("ads ok");
