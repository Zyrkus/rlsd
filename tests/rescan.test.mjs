// Prüft den Nachzieh-Zeitplan und den Worker-Lauf (Supabase und Dienste sind simuliert).
import { nextRescan, runRescan } from "../functions/_lib/rescan.js";
const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) process.exitCode = 1; };
const iso = (s) => new Date(s);
const diffH = (a, b) => Math.round((new Date(a) - new Date(b)) / 3600e3);

// ---- Takt ----
const rel = { release_date: "2026-12-25", created_at: "2026-12-01T10:00:00Z" };
const T = (s) => iso(s);
ok(diffH(nextRescan(rel, 1, T("2026-12-21T10:00:00Z")), T("2026-12-21T10:00:00Z")) === 24, "Vor dem Release: täglich");
ok(nextRescan(rel, 1, T("2026-12-24T10:00:00Z")) === "2026-12-24T22:00:00.000Z", "Letzter Tag: genau zum Release-Start (00:00 Berlin)");
ok(diffH(nextRescan(rel, 1, T("2026-12-25T08:00:00Z")), T("2026-12-25T08:00:00Z")) === 1, "Release-Tag: stündlich");
ok(diffH(nextRescan(rel, 1, T("2026-12-28T08:00:00Z")), T("2026-12-28T08:00:00Z")) === 24, "Erste Woche danach: täglich");
ok(diffH(nextRescan(rel, 1, T("2027-01-10T08:00:00Z")), T("2027-01-10T08:00:00Z")) === 168, "Danach: wöchentlich");
ok(nextRescan(rel, 1, T("2027-02-15T08:00:00Z")) === null, "Nach rund fünf Wochen: Schluss");
ok(nextRescan({ created_at: "2026-12-20T00:00:00Z" }, 1, T("2026-12-21T00:00:00Z")) !== null, "Ohne Datum: wird trotzdem nachgezogen");
ok(nextRescan({ created_at: "2026-10-01T00:00:00Z" }, 1, T("2026-12-21T00:00:00Z")) === null, "Ohne Datum, alt: Schluss");

// ---- Worker-Lauf ----
const calls = [];
const LINK = { id: "L1", workspace_id: "W", type: "release", title: "Courtyard", artist: "Treegarten", upc: "882557257768", isrc: null,
  release_date: "2026-12-25", created_at: "2026-12-01T00:00:00Z", scan_attempts: 0, scan_found: [],
  link_destinations: [{ id: "d1", service: "spotify", country: null, position: 10 }, { id: "d2", service: "tidal", country: null, position: 20, }] };
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (url.includes("/rest/v1/links?select=")) return J([LINK]);
  if (url.includes("/rest/v1/release_cache?select=")) return J([]);
  if (url.includes("/rest/v1/release_cache")) { calls.push({ cache: JSON.parse(opts.body) }); return new Response("", { status: 201 }); }
  if (opts.method === "POST" && url.includes("/rest/v1/link_destinations")) { calls.push({ insert: JSON.parse(opts.body) }); return new Response("", { status: 201 }); }
  if (opts.method === "PATCH" && url.includes("/rest/v1/links")) { calls.push({ patch: JSON.parse(opts.body) }); return J([{}]); }
  if (url.includes("api.deezer.com/album/upc:")) return J({ id: 1, title: "Courtyard", upc: "882557257768", link: "https://www.deezer.com/album/1", artist: { name: "Treegarten" } });
  if (url.includes("itunes.apple.com/lookup?upc=")) return J({ results: [{ collectionViewUrl: "https://music.apple.com/de/album/courtyard-ep/6784840284?uo=4" }] });
  if (url.includes("googleapis.com/youtube")) return J({ items: [{ id: { playlistId: "OLAK5uy_z" }, snippet: { title: "Courtyard", channelTitle: "Treegarten - Topic" } }] });
  return new Response("nf", { status: 404 });
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "k", YOUTUBE_API_KEY: "y" };
const rep = await runRescan(env, { now: iso("2026-12-25T09:00:00Z") });
const ins = calls.find((c) => c.insert)?.insert || [];
const patch = calls.find((c) => c.patch)?.patch;
ok(ins.map((d) => d.service).sort().join(",") === "apple_music,deezer,itunes", "Trägt nur fehlende, sichere Dienste ein: " + ins.map((d) => d.service));
ok(!ins.some((d) => d.service === "spotify" || d.service === "tidal"), "Vorhandene Einträge bleiben unberührt");
ok(!ins.some((d) => d.service === "youtube_music"), "Namens-Treffer (YouTube) wird nicht automatisch eingetragen");
ok(patch.scan_found.some((f) => f.service === "youtube_music" && f.fuzzy), "…sondern als Vorschlag in scan_found gemerkt");
ok(patch.scan_attempts === 1 && patch.last_scan_at === "2026-12-25T09:00:00.000Z", "Scan-Status wird gespeichert");
ok(diffH(patch.rescan_at, "2026-12-25T09:00:00Z") === 1, "Nächster Lauf am Release-Tag in einer Stunde (YouTube Music fehlt noch)");
ok(patch.scan_missing.join(",") === "youtube_music", "Offen: " + patch.scan_missing);
ok(rep[0].found.length === 3, "Bericht: 3 neu gefunden");
