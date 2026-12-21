// Zentrale Route:
//   /                          Hauptseite
//   /{workspace}/{slug}        Landingpage, z. B. /meinlabel/songname
//   /{slug}                    Landingpage im DEFAULT_WORKSPACE
//   /{workspace}/{slug}/{nn}   Kanal-Link (nn = zweistelliger Kanal-Code, z. B. 01 = Instagram)
//   /{slug}/{nn}               Kanal-Link im DEFAULT_WORKSPACE (falls es keinen Workspace {slug} gibt)
//   /s/{code}[/{nn}]          Kurz-URL (Kurzcode des Links, optional mit Kanal)
//   Eigene Domain eines Workspace (workspace_domains): /{slug}, /{slug}/{nn}, /s/{code} – ohne Workspace-Präfix
//   /go/{linkId}/{service}     Klick-Tracking + Weiterleitung zum Dienst
//   /go/{linkId}/custom/{id}   Klick auf einen eigenen Button (Bio, Tickets, Merch …)
// /admin und /api/admin haben eigene, spezifischere Routen.
import { loadLink, loadLinkByShort, loadReleases, loadWorkspaceLegal, insert, select } from "./_lib/supabase.js";
import { workspaceForHost, SHORT } from "./_lib/domains.js";
import { renderLanding, renderNotFound, renderHome, renderLegal, renderWorkspaceLegal } from "./_lib/render.js";
import { hasConsent, deviceType, referrerHost, sendCapiEvent, getCookie } from "./_lib/tracking.js";
import { pickDestinations } from "./_lib/services.js";
import { proxied, handleImage } from "./_lib/images.js";
import { isLoggedIn } from "./_lib/auth.js";

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const CODE = /^[0-9]{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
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
    parts.unshift("s");
  }

  if (parts.length === 0) {
    if (customHost) return notFound(brand);
    return new Response(renderHome({ brand, contactEmail: env.CONTACT_EMAIL, operator: env.OPERATOR_NAME }), { headers: htmlHeaders(300) });
  }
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
  if (!link) return notFound(brand);

  // Keine Dienste für dieses Land: auf die Fallback-URL weiterleiten
  const available = pickDestinations(link.link_destinations || [], request.cf?.country);
  const hasShows = (link.link_shows || []).some((sh) => sh.visible);
  if (!available.length && !hasShows && link.type !== "bio" && link.fallback_url) {
    return new Response(null, { status: 302, headers: { Location: link.fallback_url, "Cache-Control": "no-store" } });
  }
  // Wiederkehrende Besucher direkt zum zuletzt gewählten Dienst schicken (wenn im Link aktiviert)
  const pref = getCookie(request, "sl_pref");
  if (link.settings?.redirect_returning && pref && pref !== "custom" && available.some((d) => d.service === pref) && !url.searchParams.has("choose")) {
    const q = new URLSearchParams(url.search);
    if (channel) q.set("ch", channel);
    const qs = q.toString() ? "?" + q.toString() : "";
    return new Response(null, { status: 302, headers: { Location: `/go/${link.id}/${pref}${qs}`, "Cache-Control": "no-store" } });
  }

  const device = deviceType(request);
  // Eigene Aufrufe (im Backend angemeldet) werden nicht gezählt
  const ownVisit = await isLoggedIn(env, request).catch(() => false);
  if (device !== "bot" && !ownVisit) {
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
        },
      ]).catch((e) => console.error(e))
    );
  }

  let releases = [];
  if (link.type === "bio" && link.settings?.show_releases) {
    releases = await loadReleases(env, link.workspace_id, link.id).catch(() => []);
  }
  // Cover nur über die eigene Domain laden (keine IP-Übertragung an Musikdienste beim Seitenaufruf)
  link.cover_original = link.cover_url;
  link.cover_url = await proxied(env, link.cover_url);
  if (link.theme?.bg_image) link.theme = { ...link.theme, bg_image: await proxied(env, link.theme.bg_image) };
  releases = await Promise.all(releases.map(async (r) => ({ ...r, cover_url: await proxied(env, r.cover_url) })));
  const html = renderLanding({
    link,
    country: request.cf?.country,
    brand,
    pixelId: ownVisit ? null : env.META_PIXEL_ID,
    query: url.searchParams,
    channel,
    releases,
    workspaceSlug: link.workspaces?.slug,
  });
  return new Response(html, { headers: htmlHeaders(60) });
}

async function handleClick(context, url, parts) {
  const { request, env } = context;
  const [, linkId, service, destId] = parts;
  const home = new URL("/", url).toString();
  if (!UUID.test(linkId || "") || !/^[a-z_]{2,30}$/.test(service || "")) return Response.redirect(home, 302);
  if ((service === "custom" || service === "show") && !UUID.test(destId || "")) return Response.redirect(home, 302);

  const country = request.cf?.country || null;
  const filter =
    service === "custom"
      ? `id=eq.${destId}&link_id=eq.${linkId}`
      : `link_id=eq.${linkId}&service=eq.${service}`;
  const rows =
    service === "show"
      ? (await select(env, "link_shows", `select=ticket_url&id=eq.${destId}&link_id=eq.${linkId}`).catch(() => []))
          .filter((r) => r.ticket_url)
          .map((r) => ({ url: r.ticket_url, country: null }))
      : await select(env, "link_destinations", `select=url,country,links(settings)&${filter}`).catch(() => []);
  const target =
    rows.find((r) => r.country && country && r.country.toUpperCase() === country) || rows.find((r) => !r.country) || rows[0];
  if (!target) return Response.redirect(home, 302);

  const consent = hasConsent(request);
  const eventId = (url.searchParams.get("eid") || crypto.randomUUID()).slice(0, 64);
  const device = deviceType(request);
  const ownVisit = await isLoggedIn(env, request).catch(() => false);

  if (device !== "bot" && !ownVisit) {
    context.waitUntil(
      (async () => {
        const capi = consent
          ? await sendCapiEvent(env, request, url, {
              eventName: service === "spotify" ? "SpotifyClick" : "ServiceClick",
              eventId,
              customData: { service, link_id: linkId },
            }).catch(() => "error")
          : "no_consent";
        await insert(env, "clicks", [
          {
            link_id: linkId,
            service,
            country,
            device,
            utm_campaign: url.searchParams.get("utm_campaign"),
            utm_content: url.searchParams.get("utm_content"),
            channel_code: CODE.test(url.searchParams.get("ch") || "") ? url.searchParams.get("ch") : null,
            event_id: eventId,
            consent,
            capi_status: capi,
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
      ...(target.links?.settings?.redirect_returning && service !== "custom" && service !== "show"
        ? { "Set-Cookie": `sl_pref=${service}; Path=/; Max-Age=15552000; SameSite=Lax; Secure` }
        : {}),
    },
  });
}

function notFound(brand) {
  return new Response(renderNotFound(brand), { status: 404, headers: htmlHeaders(30) });
}

function htmlHeaders(maxAge) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": `public, max-age=${maxAge}`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}
