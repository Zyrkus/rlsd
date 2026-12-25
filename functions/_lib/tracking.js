// Tracking: Cookies, Gerätetyp, Bot-/Rechenzentrumsfilter, anonyme Tagesbesucher, Quellen-Erkennung,
// Pixel-Einstellungen je Workspace und Server-Ereignisse (Meta Conversions API, TikTok Events API).
import { select } from "./supabase.js";

export function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try { return decodeURIComponent(v.join("=")); } catch { return v.join("="); }
    }
  }
  return null;
}

export function hasConsent(request) {
  return getCookie(request, "sl_consent") === "1";
}

// Netze großer Rechenzentren/Clouds: Aufrufe von dort sind fast nie echte Fans (Crawler, Vorschau-Dienste, Bots).
// Quelle: öffentliche ASN-Zuordnung der Anbieter. Cloudflare liefert die ASN kostenlos in request.cf.asn.
const DATACENTER_ASN = new Set([
  16509, 14618, 8987, // Amazon AWS
  15169, 396982, 19527, // Google Cloud
  8075, 8068, // Microsoft Azure
  14061, // DigitalOcean
  16276, // OVH
  24940, 213230, // Hetzner
  63949, // Linode/Akamai
  20473, // Vultr/Choopa
  45102, // Alibaba Cloud
  132203, // Tencent Cloud
  31898, // Oracle Cloud
  9009, // M247
  51167, // Contabo
  12876, // Scaleway
  60781, 28753, // Leaseweb
  36352, // ColoCrossing
  62567, // DigitalOcean (2)
  14956, // RouterHosting
  212238, // Datacamp/CDN77
]);
const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|preview|headless|phantom|puppeteer|playwright|lighthouse|python-requests|python-urllib|curl\/|wget|go-http-client|axios|node-fetch|okhttp|java\/|httpclient|scrapy|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|whatsapp\/|telegrambot|discordbot|slackbot|skypeuripreview|linkedinbot|pinterestbot|redditbot|twitterbot|applebot|bingpreview|duckduckbot/i;

export function isDatacenter(request) {
  const asn = Number(request.cf?.asn);
  return !!asn && DATACENTER_ASN.has(asn);
}

export function deviceType(request) {
  const ua = request.headers.get("User-Agent") || "";
  if (!ua || BOT_UA.test(ua) || isDatacenter(request)) return "bot";
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone/i.test(ua)) return "mobile";
  return "desktop";
}

export function referrerHost(request) {
  try {
    return new URL(request.headers.get("Referer") || "").hostname || null;
  } catch {
    return null;
  }
}

// ---------- Anonyme Tagesbesucher ----------
// Aus IP, Browser, Workspace und Tagesschlüssel entsteht ein Code, der jeden Tag wechselt.
// Die IP-Adresse wird nicht gespeichert, und aus dem Code lässt sich weder die IP noch die Person zurückrechnen.
// Kein Cookie nötig: dieselbe Person zählt an einem Tag einmal.
function trackingSecret(env) {
  return env.TRACKING_SECRET || env.ADMIN_SESSION_SECRET || env.ADMIN_PASSWORD || env.SUPABASE_SERVICE_KEY || "rlsd";
}
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function visitorId(env, request, workspaceId, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = request.headers.get("User-Agent") || "";
  if (!ip && !ua) return null;
  // Der Tagesschlüssel wird aus dem Geheimnis abgeleitet und nirgends gespeichert
  const daily = await hmacHex(trackingSecret(env), "visitor-salt|" + day);
  return (await hmacHex(daily, `${ip}|${ua}|${workspaceId || ""}`)).slice(0, 16);
}

// ---------- Quellen-Erkennung ----------
// Liefert einen festen Schlüssel aus SOURCES. Reihenfolge: Werbe-Klick-IDs, UTM, In-App-Browser, Herkunfts-Website.
export const SOURCES = {
  meta_ads: "Meta Ads", tiktok_ads: "TikTok Ads", google_ads: "Google Ads", snap_ads: "Snapchat Ads", spotify_ads: "Spotify Ads",
  youtube_ads: "YouTube Ads", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  x: "X / Twitter", threads: "Threads", snapchat: "Snapchat", whatsapp: "WhatsApp", telegram: "Telegram", reddit: "Reddit",
  pinterest: "Pinterest", linkedin: "LinkedIn", discord: "Discord", linktree: "Linktree", spotify: "Spotify", google: "Google",
  search: "Suchmaschine", network: "Label-Netzwerk", newsletter: "Newsletter / E-Mail", qr: "QR-Code", web: "Andere Website", direct: "Direkt",
};
const PAID = /^(paid|cpc|cpm|ppc|ads?|paid_?social|paidsocial|social_?paid|sponsored|display|video_?ads?)$/i;
const NET = [
  ["instagram", /(^|\.)instagram\.com$|^ig$|^insta(gram)?$|^l\.instagram\.com$/i],
  ["facebook", /(^|\.)facebook\.com$|^fb(\.me)?$|^facebook$|(^|\.)fb\.com$|^l\.facebook\.com$|^lm\.facebook\.com$|^m\.facebook\.com$/i],
  ["meta", /^meta$/i],
  ["tiktok", /(^|\.)tiktok\.com$|^tiktok$|^tt$/i],
  ["youtube", /(^|\.)youtube\.com$|^youtu\.be$|^youtube$|^yt$/i],
  ["x", /(^|\.)twitter\.com$|^t\.co$|^x\.com$|^twitter$|^x$/i],
  ["threads", /(^|\.)threads\.net$|^threads$/i],
  ["snapchat", /(^|\.)snapchat\.com$|^snapchat$|^snap$/i],
  ["whatsapp", /(^|\.)whatsapp\.(com|net)$|^wa\.me$|^whatsapp$/i],
  ["telegram", /(^|\.)t\.me$|(^|\.)telegram\.(org|me)$|^telegram$/i],
  ["reddit", /(^|\.)reddit\.com$|^reddit$/i],
  ["pinterest", /(^|\.)pinterest\.[a-z.]+$|^pin\.it$|^pinterest$/i],
  ["linkedin", /(^|\.)linkedin\.com$|^lnkd\.in$|^linkedin$/i],
  ["discord", /(^|\.)discord(app)?\.com$|^discord$/i],
  ["linktree", /(^|\.)linktr\.ee$|^linktree$/i],
  ["spotify", /(^|\.)spotify\.com$|^spotify$/i],
  ["google", /(^|\.)google\.[a-z.]+$|^google$/i],
  ["search", /(^|\.)(bing\.com|duckduckgo\.com|ecosia\.org|yahoo\.com|qwant\.com|startpage\.com|search\.brave\.com)$/i],
  ["newsletter", /^(e-?mail|newsletter|mailchimp|brevo|sendinblue|klaviyo|substack)$/i],
  ["qr", /^qr(code)?$/i],
];
function netOf(v) {
  if (!v) return null;
  for (const [k, re] of NET) if (re.test(v)) return k;
  return null;
}
export function detectSource(url, request) {
  const q = url.searchParams;
  // Karte „Neu beim Label“ auf einer anderen Artist-Seite
  if (q.get("src") === "network") return "network";
  const us = (q.get("utm_source") || "").trim().toLowerCase();
  const um = (q.get("utm_medium") || "").trim().toLowerCase();
  const paid = PAID.test(um);
  const usNet = netOf(us);
  if (q.get("ttclid") || (paid && usNet === "tiktok")) return "tiktok_ads";
  if (q.get("gclid") || q.get("gbraid") || q.get("wbraid") || (paid && usNet === "google")) return "google_ads";
  if (q.get("ScCid") || (paid && usNet === "snapchat")) return "snap_ads";
  if (paid && usNet === "spotify") return "spotify_ads";
  if (paid && usNet === "youtube") return "youtube_ads";
  if (paid && ["instagram", "facebook", "meta"].includes(usNet)) return "meta_ads";
  // fbclid kommt bei Anzeigen und bei normalen Links aus Facebook/Instagram; ohne UTM gilt: bezahlt nur mit utm_medium
  if (usNet === "meta") return paid ? "meta_ads" : "facebook";
  if (usNet) return usNet;
  if (/^(e-?mail|newsletter)$/.test(um)) return "newsletter";
  if (um === "qr" || um === "print" || um === "offline") return "qr";
  const ua = request.headers.get("User-Agent") || "";
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return q.get("fbclid") && paid ? "meta_ads" : "facebook";
  if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua)) return "tiktok";
  if (/Snapchat/i.test(ua)) return "snapchat";
  if (/LinkedInApp/i.test(ua)) return "linkedin";
  if (/Pinterest/i.test(ua)) return "pinterest";
  if (/Threads|Barcelona/i.test(ua)) return "threads";
  const host = referrerHost(request);
  const refNet = netOf(host);
  if (refNet) return refNet;
  if (q.get("fbclid")) return "facebook";
  if (us) return "web";
  if (host && host !== url.hostname) return "web";
  return "direct";
}
export const validSource = (s) => (s && Object.prototype.hasOwnProperty.call(SOURCES, s) ? s : null);

// ---------- Pixel-Einstellungen je Workspace ----------
// Zugriffstokens werden mit AES-GCM verschlüsselt gespeichert; Schlüssel nur im Cloudflare-Secret.
async function aesKey(env) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rlsd-integrations|" + trackingSecret(env)));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function encryptSecret(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(text)));
  return "v1:" + b64(iv) + ":" + b64(ct);
}
export async function decryptSecret(env, enc) {
  if (!enc || !enc.startsWith("v1:")) return null;
  try {
    const [, iv, ct] = enc.split(":");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(env), unb64(ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

export const CLICK_EVENTS = ["lead", "custom", "spotify_lead"];
// Lädt Meta- und TikTok-Einstellungen eines Workspace (kurz zwischengespeichert). Ohne Eintrag gilt für Meta
// die alte globale Einstellung aus den Cloudflare-Secrets (META_PIXEL_ID / META_CAPI_TOKEN).
const cache = new Map();
export async function loadTracking(env, workspaceId, { fresh = false } = {}) {
  const hit = cache.get(workspaceId);
  if (!fresh && hit && hit.at > Date.now() - 60000) return hit.cfg;
  let rows = [];
  try {
    rows = workspaceId
      ? await select(env, "integrations", `select=provider,external_id,secret_enc,test_code,settings,enabled&workspace_id=eq.${workspaceId}&link_id=is.null&country=eq.`)
      : [];
  } catch (e) {
    console.error(e);
  }
  const cfg = { meta: null, tiktok: null };
  for (const r of rows) {
    if (!r.enabled || !r.external_id) continue;
    if (r.provider !== "meta" && r.provider !== "tiktok") continue;
    cfg[r.provider] = {
      id: r.external_id,
      token: await decryptSecret(env, r.secret_enc),
      testCode: r.test_code && r.settings?.test_until && new Date(r.settings.test_until) > new Date() ? r.test_code : null,
      clickEvent: CLICK_EVENTS.includes(r.settings?.click_event) ? r.settings.click_event : "lead",
    };
  }
  if (!cfg.meta && env.META_PIXEL_ID) {
    cfg.meta = { id: env.META_PIXEL_ID, token: env.META_CAPI_TOKEN || null, testCode: env.META_TEST_EVENT_CODE || null, clickEvent: "custom", global: true };
  }
  cache.set(workspaceId, { at: Date.now(), cfg });
  return cfg;
}
export function clearTrackingCache(workspaceId) {
  cache.delete(workspaceId);
}

// Meta-Ereignisname für einen Klick auf einen Dienst
export function metaClickEvent(clickEvent, service) {
  if (clickEvent === "custom") return { name: service === "spotify" ? "SpotifyClick" : "ServiceClick", custom: true };
  if (clickEvent === "spotify_lead") return service === "spotify" ? { name: "Lead", custom: false } : { name: "ServiceClick", custom: true };
  return { name: "Lead", custom: false };
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// fbc-Wert: aus dem _fbc-Cookie oder aus dem fbclid der Anzeige gebildet.
function fbcValue(request, url) {
  const cookie = getCookie(request, "_fbc");
  if (cookie) return cookie;
  const fbclid = url.searchParams.get("fbclid");
  return fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined;
}

// Sendet ein Ereignis an die Meta Conversions API. Nur aufrufen, wenn Einwilligung vorliegt.
// IP und User-Agent werden nur hier weitergegeben und nicht gespeichert.
// Rückgabe: { status: "sent" | "disabled" | "error_<code>", detail?: Text der Fehlermeldung, received?: Anzahl }
export async function sendCapiEvent(env, request, url, { eventName, eventId, customData = {}, meta, sourceUrl, testCode }) {
  const cfg = meta === undefined ? (env.META_PIXEL_ID ? { id: env.META_PIXEL_ID, token: env.META_CAPI_TOKEN, testCode: env.META_TEST_EVENT_CODE } : null) : meta;
  if (!cfg?.id || !cfg?.token) return { status: "disabled" };
  const vid = getCookie(request, "sl_vid");
  const country = request.cf?.country;
  const body = {
    data: [
      {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: "website",
        event_source_url: sourceUrl || url.toString(),
        user_data: {
          client_ip_address: request.headers.get("CF-Connecting-IP") || undefined,
          client_user_agent: request.headers.get("User-Agent") || undefined,
          fbc: fbcValue(request, url),
          fbp: getCookie(request, "_fbp") || undefined,
          external_id: vid && /^[a-z0-9-]{8,64}$/i.test(vid) ? [await sha256(vid)] : undefined,
          country: country && country !== "XX" ? [await sha256(country.toLowerCase())] : undefined,
          ct: request.cf?.city ? [await sha256(String(request.cf.city).toLowerCase().replace(/[^a-z]/g, ""))] : undefined,
          zp: request.cf?.postalCode ? [await sha256(String(request.cf.postalCode).toLowerCase().replace(/\s/g, ""))] : undefined,
        },
        custom_data: customData,
      },
    ],
  };
  const tc = testCode !== undefined ? testCode : cfg.testCode;
  if (tc) body.test_event_code = tc;
  const version = env.META_API_VERSION || "v21.0";
  const res = await fetch(
    `https://graph.facebook.com/${version}/${encodeURIComponent(cfg.id)}/events?access_token=${encodeURIComponent(cfg.token)}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  );
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { status: "sent", received: data.events_received };
  return { status: `error_${res.status}`, code: data?.error?.code, subcode: data?.error?.error_subcode, detail: String(data?.error?.error_user_msg || data?.error?.message || "").slice(0, 300) };
}

// TikTok Events API (serverseitig). Ereignisse: ViewContent (Besuch), ClickButton (Klick auf einen Dienst).
export async function sendTikTokEvent(env, request, url, { event, eventId, properties = {}, tiktok, sourceUrl, testCode }) {
  if (!tiktok?.id || !tiktok?.token) return { status: "disabled" };
  const vid = getCookie(request, "sl_vid");
  // TikTok erwartet die Inhalts-ID in „contents“ (sonst Warnung „keine Inhalts-ID“)
  const props = { ...properties };
  if (!Array.isArray(props.contents) || !props.contents.length) {
    const cid = String(props.content_id || "rlsd");
    props.contents = [{ content_id: cid, content_type: props.content_type || "product", ...(props.content_name ? { content_name: props.content_name } : {}) }];
  }
  const body = {
    event_source: "web",
    event_source_id: tiktok.id,
    data: [
      {
        event,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        user: {
          ip: request.headers.get("CF-Connecting-IP") || undefined,
          user_agent: request.headers.get("User-Agent") || undefined,
          ttclid: url.searchParams.get("ttclid") || getCookie(request, "ttclid") || undefined,
          ttp: getCookie(request, "_ttp") || undefined,
          external_id: vid && /^[a-z0-9-]{8,64}$/i.test(vid) ? await sha256(vid) : undefined,
        },
        page: { url: sourceUrl || url.toString(), referrer: request.headers.get("Referer") || undefined },
        properties: props,
      },
    ],
  };
  const tc = testCode !== undefined ? testCode : tiktok.testCode;
  if (tc) body.test_event_code = tc;
  const res = await fetch("https://business-api.tiktok.com/open_api/v1.3/event/track/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Access-Token": tiktok.token },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && (data.code === 0 || data.code === undefined)) return { status: "sent" };
  return { status: `error_${res.ok ? "tt" + data.code : res.status}`, detail: String(data?.message || "").slice(0, 300) };
}

// Kombinierter Status für die Datenbank (Spalte capi_status): Meta zuerst, TikTok angehängt
export function combineStatus(metaRes, ttRes) {
  const parts = [];
  if (metaRes && metaRes.status !== "disabled") parts.push(metaRes.status);
  if (ttRes && ttRes.status !== "disabled") parts.push("tt:" + ttRes.status);
  return parts.length ? parts.join(" ") : "disabled";
}
