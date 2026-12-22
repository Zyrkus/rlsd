// Bio-Baukasten: Prüfung der Blöcke, Darstellung der Seite und Klick-Weiterleitung je Block (Supabase wird nachgestellt)
import assert from "node:assert/strict";
import { sanitizeBlocks, embedInfo } from "../functions/_lib/blocks.js";
import { renderLanding, pickLang } from "../functions/_lib/render.js";
import { onRequestGet } from "../functions/[[path]].js";

const ID = "11111111-1111-4111-8111-111111111111";
const REL = "22222222-2222-4222-8222-222222222222";
const B1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const B3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

// Prüfung
const ok = sanitizeBlocks([
  { id: B1, kind: "custom_link", data: { label: "Tickets", url: "https://tickets.example/x", service: "tickets" } },
  { kind: "socials", data: { items: [{ service: "instagram", url: "https://instagram.com/a" }, { service: "tiktok", url: "javascript:alert(1)" }] } },
  { kind: "text", data: { text: "Hallo <b>Welt</b>" } },
]);
assert.equal(ok.errors.length, 0);
assert.equal(ok.blocks.length, 3);
assert.equal(ok.blocks[0].id, B1);
assert.equal(ok.blocks[1].data.items.length, 1, "unsichere Adresse wird verworfen");
const bad = sanitizeBlocks([{ kind: "custom_link", data: { label: "x", url: "http://unsicher.example" } }, { kind: "evil", data: {} }, { kind: "release", data: { link_id: "nein" } }]);
assert.equal(bad.errors.length, 3);

assert.deepEqual(sanitizeBlocks([{ kind: "release", data: { auto: true, count: 99 } }]).blocks[0].data, { auto: true, count: 24 });

// Embeds
assert.equal(embedInfo("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x").src, "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC");
assert.ok(embedInfo("https://youtu.be/dQw4w9WgXcQ").src.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"));
assert.equal(embedInfo("https://evil.example/embed/x"), null);
assert.equal(embedInfo("http://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"), null);
assert.equal(sanitizeBlocks([{ kind: "video", data: { url: "https://evil.example/x" } }]).errors.length, 1);
assert.equal(sanitizeBlocks([{ kind: "video", data: { url: "https://soundcloud.com/a/b", title: "Mix" } }]).blocks.length, 1);

// Darstellung
const link = {
  id: ID, type: "bio", title: "Treegarten", artist: "", cover_url: "", theme: { style: "minimal", scheme: "glass" }, settings: {}, workspaces: { slug: "tg" },
  link_destinations: [{ service: "spotify", url: "https://open.spotify.com/x", position: 0 }],
  link_shows: [],
  link_blocks: [
    { id: B1, position: 1, kind: "custom_link", data: { label: "Tickets <3", url: "https://t.example", service: "" }, visible: true },
    { id: B2, position: 0, kind: "socials", data: { items: [{ service: "instagram", url: "https://instagram.com/a" }, { service: "tiktok", url: "https://tiktok.com/@a" }] }, visible: true },
    { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", position: 5, kind: "video", data: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Neu" }, visible: true },
    { id: B3, position: 2, kind: "text", data: { text: "Versteckt" }, visible: false },
    { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", position: 3, kind: "release", data: { link_id: REL }, visible: true },
  ],
};
const html = renderLanding({ link, country: "DE", brand: "RLSD", query: new URLSearchParams("utm_source=ig"), releases: [], workspaceSlug: "tg", blockReleases: { [REL]: { id: REL, slug: "song", title: "Song", artist: "A", cover_url: "" } } });
assert.ok(html.includes(`/go/${ID}/block/${B1}?utm_source=ig`), "Link-Block läuft über /go");
assert.ok(html.includes(`/go/${ID}/block/${B2}/0`) && html.includes(`/go/${ID}/block/${B2}/1`), "Icons einzeln gezählt");
assert.ok(html.indexOf(`/block/${B2}/0`) < html.indexOf(`/block/${B1}`), "Reihenfolge nach position");
assert.ok(!html.includes("Versteckt"), "ausgeblendete Blöcke fehlen");
assert.ok(html.includes("Tickets &lt;3"), "Text wird maskiert");
assert.ok(!html.includes("open.spotify.com/x") && !html.includes('data-service="spotify"'), "alte Buttons entfallen im Baukasten");
assert.ok(html.includes("Song"), "Release-Karte");
const html2 = renderLanding({ link: { ...link, link_blocks: [{ id: B1, position: 0, kind: "release", data: { auto: true, count: 2 }, visible: true }] }, country: "DE", brand: "R", query: new URLSearchParams(), workspaceSlug: "tg", autoReleases: { [B1]: [{ slug: "a", title: "Eins" }, { slug: "b", title: "Zwei" }] } });
assert.ok(html2.includes(`/block/${B1}/0`) && html2.includes(`/block/${B1}/1`) && html2.includes("Zwei"), "automatische Release-Liste");
assert.ok(html.includes('data-embed="https://open.spotify.com/embed/track/') && html.includes('data-h="152"'), "Spotify-Embed");
assert.ok(!html.includes("<iframe"), "kein Player vor dem Antippen");

// Klick: Weiterleitung und Zählung mit block_id
const inserted = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const json = (b) => new Response(JSON.stringify(b), { status: 200 });
  if (u.includes("/link_blocks?")) {
    const id = /id=eq\.([0-9a-f-]+)/.exec(u)[1];
    const row = link.link_blocks.find((b) => b.id === id);
    return json(row ? [{ ...row, links: { settings: {}, workspace_id: "w1", status: "published" } }] : []);
  }
  if (u.includes("/links?") && u.includes("short_code")) return json([{ short_code: "abc234" }]);
  if (u.includes("/clicks")) { inserted.push(JSON.parse(opts.body)[0]); return new Response(null, { status: 201 }); }
  return json([]);
};
const pending = [];
const ctx = (path) => ({ request: new Request("https://rlsd.pages.dev" + path, { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } }), env: { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "k", ADMIN_SESSION_SECRET: "s" }, waitUntil: (p) => pending.push(p) });
let res = await onRequestGet(ctx(`/go/${ID}/block/${B2}/1`));
assert.equal(res.status, 302);
assert.equal(res.headers.get("Location"), "https://tiktok.com/@a");
await Promise.all(pending);
assert.equal(inserted.at(-1).block_id, B2);
assert.equal(inserted.at(-1).block_item, 1);
res = await onRequestGet(ctx(`/go/${ID}/block/${B3}`));
assert.notEqual(res.headers.get("Location"), "https://t.example", "unbekannter Block");
res = await onRequestGet(ctx(`/go/${ID}/block/dddddddd-dddd-4ddd-8ddd-dddddddddddd`));
assert.equal(res.headers.get("Location"), "/s/abc234");
// Sprache der Fan-Seiten
assert.equal(pickLang(""), "de");
assert.equal(pickLang("de-AT,en;q=0.8"), "de");
assert.equal(pickLang("fr-FR,de;q=0.5"), "en");
const en = renderLanding({ link, country: "US", brand: "R", query: new URLSearchParams(), workspaceSlug: "tg", lang: "en" });
assert.ok(en.includes('<html lang="en">') && en.includes(">Privacy</a>") && !en.includes("Datenschutz</a> ·"));
console.log("blocks.test.mjs ok");
