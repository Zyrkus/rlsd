// Bio-Baukasten: Blöcke einer Bio-Seite (Tabelle link_blocks).
//   custom_link  Button mit Beschriftung und Ziel          { label, url, service? }
//   socials      Icon-Leiste                               { items: [{ service, url }] }
//   release      Karte zu einem Release des Workspace      { link_id } oder { auto: true, count } = die neuesten Releases automatisch
//   heading      Zwischenüberschrift                       { text }
//   text         Textabsatz                                { text }
//   image        Bild, optional mit Ziel                   { url, alt?, href? }
//   email_signup Fan-Mailliste mit Double-Opt-in          { title?, text?, button? }
//   video        Embed: YouTube, Vimeo, Spotify, SoundCloud, Apple Music, Deezer (lädt erst nach Tippen auf Abspielen)  { url, title? }
// Jeder Klick läuft über /go/<link>/block/<block>[/<nr>] und wird je Block gezählt.
import { serviceInfo, iconSvg } from "./services.js";
import { consentText } from "./fans.js";

export const BLOCK_KINDS = ["custom_link", "socials", "release", "heading", "text", "image", "video", "email_signup"];
export const MAX_BLOCKS = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HTTPS = /^https:\/\/[^\s<>"']+$/;
const SERVICE = /^[a-z_]{2,30}$/;
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Einbettung für YouTube (ohne Cookies), Vimeo, Spotify, SoundCloud, Apple Music und Deezer.
// Gibt { src, height, provider } zurück (height = 0: Video im Format 16:9), sonst null.
export function embedInfo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|open|play)\./, "");
  const p = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? p[0] : p[0] === "watch" ? u.searchParams.get("v") : ["embed", "shorts", "live", "v"].includes(p[0]) ? p[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`, height: 0, provider: "YouTube" } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const num = p.find((x) => /^\d{6,12}$/.test(x));
    return num ? { src: `https://player.vimeo.com/video/${num}?autoplay=1&dnt=1`, height: 0, provider: "Vimeo" } : null;
  }
  if (host === "spotify.com") {
    const parts = p[0] && /^intl-/.test(p[0]) ? p.slice(1) : p;
    const [type, id] = parts[0] === "embed" ? parts.slice(1) : parts;
    if (!["track", "album", "playlist", "artist", "episode", "show"].includes(type) || !/^[A-Za-z0-9]{22}$/.test(id || "")) return null;
    return { src: `https://open.spotify.com/embed/${type}/${id}`, height: ["track", "episode"].includes(type) ? 152 : 352, provider: "Spotify" };
  }
  if (host === "soundcloud.com") {
    if (p.length < 2 || p[0] === "discover" || !/^[\w.-]+$/.test(p[0])) return null;
    const clean = `https://soundcloud.com/${p.join("/")}`;
    return { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(clean)}&auto_play=true&visual=false`, height: p[1] === "sets" ? 300 : 166, provider: "SoundCloud" };
  }
  if (host === "music.apple.com" || host === "embed.music.apple.com") {
    if (p.length < 2 || !/^[a-z]{2}$/.test(p[0]) || !/^[\w%.-]+(\/[\w%.-]+)*$/.test(p.join("/"))) return null;
    const song = u.searchParams.get("i");
    return { src: `https://embed.music.apple.com/${p.join("/")}${song && /^\d+$/.test(song) ? `?i=${song}` : ""}`, height: p[1] === "song" || song ? 175 : 450, provider: "Apple Music" };
  }
  if (host === "deezer.com" || host === "deezer.page.link") {
    const parts = /^[a-z]{2}(-[a-z]{2})?$/.test(p[0] || "") ? p.slice(1) : p;
    const [type, id] = parts;
    if (!["track", "album", "playlist", "artist"].includes(type) || !/^\d{1,15}$/.test(id || "")) return null;
    return { src: `https://widget.deezer.com/widget/dark/${type}/${id}`, height: type === "track" ? 150 : 300, provider: "Deezer" };
  }
  return null;
}
export const videoEmbed = (url) => embedInfo(url)?.src || null;

// Prüft und bereinigt die Blöcke aus dem Editor. Gibt { errors, blocks } zurück.
export function sanitizeBlocks(input) {
  const errors = [];
  const list = Array.isArray(input) ? input.slice(0, MAX_BLOCKS) : [];
  const blocks = [];
  list.forEach((b, i) => {
    const n = `Block ${i + 1}`;
    if (!b || !BLOCK_KINDS.includes(b.kind)) { errors.push([`block-${i}`, `${n}: unbekannte Art.`]); return; }
    const d = b.data && typeof b.data === "object" ? b.data : {};
    let data;
    if (b.kind === "custom_link") {
      const url = str(d.url, 1000);
      if (!HTTPS.test(url)) { errors.push([`block-${i}`, `${n}: Bitte ein Ziel mit https:// angeben.`]); return; }
      const label = str(d.label, 60);
      if (!label) { errors.push([`block-${i}`, `${n}: Bitte eine Beschriftung angeben.`]); return; }
      data = { label, url, service: SERVICE.test(d.service || "") ? d.service : "" };
    } else if (b.kind === "socials") {
      const items = (Array.isArray(d.items) ? d.items : []).slice(0, 14)
        .map((it) => ({ service: SERVICE.test(it?.service || "") ? it.service : "", url: str(it?.url, 1000) }))
        .filter((it) => it.service && HTTPS.test(it.url));
      if (!items.length) { errors.push([`block-${i}`, `${n}: Mindestens ein Social-Link mit https:// nötig.`]); return; }
      data = { items };
    } else if (b.kind === "release" && d.auto) {
      // Automatische Liste: die neuesten veröffentlichten Releases des Workspace
      data = { auto: true, count: Math.min(24, Math.max(1, parseInt(d.count, 10) || 6)) };
      if (typeof d.title === "string") data.title = str(d.title, 60);
      if (d.kind === "release" || d.kind === "playlist") data.kind = d.kind;
    } else if (b.kind === "release") {
      if (!UUID.test(d.link_id || "")) { errors.push([`block-${i}`, `${n}: Bitte ein Release wählen.`]); return; }
      data = { link_id: d.link_id };
    } else if (b.kind === "heading" || b.kind === "text") {
      const text = str(d.text, b.kind === "heading" ? 80 : 600);
      if (!text) { errors.push([`block-${i}`, `${n}: Bitte einen Text eingeben.`]); return; }
      data = { text };
    } else if (b.kind === "email_signup") {
      data = { title: str(d.title, 80) || "Bleib auf dem Laufenden", text: str(d.text, 200), button: str(d.button, 24) || "Eintragen" };
    } else if (b.kind === "video") {
      const url = str(d.url, 500);
      if (!videoEmbed(url)) { errors.push([`block-${i}`, `${n}: Bitte einen Link von YouTube, Vimeo, Spotify, SoundCloud, Apple Music oder Deezer einfügen.`]); return; }
      data = { url, title: str(d.title, 80) };
    } else {
      const url = str(d.url, 1000), href = str(d.href, 1000);
      if (!HTTPS.test(url)) { errors.push([`block-${i}`, `${n}: Bitte ein Bild hochladen oder eine Adresse mit https:// eintragen.`]); return; }
      if (href && !HTTPS.test(href)) { errors.push([`block-${i}`, `${n}: Das Bild-Ziel muss mit https:// beginnen.`]); return; }
      data = { url, alt: str(d.alt, 120), href };
    }
    blocks.push({ id: UUID.test(b.id || "") ? b.id : crypto.randomUUID(), position: blocks.length, kind: b.kind, data, visible: b.visible !== false });
  });
  return { errors, blocks };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// HTML der Blöcke. goHref(blockId, item) liefert die Tracking-Adresse, releases = { link_id: Release }, img = Bildadresse (ggf. über die eigene Domain)
export function renderBlocks(blocks, { goHref, releases = {}, autoReleases = {}, scheme = "dark", img = (u) => u, signup = null, lang = "de" }) {
  const t = (de, en) => (lang === "en" ? en : de);
  const ink = (info) => (scheme === "dark" ? info.inkDark || info.color : info.ink || info.color);
  return (blocks || [])
    .filter((b) => b.visible !== false)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((b) => {
      const d = b.data || {};
      if (b.kind === "heading") return `<p class="choose block-heading">${esc(d.text)}</p>`;
      if (b.kind === "text") return `<p class="bio-text block-text">${esc(d.text)}</p>`;
      if (b.kind === "socials") {
        const links = (d.items || []).map((it, n) => {
          const info = serviceInfo(it.service);
          return `<a href="${esc(goHref(b.id, n))}" rel="nofollow" aria-label="${esc(info.label)}" style="--svc-ink:${ink(info)}">${iconSvg(it.service, 22)}</a>`;
        }).join("");
        return `<nav class="socials block-socials" aria-label="Social Media">${links}</nav>`;
      }
      if (b.kind === "custom_link") {
        const svc = d.service && d.service !== "custom" ? d.service : "custom";
        const info = serviceInfo(svc);
        return `<nav class="services block-link"><a class="svc" href="${esc(goHref(b.id))}" data-service="custom" rel="nofollow" style="--svc:${info.color};--svc-fg:${info.fg};--svc-ink:${ink(info)}">
        <span class="svc-badge" aria-hidden="true">${iconSvg(svc, 22)}</span><span class="svc-name">${esc(d.label || "Link")}</span><span class="svc-action">${t("Öffnen", "Open")}</span></a></nav>`;
      }
      if (b.kind === "release" && d.auto) {
        const list = autoReleases[b.id] || [];
        if (!list.length) return "";
        // Überschrift: im Editor änderbar (leer = keine), sonst „Playlisten“ wenn nur Playlisten, sonst „Releases“
        const heading = typeof d.title === "string" ? d.title : d.kind === "playlist" || list.every((r) => r.type === "playlist") ? t("Playlisten", "Playlists") : "Releases";
        return `${heading ? `<p class="choose block-heading">${esc(heading)}</p>` : ""}<div class="releases block-releases">${list.map((r, n) => `<a class="rel" href="${esc(goHref(b.id, n))}">${
          r.cover_url ? `<img src="${esc(r.cover_url)}" alt="" loading="lazy" width="200" height="200">` : `<span class="rel-ph"></span>`
        }<b>${esc(r.title || r.slug)}</b>${r.artist ? `<small>${esc(r.artist)}</small>` : ""}</a>`).join("")}</div>`;
      }
      if (b.kind === "release") {
        const r = releases[d.link_id];
        if (!r) return "";
        return `<div class="releases block-release"><a class="rel" href="${esc(goHref(b.id))}">${
          r.cover_url ? `<img src="${esc(r.cover_url)}" alt="" loading="lazy" width="200" height="200">` : `<span class="rel-ph"></span>`
        }<b>${esc(r.title || r.slug)}</b>${r.artist ? `<small>${esc(r.artist)}</small>` : ""}</a></div>`;
      }
      if (b.kind === "email_signup") {
        if (!signup) return "";
        return `<form class="block-signup" method="post" action="/go/signup/${esc(signup.linkId)}/${esc(b.id)}" data-signup>
<p class="choose block-heading">${esc(d.title || "Bleib auf dem Laufenden")}</p>${d.text ? `<p class="bio-text">${esc(d.text)}</p>` : ""}
<input class="signup-mail" type="email" name="email" placeholder="Deine E-Mail-Adresse" autocomplete="email" required maxlength="254" aria-label="E-Mail-Adresse">
<input type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
${signup.channel ? `<input type="hidden" name="ch" value="${esc(signup.channel)}">` : ""}
<label class="signup-consent"><input type="checkbox" name="consent" value="1" required><span>${esc(consentText(signup.sender))} <a href="${esc(signup.privacyHref)}">Datenschutz</a></span></label>
<button class="signup-btn" type="submit">${esc(d.button || "Eintragen")}</button>
<p class="signup-msg" role="status" aria-live="polite" hidden></p></form>`;
      }
      if (b.kind === "video") {
        const em = embedInfo(d.url);
        if (!em) return "";
        const audio = em.height > 0;
        return `<div class="block-video${audio ? " is-audio" : ""}" data-embed="${esc(em.src)}" data-h="${em.height}"><a class="video-play" href="${esc(goHref(b.id))}" data-service="embed" rel="nofollow"><span class="video-btn" aria-hidden="true"></span><span class="video-title">${esc(d.title || (audio ? t("Anhören", "Listen") : t("Video abspielen", "Play video")))}</span></a><small class="video-note">${t(`Beim Abspielen werden Daten von ${esc(em.provider)} geladen.`, `Playing loads data from ${esc(em.provider)}.`)}</small></div>`;
      }
      if (b.kind === "image") {
        const im = `<img src="${esc(img(d.url))}" alt="${esc(d.alt || "")}" loading="lazy">`;
        return `<figure class="block-img">${d.href ? `<a href="${esc(goHref(b.id))}" rel="nofollow">${im}</a>` : im}</figure>`;
      }
      return "";
    })
    .join("\n");
}
