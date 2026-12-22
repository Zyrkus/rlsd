// Adressen der Fan-Seiten: Klick-Weiterleitung, Direktlinks, HEAD und kaputte Adressen.
import assert from "node:assert/strict";
import { onRequestGet, onRequestHead } from "../functions/[[path]].js";

const LINK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const writes = [];
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b) => new Response(JSON.stringify(b), { status: 200 });
  const table = u.pathname.replace("/rest/v1/", "");
  if ((init.method || "GET") === "POST") { writes.push(table); return res([]); }
  if (table === "link_destinations") return res([{ url: "https://open.spotify.com/album/1", country: null, links: { settings: {}, workspace_id: null } }]);
  if (table === "links" && u.searchParams.get("slug") === "eq.song") return res([{ id: LINK, slug: "song", type: "release", title: "Song", theme: {}, settings: {}, workspaces: { slug: "ws", name: "WS" }, link_destinations: [{ id: "1", service: "spotify", url: "https://open.spotify.com/album/1" }] }]);
  return res([]);
};

const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x", ADMIN_PASSWORD: "pw-pw-pw-pw-pw-pw" };
const pending = [];
const ctx = (path, method = "GET") => ({ env, waitUntil: (p) => pending.push(p), request: new Request("https://t.test" + path, { method, headers: { "User-Agent": "Mozilla/5.0 (iPhone) Mobile" } }) });
const go = async (path, fn = onRequestGet, method) => { const r = await fn(ctx(path, method)); await Promise.all(pending.splice(0)); return r; };

// Klick auf einen Dienst führt zum Dienst und wird gezählt
let r = await go(`/go/${LINK}/spotify`);
assert.equal(r.headers.get("Location"), "https://open.spotify.com/album/1");
assert.deepEqual(writes, ["clicks"]);

// Direktlink …/spotify läuft über die Klick-Adresse
r = await go("/ws/song/spotify");
assert.match(r.headers.get("Location"), new RegExp(`^/go/${LINK}/spotify`));

// HEAD: gleiche Antwort, aber nichts gezählt
writes.length = 0;
r = await go("/ws/song", onRequestHead, "HEAD");
assert.equal(r.status, 200);
assert.equal(await r.text(), "");
assert.equal((await go(`/go/${LINK}/spotify`, onRequestHead, "HEAD")).status, 302);
assert.deepEqual(writes, []);

// Kaputt kodierte Adresse: 404 statt Absturz
assert.equal((await go("/%E0%A4%A")).status, 404);
console.log("routes.test.mjs ok");
