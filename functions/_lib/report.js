// Artist-Report: eine öffentliche Seite „Das hat Klicks gebracht“ je Artist, erreichbar nur über einen geheimen Link.
// Zeigt ausschließlich Summen: keine Fans, keine Besucher-Codes, keine Herkunfts-Websites.
import { select, rpc } from "./supabase.js";
import { SOURCES } from "./tracking.js";
import { SERVICES } from "./services.js";
import { esc } from "./render.js";

export const TOKEN = /^[a-z0-9]{24}$/;
export const PERIODS = [7, 30, 90];

export function newToken() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => abc[b % abc.length]).join("");
}

// „Treegarten x Kazhooæl“ zählt für beide. An „&“ wird nicht getrennt (Bandnamen).
export const artistNames = (s) => String(s || "").split(/\s*,\s*|\s+(?:x|×|feat\.?|ft\.?)\s+/i).map((n) => n.trim()).filter(Boolean);
export const matchesArtist = (linkArtist, artist) => {
  const want = artist.toLowerCase();
  return String(linkArtist || "").trim().toLowerCase() === want || artistNames(linkArtist).some((n) => n.toLowerCase() === want);
};

export async function workspaceLinks(env, wsId) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const rows = await select(env, "links", `select=id,slug,title,artist&workspace_id=eq.${wsId}&order=id.asc&limit=1000&offset=${offset}`);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export function artistList(links) {
  const found = new Map();
  for (const l of links) for (const n of new Set(artistNames(l.artist).map((x) => x.toLowerCase()))) {
    const e = found.get(n) || { name: artistNames(l.artist).find((x) => x.toLowerCase() === n), links: 0 };
    e.links++;
    found.set(n, e);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
}

const num = (x) => Number(x) || 0;
const OTHER_CLICKS = { custom: "Buttons", show: "Tickets", block: "Profilseite" };
const DEVICES = { mobile: "Handy", desktop: "Computer", tablet: "Tablet" };

// Zeilen gleichen Namens zusammenfassen und nach Klicks (dann Besuchen) sortieren
function group(rows, name) {
  const m = new Map();
  for (const r of rows || []) {
    const n = name(r);
    if (!n) continue;
    const e = m.get(n) || { name: n, visits: 0, clicks: 0 };
    e.visits += num(r.visits);
    e.clicks += num(r.clicks);
    m.set(n, e);
  }
  return [...m.values()].sort((a, b) => b.clicks - a.clicks || b.visits - a.visits);
}

function countryName(code) {
  try { return code ? new Intl.DisplayNames(["de"], { type: "region" }).of(code) : "Unbekannt"; } catch { return code; }
}

export async function loadReport(env, token, days) {
  const [row] = await select(env, "report_links", `select=artist,workspaces(id,name)&token=eq.${token}&limit=1`);
  if (!row?.workspaces) return null;
  const ws = row.workspaces, artist = row.artist || "";
  const all = await workspaceLinks(env, ws.id);
  const links = artist ? all.filter((l) => matchesArtist(l.artist, artist)) : all;
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(day.format(new Date(Date.now() - i * 864e5)));
  const br = links.length
    ? await rpc(env, "rlsd_breakdown", { p_links: links.map((l) => l.id), p_since: new Date(dayList[0] + "T00:00:00+01:00").toISOString() })
    : {};
  const channels = await select(env, "channels", `select=code,name&workspace_id=eq.${ws.id}`).catch(() => []);
  const chName = Object.fromEntries(channels.map((c) => [c.code, c.name]));
  const byId = new Map(links.map((l) => [l.id, l]));
  const perDay = Object.fromEntries((br.daily || []).map((d) => [d.day, num(d.clicks)]));
  return {
    workspace: ws.name,
    artist: artist || ws.name,
    days,
    from: dayList[0],
    to: dayList[dayList.length - 1],
    visits: num(br.totals?.visits),
    clicks: num(br.totals?.clicks),
    daily: dayList.map((d) => ({ day: d, clicks: perDay[d] || 0 })),
    sources: group(br.sources, (r) => (r.channel_code ? chName[r.channel_code] || "Kanal " + r.channel_code : SOURCES[r.source] || r.source || "Direkt")),
    campaigns: group(br.campaigns, (r) => r.utm_campaign),
    links: group(br.links, (r) => { const l = byId.get(r.link_id); return l && (l.title || l.slug); }),
    services: group(br.services, (r) => SERVICES[r.service]?.label || OTHER_CLICKS[r.service] || r.service),
    countries: group(br.countries, (r) => countryName(r.country)),
    devices: group(br.devices, (r) => DEVICES[r.device] || "Unbekannt"),
  };
}

const fmt = (n) => new Intl.NumberFormat("de-DE").format(n);
const date = (d) => d.split("-").reverse().join(".");
const pct = (a, b) => (b ? Math.round((a / b) * 100) + " %" : "0 %");

function table(title, rows, key, limit = 8) {
  const list = rows.filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, limit);
  if (!list.length) return "";
  const max = list[0][key];
  return `<section><h2>${esc(title)}</h2><ul class="bars">${list
    .map((r) => `<li><span>${esc(r.name)}</span><b>${fmt(r[key])}</b><i style="width:${Math.max(2, Math.round((r[key] / max) * 100))}%"></i></li>`)
    .join("")}</ul></section>`;
}

// Der eine Satz, den der Artist zuerst lesen soll
export function headline(r) {
  if (!r.visits && !r.clicks) return "In diesem Zeitraum gab es noch keine Aufrufe.";
  if (!r.clicks) return `${fmt(r.visits)} ${r.visits === 1 ? "Aufruf" : "Aufrufe"}, aber noch keine Klicks zu den Musikdiensten.`;
  const top = r.sources.find((s) => s.clicks > 0);
  if (!top) return `${fmt(r.clicks)} ${r.clicks === 1 ? "Klick" : "Klicks"} in diesem Zeitraum.`;
  if (top.name === "Direkt") {
    const next = r.sources.find((s) => s.clicks > 0 && s.name !== "Direkt");
    return next ? `Am meisten brachte neben Direktaufrufen: ${next.name} (${pct(next.clicks, r.clicks)} der Klicks).` : "Die Klicks kamen bisher über Direktaufrufe.";
  }
  return `Am meisten Klicks brachte ${top.name}: ${pct(top.clicks, r.clicks)}.`;
}

const page = (title, body) => `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(title)}</title><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;background:#fafafa;color:#0a0a0a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
main{max-width:720px;margin:0 auto;padding:32px 20px}
.kicker,.muted{color:#6b6b6b;font-size:.85rem}
h1{font-size:2rem;line-height:1.15;overflow-wrap:anywhere}
.lead{font-size:1.15rem;margin:20px 0;padding:16px 18px;border:1px solid #0a0a0a;border-radius:12px;background:#fff}
h2{font-size:1rem;margin-bottom:12px}
section{background:#fff;border:1px solid #e6e6e6;border-radius:12px;padding:18px;margin-top:14px;break-inside:avoid}
nav{display:flex;gap:6px;margin-top:14px}
nav a{padding:5px 12px;border:1px solid #e6e6e6;border-radius:99px;color:inherit;text-decoration:none;font-size:.85rem;background:#fff}
nav a.on{background:#0a0a0a;border-color:#0a0a0a;color:#fff}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.tiles div{background:#fff;border:1px solid #e6e6e6;border-radius:12px;padding:12px 14px}
.tiles b{display:block;font-size:1.5rem}
.tiles span{color:#6b6b6b;font-size:.8rem}
.days{display:flex;align-items:flex-end;gap:2px;height:90px}
.days i{flex:1;background:#0a0a0a;min-height:1px}
.axis{display:flex;justify-content:space-between;margin-top:6px}
.bars{list-style:none}
.bars li{display:grid;grid-template-columns:1fr auto;gap:2px 12px;margin-top:10px}
.bars span{overflow-wrap:anywhere}
.bars i{grid-column:1/-1;height:6px;background:#0a0a0a;border-radius:3px}
footer{margin-top:24px}
footer a{color:inherit}
@media print{nav{display:none}body{background:#fff}main{padding:0}}
</style></head><body><main>${body}</main></body></html>`;

export function renderReport(r, token, brand) {
  const max = Math.max(1, ...r.daily.map((d) => d.clicks));
  return page(`${r.artist} – Report`, `
<p class="kicker">${r.artist === r.workspace ? "Report" : "Report von " + esc(r.workspace)} · ${date(r.from)} bis ${date(r.to)}</p>
<h1>${esc(r.artist)}</h1>
<nav aria-label="Zeitraum">${PERIODS.map((d) => `<a href="/report/${token}?t=${d}"${d === r.days ? ' class="on" aria-current="page"' : ""}>${d} Tage</a>`).join("")}</nav>
<p class="lead">${esc(headline(r))}</p>
<div class="tiles"><div><b>${fmt(r.visits)}</b><span>Aufrufe</span></div><div><b>${fmt(r.clicks)}</b><span>Klicks</span></div><div><b>${pct(r.clicks, r.visits)}</b><span>Klickquote</span></div></div>
${table("Das hat Klicks gebracht", r.sources, "clicks")}
${table("Kampagnen", r.campaigns, "clicks")}
${r.clicks ? `<section><h2>Klicks pro Tag</h2><div class="days" role="img" aria-label="Klicks pro Tag, höchster Wert ${max}">${r.daily.map((d) => `<i style="height:${Math.round((d.clicks / max) * 100)}%" title="${date(d.day)}: ${d.clicks}"></i>`).join("")}</div><div class="axis muted"><span>${date(r.from)}</span><span>Bester Tag: ${fmt(max)}</span><span>${date(r.to)}</span></div></section>` : ""}
${table("Releases und Links", r.links, "clicks", 10)}
${table("Wohin die Fans geklickt haben", r.services, "clicks")}
${table("Länder (Aufrufe)", r.countries, "visits", 5)}
${table("Geräte (Aufrufe)", r.devices, "visits")}
<footer class="muted">Nur Summen, keine personenbezogenen Daten. Erstellt mit <a href="/">${esc(brand)}</a> · <a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a></footer>`);
}

export const renderReportMissing = () =>
  page("Report nicht verfügbar", `<h1>Report nicht verfügbar</h1><p class="lead">Dieser Link ist nicht (mehr) gültig. Frag dein Label nach dem aktuellen Link.</p>`);
