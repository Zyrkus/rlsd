// Pre-Save ohne Freigabe der Dienste: Spotify-Countdown-Seite und Apple-Music-Pre-Add laufen beim Dienst selbst,
// RLSD verlinkt nur dorthin. Dazu eine Kalender-Erinnerung (keine Daten, keine Mail).

const parse = (raw) => { try { return new URL(raw); } catch { return null; } };

// Spotify-Countdown-Seite (open.spotify.com/prerelease/…, auch mit /intl-xx/ davor)
export const isSpotifyPrerelease = (raw) => {
  const u = parse(raw);
  return !!u && u.hostname === "open.spotify.com" && /^(\/intl-[a-z-]+)?\/prerelease\//.test(u.pathname);
};

// Beschriftung eines Dienst-Buttons vor dem Release
export function preAction(service, url) {
  if (service === "spotify" && isSpotifyPrerelease(url)) return "Pre-Save";
  const path = parse(url)?.pathname || "";
  if (service === "apple_music" && /\/album\//.test(path)) return "Pre-Add";
  if (/\/artist\//.test(path)) return "Follow";
  return "Open";
}

// Heutiges Datum (JJJJ-MM-TT) in der Zeitzone des Besuchers: der Countdown endet bei ihm um Mitternacht
export function todayIn(timeZone, now = new Date()) {
  const fmt = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  try { return fmt(timeZone || "Europe/Berlin"); } catch { return fmt("Europe/Berlin"); }
}

const compact = (day) => day.replace(/-/g, "");
const nextDay = (day) => new Date(Date.parse(day + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);

export function googleCalendarUrl({ title, day, url }) {
  const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${compact(day)}/${compact(nextDay(day))}`, details: url });
  return "https://calendar.google.com/calendar/render?" + q;
}

// Ganztägiger Termin mit Erinnerung um 9 Uhr (RFC 5545)
export function icsFile({ uid, title, day, url, now = new Date() }) {
  const text = (v) => String(v).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RLSD//Pre-Release//DE", "BEGIN:VEVENT",
    `UID:${uid}@rlsd`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    `DTSTART;VALUE=DATE:${compact(day)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(day))}`,
    `SUMMARY:${text(title)}`,
    `DESCRIPTION:${text(url)}`,
    `URL:${url}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text(title)}`, "TRIGGER:PT9H", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
