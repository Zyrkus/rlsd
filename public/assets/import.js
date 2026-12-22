// Import-Seite: Links aus einem anderen Tool übernehmen (mit Auto-Scan) und alte Statistiken aus CSV-Dateien.
(function (root) {
  // ---------- CSV ----------
  function parseCsv(text) {
    var s = String(text || "").replace(/^\uFEFF/, "").replace(/^sep=.\r?\n/i, "");
    var first = s.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, "");
    var sep = [";", "\t", ","].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
    var rows = [], row = [], cell = "", quoted = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === sep) { row.push(cell.trim()); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        row.push(cell.trim()); cell = "";
        rows.push(row); row = [];
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(Boolean); });
    return { head: rows[0] || [], rows: rows.slice(1) };
  }

  var GUESS = {
    old: [/short.?link|short.?url|smart.?link|link.?url|kurz/i, /^(link|url)$/i],
    title: [/^(link.?)?(title|titel|name)$/i, /title|titel|release|track|album/i],
    artist: [/artist|künstler|interpret/i],
    source: [/destination|target|source|spotify|apple|deezer/i],
    upc: [/upc|ean|barcode/i],
    isrc: [/isrc/i],
    date: [/^(date|day|datum|tag|period)/i, /date|datum/i],
    visits: [/^(total )?(visits|views|page.?views|besuche|aufrufe)$/i, /visit|view|besuch|aufruf/i],
    clicks: [/^(total )?(click.?throughs?|clicks|klicks)$/i, /click|klick/i],
    service: [/^(service|platform|store|dienst|partner|retailer)/i],
    link: [/short.?link|short.?url|smart.?link|link.?url|kurz/i, /^(link|url)$/i, /link.?(title|name)/i, /^(title|titel|name)$/i],
  };
  // Spaltenindex raten, -1 wenn nichts passt. Quoten und eindeutige Besucher sind keine Summen.
  function guess(head, key) {
    var res = GUESS[key] || [];
    for (var r = 0; r < res.length; r++) {
      for (var i = 0; i < head.length; i++) {
        if ((key === "visits" || key === "clicks") && /rate|ratio|ctr|%|quote|unique|eindeutig/i.test(head[i])) continue;
        if (res[r].test(head[i])) return i;
      }
    }
    return -1;
  }

  // Zahlen sind hier Zählwerte: „1,234“, „1.234“ und „1 234“ sind Tausender, „12.0“ ist 12
  function toCount(v) {
    var t = String(v === undefined || v === null ? "" : v).replace(/[\s\u00a0']/g, "");
    if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
    var m = /^(\d+)([.,]0+)?$/.exec(t);
    return m ? Number(m[1]) : null;
  }

  var MONTHS = { jan: 1, feb: 2, mar: 3, "mär": 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
  function iso(y, m, d) {
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
  }
  // monthFirst: bei 03/04/2025 zählt die erste Zahl als Monat
  function toDay(v, monthFirst) {
    var t = String(v || "").trim(), m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) return iso(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{4})-(\d{1,2})$/.exec(t))) return iso(+m[1], +m[2], 1);
    if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(t))) return iso(+m[3], +m[2], +m[1]);
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) return iso(+m[3], +(monthFirst ? m[1] : m[2]), +(monthFirst ? m[2] : m[1]));
    if ((m = /^([a-zä]{3})[a-zä]*\.? (\d{1,2}),? (\d{4})/i.exec(t)) && MONTHS[m[1].toLowerCase()]) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    if ((m = /^(\d{1,2})\.? ([a-zä]{3})[a-zä]*\.?,? (\d{4})/i.exec(t)) && MONTHS[m[2].toLowerCase()]) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    return null;
  }
  function isMonthFirst(values) {
    return values.some(function (v) { var m = /^(\d{1,2})\/(\d{1,2})\/\d{4}/.exec(String(v).trim()); return m && +m[2] > 12; });
  }

  // Letzter Teil einer alten Adresse: https://lnk.to/artist/song?x=1 -> song
  function lastPart(v) {
    var t = String(v || "").trim();
    if (!/^(https?:\/\/)?[^\s\/]+\.[a-z]{2,}\//i.test(t)) return "";
    var parts = t.replace(/^https?:\/\//i, "").split(/[?#]/)[0].split("/").filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : "";
  }

  // Zeile einer Statistik-Datei einem vorhandenen Link zuordnen (nur eindeutige Treffer)
  function matchLink(value, links, slugify) {
    var keys = [slugify(lastPart(value)), slugify(value)].filter(Boolean);
    for (var k = 0; k < keys.length; k++) {
      var tests = [
        function (l) { return l.slug === keys[k]; },
        function (l) { return slugify(l.title || "") === keys[k]; },
        function (l) { return slugify((l.artist || "") + " " + (l.title || "")) === keys[k]; },
      ];
      for (var i = 0; i < tests.length; i++) {
        var hit = links.filter(tests[i]);
        if (hit.length === 1) return hit[0].id;
      }
    }
    return null;
  }

  function serviceKey(value, SVC) {
    var t = String(value || "").trim().toLowerCase();
    var plain = function (x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ""); };
    var hit = Object.keys(SVC).filter(function (k) { return plain(k) === plain(t) || plain(SVC[k].label) === plain(t); })[0];
    if (hit) return hit;
    var own = t.replace(/[^a-z]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
    return own.length > 1 ? own : "";
  }

  // ---------- Oberfläche ----------
  // ctx: { h, api, toast, ws, slugify, SVC, done }
  function view(ctx) {
    var h = ctx.h;
    var body = h("div", {});
    var tabs = [["links", "Links", linksView], ["stats", "Statistiken", statsView]];
    var made = {};
    var buttons = tabs.map(function (t) {
      return h("button", { class: "tab", type: "button", text: t[1], onclick: function () { show(t[0]); } });
    });
    function show(id) {
      tabs.forEach(function (t, i) { buttons[i].className = "tab" + (t[0] === id ? " active" : ""); });
      body.innerHTML = "";
      made[id] = made[id] || tabs.filter(function (t) { return t[0] === id; })[0][2](ctx);
      body.appendChild(made[id]);
    }
    show("links");
    return h("div", { class: "import" }, h("div", { class: "tabs" }, buttons), body);
  }

  function filePicker(h, label, onText) {
    var input = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", class: "sr", tabindex: "-1" });
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      if (!f) return;
      f.arrayBuffer().then(function (buf) {
        var utf16 = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
        var enc = utf16[0] === 0xff && utf16[1] === 0xfe ? "utf-16le" : "utf-8";
        onText(new TextDecoder(enc).decode(buf), f.name);
      });
      input.value = "";
    });
    return h("div", { class: "import-file" }, input, h("button", { class: "btn", type: "button", text: label, onclick: function () { input.click(); } }));
  }

  function select(h, options, value, onchange) {
    var el = h("select", {}, options.map(function (o) { return h("option", { value: o[0], text: o[1] }); }));
    el.value = value;
    if (onchange) el.addEventListener("change", onchange);
    return el;
  }

  // Spaltenzuordnung: fields = [[Schlüssel, Beschriftung]]
  function mapping(h, data, fields, onchange) {
    var cols = [["-1", "—"]].concat(data.head.map(function (name, i) { return [String(i), name || "Spalte " + (i + 1)]; }));
    var els = {};
    var node = h("div", { class: "import-map" }, fields.map(function (f) {
      els[f[0]] = select(h, cols, String(guess(data.head, f[0])), onchange);
      return h("label", {}, h("span", { class: "muted small", text: f[1] }), els[f[0]]);
    }));
    return {
      node: node,
      get: function (row, key) { var i = Number(els[key].value); return i < 0 ? "" : row[i] || ""; },
      has: function (key) { return Number(els[key].value) >= 0; },
    };
  }

  // --- Links ---
  var LINK_FIELDS = [["old", "Alte Link-Adresse"], ["title", "Titel"], ["artist", "Artist"], ["source", "Link zu einem Dienst"], ["upc", "UPC / EAN"], ["isrc", "ISRC"]];

  function itemsFromText(text, slugify) {
    return text.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (line) {
      // „alter-name | Quelle“ legt den Adressnamen fest, eine alte Adresse bringt ihn mit
      var cut = line.indexOf("|");
      var source = cut > 0 ? line.slice(cut + 1).trim() : line;
      return { label: line, slug: slugify(cut > 0 ? line.slice(0, cut) : lastPart(line)), sources: [source], title: "", artist: "" };
    });
  }

  function itemFromRow(map, row, slugify) {
    var old = map.get(row, "old"), title = map.get(row, "title"), artist = map.get(row, "artist");
    var oldUrl = old && /^[^\s\/]+\.[a-z]{2,}\//i.test(old) ? "https://" + old : old.replace(/^http:/i, "https:");
    var sources = [/^https:\/\//.test(oldUrl) ? oldUrl : "", map.get(row, "upc"), map.get(row, "isrc"), map.get(row, "source"),
      artist && title ? artist + " - " + title : ""].filter(Boolean);
    return { label: title || old || sources[0] || "(leer)", slug: slugify(lastPart(oldUrl)), sources: sources, title: title, artist: artist };
  }

  // Legt je Zeile einen Link im Workspace an; liefert 1 (angelegt) oder 0
  function linkRunner(ctx, ws, log, opts) {
    var h = ctx.h, api = ctx.api, slugify = ctx.slugify;
    var taken = {};
    (ws.links || []).forEach(function (l) { taken[l.slug] = true; });

    function scanFirst(item, i) {
      return api("scan", { method: "POST", body: { source: item.sources[i], artist: item.artist || opts().artist, from_page: true } })
        .then(function (r) { r.source = item.sources[i]; return r; })
        .catch(function (err) { if (i + 1 < item.sources.length) return scanFirst(item, i + 1); throw err; });
    }

    function run(item) {
      var row = h("div", { class: "import-row" }, h("span", { class: "dot run" }), h("span", { text: item.label }));
      log.appendChild(row);
      function finish(kind, node) { row.innerHTML = ""; row.appendChild(h("span", { class: "dot " + kind })); row.appendChild(node); }
      // Gleiche Adresse schon da: nicht doppelt anlegen
      if (item.slug && taken[item.slug]) { finish("bad", h("span", { text: item.label + " – schon vorhanden (/" + item.slug + ")" })); return Promise.resolve(0); }
      if (!item.sources.length) { finish("bad", h("span", { text: item.label + " – keine Quelle in der Zeile" })); return Promise.resolve(0); }
      return scanFirst(item, 0).then(function (r) {
        var title = item.title || r.title;
        var base = item.slug || slugify(title || "link") || "link";
        var future = r.releaseDate && new Date(r.releaseDate + "T00:00:00") > new Date();
        var type = /\/playlist\//.test(r.source) ? "playlist" : future ? "prerelease" : "release";
        function attempt(slug, n) {
          return api("links", { method: "POST", body: {
            workspace_id: ws.id, slug: slug, type: type, status: opts().live ? "published" : "draft",
            title: title, artist: item.artist || r.artist || opts().artist || ws.name, cover_url: r.cover, upc: r.upc, isrc: r.isrc, release_date: r.releaseDate || "",
            theme: { style: "minimal", scheme: "glass", bg_src: "cover", bg_blur: 1, bg_fade: 1, bg_dim: 1 }, tags: ["import"], destinations: r.destinations,
          } }).catch(function (err) { if (/vergeben/.test(err.message) && n < 9) return attempt(base + "-" + (n + 1), n + 1); throw err; });
        }
        return attempt(base, 1).then(function (saved) {
          taken[saved.slug] = true;
          var missing = r.missing && r.missing.length ? " (fehlt: " + r.missing.map(function (m) { return (ctx.SVC[m.service] || {}).label; }).join(", ") + ")" : "";
          finish("ok", h("a", { href: "#/l/" + saved.id, text: (title || saved.slug) + " – " + r.destinations.length + " Dienste" + missing }));
          return 1;
        });
      }).catch(function (err) {
        finish("bad", h("span", { text: item.label + " – " + (err.message || "Fehler") }));
        return 0;
      });
    }

    return run;
  }

  function linksView(ctx) {
    var h = ctx.h, api = ctx.api, ws = ctx.ws, slugify = ctx.slugify;
    var data = null, map = null;
    var ta = h("textarea", { rows: 8, placeholder: "Deine alten Link-Adressen, eine pro Zeile\nGeht auch: Spotify, Apple Music, Deezer … oder UPC / ISRC" });
    var mapBox = h("div", {});
    var artist = h("input", { placeholder: "Artist (optional, falls der Scan keinen findet)" });
    var live = h("input", { type: "checkbox" });
    var log = h("div", { class: "import-log" });
    var go = h("button", { class: "btn primary", type: "button", text: "Links anlegen" });
    var picker = filePicker(h, "Oder CSV-Datei laden", function (text, name) {
      data = parseCsv(text);
      mapBox.innerHTML = "";
      if (!data.rows.length) { data = null; ta.hidden = false; ctx.toast("Die Datei enthält keine Zeilen.", "err"); return; }
      map = mapping(h, data, LINK_FIELDS);
      ta.hidden = true;
      mapBox.appendChild(h("p", { class: "muted small" }, h("b", { text: name }), " – " + data.rows.length + " Zeilen. Bitte Spalten prüfen. ",
        h("button", { class: "btn small", type: "button", text: "Verwerfen", onclick: function () { data = null; mapBox.innerHTML = ""; ta.hidden = false; } })));
      mapBox.appendChild(map.node);
    });

    var run = linkRunner(ctx, ws, log, function () { return { artist: artist.value, live: live.checked }; });

    go.addEventListener("click", function () {
      var items = data ? data.rows.map(function (r) { return itemFromRow(map, r, slugify); }) : itemsFromText(ta.value, slugify);
      if (!items.length) { ctx.toast("Bitte mindestens eine Zeile einfügen.", "err"); return; }
      go.disabled = true; log.innerHTML = "";
      var ok = 0;
      items.reduce(function (p, item) {
        return p.then(function () { return run(item); }).then(function (n) { ok += n; });
      }, Promise.resolve()).then(function () {
        go.disabled = false; ctx.toast(ok + " von " + items.length + " Links angelegt"); ctx.done();
      });
    });

    return h("div", {},
      h("p", { class: "muted small", text: "Kopiere deine bisherigen Link-Adressen hier rein, eine pro Zeile. RLSD liest die Dienste aus, sucht fehlende selbst und behält den Namen am Ende der Adresse. Alles wird erst als Entwurf angelegt." }),
      ta, picker, mapBox, artist,
      h("label", { class: "check" }, live, h("span", { text: "Sofort veröffentlichen (sonst als Entwurf)" })),
      log,
      h("div", { class: "modal-actions" }, go));
  }

  // --- Ganze Workspaces übernehmen: ein Workspace, oder je Artist einer ---
  function groupByArtist(items, slugify) {
    var groups = {}, order = [], without = 0;
    items.forEach(function (it) {
      var key = slugify(it.artist);
      if (!key) { without++; return; }
      if (!groups[key]) { groups[key] = { slug: key, name: it.artist.trim(), items: [] }; order.push(key); }
      groups[key].items.push(it);
    });
    return { groups: order.map(function (k) { return groups[k]; }), without: without };
  }

  // ctx: { h, api, toast, slugify, SVC, workspaces, accountId, done }
  function newView(ctx) {
    var h = ctx.h, api = ctx.api, slugify = ctx.slugify;
    var data = null, map = null, skip = {};
    var name = h("input", { placeholder: "Name des Workspaces", maxlength: 80 });
    var ta = h("textarea", { rows: 8, placeholder: "Deine alten Link-Adressen, eine pro Zeile\nGeht auch: Spotify, Apple Music, Deezer … oder UPC / ISRC" });
    var mapBox = h("div", {}), preview = h("div", {}), log = h("div", { class: "import-log" });
    var split = h("input", { type: "checkbox" });
    var splitBox = h("label", { class: "check" }, split, h("span", { text: "Je Artist ein eigener Workspace" }));
    splitBox.hidden = true;
    split.addEventListener("change", update);
    var go = h("button", { class: "btn primary", type: "button", text: "Übernehmen" });
    var picker = filePicker(h, "Oder CSV-Datei laden", function (text, file) {
      var parsed = parseCsv(text);
      if (!parsed.rows.length) { ctx.toast("Die Datei enthält keine Zeilen.", "err"); return; }
      data = parsed; skip = {};
      map = mapping(h, data, LINK_FIELDS, update);
      ta.hidden = true;
      mapBox.innerHTML = "";
      mapBox.appendChild(h("p", { class: "muted small" }, h("b", { text: file }), " – " + data.rows.length + " Zeilen. Bitte Spalten prüfen. ",
        h("button", { class: "btn small", type: "button", text: "Verwerfen", onclick: function () { data = null; mapBox.innerHTML = ""; ta.hidden = false; update(); } })));
      mapBox.appendChild(map.node);
      split.checked = map.has("artist");
      update();
    });

    function items() {
      return data ? data.rows.map(function (r) { return itemFromRow(map, r, slugify); }) : itemsFromText(ta.value, slugify);
    }
    function existing(slug, title) {
      return ctx.workspaces.filter(function (w) { return w.slug === slug || slugify(w.name) === slugify(title); })[0];
    }
    function update() {
      splitBox.hidden = !(data && map.has("artist"));
      var each = !splitBox.hidden && split.checked;
      name.hidden = each;
      preview.innerHTML = "";
      if (!each) return;
      var g = groupByArtist(items(), slugify);
      preview.appendChild(h("p", { class: "small", text: g.groups.length + " Workspaces" + (g.without ? ", " + g.without + " Zeilen ohne Artist werden übersprungen" : "") + ". Haken weg heißt nicht übernehmen." }));
      preview.appendChild(h("div", { class: "import-log" }, g.groups.map(function (x) {
        var box = h("input", { type: "checkbox" });
        box.checked = !skip[x.slug];
        box.addEventListener("change", function () { skip[x.slug] = !box.checked; });
        return h("label", { class: "check" }, box, h("span", { text: x.name + " – " + x.items.length + (x.items.length === 1 ? " Link" : " Links") + (existing(x.slug, x.name) ? " (Workspace vorhanden)" : "") }));
      })));
    }

    function runGroup(group) {
      var head = h("div", { class: "import-row" }, h("b", { text: group.name }));
      log.appendChild(head);
      var found = existing(group.slug, group.name);
      var ready = found ? Promise.resolve(found) : api("workspaces", { method: "POST", body: { name: group.name.slice(0, 80), slug: group.slug, account_id: ctx.accountId() } })
        .then(function (w) { ctx.workspaces.push(w); return w; });
      return ready
        .then(function (w) { return api("workspaces/" + encodeURIComponent(w.slug)); })
        .then(function (ws) {
          head.appendChild(h("a", { href: "#/w/" + ws.slug + "/import", text: "öffnen und Statistiken übernehmen" }));
          var run = linkRunner(ctx, ws, log, function () { return { artist: "", live: false }; });
          return group.items.reduce(function (p, item) {
            return p.then(function (n) { return run(item).then(function (m) { return n + m; }); });
          }, Promise.resolve(0));
        })
        .catch(function (err) { head.appendChild(h("span", { text: "– " + (err.message || "Fehler") })); return 0; });
    }

    go.addEventListener("click", function () {
      var all = items(), groups;
      if (!all.length) { ctx.toast("Bitte Links einfügen oder eine Datei laden.", "err"); return; }
      if (!name.hidden) {
        var title = name.value.trim(), slug = slugify(title);
        if (!slug) { ctx.toast("Bitte einen Namen für den Workspace eingeben.", "err"); return; }
        groups = [{ slug: slug, name: title, items: all }];
      } else groups = groupByArtist(all, slugify).groups.filter(function (g) { return !skip[g.slug]; });
      go.disabled = true; log.innerHTML = "";
      var ok = 0;
      groups.reduce(function (p, g) {
        return p.then(function () { return runGroup(g); }).then(function (n) { ok += n; });
      }, Promise.resolve()).then(function () {
        go.disabled = false; ctx.toast(ok + " Links angelegt"); ctx.done();
      });
    });

    return h("div", { class: "import" },
      h("p", { class: "muted small", text: "Alles wird als Entwurf angelegt. Enthält deine CSV-Datei eine Artist-Spalte, kann je Artist ein eigener Workspace entstehen. Statistiken übernimmst du danach im jeweiligen Workspace." }),
      name, ta, picker, mapBox, splitBox, preview, log,
      h("div", { class: "modal-actions" }, go));
  }

  // --- Statistiken ---
  var STAT_FIELDS = [["link", "Link (Adresse oder Titel)"], ["date", "Datum"], ["visits", "Besuche"], ["clicks", "Klicks"], ["service", "Dienst"]];

  function statsView(ctx) {
    var h = ctx.h, ws = ctx.ws, slugify = ctx.slugify;
    var box = h("div", {});
    var links = [];
    var wrap = h("div", {},
      h("p", { class: "muted small", text: "CSV aus dem bisherigen Tool laden. Die Zahlen erscheinen im Dashboard getrennt unter „Übernommene Zahlen“. Dieselbe Datei erneut laden überschreibt, statt zu verdoppeln. Lege zuerst die Links an." }),
      filePicker(h, "CSV-Datei wählen", load), box);

    function load(text, name) {
      var data = parseCsv(text);
      box.innerHTML = "";
      if (!data.rows.length) { ctx.toast("Die Datei enthält keine Zeilen.", "err"); return; }
      box.appendChild(h("p", { class: "muted small", text: "Lädt …" }));
      // Frisch laden, damit gerade importierte Links dabei sind
      ctx.api("workspaces/" + encodeURIComponent(ws.slug)).then(function (fresh) {
        links = fresh.links || [];
        draw(data, name);
      }).catch(function (err) { box.innerHTML = ""; ctx.toast(err.message || "Fehler", "err"); });
    }

    function draw(data, name) {
      var chosen = {}, info = h("div", {});
      var options = [["", "— überspringen —"]].concat(links.map(function (l) { return [l.id, (l.title || l.slug) + " (/" + l.slug + ")"]; }));
      var map = mapping(h, data, STAT_FIELDS, update);
      var fixed = select(h, options, "", update);
      var fixedBox = h("label", { class: "import-fixed" }, h("span", { class: "muted small", text: "Alle Zeilen gehören zu diesem Link" }), fixed);
      var go = h("button", { class: "btn primary", type: "button", text: "Zahlen übernehmen" });
      var rows = [];

      function update() {
        fixedBox.hidden = map.has("link");
        var monthFirst = isMonthFirst(data.rows.map(function (r) { return map.get(r, "date"); }));
        var open = {}, bad = 0;
        rows = [];
        data.rows.forEach(function (r) {
          var value = map.get(r, "link");
          var day = map.has("date") ? toDay(map.get(r, "date"), monthFirst) : "";
          var visits = map.has("visits") ? toCount(map.get(r, "visits")) : null;
          var clicks = map.has("clicks") ? toCount(map.get(r, "clicks")) : null;
          // Summenzeilen ohne Datum fliegen raus, sonst zählten sie doppelt
          if (day === null || (visits === null && clicks === null) || /^(total|gesamt|summe)$/i.test(value)) { bad++; return; }
          var id = map.has("link") ? chosen[value] !== undefined ? chosen[value] : matchLink(value, links, slugify) : fixed.value;
          if (map.has("link") && (chosen[value] !== undefined || !id)) open[value] = true;
          if (id) rows.push({ link_id: id, day: day, service: map.has("service") ? serviceKey(map.get(r, "service"), ctx.SVC) : "", visits: visits, clicks: clicks });
        });
        info.innerHTML = "";
        info.appendChild(h("p", { class: "small", text: rows.length + " von " + data.rows.length + " Zeilen werden übernommen" + (bad ? ", " + bad + " ohne lesbares Datum oder Zahl" : "") + "." }));
        var keys = Object.keys(open);
        if (keys.length) {
          info.appendChild(h("p", { class: "muted small", text: "Nicht eindeutig zugeordnet. Bitte Link wählen:" }));
          keys.slice(0, 100).forEach(function (value) {
            var el = select(h, options, chosen[value] || "", function () { chosen[value] = el.value; update(); });
            info.appendChild(h("label", { class: "import-fixed" }, h("span", { class: "small", text: value || "(leer)" }), el));
          });
        }
        go.disabled = !rows.length || rows.length > 5000 || !(map.has("visits") || map.has("clicks"));
        if (rows.length > 5000) info.appendChild(h("p", { class: "muted small", text: "Höchstens 5000 Zeilen auf einmal. Bitte die Datei teilen." }));
      }

      go.addEventListener("click", function () {
        go.disabled = true;
        ctx.api("workspaces/" + encodeURIComponent(ws.slug) + "/imported", { method: "POST", body: { rows: rows } }).then(function () {
          box.innerHTML = "";
          box.appendChild(h("p", {}, name + " übernommen. ", h("a", { href: "#/w/" + ws.slug + "/stats", text: "Zum Dashboard →" })));
          ctx.toast("Zahlen übernommen");
        }).catch(function (err) { go.disabled = false; ctx.toast(err.message || "Fehler", "err"); });
      });

      box.innerHTML = "";
      box.appendChild(h("p", { class: "muted small" }, h("b", { text: name }), " – " + data.rows.length + " Zeilen. Bitte Spalten prüfen."));
      box.appendChild(map.node);
      box.appendChild(fixedBox);
      box.appendChild(info);
      box.appendChild(h("div", { class: "modal-actions" }, go));
      update();
    }

    return wrap;
  }

  root.RLSDImport = { view: view, newView: newView, groupByArtist: groupByArtist, parseCsv: parseCsv, guess: guess, toCount: toCount, toDay: toDay, isMonthFirst: isMonthFirst, lastPart: lastPart, matchLink: matchLink, serviceKey: serviceKey, itemFromRow: itemFromRow };
})(typeof window !== "undefined" ? window : globalThis);
