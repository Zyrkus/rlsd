// Pre-Release ohne Freigabe der Dienste: Button-Beschriftungen, Kalender-Erinnerung, Countdown-Ende, Link-Tausch.
import assert from "node:assert/strict";
import { preAction, isSpotifyPrerelease, todayIn, icsFile } from "../functions/_lib/presave.js";
import { renderLanding } from "../functions/_lib/render.js";
import { onRequestGet } from "../functions/[[path]].js";

const SP = "https://open.spotify.com/prerelease/4abc?si=1";
const AM = "https://music.apple.com/de/album/x/1";
assert.ok(isSpotifyPrerelease(SP) && !isSpotifyPrerelease("https://evil.test/prerelease/1"));
assert.equal(preAction("spotify", SP), "Pre-Save");
assert.equal(preAction("apple_music", AM), "Pre-Add");
assert.equal(preAction("spotify", "https://open.spotify.com/artist/1"), "Follow");
assert.equal(preAction("deezer", "https://www.deezer.com/de/album/1"), "Open");

// 23:30 UTC ist in Berlin schon der nächste Tag
const late = new Date("2026-12-31T23:30:00Z");
assert.equal(todayIn("Europe/Berlin", late), "2027-01-01");
assert.equal(todayIn("America/New_York", late), "2026-12-31");
assert.equal(todayIn("kaputt", late), "2027-01-01");

const ics = icsFile({ uid: "1", title: "A, B; C", day: "2026-12-31", url: "https://t.test/ws/s", now: late });
assert.ok(ics.includes("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101"));
assert.ok(ics.includes("SUMMARY:A\\, B\\; C"));

const link = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", slug: "song", type: "prerelease", title: "Song", artist: "A", release_date: "2099-01-01", theme: {}, settings: {}, workspaces: { slug: "ws", name: "WS" },
  link_destinations: [{ id: "1", service: "spotify", url: SP }, { id: "2", service: "apple_music", url: AM }] };
const page = (l) => renderLanding({ link: l, brand: "RLSD", query: new URLSearchParams(), pageUrl: "https://t.test/ws/song" });
let html = page(link);
for (const s of ["Pre-Save", "Pre-Add", "Jetzt vormerken", `/go/cal/${link.id}`, "calendar.google.com", "data-release"]) assert.ok(html.includes(s), s);
html = page({ ...link, release_date: "2020-01-01" });
assert.ok(!html.includes("Pre-Save") && !html.includes("/go/cal/") && html.includes(">Play<"));

// Kalender-Datei
const patches = [];
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(input);
  const res = (b) => new Response(JSON.stringify(b), { status: 200 });
  const table = u.pathname.replace("/rest/v1/", "");
  if (u.host === "api.deezer.com") return res({ error: {} });
  if (init.method === "PATCH") { patches.push([table, JSON.parse(init.body)]); return res([{}]); }
  if (init.method === "POST") { return res([]); }
  if (table === "links") return res([link]);
  return res([]);
};
const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "sb_secret_x" };
const r = await onRequestGet({ env, waitUntil() {}, request: new Request(`https://t.test/go/cal/${link.id}?ch=ig`) });
assert.match(r.headers.get("Content-Type"), /text\/calendar/);
assert.ok((await r.text()).includes("URL:https://t.test/ws/song/ig"));
assert.equal((await onRequestGet({ env, waitUntil() {}, request: new Request("https://t.test/go/cal/x") })).status, 404);
console.log("presave.test.mjs ok");
