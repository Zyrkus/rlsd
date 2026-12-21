#!/usr/bin/env node
// Legt einen Smartlink an oder aktualisiert ihn.
//
// Beispiel:
//   node scripts/new-link.mjs --workspace treegarten --slug mein-song \
//     --spotify https://open.spotify.com/track/... --artist "Artist" \
//     --upc 1234567890123 --isrc DEABC2600001 --publish
//
// Weitere Dienste von Hand: --apple_music URL --youtube_music URL --deezer URL
//   --amazon_music URL --tidal URL --soundcloud URL --beatport URL --bandcamp URL
// Optionen: --type release|prerelease|playlist|podcast|bio|tour|content
//           --title "..." --cover URL --release-date 2027-01-23 --accent "#ff3366"
//
// Umgebungsvariablen: SUPABASE_URL, SUPABASE_SERVICE_KEY (z. B. aus einer .env-Datei laden)

const SERVICE_FLAGS = [
  "spotify", "apple_music", "youtube_music", "youtube", "deezer", "amazon_music",
  "tidal", "soundcloud", "beatport", "bandcamp", "apple_podcasts", "tickets", "website",
];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) args[key] = true;
    else { args[key] = next; i++; }
  }
  return args;
}

async function rest(path, { method = "GET", body, prefer } = {}) {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error("SUPABASE_URL und SUPABASE_SERVICE_KEY setzen.");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      ...(SUPABASE_SERVICE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` }),
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// Titel und Cover über Spotify oEmbed (öffentlich, ohne Login)
async function spotifyOembed(url) {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
    if (!res.ok) return {};
    const j = await res.json();
    return { title: j.title, cover: j.thumbnail_url };
  } catch { return {}; }
}

// Scanner: Deezer per UPC/ISRC (öffentliche API, ohne Schlüssel)
async function deezerLookup({ upc, isrc }) {
  try {
    const path = upc ? `album/upc:${upc}` : isrc ? `track/isrc:${isrc}` : null;
    if (!path) return null;
    const j = await (await fetch(`https://api.deezer.com/${path}`)).json();
    return j && j.link ? { url: j.link, cover: j.cover_xl || j.album?.cover_xl, title: j.title, artist: j.artist?.name } : null;
  } catch { return null; }
}

// Scanner: Apple Music per UPC (iTunes Lookup, ohne Schlüssel)
async function appleLookup({ upc }, country = "de") {
  try {
    if (!upc) return null;
    const j = await (await fetch(`https://itunes.apple.com/lookup?upc=${upc}&entity=album&country=${country}`)).json();
    const r = j.results?.find((x) => x.collectionViewUrl);
    return r ? { url: r.collectionViewUrl.replace("itunes.apple.com", "music.apple.com").split("?")[0] } : null;
  } catch { return null; }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.workspace || !a.slug) {
    console.error("Pflicht: --workspace und --slug. Beispiel siehe Kopf der Datei.");
    process.exit(1);
  }

  const ws = (await rest(`workspaces?select=id&slug=eq.${encodeURIComponent(a.workspace)}`))[0];
  if (!ws) throw new Error(`Workspace "${a.workspace}" existiert nicht. In Supabase anlegen.`);

  const meta = a.spotify ? await spotifyOembed(a.spotify) : {};
  const deezer = await deezerLookup({ upc: a.upc, isrc: a.isrc });
  const apple = await appleLookup({ upc: a.upc });

  const link = {
    workspace_id: ws.id,
    slug: String(a.slug).toLowerCase(),
    type: a.type || "release",
    title: a.title || meta.title || deezer?.title || null,
    artist: a.artist || deezer?.artist || null,
    cover_url: a.cover || meta.cover || deezer?.cover || null,
    release_date: a["release-date"] || null,
    upc: a.upc || null,
    isrc: a.isrc || null,
    status: a.publish ? "published" : "draft",
    theme: { style: "minimal", scheme: "glass", bg_src: "cover", bg_blur: 1, bg_fade: 1, bg_dim: 1, ...(a.accent ? { accent: a.accent } : {}) },
  };

  const [saved] = await rest("links?on_conflict=workspace_id,slug", {
    method: "POST",
    body: [link],
    prefer: "resolution=merge-duplicates,return=representation",
  });

  const destinations = [];
  for (const s of SERVICE_FLAGS) {
    if (typeof a[s] === "string") destinations.push({ service: s, url: a[s], source: "manual" });
  }
  if (deezer && !a.deezer) destinations.push({ service: "deezer", url: deezer.url, source: "scan" });
  if (apple && !a.apple_music) destinations.push({ service: "apple_music", url: apple.url, source: "scan" });

  // Vorhandene allgemeine Ziele dieses Links ersetzen
  await rest(`link_destinations?link_id=eq.${saved.id}&country=is.null`, { method: "DELETE" });
  if (destinations.length) {
    await rest("link_destinations", {
      method: "POST",
      body: destinations.map((d) => ({ ...d, link_id: saved.id })),
      prefer: "return=minimal",
    });
  }

  console.log(`\n✔ ${saved.status === "published" ? "Veröffentlicht" : "Entwurf gespeichert"}: ${a.workspace}/${saved.slug}`);
  console.log(`  Titel:  ${saved.title ?? "–"}   Artist: ${saved.artist ?? "–"}`);
  console.log(`  Dienste: ${destinations.map((d) => d.service + (d.source === "scan" ? " (gefunden)" : "")).join(", ") || "keine"}`);
  if (!a.spotify) console.log("  Hinweis: Ohne --spotify kein Spotify-Button.");
}

main().catch((e) => { console.error("Fehler:", e.message); process.exit(1); });
