// Tests für Kurz-URLs und eigene Domains: Hilfsfunktionen und Routing mit Fake-Datenbank.
import assert from "node:assert/strict";
import { normalizeHost, validateCustomHost, validateShortCode, workspaceBase, clearHostCache, checkDns } from "../functions/_lib/domains.js";
import { onRequestGet } from "../functions/[[path]].js";

const env = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_KEY: "k", PUBLIC_BASE_URL: "https://rlsd.pages.dev", BRAND_NAME: "RLSD", ADMIN_PASSWORD: "x" };

// --- Hilfsfunktionen ---
assert.equal(normalizeHost("https://Link.Label.de/abc?x=1"), "link.label.de");
assert.equal(normalizeHost("link.label.de:8080"), "link.label.de");
assert.equal(normalizeHost("kein host"), null);
assert.equal(validateCustomHost(env, "label.de").error?.includes("Subdomain"), true);
assert.equal(validateCustomHost(env, "foo.pages.dev").error, "Diese Domain kann nicht verwendet werden.");
assert.equal(validateCustomHost(env, "rlsd.pages.dev").error, "Diese Domain kann nicht verwendet werden.");
assert.equal(validateCustomHost(env, "1.2.3.4").error, "Diese Domain kann nicht verwendet werden.");
assert.equal(validateCustomHost(env, "Link.Label.DE").host, "link.label.de");
assert.equal(validateShortCode("Abc-12").code, "abc-12");
assert.ok(validateShortCode("a").error);
assert.ok(validateShortCode("admin").error);
assert.ok(validateShortCode("s").error);
assert.equal(workspaceBase(env, [{ host: "a.b.de", status: "pending" }], "X"), "X");
assert.equal(workspaceBase(env, [{ host: "a.b.de", status: "active" }], "X"), "https://a.b.de");

// --- Fake-Datenbank hinter fetch ---
const WS = { id: "11111111-1111-4111-8111-111111111111", slug: "eins", name: "Eins", legal_name: null, imprint: null };
const WS2 = { id: "22222222-2222-4222-8222-222222222222", slug: "zwei", name: "Zwei" };
const link = (id, ws, slug, short) => ({
  id, slug, short_code: short, type: "release", title: "T-" + slug, artist: "A", cover_url: null, release_date: null, theme: {}, fallback_url: null,
  og_title: null, og_description: null, og_image: null, settings: {}, workspace_id: ws.id,
  workspaces: { slug: ws.slug, name: ws.name, legal_name: null, imprint_url: null, privacy_url: null, imprint: null },
  link_destinations: [{ id: "d1", service: "spotify", label: null, url: "https://open.spotify.com/x", country: null, position: 10 }], link_shows: [],
});
const LINKS = [link("a1", WS, "song", "abc234"), link("b1", WS2, "other", "xyz789")];
const ALIASES = [{ code: "old222", link_id: "a1" }];
const DOMAINS = [{ host: "link.eins.de", status: "active", workspaces: WS }, { host: "wartet.eins.de", status: "pending", workspaces: WS }];
const calls = [];

globalThis.fetch = async (u) => {
  const url = new URL(u);
  const table = url.pathname.split("/").pop();
  const q = url.searchParams;
  calls.push(table);
  const eq = (k) => (q.get(k) || "").replace(/^eq\./, "");
  let rows = [];
  if (table === "workspace_domains") rows = DOMAINS.filter((d) => d.host === eq("host") && d.status === eq("status"));
  else if (table === "link_short_aliases") rows = ALIASES.filter((a) => a.code === eq("code"));
  else if (table === "links") {
    rows = LINKS.filter((l) => (!q.get("short_code") || l.short_code === eq("short_code")) && (!q.get("id") || l.id === eq("id")) &&
      (!q.get("slug") || l.slug === eq("slug")) && (!q.get("workspaces.slug") || l.workspaces.slug === eq("workspaces.slug")));
  }
  return new Response(JSON.stringify(rows), { status: 200, headers: { "Content-Type": "application/json" } });
};

const get = async (host, path) => {
  const waits = [];
  const res = await onRequestGet({ request: new Request("https://" + host + path), env, waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return res;
};

// Haupt-Adresse: Kurz-URL, Alias, Kanal
let r = await get("rlsd.pages.dev", "/s/abc234");
assert.equal(r.status, 200);
assert.match(await r.text(), /T-song/);
r = await get("rlsd.pages.dev", "/s/old222");
assert.equal(r.status, 200, "alter Kurzcode bleibt gültig");
r = await get("rlsd.pages.dev", "/s/abc234/01");
assert.equal(r.status, 200);
r = await get("rlsd.pages.dev", "/s/nichtda");
assert.equal(r.status, 404);
r = await get("rlsd.pages.dev", "/eins/song");
assert.equal(r.status, 200);
assert.ok(!calls.includes("workspace_domains"), "Haupt-Adresse fragt keine Domains ab");

// Kundendomain
clearHostCache();
r = await get("link.eins.de", "/song");
assert.equal(r.status, 200, "Slug ohne Workspace-Präfix");
r = await get("link.eins.de", "/eins/song");
assert.equal(r.status, 200, "Präfix des eigenen Workspace geht weiter");
r = await get("link.eins.de", "/song/01");
assert.equal(r.status, 200, "Kanal-Link");
r = await get("link.eins.de", "/s/abc234");
assert.equal(r.status, 200, "Kurz-URL auf Kundendomain");
r = await get("link.eins.de", "/s/xyz789");
assert.equal(r.status, 404, "fremder Kurzcode auf Kundendomain");
r = await get("link.eins.de", "/zwei/other");
assert.equal(r.status, 404, "fremder Workspace auf Kundendomain");
r = await get("link.eins.de", "/");
assert.equal(r.status, 404, "Startseite der Kundendomain zeigt nicht die Marketing-Seite");

// Nicht aktive oder unbekannte Domain wird wie die Haupt-Adresse behandelt: Workspace-Präfix nötig
clearHostCache();
r = await get("wartet.eins.de", "/song");
assert.equal(r.status, 404);
r = await get("unbekannt.de", "/eins/song");
assert.equal(r.status, 200);

// Kurzdomain
env.SHORT_HOST = "rl.sd";
r = await get("rl.sd", "/abc234");
assert.equal(r.status, 200, "Kurzdomain: /{code}");
r = await get("rl.sd", "/abc234/01");
assert.equal(r.status, 200, "Kurzdomain: /{code}/{nn}");
r = await get("rl.sd", "/old222");
assert.equal(r.status, 200);
r = await get("rl.sd", "/eins/song");
assert.equal(r.status, 200, "Kurzdomain: lange Adresse /{workspace}/{song} geht auch");
r = await get("rl.sd", "/nichtda");
assert.equal(r.status, 404, "Kurzdomain: unbekannter Code");
r = await get("rl.sd", "/");
assert.equal(r.status, 200, "Kurzdomain: Startseite");
delete env.SHORT_HOST;

// DNS-Prüfung (DoH gemockt)
globalThis.fetch = async (u) => {
  const url = new URL(u);
  const name = url.searchParams.get("name"), type = url.searchParams.get("type");
  const ans = [];
  if (name === "ok.eins.de" && type === "CNAME") ans.push({ type: 5, data: "rlsd.pages.dev." });
  if (name === "proxied.eins.de" && type === "A") ans.push({ type: 1, data: "1.1.1.1" });
  if (name === "rlsd.pages.dev" && type === "A") ans.push({ type: 1, data: "1.1.1.1" });
  if (name === "falsch.eins.de" && type === "CNAME") ans.push({ type: 5, data: "anderswo.de." });
  return new Response(JSON.stringify({ Answer: ans }), { status: 200 });
};
assert.equal((await checkDns(env, "ok.eins.de")).ok, true);
assert.equal((await checkDns(env, "proxied.eins.de")).ok, true);
const bad = await checkDns(env, "falsch.eins.de");
assert.equal(bad.ok, false);
assert.deepEqual(bad.found, ["anderswo.de"]);

console.log("domains.test.mjs: alles ok");
