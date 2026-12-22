// Eigene Domains pro Workspace und Kurzcodes.
// Eine Domain gehört genau einem Workspace. Aktiv wird sie erst, wenn der DNS-Eintrag stimmt (und, falls
// die Cloudflare-API-Secrets gesetzt sind, Cloudflare das Zertifikat ausgestellt hat).
import { select } from "./supabase.js";

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
export const SHORT = /^[a-z0-9][a-z0-9-]{1,39}$/;
// Kurzcodes, die mit Adressen des Tools kollidieren würden
export const SHORT_RESERVED = new Set(["admin", "api", "go", "img", "assets", "impressum", "datenschutz", "s"]);

// "https://Link.Label.de/abc" → "link.label.de"; ungültig → null
export function normalizeHost(input) {
  let h = String(input || "").trim().toLowerCase();
  h = h.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.$/, "");
  if (!HOST.test(h) || h.length > 253) return null;
  return h;
}

export function mainHost(env) {
  try {
    return env.PUBLIC_BASE_URL ? new URL(env.PUBLIC_BASE_URL).host.toLowerCase() : "";
  } catch {
    return "";
  }
}

// Hosts, die nie als Kundendomain eingetragen werden dürfen
export function isReservedHost(env, host) {
  if (host === mainHost(env)) return true;
  // Die eigene Kurzdomain samt Subdomains (www.rlsd.me …) gehört dem Betreiber
  const own = String(env.SHORT_HOST || "").toLowerCase();
  if (own && (host === own || host.endsWith("." + own))) return true;
  if (/(^|\.)(pages\.dev|workers\.dev|localhost|local|internal|test|example)$/.test(host)) return true;
  if (/^\d+(\.\d+){3}$/.test(host)) return true;
  return false;
}

// Kundendomain: mindestens drei Teile (link.meinlabel.de). Reine Hauptdomains brauchen A-Einträge – das bieten wir nicht an.
export function validateCustomHost(env, input) {
  const host = normalizeHost(input);
  if (!host) return { error: "Bitte eine Domain wie link.deinlabel.de eingeben." };
  if (isReservedHost(env, host)) return { error: "Diese Domain kann nicht verwendet werden." };
  if (host.split(".").length < 3) return { error: "Bitte eine Subdomain verwenden, z. B. link.deinlabel.de (nicht die Hauptdomain)." };
  return { host };
}

export function cnameTarget(env) {
  return (env.CNAME_TARGET || mainHost(env) || "rlsd.pages.dev").toLowerCase();
}

// ---------- Host → Workspace (nur für Hosts, die nicht die Haupt-Adresse sind) ----------
const cache = new Map(); // host → { ws, exp }
const TTL = 60_000;

export function isOwnHost(env, host) {
  host = (host || "").toLowerCase();
  if (!host || host === mainHost(env) || host === (env.SHORT_HOST || "").toLowerCase()) return true;
  return /(^|\.)(pages\.dev|workers\.dev)$/.test(host) || host === "localhost" || host.startsWith("localhost:") || /^\d+(\.\d+){3}(:\d+)?$/.test(host);
}

export async function workspaceForHost(env, host) {
  host = (host || "").toLowerCase().replace(/:\d+$/, "");
  if (isOwnHost(env, host)) return null;
  const hit = cache.get(host);
  if (hit && hit.exp > Date.now()) return hit.ws;
  const rows = await select(
    env, "workspace_domains",
    `select=host,workspaces!inner(id,slug,name,legal_name,imprint)&host=eq.${encodeURIComponent(host)}&status=eq.active&limit=1`
  );
  const ws = rows[0]?.workspaces || null;
  cache.set(host, { ws, exp: Date.now() + TTL });
  return ws;
}
export const clearHostCache = () => cache.clear();

// Basis-Adresse für kopierte Links eines Workspace: aktive eigene Domain, sonst die Haupt-Adresse
export function workspaceBase(env, domains, fallback) {
  const d = (domains || []).find((x) => x.status === "active");
  return d ? "https://" + d.host : fallback;
}

// ---------- DNS-Prüfung per DNS-over-HTTPS (kostenlos, ohne Schlüssel) ----------
async function doh(name, type) {
  const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { accept: "application/dns-json" },
  });
  if (!res.ok) throw new Error("DNS-Abfrage fehlgeschlagen: " + res.status);
  const j = await res.json();
  return (j.Answer || []).map((a) => ({ type: a.type, data: String(a.data || "").toLowerCase().replace(/\.$/, "") }));
}

// true, wenn host per CNAME auf das Ziel zeigt – oder (z. B. bei Cloudflare-Proxy) auf dieselben IP-Adressen auflöst
export async function checkDns(env, host) {
  const target = cnameTarget(env);
  const cn = await doh(host, "CNAME");
  if (cn.some((a) => a.type === 5 && a.data === target)) return { ok: true, via: "cname" };
  const [mine, theirs] = await Promise.all([doh(host, "A"), doh(target, "A")]);
  const ips = new Set(theirs.filter((a) => a.type === 1).map((a) => a.data));
  if (mine.some((a) => a.type === 1 && ips.has(a.data))) return { ok: true, via: "ip" };
  return { ok: false, found: cn.filter((a) => a.type === 5).map((a) => a.data) };
}

// ---------- Cloudflare Pages: Domain automatisch anlegen (optional, nur mit Secrets) ----------
export const pagesEnabled = (env) => !!(env.CF_API_TOKEN && env.CF_ACCOUNT_ID);

async function cf(env, method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/pages/projects/${env.CF_PAGES_PROJECT || "rlsd"}/domains${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok && j.success !== false, status: res.status, result: j.result, errors: j.errors || [] };
}
export const pagesAddDomain = (env, host) => cf(env, "POST", "", { name: host });
export const pagesGetDomain = (env, host) => cf(env, "GET", `/${encodeURIComponent(host)}`);
export const pagesRemoveDomain = (env, host) => cf(env, "DELETE", `/${encodeURIComponent(host)}`);

// ---------- Kurzcodes ----------
export function validateShortCode(raw) {
  const code = String(raw || "").trim().toLowerCase();
  if (!SHORT.test(code)) return { error: "Kurzcode: 2–40 Zeichen, Kleinbuchstaben, Ziffern und Bindestriche." };
  if (SHORT_RESERVED.has(code)) return { error: `„${code}“ ist reserviert.` };
  return { code };
}
