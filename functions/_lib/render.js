import { pickDestinations, serviceInfo, iconSvg, SERVICES, GROUPS } from "./services.js";
import { renderBlocks } from "./blocks.js";
import { preAction, todayIn, googleCalendarUrl } from "./presave.js";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const TYPE_CHIP = {
  release: "Out now",
  prerelease: "Out now",
  playlist: "Playlist",
  podcast: "Podcast",
  bio: "",
  tour: "Live",
  content: "",
};

const safeColor = (c, fallback) => (/^#[0-9a-fA-F]{6}$/.test(c || "") ? c : fallback);

// ---------- Sprache der Fan-Seiten ----------
// Deutsch, wenn der Browser Deutsch bevorzugt (oder nichts angibt), sonst Englisch.
export function pickLang(acceptLanguage) {
  const first = String(acceptLanguage || "").split(",")[0].trim().toLowerCase();
  return !first || first === "*" || /^de\b/.test(first) ? "de" : "en";
}

// ---------- Landingpage eines Links ----------
export const STYLES = ["cards", "brand", "minimal", "outline"];

export function renderLanding({ link, country, brand, pixelId, tiktokId = null, clickEvent = "lead", source = null, query, channel = null, releases = [], network = null, workspaceSlug = "", blockReleases = {}, autoReleases = {}, signupEnabled = false, lang = "de", timeZone = null, pageUrl = "" }) {
  const t = (de, en) => (lang === "en" ? en : de);
  const locale = t("de-DE", "en-GB");
  const destinations = pickDestinations(link.link_destinations || [], country);
  const passThrough = new URLSearchParams();
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "fbclid", "ttclid"]) {
    if (query.get(k)) passThrough.set(k, query.get(k));
  }
  if (channel) passThrough.set("ch", channel);
  if (source) passThrough.set("src", source);
  const qs = passThrough.toString();
  const accent = safeColor(link.theme?.accent, "#5B5BF7");
  const style = STYLES.includes(link.theme?.style) ? link.theme.style : "cards";
  const glass = link.theme?.scheme === "glass";
  const scheme = link.theme?.scheme === "dark" || glass ? "dark" : "light";
  const isBio = link.type === "bio";
  // Bio-Baukasten: sind Blöcke angelegt, ersetzen sie Icon-Leiste, Buttons und Release-Liste
  const blockMode = isBio && (link.link_blocks || []).length > 0;
  const bgSrc = ["cover", "image"].includes(link.theme?.bg_src) ? link.theme.bg_src : link.theme?.bg_image ? "image" : "default";
  const bgRaw = bgSrc === "cover" ? link.cover_url : bgSrc === "image" ? link.theme?.bg_image : "";
  const bgImage = /^(\/img\/|https:\/\/)/.test(bgRaw || "") ? esc(bgRaw) : "";
  const bgDim = [0, 1, 2].includes(link.theme?.bg_dim) ? link.theme.bg_dim : 1;
  const bgBlur = [0, 1, 2].includes(link.theme?.bg_blur) ? link.theme.bg_blur : 0;
  const bgFade = link.theme?.bg_fade ? 1 : 0;

  const isPrerelease =
    link.type === "prerelease" && !!link.release_date && link.release_date > todayIn(timeZone);

  const goHref = (service, id) =>
    `/go/${encodeURIComponent(link.id)}/${encodeURIComponent(service)}${id ? "/" + encodeURIComponent(id) : ""}${qs ? "?" + qs : ""}`;

  // Bei Bio-Seiten wandern Social-Profile in eine Icon-Leiste
  const socials = isBio && !blockMode ? destinations.filter((d) => serviceInfo(d.service).group === "social") : [];
  const buttons = blockMode ? [] : isBio ? destinations.filter((d) => serviceInfo(d.service).group !== "social") : destinations;

  const actionText = (d, info) => {
    const action = isPrerelease && d.service !== "custom" ? preAction(d.service, d.url) : isBio && d.service === "custom" ? "Open" : info.action;
    if (action === "Follow") return t("Folgen", "Follow");
    return action === "Open" && (isPrerelease || isBio) ? t("Öffnen", "Open") : action;
  };
  const canPresave = isPrerelease && buttons.some((d) => /^Pre-/.test(preAction(d.service, d.url)));
  const rows = buttons
    .map((d) => {
      const info = serviceInfo(d.service);
      const name = d.service === "custom" ? d.label || "Link" : d.label || info.label;
      const color = info.color;
      const ink = scheme === "dark" ? info.inkDark || color : info.ink || color;
      const href = goHref(d.service, d.service === "custom" ? d.id : null);
      return `<a class="svc" href="${esc(href)}" data-service="${esc(d.service)}" rel="nofollow" style="--svc:${color};--svc-fg:${info.fg};--svc-ink:${ink}">
        <span class="svc-badge" aria-hidden="true">${iconSvg(d.service, 22)}</span>
        <span class="svc-name">${esc(name)}</span>
        <span class="svc-action">${esc(actionText(d, info))}</span></a>`;
    })
    .join("\n");

  // Shows: nur sichtbare, ab heute, nach Datum
  const today = new Date().toISOString().slice(0, 10);
  const shows = (link.link_shows || [])
    .filter((sh) => sh.visible && sh.starts_on >= today)
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const showRows = shows
    .map((sh) => {
      const d = new Date(sh.starts_on + "T12:00:00");
      const day = d.toLocaleDateString(locale, { day: "2-digit" });
      const mon = d.toLocaleDateString(locale, { month: "short" }).replace(".", "");
      const btn = sh.ticket_url
        ? `<a class="show-btn" href="${esc(goHref("show", sh.id))}" rel="nofollow">${esc(sh.action_text || "Tickets")}</a>`
        : `<span class="show-btn off">${esc(sh.action_text || t("Bald", "Soon"))}</span>`;
      return `<div class="show"><span class="show-date"><b>${esc(day)}</b>${esc(mon)}</span>
        <span class="show-info"><b>${esc(sh.title)}</b>${sh.venue ? `<small>${esc(sh.venue)}</small>` : ""}</span>${btn}</div>`;
    })
    .join("\n");

  const socialRow = socials.length
    ? `<nav class="socials" aria-label="Social Media">${socials
        .map((d) => {
          const info = serviceInfo(d.service);
          return `<a href="${esc(goHref(d.service))}" rel="nofollow" aria-label="${esc(info.label)}" style="--svc-ink:${scheme === "dark" ? info.inkDark : info.ink}">${iconSvg(d.service, 22)}</a>`;
        })
        .join("")}</nav>`
    : "";

  const goBlock = (id, item) => `/go/${encodeURIComponent(link.id)}/block/${encodeURIComponent(id)}${item != null ? "/" + item : ""}${qs ? "?" + qs : ""}`;
  const releaseGrid = releases.length && !blockMode
    ? `<p class="choose">${t("Neueste Releases", "Latest releases")}</p><div class="releases">${releases
        .map(
          (r) => `<a class="rel" href="/${esc(workspaceSlug)}/${esc(r.slug)}">${
            r.cover_url ? `<img src="${esc(r.cover_url)}" alt="" loading="lazy" width="200" height="200">` : `<span class="rel-ph"></span>`
          }<b>${esc(r.title || r.slug)}</b>${r.artist ? `<small>${esc(r.artist)}</small>` : ""}</a>`
        )
        .join("")}</div>`
    : "";

  const networkCard = network
    ? `<aside class="net"><p class="choose">${network.upcoming ? t("Bald bei", "Coming soon on") : t("Neu bei", "New on")} ${esc(network.label)}</p><a class="net-card" href="${esc(network.href)}">${
        network.cover_url ? `<img src="${esc(network.cover_url)}" alt="" loading="lazy" width="56" height="56">` : `<span class="net-ph"></span>`
      }<span class="net-text"><b>${esc(network.title || network.slug)}</b>${network.artist ? `<small>${esc(network.artist)}</small>` : ""}</span><span class="net-action">${t("Anhören", "Listen")}</span></a></aside>`
    : "";

  const title = [link.artist, link.title].filter(Boolean).join(" – ") || brand;
  const cover = link.cover_url ? esc(link.cover_url) : "";
  // Rechtliche Angaben des Workspace (optional), sonst die von RLSD
  const wsInfo = link.workspaces || {};
  const owner = wsInfo.legal_name || (wsInfo.imprint && wsInfo.imprint.name) || wsInfo.name || "";
  const extImprint = /^https:\/\//.test(wsInfo.imprint_url || "");
  const extPrivacy = /^https:\/\//.test(wsInfo.privacy_url || "");
  const hosted = !!(wsInfo.imprint && wsInfo.imprint.name);
  const imprintHref = hosted ? `/${wsInfo.slug}/impressum` : extImprint ? wsInfo.imprint_url : "/impressum";
  const privacyHref = hosted ? `/${wsInfo.slug}/datenschutz` : extPrivacy ? wsInfo.privacy_url : "/datenschutz";
  const blocksHtml = blockMode ? renderBlocks(link.link_blocks, { goHref: goBlock, releases: blockReleases, autoReleases, scheme, img: (u) => link.block_img?.[u] || u, lang, signup: signupEnabled ? { linkId: link.id, privacyHref, sender: owner || brand, channel } : null }) : "";
  const fromSpotify = /scdn\.co|spotifycdn\.com/.test(link.cover_original || "");
  const spotifyUrl = (link.link_destinations || []).find((d) => d.service === "spotify" && /^https:\/\/open\.spotify\.com\//.test(d.url || ""))?.url;
  const spotifyCredit = fromSpotify
    ? ` · <span class="credit">Cover &amp; ${t("Infos", "info")}: ${spotifyUrl ? `<a href="${esc(spotifyUrl)}" rel="noopener">Spotify</a>` : "Spotify"}</span>`
    : "";
  const chip = isPrerelease ? "Pre-Release" : TYPE_CHIP[link.type] ?? "";
  const description = link.settings?.description || "";
  const choose = canPresave ? t("Jetzt vormerken", "Save it now") : isPrerelease ? t("Folge vorab auf", "Follow ahead on") : link.type === "tour" ? t("Weitere Links", "More links") : t("Wähle deinen Dienst", "Choose your service");

  const head = isBio
    ? `<div class="bio-head">${
        cover ? `<img class="avatar" src="${cover}" alt="" width="240" height="240">` : `<div class="avatar cover-fallback" aria-hidden="true"></div>`
      }</div>
  <h1>${esc(link.title || brand)}</h1>
  ${link.artist ? `<p class="artist">${esc(link.artist)}</p>` : ""}
  ${description ? `<p class="bio-text">${esc(description)}</p>` : ""}
  ${socialRow}`
    : `<div class="cover-wrap">
    ${
      cover
        ? `<img class="cover" src="${cover}" alt="Cover: ${esc(title)}" width="640" height="640" fetchpriority="high">`
        : `<div class="cover cover-fallback" aria-hidden="true"></div>`
    }
  </div>
  ${chip ? `<p class="chip-row"><span class="chip">${esc(chip)}</span></p>` : ""}
  <h1>${esc(link.title || brand)}</h1>
  ${link.artist ? `<p class="artist">${esc(link.artist)}</p>` : ""}
  ${
    isPrerelease
      ? `<div class="countdown" data-release="${esc(link.release_date)}T00:00:00" aria-label="${t("Zeit bis zum Release", "Time until release")}">
      <div><b data-k="d">–</b><span>${t("Tage", "Days")}</span></div><div><b data-k="h">–</b><span>${t("Std", "Hrs")}</span></div>
      <div><b data-k="m">–</b><span>Min</span></div><div><b data-k="s">–</b><span>${t("Sek", "Sec")}</span></div></div>
      <p class="sub">${t("Erscheint am", "Out on")} ${esc(new Date(link.release_date + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }))}</p>
      <p class="remind"><span>${t("Am Release-Tag erinnern:", "Remind me on release day:")}</span>
      <a href="${esc(`/go/cal/${encodeURIComponent(link.id)}${channel ? "?ch=" + encodeURIComponent(channel) : ""}`)}" rel="nofollow">${t("Kalender", "Calendar")}</a>
      <a href="${esc(googleCalendarUrl({ title: `${title} – ${t("jetzt draußen", "out now")}`, day: link.release_date, url: pageUrl }))}" target="_blank" rel="noopener nofollow">Google</a></p>`
      : ""
  }`;

  return `<!doctype html>
<html lang="${lang === "en" ? "en" : "de"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description || title + t(" – jetzt auf deinem Lieblingsdienst hören", " – listen now on your favourite service"))}">
<meta property="og:title" content="${esc(link.og_title || title)}">
<meta property="og:description" content="${esc(link.og_description || description || t("Jetzt hören auf Spotify, Apple Music, YouTube Music und mehr", "Listen now on Spotify, Apple Music, YouTube Music and more"))}">
${link.og_image || link.cover_original ? `<meta property="og:image" content="${esc(link.og_image || link.cover_original)}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${scheme === "dark" ? "#0b0b12" : "#f6f6fb"}">
<link rel="stylesheet" href="/assets/styles.css?v=20261225n">
<style>:root{--accent:${accent}}</style>
</head>
<body class="style-${style} scheme-${scheme}${glass ? " scheme-glass" : ""} type-${esc(link.type)}" data-pixel="${esc(pixelId || "")}" data-tt="${esc(tiktokId || "")}" data-click-event="${esc(clickEvent)}" data-link="${esc(link.id)}">
<div class="backdrop${bgImage ? ` has-photo dim-${bgDim} blur-${bgBlur} fade-${bgFade}` : ""}" aria-hidden="true">${bgImage ? `<div class="backdrop-photo" style="background-image:url('${bgImage}')"></div>` : ""}${cover && !bgImage ? `<div class="backdrop-img" style="background-image:url('${cover}')"></div>` : ""}</div>
<main class="card">
  ${head}
  ${shows.length ? `<p class="choose">${t("Tourdaten", "Tour dates")}</p><div class="shows">${showRows}</div>` : link.type === "tour" ? `<p class="sub">${t("Neue Termine folgen bald.", "New dates coming soon.")}</p>` : ""}
  ${rows ? `${isBio ? "" : `<p class="choose">${choose}</p>`}<nav class="services">${rows}</nav>` : shows.length || isBio ? "" : `<p class="choose">${choose}</p><p class="empty">${t("Links folgen in Kürze.", "Links coming soon.")}</p>`}
  ${blockMode ? `<div class="blocks">${blocksHtml}</div>` : releaseGrid}
  ${networkCard}
</main>
<footer>
  ${owner ? `<span class="owner">${t("Eine Seite von", "A page by")} ${esc(owner)}</span>` : ""}
  <span><a href="${esc(imprintHref)}"${extImprint ? ' rel="noopener"' : ""}>${t("Impressum", "Imprint")}</a> · <a href="${esc(privacyHref)}"${extPrivacy ? ' rel="noopener"' : ""}>${t("Datenschutz", "Privacy")}</a> ·
  <button type="button" class="linklike" id="consent-reopen">Cookies</button></span>
  <span class="powered">Powered by <b>${esc(brand)}</b>${spotifyCredit}</span>
</footer>
<div id="consent" class="consent" role="dialog" aria-live="polite" hidden>
  <p><b>${t("Kurz gefragt:", "Quick question:")}</b> ${t("Dürfen wir messen, über welche Werbung du hierher gekommen bist", "May we measure which ad brought you here")} (${esc([pixelId ? "Meta Pixel" : "", tiktokId ? "TikTok Pixel" : ""].filter(Boolean).join(t(" und ", " and ")) || t("Werbe-Pixel", "ad pixel"))})? ${t("Nur mit deiner Zustimmung.", "Only with your consent.")} <a href="${esc(privacyHref)}">Details</a></p>
  <div class="consent-actions">
    <button type="button" id="consent-deny">${t("Ablehnen", "Decline")}</button>
    <button type="button" id="consent-accept">${t("Zustimmen", "Accept")}</button>
  </div>
</div>
<script src="/assets/app.js?v=20261225a" defer></script>
</body>
</html>`;
}

export function renderNotFound(brand, lang = "de") {
  const t = (de, en) => (lang === "en" ? en : de);
  return `<!doctype html><html lang="${lang === "en" ? "en" : "de"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t("Nicht gefunden", "Not found")}</title><link rel="stylesheet" href="/assets/styles.css"></head>
<body><div class="backdrop" aria-hidden="true"></div><main class="card"><div class="cover cover-fallback" aria-hidden="true"></div>
<h1>${t("Link nicht gefunden", "Link not found")}</h1><p class="artist">${t("Dieser Link existiert nicht oder ist noch nicht veröffentlicht.", "This link doesn't exist or isn't published yet.")}</p></main>
<footer><span class="powered">Powered by <b>${esc(brand)}</b></span></footer></body></html>`;
}

// ---------- Hauptseite ----------
const ICONS = {
  scan: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 12h10"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  stack: '<rect x="4" y="4" width="16" height="5" rx="1.5"/><rect x="4" y="11" width="16" height="4" rx="1.5"/><rect x="4" y="17" width="10" height="3" rx="1.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4M4 5v4h4M4 13a8 8 0 0 0 14 4M20 19v-4h-4"/>',
  pin: '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.500-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  share: '<circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="M8.300 11l7.400-4M8.300 13l7.400 4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.500 3 14.500 0 18M12 3c-3 3.500-3 14.500 0 18"/>',
  brush: '<path d="M4 20c3 0 5-1 5-3a2.500 2.500 0 0 0-5 0c0 1-.5 2-1 3zM9 15L19 5a2 2 0 0 1 3 3L12 18"/>',
  return: '<path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
};
const icon = (k) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

export function renderHome({ brand, contactEmail, operator = "" }) {
  const mail = contactEmail ? `mailto:${esc(contactEmail)}?subject=${encodeURIComponent("Zugang " + brand)}` : "/admin";
  const cards = (list) =>
    list
      .map(
        ([k, t, d]) => `<article class="feature"><div class="feature-icon">${icon(k)}</div><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`
      )
      .join("");
  const features = cards([
    ["scan", "Auto-Scan für Release-Links", "Füge einen Spotify-, Apple-Music-, Deezer- oder TIDAL-Link ein, einen UPC, ISRC oder „Artist – Titel“. Titel, Cover und alle gefundenen Dienste erscheinen von selbst. Unsichere Treffer sind mit „bitte prüfen“ markiert."],
    ["refresh", "Zieht fehlende Dienste von selbst nach", "Ist ein Dienst am Release-Tag noch nicht online, sucht RLSD weiter. Vor dem Release täglich, am Release-Tag stündlich, danach wöchentlich. Du musst nichts nachtragen."],
    ["clock", "Pre-Release mit Countdown", "Eine Vorab-Seite mit Countdown. Am Release-Tag wird sie automatisch zum Release-Link. Der Link bleibt derselbe, du musst nichts austauschen."],
    ["stack", "Bio-Baukasten", "Baue deine Bio-Seite aus Bausteinen: Buttons, Social-Icons, Release-Karten, Überschriften, Text, Bilder und Videos oder Player von YouTube, Vimeo, Spotify, SoundCloud, Apple Music und Deezer. Player laden erst nach dem Antippen."],
    ["pin", "Tour-Seiten mit Ticket-Tracking", "Deine Tourdaten als Liste, jede Show mit eigenem Ticket-Button. Du siehst, welche Show wie viele Ticket-Klicks bringt."],
    ["scan", "Playlist, Podcast und eigene Buttons", "Auch Playlists und Podcasts bekommen eine Smartlink-Seite. Mit eigenen Buttons verlinkst du zusätzlich Merch, Tickets, Presskit oder alles andere."],
    ["share", "Kanal-Links und QR-Codes", "Jeder Kanal bekommt seinen eigenen Link mit QR-Code, zum Beispiel /song/ig. So siehst du, ob Story, Anzeige, Flyer oder Newsletter die Klicks bringt. Gedruckte QR-Codes laufen nie ins Leere."],
    ["link", "Kurzlinks und eigene Domain", "Jeder Link hat einen Kurzcode wie rlsd.me/abc234. Du kannst ihn ändern, der alte bleibt gültig. Labels nutzen eigene Domains wie link.deinlabel.de."],
    ["globe", "Länderspezifische Ziele", "Schicke Fans je nach Land zu einem anderen Ziel, etwa zu einem eigenen Spotify-Link für Österreich. Die Reihenfolge der Dienste legst du selbst fest."],
    ["brush", "Eigenes Design", "Original-Logos für alle Dienste, vier Button-Stile (Karten, Markenfarbe, Minimal, Pille), hell oder dunkel, Cover als Hintergrund und dein eigenes Logo. Die Social Card sorgt für eine schöne Vorschau in WhatsApp, Instagram und Co."],
    ["return", "Wiederkehrende Fans direkt weiterleiten", "Wer sich schon einmal für einen Dienst entschieden hat, landet beim nächsten Besuch direkt dort. Das spart einen Klick."],
    ["stack", "Import und Ordnung", "Importiere bestehende Links in einem Rutsch. Tags, Suche und Archiv halten Ordnung, und eine Ersatz-URL fängt Fans auf, falls ein Link einmal nicht erreichbar ist."],
  ]);
  const types = [
    ["Release", "Single, EP oder Album mit allen Streaming-Diensten auf einer Seite."],
    ["Pre-Release", "Mit Countdown. Am Release-Tag wird die Seite automatisch zum Release-Link."],
    ["Playlist", "Eine Seite für deine Playlist, passend zu jedem Dienst."],
    ["Bio", "Deine Link-in-Bio-Seite, zusammengesetzt aus Bausteinen."],
    ["Podcast", "Alle Podcast-Apps unter einem Link."],
    ["Tour", "Deine Konzerte mit eigenem Ticket-Link für jede Show."],
    ["Eigene Buttons", "Für Tickets, Merch, Presskit oder alles, was du sonst verlinken willst."],
  ]
    .map(([t, d]) => `<div class="type"><b>${esc(t)}</b><span>${esc(d)}</span></div>`)
    .join("");
  const artists = [
    "Ein Link für alle Streaming-Dienste, in Sekunden fertig",
    "Eine Bio-Seite statt Link-Sammlung: Releases, Tour, Merch und Socials an einem Ort",
    "Pre-Release mit Countdown, der am Release-Tag automatisch zum Release-Link wird",
    "Sehen, welche Story, welcher Post und welche Anzeige wirklich Klicks bringt",
    "Eigene Werbe-Pixel: Meta und TikTok lernen von echten Klicks",
    "Deine Links und ihre Historie bleiben, auch wenn du den Vertrieb wechselst",
  ]
    .map((t) => `<li>${esc(t)}</li>`)
    .join("");
  const labels = [
    "Ein Workspace pro Artist, sauber getrennt",
    "Mehrere Teammitglieder, jedes mit eigenem Login",
    "Unbegrenzte Links pro Workspace, Sammel-Import für den Katalog",
    "Eigene Domain, Logo und Design für jeden Workspace",
    "Eigenes Pixel je Workspace: Jeder Artist optimiert seine eigenen Anzeigen",
    "Impressum und Datenschutz je Workspace, auch für Kunden ohne eigene Website",
    "Klickquote je Dienst, Land und Kanal, Export als Tabelle",
  ]
    .map((t) => `<li>${esc(t)}</li>`)
    .join("");
  const values = [
    ["key", "Daten bei dir, nicht beim Vertrieb", "Jeder Besuch, jeder Klick, jede Kampagne landet in deinem Konto – nach Dienst, Land und Kanal. Labels laden alles als Tabelle herunter.", false],
    ["target", "Sauberes Tracking für deine Anzeigen", "Meta und TikTok bekommen die Klicks zusätzlich direkt vom Server, Bots werden vorher aussortiert. So lernt der Algorithmus von echten Fans.", false],
    ["mail", "Eigene Fan-Kontakte", "Fans tragen sich auf deiner Release-Seite ein und bestätigen per E-Mail. Die Liste gehört dir und lässt sich als Tabelle exportieren.", true],
    ["bell", "Release-Info statt Spam", "Am Release-Tag bekommen deine Fans genau eine kurze Nachricht: neuer Song, ein Link. Keine Newsletter-Flut, Abmeldung mit einem Klick.", true],
  ]
    .map(
      ([k, t, d, soon]) =>
        `<article class="value"><div class="feature-icon">${icon(k)}</div><div><h3>${esc(t)}${soon ? ' <em class="soon">Bald</em>' : ""}</h3><p>${esc(d)}</p></div></article>`
    )
    .join("");
  const compare = [
    ["Wem gehören die Daten?", "Meist dem Vertrieb", "Dir"],
    ["Eigene Werbe-Pixel", "Je nach Vertrieb eingeschränkt", "Meta + TikTok, Browser und Server"],
    ["Kanal-Auswertung", "Oft nur Gesamtklicks", "Je Kanal, Dienst, Land und Quelle"],
    ["Fan-Kontakte", "Bleiben beim Vertrieb oder fehlen", "Deine eigene Liste (bald)"],
    ["Eigene Domain", "Selten oder gegen Aufpreis", "Pro Workspace möglich"],
    ["Vertrieb wechseln", "Links und Historie weg", "Links und Historie bleiben"],
  ]
    .map(([q, a, b]) => `<div class="cmp-row" role="row"><span role="rowheader">${esc(q)}</span><span class="cmp-no">${esc(a)}</span><span class="cmp-yes">${esc(b)}</span></div>`)
    .join("");
  const flow = [
    ["Fan öffnet deinen Link", "Zum Beispiel aus Story, Anzeige, QR-Code oder Bio. RLSD erkennt Quelle und Kanal (Instagram, TikTok, Meta Ads …) und liest Kampagnen-Parameter wie UTM, fbclid und ttclid."],
    ["Fan entscheidet über Tracking", "Ein Cookie-Hinweis fragt vorher. Ohne Zustimmung geht nichts an Meta oder TikTok. RLSD zählt trotzdem anonym mit."],
    ["Bots fliegen raus", "Bots und Zugriffe aus Rechenzentren werden aussortiert. Deine Zahlen zeigen echte Menschen."],
    ["Fan tippt auf Spotify, Apple Music …", "RLSD zählt den Klick samt Dienst, Land und Kanal und leitet den Fan sofort weiter."],
    ["Meldung an Meta und TikTok", "Das Ereignis geht aus dem Browser (Pixel) und zusätzlich vom Server (Conversions API) raus, beide mit derselben Ereignis-ID. Meta zählt es nur einmal und bekommt es auch dann, wenn ein Browser das Pixel blockiert."],
    ["Du siehst, was funktioniert", "Besuche, eindeutige Besucher, Klicks und Klickquote, aufgeschlüsselt nach Dienst, Land, Kanal und Quelle. Als Tabelle exportierbar."],
  ]
    .map(([t, d], i) => `<li><b>${i + 1}</b><h3>${esc(t)}</h3><p>${esc(d)}</p></li>`)
    .join("");
  const trackBenefits = [
    "Anzeigen auf echte Klicks zu Spotify & Co. optimieren statt nur auf Seitenaufrufe",
    "Kampagnen vergleichen: Welcher Kanal, welches Motiv und welches Land bringt die meisten Klicks?",
    "Ein Pixel pro Workspace: Labels halten die Daten jedes Artists getrennt",
    "Ampel und Testknopf zeigen sofort, ob alles ankommt",
    "Zugangsschlüssel werden verschlüsselt gespeichert",
    "Schritt-für-Schritt-Anleitung für Meta und TikTok, auch ohne Vorkenntnisse",
  ]
    .map((t) => `<li>${esc(t)}</li>`)
    .join("");
  const faq = [
    ["Brauche ich Meta oder TikTok, um RLSD zu nutzen?", "Nein. RLSD zählt Besuche und Klicks immer selbst. Pixel und Conversions API brauchst du nur, wenn du Anzeigen schaltest und dem Werbenetzwerk melden willst, welche Klicks etwas gebracht haben."],
    ["Wie geht RLSD mit Datenschutz um?", "Die Daten liegen in Frankfurt, IP-Adressen werden nicht gespeichert, und die Pixel senden erst nach Zustimmung im Cookie-Hinweis. Besucher-Kennungen und Herkunftsdaten werden nach 90 Tagen gelöscht. Für deinen Workspace gibt es außerdem ein eigenes Impressum und eine Datenschutzerklärung."],
    ["Was kostet RLSD?", "Schreib uns kurz. Wir richten deinen Workspace ein und nennen dir ein Paket, das zu deinem Roster passt."],
    ["Kann ich meine bestehenden Links mitnehmen?", "Ja. Mit dem Sammel-Import legst du viele Links auf einmal an, der Scanner ergänzt die Dienste."],
    ["Was passiert, wenn ein Dienst am Release-Tag noch fehlt?", "RLSD sucht automatisch weiter und ergänzt den Dienst, sobald er online ist. Fans sehen immer, was schon verfügbar ist."],
    ["Kann ich eine eigene Domain nutzen?", "Ja, in den Label-Paketen. Du trägst zum Beispiel link.deinlabel.de ein und legst beim Domain-Anbieter einen DNS-Eintrag an. RLSD prüft ihn und schaltet die Domain frei."],
  ]
    .map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`)
    .join("");
  const svcs = ["spotify", "apple_music", "youtube_music", "deezer", "amazon_music", "tidal", "soundcloud", "beatport", "bandcamp", "audiomack", "shazam", "bandsintown"]
    .map((k) => `<span style="--c:${serviceInfo(k).ink}">${iconSvg(k, 18)}${esc(serviceInfo(k).label)}</span>`)
    .join("");
  const allSvcs = Object.keys(GROUPS)
    .map((g) => {
      const items = Object.keys(SERVICES)
        .filter((k) => SERVICES[k].group === g)
        .sort((a, b) => SERVICES[a].order - SERVICES[b].order)
        .map((k) => `<span style="--c:${serviceInfo(k).ink || serviceInfo(k).color}">${iconSvg(k, 16)}${esc(serviceInfo(k).label)}</span>`)
        .join("");
      return items ? `<div class="svc-group"><h4>${esc(GROUPS[g])}</h4><div>${items}</div></div>` : "";
    })
    .join("");
  const row = (k) => {
    const i = serviceInfo(k);
    return `<div class="phone-row" style="--c:${i.color};--fg:${i.fg}"><i>${iconSvg(k, 15)}</i>${esc(i.label)}<b>Play</b></div>`;
  };

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand)} – Smartlinks für Releases, Bio und Kampagnen</title>
<meta name="description" content="Smartlinks, Bio-Seiten, Pre-Releases und Tour-Seiten für Artists und Labels – mit Meta- und TikTok-Tracking, Kanal-Auswertung und deinen eigenen Daten.">
<meta name="theme-color" content="#ffffff">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
<header class="nav">
  <a class="logo" href="/"><span class="logo-mark" aria-hidden="true"></span>${esc(brand)}</a>
  <nav><a href="#daten">Deine Daten</a><a href="#funktionen">Funktionen</a><a href="#tracking">Tracking</a><a href="#so-gehts">So geht's</a><a href="#labels">Für Labels</a><a href="#faq">FAQ</a></nav>
  <a class="btn btn-ghost" href="/admin">Login</a>
</header>

<section class="hero">
  <div class="hero-copy">
    <span class="eyebrow">Smartlinks für Musik</span>
    <h1>Ein Link.<br><span class="grad">Jeder Dienst.</span><br>Jeder Fan.</h1>
    <p class="lead">Release-Links, Bio-Seiten, Pre-Releases und Tour-Seiten in Sekunden, mit sauberem Meta- und TikTok-Tracking. Die Daten und Fan-Kontakte gehören dir, nicht deinem Vertrieb.</p>
    <div class="cta-row">
      <a class="btn btn-primary" href="${mail}">Zugang anfragen</a>
      <a class="btn btn-ghost" href="#funktionen">Funktionen ansehen</a>
    </div>
    <ul class="checks"><li>Deine Daten</li><li>EU-Hosting</li><li>Tracking erst nach Zustimmung</li><li>Eigene Domain</li></ul>
  </div>
  <div class="hero-visual" aria-hidden="true">
    <div class="blob b1"></div><div class="blob b2"></div>
    <div class="phone">
      <div class="phone-cover"><span class="phone-chip">Out now</span></div>
      <div class="phone-title">Midnight Drive</div>
      <div class="phone-artist">Neue Single</div>
      ${row("spotify")}
      ${row("apple_music")}
      ${row("youtube_music")}
      ${row("deezer")}
    </div>
    <div class="float f1"><span class="dot green"></span>Spotify-Klick erkannt</div>
    <div class="float f2">${icon("chart")}<span>Klicks nach Kampagne</span></div>
    <div class="float f3">${icon("shield")}<span>Consent aktiv</span></div>
  </div>
</section>

<section class="services-strip" aria-label="Unterstützte Dienste"><p>Funktioniert mit</p><div>${svcs}</div>
  <details class="all-svcs"><summary>Alle ${Object.keys(SERVICES).length} Ziele anzeigen</summary><div class="svc-groups">${allSvcs}</div></details></section>

<section id="daten" class="section">
  <div class="section-head"><span class="eyebrow">Für Artists & Indie-Labels</span><h2>Deine Fans. <span class="grad">Deine Daten.</span></h2>
  <p>Smartlinks vom Vertrieb sind bequem – aber die Daten landen beim Vertrieb. Mit ${esc(brand)} gehören Klicks, Kampagnen-Ergebnisse und Fan-Kontakte dir. Du siehst sie, exportierst sie und nutzt sie für deinen nächsten Release.</p></div>
  <div class="values">${values}</div>
  <div class="compare" role="table" aria-label="Vergleich">
    <div class="cmp-row cmp-head" role="row"><span role="columnheader"></span><span role="columnheader">Smartlink vom Vertrieb</span><span role="columnheader">${esc(brand)}</span></div>
    ${compare}
  </div>
</section>

<section class="section">
  <div class="section-head"><span class="eyebrow">Link-Arten</span><h2>Für jeden Anlass die passende Seite</h2>
  <p>Alle sieben Arten nutzen dieselben Kanäle und dieselbe Auswertung.</p></div>
  <div class="types">${types}</div>
</section>

<section id="funktionen" class="section">
  <div class="section-head"><span class="eyebrow">Funktionen</span><h2>Alles, was ein Release braucht</h2>
  <p>Vom ersten Teaser bis zur Kampagnen-Auswertung – in einem Tool, das dir gehört.</p></div>
  <div class="features">${features}</div>
</section>

<section id="tracking" class="band dark"><div class="section band-in">
  <div class="section-head"><span class="eyebrow">Tracking</span><h2>Wissen, was Fans wirklich tun</h2>
  <p>So läuft das Tracking ab, vom Klick auf deinen Link bis zur Meldung an dein Werbekonto, und das bringt es dir.</p></div>
  <ol class="steps flow">${flow}</ol>
  <div class="split track-split">
    <div>
      <h2>Der Mehrwert für deine Kampagnen</h2>
      <p>Anzeigen sind nur so gut wie die Daten, aus denen Meta und TikTok lernen. ${esc(brand)} liefert ihnen saubere Signale statt Rauschen.</p>
      <ul class="list">${trackBenefits}</ul>
      <div class="cta-row"><a class="btn btn-ghost" href="/assets/hilfe/meta-tracking.html">Anleitung: Meta-Tracking einrichten</a><a class="btn btn-ghost" href="/assets/hilfe/tiktok-tracking.html">TikTok-Tracking</a></div>
    </div>
    <div class="mini-dash" aria-hidden="true">
      <div class="md-head"><span>Kampagnen-Auswertung</span><em>30 Tage</em></div>
      <div class="md-kpis"><div><b>Instagram</b><i style="--w:78%"></i></div><div><b>Meta Ads</b><i style="--w:64%"></i></div><div><b>TikTok</b><i style="--w:41%"></i></div><div><b>QR-Code</b><i style="--w:18%"></i></div></div>
      <div class="md-rows"><p><span>Pixel Meta</span><em class="pill live">Aktiv</em></p><p><span>Pixel TikTok</span><em class="pill live">Aktiv</em></p><p><span>Server-Meldung</span><em class="pill live">Gesendet</em></p></div>
    </div>
  </div>
</div></section>

<section id="so-gehts" class="section steps-section">
  <div class="section-head"><span class="eyebrow">So geht's</span><h2>In drei Schritten live</h2></div>
  <ol class="steps">
    <li><b>1</b><h3>Link einfügen</h3><p>Spotify-URL, UPC oder ISRC einfügen – Titel und Cover kommen automatisch.</p></li>
    <li><b>2</b><h3>Dienste prüfen</h3><p>Der Scanner findet Apple Music, Deezer & Co. Du ergänzt nur, was fehlt.</p></li>
    <li><b>3</b><h3>Teilen & messen</h3><p>Link in Bio, Story oder Anzeige – und live sehen, was Fans anklicken.</p></li>
  </ol>
</section>

<section id="labels" class="band tint"><div class="section band-in">
  <div class="section-head"><span class="eyebrow">Für wen</span><h2>Ob Artist oder Label: gebaut für deinen Alltag</h2></div>
  <div class="audience">
    <article><h3>Für Artists</h3><ul class="list">${artists}</ul></article>
    <article><h3>Für Labels &amp; Management</h3><ul class="list">${labels}</ul></article>
  </div>
</div></section>

<section id="faq" class="section faq">
  <div class="section-head"><span class="eyebrow">FAQ</span><h2>Häufige Fragen</h2></div>
  <div class="faq-list">${faq}</div>
</section>

<section class="cta-band">
  <h2>Bereit für deinen nächsten Release?</h2>
  <p>Wir richten deinen Workspace ein – du teilst den ersten Link noch heute.</p>
  <a class="btn btn-light" href="${mail}">Zugang anfragen</a>
</section>

<footer class="site-footer"><span>© ${new Date().getFullYear()} ${esc(brand)}${operator ? ` – ein Angebot der ${esc(operator)}` : ""}</span>
<span><a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a> · <a href="/admin">Login</a></span></footer>
</body>
</html>`;
}


// ---------- Gemeinsame Datenschutz-Abschnitte (Besucher von Smartlink-Seiten) ----------
// `verantw` = Name des Verantwortlichen für die Seite, `op` = Betreiber der Technik.
function privacyVisitorSections(op, verantw, privacyOwn) {
  const eu = "Meta Platforms Ireland Ltd., Merrion Road, Dublin 4, Irland";
  return `<h2>Hosting und Server-Protokolle</h2>
<p>Die Seiten werden über Cloudflare, Inc. (101 Townsend St., San Francisco, CA 94107, USA; für den EWR: Cloudflare Germany GmbH) ausgeliefert. Beim Aufruf verarbeitet Cloudflare technisch notwendig deine IP-Adresse, Browser-Angaben, Zeitpunkt und die aufgerufene Adresse, um die Seite auszuliefern und vor Angriffen und Missbrauch zu schützen. Wir speichern diese Angaben nicht dauerhaft in unserer Datenbank. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (sicherer und stabiler Betrieb). Mit Cloudflare besteht ein Vertrag zur Auftragsverarbeitung; die Übermittlung in die USA stützt sich auf den Angemessenheitsbeschluss zum EU-US Data Privacy Framework und ergänzend auf Standardvertragsklauseln.</p>
<h2>Was beim Aufruf einer Seite gespeichert wird</h2>
<p>Pro Aufruf speichern wir: aufgerufene Seite, Zeitpunkt, Land (aus der Verbindung abgeleitet, ohne IP-Adresse), Gerätetyp (Handy, Tablet, Computer), die Website, von der du kommst, ggf. Kampagnen-Parameter (utm_source, utm_medium, utm_campaign, utm_content) und die Facebook-Klick-ID (fbclid) aus der Adresse. Klickst du auf einen Dienst, speichern wir zusätzlich, welchen Dienst oder Button du gewählt hast. IP-Adressen werden nicht gespeichert. Zweck ist die Auswertung, welche Kanäle, Anzeigen und Dienste genutzt werden. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Reichweitenmessung für ${esc(verantw)}).</p>
<p>Zusätzlich bilden wir pro Aufruf einen anonymen Tages-Code aus IP-Adresse, Browser-Angaben und Seite mit einem täglich wechselnden Schlüssel. Er ist nicht auf dich zurückrechenbar, kommt ohne Cookie oder Speicherung auf deinem Gerät aus und dient nur dazu zu zählen, wie viele verschiedene Personen an einem Tag da waren. Die IP-Adresse selbst wird dabei nicht gespeichert.</p>
<p>Aufrufe, die erkennbar von Robotern, Vorschau-Diensten oder Rechenzentren stammen, sowie Aufrufe der angemeldeten Betreiber werden nicht gezählt.</p>
<h2>Weiterleitung zu Musikdiensten und anderen Zielen</h2>
<p>Wenn du auf einen Dienst oder einen Link klickst, leiten wir dich über unseren Server zum Ziel weiter und speichern den Klick (Dienst, Zeitpunkt, Land, Gerätetyp, Kampagnen-Angaben). Ab der Weiterleitung gilt die Datenschutzerklärung des Ziels (zum Beispiel Spotify, Apple Music, Deezer, YouTube, Amazon Music, TIDAL, Bandcamp, Ticketanbieter). Wir haben darauf keinen Einfluss.</p>
<h2>Cookies und ähnliche Speicherungen</h2>
<p>Notwendige Einträge brauchen keine Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG), alle anderen nur mit deiner Zustimmung (§ 25 Abs. 1 TDDDG, Art. 6 Abs. 1 lit. a DSGVO):</p>
<ul>
<li><b>sl_consent</b>: merkt sich deine Auswahl im Cookie-Hinweis, 6 Monate. Notwendig.</li>
<li><b>sl_pref</b>: nur wenn der Link „Wiederkehrende Besucher direkt weiterleiten“ nutzt; merkt sich den zuletzt gewählten Dienst (nur den Dienstnamen), 6 Monate. Notwendig für diese von dir gewählte Funktion.</li>
<li><b>sl_vid</b>: zufällige Kennung deines Browsers, nur mit Zustimmung, 6 Monate. Wird nur gehasht an Meta und TikTok übergeben, um Ereignisse deinem Browser zuzuordnen.</li>
<li><b>_fbp, _fbc</b> (Meta) und <b>_ttp, ttclid</b> (TikTok): setzen die Werbe-Pixel selbst, nur mit Zustimmung (Laufzeit nach Vorgabe der Anbieter, in der Regel bis zu 90 Tage bzw. 13 Monate).</li>
</ul>
<p>Widerruf: Über „Cookies“ im Seitenfuß kannst du deine Auswahl jederzeit ändern. Lehnst du ab, nachdem du zugestimmt hattest, löschen wir die genannten Einträge und laden die Seite ohne Pixel neu. Der Widerruf wirkt für die Zukunft; die bis dahin erfolgte Verarbeitung bleibt rechtmäßig.</p>
<h2>Meta Pixel, TikTok Pixel und serverseitige Meldung (nur mit Zustimmung)</h2>
<p>Ohne deine Zustimmung werden weder Pixel geladen noch Daten an Meta oder TikTok gesendet. Stimmst du zu (Art. 6 Abs. 1 lit. a DSGVO), melden wir Seitenaufruf und Klick an ${eu} und, sofern ${esc(verantw)} es eingerichtet hat, an TikTok Technology Limited, 10 Earlsfort Terrace, Dublin, Irland (und TikTok Information Technologies UK Limited), um Werbekampagnen auszuwerten und zu optimieren. Das geschieht im Browser (Pixel) und zusätzlich von unserem Server (Conversions API bzw. Events API) mit denselben Daten: Ereignis, Zeitpunkt, aufgerufene Seite, Dienst, IP-Adresse und Browser-Angaben (werden nur weitergegeben, nicht bei uns gespeichert), Land und Stadt aus der Verbindung, gehashte Browser-Kennung (sl_vid), Klick-IDs (fbclid, ttclid) und die Cookies _fbp/_fbc/_ttp. Dabei können Daten in die USA und andere Drittländer übermittelt werden (Grundlage: EU-US Data Privacy Framework bzw. Standardvertragsklauseln der Anbieter). Meta und TikTok verarbeiten die Daten auch für eigene Zwecke nach ihren Datenschutzerklärungen. Für die Erhebung und Weitergabe an Meta bzw. TikTok sind ${esc(verantw)} und ${esc(op)} gemeinsam verantwortlich (Art. 26 DSGVO); die Pflichten gegenüber dir (Information, Einwilligung) erfüllen wir mit dieser Erklärung und dem Cookie-Hinweis. Anfragen kannst du an die in dieser Erklärung genannte Stelle richten.</p>
<h2>Eingebettete Inhalte (nur nach deinem Klick)</h2>
<p>Manche Seiten enthalten Videos oder Player von YouTube (youtube-nocookie.com, Google Ireland Limited), Vimeo (Vimeo, Inc., USA), Spotify (Spotify AB, Schweden), SoundCloud (SoundCloud Global Limited &amp; Co. KG, Berlin), Apple Music (Apple Distribution International Ltd., Irland) und Deezer (Deezer S.A., Frankreich). Sie werden erst geladen, wenn du auf die Vorschau tippst. Ab dann überträgt dein Browser IP-Adresse und Browser-Angaben an den jeweiligen Anbieter, und es können Cookies gesetzt werden. Rechtsgrundlage ist deine Einwilligung durch den Klick (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG). Es gelten die Datenschutzerklärungen der Anbieter.</p>
<h2>Cover, Bilder und Musikdienst-Daten</h2>
<p>Cover und Bilder werden über unseren Server ausgeliefert, sodass beim Aufruf einer Seite keine Daten von dir an Musikdienste gehen. Titel, Cover und Links beziehen wir serverseitig von Schnittstellen der Dienste (z. B. Spotify, Apple/iTunes, Deezer, YouTube, TIDAL, MusicBrainz). Dabei werden nur Informationen zu Veröffentlichungen abgefragt, keine Besucherdaten. Logos der Dienste stammen von Simple Icons (CC0) und sind lokal eingebunden.</p>
<h2>E-Mail-Liste (falls auf der Seite angeboten)</h2>
<p>Trägst du dich in eine E-Mail-Liste ein, speichern wir deine E-Mail-Adresse, den Zeitpunkt, den genauen Wortlaut deiner Einwilligung, die Seite der Anmeldung und dein Land (Art. 6 Abs. 1 lit. a DSGVO). Du bekommst zuerst eine Bestätigungs-Mail (Double-Opt-in); ohne Bestätigung bekommst du nichts und der Eintrag wird nach 14 Tagen gelöscht. Verantwortlich für die Liste ist ${esc(verantw)}; wir speichern und versenden in dessen Auftrag. Abmelden kannst du dich jederzeit über den Link in jeder E-Mail, danach ist keine Werbung mehr möglich. Die Einwilligung gilt bis zum Widerruf; Adressen löschen wir nach Abmeldung bzw. auf Anforderung (Nachweis der Einwilligung ggf. bis zum Ende der Verjährungsfrist).</p>
<h2>Speicherdauer</h2>
<p>Einzeldaten zu Aufrufen und Klicks (Seite, Zeitpunkt, Land, Gerätetyp, Kampagnen-Angaben, Dienst) speichern wir, solange ${esc(verantw)} die Seite betreibt. Facebook-Klick-ID, Herkunfts-Website, Tages-Code und Ereignis-ID werden nach 90 Tagen aus den Einzeldaten entfernt. Die Zähler (Anzahl pro Tag) bleiben ohne Personenbezug bestehen. Cookies laufen nach den oben genannten Fristen ab.</p>
<h2>Empfänger und Auftragsverarbeiter</h2>
<p>${esc(op)} (Entwicklung und Betrieb der Technik), Cloudflare (Hosting, Auslieferung, Sicherheit), Supabase (Datenbank, Server in Frankfurt am Main; Supabase, Inc., USA, als Anbieter), Meta und TikTok nur nach deiner Zustimmung, eingebettete Anbieter nur nach deinem Klick. Mit unseren Dienstleistern bestehen, soweit erforderlich, Verträge zur Auftragsverarbeitung nach Art. 28 DSGVO. Eine Weitergabe zu Werbezwecken an weitere Dritte findet nicht statt.</p>
<h2>Deine Rechte</h2>
<p>Du hast das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21 DSGVO). Eine erteilte Einwilligung kannst du jederzeit mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO). Du kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), zum Beispiel bei der Berliner Beauftragten für Datenschutz und Informationsfreiheit, Alt-Moabit 59-61, 10555 Berlin, oder bei der Behörde an deinem Wohnort. Da wir keine IP-Adressen, Namen oder Kontodaten von Besuchern speichern, können wir einzelne Aufrufe in der Regel keiner Person zuordnen; für eine Auskunft helfen uns Angaben wie Zeitpunkt und aufgerufene Seite. Die Bereitstellung deiner Daten ist weder gesetzlich noch vertraglich vorgeschrieben; ohne sie kannst du die Seiten trotzdem nutzen. Eine automatisierte Entscheidungsfindung einschließlich Profiling findet nicht statt.</p>`;
}

// ---------- Impressum und Datenschutz (Betreiberdaten aus wrangler.toml) ----------
export function renderLegal(kind, env, brand) {
  const op = {
    name: env.OPERATOR_NAME || "",
    address: env.OPERATOR_ADDRESS || "",
    manager: env.OPERATOR_MANAGER || "",
    email: env.OPERATOR_EMAIL || "",
    phone: env.OPERATOR_PHONE || "",
    register: env.OPERATOR_REGISTER || "",
    vat: env.OPERATOR_VAT || "",
  };
  const missing = ["name", "address", "manager", "email", "register"].filter((k) => !op[k]);
  const line = (label, v) => (v ? `<p><b>${esc(label)}</b><br>${esc(v).replace(/\s*\|\s*/g, "<br>")}</p>` : "");
  const warn = missing.length
    ? `<p class="legal-warn">Angaben unvollständig – bitte in wrangler.toml ergänzen: ${missing.map((m) => "OPERATOR_" + m.toUpperCase()).join(", ")}</p>`
    : "";
  const body =
    kind === "impressum"
      ? `<h1>Impressum</h1>${warn}
${line("Anbieter", [op.name, op.address].filter(Boolean).join(" | "))}
${line("Vertreten durch", op.manager ? "Geschäftsführer: " + op.manager : "")}
${line("Kontakt", [op.email && "E-Mail: " + op.email, op.phone && "Telefon: " + op.phone].filter(Boolean).join(" | "))}
${line("Registereintrag", op.register)}
${line("Umsatzsteuer-ID gemäß § 27a UStG", op.vat)}
<h2>Streitschlichtung</h2><p>Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
<h2>Hinweis</h2><p>${esc(brand)} ist unabhängig und steht in keiner Verbindung zu Spotify, Apple, Deezer oder anderen Musikdiensten.</p>
<p class="muted">${esc(brand)} ist ein Angebot der ${esc(op.name || "Betreiberin")}. Die einzelnen Landingpages gestalten die jeweiligen Labels und Artists; für deren Inhalte sind sie selbst verantwortlich.</p>`
      : `<h1>Datenschutz</h1>${warn}
<p class="legal-warn">Entwurf – vor dem öffentlichen Start bitte rechtlich prüfen lassen.</p>
<p class="muted">Stand: Dezember 2026</p>
<h2>1. Verantwortlicher und Rollen</h2>
<p>${esc([op.name, op.address].filter(Boolean).join(", "))}${op.manager ? ", Geschäftsführer: " + esc(op.manager) : ""}${op.email ? ", E-Mail: " + esc(op.email) : ""}.</p>
<p>${esc(brand)} ist eine Plattform für Smartlinks, Release-, Bio- und Tour-Seiten. Für die Besucher dieser Seiten gilt: Die Seiten gestalten und betreiben die jeweiligen Artists und Labels („Eine Seite von …“ im Seitenfuß); sie entscheiden über Zweck und Mittel und sind Verantwortliche, auch für ihre Werbe-Pixel und Kampagnen. ${esc(op.name || "Die Betreiberin")} stellt die Technik als Auftragsverarbeiter bereit und ist Verantwortliche für die Technik der Plattform selbst, für Login, Konten und die Startseite. Haben Artist oder Label eine eigene Datenschutzerklärung hinterlegt, ist sie im Seitenfuß verlinkt.</p>
<h2>2. Startseite, Login und Konten</h2>
<p><b>Startseite:</b> Beim Aufruf von ${esc(brand)} selbst gelten die Angaben zu Hosting, Server-Protokollen und Cookies unten. Es werden keine Werbe-Pixel geladen.</p>
<p><b>Login und Konto:</b> Wer ein Konto hat oder bekommt, meldet sich mit E-Mail-Adresse und einem Einmal-Code an, den wir per E-Mail schicken (Dienst: Supabase Auth, E-Mail-Versand über unseren Dienstleister). Wir speichern E-Mail-Adresse, Name (freiwillig), Rolle und Zuordnung zu Workspaces, Zeitpunkt der letzten Anmeldung und Sperrstatus. Nach der Anmeldung setzt der Server das Cookie <b>sl_admin</b> (Login-Sitzung, technisch notwendig). Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Nutzungsverhältnis) und lit. f (Sicherheit). Die Daten bleiben bis zur Löschung des Kontos gespeichert; Sitzungen laufen von selbst ab.</p>
<p><b>Inhalte von Workspaces:</b> Was Artists und Labels in ihrem Workspace eintragen (Links, Texte, Bilder, Impressum, Pixel-Einstellungen), speichern wir in ihrem Auftrag, solange der Workspace besteht.</p>
<p><b>Kontakt:</b> Schreibst du uns per E-Mail, verarbeiten wir deine Angaben, um die Anfrage zu beantworten (Art. 6 Abs. 1 lit. b oder f DSGVO) und löschen sie, wenn sie erledigt ist und keine Aufbewahrungspflicht besteht.</p>
${privacyVisitorSections(op.name || "Die Betreiberin", "den jeweiligen Artists und Labels", false)}`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${kind === "impressum" ? "Impressum" : "Datenschutz"} – ${esc(brand)}</title><meta name="robots" content="noindex">
<link rel="stylesheet" href="/assets/styles.css"></head>
<body><div class="backdrop" aria-hidden="true"></div><main class="card legal">${body}
<p><a href="/">← Zur Startseite</a></p></main>
<footer><span class="powered">Powered by <b>${esc(brand)}</b></span></footer></body></html>`;
}

// ---------- Impressum und Datenschutz eines Kunden (für Kunden ohne eigene Website) ----------
export function renderWorkspaceLegal(kind, ws, env, brand) {
  const i = ws.imprint || {};
  const op = env.OPERATOR_NAME || "die Betreiberin";
  const line = (label, v) => (v ? `<p><b>${esc(label)}</b><br>${esc(v).replace(/\s*(\||\n)\s*/g, "<br>")}</p>` : "");
  const body =
    kind === "impressum"
      ? `<h1>Impressum</h1>
${line("Angaben gemäß § 5 DDG", [i.name, i.address].filter(Boolean).join("\n"))}
${line("Vertreten durch", i.representative)}
${line("Kontakt", [i.email && "E-Mail: " + i.email, i.phone && "Telefon: " + i.phone].filter(Boolean).join("\n"))}
${line("Registereintrag", i.register)}
${line("Umsatzsteuer-ID gemäß § 27a UStG", i.vat)}
<p class="muted">Technischer Dienstleister: ${esc(op)} (${esc(brand)}). <a href="/impressum">Impressum von ${esc(brand)}</a></p>`
      : `<h1>Datenschutz</h1>
<p class="muted">Stand: Dezember 2026</p>
<h2>Verantwortlich</h2><p>${esc(i.name || "")}${i.address ? "<br>" + esc(i.address).replace(/\s*(\||\n)\s*/g, "<br>") : ""}${i.email ? "<br>E-Mail: " + esc(i.email) : ""}</p>
<p>Diese Seiten laufen über ${esc(brand)}, einen Dienst der ${esc(op)}, die uns die Technik als Auftragsverarbeiter bereitstellt. Die Datenschutzerklärung von ${esc(brand)} findest du unter <a href="/datenschutz">/datenschutz</a>.</p>
${privacyVisitorSections(op, i.name || ws.name, true)}`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${kind === "impressum" ? "Impressum" : "Datenschutz"} – ${esc(i.name || ws.name)}</title><meta name="robots" content="noindex">
<link rel="stylesheet" href="/assets/styles.css"></head>
<body><div class="backdrop" aria-hidden="true"></div><main class="card legal">${body}</main>
<footer><span><a href="/${esc(ws.slug)}/impressum">Impressum</a> · <a href="/${esc(ws.slug)}/datenschutz">Datenschutz</a></span><span class="powered">Powered by <b>${esc(brand)}</b></span></footer></body></html>`;
}
