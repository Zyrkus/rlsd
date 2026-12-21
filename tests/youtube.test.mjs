// YouTube Music: Treffer vom offiziellen Topic-Kanal mit exakt gleichem Titel gelten als sicher, alles andere bleibt Vorschlag.
import { scan, detectInput } from "../functions/_lib/scan.js";
let fail = 0;
const ok = (c, m) => { console.log((c ? "✓ " : "✗ ") + m); if (!c) fail++; };
let videoTitle = "Amber Glow";
globalThis.fetch = async (url) => {
  url = String(url);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (url.includes("api.deezer.com/album/upc:")) return J({ id: 7, title: "Amber Glow", upc: "882614832969", link: "https://www.deezer.com/album/7", artist: { name: "Treegarten" } });
  if (url.includes("youtube/v3/search") && url.includes("type=channel")) return J({ items: [{ id: { channelId: "UCtopic" }, snippet: { channelTitle: "Treegarten - Topic", title: "Treegarten - Topic" } }] });
  if (url.includes("youtube/v3/playlists")) return J({ items: [] });
  if (url.includes("youtube/v3/search") && url.includes("type=video")) return J({ items: [{ id: { videoId: "8apglNLD3ok" }, snippet: { channelId: "UCtopic", title: videoTitle, description: "Provided to YouTube by X\n\nAmber Glow · Treegarten\n\nAmber Glow" } }] });
  if (url.includes("youtube/v3/search")) return J({ items: [] });
  return new Response("nf", { status: 404 });
};
const env = { YOUTUBE_API_KEY: "k" };
let r = await scan(detectInput("882614832969"), { env });
let yt = r.destinations.find((d) => d.service === "youtube_music");
ok(yt?.url === "https://music.youtube.com/watch?v=8apglNLD3ok" && !yt.fuzzy, "Single: Topic-Song mit gleichem Titel wird sicher eingetragen");
videoTitle = "Amber Glow (Intro)";
r = await scan(detectInput("882614832969"), { env });
yt = r.destinations.find((d) => d.service === "youtube_music");
ok(yt && yt.fuzzy === true, "Anderer Titel auf demselben Album bleibt Vorschlag");
if (fail) process.exit(1); else console.log("youtube.test.mjs: alles ok");
