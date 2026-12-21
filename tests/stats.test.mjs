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
globalThis.fetch = async (url) => {
  const u = String(url);
  const body = u.includes("/links?") ? [{ id: "a", slug: "x", title: "X" }, { id: "b", slug: "y", title: "Y" }]
    : u.includes("link_stats_daily") ? daily.filter((r) => r.day >= u.match(/day=gte\.([\d-]+)/)[1]).slice(Number(u.match(/offset=(\d+)/)[1]))
    : u.includes("link_clicks_by_service_30d") ? [{ service: "spotify", clicks: 7 }, { service: "deezer", clicks: 2 }, { service: "spotify", clicks: 1 }]
    : u.includes("link_channels_30d") ? [{ channel_code: "01", visits: 3, clicks: 1 }, { channel_code: null, visits: 4, clicks: 0 }]
    : u.includes("/channels?") ? [{ code: "01", name: "Instagram" }] : [];
  return new Response(JSON.stringify(body), { status: 200 });
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x" };
const res = await (await statsWorkspace(env, { id: "w" }, new URLSearchParams("days=7"))).json();
assert.equal(res.daily.length, 7);
assert.deepEqual(res.totals, { visits: 15, clicks: 5, spotify_clicks: 3 });
assert.deepEqual(res.previous, { visits: 20, clicks: 8, spotify_clicks: 6 });
assert.equal(res.links[0].id, "a");
assert.deepEqual(res.services[0], { service: "spotify", clicks: 8 });
assert.equal(res.channels.find((c) => c.code === "01").name, "Instagram");
assert.equal(res.channels.find((c) => c.code === "").name, "Direkt / ohne Kanal");
const bad = await (await statsWorkspace(env, { id: "w" }, new URLSearchParams("days=5"))).json();
assert.equal(bad.days, 30);
console.log("stats.test.mjs: alle Tests bestanden");
