// Prüft den Scanner mit Antworten, wie sie die echten Dienste am 18.12.2026 geliefert haben (Treegarten "Courtyard").
import { scan, detectInput, serviceFromUrl, parseSpotifyMeta } from "../functions/_lib/scan.js";
let calls = [];
const COURTYARD = { id: 1014411231, title: "Courtyard", upc: "882557257768", link: "https://www.deezer.com/album/1014411231",
  cover_xl: "https://cdn-images.dzcdn.net/c.jpg", label: "Treegarten", release_date: "2026-09-18", artist: { name: "Treegarten" } };
const TRACK = { id: 4114205581, title: "Backyard Trees", isrc: "QT6EC2660490", link: "https://www.deezer.com/track/4114205581",
  artist: { name: "Treegarten" }, album: { id: 1014411231, cover_xl: "https://cdn-images.dzcdn.net/c.jpg" } };
globalThis.fetch = async (url, opts = {}) => {
  url = String(url); calls.push(url);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (url.startsWith("https://open.spotify.com/oembed")) return J({ title: "Courtyard", thumbnail_url: "https://image-cdn-fa.spotifycdn.com/image/x" });
  if (url.startsWith("https://open.spotify.com/album/2s5t")) return new Response('<meta property="og:title" content="Listen to Courtyard - EP by Treegarten | Spotify"><meta property="og:description" content="Treegarten · EP · 2026 · 5 songs"><meta name="music:release_date" content="2026-09-18">');
  if (url.includes("api.deezer.com/album/upc:882557257768")) return J(COURTYARD);
  if (url.includes("api.deezer.com/album/upc:")) return J({ error: { type: "DataException" } });
  if (url.includes("api.deezer.com/track/isrc:QT6EC2660490")) return J(TRACK);
  if (url.includes("api.deezer.com/search/album?q=Treegarten%20Courtyard")) return J({ data: [{ id: 1014411231, title: "Courtyard", artist: { name: "Treegarten" } }] });
  if (url.includes("api.deezer.com/search/album")) return J({ data: [] });
  if (url.endsWith("api.deezer.com/album/1014411231")) return J(COURTYARD);
  if (url.endsWith("api.deezer.com/track/4114205581")) return J(TRACK);
  if (url.includes("itunes.apple.com/lookup?upc=882557257768")) return J({ resultCount: 1, results: [{ collectionName: "Courtyard - EP", artistName: "Treegarten", collectionViewUrl: "https://music.apple.com/de/album/courtyard-ep/6784840284?uo=4" }] });
  if (url.includes("itunes.apple.com")) return J({ resultCount: 0, results: [] });
  if (url.startsWith("https://auth.tidal.com")) return J({ access_token: "t", expires_in: 3600 });
  if (url.includes("openapi.tidal.com/v2/albums?filter[barcodeId]=882557257768")) return J({ data: [{ id: "479123456", type: "albums" }] });
  if (url.startsWith("https://accounts.spotify.com/api/token")) return J({ access_token: "s", expires_in: 3600 });
  if (url.includes("api.spotify.com/v1/search?q=upc%3A882557257768")) return J({ albums: { items: [{ name: "Courtyard", external_urls: { spotify: "https://open.spotify.com/album/2s5tnB1CTIEu5xAuzwTUK7?si=x" } }] } });
  if (url.includes("api.spotify.com/v1/search")) return J({ albums: { items: [] }, tracks: { items: [] } });
  if (url.includes("googleapis.com/youtube/v3/search") && url.includes("type=playlist")) return J({ items: [
    { id: { playlistId: "PLxxx" }, snippet: { title: "Courtyard", channelTitle: "Treegarten - Topic" } },
    { id: { playlistId: "OLAK5uy_abc" }, snippet: { title: "Courtyard", channelTitle: "Treegarten - Topic" } }] });
  if (url.includes("googleapis.com/youtube/v3/search")) return J({ items: [] });
  return new Response("not found", { status: 404 });
};
const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) process.exitCode = 1; };
const svcs = (r) => r.destinations.map((d) => d.service).join(",");

// Erkennung
ok(detectInput("https://open.spotify.com/intl-de/album/2s5tnB1CTIEu5xAuzwTUK7?si=x").value === "https://open.spotify.com/album/2s5tnB1CTIEu5xAuzwTUK7", "Spotify-Link mit intl-de und ?si wird bereinigt");
ok(detectInput("spotify:album:2s5tnB1CTIEu5xAuzwTUK7").kind === "spotify", "Spotify-URI erkannt");
ok(detectInput("882557257768").kind === "upc" && detectInput("QT6EC2660490").kind === "isrc", "UPC und ISRC erkannt");
ok(detectInput("Treegarten - Courtyard").kind === "text", "„Artist - Titel“ erkannt");
ok(detectInput("hallo").kind === "unknown", "Unsinn abgelehnt");
const hosts = { "https://music.apple.com/de/album/x/1": "apple_music", "https://music.youtube.com/playlist?list=OLAK": "youtube_music",
  "https://www.youtube.com/watch?v=1": "youtube", "https://music.amazon.de/albums/B0": "amazon_music", "https://www.amazon.de/dp/B0": null,
  "https://tidal.com/album/1": "tidal", "https://listen.tidal.com/album/1": "tidal", "https://soundcloud.com/a/b": "soundcloud",
  "https://www.beatport.com/release/x/1": "beatport", "https://x.bandcamp.com/album/y": "bandcamp", "https://www.eventim.de/x": "eventim",
  "https://www.instagram.com/treegarten": "instagram", "https://podcasts.apple.com/de/podcast/x/1": "apple_podcasts", "http://open.spotify.com/x": null };
ok(Object.entries(hosts).every(([u, s]) => serviceFromUrl(u) === s), "Dienst aus Link erkannt (" + Object.keys(hosts).length + " Fälle)");
ok(parseSpotifyMeta('<meta property="og:title" content="Listen to Wood &amp; Brick by Sign Beats, Treegarten | Spotify"><meta property="og:description" content="Sign Beats, Treegarten · Single · 2026 · 1 songs">').artist === "Sign Beats, Treegarten", "Spotify-Artist aus og:title (mehrere Artists, &amp;)");
ok(parseSpotifyMeta('<meta property="og:description" content="Treegarten · Courtyard · Song · 2026">').kind === "Song", "Spotify-Track erkannt");

// Spotify-Link ohne Schlüssel
let r = await scan(detectInput("https://open.spotify.com/album/2s5tnB1CTIEu5xAuzwTUK7"));
ok(r.title === "Courtyard" && r.artist === "Treegarten" && r.kind === "EP", "Spotify: Titel, Artist, Art");
ok(svcs(r) === "spotify,apple_music,deezer,itunes", "Spotify → Apple Music + Deezer gefunden: " + svcs(r));
ok(r.upc === "882557257768" && r.label === "Treegarten" && r.releaseDate === "2026-09-18", "UPC, Label, Datum über Deezer");
ok(r.destinations.find((d) => d.service === "apple_music").url === "https://music.apple.com/de/album/courtyard-ep/6784840284", "Apple-Link ohne ?uo=4");
ok(r.missing.map((m) => m.service).join(",") === "youtube_music,amazon_music,tidal,soundcloud", "Fehlende Dienste mit Such-Link: " + r.missing.map((m) => m.service));
ok(r.missing[0].search === "https://music.youtube.com/search?q=Treegarten%20Courtyard", "Such-Link korrekt");
ok(calls.every((c) => !/artist%3A|artist:"/.test(c)), "keine Deezer-Spezialsuche mehr (lieferte live 0 Treffer)");

// UPC allein
r = await scan(detectInput("882557257768"));
ok(svcs(r) === "apple_music,deezer,itunes" && r.title === "Courtyard", "UPC → Deezer + Apple + iTunes Store, Titel: " + svcs(r));
ok(r.destinations.find((d) => d.service === "itunes")?.url === "https://itunes.apple.com/de/album/courtyard-ep/6784840284?app=itunes", "iTunes-Store-Link aus Apple-Link abgeleitet");

// ISRC
r = await scan(detectInput("QT6EC2660490"));
ok(r.destinations.some((d) => d.service === "deezer") && r.upc === "882557257768", "ISRC → Deezer-Track + UPC des Albums");

// Deezer-Link als Start
r = await scan(detectInput("https://www.deezer.com/de/album/1014411231"));
ok(svcs(r) === "apple_music,deezer,itunes" && r.artist === "Treegarten", "Deezer-Link → Apple Music + iTunes");

// Text
r = await scan(detectInput("Treegarten - Courtyard"));
ok(svcs(r).includes("deezer") && svcs(r).includes("apple_music"), "„Treegarten - Courtyard“ → " + svcs(r));

// Mit kostenlosen Schlüsseln (TIDAL, Spotify, YouTube)
const KEYS = { TIDAL_CLIENT_ID: "a", TIDAL_CLIENT_SECRET: "b", SPOTIFY_CLIENT_ID: "c", SPOTIFY_CLIENT_SECRET: "d", YOUTUBE_API_KEY: "k" };
r = await scan(detectInput("882557257768"), { env: KEYS });
ok(svcs(r) === "spotify,apple_music,youtube_music,deezer,tidal,itunes", "UPC mit Schlüsseln: " + svcs(r));
ok(r.destinations.find((d) => d.service === "spotify").url === "https://open.spotify.com/album/2s5tnB1CTIEu5xAuzwTUK7", "Spotify per UPC, ohne ?si");
ok(r.destinations.find((d) => d.service === "spotify").fuzzy === undefined, "Spotify per UPC ist sicher (nicht fuzzy)");
ok(r.destinations.find((d) => d.service === "youtube_music").url === "https://music.youtube.com/playlist?list=OLAK5uy_abc", "YouTube Music: nur OLAK5uy-Album-Playlist");
ok(r.destinations.find((d) => d.service === "youtube_music").fuzzy === true && r.notes.some((n) => /prüfen: youtube_music/.test(n)), "YouTube Music als fuzzy markiert + Hinweis");
ok(r.destinations.find((d) => d.service === "tidal").url === "https://tidal.com/album/479123456", "TIDAL über eigenen Schlüssel");
ok(r.missing.map((m) => m.service).join(",") === "amazon_music,soundcloud", "Nur Amazon + SoundCloud mit Such-Link: " + r.missing.map((m) => m.service));

// Ohne Spotify-Schlüssel und Startlink ≠ Spotify: Hinweis
r = await scan(detectInput("882557257768"));
ok(!svcs(r).includes("spotify") && r.notes.some((n) => /Spotify-Schlüssel fehlt/.test(n)), "Hinweis, wenn Spotify nicht gefunden werden kann");

// Cache: sichere Treffer werden gemerkt, fuzzy nicht; beim nächsten Scan kommen sie ohne Anfrage
const store = {};
const cache = { get: async (u) => store[u] || null, set: async (u, v) => { store[u] = { ...(store[u] || {}), ...v }; } };
await scan(detectInput("882557257768"), { env: KEYS, cache });
ok(store["882557257768"]?.spotify && store["882557257768"]?.deezer && !store["882557257768"]?.youtube_music, "Cache: sichere Treffer ja, YouTube (fuzzy) nein: " + Object.keys(store["882557257768"] || {}));
calls = [];
r = await scan(detectInput("882557257768"), { env: KEYS, cache });
ok(r.sources.includes("Cache") && !calls.some((c) => c.includes("api.spotify.com/v1/search") || c.includes("itunes.apple.com/lookup")), "Zweiter Scan: Spotify/Apple kommen aus dem Cache, keine Anfrage");
