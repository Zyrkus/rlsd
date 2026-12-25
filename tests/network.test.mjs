// Label-Netzwerk: Auswahl des Releases, Anzeige, Ausnahmen für Anzeigen-Besucher und abgeschaltete Links.
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/[[path]].js";

let settings = {};
let account = null;
const own = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspace_id: "w1", slug: "song", type: "release", title: "Song", artist: "Anna", theme: {}, workspaces: { slug: "ws", name: "WS" }, link_destinations: [{ id: "1", service: "spotify", url: "https://open.spotify.com/album/1" }] };
const others = [
  { id: "2", workspace_id: "w1", slug: "mein-zweites", title: "Zweites", artist: "anna", release_date: "2026-12-01" },
  { id: "3", workspace_id: "w1", slug: "fremd", title: "Fremder Song", artist: "Ben", release_date: "2026-11-01" },
];
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b) => new Response(JSON.stringify(b), { status: 200 });
  const table = u.pathname.replace("/rest/v1/", "");
  if ((init.method || "GET") === "POST") return res([]);
  if (table === "links" && u.searchParams.get("slug") === "eq.song") return res([{ ...own, settings }]);
  if (table === "links" && u.searchParams.get("type")) return res(others);
  if (table === "workspaces") return res(u.searchParams.get("account_id") ? [{ id: "w1", slug: "ws" }] : [{ id: "w1", slug: "ws", name: "WS", account_id: account, accounts: account ? { name: "Das Label" } : null }]);
  return res([]);
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", ADMIN_PASSWORD: "pw-pw-pw-pw-pw-pw" };
const page = async (path) => {
  const pending = [];
  const r = await onRequestGet({ env, waitUntil: (p) => pending.push(p), request: new Request("https://t.test" + path, { headers: { "User-Agent": "Mozilla/5.0 (iPhone) Mobile" } }) });
  await Promise.all(pending);
  return r.text();
};

let html = await page("/ws/song");
assert.match(html, /Neu bei WS/);
assert.match(html, /href="\/ws\/fremd\?src=network"/);
assert.doesNotMatch(html, /mein-zweites/);
account = "acc";
assert.match(await page("/ws/song"), /Neu bei Das Label/);
assert.doesNotMatch(await page("/ws/song?utm_source=ig&utm_medium=paid"), /net-card/);
assert.doesNotMatch(await page("/ws/song?ttclid=1"), /net-card/);
settings = { hide_network: true };
assert.doesNotMatch(await page("/ws/song"), /net-card/);
console.log("network.test.mjs ok");
