// Admin-API für Workspaces und Links. Alle Routen außer /login verlangen eine gültige Session.
import { isSpotifyPrerelease } from "../../_lib/presave.js";
import { select, insertReturning, update, remove, insert, uploadCover, rpc, upsert } from "../../_lib/supabase.js";
import { SOURCES, encryptSecret, decryptSecret, loadTracking, clearTrackingCache, sendCapiEvent, sendTikTokEvent, CLICK_EVENTS } from "../../_lib/tracking.js";
import { checkPassword, loginKey, sessionCookie, clearCookie, readSession, sameOrigin } from "../../_lib/auth.js";
import {
  ROLES, sendLoginCode, verifyLoginCode, loadAccess, roleIn, can, canAnywhere,
  listMembers, addMember, setMemberRole, removeMember, countOwners, normEmail, validEmail,
  isOperatorEmail, generateLoginCode, listAllUsers, authSetEmail, authDeleteUser, createUser, deleteUserRows,
} from "../../_lib/users.js";
import { artistList, matchesArtist, newToken, workspaceLinks } from "../../_lib/report.js";
import { roster } from "../../_lib/accounts.js";
import { scan, detectInput, serviceFromUrl } from "../../_lib/scan.js";
import { scanCache } from "../../_lib/scan-cache.js";
import { nextRescan, runRescan } from "../../_lib/rescan.js";
import * as ads from "../../_lib/ads.js";
import { proxied } from "../../_lib/images.js";
import { shareToken, SHARE_MINUTES } from "../../_lib/share-token.js";
import { SERVICES, GROUPS } from "../../_lib/services.js";
import { mailConfigured } from "../../_lib/mail.js";
import { sanitizeBlocks } from "../../_lib/blocks.js";
import { destinationsFromPage, isPageUrl, prepareStats, summarizeStats, MAX_ROWS } from "../../_lib/import.js";
import { SHORT, validateCustomHost, validateShortCode, checkDns, cnameTarget, pagesEnabled, pagesAddDomain, pagesGetDomain, pagesRemoveDomain, clearHostCache } from "../../_lib/domains.js";

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RESERVED = new Set(["admin", "api", "go", "img", "assets", "impressum", "datenschutz", "robots-txt", "favicon-ico", "s", "report"]);
// Link-Adressen, die mit festen Routen des Tools kollidieren würden
const RESERVED_LINK_SLUGS = new Set(["admin", "api", "go", "img", "assets", "s", "report"]);
const DOMAIN_PLANS = new Set(["label_pro", "enterprise"]);
const MAX_DOMAINS = 3;
const TYPES = ["release", "prerelease", "bio", "playlist", "podcast", "tour", "content"];
const STATUSES = ["draft", "published", "archived"];

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
const fail = (status, message, field) => json({ error: message, field }, status);

// Höchstens 8 falsche Passwörter je Anschluss in 15 Minuten (Tabelle login_failures, Migration 016).
// Gespeichert wird nur ein Schlüssel-Hash der IP. Ist die Tabelle nicht erreichbar, bleibt der Notzugang offen.
const LOGIN_WINDOW = 15 * 60e3;
const LOGIN_MAX = 8;
async function loginBlocked(env, key) {
  const since = new Date(Date.now() - LOGIN_WINDOW).toISOString();
  const rows = await select(env, "login_failures", `select=id&key=eq.${key}&ts=gte.${encodeURIComponent(since)}&limit=${LOGIN_MAX}`).catch(() => []);
  return rows.length >= LOGIN_MAX;
}
const noteLoginFailure = (env, key) => insert(env, "login_failures", [{ key }]).catch((e) => console.error(e));

export function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/admin\/?/, "").split("/").filter(Boolean);
  const method = request.method;

  if (method !== "GET" && !sameOrigin(request)) return fail(403, "Ungültige Herkunft der Anfrage.");

  try {
    // ---------- Anmeldung ----------
    // Betreiber-Passwort (Notzugang)
    if (parts[0] === "login" && parts.length === 1 && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const who = await loginKey(env, request);
      if (await loginBlocked(env, who)) return fail(429, "Zu viele Fehlversuche. Bitte in 15 Minuten noch einmal versuchen.");
      if (!(await checkPassword(env, body.password))) {
        await noteLoginFailure(env, who);
        await new Promise((r) => setTimeout(r, 600)); // bremst Passwort-Raten aus
        return fail(401, "Passwort ist falsch.");
      }
      return json({ ok: true }, 200, { "Set-Cookie": await sessionCookie(env, { op: true }) });
    }
    // Nutzerkonten: Code per E-Mail anfordern und eingeben
    if (parts[0] === "login" && parts[1] === "code" && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const r = await sendLoginCode(env, body.email);
      if (!r.ok) return fail(400, r.error, "email");
      return json({ ok: true });
    }
    if (parts[0] === "login" && parts[1] === "verify" && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const key = await loginKey(env, request);
      if (await loginBlocked(env, key)) return fail(429, "Zu viele Fehlversuche. Bitte in 15 Minuten noch einmal versuchen.", "code");
      const who = await verifyLoginCode(env, body.email, body.code);
      if (!who) {
        await noteLoginFailure(env, key);
        await new Promise((r) => setTimeout(r, 600));
        return fail(401, "Der Code ist falsch oder abgelaufen.", "code");
      }
      return json({ ok: true }, 200, { "Set-Cookie": await sessionCookie(env, who) });
    }
    if (parts[0] === "logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });

    const access = await loadAccess(env, await readSession(env, request));
    if (!access) return fail(401, "Bitte anmelden.");

    if (parts[0] === "me") {
      return json({
        brand: env.BRAND_NAME || "Links",
        baseUrl: env.PUBLIC_BASE_URL || url.origin,
        // Kurz-URL = shortBase + Kurzcode (eigene Kurzdomain, sonst {baseUrl}/s/)
        shortBase: env.SHORT_HOST ? "https://" + env.SHORT_HOST.toLowerCase() + "/" : (env.PUBLIC_BASE_URL || url.origin).replace(/\/$/, "") + "/s/",
        domains: { cnameTarget: cnameTarget(env), auto: pagesEnabled(env) },
        defaultWorkspace: env.DEFAULT_WORKSPACE || null,
        user: { id: access.uid || null, email: access.email, name: access.name || null, operator: access.op },
        // Label-Konten: Artist-Limit und wie viele Plätze belegt sind
        accounts: (access.accounts || []).map((a) => ({ id: a.id, name: a.name, limit: a.limit, used: a.workspaceIds.length })),
        services: Object.entries(SERVICES).map(([key, s]) => ({ key, label: s.label, color: s.color, fg: s.fg, ink: s.ink, group: s.group, action: s.action, icon: s.icon })),
        groups: GROUPS,
        scanner: { tidal: !!(env.TIDAL_CLIENT_ID && env.TIDAL_CLIENT_SECRET), spotify: !!(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET), youtube: !!env.YOUTUBE_API_KEY },
      });
    }

    // Eigenes Profil: Anzeigename ändern (E-Mail ändern nur Betreiber über „Nutzer“)
    if (parts[0] === "profile" && parts.length === 1 && method === "PUT") {
      if (!access.uid) return fail(400, "Mit dem Betreiber-Passwort gibt es kein persönliches Profil.");
      const body = await request.json().catch(() => ({}));
      await update(env, "app_users", `id=eq.${access.uid}`, { name: clean(body.name, 120) });
      return json({ ok: true });
    }

    if (parts[0] === "roster" && parts.length === 1 && method === "GET") {
      const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
      return json({ days, rows: await roster(env, await listWorkspaces(env, access), days) });
    }

    if (parts[0] === "accounts") {
      if (!access.op) return fail(403, "Label-Konten verwaltet der Betreiber.");
      return await accountsRoute(env, parts.slice(1), method, request);
    }

    if (parts[0] === "workspaces") {
      if (parts.length === 1 && method === "GET") return json(await listWorkspaces(env, access));
      if (parts.length === 1 && method === "POST") {
        return await createWorkspace(env, await request.json(), access);
      }
      if (parts.length >= 2) {
        const ws = await wsBySlug(env, parts[1]);
        // Wer keinen Zugriff hat, erfährt nicht einmal, ob es den Workspace gibt
        if (!ws || !can(access, ws.id, "viewer")) return fail(404, "Workspace nicht gefunden.");
        const deny = (min) => (can(access, ws.id, min) ? null : fail(403, "Dafür fehlt dir die Berechtigung."));
        if (parts.length === 2 && method === "GET") return await getWorkspace(env, parts[1], roleIn(access, ws.id));
        if (parts.length === 2 && method === "PUT") return deny("admin") || (await updateWorkspace(env, parts[1], await request.json()));
        if (parts.length === 3 && parts[2] === "stats" && method === "GET") return await statsWorkspace(env, ws, url.searchParams);
        if (parts.length === 3 && parts[2] === "export" && method === "GET") return deny("editor") || (await exportWorkspace(env, parts[1], url.searchParams));
        if (parts.length === 3 && parts[2] === "rescan" && method === "POST") return deny("editor") || (await rescanNow(env, ws, await request.json().catch(() => ({}))));
        if (parts.length === 3 && parts[2] === "bulk" && method === "POST") return deny("editor") || (await bulkLinks(env, ws, await request.json().catch(() => ({})), access));
        if (parts.length === 3 && parts[2] === "imported" && method === "GET") return await importedStats(env, ws);
        if (parts.length === 3 && parts[2] === "imported" && method === "POST") return deny("editor") || (await saveImportedStats(env, ws, await request.json().catch(() => ({}))));
        if (parts.length === 3 && parts[2] === "channels" && method === "POST") return deny("admin") || (await addChannel(env, parts[1], await request.json()));
        if (parts.length === 4 && parts[2] === "channels" && parts[3] === "defaults" && method === "POST") return deny("admin") || (await addDefaultChannels(env, parts[1]));
        // Artist-Report: geheime Links zum Weiterleiten
        if (parts.length === 3 && parts[2] === "reports") return deny("editor") || (await reportsRoute(env, ws, method, request));
        if (parts[2] === "fans") return deny("editor") || (await fansRoute(env, ws, parts.slice(3), method, url.searchParams));
        // Werbung: vorerst nur der Betreiber (Superadmin)
        if (parts[2] === "ads") return access.op ? await adsRoute(env, ws, parts.slice(3), method, request, url) : fail(403, "Werbung ist noch nicht freigeschaltet.");
        if (parts[2] === "tracking") return await trackingRoute(env, ws, parts.slice(3), method, request, deny);
        if (parts[2] === "domains") return deny("admin") || (await domainsRoute(env, access, ws, parts.slice(3), method, request));
        if (parts[2] === "members") {
          const d = deny("admin");
          if (d) return d;
          return await membersRoute(env, access, ws, parts.slice(3), method, request);
        }
      }
    }

    if (parts[0] === "users") {
      if (!access.op) return fail(403, "Dafür fehlt dir die Berechtigung.");
      return await usersRoute(env, access, parts.slice(1), method, request);
    }

    if (parts[0] === "links") {
      if (parts.length === 1 && method === "POST") {
        const body = await request.json();
        if (!UUID.test(body.workspace_id || "") || !can(access, body.workspace_id, "editor")) return fail(403, "Dafür fehlt dir die Berechtigung.");
        return await saveLink(env, null, body, access);
      }
      if ((parts.length === 2 || (parts.length === 3 && (parts[2] === "dismiss-suggestion" || parts[2] === "short" || parts[2] === "share-token"))) && UUID.test(parts[1])) {
        const wsId = await workspaceOf(env, "links", parts[1]);
        if (!wsId || !can(access, wsId, "viewer")) return fail(404, "Link nicht gefunden.");
        if (method === "GET" && parts[2] === "share-token") return json({ token: await shareToken(env, parts[1]), minutes: SHARE_MINUTES });
        if (method === "GET") return await getLink(env, parts[1], roleIn(access, wsId));
        if (!can(access, wsId, "editor")) return fail(403, "Dafür fehlt dir die Berechtigung.");
        if (method === "PUT" && parts.length === 2) return await saveLink(env, parts[1], await request.json(), access);
        if (method === "PUT" && parts[2] === "short") return await setShortCode(env, parts[1], await request.json().catch(() => ({})));
        if (method === "POST" && parts[2] === "dismiss-suggestion") {
          // Vorschlag des Nachzieh-Workers verwerfen (oder nach dem Übernehmen aufräumen)
          const { service } = await request.json();
          const [row] = await select(env, "links", `select=scan_found&id=eq.${parts[1]}`);
          const rest = (row?.scan_found || []).filter((f) => f.service !== service);
          await update(env, "links", `id=eq.${parts[1]}`, { scan_found: rest });
          return json({ ok: true, scan_found: rest });
        }
        if (method === "DELETE") {
          await remove(env, "links", `id=eq.${parts[1]}`);
          return json({ ok: true });
        }
      }
    }

    if (parts[0] === "channels" && parts.length === 2 && UUID.test(parts[1]) && method === "DELETE") {
      const wsId = await workspaceOf(env, "channels", parts[1]);
      if (!wsId || !can(access, wsId, "viewer")) return fail(404, "Kanal nicht gefunden.");
      if (!can(access, wsId, "admin")) return fail(403, "Dafür fehlt dir die Berechtigung.");
      await remove(env, "channels", `id=eq.${parts[1]}`);
      return json({ ok: true });
    }

    if (parts[0] === "check-slug" && method === "GET") {
      const ws = url.searchParams.get("workspace_id");
      const slug = url.searchParams.get("slug") || "";
      const exclude = url.searchParams.get("exclude");
      if (!UUID.test(ws || "") || !SLUG.test(slug) || !can(access, ws, "viewer")) return json({ available: false, valid: false });
      const rows = await select(env, "links", `select=id&workspace_id=eq.${ws}&slug=eq.${slug}`);
      return json({ valid: true, available: rows.every((r) => r.id === exclude) });
    }

    if (parts[0] === "scan" && method === "POST") {
      if (!canAnywhere(access, "editor")) return fail(403, "Dafür fehlt dir die Berechtigung.");
      const body = await request.json().catch(() => ({}));
      const input = detectInput(body.source);
      const opts = { env, artistHint: clean(body.artist, 200), cache: scanCache(env) };
      // Umzug: eine alte Link-Seite als Quelle. Ihre Ziele gelten, der Scan ergänzt den Rest.
      if (input.kind === "unknown" && body.from_page && isPageUrl(body.source)) {
        const old = await destinationsFromPage(body.source);
        if (!old.length) return fail(422, "Auf dieser Seite wurden keine Dienste gefunden.", "source");
        const seed = old.find((d) => d.service === "spotify") || old.find((d) => ["deezer", "apple_music", "tidal"].includes(d.service)) || old[0];
        const result = await scan(detectInput(seed.url), opts);
        const have = new Set(old.map((d) => d.service));
        result.destinations = [...old, ...result.destinations.filter((d) => !have.has(d.service))];
        result.missing = (result.missing || []).filter((m) => !have.has(m.service));
        return json({ ...result, input: "page", inputService: null });
      }
      if (input.kind === "unknown") {
        return fail(400, "Bitte einen Link von Spotify, Apple Music, Deezer, TIDAL oder YouTube einfügen – oder UPC, ISRC bzw. „Artist - Titel“.", "source");
      }
      const result = await scan(input, opts);
      return json({ ...result, input: input.kind, inputService: input.service || null });
    }

    // Cover manuell hochladen (Rohdaten, JPEG/PNG/WebP bis 3 MB; der Browser verkleinert vorher auf max. 1200 px)
    if (parts[0] === "cover" && parts.length === 1 && method === "POST") {
      if (!canAnywhere(access, "editor")) return fail(403, "Dafür fehlt dir die Berechtigung.");
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.length) return fail(400, "Keine Datei erhalten.");
      if (bytes.length > 3_000_000) return fail(413, "Das Bild ist zu groß (max. 3 MB).");
      const is = (...sig) => sig.every((b, i) => bytes[i] === b);
      const type = is(0xff, 0xd8, 0xff) ? "image/jpeg" : is(0x89, 0x50, 0x4e, 0x47) ? "image/png"
        : is(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 ? "image/webp" : null;
      if (!type) return fail(400, "Bitte ein JPEG-, PNG- oder WebP-Bild hochladen.");
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
      const name = `${crypto.randomUUID()}.${ext}`;
      const publicUrl = await uploadCover(env, name, bytes, type);
      return json({ url: publicUrl });
    }

    if (parts[0] === "detect" && method === "GET") {
      return json({ service: serviceFromUrl(url.searchParams.get("url") || "") });
    }

    return fail(404, "Unbekannte Route.");
  } catch (err) {
    console.error(err);
    if (err.status === 409 || /23505/.test(err.detail || "")) {
      if (/short_code/.test(err.detail || "")) return fail(409, "Dieser Kurzcode ist schon vergeben.", "short_code");
      return fail(409, "Dieser Slug ist schon vergeben.", "slug");
    }
    return fail(500, "Serverfehler – bitte erneut versuchen. Details stehen im Cloudflare-Log.");
  }
}

// Workspace-ID zu einem Link oder Kanal (für die Rechteprüfung)
async function workspaceOf(env, table, id) {
  const [row] = await select(env, table, `select=workspace_id&id=eq.${id}`);
  return row?.workspace_id || null;
}

// Mitglieder eines Workspace: anzeigen, einladen, Rolle ändern, entfernen.
// Verwalten dürfen Admins und Besitzer; Besitzer-Rechte vergeben und ändern nur Besitzer und der Betreiber.
async function membersRoute(env, access, ws, rest, method, request) {
  const isOwner = access.op || roleIn(access, ws.id) === "owner";
  if (rest.length === 0 && method === "GET") return json(await listMembers(env, ws.id));

  if (rest.length === 0 && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const email = normEmail(body.email);
    if (!validEmail(email)) return fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.", "email");
    if (!ROLES.includes(body.role)) return fail(400, "Unbekannte Rolle.", "role");
    if (body.role === "owner" && !isOwner) return fail(403, "Besitzer kann nur ein Besitzer ernennen.");
    const r = await addMember(env, ws.id, email, body.role, clean(body.name, 80));
    if (r.already) return fail(409, "Diese Person ist schon im Team.", "email");
    // Einladung = Anmelde-Code per Mail, damit die Person sofort Bescheid weiß
    let mailed = false;
    try { mailed = (await sendLoginCode(env, email)).ok === true; } catch (e) { console.error("Einladungsmail", e && e.message); }
    return json({ ok: true, user_id: r.user_id, mailed }, 201);
  }

  if (rest.length === 1 && UUID.test(rest[0])) {
    const [target] = await select(env, "members", `select=user_id,role&workspace_id=eq.${ws.id}&user_id=eq.${rest[0]}`);
    if (!target) return fail(404, "Mitglied nicht gefunden.");
    if (target.role === "owner" && !isOwner) return fail(403, "Besitzer kann nur ein Besitzer ändern.");
    const lastOwner = target.role === "owner" && (await countOwners(env, ws.id)) <= 1;

    if (method === "PUT") {
      const body = await request.json().catch(() => ({}));
      if (!ROLES.includes(body.role)) return fail(400, "Unbekannte Rolle.", "role");
      if (body.role === "owner" && !isOwner) return fail(403, "Besitzer kann nur ein Besitzer ernennen.");
      if (lastOwner && body.role !== "owner") return fail(400, "Der letzte Besitzer kann nicht herabgestuft werden. Ernenne zuerst jemand anderen.");
      await setMemberRole(env, ws.id, rest[0], body.role);
      return json({ ok: true });
    }
    if (method === "DELETE") {
      if (lastOwner) return fail(400, "Der letzte Besitzer kann nicht entfernt werden. Ernenne zuerst jemand anderen.");
      await removeMember(env, ws.id, rest[0]);
      return json({ ok: true });
    }
  }
  return fail(404, "Unbekannte Route.");
}

const clean = (v, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

async function listWorkspaces(env, access) {
  let filter = "";
  if (!access.op) {
    const ids = Object.keys(access.roles);
    if (!ids.length) return [];
    filter = `&id=in.(${ids.join(",")})`;
  }
  const rows = await select(env, "workspaces", `select=id,slug,name,logo_url,created_at,links(count)${filter}&order=name.asc`);
  return rows.map((w) => ({ ...w, my_role: roleIn(access, w.id) }));
}

async function createWorkspace(env, body, access) {
  // Betreiber immer; Label-Verwalter innerhalb ihres Kontos, solange Plätze frei sind
  let account = null;
  if (!access.op) {
    const mine = access.accounts || [];
    account = mine.find((a) => a.id === body.account_id) || (mine.length === 1 ? mine[0] : null);
    if (!account) return fail(403, mine.length ? "Bitte das Label-Konto wählen." : "Neue Workspaces legt der Betreiber an.");
    if (account.workspaceIds.length >= account.limit) return fail(403, `Das Konto „${account.name}“ hat alle ${account.limit} Plätze belegt.`);
  }
  const name = clean(body.name, 80);
  if (!name) return fail(400, "Bitte einen Namen eingeben.", "name");
  const slug = body.slug ? slugify(body.slug) : slugify(name);
  if (!SLUG.test(slug)) return fail(400, "Kurzname: nur Kleinbuchstaben, Zahlen und Bindestriche.", "slug");
  if (RESERVED.has(slug)) return fail(400, `„${slug}“ ist reserviert.`, "slug");
  const [alias] = await select(env, "workspace_slug_aliases", `select=workspace_id&slug=eq.${slug}&limit=1`);
  if (alias || (await isShortCode(env, slug))) return fail(409, `Die URL „${slug}“ ist schon vergeben.`, "slug");
  const [ws] = await insertReturning(env, "workspaces", [{ name, slug, ...(account ? { account_id: account.id } : {}) }]);
  return json(ws, 201);
}

// Label-Konten verwalten (nur Betreiber):
//   GET|POST /accounts · PUT /accounts/:id
//   POST /accounts/:id/members {email} · DELETE /accounts/:id/members/:userId
//   POST /accounts/:id/workspaces {slug} · DELETE /accounts/:id/workspaces/:slug
async function accountsRoute(env, rest, method, request) {
  const body = method === "GET" || method === "DELETE" ? {} : await request.json().catch(() => ({}));
  const limit = () => (Number.isInteger(Number(body.limit)) && Number(body.limit) >= 0 && Number(body.limit) <= 1000 ? Number(body.limit) : null);

  if (!rest.length && method === "GET") {
    const [accounts, members, workspaces] = await Promise.all([
      select(env, "accounts", "select=id,name,workspace_limit&order=name.asc"),
      select(env, "account_members", "select=account_id,user_id"),
      select(env, "workspaces", "select=id,slug,name,account_id&order=name.asc"),
    ]);
    const users = members.length ? await select(env, "app_users", `select=id,email,name&id=in.(${members.map((m) => m.user_id).join(",")})`) : [];
    const byId = Object.fromEntries(users.map((u) => [u.id, u]));
    return json({
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        limit: a.workspace_limit,
        members: members.filter((m) => m.account_id === a.id).map((m) => ({ user_id: m.user_id, email: byId[m.user_id]?.email || "?" })),
        workspaces: workspaces.filter((w) => w.account_id === a.id).map((w) => ({ slug: w.slug, name: w.name })),
      })),
      free: workspaces.filter((w) => !w.account_id).map((w) => ({ slug: w.slug, name: w.name })),
    });
  }
  if (!rest.length && method === "POST") {
    const name = clean(body.name, 80);
    if (!name) return fail(400, "Bitte einen Namen eingeben.", "name");
    const n = body.limit === undefined ? 10 : limit();
    if (n === null) return fail(400, "Limit: eine Zahl zwischen 0 und 1000.", "limit");
    const [row] = await insertReturning(env, "accounts", [{ name, workspace_limit: n }]);
    return json(row, 201);
  }

  const [id, sub, key] = rest;
  if (!UUID.test(id || "")) return fail(404, "Konto nicht gefunden.");
  const [account] = await select(env, "accounts", `select=id&id=eq.${id}&limit=1`);
  if (!account) return fail(404, "Konto nicht gefunden.");

  if (!sub && method === "PUT") {
    const patch = {};
    if (body.name !== undefined) {
      patch.name = clean(body.name, 80);
      if (!patch.name) return fail(400, "Bitte einen Namen eingeben.", "name");
    }
    if (body.limit !== undefined) {
      patch.workspace_limit = limit();
      if (patch.workspace_limit === null) return fail(400, "Limit: eine Zahl zwischen 0 und 1000.", "limit");
    }
    if (Object.keys(patch).length) await update(env, "accounts", `id=eq.${id}`, patch);
    return json({ ok: true });
  }
  if (sub === "members" && !key && method === "POST") {
    const email = normEmail(body.email);
    if (!validEmail(email)) return fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.", "email");
    const user = await createUser(env, email, clean(body.name, 80));
    const [dup] = await select(env, "account_members", `select=user_id&account_id=eq.${id}&user_id=eq.${user.id}`);
    if (dup) return fail(409, "Diese Person ist schon im Konto.", "email");
    await insert(env, "account_members", [{ account_id: id, user_id: user.id }]);
    let mailed = false;
    try { mailed = (await sendLoginCode(env, email)).ok === true; } catch (e) { console.error("Einladungsmail", e && e.message); }
    return json({ ok: true, mailed }, 201);
  }
  if (sub === "members" && UUID.test(key || "") && method === "DELETE") {
    await remove(env, "account_members", `account_id=eq.${id}&user_id=eq.${key}`);
    return json({ ok: true });
  }
  if (sub === "workspaces" && !key && method === "POST") {
    const ws = await wsBySlug(env, String(body.slug || ""));
    if (!ws) return fail(404, "Workspace nicht gefunden.", "slug");
    await update(env, "workspaces", `id=eq.${ws.id}`, { account_id: id });
    return json({ ok: true });
  }
  if (sub === "workspaces" && SLUG.test(key || "") && method === "DELETE") {
    await update(env, "workspaces", `slug=eq.${key}&account_id=eq.${id}`, { account_id: null });
    return json({ ok: true });
  }
  return fail(404, "Unbekannte Route.");
}

// Name und rechtliche Angaben (optional) – erscheinen im Seitenfuß aller Links des Workspace
async function updateWorkspace(env, slug, body) {
  const ws = await wsBySlug(env, slug);
  if (!ws) return fail(404, "Workspace nicht gefunden.");
  const name = clean(body.name, 80);
  if (!name) return fail(400, "Bitte einen Namen eingeben.", "name");
  const url = (v, field) => {
    const u = clean(v, 500);
    if (!u) return { ok: true, v: null };
    try {
      const x = new URL(u);
      if (x.protocol !== "https:") throw 0;
      return { ok: true, v: x.toString() };
    } catch {
      return { ok: false, field };
    }
  };
  const imp = url(body.imprint_url, "imprint_url");
  const pri = url(body.privacy_url, "privacy_url");
  if (!imp.ok || !pri.ok) return fail(400, "Bitte eine vollständige Adresse mit https:// eingeben.", !imp.ok ? imp.field : pri.field);
  // Logo: nur eigene hochgeladene Bilder (Storage-Bucket „covers“) oder leer = entfernen
  let logo = ws.logo_url ?? null;
  if (body.logo_url !== undefined) {
    const l = clean(body.logo_url, 500);
    const base = `${(env.SUPABASE_URL || "").trim().replace(/\/+$/, "")}/storage/v1/object/public/covers/`;
    if (l && !l.startsWith(base)) return fail(400, "Bitte das Logo über „Logo hochladen“ hinzufügen.", "logo_url");
    logo = l;
  }
  // Workspace-URL (Kurzname) ändern: alte URL bleibt als Weiterleitung gültig
  let newSlug = ws.slug;
  if (typeof body.slug === "string" && body.slug.trim()) {
    newSlug = slugify(body.slug);
    if (!SLUG.test(newSlug)) return fail(400, "URL: nur Kleinbuchstaben, Zahlen und Bindestriche.", "slug");
    if (RESERVED.has(newSlug)) return fail(400, `„${newSlug}“ ist reserviert.`, "slug");
    if (newSlug !== ws.slug) {
      const [taken] = await select(env, "workspaces", `select=id&slug=eq.${newSlug}&limit=1`);
      const [alias] = await select(env, "workspace_slug_aliases", `select=workspace_id&slug=eq.${newSlug}&limit=1`);
      if (taken || (alias && alias.workspace_id !== ws.id) || (await isShortCode(env, newSlug))) return fail(409, `Die URL „${newSlug}“ ist schon vergeben.`, "slug");
    }
  }
  // Impressum hier anlegen (für Kunden ohne eigene Website)
  let imprint = null;
  if (body.imprint && typeof body.imprint === "object") {
    const i = body.imprint;
    imprint = {
      name: clean(i.name, 120), address: clean(i.address, 300), email: clean(i.email, 160), phone: clean(i.phone, 60),
      representative: clean(i.representative, 160), register: clean(i.register, 160), vat: clean(i.vat, 40),
    };
    if (!imprint.name) return fail(400, "Für das Impressum fehlt der Name bzw. die Firma.", "imprint_name");
    if (!imprint.address) return fail(400, "Für das Impressum fehlt die Anschrift.", "imprint_address");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(imprint.email || "")) return fail(400, "Für das Impressum fehlt eine gültige E-Mail-Adresse.", "imprint_email");
  }
  if (newSlug !== ws.slug) {
    await remove(env, "workspace_slug_aliases", `slug=eq.${newSlug}&workspace_id=eq.${ws.id}`);
    await insert(env, "workspace_slug_aliases", [{ slug: ws.slug, workspace_id: ws.id }]);
  }
  await update(env, "workspaces", `id=eq.${ws.id}`, {
    name, slug: newSlug, logo_url: logo, legal_name: clean(body.legal_name, 120),
    imprint_url: imprint ? null : imp.v, privacy_url: imprint ? null : pri.v, imprint,
  });
  if (newSlug !== ws.slug) clearHostCache();
  return json({ ok: true, slug: newSlug });
}

// Nachscannen auf Knopfdruck (max. 3 Links je Aufruf, damit die Anfrage nicht zu lang wird; das Backend ruft mehrfach auf)
async function rescanNow(env, ws, body) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => UUID.test(x)).slice(0, 3);
  if (!ids.length) return fail(400, "Keine Links ausgewählt.");
  const mine = await select(env, "links", `select=id&workspace_id=eq.${ws.id}&id=in.(${ids.join(",")})`);
  const ok = mine.map((l) => l.id);
  if (!ok.length) return fail(404, "Link nicht gefunden.");
  const report = await runRescan(env, { ids: ok });
  const rows = await select(env, "links", `select=id,scan_missing,scan_found&id=in.(${ok.join(",")})`);
  return json({ ok: true, report, links: rows });
}

// Mehrfachauswahl: Status setzen oder Tags ergänzen/entfernen
const BULK_STATUS = { publish: "published", draft: "draft", archive: "archived" };
// Kunden veröffentlichen erst, wenn der Workspace ein eigenes Impressum hat (sonst stünde das des Betreibers darunter)
const NEEDS_IMPRINT = "Bitte zuerst unter „Einstellungen“ ein Impressum hinterlegen. Danach kannst du veröffentlichen.";
async function hasImprint(env, wsId) {
  const [w] = await select(env, "workspaces", `select=imprint,imprint_url&id=eq.${wsId}&limit=1`);
  return !!(w?.imprint?.name || w?.imprint_url);
}

async function bulkLinks(env, ws, body, access) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => UUID.test(x)).slice(0, 200);
  if (!ids.length) return fail(400, "Keine Links ausgewählt.");
  const rows = await select(env, "links", `select=id,tags&workspace_id=eq.${ws.id}&id=in.(${ids.join(",")})`);
  if (!rows.length) return fail(404, "Link nicht gefunden.");
  const mine = rows.map((r) => r.id).join(",");
  if (BULK_STATUS[body.action]) {
    if (body.action === "publish" && !access.op && !(await hasImprint(env, ws.id))) return fail(400, NEEDS_IMPRINT, "status");
    await update(env, "links", `id=in.(${mine})`, { status: BULK_STATUS[body.action] });
    return json({ ok: true, changed: rows.length });
  }
  if (body.action === "tag_add" || body.action === "tag_remove") {
    const tag = clean(body.tag, 40)?.toLowerCase();
    if (!tag) return fail(400, "Bitte einen Tag eingeben.", "tag");
    for (const r of rows) {
      const cur = Array.isArray(r.tags) ? r.tags : [];
      const next = body.action === "tag_add" ? [...new Set([...cur, tag])].slice(0, 20) : cur.filter((t) => t !== tag);
      await update(env, "links", `id=eq.${r.id}`, { tags: next });
    }
    return json({ ok: true, changed: rows.length });
  }
  return fail(400, "Unbekannte Aktion.");
}

// Übernommene Statistiken (eigene Tabelle aus Migration 019)
async function importedStats(env, ws) {
  const links = await selectAll(env, "links", `select=id,slug,title&workspace_id=eq.${ws.id}&order=id.asc`);
  let rows = [];
  try {
    for (const part of chunks(links.map((l) => l.id), 200)) {
      rows = rows.concat(await selectAll(env, "imported_stats", `select=link_id,day,service,visits,clicks&link_id=in.(${part.join(",")})&order=link_id.asc,day.asc,service.asc`));
    }
  } catch (e) {
    // Ohne die Tabelle bleibt das Dashboard wie bisher
    console.error(e);
    return json({ ready: false, ...summarizeStats([]) });
  }
  const sum = summarizeStats(rows);
  const meta = new Map(links.map((l) => [l.id, l]));
  sum.links = sum.links.map((l) => ({ ...l, slug: meta.get(l.link_id)?.slug, title: meta.get(l.link_id)?.title }));
  return json({ ready: true, ...sum });
}

async function saveImportedStats(env, ws, body) {
  if (!Array.isArray(body.rows) || !body.rows.length) return fail(400, "Keine Zeilen zum Übernehmen.");
  if (body.rows.length > MAX_ROWS) return fail(400, `Höchstens ${MAX_ROWS} Zeilen auf einmal.`);
  const links = await selectAll(env, "links", `select=id&workspace_id=eq.${ws.id}&order=id.asc`);
  const { groups, saved, skipped } = prepareStats(body.rows, links.map((l) => l.id));
  if (!saved) return fail(400, "Keine gültige Zeile gefunden.");
  for (const rows of groups) {
    for (const part of chunks(rows, 500)) await upsert(env, "imported_stats", part, "link_id,day,service");
  }
  return json({ ok: true, saved, skipped });
}

// Daten-Export als CSV (Excel-tauglich). Nur in den großen Tarifen.
const EXPORT_PLANS = new Set(["label_pro", "enterprise"]);
const BERLIN = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const berlin = (ts) => (ts ? BERLIN.format(new Date(ts)) : "");
async function exportWorkspace(env, slug, params) {
  const [ws] = await select(env, "workspaces", `select=id,slug,name,plan&slug=eq.${encodeURIComponent(slug)}`);
  if (!ws) return fail(404, "Workspace nicht gefunden.");
  if (params.get("kind") === "fans") return exportFans(env, ws, params);
  if (!EXPORT_PLANS.has(ws.plan)) return fail(403, "Der Daten-Export ist im Paket Label Pro enthalten.");
  const kind = params.get("kind") === "visits" ? "visits" : "clicks";
  const days = Math.min(Math.max(parseInt(params.get("days") || "90", 10) || 90, 1), 730);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const links = await selectAll(env, "links", `select=id,slug,title,artist&workspace_id=eq.${ws.id}&order=id.asc`);
  const byId = Object.fromEntries(links.map((l) => [l.id, l]));
  const cols =
    kind === "visits"
      ? ["ts", "link_id", "channel_code", "country", "device", "referrer_host", "utm_source", "utm_medium", "utm_campaign", "utm_content", "consent"]
      : ["ts", "link_id", "service", "channel_code", "country", "device", "utm_campaign", "utm_content", "consent"];
  // Die Datenbank liefert höchstens 1000 Zeilen je Anfrage, Cloudflare erlaubt nur begrenzt viele Anfragen:
  // blätternd laden, höchstens 40 Seiten. Wird es mehr, sagt die Datei das in der letzten Zeile.
  let rows = [], budget = 40, cut = false;
  for (const part of chunks(links.map((l) => l.id), 200)) {
    for (let offset = 0; ; offset += 1000) {
      if (budget-- <= 0) { cut = true; break; }
      const page = await select(env, kind, `select=${cols.join(",")}&link_id=in.(${part.join(",")})&ts=gte.${encodeURIComponent(since)}&order=ts.desc,id.desc&limit=1000&offset=${offset}`);
      rows = rows.concat(page);
      if (page.length < 1000) break;
    }
    if (cut) break;
  }
  rows.sort((a, b) => (a.ts < b.ts ? 1 : -1));
  const head =
    kind === "visits"
      ? ["Zeitpunkt (Berlin)", "Link", "Titel", "Artist", "Kanal", "Land", "Gerät", "Herkunft", "utm_source", "utm_medium", "utm_campaign", "utm_content", "Einwilligung"]
      : ["Zeitpunkt (Berlin)", "Link", "Titel", "Artist", "Dienst", "Kanal", "Land", "Gerät", "utm_campaign", "utm_content", "Einwilligung"];
  const cell = (v) => {
    let t = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@]/.test(t)) t = "'" + t; // keine Formeln in Excel ausführen
    return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const lines = rows.map((r) => {
    const l = byId[r.link_id] || {};
    const base = [berlin(r.ts), `${ws.slug}/${l.slug || ""}`, l.title, l.artist];
    const rest =
      kind === "visits"
        ? [r.channel_code, r.country, r.device, r.referrer_host, r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, r.consent ? "ja" : "nein"]
        : [r.service, r.channel_code, r.country, r.device, r.utm_campaign, r.utm_content, r.consent ? "ja" : "nein"];
    return base.concat(rest).map(cell).join(";");
  });
  if (cut) lines.push("Liste gekürzt: zu viele Zeilen. Bitte einen kürzeren Zeitraum wählen.");
  const csv = "\uFEFF" + [head.join(";")].concat(lines).join("\r\n");
  const file = `${ws.slug}-${kind === "visits" ? "besuche" : "klicks"}-${days}-tage.csv`;
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" },
  });
}

// ---------- Fans (E-Mail-Liste) ----------
const FAN_STATUS = ["pending", "confirmed", "unsubscribed"];
async function reportsRoute(env, ws, method, request) {
  const list = () => select(env, "report_links", `select=token,artist&workspace_id=eq.${ws.id}&order=artist.asc`);
  if (method === "GET") {
    const [links, reports] = await Promise.all([workspaceLinks(env, ws.id), list()]);
    return json({ artists: artistList(links), reports });
  }
  if (method !== "POST" && method !== "DELETE") return fail(404, "Nicht gefunden.");
  const body = await request.json().catch(() => ({}));
  const artist = String(body.artist || "").trim().slice(0, 200);
  if (method === "DELETE") {
    await remove(env, "report_links", `workspace_id=eq.${ws.id}&artist=eq.${encodeURIComponent(artist)}`);
    return json({ ok: true });
  }
  if (artist && !(await workspaceLinks(env, ws.id)).some((l) => matchesArtist(l.artist, artist))) return fail(400, "Diesen Artist gibt es in diesem Workspace nicht.", "artist");
  let found = (await list()).find((r) => r.artist === artist);
  if (!found) {
    found = { token: newToken(), artist };
    await insert(env, "report_links", [{ ...found, workspace_id: ws.id }]);
  }
  return json(found);
}

async function fansRoute(env, ws, rest, method, params) {
  if (rest.length === 0 && method === "GET") {
    const status = FAN_STATUS.includes(params.get("status")) ? params.get("status") : null;
    const q = (params.get("q") || "").trim().toLowerCase().replace(/[^a-z0-9@._+-]/g, "").slice(0, 80);
    const filter = `workspace_id=eq.${ws.id}${status ? `&status=eq.${status}` : ""}${q ? `&email=ilike.*${q}*` : ""}`;
    const rows = await select(env, "fans", `select=id,email,status,created_at,confirmed_at,link_id,channel_code&${filter}&order=created_at.desc&limit=200`);
    const counts = { pending: 0, confirmed: 0, unsubscribed: 0 };
    const all = await selectAll(env, "fans", `select=status&workspace_id=eq.${ws.id}&order=id.asc`);
    for (const f of all) counts[f.status] = (counts[f.status] || 0) + 1;
    const ids = [...new Set(rows.map((r) => r.link_id).filter(Boolean))];
    const links = ids.length ? await select(env, "links", `select=id,title,slug&id=in.(${ids.join(",")})`) : [];
    const byId = Object.fromEntries(links.map((l) => [l.id, l.title || l.slug]));
    return json({ counts, mail_ready: mailConfigured(env), fans: rows.map((r) => ({ ...r, link: byId[r.link_id] || null })) });
  }
  if (rest.length === 1 && UUID.test(rest[0]) && method === "DELETE") {
    await remove(env, "fans", `id=eq.${rest[0]}&workspace_id=eq.${ws.id}`);
    return json({ ok: true });
  }
  return fail(404, "Nicht gefunden.");
}

async function exportFans(env, ws, params) {
  const only = params.get("status") === "all" ? "" : "&status=eq.confirmed";
  const rows = await selectAll(env, "fans", `select=email,status,created_at,confirmed_at,unsubscribed_at,link_id,channel_code,country,consent_text&workspace_id=eq.${ws.id}${only}&order=created_at.desc,id.asc`);
  const ids = [...new Set(rows.map((r) => r.link_id).filter(Boolean))];
  const links = [];
  for (const part of chunks(ids, 200)) links.push(...(await select(env, "links", `select=id,slug&id=in.(${part.join(",")})`)));
  const byId = Object.fromEntries(links.map((l) => [l.id, l.slug]));
  const cell = (v) => {
    let t = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const stat = { pending: "unbestätigt", confirmed: "bestätigt", unsubscribed: "abgemeldet" };
  const head = ["E-Mail", "Status", "Eingetragen (Berlin)", "Bestätigt (Berlin)", "Abgemeldet (Berlin)", "Link", "Kanal", "Land", "Einwilligungstext"];
  const lines = rows.map((r) => [r.email, stat[r.status] || r.status, berlin(r.created_at), r.confirmed_at ? berlin(r.confirmed_at) : "", r.unsubscribed_at ? berlin(r.unsubscribed_at) : "", r.link_id ? `${ws.slug}/${byId[r.link_id] || ""}` : "", r.channel_code, r.country, r.consent_text].map(cell).join(";"));
  const csv = "\uFEFF" + [head.join(";")].concat(lines).join("\r\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${ws.slug}-fans${only ? "" : "-alle"}.csv"`, "Cache-Control": "no-store" } });
}

// Standard-Kanäle mit sprechenden Kürzeln (…/songname/ig). Ältere Workspaces behalten ihre Nummern.
const DEFAULT_CHANNELS = [
  ["ig", "Instagram", "owned"], ["tt", "TikTok", "owned"], ["fb", "Facebook", "owned"], ["yt", "YouTube", "owned"],
  ["nl", "Newsletter", "owned"], ["web", "Website", "owned"], ["flyer", "Plakat / Flyer", "owned"], ["qr", "QR / Offline", "owned"],
  ["meta", "Meta Ads", "paid"], ["ttads", "TikTok Ads", "paid"], ["spads", "Spotify Ads", "paid"], ["ytads", "YouTube Ads", "paid"],
];

async function wsBySlug(env, slug) {
  const [ws] = await select(env, "workspaces", `select=id,slug,name&slug=eq.${encodeURIComponent(slug)}`);
  return ws || null;
}

async function addChannel(env, wsSlug, body) {
  const ws = await wsBySlug(env, wsSlug);
  if (!ws) return fail(404, "Workspace nicht gefunden.");
  const name = clean(body.name, 60);
  if (!name) return fail(400, "Bitte einen Namen für den Kanal angeben.", "name");
  let code = String(body.code || "").trim();
  const existing = await select(env, "channels", `select=code&workspace_id=eq.${ws.id}`);
  const used = new Set(existing.map((c) => c.code));
  if (!code) {
    for (let i = 20; i < 100; i++) if (!used.has(String(i))) { code = String(i); break; }
  }
  code = code.toLowerCase();
  if (!/^[a-z0-9]{2,12}$/.test(code)) return fail(400, "Code: 2–12 Kleinbuchstaben oder Ziffern, z. B. ig, meta oder 14.", "code");
  if (["impressum", "datenschutz"].includes(code)) return fail(400, `„${code}“ ist reserviert.`, "code");
  if (used.has(code)) return fail(409, `Code ${code} ist schon vergeben.`, "code");
  const [ch] = await insertReturning(env, "channels", [
    { workspace_id: ws.id, code, name, kind: body.kind === "paid" ? "paid" : "owned", position: /^\d+$/.test(code) ? parseInt(code, 10) : 200 + used.size },
  ]);
  return json(ch, 201);
}

async function addDefaultChannels(env, wsSlug) {
  const ws = await wsBySlug(env, wsSlug);
  if (!ws) return fail(404, "Workspace nicht gefunden.");
  const existing = await select(env, "channels", `select=code,name&workspace_id=eq.${ws.id}`);
  const used = new Set(existing.map((c) => c.code));
  const names = new Set(existing.map((c) => c.name.toLowerCase()));
  const rows = DEFAULT_CHANNELS.filter(([code, name]) => !used.has(code) && !names.has(name.toLowerCase())).map(([code, name, kind], i) => ({
    workspace_id: ws.id, code, name, kind, position: 100 + i,
  }));
  if (rows.length) await insert(env, "channels", rows);
  return json({ added: rows.length });
}

// Auswertung für das Dashboard: Verlauf pro Tag, Vergleich mit dem Zeitraum davor, Top-Links, Dienste und Kanäle.
// Nutzt nur vorhandene Ansichten (keine neue Migration nötig). Dienste/Kanäle gibt es dort nur für 30 Tage.
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

async function selectAll(env, table, query) {
  const out = [];
  for (let page = 0; page < 30; page++) {
    const rows = await select(env, table, `${query}&limit=1000&offset=${page * 1000}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// Bringt das Ergebnis von rlsd_breakdown in die Form fürs Admin: Kanal-/Quellennamen, Zahlen statt Text
const SOURCE_LABELS = SOURCES;
export function shapeBreakdown(br, channels = []) {
  const n = (x) => Number(x) || 0;
  const chNames = Object.fromEntries(channels.map((c) => [c.code, c.name]));
  const sources = (br.sources || []).map((r) => {
    const ch = r.channel_code || "";
    return ch
      ? { key: "ch:" + ch, kind: "channel", code: ch, name: chNames[ch] || "Kanal " + ch, visits: n(r.visits), visitors: n(r.visitors), clicks: n(r.clicks) }
      : { key: r.source, kind: "auto", code: "", name: SOURCE_LABELS[r.source] || r.source || "Direkt", visits: n(r.visits), visitors: n(r.visitors), clicks: n(r.clicks) };
  });
  // Gleiche Namen (z. B. Kanal ohne Eintrag) zusammenfassen
  const merged = {};
  for (const r of sources) {
    const m = merged[r.key] || (merged[r.key] = { ...r, visits: 0, visitors: 0, clicks: 0 });
    m.visits += r.visits; m.visitors += r.visitors; m.clicks += r.clicks;
  }
  const t = br.totals || {};
  return {
    totals: { visits: n(t.visits), visitors: n(t.visitors), clicks: n(t.clicks), clickers: n(t.clickers), spotify_clicks: n(t.spotify_clicks), consent_visits: n(t.consent_visits) },
    sources: Object.values(merged).sort((a, b) => b.visits - a.visits || b.clicks - a.clicks),
    services: (br.services || []).map((r) => ({ service: r.service, clicks: n(r.clicks) })),
    campaigns: (br.campaigns || []).map((r) => ({ name: r.utm_campaign, visits: n(r.visits), clicks: n(r.clicks) })).slice(0, 15),
    countries: (br.countries || []).map((r) => ({ country: r.country || "", visits: n(r.visits), clicks: n(r.clicks) })).slice(0, 15),
    devices: (br.devices || []).map((r) => ({ device: r.device || "", visits: n(r.visits), clicks: n(r.clicks) })),
    referrers: (br.referrers || []).map((r) => ({ host: r.host, visits: n(r.visits) })),
    server_events: (br.server_events || []).map((r) => ({ status: r.status, n: n(r.n) })),
    daily: (br.daily || []).map((r) => ({ day: r.day, visits: n(r.visits), visitors: n(r.visitors), clicks: n(r.clicks), spotify_clicks: n(r.spotify_clicks) })),
    links: (br.links || []).map((r) => ({ link_id: r.link_id, visits: n(r.visits), visitors: n(r.visitors), clicks: n(r.clicks), spotify_clicks: n(r.spotify_clicks) })),
  };
}

// Auswertung für das Dashboard: Verlauf pro Tag (Berliner Zeit), Vergleich mit dem Zeitraum davor,
// Besucher, Quellen, Kampagnen, Länder, Geräte, Dienste und Server-Ereignisse – über die Datenbankfunktion rlsd_breakdown.
export async function statsWorkspace(env, ws, params) {
  const days = [7, 30, 90].includes(Number(params.get("days"))) ? Number(params.get("days")) : 30;
  const links = await selectAll(env, "links", `select=id,slug,title,artist,cover_url&workspace_id=eq.${ws.id}&order=id.asc`);
  const zero = { visits: 0, visitors: 0, clicks: 0, clickers: 0, spotify_clicks: 0, consent_visits: 0 };
  const empty = { days, daily: [], totals: zero, previous: zero, links: [], services: [], channels: [], sources: [], campaigns: [], countries: [], devices: [], referrers: [], server_events: [] };
  if (!links.length) return json(empty);
  const DAY = 864e5;
  const berlinDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
  const dayStr = (t) => berlinDay.format(new Date(t));
  // Start des Zeitraums = Mitternacht (Berlin) vor days-1 Tagen; ungefähr genügt, die Tage kommen aus der Datenbank
  const startOf = (back) => new Date(new Date(dayStr(Date.now() - back * DAY) + "T00:00:00+01:00").getTime());
  const curStart = startOf(days - 1), prevStart = startOf(days * 2 - 1);
  const chRows = await select(env, "channels", `select=code,name&workspace_id=eq.${ws.id}`).catch(() => []);
  const ids = links.map((l) => l.id);
  const [cur, prev] = await Promise.all([
    rpc(env, "rlsd_breakdown", { p_links: ids, p_since: curStart.toISOString() }),
    rpc(env, "rlsd_breakdown", { p_links: ids, p_since: prevStart.toISOString(), p_until: curStart.toISOString() }),
  ]);
  const c = shapeBreakdown(cur, chRows), p = shapeBreakdown(prev, chRows);
  const byDay = new Map();
  for (let i = days - 1; i >= 0; i--) { const d = dayStr(Date.now() - i * DAY); byDay.set(d, { day: d, visits: 0, visitors: 0, clicks: 0, spotify_clicks: 0 }); }
  for (const r of c.daily) if (byDay.has(r.day)) byDay.set(r.day, r);
  const meta = new Map(links.map((l) => [l.id, l]));
  const topLinks = c.links.map((r) => ({ ...meta.get(r.link_id), id: r.link_id, visits: r.visits, visitors: r.visitors, clicks: r.clicks }))
    .filter((l) => l.slug).sort((a, b) => b.clicks - a.clicks || b.visits - a.visits).slice(0, 10);
  // Kanäle (alte Ansicht) aus den Quellen ableiten: nur echte Kanal-Links, Rest als „Direkt / ohne Kanal“
  const chSum = {};
  for (const r of c.sources) {
    const k = r.kind === "channel" ? r.code : "";
    chSum[k] = chSum[k] || { code: k, name: k ? r.name : "Direkt / ohne Kanal", visits: 0, clicks: 0 };
    chSum[k].visits += r.visits; chSum[k].clicks += r.clicks;
  }
  return json({
    days, daily: [...byDay.values()], totals: c.totals, previous: p.totals, links: topLinks,
    services: c.services, channels: Object.values(chSum).sort((a, b) => b.visits - a.visits),
    sources: c.sources, campaigns: c.campaigns, countries: c.countries, devices: c.devices, referrers: c.referrers, server_events: c.server_events,
  });
}

// ---------- Tracking-Einstellungen je Workspace (Meta Pixel + Conversions API, TikTok Pixel + Events API) ----------
const PROVIDERS = ["meta", "tiktok"];
const META_ID = /^[0-9]{6,20}$/;
const TT_ID = /^[A-Z0-9]{10,40}$/i;
async function adsRoute(env, ws, rest, method, request, url) {
  // Das Video kommt als rohe Datei, alles andere als JSON
  const raw = rest[0] === "video" && rest.length === 1 && method === "POST";
  const body = method === "GET" || raw ? {} : await request.json().catch(() => ({}));
  const linkUrl = (l) => (env.SHORT_HOST && l.short_code ? `https://${env.SHORT_HOST}/${l.short_code}` : `${(env.PUBLIC_BASE_URL || url.origin).replace(/\/$/, "")}/${ws.slug}/${l.slug}`);
  try {
    if (!rest.length && method === "GET") {
      const links = await select(env, "links", `select=id,slug,short_code,title,artist,cover_url,type,theme,link_destinations(service)&workspace_id=eq.${ws.id}&status=eq.published&order=created_at.desc&limit=200`);
      const tracking = await loadTracking(env, ws.id, { fresh: true });
      // Ohne die Tabellen aus Migration 018 läuft der Werbemittel-Generator trotzdem
      let account = null, campaigns = [], entries = [], ready = true;
      try {
        account = await ads.getAccount(env, ws.id);
        campaigns = await select(env, "ad_campaigns", `select=*&workspace_id=eq.${ws.id}&order=created_at.desc&limit=20`);
        entries = await select(env, "ad_log", `select=ts,action,detail&workspace_id=eq.${ws.id}&order=ts.desc&limit=20`);
      } catch (e) {
        console.error(e);
        ready = false;
      }
      return json({
        ready, account: ads.publicAccount(account), campaigns, log: entries, pixel: !!tracking.meta?.id,
        countries: ads.COUNTRIES, max_daily: ads.MAX_DAILY,
        links: await Promise.all(links.filter((l) => l.cover_url).map(async (l) => ({ ...l, url: linkUrl(l), cover: await proxied(env, l.cover_url) }))),
      });
    }
    if (raw) {
      if (Number(request.headers.get("Content-Length") || 0) > ads.MAX_VIDEO) return fail(413, "Das Video ist größer als 30 MB.");
      return json(await ads.uploadVideo(env, ws, await request.arrayBuffer(), request.headers.get("Content-Type")));
    }
    if (rest[0] === "video" && rest.length === 2 && method === "GET") return json(await ads.videoStatus(env, ws, rest[1]));
    if (rest[0] === "stock" && method === "GET") return json(await ads.stockSearch(env, url.searchParams.get("q"), (u) => proxied(env, u)));
    if (!rest.length && method === "PUT") return json(await ads.saveAccount(env, ws, body));
    if (rest[0] === "rules" && method === "PUT") { await ads.saveRules(env, ws, body); return json({ ok: true }); }
    if (rest[0] === "check" && method === "POST") {
      const account = await ads.getAccount(env, ws.id);
      if (!account) return fail(400, "Zuerst das Meta-Werbekonto verbinden.");
      return json({ results: await ads.checkWorkspace(env, account, { apply: body.apply === true }) });
    }
    if (rest[0] === "campaigns" && rest.length === 1 && method === "POST") {
      if (!UUID.test(body.link_id || "")) return fail(400, "Bitte einen Link wählen.", "link_id");
      const [link] = await select(env, "links", `select=id,slug,short_code,title&id=eq.${body.link_id}&workspace_id=eq.${ws.id}&status=eq.published`);
      if (!link) return fail(404, "Link nicht gefunden oder nicht veröffentlicht.", "link_id");
      return json(await ads.createCampaign(env, ws, link, linkUrl(link), body, await loadTracking(env, ws.id, { fresh: true })));
    }
    if (rest[0] === "campaigns" && UUID.test(rest[1] || "") && rest[2] === "pause" && method === "POST") {
      const account = await ads.getAccount(env, ws.id);
      const [c] = await select(env, "ad_campaigns", `select=*&id=eq.${rest[1]}&workspace_id=eq.${ws.id}`);
      if (!account || !c) return fail(404, "Kampagne nicht gefunden.");
      await ads.pauseCampaign(env, await decryptSecret(env, account.token_enc), c, "pausiert", "Von Hand im Tool");
      return json({ ok: true });
    }
    return fail(404, "Unbekannte Aktion.");
  } catch (e) {
    if (e.ads) return fail(400, e.message, e.field);
    throw e;
  }
}

async function trackingRoute(env, ws, rest, method, request, deny) {
  if (rest.length === 0 && method === "GET") return json(await trackingStatus(env, ws));
  if (rest.length === 0 && method === "PUT") return deny("admin") || (await saveTracking(env, ws, await request.json().catch(() => ({})), request));
  if (rest[0] === "test" && method === "POST") return deny("admin") || (await testTracking(env, ws, request, await request.json().catch(() => ({}))));
  return fail(404, "Unbekannte Aktion.");
}

async function trackingStatus(env, ws) {
  const rows = await select(env, "integrations", `select=provider,external_id,secret_enc,test_code,settings,enabled,updated_at&workspace_id=eq.${ws.id}&link_id=is.null&country=eq.`).catch(() => []);
  const cfg = {};
  for (const p of PROVIDERS) {
    const r = rows.find((x) => x.provider === p);
    cfg[p] = r
      ? { id: r.external_id, has_token: !!r.secret_enc, test_code: r.test_code && r.settings?.test_until && new Date(r.settings.test_until) > new Date() ? r.test_code : "", enabled: r.enabled, click_event: r.settings?.click_event || "lead", updated_at: r.updated_at }
      : null;
  }
  const globalMeta = !cfg.meta && !!env.META_PIXEL_ID;
  // Ampel aus den letzten 7 Tagen
  const links = await select(env, "links", `select=id&workspace_id=eq.${ws.id}`).catch(() => []);
  let health = null;
  if (links.length) {
    const br = await rpc(env, "rlsd_breakdown", { p_links: links.map((l) => l.id), p_since: new Date(Date.now() - 7 * 864e5).toISOString() }).catch(() => null);
    const last = await select(env, "clicks", `select=ts,capi_status,capi_detail&link_id=in.(${links.map((l) => l.id).join(",")})&consent=eq.true&order=ts.desc&limit=20`).catch(() => []);
    health = br ? judgeHealth(shapeBreakdown(br), cfg, globalMeta, last) : null;
  }
  return { meta: cfg.meta, tiktok: cfg.tiktok, global_meta: globalMeta ? { id: env.META_PIXEL_ID, has_token: !!env.META_CAPI_TOKEN } : null, health, click_events: CLICK_EVENTS };
}

// Ampel: grün = Ereignisse kommen an, gelb = läuft eingeschränkt, rot = Fehler, grau = noch nichts eingerichtet/keine Daten
export function judgeHealth(st, cfg, globalMeta = false, lastConsented = []) {
  const notes = [];
  const t = st.totals;
  const hasMeta = !!cfg.meta?.id || globalMeta, hasTt = !!cfg.tiktok?.id;
  const ev = Object.fromEntries((st.server_events || []).map((r) => [r.status, r.n]));
  let sent = 0, errors = 0, disabled = 0;
  for (const [k, v] of Object.entries(ev)) {
    for (const part of k.split(" ")) {
      const s = part.replace(/^tt:/, "");
      if (s === "sent") sent += v; else if (s.startsWith("error")) errors += v; else if (s === "disabled") disabled += v;
    }
  }
  const consentRate = t.visits ? Math.round((t.consent_visits / t.visits) * 100) : null;
  let level = "grey";
  if (!hasMeta && !hasTt) {
    notes.push("Noch kein Pixel eingetragen. Besuche und Klicks werden trotzdem gezählt, nur nichts an Meta oder TikTok gesendet.");
    return { level, notes, visits: t.visits, clicks: t.clicks, consent_rate: consentRate, sent, errors };
  }
  if ((cfg.meta && !cfg.meta.has_token) || (cfg.tiktok && !cfg.tiktok.has_token))
    notes.push("Ohne Zugriffstoken läuft nur der Browser-Pixel. Mit Token kommen Ereignisse zusätzlich vom Server an, auch wenn Werbeblocker den Pixel stoppen.");
  if (!t.visits && !t.clicks) {
    notes.push("In den letzten 7 Tagen gab es keine Besuche. Teile einen Link oder öffne ihn auf dem Handy (nicht angemeldet), um die Messung zu prüfen.");
    return { level: "grey", notes, visits: 0, clicks: 0, consent_rate: null, sent, errors };
  }
  const lastErr = lastConsented.find((r) => /error/.test(r.capi_status || ""));
  if (errors && (!sent || errors / (sent + errors) > 0.2)) {
    level = "red";
    notes.push(`${errors} Server-Ereignisse wurden abgelehnt.` + (lastErr?.capi_detail ? ` Letzte Meldung: „${lastErr.capi_detail}“.` : "") + " Meist ist das Token abgelaufen oder gehört nicht zu diesem Pixel.");
  } else if (sent) {
    level = "green";
    notes.push(`${sent} Ereignisse vom Server angekommen.` + (errors ? ` ${errors} abgelehnt.` : ""));
  } else if (disabled && !sent) {
    level = "yellow";
  } else {
    level = t.clicks ? "yellow" : "green";
    if (t.clicks) notes.push("Noch keine Klicks mit Einwilligung – Meta/TikTok haben deshalb noch nichts erhalten.");
  }
  if (consentRate !== null && t.visits >= 20 && consentRate < 40) {
    if (level === "green") level = "yellow";
    notes.push(`Nur ${consentRate} % der Besucher stimmen dem Pixel zu. Das ist üblich, Meta rechnet den Rest hoch. Gezählt werden trotzdem alle.`);
  }
  return { level, notes, visits: t.visits, clicks: t.clicks, consent_rate: consentRate, sent, errors };
}

// Prüft Pixel-ID und Token bei Meta (Name des Pixels lesen) und schickt ein Testereignis. Liefert Klartext für die Oberfläche.
export async function checkMeta(env, request, cfg) {
  const version = env.META_API_VERSION || "v21.0";
  try {
    // Beweis zuerst: ein Testereignis senden. Das geht mit jedem gültigen Conversions-API-Token,
    // anders als das Lesen des Pixel-Namens (dafür fehlt dem Token oft die Berechtigung).
    const page = new URL("/", request.url);
    const t = await sendCapiEvent(env, request, page, { eventName: "ViewContent", eventId: "setup-" + crypto.randomUUID(), meta: { ...cfg, testCode: cfg.testCode || "TEST_RLSD" }, sourceUrl: page.toString(), customData: { content_name: "RLSD Einrichtung" } });
    if (t.status !== "sent") {
      const code = t.code;
      const msg = code === 190 ? "Das Token ist ungültig oder abgelaufen. Erzeuge im Events Manager ein neues."
        : code === 100 ? "Meta lehnt Pixel-ID oder Token ab. Prüfe: Die Pixel-ID muss die ID der Datenquelle sein (Events Manager → Datenquellen), und das Token muss im selben Pixel unter Einstellungen → Conversions API erzeugt worden sein."
        : code === 200 || code === 10 ? "Dem Token fehlt die Berechtigung für dieses Pixel. Erzeuge es im Events Manager direkt im Pixel (Einstellungen → Conversions API)."
        : "Meta hat das Testereignis abgelehnt.";
      return { ok: false, message: msg + (t.detail ? ` (Meta: „${t.detail}“)` : "") };
    }
    // Name des Pixels nur zur Anzeige, ein Fehler hier ist egal
    let name = null;
    try {
      const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(cfg.id)}?fields=name&access_token=${encodeURIComponent(cfg.token)}`);
      if (res.ok) name = (await res.json().catch(() => ({}))).name || null;
    } catch { /* egal */ }
    return { ok: true, name, message: `Pixel${name ? " „" + name + "“" : ""} ist verbunden, Testereignis angekommen.` };
  } catch {
    return { ok: false, message: "Meta ist gerade nicht erreichbar. Bitte gleich nochmal versuchen." };
  }
}

export async function checkTikTok(env, request, cfg) {
  try {
    const page = new URL("/", request.url);
    const t = await sendTikTokEvent(env, request, page, { event: "ViewContent", eventId: "setup-" + crypto.randomUUID(), tiktok: cfg, sourceUrl: page.toString(), testCode: cfg.testCode || "TEST_RLSD", properties: { content_name: "RLSD Einrichtung" } });
    if (t.status === "sent") return { ok: true, message: "TikTok-Pixel ist verbunden, Testereignis angekommen." };
    const m = /401|40001|40002|access/i.test(`${t.status} ${t.detail}`)
      ? "TikTok lehnt das Token ab. Erzeuge im TikTok Events Manager ein neues (Events API → Zugriffstoken generieren) und achte darauf, dass es zu diesem Pixel gehört."
      : /40002|40105|pixel|event_source/i.test(`${t.status} ${t.detail}`)
        ? "TikTok kennt diesen Pixel-Code nicht, oder das Token gehört zu einem anderen Pixel."
        : "TikTok hat das Testereignis abgelehnt.";
    return { ok: false, message: m + (t.detail ? ` (TikTok: „${t.detail}“)` : "") };
  } catch {
    return { ok: false, message: "TikTok ist gerade nicht erreichbar. Bitte gleich nochmal versuchen." };
  }
}

async function saveTracking(env, ws, body, request) {
  const now = new Date().toISOString();
  for (const p of PROVIDERS) {
    const b = body[p];
    if (b === undefined) continue;
    if (b === null || (b.id !== undefined && !String(b.id).trim())) {
      await remove(env, "integrations", `workspace_id=eq.${ws.id}&provider=eq.${p}&link_id=is.null&country=eq.`);
      continue;
    }
    const id = String(b.id || "").trim();
    const [old] = await select(env, "integrations", `select=id,secret_enc,external_id,test_code,settings&workspace_id=eq.${ws.id}&provider=eq.${p}&link_id=is.null&country=eq.`);
    if (p === "meta" && !META_ID.test(id)) return fail(400, "Meta Pixel-ID: nur Ziffern, z. B. 123456789012345.", "meta_id");
    if (p === "tiktok" && !TT_ID.test(id)) return fail(400, "TikTok Pixel-Code: Buchstaben und Ziffern, z. B. C1AB2CD3EF4GH5IJ6KL7.", "tiktok_id");
    const token = typeof b.token === "string" ? b.token.trim() : "";
    if (token && (token.length < 20 || token.length > 600 || /\s/.test(token))) return fail(400, "Das Zugriffstoken sieht nicht vollständig aus.", p + "_token");
    let secret = old?.secret_enc || null;
    if (token) secret = await encryptSecret(env, token);
    if (b.remove_token) secret = null;
    if (old && old.external_id !== id && !token) secret = null; // anderes Pixel → altes Token gilt nicht mehr
    const testCode = clean(b.test_code, 40) || null;
    const clickEvent = CLICK_EVENTS.includes(b.click_event) ? b.click_event : "lead";
    // Test-Codes gelten nur 2 Stunden, danach laufen echte Ereignisse wieder normal (niemand muss ans Löschen denken)
    const keep = old && old.test_code === testCode && old.settings?.test_until && new Date(old.settings.test_until) > new Date();
    const testUntil = testCode ? (keep ? old.settings.test_until : new Date(Date.now() + 2 * 3600 * 1000).toISOString()) : null;
    const row = { workspace_id: ws.id, provider: p, external_id: id, secret_enc: secret, test_code: testCode, settings: { click_event: clickEvent, ...(testUntil ? { test_until: testUntil } : {}) }, enabled: b.enabled !== false, updated_at: now };
    if (old) await update(env, "integrations", `id=eq.${old.id}`, row);
    else await insert(env, "integrations", [{ ...row, country: "" }]);
  }
  clearTrackingCache(ws.id);
  // Direkt nach dem Speichern prüfen, damit niemand raten muss, ob es funktioniert
  let check = null;
  if (body.meta && String(body.meta.id || "").trim()) {
    const c = (await loadTracking(env, ws.id, { fresh: true })).meta;
    check = c?.token ? await checkMeta(env, request, c) : { ok: true, message: "Pixel gespeichert. Der Browser-Pixel läuft. Mit Token kommen die Ereignisse zusätzlich vom Server (genauer)." };
  }
  let checkTt = null;
  if (body.tiktok && String(body.tiktok.id || "").trim()) {
    const c = (await loadTracking(env, ws.id, { fresh: true })).tiktok;
    checkTt = c?.token ? await checkTikTok(env, request, c) : { ok: true, message: "TikTok-Pixel gespeichert. Der Browser-Pixel läuft. Mit Token kommen die Ereignisse zusätzlich vom Server." };
  }
  return json({ ...(await trackingStatus(env, ws)), check, check_tiktok: checkTt });
}

// Testereignis senden: zeigt sofort, ob Meta/TikTok es annehmen (mit Test-Code erscheint es im Events Manager unter „Test-Ereignisse“)
async function testTracking(env, ws, request, body) {
  const p = PROVIDERS.includes(body.provider) ? body.provider : "meta";
  const cfg = await loadTracking(env, ws.id, { fresh: true });
  const c = cfg[p];
  if (!c?.id) return fail(400, p === "meta" ? "Bitte zuerst eine Meta Pixel-ID speichern." : "Bitte zuerst einen TikTok Pixel-Code speichern.");
  if (!c.token) return fail(400, "Für den Server-Test fehlt das Zugriffstoken. Der Browser-Pixel funktioniert auch ohne.");
  const url = new URL(request.url);
  const page = new URL("/", url);
  const eventId = "test-" + crypto.randomUUID();
  const r = p === "meta"
    ? await sendCapiEvent(env, request, page, { eventName: "ViewContent", eventId, meta: c, sourceUrl: page.toString(), customData: { content_name: "RLSD Testereignis" } })
    : await sendTikTokEvent(env, request, page, { event: "ViewContent", eventId, tiktok: c, sourceUrl: page.toString(), properties: { content_name: "RLSD Testereignis" } });
  if (r.status === "sent") {
    return json({ ok: true, message: c.testCode
      ? `Angekommen. Im ${p === "meta" ? "Meta Events Manager" : "TikTok Events Manager"} unter „Test-Ereignisse“ (Code ${c.testCode}) sichtbar.`
      : "Angekommen. Tipp: Mit Test-Code erscheint das Ereignis gesondert unter „Test-Ereignisse“ und zählt nicht in die Statistik." });
  }
  return json({ ok: false, message: `Abgelehnt (${r.status.replace("error_", "Fehler ")}).` + (r.detail ? ` Meldung: „${r.detail}“` : "") });
}

async function getWorkspace(env, slug, myRole) {
  const [ws] = await select(env, "workspaces", `select=id,slug,name,plan,logo_url,legal_name,imprint_url,privacy_url,imprint,channels(id,code,name,kind,position),workspace_domains(id,host,status,checked_at)&slug=eq.${encodeURIComponent(slug)}`);
  if (!ws) return fail(404, "Workspace nicht gefunden.");
  ws.channels = (ws.channels || []).sort((a, b) => a.code.localeCompare(b.code));
  const links = await selectAll(
    env,
    "links",
    `select=id,slug,short_code,type,title,artist,cover_url,theme,status,release_date,tags,scan_missing,scan_found,last_scan_at,created_at,updated_at,link_destinations(service,country)&workspace_id=eq.${ws.id}&order=updated_at.desc,id.asc`
  );
  const totals = [];
  for (const part of chunks(links.map((l) => l.id), 200)) totals.push(...(await select(env, "link_totals_30d", `select=*&link_id=in.(${part.join(",")})`)));
  const byId = Object.fromEntries(totals.map((t) => [t.link_id, t]));
  // share_cover: Cover über die eigene Adresse, damit die Teilen-Karte es im Browser als Bild speichern kann
  return json({ ...ws, my_role: myRole, links: await Promise.all(links.map(async (l) => ({ ...l, share_cover: await proxied(env, l.cover_url), share_bg: await proxied(env, l.theme?.bg_image), stats: byId[l.id] || { visits: 0, clicks: 0, spotify_clicks: 0 } }))) });
}

async function getLink(env, id, myRole) {
  const [link] = await select(
    env,
    "links",
    `select=*,workspaces(id,slug,name,workspace_domains(host,status),channels(id,code,name,kind)),link_destinations(id,service,label,url,country,position,source),link_shows(id,starts_on,title,venue,ticket_url,action_text,visible),link_blocks(id,position,kind,data,visible)&id=eq.${id}`
  );
  if (!link) return fail(404, "Link nicht gefunden.");
  link.link_destinations.sort((a, b) => (a.position ?? 999) - (b.position ?? 999));
  link.link_shows = (link.link_shows || []).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  link.link_blocks = (link.link_blocks || []).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  // Klicks je Block (30 Tage); bei Icon-Leisten zusätzlich je Icon
  const blockClicks = link.type === "bio" && link.link_blocks.length
    ? await rpc(env, "rlsd_block_clicks", { p_link: id, p_since: new Date(Date.now() - 30 * 864e5).toISOString() }).catch(() => [])
    : [];
  for (const b of link.link_blocks) {
    const rows = (blockClicks || []).filter((r) => r.block_id === b.id);
    b.clicks = rows.reduce((n, r) => n + Number(r.clicks || 0), 0);
    if (b.kind === "socials" || (b.kind === "release" && b.data?.auto)) b.item_clicks = (b.kind === "socials" ? b.data.items || [] : Array.from({ length: b.data.count || 6 })).map((_, i) => Number(rows.find((r) => r.item === i)?.clicks || 0));
  }
  if (link.workspaces?.channels) link.workspaces.channels.sort((a, b) => a.code.localeCompare(b.code));
  const [totals] = await select(env, "link_totals_30d", `select=*&link_id=eq.${id}`);
  const byService = await select(env, "link_clicks_by_service_30d", `select=service,clicks&link_id=eq.${id}&order=clicks.desc`);
  const byChannel = await select(env, "link_channels_30d", `select=channel_code,visits,clicks&link_id=eq.${id}`).catch(() => []);
  // Ausführliche Auswertung (Besucher, Quellen, Länder …); fehlt die Datenbankfunktion, bleibt es bei den Summen
  const br = await rpc(env, "rlsd_breakdown", { p_links: [id], p_since: new Date(Date.now() - 30 * 864e5).toISOString() }).catch(() => null);
  const detail = br ? shapeBreakdown(br, link.workspaces?.channels || []) : null;
  return json({ ...link, share_cover: await proxied(env, link.cover_url), share_bg: await proxied(env, link.theme?.bg_image), my_role: myRole, stats: { ...(totals || { visits: 0, clicks: 0, spotify_clicks: 0 }), byService, byChannel, detail } });
}

// 2026-02-30 sieht wie ein Datum aus, die Datenbank lehnt es aber ab – dann wären beim Speichern Daten verloren
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !Number.isNaN(Date.parse(v)) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;

function validateLink(body) {
  const errors = [];
  const slug = slugify(body.slug);
  if (!SLUG.test(slug)) errors.push(["slug", "Bitte eine Link-Adresse vergeben (Kleinbuchstaben, Zahlen, Bindestriche)."]);
  else if (slug === "impressum" || slug === "datenschutz") errors.push(["slug", `„${slug}“ ist für die Rechtstexte reserviert.`]);
  else if (RESERVED_LINK_SLUGS.has(slug)) errors.push(["slug", `„${slug}“ ist reserviert.`]);

  if (!TYPES.includes(body.type)) errors.push(["type", "Unbekannter Link-Typ."]);
  if (!STATUSES.includes(body.status)) errors.push(["status", "Unbekannter Status."]);
  if (body.type === "prerelease" && !isDay(body.release_date))
    errors.push(["release_date", "Für einen Pre-Release bitte das Release-Datum angeben."]);
  if (body.cover_url && !/^https:\/\//.test(body.cover_url)) errors.push(["cover_url", "Cover-URL muss mit https:// beginnen."]);
  const accent = /^#[0-9a-fA-F]{6}$/.test(body.theme?.accent || "") ? body.theme.accent : null;
  const style = ["cards", "brand", "minimal", "outline"].includes(body.theme?.style) ? body.theme.style : "minimal";
  const scheme = ["light", "dark", "glass"].includes(body.theme?.scheme) ? body.theme.scheme : "glass";
  const bgImage = /^https:\/\/\S+$/.test(body.theme?.bg_image || "") ? clean(body.theme.bg_image, 500) : null;
  const bgDim = [0, 1, 2].includes(Number(body.theme?.bg_dim)) ? Number(body.theme.bg_dim) : 1;
  const bgSrc = ["cover", "image"].includes(body.theme?.bg_src) ? body.theme.bg_src : "default";
  const bgBlur = [0, 1, 2].includes(Number(body.theme?.bg_blur)) ? Number(body.theme.bg_blur) : 0;
  const bgFade = body.theme?.bg_fade ? 1 : 0;
  if (body.fallback_url && !/^https:\/\/\S+$/.test(body.fallback_url)) errors.push(["fallback_url", "Fallback-URL muss mit https:// beginnen."]);
  if (body.og_image && !/^https:\/\/\S+$/.test(body.og_image)) errors.push(["og_image", "Social-Bild muss mit https:// beginnen."]);
  const tags = [...new Set((Array.isArray(body.tags) ? body.tags : String(body.tags || "").split(","))
    .map((t) => String(t).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20);

  const destinations = [];
  (Array.isArray(body.destinations) ? body.destinations : []).forEach((d, i) => {
    const urlOk = /^https:\/\/[^\s]+$/.test(d.url || "");
    if (!d.url) return; // leere Zeilen ignorieren
    if (!urlOk) errors.push([`dest-${i}`, `Zeile ${i + 1}: Die URL muss mit https:// beginnen.`]);
    if (!/^[a-z_]{2,30}$/.test(d.service || "")) errors.push([`dest-${i}`, `Zeile ${i + 1}: Dienst fehlt.`]);
    if (d.service === "custom" && !clean(d.label)) errors.push([`dest-${i}`, `Zeile ${i + 1}: Bitte eine Beschriftung für den eigenen Button angeben.`]);
    const country = d.country ? String(d.country).toUpperCase() : null;
    if (country && !/^[A-Z]{2}$/.test(country)) errors.push([`dest-${i}`, `Zeile ${i + 1}: Land als Kürzel, z. B. AT.`]);
    destinations.push({
      service: d.service,
      label: clean(d.label, 60),
      url: String(d.url).trim(),
      country,
      position: (i + 1) * 10,
      source: ["manual", "scan", "import"].includes(d.source) ? d.source : "manual",
    });
  });
  const seen = new Set();
  for (const d of destinations) {
    if (d.service === "custom") continue;
    const k = `${d.service}|${d.country || ""}`;
    if (seen.has(k)) errors.push(["destinations", `${SERVICES[d.service]?.label || d.service} ist doppelt eingetragen${d.country ? " für " + d.country : ""}.`]);
    seen.add(k);
  }

  const shows = [];
  (Array.isArray(body.shows) ? body.shows : []).forEach((sh, i) => {
    if (!sh || (!sh.title && !sh.starts_on && !sh.ticket_url)) return;
    if (!isDay(sh.starts_on)) errors.push([`show-${i}`, `Show ${i + 1}: Bitte ein Datum angeben.`]);
    if (!clean(sh.title)) errors.push([`show-${i}`, `Show ${i + 1}: Bitte Stadt oder Titel angeben.`]);
    if (sh.ticket_url && !/^https:\/\/\S+$/.test(sh.ticket_url)) errors.push([`show-${i}`, `Show ${i + 1}: Ticket-URL muss mit https:// beginnen.`]);
    shows.push({
      starts_on: sh.starts_on,
      title: clean(sh.title, 120),
      venue: clean(sh.venue, 200),
      ticket_url: clean(sh.ticket_url, 500),
      action_text: clean(sh.action_text, 30),
      visible: sh.visible !== false,
    });
  });

  const link = {
    slug,
    type: body.type,
    status: body.status,
    title: clean(body.title, 200),
    artist: clean(body.artist, 200),
    cover_url: clean(body.cover_url, 500),
    release_date: isDay(body.release_date) ? body.release_date : null,
    upc: clean(body.upc, 20),
    isrc: clean(body.isrc, 20),
    theme: { ...(accent ? { accent } : {}), style, scheme, ...(bgSrc !== "default" ? { bg_src: bgSrc, bg_dim: bgDim, bg_blur: bgBlur, bg_fade: bgFade } : {}), ...(bgImage ? { bg_image: bgImage } : {}) },
    tags,
    fallback_url: clean(body.fallback_url, 500),
    og_title: clean(body.og_title, 120),
    og_description: clean(body.og_description, 300),
    og_image: clean(body.og_image, 500),
    settings: {
      redirect_returning: !!body.settings?.redirect_returning,
      show_releases: !!body.settings?.show_releases,
      hide_network: !!body.settings?.hide_network,
      description: clean(body.settings?.description, 300),
    },
  };
  return { errors, link, destinations, shows };
}

async function saveLink(env, id, body, access) {
  const { errors, link, destinations, shows } = validateLink(body || {});
  // Bio-Blöcke nur ersetzen, wenn der Editor sie mitschickt
  const blockCheck = Array.isArray(body?.blocks) ? sanitizeBlocks(body.blocks) : null;
  if (blockCheck) errors.push(...blockCheck.errors);
  if (errors.length) return json({ error: errors[0][1], field: errors[0][0], errors }, 400);

  // Nur das erstmalige Veröffentlichen prüfen: bereits veröffentlichte Links bleiben bearbeitbar
  if (link.status === "published" && !access.op) {
    const [cur] = id ? await select(env, "links", `select=status,workspace_id&id=eq.${id}&limit=1`) : [];
    const wsId = id ? cur?.workspace_id : body.workspace_id;
    if (cur?.status !== "published" && UUID.test(wsId || "") && !(await hasImprint(env, wsId))) return fail(400, NEEDS_IMPRINT, "status");
  }

  let saved;
  if (id) {
    // Mit Spotify-Countdown-Link wird ab dem Release-Tag der Album-Link nachgezogen
    const again = link.release_date && destinations.some((d) => d.service === "spotify" && isSpotifyPrerelease(d.url))
      ? { rescan_at: nextRescan({ release_date: link.release_date }, 0) } : {};
    [saved] = await update(env, "links", `id=eq.${id}`, { ...link, ...again });
    if (!saved) return fail(404, "Link nicht gefunden.");
    await remove(env, "link_destinations", `link_id=eq.${id}`);
    await remove(env, "link_shows", `link_id=eq.${id}`);
  } else {
    if (!UUID.test(body.workspace_id || "")) return fail(400, "Workspace fehlt.", "workspace_id");
    // Neue Releases werden per Zeitplan nachgescannt (Worker), bis alle Dienste gefunden sind
    const rescan_at = ["release", "prerelease"].includes(link.type) ? nextRescan({ release_date: link.release_date }, 0) : null;
    [saved] = await insertReturning(env, "links", [{ ...link, workspace_id: body.workspace_id, rescan_at }]);
  }
  if (destinations.length) {
    await insert(env, "link_destinations", destinations.map((d) => ({ ...d, link_id: saved.id })));
  }
  if (shows.length) {
    await insert(env, "link_shows", shows.map((sh) => ({ ...sh, link_id: saved.id })));
  }
  if (blockCheck) {
    if (blockCheck.blocks.length) {
      const foreign = await select(env, "link_blocks", `select=id&id=in.(${blockCheck.blocks.map((b) => b.id).join(",")})&link_id=neq.${saved.id}`);
      const used = new Set(foreign.map((r) => r.id));
      for (const b of blockCheck.blocks) if (used.has(b.id)) b.id = crypto.randomUUID();
    }
    await remove(env, "link_blocks", `link_id=eq.${saved.id}`);
    if (blockCheck.blocks.length && link.type === "bio") await insert(env, "link_blocks", blockCheck.blocks.map((b) => ({ ...b, link_id: saved.id })));
  }
  return json(saved, id ? 200 : 201);
}

async function isWorkspaceSlug(env, value) {
  const [ws] = await select(env, "workspaces", `select=id&slug=eq.${value}&limit=1`);
  const [alias] = await select(env, "workspace_slug_aliases", `select=workspace_id&slug=eq.${value}&limit=1`);
  return !!(ws || alias);
}

async function isShortCode(env, value) {
  if (!SHORT.test(value)) return false;
  const [link] = await select(env, "links", `select=id&short_code=eq.${value}&limit=1`);
  const [alias] = await select(env, "link_short_aliases", `select=link_id&code=eq.${value}&limit=1`);
  return !!(link || alias);
}

// Kurzcode eines Links ändern. Der alte Code bleibt als Alias gültig, damit gedruckte QR-Codes weiter funktionieren.
async function setShortCode(env, id, body) {
  const v = validateShortCode(body.short_code);
  if (v.error) return fail(400, v.error, "short_code");
  const [cur] = await select(env, "links", `select=short_code&id=eq.${id}`);
  if (!cur) return fail(404, "Link nicht gefunden.");
  if (cur.short_code === v.code) return json({ short_code: v.code });
  const [al] = await select(env, "link_short_aliases", `select=link_id&code=eq.${encodeURIComponent(v.code)}`);
  if (al && al.link_id !== id) return fail(409, "Dieser Kurzcode ist schon vergeben.", "short_code");
  const [taken] = await select(env, "links", `select=id&short_code=eq.${encodeURIComponent(v.code)}`);
  if (taken) return fail(409, "Dieser Kurzcode ist schon vergeben.", "short_code");
  if (await isWorkspaceSlug(env, v.code)) return fail(409, "Dieser Kurzcode ist schon vergeben.", "short_code");
  if (al) await remove(env, "link_short_aliases", `code=eq.${encodeURIComponent(v.code)}`);
  await update(env, "links", `id=eq.${id}`, { short_code: v.code });
  await insert(env, "link_short_aliases", [{ code: cur.short_code, link_id: id }]).catch(() => {});
  return json({ short_code: v.code });
}

// Nutzerverwaltung über alle Workspaces – nur für Betreiber
async function usersRoute(env, access, rest, method, request) {
  if (rest.length === 0 && method === "GET") return json(await listAllUsers(env));

  if (rest.length === 0 && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const email = normEmail(body.email);
    if (!validEmail(email)) return fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.", "email");
    if (isOperatorEmail(env, email)) return fail(400, "Betreiber-Adressen werden in den Secrets verwaltet.", "email");
    const [dup] = await select(env, "app_users", `select=id&email=eq.${encodeURIComponent(email)}&limit=1`);
    if (dup) return fail(409, "Diese E-Mail-Adresse hat schon ein Konto.", "email");
    const user = await createUser(env, email, clean(body.name, 120), body.is_operator === true);
    if (body.workspace && ROLES.includes(body.role)) {
      const ws = await wsBySlug(env, String(body.workspace));
      if (!ws) return fail(404, "Workspace nicht gefunden.", "workspace");
      await addMember(env, ws.id, email, body.role);
    }
    let mailed = false;
    if (body.invite) { try { mailed = (await sendLoginCode(env, email)).ok === true; } catch (e) { console.error("Einladungsmail", e && e.message); } }
    return json({ ok: true, id: user.id, mailed }, 201);
  }

  if ((rest.length === 1 || (rest.length === 2 && rest[1] === "code")) && UUID.test(rest[0])) {
    const id = rest[0];
    const [user] = await select(env, "app_users", `select=id,email,name,disabled,is_operator&id=eq.${id}&limit=1`);
    if (!user) return fail(404, "Konto nicht gefunden.");
    const self = !!access.uid && access.uid === id;

    if (method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const patch = {};
      if (body.name !== undefined) patch.name = clean(body.name, 120) || null;
      if (body.disabled !== undefined) {
        if (self && body.disabled) return fail(400, "Du kannst dein eigenes Konto nicht sperren.");
        patch.disabled = !!body.disabled;
      }
      if (body.is_operator !== undefined) {
        if (isOperatorEmail(env, user.email)) return fail(400, "Diese Adresse ist über das Secret OPERATOR_EMAILS immer Betreiber.");
        if (self && !body.is_operator) return fail(400, "Du kannst dir die Betreiber-Rolle nicht selbst entziehen.");
        patch.is_operator = !!body.is_operator;
      }
      if (body.email !== undefined) {
        const email = normEmail(body.email);
        if (!validEmail(email)) return fail(400, "Bitte eine gültige E-Mail-Adresse eingeben.", "email");
        if (email !== user.email) {
          if (isOperatorEmail(env, email) || isOperatorEmail(env, user.email)) return fail(400, "Betreiber-Adressen werden in den Secrets verwaltet.", "email");
          const [dup] = await select(env, "app_users", `select=id&email=eq.${encodeURIComponent(email)}&limit=1`);
          if (dup) return fail(409, "Diese E-Mail-Adresse hat schon ein Konto.", "email");
          const err = await authSetEmail(env, id, email);
          if (err) return fail(502, err, "email");
          patch.email = email;
        }
      }
      if (Object.keys(patch).length) await update(env, "app_users", `id=eq.${id}`, patch);
      return json({ ok: true, ...patch });
    }

    if (rest[1] === "code" && method === "POST") {
      if (user.disabled) return fail(400, "Das Konto ist gesperrt.");
      const code = await generateLoginCode(env, user.email);
      if (!code) return fail(502, "Der Code konnte nicht erzeugt werden.");
      console.log(`Anmelde-Code für ${user.email} von ${access.email || "Betreiber"} erzeugt`);
      return json({ code, email: user.email });
    }

    if (method === "DELETE") {
      if (self) return fail(400, "Du kannst dein eigenes Konto nicht löschen.");
      // Letzter Besitzer eines Workspace: erst jemand anderen ernennen
      const owned = await select(env, "members", `select=workspace_id&user_id=eq.${id}&role=eq.owner`);
      for (const m of owned) if ((await countOwners(env, m.workspace_id)) <= 1) return fail(400, "Das Konto ist der letzte Besitzer eines Workspace. Ernenne dort zuerst jemand anderen.");
      await deleteUserRows(env, id);
      await authDeleteUser(env, id);
      return json({ ok: true });
    }
  }
  return fail(404, "Unbekannte Route.");
}


// ---------- Eigene Domains pro Workspace ----------
async function domainsRoute(env, access, ws, rest, method, request) {
  const [full] = await select(env, "workspaces", `select=id,plan&id=eq.${ws.id}`);
  const list = () => select(env, "workspace_domains", `select=id,host,status,checked_at&workspace_id=eq.${ws.id}&order=created_at.asc`);

  if (rest.length === 0 && method === "GET") return json(await list());

  if (rest.length === 0 && method === "POST") {
    if (!DOMAIN_PLANS.has(full?.plan) && !access.op) return fail(403, "Eigene Domains sind im Paket Label Pro enthalten.");
    const body = await request.json().catch(() => ({}));
    const v = validateCustomHost(env, body.host);
    if (v.error) return fail(400, v.error, "host");
    const mine = await list();
    if (mine.length >= MAX_DOMAINS) return fail(400, `Pro Workspace sind höchstens ${MAX_DOMAINS} Domains möglich.`, "host");
    // Eine noch nicht eingerichtete Domain blockiert niemanden länger als einen Tag
    const [existing] = await select(env, "workspace_domains", `select=id,status,created_at&host=eq.${encodeURIComponent(v.host)}`);
    if (existing) {
      const stale = existing.status === "pending" && Date.now() - new Date(existing.created_at).getTime() > 24 * 3600 * 1000;
      if (!stale) return fail(409, "Diese Domain ist schon vergeben.", "host");
      await remove(env, "workspace_domains", `id=eq.${existing.id}`);
    }
    const [row] = await insertReturning(env, "workspace_domains", [{ workspace_id: ws.id, host: v.host }]);
    let pages = null;
    if (pagesEnabled(env)) {
      const r = await pagesAddDomain(env, v.host).catch((e) => ({ ok: false, errors: [{ message: String(e.message || e) }] }));
      pages = r.ok ? "added" : "error";
      if (!r.ok) console.error("Pages-Domain", v.host, JSON.stringify(r.errors));
    }
    return json({ ...row, pages, target: cnameTarget(env) }, 201);
  }

  const id = rest[0];
  if (!UUID.test(id || "")) return fail(404, "Domain nicht gefunden.");
  const [dom] = await select(env, "workspace_domains", `select=id,host,status&id=eq.${id}&workspace_id=eq.${ws.id}`);
  if (!dom) return fail(404, "Domain nicht gefunden.");

  if (rest.length === 1 && method === "DELETE") {
    await remove(env, "workspace_domains", `id=eq.${id}`);
    if (pagesEnabled(env)) await pagesRemoveDomain(env, dom.host).catch(() => {});
    clearHostCache();
    return json({ ok: true });
  }

  if (rest[1] === "check" && method === "POST") {
    let dns;
    try {
      dns = await checkDns(env, dom.host);
    } catch (e) {
      return fail(502, "DNS konnte gerade nicht geprüft werden. Bitte gleich nochmal versuchen.");
    }
    if (!dns.ok) {
      await update(env, "workspace_domains", `id=eq.${id}`, { status: "pending", checked_at: new Date().toISOString() });
      return json({ status: "pending", message: `Noch kein passender DNS-Eintrag gefunden. Bitte einen CNAME von ${dom.host} auf ${cnameTarget(env)} anlegen – das kann bis zu einer Stunde dauern.`, found: dns.found || [] });
    }
    let status = "dns_ok";
    let message = "DNS stimmt.";
    if (pagesEnabled(env)) {
      const r = await pagesGetDomain(env, dom.host).catch(() => null);
      if (r?.ok && r.result?.status === "active") {
        status = "active";
        message = "Die Domain ist aktiv.";
      } else {
        message = "DNS stimmt. Cloudflare stellt gerade das Zertifikat aus – in ein paar Minuten nochmal prüfen.";
      }
    } else {
      message = "DNS stimmt. Der Betreiber schaltet die Domain jetzt frei.";
    }
    await update(env, "workspace_domains", `id=eq.${id}`, {
      status, checked_at: new Date().toISOString(), ...(status === "active" ? { activated_at: new Date().toISOString() } : {}),
    });
    clearHostCache();
    return json({ status, message });
  }

  // Manuelle Freischaltung durch den Betreiber (wenn die Domain im Cloudflare-Dashboard hinzugefügt wurde)
  if (rest[1] === "activate" && method === "POST") {
    if (!access.op) return fail(403, "Dafür fehlt dir die Berechtigung.");
    if (dom.status === "pending") return fail(400, "Bitte zuerst den DNS-Eintrag prüfen.");
    await update(env, "workspace_domains", `id=eq.${id}`, { status: "active", activated_at: new Date().toISOString() });
    clearHostCache();
    return json({ status: "active", message: "Die Domain ist aktiv." });
  }

  return fail(404, "Unbekannte Route.");
}
