// Zentrale Route:
//   /                          Hauptseite
//   /{workspace}/{slug}        Landingpage, z. B. /meinlabel/songname
//   /{slug}                    Landingpage im DEFAULT_WORKSPACE
//   /{workspace}/{slug}/{nn}   Kanal-Link (nn = Kanal-Code: zwei Ziffern wie 01 oder Kürzel wie ig, meta)
//   /{slug}/{nn}               Kanal-Link im DEFAULT_WORKSPACE (falls es keinen Workspace {slug} gibt)
//   /s/{code}[/{nn}]          Kurz-URL (Kurzcode des Links, optional mit Kanal)
//   Eigene Domain eines Workspace (workspace_domains): /{slug}, /{slug}/{nn}, /s/{code} – ohne Workspace-Präfix
//   /go/{linkId}/{service}     Klick-Tracking + Weiterleitung zum Dienst
//   /go/{linkId}/custom/{id}   Klick auf einen eigenen Button (Bio, Tickets, Merch …)
//   POST /go/view/{linkId}     Besuchs-Ereignis an Meta/TikTok (Server), nur nach Einwilligung
// /admin und /api/admin haben eigene, spezifischere Routen.
import { loadLink, loadLinkByShort, loadReleases, loadWorkspaceLegal, insert, select } from "./_lib/supabase.js";
import { workspaceForHost, mainHost, SHORT } from "./_lib/domains.js";
import { renderLanding, renderNotFound, renderHome, renderLegal, renderWorkspaceLegal, pickLang } from "./_lib/render.js";
import {
  hasConsent, deviceType, referrerHost, sendCapiEvent, sendTikTokEvent, combineStatus, getCookie,
  visitorId, detectSource, validSource, loadTracking, metaClickEvent,
} from "./_lib/tracking.js";
import { pickDestinations, SERVICES } from "./_lib/services.js";
import { proxied, handleImage } from "./_lib/images.js";
import { isLoggedIn } from "./_lib/auth.js";
import { handleSignup, handleConfirm } from "./_lib/fans.js";
import { icsFile, todayIn } from "./_lib/presave.js";
import { loadNetworkRelease } from "./_lib/network.js";
import { mailConfigured } from "./_lib/mail.js";

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
// Kanal-Code: zwei Ziffern (01) oder Kürzel aus 2–12 Kleinbuchstaben/Ziffern (ig, meta, plakat1)
// Kurzformen für Direktlinks (…/apple statt …/apple_music)
const DIRECT_ALIAS = { apple: "apple_music", amazon: "amazon_music", ytmusic: "youtube_music", youtubemusic: "youtube_music", "yt-music": "youtube_music" };
const CODE = /^[a-z0-9]{2,12}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const safeDecode = (p) => { try { return decodeURIComponent(p); } catch { return p; } };

// Link-Prüfer und manche Vorschau-Dienste fragen nur mit HEAD: gleiche Antwort ohne Inhalt, nichts wird gezählt
export async function onRequestHead(context) {
  const r = await onRequestGet(context);
  return new Response(null, { status: r.status, headers: r.headers });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  // Kaputt kodierte Adressen (%E0%A4) dürfen keinen Serverfehler auslösen
  const parts = url.pathname.split("/").filter(Boolean).map((p) => safeDecode(p).toLowerCase());
  // Direktlink zu einem Dienst: /{workspace}/{link}/spotify oder mit Kanal /{workspace}/{link}/meta/spotify (auch /s/{code}/spotify)
  let directService = null;
  // /go/{linkId}/{dienst} ist selbst die Klick-Adresse: dort nie den Dienst abschneiden
  if (parts.length >= 3 && parts.length <= 4 && parts[0] !== "go" && parts[0] !== "img") {
    const last = DIRECT_ALIAS[parts[parts.length - 1]] || parts[parts.length - 1].replace(/-/g, "_");
    if (SERVICES[last] && last !== "custom") {
      directService = last;
      parts.pop();
    }
  }
  const brand = env.BRAND_NAME || "Links";

  // Läuft die Anfrage über eine eigene Domain eines Workspace? (nur dann gibt es einen DB-Zugriff)
  let hostWs = null;
  try {
    hostWs = await workspaceForHost(env, url.host);
  } catch (err) {
    console.error(err);
    return new Response("Vorübergehender Fehler. Bitte gleich nochmal versuchen.", { status: 503 });
  }
  const customHost = !!hostWs;
  // Eigene Kurzdomain (SHORT_HOST): /{code} und /{code}/{nn} sind Kurz-URLs
  if (env.SHORT_HOST && url.host.toLowerCase() === env.SHORT_HOST.toLowerCase() && parts.length >= 1 && parts.length <= 2 &&
      !["go", "img", "s", "impressum", "datenschutz"].includes(parts[0])) {
    // Kurzcode? Sonst bleibt die Adresse, wie sie ist: /{workspace}/{song} funktioniert auch auf der Kurzdomain
    const isShort = SHORT.test(parts[0]) && (parts.length === 1 || CODE.test(parts[1])) &&
      await loadLinkByShort(env, parts[0]).then((l) => !!l, () => false);
    if (isShort || (parts.length === 1 && SHORT.test(parts[0]) && !env.DEFAULT_WORKSPACE)) parts.unshift("s");
  }

  if (parts.length === 0) {
    if (customHost) return notFound(brand, request);
    return new Response(renderHome({ brand, contactEmail: env.CONTACT_EMAIL, operator: env.OPERATOR_NAME }), { headers: htmlHeaders(300) });
  }
  if (parts[0] === "go" && (parts[1] === "confirm" || parts[1] === "unsub")) return handleConfirm(context, parts[2], parts[1]);
  if (parts[0] === "go" && parts[1] === "cal") return calendarEntry(env, url, parts[2], !!hostWs);
  if (parts[0] === "go") return handleClick(context, url, parts);
  // Cover über die eigene Domain (Groß-/Kleinschreibung der Teile bleibt erhalten)
  if (url.pathname.startsWith("/img/")) {
    const [, , sig, encoded] = url.pathname.split("/");
    return handleImage(env, sig, encoded);
  }

  // Impressum / Datenschutz auf einer Kundendomain: Rechtstexte des Workspace, falls dort angelegt
  if (customHost && parts.length === 1 && (parts[0] === "impressum" || parts[0] === "datenschutz") && hostWs.imprint?.name) {
    return new Response(renderWorkspaceLegal(parts[0], hostWs, env, brand), { headers: htmlHeaders(300) });
  }

  // Impressum / Datenschutz: eigene Seiten aus den Betreiberdaten, oder Weiterleitung auf IMPRINT_URL / PRIVACY_URL
  if (parts.length === 1 && (parts[0] === "impressum" || parts[0] === "datenschutz")) {
    const target = parts[0] === "impressum" ? env.IMPRINT_URL : env.PRIVACY_URL;
    if (target) return Response.redirect(target, 302);
    return new Response(renderLegal(parts[0], env, brand), { headers: htmlHeaders(300) });
  }

  // Impressum / Datenschutz, die ein Kunde direkt in RLSD angelegt hat: /{workspace}/impressum
  if (parts.length === 2 && (parts[1] === "impressum" || parts[1] === "datenschutz") && SLUG.test(parts[0])) {
    const ws = await loadWorkspaceLegal(env, parts[0]).catch(() => null);
    if (!ws) {
      const [al] = await select(env, "workspace_slug_aliases", `select=workspaces!inner(slug)&slug=eq.${parts[0]}&limit=1`).catch(() => []);
      if (al) return Response.redirect(new URL("/" + al.workspaces.slug + "/" + parts[1], url).toString(), 301);
    }
    if (ws?.imprint?.name) return new Response(renderWorkspaceLegal(parts[1], ws, env, brand), { headers: htmlHeaders(300) });
    return Response.redirect(new URL("/" + parts[1], url).toString(), 302);
  }

  // Mögliche Deutungen der Adresse, in dieser Reihenfolge probieren
  const candidates = [];
  const defaultWs = customHost ? hostWs.slug : env.DEFAULT_WORKSPACE;
  if (parts.length === 1) candidates.push([defaultWs, parts[0], null]);
  if (parts.length === 2) {
    // Auf einer Kundendomain ist nur der eigene Workspace erreichbar
    if (!customHost || parts[0] === hostWs.slug) candidates.push([parts[0], parts[1], null]);
    if (CODE.test(parts[1])) candidates.push([defaultWs, parts[0], parts[1]]);
  }
  if (parts.length === 3 && CODE.test(parts[2]) && (!customHost || parts[0] === hostWs.slug)) candidates.push([parts[0], parts[1], parts[2]]);

  let link = null;
  let channel = null;
  try {
    if (parts[0] === "s" && (parts.length === 2 || (parts.length === 3 && CODE.test(parts[2]))) && SHORT.test(parts[1])) {
      // Kurz-URL: /s/{code} oder /s/{code}/{nn}
      link = await loadLinkByShort(env, parts[1]);
      if (link && customHost && link.workspace_id !== hostWs.id) link = null;
      if (link && parts[2]) channel = parts[2];
    } else {
      for (const [ws, sl, code] of candidates) {
        if (!SLUG.test(ws || "") || !SLUG.test(sl || "")) continue;
        link = await loadLink(env, ws, sl);
        if (link) {
          channel = code;
          break;
        }
      }
    }
  } catch (err) {
    console.error(err);
    return new Response("Vorübergehender Fehler. Bitte gleich nochmal versuchen.", { status: 503 });
  }
  // Workspace-URL wurde geändert: alte Adressen leiten dauerhaft auf die neue weiter
  if (!link && candidates.length) {
    try {
      const olds = [...new Set(candidates.map((c) => c[0]).filter((x) => SLUG.test(x || "")))];
      const al = olds.length ? await select(env, "workspace_slug_aliases", `select=slug,workspaces!inner(slug)&slug=in.(${olds.join(",")})`) : [];
      const map = Object.fromEntries(al.map((a) => [a.slug, a.workspaces.slug]));
      for (const [ws, sl, code] of candidates) {
        if (!map[ws] || !SLUG.test(sl || "")) continue;
        link = await loadLink(env, map[ws], sl);
        if (!link) continue;
        if (parts[0] === ws && parts.length >= 2) {
          const to = "/" + [map[ws], ...parts.slice(1)].join("/") + url.search;
          return new Response(null, { status: 301, headers: { Location: to, "Cache-Control": "public, max-age=300" } });
        }
        channel = code;
        break;
      }
    } catch (err) {
      console.error(err);
    }
  }
  if (!link) return notFound(brand, request);

  // Keine Dienste für dieses Land: auf die Fallback-URL weiterleiten
  const available = pickDestinations(link.link_destinations || [], request.cf?.country);
  const hasShows = (link.link_shows || []).some((sh) => sh.visible);
  if (!available.length && !hasShows && link.type !== "bio" && link.fallback_url) {
    return new Response(null, { status: 302, headers: { Location: link.fallback_url, "Cache-Control": "no-store" } });
  }
  // Direktlink (…/spotify): ohne Zwischenseite zum Dienst, der Klick wird trotzdem gezählt (Pixel-Ereignisse nur mit früherer Einwilligung)
  if (directService && available.some((d) => d.service === directService)) {
    const q = new URLSearchParams(url.search);
    if (channel) q.set("ch", channel);
    q.set("src", detectSource(url, request));
    return new Response(null, { status: 302, headers: { Location: `/go/${link.id}/${directService}?${q.toString()}`, "Cache-Control": "no-store" } });
  }
  // Wiederkehrende Besucher direkt zum zuletzt gewählten Dienst schicken (wenn im Link aktiviert)
  const pref = getCookie(request, "sl_pref");
  if (link.settings?.redirect_returning && pref && pref !== "custom" && available.some((d) => d.service === pref) && !url.searchParams.has("choose")) {
    const q = new URLSearchParams(url.search);
    if (channel) q.set("ch", channel);
    q.set("src", detectSource(url, request));
    const qs = q.toString() ? "?" + q.toString() : "";
    return new Response(null, { status: 302, headers: { Location: `/go/${link.id}/${pref}${qs}`, "Cache-Control": "no-store" } });
  }

  const device = deviceType(request);
  // Eigene Aufrufe (im Backend angemeldet) werden nicht gezählt
  const ownVisit = await isLoggedIn(env, request).catch(() => false);
  // Quelle: Kanal-Link schlägt Erkennung; erkannte Quelle wird an die Klicks weitergereicht
  const source = detectSource(url, request);
  const tracking = ownVisit || device === "bot" ? { meta: null, tiktok: null } : await loadTracking(env, link.workspace_id);
  if (request.method === "GET" && device !== "bot" && !ownVisit) {
    const visitor = await visitorId(env, request, link.workspace_id).catch(() => null);
    context.waitUntil(
      insert(env, "visits", [
        {
          link_id: link.id,
          country: request.cf?.country || null,
          device,
          referrer_host: referrerHost(request),
          utm_source: url.searchParams.get("utm_source"),
          utm_medium: url.searchParams.get("utm_medium"),
          utm_campaign: url.searchParams.get("utm_campaign"),
          utm_content: url.searchParams.get("utm_content"),
          fbclid: url.searchParams.get("fbclid"),
          consent: hasConsent(request),
          channel_code: channel,
          visitor,
          source,
        },
      ]).catch((e) => console.error(e))
    );
  }

  let releases = [];
  const blockMode = link.type === "bio" && (link.link_blocks || []).length > 0;
  if (link.type === "bio" && link.settings?.show_releases && !blockMode) {
    releases = await loadReleases(env, link.workspace_id, link.id).catch(() => []);
  }
  // Cover nur über die eigene Domain laden (keine IP-Übertragung an Musikdienste beim Seitenaufruf)
  link.cover_original = link.cover_url;
  link.cover_url = await proxied(env, link.cover_url);
  if (link.theme?.bg_image) link.theme = { ...link.theme, bg_image: await proxied(env, link.theme.bg_image) };
  releases = await Promise.all(releases.map(async (r) => ({ ...r, cover_url: await proxied(env, r.cover_url) })));
  // Bio-Baukasten: Release-Karten laden, Bilder über die eigene Domain ausliefern
  let blockReleases = {};
  const autoReleases = {};
  if (blockMode) {
    const ids = [...new Set(link.link_blocks.filter((b) => b.visible !== false && b.kind === "release" && UUID.test(b.data?.link_id || "")).map((b) => b.data.link_id))];
    if (ids.length) {
      const rows = await select(env, "links", `select=id,slug,title,artist,cover_url&id=in.(${ids.join(",")})&workspace_id=eq.${link.workspace_id}&status=eq.published`).catch(() => []);
      for (const r of rows) blockReleases[r.id] = { ...r, cover_url: await proxied(env, r.cover_url) };
    }
    for (const b of link.link_blocks) {
      if (b.visible === false || b.kind !== "release" || !b.data?.auto) continue;
      const list = await loadReleases(env, link.workspace_id, link.id, Math.min(24, b.data.count || 6), 0, b.data.kind).catch(() => []);
      autoReleases[b.id] = await Promise.all(list.map(async (r) => ({ ...r, cover_url: await proxied(env, r.cover_url) })));
    }
    link.block_img = {};
    for (const b of link.link_blocks) if (b.kind === "image" && b.data?.url) link.block_img[b.data.url] = await proxied(env, b.data.url);
  }
  // Label-Netzwerk: nicht für Besucher aus Anzeigen, die bezahlten Klicks bleiben beim beworbenen Release
  let network = null;
  const paid = /_ads$/.test(source || "") || /paid|cpc|cpm|ppc|^ads?$/i.test(url.searchParams.get("utm_medium") || "");
  if (!paid) {
    network = await loadNetworkRelease(env, link, todayIn(request.cf?.timezone)).catch((e) => { console.error(e); return null; });
    // Steht das Release schon auf der Bio-Seite, wird es nicht doppelt gezeigt
    const shown = [...releases, ...Object.values(blockReleases), ...Object.values(autoReleases).flat()];
    if (network && shown.some((r) => r.id === network.id)) network = null;
  }
  if (network) {
    // Auf einer Kundendomain ist nur der eigene Workspace erreichbar, andere laufen über die Haupt-Adresse
    const base = customHost && network.workspaceSlug !== hostWs.slug ? `https://${env.SHORT_HOST || mainHost(env)}` : "";
    network.href = `${base}/${network.workspaceSlug}/${network.slug}?src=network`;
    network.cover_url = await proxied(env, network.cover_url);
  }
  const html = renderLanding({
    link,
    country: request.cf?.country,
    brand,
    pixelId: tracking.meta?.id || null,
    tiktokId: tracking.tiktok?.id || null,
    clickEvent: tracking.meta?.clickEvent || "lead",
    source,
    query: url.searchParams,
    channel,
    releases,
    network,
    workspaceSlug: link.workspaces?.slug,
    blockReleases,
    autoReleases,
    signupEnabled: mailConfigured(env),
    timeZone: request.cf?.timezone,
    pageUrl: url.origin + url.pathname,
    // Link-Vorschauen (Bots) bleiben Deutsch
    lang: device === "bot" ? "de" : pickLang(request.headers.get("Accept-Language")),
  });
  // Eigene Aufrufe und Bots bekommen eine Seite ohne Pixel: die darf nie im gemeinsamen Zwischenspeicher landen
  const headers = ownVisit || device === "bot" ? { ...htmlHeaders(0), "Cache-Control": "private, no-store" } : htmlHeaders(0, 15);
  headers.Vary = "Accept-Language";
  return new Response(html, { headers });
}

// Kalender-Erinnerung für einen Pre-Release (.ics): keine Daten, keine Mail
async function calendarEntry(env, url, linkId, customHost) {
  const missing = () => new Response("Not found", { status: 404 });
  if (!UUID.test(linkId || "")) return missing();
  const [link] = await select(env, "links", `select=id,slug,title,artist,release_date,workspaces!inner(slug)&id=eq.${linkId}&status=eq.published&type=eq.prerelease&limit=1`).catch(() => []);
  if (!link?.release_date) return missing();
  const ch = url.searchParams.get("ch") || "";
  const path = [customHost ? null : link.workspaces.slug, link.slug, CODE.test(ch) ? ch : null].filter(Boolean).join("/");
  const title = [link.artist, link.title].filter(Boolean).join(" – ") || link.slug;
  return new Response(icsFile({ uid: link.id, title: `${title} – jetzt draußen`, day: link.release_date, url: `${url.origin}/${path}` }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${link.slug}.ics"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleClick(context, url, parts) {
  const { request, env } = context;
  const [, linkId, service, destId] = parts;
  const home = new URL("/", url).toString();
  if (!UUID.test(linkId || "") || !/^[a-z_]{2,30}$/.test(service || "")) return Response.redirect(home, 302);
  if ((service === "custom" || service === "show" || service === "block") && !UUID.test(destId || "")) return Response.redirect(home, 302);
  const blockItem = service === "block" && /^\d{1,2}$/.test(parts[4] || "") ? parseInt(parts[4], 10) : null;

  const country = request.cf?.country || null;
  const filter =
    service === "custom"
      ? `id=eq.${destId}&link_id=eq.${linkId}`
      : `link_id=eq.${linkId}&service=eq.${service}`;
  const rows =
    service === "block"
      ? await blockTarget(env, linkId, destId, blockItem)
      : service === "show"
      ? (await select(env, "link_shows", `select=ticket_url,links!inner(settings,workspace_id)&id=eq.${destId}&link_id=eq.${linkId}&links.status=eq.published`).catch(() => []))
          .filter((r) => r.ticket_url)
          .map((r) => ({ url: r.ticket_url, country: null, links: r.links }))
      : await select(env, "link_destinations", `select=url,country,links!inner(settings,workspace_id)&${filter}&links.status=eq.published`).catch(() => []);
  const target =
    rows.find((r) => r.country && country && r.country.toUpperCase() === country) || rows.find((r) => !r.country) || rows[0];
  if (!target) return Response.redirect(home, 302);

  const consent = hasConsent(request);
  const eventId = (url.searchParams.get("eid") || crypto.randomUUID()).replace(/[^A-Za-z0-9-]/g, "").slice(0, 64) || crypto.randomUUID();
  const device = deviceType(request);
  const ownVisit = await isLoggedIn(env, request).catch(() => false);
  const wsId = target.links?.workspace_id || null;
  const ch = url.searchParams.get("ch") || "";

  if (request.method === "GET" && device !== "bot" && !ownVisit) {
    context.waitUntil(
      (async () => {
        const tracking = await loadTracking(env, wsId);
        const sourceUrl = sameSiteReferer(request, url);
        let metaRes = null, ttRes = null;
        if (consent) {
          const ev = metaClickEvent(tracking.meta?.clickEvent, service);
          [metaRes, ttRes] = await Promise.all([
            tracking.meta
              ? sendCapiEvent(env, request, url, {
                  eventName: ev.name,
                  eventId,
                  meta: tracking.meta,
                  sourceUrl,
                  customData: { service, content_name: service, content_category: "music_service", content_ids: [linkId], link_id: linkId },
                }).catch(() => ({ status: "error" }))
              : null,
            tracking.tiktok
              ? sendTikTokEvent(env, request, url, {
                  event: "ClickButton",
                  eventId,
                  tiktok: tracking.tiktok,
                  sourceUrl,
                  properties: { content_id: linkId, content_name: service, content_type: "product" },
                }).catch(() => ({ status: "error" }))
              : null,
          ]);
        }
        const status = !consent ? (tracking.meta || tracking.tiktok ? "no_consent" : "no_pixel") : combineStatus(metaRes, ttRes);
        await insert(env, "clicks", [
          {
            link_id: linkId,
            service,
            country,
            device,
            utm_source: url.searchParams.get("utm_source"),
            utm_medium: url.searchParams.get("utm_medium"),
            utm_campaign: url.searchParams.get("utm_campaign"),
            utm_content: url.searchParams.get("utm_content"),
            channel_code: CODE.test(ch) ? ch : null,
            block_id: service === "block" ? destId : null,
            block_item: service === "block" ? blockItem : null,
            source: validSource(url.searchParams.get("src")) || detectSource(url, request),
            visitor: await visitorId(env, request, wsId).catch(() => null),
            event_id: eventId,
            consent,
            capi_status: status,
            capi_detail: [metaRes?.detail, ttRes?.detail].filter(Boolean).join(" | ").slice(0, 300) || null,
          },
        ]);
      })().catch((e) => console.error(e))
    );
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target.url,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      // Nur wenn im Link aktiviert: merkt sich den gewählten Dienst (nur der Dienstname) für den nächsten Besuch
      ...(target.links?.settings?.redirect_returning && service !== "custom" && service !== "show" && service !== "block"
        ? { "Set-Cookie": `sl_pref=${service}; Path=/; Max-Age=15552000; SameSite=Lax; Secure` }
        : {}),
    },
  });
}

// Ziel eines Bio-Blocks (Link, Icon aus der Leiste, Bild mit Ziel oder Release-Karte) – nur bei veröffentlichten Seiten
async function blockTarget(env, linkId, blockId, item) {
  const [b] = await select(env, "link_blocks", `select=kind,data,visible,link_id,links!inner(settings,workspace_id,status)&id=eq.${blockId}&link_id=eq.${linkId}&links.status=eq.published&limit=1`).catch(() => []);
  if (!b || b.visible === false) return [];
  const d = b.data || {};
  let url = null;
  if (b.kind === "custom_link") url = d.url;
  else if (b.kind === "image") url = d.href;
  else if (b.kind === "video") url = d.url;
  else if (b.kind === "socials") url = (d.items || [])[item ?? 0]?.url;
  else if (b.kind === "release" && d.auto) {
    const [r] = await loadReleases(env, b.links.workspace_id, b.link_id, 1, Math.min(23, item ?? 0), d.kind).catch(() => []);
    if (r?.short_code) url = `/s/${r.short_code}`;
  } else if (b.kind === "release") {
    const [r] = await select(env, "links", `select=short_code&id=eq.${encodeURIComponent(d.link_id || "")}&workspace_id=eq.${b.links.workspace_id}&status=eq.published&limit=1`).catch(() => []);
    if (r?.short_code) url = `/s/${r.short_code}`;
  }
  return /^(https:\/\/|\/s\/[\w-]+$)/.test(url || "") ? [{ url, country: null, links: b.links }] : [];
}

// Seite, von der das Ereignis kommt (für Meta/TikTok): nur die eigene Landingpage, sonst die aktuelle Adresse
function sameSiteReferer(request, url) {
  try {
    const r = new URL(request.headers.get("Referer") || "");
    if (r.host === url.host) return r.toString();
  } catch { /* keine Herkunft */ }
  return url.toString();
}

// Besuchs-Ereignis (ViewContent) an Meta und TikTok, vom Browser nach der Einwilligung ausgelöst.
// Browser und Server senden dieselbe Ereignis-ID, damit Meta/TikTok den Besuch nur einmal zählen.
export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "go" && parts[1] === "signup") {
    const src = request.headers.get("Origin");
    if (src && src !== url.origin) return new Response("Forbidden", { status: 403 });
    return handleSignup(context, parts[2], parts[3]);
  }
  if (parts[0] === "go" && (parts[1] === "confirm" || parts[1] === "unsub")) return handleConfirm(context, parts[2], parts[1]);
  if (parts[0] !== "go" || parts[1] !== "view" || !UUID.test(parts[2] || "")) return new Response("Not found", { status: 404 });
  const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  const page = (() => {
    try {
      const r = new URL(request.headers.get("Referer") || "");
      return r.host === url.host ? r : null;
    } catch { return null; }
  })();
  // Nur von der eigenen Landingpage, nur mit Einwilligung, nicht für Bots und eigene Aufrufe
  if (!page || !hasConsent(request) || deviceType(request) === "bot") return done();
  if (await isLoggedIn(env, request).catch(() => false)) return done();
  const eid = (url.searchParams.get("eid") || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 64);
  if (!eid) return done();
  const [link] = await select(env, "links", `select=id,workspace_id&id=eq.${parts[2]}&status=eq.published&limit=1`).catch(() => []);
  if (!link) return done();
  const tracking = await loadTracking(env, link.workspace_id);
  context.waitUntil(
    Promise.all([
      tracking.meta
        ? sendCapiEvent(env, request, page, { eventName: "ViewContent", eventId: eid, meta: tracking.meta, sourceUrl: page.toString(), customData: { content_ids: [link.id], content_type: "product" } }).catch(() => null)
        : null,
      tracking.tiktok
        ? sendTikTokEvent(env, request, page, { event: "ViewContent", eventId: eid, tiktok: tracking.tiktok, sourceUrl: page.toString(), properties: { content_id: link.id, content_type: "product" } }).catch(() => null)
        : null,
    ])
  );
  return done();
}

function notFound(brand, request) {
  return new Response(renderNotFound(brand, pickLang(request.headers.get("Accept-Language"))), { status: 404, headers: { ...htmlHeaders(30), Vary: "Accept-Language" } });
}

// maxAge: Browser, sMaxAge: gemeinsamer Zwischenspeicher (Cloudflare). Landingpages: Browser immer neu fragen, damit
// Änderungen (z. B. neues Pixel und Cookie-Hinweis) sofort sichtbar sind.
function htmlHeaders(maxAge, sMaxAge) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": `public, max-age=${maxAge}${sMaxAge != null ? `, s-maxage=${sMaxAge}, must-revalidate` : ""}`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}
