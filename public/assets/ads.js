// Werbung (nur Superadmin): Werbemittel aus Cover und Titel, Kampagnen als pausierte Entwürfe, Budgetregeln.
// Die Bilder entstehen im Browser (Canvas), ohne Kosten und ohne fremde Dienste.
(function () {
  "use strict";
  var FORMATS = [
    { key: "feed", label: "Feed 4:5", w: 1080, h: 1350, top: 0, bottom: 0 },
    { key: "square", label: "Quadrat 1:1", w: 1080, h: 1080, top: 0, bottom: 0 },
    // Story/Reel: oben und unten frei lassen, dort liegen Name und Knöpfe der App
    { key: "story", label: "Story 9:16", w: 1080, h: 1920, top: 250, bottom: 340 },
  ];
  var STYLES = [["color", "Coverfarbe"], ["dark", "Dunkel"], ["light", "Hell"]];
  var NAMES = { DE: "Deutschland", AT: "Österreich", CH: "Schweiz", NL: "Niederlande", BE: "Belgien", LU: "Luxemburg", FR: "Frankreich", IT: "Italien", ES: "Spanien", PT: "Portugal", PL: "Polen", CZ: "Tschechien", DK: "Dänemark", SE: "Schweden", NO: "Norwegen", FI: "Finnland", IE: "Irland", GB: "Großbritannien", US: "USA" };

  function mainColor(img) {
    var c = document.createElement("canvas"); c.width = c.height = 24;
    var x = c.getContext("2d"); x.drawImage(img, 0, 0, 24, 24);
    var d = x.getImageData(0, 0, 24, 24).data, r = 0, g = 0, b = 0, n = 0;
    for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return [r / n, g / n, b / n].map(Math.round);
  }
  function palette(style, img) {
    if (style === "dark") return { bg: "#0d0f14", ink: "#ffffff", sub: "#b8bdc9", btn: "#ffffff", btnInk: "#0d0f14" };
    if (style === "light") return { bg: "#f4f2ee", ink: "#14161c", sub: "#5b6070", btn: "#14161c", btnInk: "#ffffff" };
    // Coverfarbe abgedunkelt, damit weiße Schrift immer lesbar bleibt
    var m = mainColor(img), lum = (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) || 1, f = Math.min(1, 62 / lum);
    var rgb = m.map(function (v) { return Math.round(v * f); });
    return { bg: "rgb(" + rgb.join(",") + ")", ink: "#ffffff", sub: "rgba(255,255,255,.78)", btn: "#ffffff", btnInk: "#14161c" };
  }
  // Text einpassen: erst verkleinern, dann mit … kürzen
  function fit(x, text, weight, size, min, max) {
    var font = function (s) { return weight + " " + s + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"; };
    x.font = font(size);
    while (size > min && x.measureText(text).width > max) { size -= 2; x.font = font(size); }
    while (text.length > 1 && x.measureText(text).width > max) text = text.slice(0, -2) + "…";
    return { text: text, size: size };
  }
  function render(canvas, fmt, img, o) {
    canvas.width = fmt.w; canvas.height = fmt.h;
    var x = canvas.getContext("2d"), p = palette(o.style, img), W = fmt.w, H = fmt.h;
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    var lines = [[o.badge, 700, 40, p.sub, 28], [o.title, 800, 80, p.ink, 44], [o.artist, 500, 50, p.sub, 32]].filter(function (l) { return l[0]; });
    var textH = lines.reduce(function (n, l) { return n + l[2] * 1.3; }, 0) + (o.cta ? 140 : 0);
    var avail = H - fmt.top - fmt.bottom, pad = 70;
    var size = Math.min(W - 2 * 110, avail - textH - 3 * pad);
    var y = fmt.top + Math.max(pad, (avail - size - pad * 0.8 - textH) / 2);
    var side = Math.min(img.naturalWidth, img.naturalHeight);
    x.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, (W - size) / 2, y, size, size);
    y += size + pad * 0.8;
    x.textAlign = "center"; x.textBaseline = "top";
    lines.forEach(function (l) {
      var t = fit(x, l[0], l[1], l[2], l[4], W - 140);
      x.fillStyle = l[3]; x.fillText(t.text, W / 2, y); y += l[2] * 1.3;
    });
    if (o.cta) {
      var t = fit(x, o.cta, 700, 44, 30, W - 300), bw = x.measureText(t.text).width + 110, bh = 96;
      y += 30;
      x.fillStyle = p.btn; x.beginPath(); x.roundRect((W - bw) / 2, y, bw, bh, 48); x.fill();
      x.fillStyle = p.btnInk; x.textBaseline = "middle"; x.fillText(t.text, W / 2, y + bh / 2 + 2);
    }
  }

  window.rlsdAds = function (root, ws, ui) {
    var h = ui.h, api = ui.api, toast = ui.toast, onError = ui.onError;
    var path = "workspaces/" + encodeURIComponent(ws.slug) + "/ads";
    var data = null, link = null, img = null, style = "color";
    var feed = null;
    var canvases = {};

    function field(label, input, hint) { return h("div", { class: "field" }, h("label", { text: label }), input, hint ? h("p", { class: "hint-text", text: hint }) : null); }
    function input(value, attrs) { var el = h("input", attrs || {}); el.value = value == null ? "" : value; return el; }
    function section(title, note) { return h("section", { class: "ad-section" }, h("h2", { text: title }), note ? h("p", { class: "muted small", text: note }) : null); }
    function busy(btn, promise) { btn.disabled = true; return promise.catch(onError).then(function () { btn.disabled = false; }); }

    var badge = input("Jetzt überall hören", { maxlength: 40 }), title = input("", { maxlength: 60 }), artist = input("", { maxlength: 60 }), cta = input("Jetzt anhören", { maxlength: 24 });
    var linkSel = h("select", { "aria-label": "Release" });

    function draw() {
      if (!img) return;
      FORMATS.forEach(function (f) { render(canvases[f.key], f, img, { style: style, badge: badge.value.trim(), title: title.value.trim(), artist: artist.value.trim(), cta: cta.value.trim() }); });
    }
    function pick() {
      link = data.links.filter(function (l) { return l.id === linkSel.value; })[0];
      if (!link) return;
      title.value = link.title || ""; artist.value = link.artist || "";
      if (feed) feed(link);
      var next = new Image();
      next.onload = function () { img = next; draw(); };
      next.onerror = function () { img = null; toast("Cover konnte nicht geladen werden", "err"); };
      next.src = link.cover;
    }
    function download(f) {
      canvases[f.key].toBlob(function (blob) {
        var a = h("a", { href: URL.createObjectURL(blob), download: link.slug + "-" + f.key + ".jpg" });
        document.body.appendChild(a); a.click(); a.remove();
      }, "image/jpeg", 0.92);
    }

    function creativeSection() {
      var s = section("Werbemittel", "Aus Cover und Titel, direkt im Browser erzeugt. Kostet nichts.");
      data.links.forEach(function (l) { linkSel.appendChild(h("option", { value: l.id, text: (l.title || l.slug) + (l.artist ? " – " + l.artist : "") })); });
      var styleSel = h("select", { onchange: function (e) { style = e.target.value; draw(); } }, STYLES.map(function (x) { return h("option", { value: x[0], text: x[1] }); }));
      [badge, title, artist, cta].forEach(function (el) { el.addEventListener("input", draw); });
      linkSel.addEventListener("change", pick);
      s.appendChild(h("div", { class: "grid2" }, field("Release", linkSel), field("Stil", styleSel), field("Zeile oben", badge), field("Knopftext", cta), field("Titel", title), field("Artist", artist)));
      s.appendChild(h("div", { class: "ad-previews" }, FORMATS.map(function (f) {
        canvases[f.key] = h("canvas", { "aria-label": "Vorschau " + f.label });
        return h("figure", null, canvases[f.key], h("button", { type: "button", class: "btn small", text: f.label + " laden", onclick: function () { if (img) download(f); } }));
      })));
      return s;
    }

    function accountSection() {
      var a = data.account || {};
      var s = section("Meta-Werbekonto", data.account ? "Verbunden. Das Token wird verschlüsselt gespeichert." : "Noch nicht verbunden.");
      var acc = input(a.ad_account_id, { inputmode: "numeric" }), page = input(a.page_id, { inputmode: "numeric" }), ig = input(a.instagram_id, { inputmode: "numeric" }),
        dsa = input(a.dsa_name, { maxlength: 100 }), token = input("", { type: "password", autocomplete: "off", placeholder: a.has_token ? "gespeichert – leer lassen" : "" });
      var btn = h("button", { type: "button", class: "btn primary", text: "Prüfen und speichern", onclick: function () {
        busy(btn, api(path, { method: "PUT", body: { ad_account_id: acc.value, page_id: page.value, instagram_id: ig.value, dsa_name: dsa.value, token: token.value } })
          .then(function (r) { toast("Verbunden mit " + r.name); load(); }));
      } });
      var d = h("details", { class: "more", open: !data.account }, h("summary", { text: data.account ? "Zugang ändern" : "Zugang eintragen" }),
        h("div", { class: "grid2" }, field("Werbekonto-ID", acc), field("Facebook-Seiten-ID", page), field("Instagram-Konto-ID (optional)", ig),
          field("Werbetreibender und Zahler", dsa, "Firmenname, den Meta bei EU-Anzeigen anzeigt."), field("Systemnutzer-Token", token, "Berechtigungen ads_management, pages_show_list, pages_read_engagement.")),
        btn);
      s.appendChild(d);
      return s;
    }

    function campaignSection() {
      var s = section("Kampagne anlegen", "Wird immer pausiert angelegt. Ausgegeben wird erst, wenn du sie im Meta Werbeanzeigenmanager startest. Bild: Feed 4:5 von oben.");
      var headline = input("", { maxlength: 80 }), text = h("textarea", { rows: 3, maxlength: 500 }),
        goal = h("select", null, data.pixel ? h("option", { value: "conversions", text: "Klicks auf Streaming (über den Pixel)" }) : null, h("option", { value: "traffic", text: "Link-Klicks (Traffic)" })),
        budget = input("5", { type: "number", min: 1, max: data.max_daily, step: "0.5" }), ageMin = input("18", { type: "number", min: 18, max: 65 }), ageMax = input("45", { type: "number", min: 18, max: 65 });
      var boxes = data.countries.map(function (c) {
        var cb = h("input", { type: "checkbox", value: c }); cb.checked = c === "DE";
        return { cb: cb, el: h("label", { class: "check" }, cb, h("span", { text: NAMES[c] || c })) };
      });
      feed = function (l) {
        headline.value = (l.title || "") + (l.artist ? " – " + l.artist : "");
        text.value = "Neu: " + (l.title || "") + (l.artist ? " von " + l.artist : "") + ". Jetzt bei deinem Dienst hören.";
      };
      var btn = h("button", { type: "button", class: "btn primary", text: "Pausiert anlegen", onclick: function () {
        if (!img) return toast("Erst ein Release wählen", "err");
        busy(btn, api(path + "/campaigns", { method: "POST", body: {
          link_id: link.id, goal: goal.value, daily_budget: budget.value, age_min: ageMin.value, age_max: ageMax.value,
          countries: boxes.filter(function (b) { return b.cb.checked; }).map(function (b) { return b.cb.value; }),
          headline: headline.value, text: text.value, image: canvases.feed.toDataURL("image/jpeg", 0.9),
        } }).then(function () { toast("Kampagne pausiert angelegt"); load(); }));
      } });
      s.appendChild(h("div", { class: "grid2" }, field("Ziel", goal), field("Tagesbudget (" + data.account.currency + ")", budget, "Höchstens " + data.max_daily + " pro Tag."), field("Alter von", ageMin), field("Alter bis", ageMax)));
      s.appendChild(field("Länder", h("div", { class: "ad-countries" }, boxes.map(function (b) { return b.el; }))));
      s.appendChild(field("Überschrift", headline));
      s.appendChild(field("Anzeigentext", text));
      s.appendChild(btn);
      return s;
    }

    function rulesSection() {
      var a = data.account;
      var s = section("Budgetsteuerung", "Pausiert nur Kampagnen, die hier angelegt wurden. Erhöht nie ein Budget und startet nie etwas. Prüfung stündlich, Ausgaben können die Grenze bis dahin leicht überschreiten.");
      var per = input(a.max_cost_per_fan, { type: "number", step: "0.05", min: 0.05 }), min = input(a.min_spend, { type: "number", step: "1", min: 1 }), total = input(a.max_total, { type: "number", step: "1", min: 1 });
      var auto = h("input", { type: "checkbox" }); auto.checked = !!a.auto_pause;
      var out = h("ul", { class: "ad-results" });
      var save = h("button", { type: "button", class: "btn primary", text: "Regeln speichern", onclick: function () {
        busy(save, api(path + "/rules", { method: "PUT", body: { max_cost_per_fan: per.value, min_spend: min.value, max_total: total.value, auto_pause: auto.checked } }).then(function () { toast("Gespeichert"); load(); }));
      } });
      var check = h("button", { type: "button", class: "btn", text: "Jetzt prüfen (ändert nichts)", onclick: function () {
        busy(check, api(path + "/check", { method: "POST", body: {} }).then(function (r) {
          out.textContent = "";
          r.results.forEach(function (x) {
            var c = data.campaigns.filter(function (y) { return y.id === x.id; })[0] || {};
            out.appendChild(h("li", { text: (c.name || x.id) + ": " + (x.error || (x.reason + (x.would_pause ? " → würde pausiert" : ""))) }));
          });
          if (!r.results.length) out.appendChild(h("li", { text: "Noch keine Kampagne angelegt." }));
        }));
      } });
      s.appendChild(h("div", { class: "grid2" }, field("Höchstkosten je Fan", per, "Fan = Person, die nach der Anzeige auf einen Dienst klickt."), field("Urteil erst ab Ausgabe von", min), field("Gesamtbudget je Kampagne", total)));
      s.appendChild(h("label", { class: "check" }, auto, h("span", { text: "Automatisch pausieren" })));
      s.appendChild(h("div", { class: "ad-actions" }, save, check));
      s.appendChild(out);
      return s;
    }

    function listSection() {
      var s = section("Kampagnen und Protokoll");
      if (!data.campaigns.length) s.appendChild(h("p", { class: "muted", text: "Noch keine Kampagne." }));
      data.campaigns.forEach(function (c) {
        var btn = h("button", { type: "button", class: "btn small", text: "Pausieren", onclick: function () {
          busy(btn, api(path + "/campaigns/" + c.id + "/pause", { method: "POST", body: {} }).then(function () { toast("Pausiert"); load(); }));
        } });
        s.appendChild(h("div", { class: "ad-row" },
          h("div", null, h("b", { text: c.name }), h("small", { class: "muted", text: c.status + " · " + c.daily_budget + " pro Tag · ausgegeben " + c.spend + " · " + c.fans + " Fans" })),
          c.status === "PAUSED" ? null : btn));
      });
      if (data.log.length) s.appendChild(h("ul", { class: "ad-results" }, data.log.map(function (e) {
        return h("li", { text: new Date(e.ts).toLocaleString("de-DE") + " · " + e.action + (e.detail ? " · " + e.detail : "") });
      })));
      return s;
    }

    function show() {
      root.textContent = "";
      if (!data.links.length) { root.appendChild(h("p", { class: "muted", text: "Noch kein veröffentlichter Link mit Cover." })); return; }
      var selected = linkSel.value;
      linkSel.textContent = ""; feed = null;
      root.appendChild(creativeSection());
      if (!data.ready) root.appendChild(h("p", { class: "muted", text: "Kampagnen und Budgetsteuerung brauchen noch die Datenbank-Migration 018." }));
      else {
        root.appendChild(accountSection());
        if (data.account) { root.appendChild(campaignSection()); root.appendChild(rulesSection()); root.appendChild(listSection()); }
      }
      if (selected) linkSel.value = selected;
      pick();
    }
    function load() { return api(path).then(function (d) { data = d; show(); }).catch(onError); }
    load();
  };
})();
