// Scanner: findet zu einem Release die Links auf allen Diensten.
//
// Eingabe: beliebiger Dienst-Link (Spotify, Apple Music, Deezer, TIDAL, YouTube …), UPC, ISRC oder "Artist - Titel".
//
// Alles läuft ohne laufende Kosten. Leitschlüssel ist der UPC (Release) – ISRC nur für einzelne Songs.
//
// Quellen
//   ohne Schlüssel (immer aktiv):  Spotify-Seite/oEmbed, Deezer-API, iTunes-Lookup (Apple Music)
//   mit kostenlosem Schlüssel:     TIDAL (TIDAL_CLIENT_ID / TIDAL_CLIENT_SECRET)
//                                  Spotify-Suche per UPC/ISRC (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET)
//                                  YouTube Music über die YouTube Data API (YOUTUBE_API_KEY, ca. 100 Suchen pro Tag)
// Treffer aus reiner Namenssuche sind mit fuzzy: true markiert und sollten im Editor kurz geprüft werden.
// Optionaler Cache (opts.cache) merkt sich gefundene Links je UPC und spart Anfragen bei erneuten Scans.
// Was nicht gefunden wird, kommt mit einem fertigen Such-Link zurück (ein Klick, Link kopieren, einfügen).

const TIMEOUT = 7000;
const UA = "Mozilla/5.0 (compatible; RLSD-Scanner/1.0)";

// Letzter Fehler je Host – landet als Hinweis im Scan-Ergebnis, damit Ausfälle sichtbar werden
const lastError = {};
// Apple lehnt ungewöhnliche Kennungen teils ab – dort mit üblicher Browser-Kennung anfragen
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
async function request(url, opts = {}) {
  const host = new URL(url).hostname;
  const ua = /apple\.com$/.test(host) ? BROWSER_UA : UA;
  try {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT), headers: { "User-Agent": ua, ...(opts.headers || {}) } });
    if (!res.ok) lastError[host] = `HTTP ${res.status}`;
    return res.ok ? res : null;
  } catch (e) {
    lastError[host] = e?.name === "TimeoutError" ? "Zeitüberschreitung" : "nicht erreichbar";
    return null;
  }
}
const getJson = async (url, opts) => (await request(url, { ...opts, headers: { Accept: "application/json", ...(opts?.headers || {}) } }))?.json().catch(() => null) ?? null;
const getText = async (url) => (await request(url))?.text().catch(() => null) ?? null;

// Apple blockt Cloudflare-Adressen. Deshalb läuft iTunes (Lookup/Suche) wenn möglich über die Supabase-Funktion
// "itunes-proxy" (nur Lookup/Search, Zugriff mit dem Service-Schlüssel); schlägt das fehl, direkt versuchen.
async function itunes(env, path, params) {
  const qs = new URLSearchParams(params).toString();
  if (env?.SUPABASE_URL && env?.SUPABASE_SERVICE_KEY) {
    const j = await getJson(`${env.SUPABASE_URL}/functions/v1/itunes-proxy?path=${path}&${qs}`, {
      headers: { Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` },
    });
    if (j) return j;
  }
  return getJson(`https://itunes.apple.com/${path}?${qs}`);
}

export const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*[-–(\[]\s*(ep|single|album|deluxe.*|remaster.*)\s*[)\]]?\s*$/i, "")
    .replace(/[^a-z0-9]/g, "");
const firstArtist = (a) => String(a || "").split(/,| & | feat\.? | ft\.? | x /i)[0].trim();

// ---------- Dienst eines Links erkennen (auch fürs manuelle Einfügen) ----------
const HOSTS = [
  [/(^|\.)open\.spotify\.com$|^spotify\.link$/, "spotify"],
  [/(^|\.)podcasts\.apple\.com$/, "apple_podcasts"],
  [/(^|\.)music\.apple\.com$|(^|\.)itunes\.apple\.com$/, "apple_music"],
  [/(^|\.)music\.youtube\.com$/, "youtube_music"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"],
  [/(^|\.)deezer\.com$|^deezer\.page\.link$|^link\.deezer\.com$/, "deezer"],
  [/(^|\.)music\.amazon\.[a-z.]+$|^amazon\.[a-z.]+$|^www\.amazon\.[a-z.]+$/, "amazon_music"],
  [/(^|\.)tidal\.com$/, "tidal"],
  [/(^|\.)soundcloud\.com$|^on\.soundcloud\.com$/, "soundcloud"],
  [/(^|\.)beatport\.com$/, "beatport"],
  [/(^|\.)traxsource\.com$/, "traxsource"],
  [/(^|\.)bandcamp\.com$/, "bandcamp"],
  [/(^|\.)pandora\.com$/, "pandora"],
  [/(^|\.)audiomack\.com$/, "audiomack"],
  [/(^|\.)napster\.com$/, "napster"],
  [/(^|\.)shazam\.com$/, "shazam"],
  [/(^|\.)pocketcasts\.com$|^pca\.st$/, "pocket_casts"],
  [/(^|\.)overcast\.fm$/, "overcast"],
  [/(^|\.)castbox\.fm$/, "castbox"],
  [/(^|\.)podcastaddict\.com$/, "podcast_addict"],
  [/(^|\.)audible\.[a-z.]+$/, "audible"],
  [/(^|\.)bandsintown\.com$/, "bandsintown"],
  [/(^|\.)songkick\.com$/, "songkick"],
  [/(^|\.)ticketmaster\.[a-z.]+$/, "ticketmaster"], [/(^|\.)eventim(-light)?\.[a-z.]+$/, "eventim"],
  [/(^|\.)eventim\.[a-z.]+$|(^|\.)reservix\.de$|(^|\.)dice\.fm$|(^|\.)tixforgigs\.com$/, "tickets"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)facebook\.com$|^fb\.me$/, "facebook"],
  [/(^|\.)x\.com$|(^|\.)twitter\.com$/, "x"],
  [/(^|\.)threads\.(net|com)$/, "threads"],
  [/(^|\.)snapchat\.com$/, "snapchat"],
  [/(^|\.)twitch\.tv$/, "twitch"],
  [/(^|\.)discord\.(gg|com)$/, "discord"],
  [/(^|\.)patreon\.com$/, "patreon"],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, "whatsapp"],
];

export function serviceFromUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    if (/(^|\.)amazon\./.test(host) && !/music/.test(host + u.pathname)) return null; // normale Amazon-Seiten sind kein Musik-Link
    for (const [re, svc] of HOSTS) if (re.test(host)) return svc;
    return null;
  } catch {
    return null;
  }
}

export function detectInput(raw) {
  const s = String(raw || "").trim();
  const spUri = /^spotify:(album|track|playlist):([A-Za-z0-9]+)$/.exec(s);
  if (spUri) return { kind: "spotify", value: `https://open.spotify.com/${spUri[1]}/${spUri[2]}` };
  if (/^https:\/\//.test(s)) {
    const svc = serviceFromUrl(s);
    if (svc === "spotify") return { kind: "spotify", value: s.split("?")[0].replace(/\/intl-[a-z-]+\//, "/") };
    if (svc) return { kind: "url", service: svc, value: s };
    return { kind: "unknown", value: s };
  }
  const digits = s.replace(/[\s-]/g, "");
  if (/^\d{12,14}$/.test(digits)) return { kind: "upc", value: digits };
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i.test(digits)) return { kind: "isrc", value: digits.toUpperCase() };
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(s);
  if (m) return { kind: "text", artist: m[1].trim(), title: m[2].trim(), value: s };
  return { kind: "unknown", value: s };
}

// ---------- Spotify: Metadaten aus der öffentlichen Seite ----------
const decode = (t) => t.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const meta = (html, prop) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]+content="([^"]*)"`, "i");
  const re2 = new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${prop}"`, "i");
  const m = re.exec(html || "") || re2.exec(html || "");
  return m ? decode(m[1]) : null;
};

// og:title: "Listen to Courtyard - EP by Treegarten | Spotify" / "Courtyard - EP - Album by Treegarten | Spotify"
// og:description: "Treegarten · EP · 2026 · 5 songs" (Album) bzw. "Treegarten · Courtyard · Song · 2026" (Track)
export function parseSpotifyMeta(html) {
  const out = {};
  const title = meta(html, "og:title");
  const by = title && /\bby (.+?)\s*\|\s*Spotify\s*$/i.exec(title);
  if (by) out.artist = by[1].trim();
  const desc = meta(html, "og:description");
  if (desc) {
    const parts = desc.split(" · ").map((x) => x.trim());
    const kinds = ["Single", "EP", "Album", "Song", "Compilation"];
    const k = parts.findIndex((x) => kinds.includes(x));
    if (k >= 0) {
      out.kind = parts[k];
      if (!out.artist && k >= 1) out.artist = parts[0].replace(/^Listen to .*? on Spotify\.\s*/i, "");
      const y = parts.slice(k + 1).find((x) => /^\d{4}$/.test(x));
      if (y) out.year = y;
    }
  }
  const rd = meta(html, "music:release_date");
  if (rd) out.releaseDate = rd.slice(0, 10);
  return out;
}

// ---------- Such-Links für den manuellen Weg ----------
const SEARCH = {
  spotify: (q) => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
  apple_music: (q) => `https://music.apple.com/de/search?term=${encodeURIComponent(q)}`,
  youtube_music: (q) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
  deezer: (q) => `https://www.deezer.com/search/${encodeURIComponent(q)}`,
  amazon_music: (q) => `https://music.amazon.de/search/${encodeURIComponent(q)}`,
  tidal: (q) => `https://tidal.com/search?q=${encodeURIComponent(q)}`,
  soundcloud: (q) => `https://soundcloud.com/search?q=${encodeURIComponent(q)}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  beatport: (q) => `https://www.beatport.com/search?q=${encodeURIComponent(q)}`,
  bandcamp: (q) => `https://bandcamp.com/search?q=${encodeURIComponent(q)}`,
};
// Dienste, die der Scanner mit den gesetzten Schlüsseln selbst finden kann (für "fertig gescannt")
export const autoServices = (env = {}) => [
  "deezer", "apple_music", "itunes",
  ...(env.TIDAL_CLIENT_ID && env.TIDAL_CLIENT_SECRET ? ["tidal"] : []),
  ...(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET ? ["spotify"] : []),
  ...(env.YOUTUBE_API_KEY ? ["youtube_music"] : []),
];
export const CORE_SERVICES = ["spotify", "apple_music", "youtube_music", "deezer", "amazon_music", "tidal", "soundcloud"];

// ---------- Optionale Quellen ----------
let tidalToken = null; // { value, exp } – im Worker-Speicher zwischengespeichert
async function tidal(env, path) {
  if (!env?.TIDAL_CLIENT_ID || !env?.TIDAL_CLIENT_SECRET) return null;
  if (!tidalToken || tidalToken.exp < Date.now() + 60000) {
    const res = await request("https://auth.tidal.com/v1/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(`${env.TIDAL_CLIENT_ID}:${env.TIDAL_CLIENT_SECRET}`),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const t = await res?.json().catch(() => null);
    if (!t?.access_token) return null;
    tidalToken = { value: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
  }
  return getJson(`https://openapi.tidal.com/v2/${path}`, {
    headers: { Authorization: `Bearer ${tidalToken.value}`, Accept: "application/vnd.api+json" },
  });
}

// Spotify: Suche per UPC/ISRC (Client-Credentials, kein Nutzerlogin nötig)
let spotifyToken = null;
async function spotifyApi(env, path) {
  if (!env?.SPOTIFY_CLIENT_ID || !env?.SPOTIFY_CLIENT_SECRET) return null;
  if (!spotifyToken || spotifyToken.exp < Date.now() + 60000) {
    const res = await request("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const t = await res?.json().catch(() => null);
    if (!t?.access_token) return null;
    spotifyToken = { value: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
  }
  return getJson(`https://api.spotify.com/v1/${path}`, { headers: { Authorization: `Bearer ${spotifyToken.value}` } });
}
const cleanSpotifyUrl = (u) => String(u || "").split("?")[0];

// Gibt { url, fuzzy } zurück. Codes zuerst (sicher), dann Namensabgleich (fuzzy).
async function findSpotify(env, { upc, isrc, artist, title, isRelease }) {
  if (upc) {
    const r = await spotifyApi(env, `search?q=${encodeURIComponent("upc:" + upc)}&type=album&limit=1`);
    const url = r?.albums?.items?.[0]?.external_urls?.spotify;
    if (url) return { url: cleanSpotifyUrl(url), fuzzy: false };
  }
  if (isrc && !isRelease) {
    const r = await spotifyApi(env, `search?q=${encodeURIComponent("isrc:" + isrc)}&type=track&limit=1`);
    const url = r?.tracks?.items?.[0]?.external_urls?.spotify;
    if (url) return { url: cleanSpotifyUrl(url), fuzzy: false };
  }
  if (artist && title) {
    const type = isRelease ? "album" : "track";
    const r = await spotifyApi(env, `search?q=${encodeURIComponent(`${firstArtist(artist)} ${title}`)}&type=${type}&limit=10`);
    const hit = r?.[type + "s"]?.items?.find(
      (x) => norm(x?.name) === norm(title) && (x.artists || []).some((a) => norm(a.name) === norm(firstArtist(artist)))
    );
    if (hit?.external_urls?.spotify) return { url: cleanSpotifyUrl(hit.external_urls.spotify), fuzzy: true };
  }
  return null;
}

// YouTube Music: es gibt keine eigene API. Alben liegen als "OLAK5uy_…"-Playlists vom Kanal "Artist - Topic",
// Songs als Videos desselben Kanals. Sicher (nicht fuzzy) ist ein Treffer nur, wenn er vom offiziellen Kanal
// "Artist - Topic" kommt und der Titel exakt passt; alles andere ist ein Namensabgleich (fuzzy, nur Vorschlag).
// Kosten: 100 Kontingent-Einheiten je Suche, kostenlos sind ca. 10.000 pro Tag.
const ytInfo = { note: null };
async function findYoutubeMusic(env, { artist, title, isRelease }) {
  ytInfo.note = null;
  if (!env?.YOUTUBE_API_KEY || !artist || !title) return null;
  const q = encodeURIComponent(`${firstArtist(artist)} ${title}`);
  const base = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=10&q=${q}&key=${encodeURIComponent(env.YOUTUBE_API_KEY)}`;
  const wantArtist = norm(firstArtist(artist));
  const artistOk = (ch) => norm(String(ch || "").replace(/ - Topic$/i, "")).includes(wantArtist);
  if (isRelease) {
    const wantTitle = norm(title);
    const key = encodeURIComponent(env.YOUTUBE_API_KEY);
    const pick = (items) =>
      items.find((x) => norm(x.snippet?.title) === wantTitle) ||
      (wantTitle.length > 3 ? items.find((x) => norm(x.snippet?.title).startsWith(wantTitle)) : null);
    const found = (x, safe) => ({ url: `https://music.youtube.com/playlist?list=${x.id?.playlistId || x.id}`, fuzzy: !safe });
    // Weg 1: Kanal "Artist - Topic" suchen und dessen Alben-Playlists lesen (die Playlist-Suche findet die Album-Listen oft nicht)
    const ch = await getJson(
      `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=5&type=channel&q=${encodeURIComponent(firstArtist(artist) + " - Topic")}&key=${key}`
    );
    const topic = ch?.items?.find((x) => / - Topic$/i.test(x.snippet?.channelTitle || x.snippet?.title || "") && artistOk(x.snippet?.channelTitle || x.snippet?.title));
    const chId = topic?.id?.channelId;
    if (chId) {
      const pl = await getJson(`https://www.googleapis.com/youtube/v3/playlists?part=snippet&maxResults=50&channelId=${chId}&key=${key}`);
      const hit = pick((pl?.items || []).filter((x) => /^OLAK5uy_/.test(x.id || "")));
      if (hit) return found(hit, norm(hit.snippet?.title) === wantTitle);
      if (pl) ytInfo.note = `YouTube Music: Kanal gefunden, aber kein Album „${title}“ darin (${pl.items?.length ?? 0} Playlists)`;
    }
    // Weg 1b: Album-Listen von Topic-Kanälen liefert die API oft nicht aus – dann ein Titel der Veröffentlichung als Ersatz.
    // Topic-Videos nennen das Album in der Beschreibung ("Provided to YouTube by … Album-Titel …"), daran erkennen wir die Zugehörigkeit.
    if (chId) {
      const vs = await getJson(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=15&type=video&videoCategoryId=10&channelId=${chId}&q=${encodeURIComponent(title)}&key=${key}`
      );
      const items = (vs?.items || []).filter((x) => x.snippet?.channelId === undefined || x.snippet.channelId === chId);
      // Single: Song mit exakt gleichem Titel vom Topic-Kanal = die Veröffentlichung selbst → sicher
      const single = items.find((x) => norm(x.snippet?.title) === wantTitle);
      if (single?.id?.videoId) return { url: `https://music.youtube.com/watch?v=${single.id.videoId}` };
      const v = items.find((x) => norm(x.snippet?.description || "").includes(wantTitle) && wantTitle.length > 3);
      if (v?.id?.videoId) {
        ytInfo.note = `YouTube Music: Album-Link nicht auslesbar, stattdessen ein Titel der Veröffentlichung eingetragen („${v.snippet.title}“) – bitte den Album-Link von Hand einfügen`;
        return { url: `https://music.youtube.com/watch?v=${v.id.videoId}`, fuzzy: true, song: true };
      }
    }
    // Weg 2: klassische Playlist-Suche
    const r = await getJson(`${base}&type=playlist`);
    const albums = (r?.items || []).filter((x) => /^OLAK5uy_/.test(x.id?.playlistId || "") && artistOk(x.snippet?.channelTitle));
    const hit2 = pick(albums);
    if (hit2) return found(hit2);
    if (!ytInfo.note && r) ytInfo.note = chId
      ? "YouTube Music: kein passendes Album gefunden"
      : `YouTube Music: kein Kanal „${firstArtist(artist)} - Topic“ gefunden (${r.items?.length ?? 0} Playlist-Treffer)`;
  } else {
    const r = await getJson(`${base}&type=video&videoCategoryId=10`);
    if (r && !r.items?.length) ytInfo.note = "YouTube Music: keine Treffer";
    const hit = r?.items?.find(
      (x) => / - Topic$/i.test(x.snippet?.channelTitle || "") && norm(x.snippet?.title) === norm(title) && artistOk(x.snippet?.channelTitle)
    );
    if (hit) return { url: `https://music.youtube.com/watch?v=${hit.id.videoId}`, fuzzy: true };
  }
  return null;
}


// MusicBrainz: freie Datenbank, kennt zu vielen Releases Streaming-Links (per Barcode). Nur sichere Treffer.
async function musicbrainzLinks(upc) {
  const j = await getJson(`https://musicbrainz.org/ws/2/release?query=barcode:${encodeURIComponent(upc)}&fmt=json&limit=3`);
  const out = [];
  for (const rel of (j?.releases || []).slice(0, 2)) {
    const d = await getJson(`https://musicbrainz.org/ws/2/release/${rel.id}?inc=url-rels&fmt=json`);
    for (const r of d?.relations || []) {
      const u = r.url?.resource;
      const svc = u && serviceFromUrl(u);
      if (svc && /^(apple_music|youtube_music|amazon_music|spotify|deezer|tidal|soundcloud)$/.test(svc)) out.push({ service: svc, url: u });
    }
    if (out.length) break;
  }
  return out;
}

// ---------- Hauptfunktion ----------
export async function scan(input, { env = {}, country = "de", artistHint = null, cache = null } = {}) {
  for (const k of Object.keys(lastError)) delete lastError[k];
  const out = {
    title: null, artist: artistHint || null, cover: null, upc: null, isrc: null, kind: null, releaseDate: null, label: null,
    destinations: [], missing: [], notes: [], sources: [],
  };
  const add = (service, url, note, fuzzy = false) => {
    if (url && !out.destinations.some((d) => d.service === service))
      out.destinations.push({ service, url, source: "scan", note, ...(fuzzy ? { fuzzy: true } : {}) });
  };
  const has = (service) => out.destinations.some((d) => d.service === service);
  const used = (s) => !out.sources.includes(s) && out.sources.push(s);

  // 1) Ausgangspunkt auswerten
  if (input.kind === "upc") out.upc = input.value;
  if (input.kind === "isrc") out.isrc = input.value;
  if (input.kind === "text") {
    out.artist ||= input.artist;
    out.title = input.title;
  }
  if (input.kind === "spotify") {
    add("spotify", input.value);
    out.kind = /\/track\//.test(input.value) ? "Song" : /\/playlist\//.test(input.value) ? "Playlist" : null;
    const [o, html] = await Promise.all([
      getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(input.value)}`),
      getText(input.value),
    ]);
    if (o) {
      out.title = o.title || null;
      out.cover = o.thumbnail_url || null;
    }
    const m = parseSpotifyMeta(html);
    out.artist = m.artist || out.artist;
    out.kind = m.kind || out.kind;
    out.releaseDate = m.releaseDate || null;
    if (o || m.artist) used("Spotify");
    else out.notes.push("Spotify-Daten konnten nicht geladen werden – Titel und Artist bitte prüfen.");
  }
  if (input.kind === "url") {
    add(input.service, input.value);
    if (input.service === "deezer") {
      const m = /deezer\.com\/(?:[a-z]{2}\/)?(album|track)\/(\d+)/.exec(input.value);
      if (m) {
        const d = await getJson(`https://api.deezer.com/${m[1]}/${m[2]}`);
        if (d && !d.error) {
          used("Deezer");
          out.title = d.title;
          out.artist ||= d.artist?.name;
          out.cover = d.cover_xl || d.album?.cover_xl || null;
          out.upc = d.upc || null;
          out.isrc = d.isrc || null;
          out.kind = m[1] === "track" ? "Song" : null;
        }
      }
    } else if (input.service === "apple_music") {
      const id = /[?&]i=(\d+)/.exec(input.value)?.[1] || /\/(\d+)(?:\?|$)/.exec(input.value)?.[1];
      if (id) {
        const j = await itunes(env, "lookup", { id, country });
        const r = j?.results?.[0];
        if (r) {
          used("Apple Music");
          out.title = (r.trackName || r.collectionName || "").replace(/ - (EP|Single)$/, "");
          out.artist ||= r.artistName;
          out.cover = r.artworkUrl100?.replace("100x100", "1000x1000") || null;
          out.kind = r.wrapperType === "track" ? "Song" : null;
        }
      }
    } else if (input.service === "tidal") {
      const m = /tidal\.com\/(?:browse\/)?(album|track)\/(\d+)/.exec(input.value);
      const t = m && (await tidal(env, `${m[1]}s/${m[2]}?countryCode=${country.toUpperCase()}`));
      const a = t?.data?.attributes;
      if (a) {
        used("TIDAL");
        out.title = a.title;
        out.upc = a.barcodeId || null;
        out.isrc = a.isrc || null;
      }
    } else if (input.service === "youtube" || input.service === "youtube_music") {
      const o = await getJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(input.value.replace("music.youtube.com", "www.youtube.com"))}`);
      if (o) {
        used("YouTube");
        out.title = o.title;
        out.artist ||= String(o.author_name || "").replace(/ - Topic$/, "");
      }
    }
  }

  const isRelease = out.kind !== "Song" && !(input.kind === "isrc");

  // 2) Deezer: über Codes, sonst über einfache Suche (die "artist:"/"album:"-Suche liefert bei kleinen Artists oft nichts)
  let deezer = null;
  if (out.upc) deezer = await getJson(`https://api.deezer.com/album/upc:${out.upc}`);
  if ((!deezer || deezer.error) && out.isrc) deezer = await getJson(`https://api.deezer.com/track/isrc:${out.isrc}`);
  if (deezer?.error) deezer = null;
  if (!deezer && out.title && out.artist) {
    const q = encodeURIComponent(`${firstArtist(out.artist)} ${out.title}`);
    const type = isRelease ? "album" : "track";
    const r = await getJson(`https://api.deezer.com/search/${type}?q=${q}&limit=10`);
    const hit = r?.data?.find((x) => norm(x.artist?.name) === norm(firstArtist(out.artist)) && norm(x.title) === norm(out.title));
    if (hit) deezer = await getJson(`https://api.deezer.com/${type}/${hit.id}`);
    if (deezer?.error) deezer = null;
  }
  if (deezer) {
    used("Deezer");
    add("deezer", deezer.link);
    out.title ||= deezer.title;
    out.artist ||= deezer.artist?.name;
    out.cover ||= deezer.cover_xl || deezer.album?.cover_xl || null;
    out.upc ||= deezer.upc || null;
    out.isrc ||= deezer.isrc || null;
    out.label ||= deezer.label || null;
    out.releaseDate ||= deezer.release_date || null;
    if (!out.upc && deezer.album?.id) {
      const al = await getJson(`https://api.deezer.com/album/${deezer.album.id}`);
      if (al?.upc) out.upc = al.upc;
    }
  }

  // 2b) Cache: bereits gefundene Links zu diesem UPC (spart Anfragen, auch bei wiederholten Scans)
  if (cache && out.upc) {
    const cached = await cache.get(out.upc).catch(() => null);
    if (cached) {
      used("Cache");
      for (const [svc, url] of Object.entries(cached)) add(svc, url, "cache");
    }
  }

  // 3) Apple Music: UPC-Lookup, sonst Suche
  if (!has("apple_music")) {
    let apple = null;
    if (out.upc) {
      for (const c of [...new Set([country, "us"])]) {
        const j = await itunes(env, "lookup", { upc: out.upc, entity: "album", country: c });
        apple = j?.results?.find((x) => x.collectionViewUrl);
        if (apple) break;
      }
    }
    if (!apple && out.title && out.artist) {
      const entity = isRelease ? "album" : "song";
      const j = await itunes(env, "search", { term: `${firstArtist(out.artist)} ${out.title}`, entity, country, limit: 10 });
      apple = j?.results?.find(
        (x) => norm(x.artistName).includes(norm(firstArtist(out.artist))) && norm(x.trackName || x.collectionName) === norm(out.title)
      );
    }
    if (!apple && lastError["itunes.apple.com"]) out.notes.push(`Apple Music: Suche nicht erreichbar (${lastError["itunes.apple.com"]})`);
    if (apple) {
      used("Apple Music");
      const url = (apple.trackViewUrl || apple.collectionViewUrl).replace("itunes.apple.com", "music.apple.com").split("?")[0] +
        (apple.trackViewUrl ? "?i=" + apple.trackId : "");
      add("apple_music", url);
      out.cover ||= apple.artworkUrl100?.replace("100x100", "1000x1000") || null;
    }
  }

  // 3b) iTunes Store (Kaufen-Button): kein eigener Abruf nötig – derselbe Katalog-Eintrag wie bei Apple Music,
  //     nur mit iTunes-Adresse. Wird aus dem Apple-Music-Link abgeleitet (auch bei von Hand eingetragenen Links).
  if (!has("itunes")) {
    const am = out.destinations.find((d) => d.service === "apple_music");
    if (am) {
      try {
        const u = new URL(am.url);
        if (/(^|\.)(music|itunes)\.apple\.com$/.test(u.hostname) && /\/(album|song)\//.test(u.pathname)) {
          u.hostname = "itunes.apple.com";
          u.searchParams.set("app", "itunes");
          add("itunes", u.toString(), am.note === "cache" ? "cache" : undefined, !!am.fuzzy);
        }
      } catch {}
    }
  }

  // 4) TIDAL (mit kostenlosem Schlüssel)
  if (!has("tidal") && (out.upc || out.isrc)) {
    const t = out.upc
      ? await tidal(env, `albums?filter[barcodeId]=${out.upc}&countryCode=${country.toUpperCase()}`)
      : await tidal(env, `tracks?filter[isrc]=${out.isrc}&countryCode=${country.toUpperCase()}`);
    const id = t?.data?.[0]?.id;
    if (id) {
      used("TIDAL");
      add("tidal", `https://tidal.com/${out.upc ? "album" : "track"}/${id}`);
    }
  }

  // 5) Spotify (kostenloser Schlüssel): UPC/ISRC, sonst Namensabgleich
  if (!has("spotify")) {
    const sp = await findSpotify(env, { upc: out.upc, isrc: out.isrc, artist: out.artist, title: out.title, isRelease });
    if (sp) {
      used("Spotify");
      add("spotify", sp.url, undefined, sp.fuzzy);
    } else if (!env?.SPOTIFY_CLIENT_ID && input.kind !== "spotify") {
      out.notes.push("Spotify wird nur gefunden, wenn der Startlink von Spotify kommt (Spotify-Schlüssel fehlt).");
    }
  }

  // 6) YouTube Music (kostenloser Schlüssel, nur wenn noch nichts da ist – spart Tageskontingent)
  if (!has("youtube_music")) {
    const yt = await findYoutubeMusic(env, { artist: out.artist, title: out.title, isRelease });
    if (yt) {
      used("YouTube Music");
      add("youtube_music", yt.url, yt.song ? "Song-Link statt Album" : undefined, yt.fuzzy);
      if (yt.song && ytInfo.note) out.notes.push(ytInfo.note);
    } else if (lastError["www.googleapis.com"]) {
      out.notes.push(`YouTube Music: Suche nicht erreichbar (${lastError["www.googleapis.com"]})`);
    } else if (env?.YOUTUBE_API_KEY && ytInfo.note) {
      out.notes.push(ytInfo.note);
    }
  }

  // 6b) MusicBrainz (nur mit UPC): holt, was Apple/Amazon/YouTube per Code nicht hergeben
  if (out.upc && CORE_SERVICES.some((svc) => !has(svc) && svc !== "soundcloud")) {
    const links = await musicbrainzLinks(out.upc);
    if (links.length) used("MusicBrainz");
    for (const l of links) add(l.service, l.url, "MusicBrainz");
  }

  const guessed = out.destinations.filter((d) => d.fuzzy).map((d) => d.service);
  if (guessed.length) out.notes.push("Über den Namen gefunden, bitte kurz prüfen: " + guessed.join(", ") + ".");

  // Fund merken: nur sichere Treffer (per Code) wandern in den Cache
  if (cache && out.upc) {
    const safe = Object.fromEntries(out.destinations.filter((d) => !d.fuzzy && d.note !== "cache").map((d) => [d.service, d.url]));
    if (Object.keys(safe).length) await cache.set(out.upc, safe).catch(() => null);
  }

  // 7) Was fehlt: fertige Such-Links
  const q = [firstArtist(out.artist), out.title].filter(Boolean).join(" ");
  if (q) {
    for (const svc of CORE_SERVICES) {
      if (!out.destinations.some((d) => d.service === svc) && SEARCH[svc]) out.missing.push({ service: svc, search: SEARCH[svc](q) });
    }
  }
  if (!out.destinations.length) out.notes.push("Nichts gefunden – bitte Link, UPC oder ISRC prüfen.");
  if (out.releaseDate && new Date(out.releaseDate) > new Date()) out.notes.push("Release liegt in der Zukunft – ideal für einen Pre-Release-Link.");

  // Reihenfolge wie auf der Landingpage
  const order = ["spotify", "apple_music", "youtube_music", "deezer", "amazon_music", "tidal", "soundcloud", "youtube"];
  out.destinations.sort((a, b) => (order.indexOf(a.service) + 1 || 99) - (order.indexOf(b.service) + 1 || 99));
  return out;
}
