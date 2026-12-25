// Artist-Report: nur mit gültigem Schlüssel, nur die Links des Artists, nur Summen.
import assert from "node:assert/strict";
import { artistList, matchesArtist, newToken, TOKEN } from "../functions/_lib/report.js";
import { onRequestGet } from "../functions/report/[token].js";

assert.match(newToken(), TOKEN);
assert.ok(matchesArtist("Treegarten x Kazhooæl", "kazhooæl"));
assert.ok(!matchesArtist("Simon & Garfunkel", "Simon"));
assert.deepEqual(artistList([{ artist: "A x B" }, { artist: "a" }, { artist: null }]), [{ name: "A", links: 2 }, { name: "B", links: 1 }]);

const token = newToken(), rpcArgs = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), res = (b) => new Response(JSON.stringify(b), { status: 200 });
  const table = u.pathname.replace("/rest/v1/", "");
  if (table === "report_links") return res(u.searchParams.get("token") === `eq.${token}` ? [{ artist: "Ben", workspaces: { id: "w", name: "Label <X>" } }] : []);
  if (table === "links") return res([{ id: "1", slug: "a", title: "Song <b>", artist: "Ben" }, { id: "2", slug: "b", title: "Fremd", artist: "Andere" }]);
  if (table === "channels") return res([{ code: "ig", name: "Instagram Story" }]);
  if (table === "rpc/rlsd_breakdown") {
    rpcArgs.push(JSON.parse(init.body));
    return res({
      totals: { visits: 10, clicks: 4 }, daily: [], links: [{ link_id: "1", visits: 10, clicks: 4 }],
      sources: [{ channel_code: "ig", source: "instagram", visits: 6, clicks: 3 }, { channel_code: "", source: "direct", visits: 4, clicks: 1 }],
      services: [{ service: "spotify", clicks: 4 }], campaigns: [], countries: [{ country: "DE", visits: 10, clicks: 4 }], devices: [],
      referrers: [{ host: "geheim.example", visits: 1 }],
    });
  }
  return res([]);
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", BRAND_NAME: "RLSD" };
const get = (t, q = "") => onRequestGet({ env, params: { token: t }, request: new Request(`https://t.test/report/${t}${q}`) });

assert.equal((await get("kurz")).status, 404);
assert.equal((await get(newToken())).status, 404);
assert.equal(rpcArgs.length, 0);

const res = await get(token, "?t=7");
const html = await res.text();
assert.equal(res.status, 200);
assert.equal(res.headers.get("Cache-Control"), "private, no-store");
assert.deepEqual(rpcArgs[0].p_links, ["1"], "nur Links des Artists");
assert.match(html, /Am meisten Klicks brachte Instagram Story: 75 %/);
assert.match(html, /Song &lt;b&gt;/);
assert.match(html, /Label &lt;X&gt;/);
assert.ok(!html.includes("geheim.example") && !html.includes("Fremd"));
assert.equal((html.match(/<i style="height/g) || []).length, 7);
console.log("report: ok");
