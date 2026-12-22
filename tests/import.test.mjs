// Import: CSV lesen, alte Seiten auswerten, Statistiken prüfen und zusammenfassen
import assert from "node:assert/strict";
import { destinationsFromHtml, isPageUrl, prepareStats, summarizeStats, NO_DAY } from "../functions/_lib/import.js";
import "../public/assets/import.js";

const I = globalThis.RLSDImport;
const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const csv = I.parseCsv('\uFEFFShort Link;Title;Visits;Clicks;CTR\r\nhttps://lnk.to/a/sommer;"Sommer; Teil ""2""";1.234;56;4%\r\n\r\n');
assert.deepEqual(csv.rows, [["https://lnk.to/a/sommer", 'Sommer; Teil "2"', "1.234", "56", "4%"]]);
assert.equal(I.guess(csv.head, "link"), 0);
assert.equal(I.guess(csv.head, "visits"), 2);
assert.equal(I.guess(csv.head, "clicks"), 3);
assert.equal(I.guess(["Date", "Unique Visitors", "Click-through rate"], "clicks"), -1);
assert.equal(I.toCount("1,234"), 1234);
assert.equal(I.toCount("12.0"), 12);
assert.equal(I.toCount("4%"), null);
assert.equal(I.toDay("2025-03-04"), "2025-03-04");
assert.equal(I.toDay("04.03.2025"), "2025-03-04");
assert.equal(I.toDay("Mar 4, 2025"), "2025-03-04");
assert.equal(I.toDay("03/04/2025", true), "2025-03-04");
assert.equal(I.toDay("31.02.2025"), null);
assert.equal(I.isMonthFirst(["03/04/2025", "03/28/2025"]), true);
assert.equal(I.lastPart("lnk.to/artist/sommer?x=1"), "sommer");
assert.equal(I.lastPart("Sommer"), "");
const links = [{ id: "1", slug: "sommer", title: "Sommer" }, { id: "2", slug: "x", title: "Doppelt" }, { id: "3", slug: "y", title: "Doppelt" }];
assert.equal(I.matchLink("https://lnk.to/sommer", links, slugify), "1");
assert.equal(I.matchLink("Doppelt", links, slugify), null);
assert.equal(I.serviceKey("Apple Music", { apple_music: { label: "Apple Music" } }), "apple_music");
assert.equal(I.serviceKey("Napster", {}), "napster");

const g = I.groupByArtist([{ artist: "Alpha" }, { artist: "alpha " }, { artist: "" }, { artist: "Beta" }], slugify);
assert.deepEqual(g.groups.map((x) => [x.name, x.items.length]), [["Alpha", 2], ["Beta", 1]]);
assert.equal(g.without, 1);

const html = `<a href="https://open.spotify.com/user/tool">Folge uns</a>
<script>{"url":"https:\\/\\/open.spotify.com\\/album\\/abc123","a":"https://music.apple.com/de/album/sommer/123?i=1&amp;x=2"}</script>
<a href="https://go.example.com/r?to=https%3A%2F%2Fwww.deezer.com%2Falbum%2F42">Deezer</a>`;
assert.deepEqual(destinationsFromHtml(html).map((d) => d.service).sort(), ["apple_music", "deezer", "spotify"]);
assert.equal(destinationsFromHtml(html).find((d) => d.service === "spotify").url, "https://open.spotify.com/album/abc123");
assert.equal(isPageUrl("https://lnk.to/x"), true);
assert.equal(isPageUrl("https://127.0.0.1/x"), false);
assert.equal(isPageUrl("http://lnk.to/x"), false);

const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const p = prepareStats([
  { link_id: A, day: "2025-03-04", visits: 10, clicks: 4 },
  { link_id: A, day: "2025-03-04", visits: 5, clicks: 1 },
  { link_id: A, day: "", service: "spotify", clicks: 3 },
  { link_id: B, day: "2025-03-04", clicks: 1 }, // fremder Link
  { link_id: A, day: "2025-02-30", clicks: 1 },
  { link_id: A, clicks: -1 },
], [A]);
assert.equal(p.saved, 2);
assert.equal(p.skipped, 3);
assert.equal(p.groups.length, 2);
assert.equal(p.groups[0][0].visits, 15);
assert.equal("visits" in p.groups[1][0], false);

const s = summarizeStats([
  { link_id: A, day: NO_DAY, service: "", visits: 100, clicks: 50 },
  { link_id: A, day: "2025-03-04", service: "", visits: 15, clicks: 5 },
  { link_id: A, day: NO_DAY, service: "spotify", visits: null, clicks: 3 },
  { link_id: B, day: NO_DAY, service: "spotify", visits: null, clicks: 7 },
]);
assert.deepEqual(s.totals, { visits: 15, clicks: 12 });
assert.deepEqual(s.services, [{ service: "spotify", clicks: 10 }]);
assert.deepEqual(s.months, [{ month: "2025-03", visits: 15, clicks: 5 }]);
console.log("import.test.mjs: alle Tests bestanden");
