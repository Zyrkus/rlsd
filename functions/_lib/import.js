// Umzug aus einem anderen Smartlink-Tool: Dienste einer alten Link-Seite auslesen und alte Statistiken übernehmen.
import { serviceFromUrl } from "./scan.js";

export const NO_DAY = "1970-01-01";
export const MAX_ROWS = 5000;
const MAX_PAGE = 2_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Nur Ziele, die auf Inhalte zeigen, nicht auf Startseiten oder Profile des Seitenbetreibers
const CONTENT = {
  spotify: /^\/(intl-[a-z-]+\/)?(album|track|playlist|episode|show)\//,
  apple_music: /\/(album|playlist|song)\//,
  deezer: /\/(album|track|playlist)\//,
  tidal: /\/(album|track|playlist)\//,
  youtube: /^\/(watch|playlist|[\w-]{11}$)/,
  youtube_music: /^\/(watch|playlist|browse)/,
};
function contentUrl(raw) {
  const service = serviceFromUrl(raw);
  if (!service) return null;
  const u = new URL(raw);
  const rule = CONTENT[service];
  if (rule ? !rule.test(u.pathname) : u.pathname.length < 2) return null;
  return service;
}

// Alle Dienst-Links aus dem Quelltext: auch aus eingebettetem JSON (\/, \u002F) und aus Weiterleitungs-Parametern
export function destinationsFromHtml(html) {
  const text = String(html || "")
    .replace(/\\u002[fF]/g, "/").replace(/\\u0026/g, "&").replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const found = [];
  const take = (raw) => {
    const url = raw.replace(/[.,;)\]}]+$/, "");
    const service = contentUrl(url);
    if (service && !found.some((d) => d.service === service)) found.push({ service, url, source: "import" });
  };
  for (const [raw] of text.matchAll(/https(?::\/\/|%3A%2F%2F)[^\s"'<>\\`]+/gi)) {
    let url = raw;
    if (/^https%3A/i.test(url)) {
      try { url = decodeURIComponent(url.split("&")[0]); } catch { continue; }
    }
    take(url);
    for (const [, inner] of url.matchAll(/[?&][\w-]+=(https%3A%2F%2F[^&]+)/gi)) {
      try { take(decodeURIComponent(inner)); } catch { /* kaputt kodiert */ }
    }
  }
  return found;
}

export function isPageUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === "https:" && /\.[a-z]{2,}$/i.test(u.hostname) && !u.port && !u.username;
  } catch {
    return false;
  }
}

export async function destinationsFromPage(raw) {
  if (!isPageUrl(raw)) return [];
  try {
    const res = await fetch(String(raw).trim(), { headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok || !/text\/html/i.test(res.headers.get("Content-Type") || "")) return [];
    return destinationsFromHtml((await res.text()).slice(0, MAX_PAGE));
  } catch {
    return [];
  }
}

// Zeilen aus dem Browser prüfen, gleiche Schlüssel summieren und nach vorhandenen Spalten gruppieren
// (ein Upsert darf nur die Spalten überschreiben, die die Datei wirklich enthält).
export function prepareStats(rows, linkIds) {
  const allowed = new Set(linkIds);
  const merged = new Map();
  let skipped = 0;
  const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 2e9 ? v : null);
  for (const r of (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS)) {
    const visits = count(r?.visits), clicks = count(r?.clicks);
    const day = r?.day ? String(r.day) : NO_DAY;
    const service = String(r?.service || "");
    if (!UUID.test(r?.link_id || "") || !allowed.has(r.link_id) || (visits === null && clicks === null) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
        !/^([a-z_]{2,30})?$/.test(service)) { skipped++; continue; }
    const key = `${r.link_id}|${day}|${service}`;
    const cur = merged.get(key) || { link_id: r.link_id, day, service, visits: null, clicks: null };
    if (visits !== null) cur.visits = (cur.visits || 0) + visits;
    if (clicks !== null) cur.clicks = (cur.clicks || 0) + clicks;
    merged.set(key, cur);
  }
  const groups = new Map();
  const imported_at = new Date().toISOString();
  for (const r of merged.values()) {
    const row = { link_id: r.link_id, day: r.day, service: r.service, imported_at };
    if (r.visits !== null) row.visits = r.visits;
    if (r.clicks !== null) row.clicks = r.clicks;
    const shape = Object.keys(row).join();
    if (!groups.has(shape)) groups.set(shape, []);
    groups.get(shape).push(row);
  }
  return { groups: [...groups.values()], saved: merged.size, skipped };
}

// Summen für das Dashboard. Gibt es für einen Link und Dienst Tageswerte, zählen nur diese (sonst doppelt).
export function summarizeStats(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const key = `${r.link_id}|${r.service}`;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(r);
  }
  const links = new Map(), services = new Map(), months = new Map();
  const sum = (list, k) => (list.some((r) => r[k] !== null && r[k] !== undefined) ? list.reduce((n, r) => n + (r[k] || 0), 0) : null);
  for (const list of by.values()) {
    const { link_id, service } = list[0];
    const dated = list.filter((r) => r.day !== NO_DAY);
    const pick = (k) => sum(dated, k) ?? sum(list.filter((r) => r.day === NO_DAY), k);
    const l = links.get(link_id) || { link_id, visits: null, clicks: null, byService: 0 };
    links.set(link_id, l);
    if (service) {
      const clicks = pick("clicks") || 0;
      l.byService += clicks;
      services.set(service, (services.get(service) || 0) + clicks);
      continue;
    }
    l.visits = pick("visits");
    l.clicks = pick("clicks");
    for (const r of dated) {
      const m = String(r.day).slice(0, 7);
      const cur = months.get(m) || { month: m, visits: 0, clicks: 0 };
      cur.visits += r.visits || 0;
      cur.clicks += r.clicks || 0;
      months.set(m, cur);
    }
  }
  const perLink = [...links.values()].map((l) => ({ link_id: l.link_id, visits: l.visits || 0, clicks: l.clicks ?? l.byService }))
    .sort((a, b) => b.clicks - a.clicks || b.visits - a.visits);
  return {
    totals: perLink.reduce((t, l) => ({ visits: t.visits + l.visits, clicks: t.clicks + l.clicks }), { visits: 0, clicks: 0 }),
    links: perLink,
    services: [...services].map(([service, clicks]) => ({ service, clicks })).sort((a, b) => b.clicks - a.clicks),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}
