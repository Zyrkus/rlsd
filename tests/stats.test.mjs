// Dashboard-Auswertung: Zeiträume, Vergleich mit davor, Summen (Supabase wird nachgestellt)
import assert from "node:assert/strict";
import { statsWorkspace } from "../functions/api/admin/[[path]].js";

const DAY = 864e5, d = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const daily = [
  { link_id: "a", day: d(0), visits: 10, clicks: 4, spotify_clicks: 3 },
  { link_id: "b", day: d(2), visits: 5, clicks: 1, spotify_clicks: 0 },
  { link_id: "a", day: d(9), visits: 20, clicks: 8, spotify_clicks: 6 }, // davor (bei 7 Tagen)
  { link_id: "a", day: d(200), visits: 99, clicks: 99, spotify_clicks: 99 }, // außerhalb
];
let rpcCalls = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("/rpc/rlsd_breakdown")) {
    const b = JSON.parse(opts.body);
    rpcCalls.push(b);
    const prev = !!b.p_until;
    return new Response(JSON.stringify(prev
      ? { totals: { visits: 20, visitors: 15, clicks: 8, clickers: 5, spotify_clicks: 6, consent_visits: 0 }, daily: [], links: [], sources: [], services: [], campaigns: [], countries: [], devices: [], referrers: [], server_events: [] }
      : { totals: { visits: 15, visitors: 9, clicks: 5, clickers: 4, spotify_clicks: 3, consent_visits: 6 },
          daily: [{ day: d(0), visits: 10, visitors: 6, clicks: 4, spotify_clicks: 3 }, { day: d(2), visits: 5, visitors: 3, clicks: 1, spotify_clicks: 0 }],
          links: [{ link_id: "a", visits: 10, visitors: 6, clicks: 4, spotify_clicks: 3 }, { link_id: "b", visits: 5, visitors: 3, clicks: 1, spotify_clicks: 0 }],
          sources: [{ channel_code: "ig", source: "instagram", visits: 3, visitors: 2, clicks: 1 }, { channel_code: "", source: "meta_ads", visits: 8, visitors: 5, clicks: 3 }, { channel_code: "", source: "direct", visits: 4, visitors: 2, clicks: 1 }],
          services: [{ service: "spotify", clicks: 8 }, { service: "deezer", clicks: 2 }],
          campaigns: [{ utm_campaign: "herbst", visits: 8, clicks: 3 }], countries: [{ country: "DE", visits: 12, clicks: 4 }], devices: [{ device: "mobile", visits: 14, clicks: 5 }],
          referrers: [{ host: "l.instagram.com", visits: 3 }], server_events: [{ status: "sent", n: 3 }, { status: "no_consent", n: 2 }] }), { status: 200 });
  }
  const body = u.includes("/links?") ? [{ id: "a", slug: "x", title: "X" }, { id: "b", slug: "y", title: "Y" }]
    : u.includes("/channels?") ? [{ code: "ig", name: "Instagram" }] : [];
  return new Response(JSON.stringify(body), { status: 200 });
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x" };
const res = await (await statsWorkspace(env, { id: "w" }, new URLSearchParams("days=7"))).json();
assert.equal(res.daily.length, 7);
assert.equal(res.daily[6].visitors, 6);
assert.deepEqual({ v: res.totals.visits, u: res.totals.visitors, c: res.totals.clicks, s: res.totals.spotify_clicks }, { v: 15, u: 9, c: 5, s: 3 });
assert.equal(res.previous.visits, 20);
assert.equal(res.links[0].id, "a");
assert.deepEqual(res.services[0], { service: "spotify", clicks: 8 });
assert.equal(res.sources.find((r) => r.code === "ig").name, "Instagram");
assert.equal(res.sources.find((r) => r.key === "meta_ads").name, "Meta Ads");
assert.equal(res.channels.find((c) => c.code === "ig").name, "Instagram");
assert.equal(res.channels.find((c) => c.code === "").name, "Direkt / ohne Kanal");
assert.equal(res.channels.find((c) => c.code === "").visits, 12);
assert.equal(res.campaigns[0].name, "herbst");
assert.equal(rpcCalls.length, 2);
const bad = await (await statsWorkspace(env, { id: "w" }, new URLSearchParams("days=5"))).json();
assert.equal(bad.days, 30);
console.log("stats.test.mjs: alle Tests bestanden");
