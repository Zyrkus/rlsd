// Nachziehen: sucht für Releases, bei denen noch Dienste fehlen, zeitgesteuert nach neuen Links.
// Läuft im Worker (worker/index.js, Cron). Regeln:
//   - ergänzt nur Dienste, die beim Link noch fehlen; vorhandene (auch manuelle) Einträge bleiben unangetastet
//   - Treffer nur per Namensabgleich (fuzzy) werden NICHT automatisch eingetragen, sondern als Vorschlag in scan_found gemerkt
//   - Takt: vor dem Release täglich, am Release-Tag stündlich, danach eine Woche täglich, dann vier Wochen wöchentlich
import { isSpotifyPrerelease, todayIn } from "./presave.js";
import { select, update, insert } from "./supabase.js";
import { scan, detectInput, autoServices } from "./scan.js";
import { scanCache } from "./scan-cache.js";

const HOUR = 3600e3, DAY = 24 * HOUR;

// Wann soll als Nächstes gescannt werden? null = Schluss.
// link: { release_date, created_at }, attempts: bisherige Scans, now: Date
export function nextRescan(link, attempts, now = new Date()) {
  const rel = link.release_date ? new Date(link.release_date + "T00:00:00Z").getTime() - 2 * HOUR : null; // 00:00 Berlin ≈ 22/23 Uhr UTC
  const t = now.getTime();
  const at = (ms) => new Date(ms).toISOString();
  if (rel === null) {
    // ohne Datum: eine Woche täglich, vier Wochen wöchentlich, ab Anlage gerechnet
    const age = t - new Date(link.created_at || t).getTime();
    return age < 7 * DAY ? at(t + DAY) : age < 35 * DAY ? at(t + 7 * DAY) : null;
  }
  if (t < rel - DAY) return at(Math.min(t + DAY, rel));   // vorher täglich, spätestens zum Release-Start
  if (t < rel) return at(rel);                              // letzter Tag: genau zum Start
  if (t < rel + DAY) return at(t + HOUR);                   // Release-Tag stündlich
  if (t < rel + 8 * DAY) return at(t + DAY);                // erste Woche täglich
  if (t < rel + 36 * DAY) return at(t + 7 * DAY);           // danach wöchentlich
  return null;
}

const inputFor = (l) => detectInput(l.upc || l.isrc || (l.artist && l.title ? `${l.artist} - ${l.title}` : ""));

// ids: bestimmte Links sofort scannen (Knopf im Backend), sonst die fälligen (Cron)
export async function runRescan(env, { limit = Number(env.RESCAN_LIMIT) || 2, now = new Date(), ids = null } = {}) {
  const cols = `select=id,workspace_id,type,title,artist,upc,isrc,release_date,created_at,scan_attempts,scan_found,link_destinations(id,service,country,position,url)`;
  const due = await select(
    env, "links",
    ids
      ? `${cols}&id=in.(${ids.join(",")})&type=in.(release,prerelease)&limit=${ids.length}`
      : `${cols}&rescan_at=lte.${encodeURIComponent(now.toISOString())}&status=neq.archived&type=in.(release,prerelease)&order=rescan_at.asc&limit=${limit}`
  );
  const cache = scanCache(env);
  const report = [];
  for (const link of due) {
    const attempts = (link.scan_attempts || 0) + 1;
    const patch = { last_scan_at: now.toISOString(), scan_attempts: attempts };
    try {
      const input = inputFor(link);
      if (input.kind === "unknown") {
        patch.rescan_at = null; // nichts zum Suchen vorhanden
      } else {
        const r = await scan(input, { env, artistHint: link.artist, cache });
        // Spotify-Countdown-Link: ab dem Release-Tag durch den echten Album-Link ersetzen
        const pre = (link.link_destinations || []).find((d) => d.service === "spotify" && !d.country && isSpotifyPrerelease(d.url));
        const released = !!link.release_date && link.release_date <= todayIn("Europe/Berlin", now);
        const have = new Set((link.link_destinations || []).filter((d) => !d.country && !(released && d === pre)).map((d) => d.service));
        const fresh = r.destinations.filter((d) => !have.has(d.service));
        const safe = fresh.filter((d) => !d.fuzzy);
        const guesses = fresh.filter((d) => d.fuzzy);
        const swap = released && pre ? safe.find((d) => d.service === "spotify" && !isSpotifyPrerelease(d.url)) : null;
        if (swap) await update(env, "link_destinations", `id=eq.${pre.id}`, { url: swap.url, source: "scan" });
        const added = safe.filter((d) => d !== swap && !(pre && d.service === "spotify"));
        if (added.length) {
          const pos = Math.max(0, ...(link.link_destinations || []).map((d) => d.position || 0));
          const rows = added.map((d, i) => ({ link_id: link.id, service: d.service, url: d.url, source: "scan", position: pos + (i + 1) * 10 }));
          try {
            await insert(env, "link_destinations", rows);
          } catch (e) {
            if (e?.status !== 409) throw e;
            // Ein Dienst wurde inzwischen von Hand eingetragen: einzeln nachtragen, Doppelte überspringen
            for (const row of rows) await insert(env, "link_destinations", [row]).catch((e2) => { if (e2?.status !== 409) throw e2; });
          }
        }
        const all = new Set([...have, ...safe.map((d) => d.service)]);
        if (pre && !swap) all.delete("spotify"); // weiter suchen, bis der Album-Link da ist
        patch.scan_missing = autoServices(env).filter((s) => !all.has(s));
        const stamp = now.toISOString();
        const kept = (link.scan_found || []).filter((f) => !safe.some((d) => d.service === f.service) && !guesses.some((d) => d.service === f.service));
        patch.scan_found = [...kept, ...safe.map((d) => ({ service: d.service, url: d.url, at: stamp })), ...guesses.map((d) => ({ service: d.service, url: d.url, fuzzy: true, at: stamp }))].slice(-10);
        patch.rescan_at = patch.scan_missing.length ? nextRescan(link, attempts, now) : null;
        report.push({ link: link.id, found: safe.map((d) => d.service), suggestions: guesses.map((d) => d.service), missing: patch.scan_missing });
      }
    } catch (e) {
      console.error("Rescan fehlgeschlagen", link.id, e);
      patch.rescan_at = new Date(now.getTime() + HOUR).toISOString(); // später noch einmal
      report.push({ link: link.id, error: String(e?.message || e) });
    }
    await update(env, "links", `id=eq.${link.id}`, patch);
  }
  return report;
}
