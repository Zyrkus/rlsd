# RLSD – Smartlink-Tool (Arbeitsname)

Eigenständiges Smartlink-Tool auf Cloudflare Pages mit Supabase als Datenbank.
Kosten: 0 € im Monat. Läuft unter eigener Adresse – zum Testen `rlsd.pages.dev`, später die eigene RLSD-Domain.
Labels und Artists sind Workspaces im Tool. Treegarten ist nur der erste Test-Workspace.

**Was schon funktioniert**

- Hauptseite unter `/`, Admin-Bereich unter `/admin`: Workspaces anlegen, Links anlegen/bearbeiten/archivieren,
  Scanner (ein Feld: Link, UPC oder ISRC einfügen), Live-Vorschau, Statistik der letzten 30 Tage
- 40 Dienste mit Original-Logos (Simple Icons, CC0) und 4 Button-Designs (Karten, Markenfarbe, Minimal, Pille), jeweils hell/dunkel
- Tour-Links mit Tourdaten (Ticket-Klicks pro Show), Bio-Seiten mit Social-Icons und automatischer Release-Liste
- Bio-Baukasten (`supabase/013_bio_bausteine.sql`): Blöcke für Links, Social-Icons, Release-Karten, Text, Überschrift und Bild, Live-Vorschau im Editor, Schnell-Anlage per Links einfügen, Klicks je Block und je Icon (läuft durch dasselbe Pixel-Tracking)
- Artist-Report (`supabase/020_artist_report.sql`): je Artist ein geheimer Link `/report/…` mit „Das hat Klicks gebracht“, nur Summen, abschaltbar (Admin → Dashboard)
- Kanäle mit eigenen Links und QR-Codes, Auswertung pro Kanal; Sammel-Import
- Tags, Suche, Fallback-URL, Social Card (Titel/Text/Bild), wiederkehrende Besucher direkt weiterleiten
- Link-Arten: Release, Pre-Release mit Countdown, Playlist, Bio, Podcast, Tour, eigene Buttons (Tickets, Merch …)
- Landingpages pro Link: `/<workspace>/<songname>`, Kanal-Link `/<workspace>/<songname>/01`
- Reihenfolge der Dienste, länderspezifische Ziele (z. B. eigener Spotify-Link für AT)
- Besuchs- und Klick-Tracking ohne IP-Speicherung, Bots werden ignoriert
- Consent-Banner; Meta Pixel und Conversions API nur nach Zustimmung (aktiv, sobald Pixel-ID gesetzt ist)
- UTM-Parameter, fbclid und ttclid werden bis zum Klick durchgereicht
- Eindeutige Besucher (täglich wechselnder anonymer Code, ohne Cookie), Quellen-Erkennung (Meta Ads, Instagram, TikTok …), Kanal-Kürzel (`/song/ig`)
- Pixel je Workspace unter **Tracking**: Meta Pixel + Conversions API und TikTok Pixel + Events API (nur nach Zustimmung, Browser + Server mit gleicher Ereignis-ID),
  Ampel, Testknopf, Bot- und Rechenzentrums-Filter; Zugriffstokens verschlüsselt (Schlüssel aus `TRACKING_SECRET`, sonst `ADMIN_SESSION_SECRET`)
- Aufräumjob (pg_cron, 03:15 UTC): Besucher-Code, fbclid, Herkunft nach 90 Tagen entfernt (`supabase/011_tracking.sql`)

---

## Setup (ca. 30 Minuten)

### 1. Code auf GitHub (5 Min.)
Privates Repository `rlsd` mit diesem Ordner.

### 2. Supabase (10 Min.)
1. supabase.com → **New project** `rlsd` → Region **Central EU (Frankfurt)**, sicheres DB-Passwort speichern.
2. **SQL Editor** → nacheinander ausführen: `supabase/001_init.sql`, `supabase/003_features.sql`, `supabase/005_rechtliches.sql`
   (bei älteren Installationen vorher `002_admin.sql`).
3. Optional zum Testen: `supabase/004_testdaten_treegarten.sql` – legt den Test-Workspace „Treegarten“ mit
   12 Kanälen und einer Bio-Seite an. Ohne diese Datei startet das Tool leer.
4. **Project Settings → API**: `Project URL` und den **service_role** Key kopieren (geheim halten!).

### 3. Cloudflare Pages (10 Min.)
1. dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** → Repo `rlsd` wählen,
   Projektname `rlsd` → Adresse `https://rlsd.pages.dev`.
2. Build-Einstellungen: Framework **None**, Build command **leer**, Output directory **public**.
3. **Save and Deploy**.
4. Projekt → **Settings → Variables and Secrets** → als **Secret** anlegen:
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_SERVICE_KEY` = service_role Key
   - `ADMIN_PASSWORD` = langes, eigenes Passwort für den Admin-Bereich (mind. 16 Zeichen, nur im Passwortmanager)
   - optional `ADMIN_SESSION_SECRET`, `TIDAL_CLIENT_ID`, `TIDAL_CLIENT_SECRET`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `YOUTUBE_API_KEY`
5. **Deployments → Retry deployment**, damit die Secrets greifen.

### 4. Eigene Domain (später)
Sobald der Name feststeht: Cloudflare Pages → **Custom domains** → RLSD-Domain eintragen,
dann `PUBLIC_BASE_URL` in `wrangler.toml` setzen. Bis dahin läuft alles unter `rlsd.pages.dev`.

### 4b. Kurz-URLs und eigene Domains der Workspaces
- `supabase/009_kurzlinks_domains.sql` ausführen (Kurzcodes für alle Links, Tabelle `workspace_domains`).
- `supabase/010_workspace_url.sql` ausführen (Workspace-URL änderbar, alte URLs leiten weiter).
- **Kurz-URL:** Jeder Link hat einen 6-stelligen Kurzcode: `https://rlsd.pages.dev/s/abc234` (mit Kanal: `/s/abc234/01`). Der Code lässt sich im Link
  unter „Teilen & QR-Codes“ ändern, der alte bleibt als Alias gültig (gedruckte QR-Codes laufen nie ins Leere).
- **Eigene Kurzdomain (optional):** Domain in Cloudflare Pages als Custom Domain eintragen und `SHORT_HOST = "kurz.domain"` in `wrangler.toml` setzen.
  Dann gilt `kurz.domain/abc234` (und `/abc234/01`). Kopier-Links und QR-Codes nutzen sie automatisch.
- **Eigene Domain pro Workspace** (Pakete Label Pro und Enterprise, bis zu 3 pro Workspace): im Workspace unter **Domain** eine Subdomain eintragen
  (z. B. `link.deinlabel.de`), beim Domain-Anbieter einen CNAME auf `CNAME_TARGET` (Standard: Host von `PUBLIC_BASE_URL`, sonst `rlsd.pages.dev`) anlegen
  und „Prüfen“ klicken. Danach gilt `link.deinlabel.de/songname`, `/songname/01` und `/s/abc234` – ohne Workspace-Präfix, nur Links dieses Workspace.
  Status: *Wartet auf DNS* → *DNS ok* → *Aktiv*.
  - Ohne weitere Einrichtung schaltet der Betreiber die Domain nach „DNS ok“ von Hand frei, nachdem er sie in Cloudflare Pages → Custom domains hinzugefügt hat.
  - Automatisch: Secrets `CF_API_TOKEN` (Rechte: Pages bearbeiten), `CF_ACCOUNT_ID` und optional `CF_PAGES_PROJECT` (Standard `rlsd`) setzen.
    Dann legt RLSD die Domain beim Hinzufügen selbst in Pages an und schaltet sie frei, sobald Cloudflare das Zertifikat ausgestellt hat.
  - Die DNS-Prüfung läuft über Cloudflare DNS-over-HTTPS (kostenlos, kein Schlüssel).
  - Pages erlaubt nur eine begrenzte Zahl eigener Domains pro Projekt (Stand Dezember 2026 vor dem Hochskalieren in der Cloudflare-Doku prüfen).
- Sicherheit: Eine Domain gehört genau einem Workspace; eine nie eingerichtete (nur „wartet“) Domain blockiert andere höchstens 24 Stunden.

### 5. Vor dem öffentlichen Start
Betreiber ist die **ZYRKUS GmbH** – die Angaben stehen in `wrangler.toml` (`OPERATOR_*`, wie bei Playli Submit),
daraus entstehen `/impressum` und `/datenschutz`. Die Datenschutzseite ist ein Entwurf: vor dem Start rechtlich prüfen lassen.

### 6. Erster Test (5 Min.)
1. `https://rlsd.pages.dev/admin` öffnen, mit `ADMIN_PASSWORD` anmelden.
2. Test-Workspace „Treegarten“ öffnen (oder **+ Neuer Workspace**) → **Sammel-Import** →
   Inhalt von `scripts/treegarten-releases.txt` einfügen → **Links anlegen**.
3. Einen Link öffnen, fehlende Dienste über **Suchen ↗** ergänzen, Status **Live**, **Speichern**.
4. Link am Handy öffnen (`https://rlsd.pages.dev/treegarten/courtyard`), auf Spotify tippen, Weiterleitung prüfen.
5. Rechts unter **Teilen & QR-Codes** Kanal-Links und QR-Codes holen; Klicks erscheinen in der Statistik.

### Später: Meta Pixel und Conversions API
Secrets `META_PIXEL_ID` und `META_CAPI_TOKEN` ergänzen, zum Testen `META_TEST_EVENT_CODE`.
Im Meta Events Manager prüfen, ob `SpotifyClick` aus Browser und Server ankommt und dedupliziert wird.
Die Graph-API-Version in `wrangler.toml` (`META_API_VERSION`) vorher auf die aktuelle setzen.

---

## Vor dem ersten öffentlichen Link
- [ ] Admin zusätzlich absichern (empfohlen, kostenlos): Cloudflare **Zero Trust → Access** für `/admin*` und `/api/admin*`
      mit Login per E-Mail-Code nur für eure Adressen
- [ ] Impressum- und Datenschutz-URLs in `public/_redirects` prüfen
- [ ] Datenschutzerklärung um Smartlinks, Cloudflare, Supabase und (sobald aktiv) Meta Pixel/Conversions API ergänzen
- [ ] Auftragsverarbeitungsverträge mit Supabase und Cloudflare abschließen
- [ ] `NOINDEX` in wrangler.toml auf "" setzen (Seiten für Suchmaschinen freigeben)
- [ ] pg_cron aktivieren und Zeile am Ende von `001_init.sql` ausführen (entfernt fbclid und Herkunft nach 90 Tagen – so steht es in der Datenschutzseite)

## Aufbau
```
functions/[[path]].js            Hauptseite, Landingpages, Kurz-URLs (/s/…), Kundendomains, /go/-Klickweiterleitung
functions/admin/[[path]].js      Admin-Oberfläche (Shell)
functions/api/admin/[[path]].js  Admin-API (Login, Workspaces, Links, Scanner, Statistik)
functions/_lib/                  Rendering, Supabase, Tracking, Dienste, Login, Scanner, Domains/Kurzcodes (domains.js)
public/assets/                   styles.css (Landingpage), site.css (Hauptseite), admin.css/admin.js, app.js (Consent, Pixel)
supabase/001_init.sql            Datenbank-Schema (002_admin.sql = Update für alte Installationen)
functions/_lib/rescan.js         Nachziehen: Zeitplan und Lauf
worker/                          Cron-Worker für das Nachziehen
scripts/new-link.mjs      Link anlegen (mit Spotify oEmbed, Deezer/Apple-Scan)
```

## Scanner – welche Dienste automatisch gefunden werden

Einfügen genügt: Spotify-, Apple-Music-, Deezer-, TIDAL- oder YouTube-Link, UPC, ISRC oder „Artist - Titel“.
Der Scanner arbeitet release-basiert: der UPC ist der Schlüssel, ISRC nur für einzelne Songs. Alle Quellen sind kostenlos.

| Dienst | Quelle | Schlüssel |
|---|---|---|
| Deezer, Apple Music | öffentliche Suche (UPC, sonst Name) | keiner |
| TIDAL | offizielle API | `TIDAL_CLIENT_ID`, `TIDAL_CLIENT_SECRET` (developer.tidal.com) |
| Spotify | Suche per UPC/ISRC (sicher), sonst Name | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` (developer.spotify.com, Business-Zugang über die ZYRKUS GmbH) |
| YouTube Music | YouTube Data API, Album-Playlist des „- Topic“-Kanals | `YOUTUBE_API_KEY` (Google Cloud, ca. 100 Suchen pro Tag) |
| Amazon Music, SoundCloud | keine offene Schnittstelle | Such-Button, Link einfügen |

Treffer, die nur über den Namen gefunden wurden (`fuzzy`), zeigt der Editor mit Hinweis „bitte prüfen“.
Sichere Treffer (per UPC/ISRC) landen in der Tabelle `release_cache`, damit wiederholte Scans keine Anfragen kosten.

### Automatisch nachziehen (Worker)

Cloudflare Pages kennt keine Cron-Jobs, deshalb läuft das Nachziehen in einem kleinen eigenen Worker (`worker/`):

1. `supabase/007_scan.sql` in Supabase ausführen.
2. `cd worker && npx wrangler deploy`, dann die Secrets setzen (`SUPABASE_URL`, `SUPABASE_SERVICE_KEY` und die Scanner-Schlüssel wie bei Pages).
3. Neue Release- und Pre-Release-Links werden beim Anlegen eingeplant (`links.rescan_at`). Takt: vor dem Release täglich, am Release-Tag stündlich,
   danach eine Woche täglich, dann vier Wochen wöchentlich. Fertig, sobald alle findbaren Dienste da sind.
4. Der Worker ergänzt nur fehlende Dienste und ändert nie vorhandene oder manuelle Einträge. Namens-Treffer (`fuzzy`) trägt er nicht selbst ein,
   sondern merkt sie als Vorschlag in `links.scan_found`.

## Datenmodell schon vorbereitet (003)
Standard-Dienste pro Workspace, bedingte Weiterleitungen, Pixel pro Workspace/Land,
Bio-Blöcke, E-Mail-Fans (Double-Opt-in), Pre-Saves, Nutzer & Rollen.

## Nächste Ausbaustufen (laut Plan)
Import bestehender Links (CSV), Pre-Save, Abo-Pläne, Dashboard mit Zeitverlauf.

## Werbung (vorerst nur Betreiber)

- Stock-Fotos in der Werbung: kostenloser Pexels-Schlüssel als Pages-Secret `PEXELS_API_KEY`.
- Admin → Workspace → **Werbung**: Werbemittel (4:5, 3:4, 9:16) aus Cover und Titel, Meta-Kampagnen als pausierte Entwürfe, Budgetregeln (nur pausieren, mit Protokoll).
- Einrichtung: `supabase/018_werbung.sql` ausführen; je Workspace Werbekonto-ID, Seiten-ID und Systemnutzer-Token eintragen. Die Meta-App muss auf „Live“ stehen.
- Stündlicher Lauf: pg_cron ruft `POST /api/ads-tick` auf.

## Nutzerverwaltung

- Anmeldung ohne Passwort: E-Mail-Adresse eingeben, Code aus der Mail eintippen (Supabase Auth). Das Betreiber-Passwort (`ADMIN_PASSWORD`) bleibt als Notzugang.
- Rollen pro Workspace: **Betrachter** (sieht Links und Statistik), **Bearbeiter** (Links anlegen, ändern, löschen, Export, Import), **Admin** (zusätzlich Team, Kanäle, Einstellungen), **Besitzer** (zusätzlich Besitzer ernennen; mindestens einer bleibt immer).
- **Betreiber** (`OPERATOR_EMAILS`) sehen alle Workspaces und legen neue an. Neue Workspaces legt nur der Betreiber an.
- Einladen: im Workspace oben **Team** → E-Mail + Rolle. Die Person meldet sich unter `/admin` mit ihrer Adresse an. Entfernen und Sperren wirken sofort, auch bei laufender Anmeldung.
- Einrichtung: `supabase/006_nutzerkonten.sql` in Supabase ausführen, Secrets `SUPABASE_ANON_KEY`, `OPERATOR_EMAILS` (und `ADMIN_SESSION_SECRET`) in Cloudflare setzen, in Supabase unter Authentication die Mail-Vorlage „Magic Link“ so ändern, dass sie `{{ .Token }}` zeigt, und eigenen SMTP-Server eintragen (die Standardversand-Grenze ist sehr niedrig).
- Tests: `npm test` (Rechte, Sperren, Fremdzugriff).

## Am iPhone nutzen (ohne App Store)

- **Als App auf den Home-Bildschirm:** In Safari `/admin` öffnen → Teilen → „Zum Home-Bildschirm“. Das Backend startet dann im Vollbild mit eigenem Icon. Die Anmeldung hält 30 Tage.
- **Link aus der Zwischenablage:** Im neuen Link auf „Aus Zwischenablage“ tippen – der Scan startet sofort.
- **Direkt aus Spotify teilen (Kurzbefehl):** In der Kurzbefehle-App einen Kurzbefehl anlegen, „Im Share-Sheet anzeigen“ aktivieren (Typ: URLs, Text) und eine Aktion „URL öffnen“ mit `https://DEINE-DOMAIN/admin?url=` + Kurzbefehleingabe. Danach in Spotify: Teilen → Kurzbefehl → der neue Link wird mit dem Scan geöffnet. Hat das Konto mehrere Workspaces, wählt man vorher kurz den Workspace.

## Rechtliches pro Workspace

- Datenbank: `supabase/005_rechtliches.sql` einmal ausführen.
- Im Workspace unter **Einstellungen** wählt der Kunde: Standard von RLSD, Links zu seiner Website oder „Hier anlegen“ (ohne eigene Website). Bei „Hier anlegen“ erscheinen Impressum und Datenschutz unter `/{workspace}/impressum` und `/{workspace}/datenschutz`.
- Der Seitenfuß jedes Links zeigt „Eine Seite von …“, Impressum, Datenschutz, Cookies und „Powered by RLSD“; bei Spotify-Covern zusätzlich „Cover & Infos: Spotify“.
- Cover laufen über `/img/…` auf der eigenen Domain (signiert, 30 Tage Cache) – Besucher laden keine Bilder direkt bei Musikdiensten.
- Testbetrieb: `NOINDEX = "1"` in `wrangler.toml` hält alle Seiten aus Suchmaschinen heraus. Zum öffentlichen Start auf `""` setzen.

## Daten-Export

Workspace → **Export**: Besuche oder Klicks als CSV (Excel-tauglich, Zeit in Berlin, ohne IP-Adressen, Formel-Schutz). Nur für Workspaces mit Tarif `label_pro` oder `enterprise` (Spalte `plan` in `workspaces`, Standard `label_pro`, bis Abos kommen). Andere Tarife sehen einen Hinweis auf Label Pro.
