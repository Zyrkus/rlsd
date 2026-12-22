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
  // Titel auf höchstens zwei Zeilen verteilen, erst dann kürzen
  function wrap(x, text, weight, size, min, max) {
    var one = fit(x, text, weight, size, size - 12, max);
    if (one.text === text) return [one];
    var words = text.split(/\s+/), best = null;
    x.font = weight + " " + size + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    for (var i = 1; i < words.length; i++) {
      var l = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      var w = Math.max(x.measureText(l[0]).width, x.measureText(l[1]).width);
      if (!best || w < best.w) best = { l: l, w: w };
    }
    if (!best) return [fit(x, text, weight, size, min, max)];
    var parts = best.l.map(function (t) { return fit(x, t, weight, size, min, max); });
    var small = Math.min(parts[0].size, parts[1].size);
    return best.l.map(function (t) { return fit(x, t, weight, small, small, max); });
  }
  function render(canvas, fmt, img, o) {
    canvas.width = fmt.w; canvas.height = fmt.h;
    var x = canvas.getContext("2d"), p = palette(o.style, img), W = fmt.w, H = fmt.h;
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    var lines = [];
    var add = function (t, weight, color) { lines.push({ text: t.text, size: t.size, weight: weight, color: color }); };
    if (o.badge) add(fit(x, o.badge, 600, 38, 28, W - 140), 600, p.sub);
    if (o.title) wrap(x, o.title, 800, 78, 48, W - 140).forEach(function (t) { add(t, 800, p.ink); });
    if (o.artist) add(fit(x, o.artist, 500, 48, 32, W - 140), 500, p.sub);
    var btn = o.cta ? fit(x, o.cta, 700, 42, 30, W - 300) : null;
    var textH = lines.reduce(function (n, l) { return n + l.size * 1.28; }, o.badge ? 12 : 0) + (btn ? 118 : 0);
    var avail = H - fmt.top - fmt.bottom, pad = 56;
    var size = Math.min(W - 2 * 90, avail - textH - 3 * pad);
    var y = fmt.top + Math.max(pad, (avail - size - pad - textH) / 2);
    var side = Math.min(img.naturalWidth, img.naturalHeight);
    x.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, (W - size) / 2, y, size, size);
    y += size + pad;
    x.textAlign = "center"; x.textBaseline = "top";
    var font = function (w, s) { return w + " " + s + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"; };
    lines.forEach(function (l) {
      x.font = font(l.weight, l.size); x.fillStyle = l.color; x.fillText(l.text, W / 2, y); y += l.size * 1.28 + (l === lines[0] && o.badge ? 12 : 0);
    });
    if (btn) {
      x.font = font(700, btn.size);
      var bw = x.measureText(btn.text).width + 110, bh = 92;
      y += 26;
      x.fillStyle = p.btn; x.beginPath(); x.roundRect((W - bw) / 2, y, bw, bh, 46); x.fill();
      x.fillStyle = p.btnInk; x.textBaseline = "middle"; x.fillText(btn.text, W / 2, y + bh / 2 + 2);
    }
  }

  var STATUS = { ACTIVE: "Läuft", PAUSED: "Pausiert", ARCHIVED: "Archiviert", DELETED: "Gelöscht", IN_PROCESS: "Wird geprüft", WITH_ISSUES: "Problem bei Meta" };
  var MAIN_COUNTRIES = ["DE", "AT", "CH"];
  var TABS = [["creative", "1 · Werbemittel"], ["campaign", "2 · Kampagne"], ["budget", "3 · Budget"]];

  window.rlsdAds = function (root, ws, ui) {
    var h = ui.h, api = ui.api, toast = ui.toast, onError = ui.onError;
    var path = "workspaces/" + encodeURIComponent(ws.slug) + "/ads";
    var data = null, link = null, img = null, style = "color", tab = "creative";
    var canvases = {}, adPreview = null, fields = {}, panels = {}, tabButtons = {}, onPick = null;

    function field(label, input, hint) { return h("label", { class: "field" }, h("span", { class: "ad-label", text: label }), input, hint ? h("span", { class: "hint-text", text: hint }) : null); }
    function input(value, attrs, key) { var el = h("input", attrs || {}); el.value = value == null ? "" : value; if (key) fields[key] = el; return el; }
    function section(title, note) { return h("section", { class: "ad-section" }, h("h2", { text: title }), note ? h("p", { class: "muted small", text: note }) : null); }
    function money(v) { return new Intl.NumberFormat("de-DE", { style: "currency", currency: (data.account || {}).currency || "EUR" }).format(Number(v) || 0); }
    // Knopf sperren, solange die Anfrage läuft; bei Fehlern das betroffene Feld markieren
    function busy(btn, run) {
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = "Bitte warten …";
      Object.keys(fields).forEach(function (k) { fields[k].removeAttribute("aria-invalid"); });
      return run().catch(function (err) {
        var el = err.field && fields[err.field];
        if (el) {
          var fold = el.closest("details"); if (fold) fold.open = true;
          el.setAttribute("aria-invalid", "true"); el.focus(); el.scrollIntoView({ block: "center" });
        }
        onError(err);
      }).then(function () { btn.disabled = false; btn.textContent = label; });
    }

    var badge = input("Jetzt überall hören", { maxlength: 40 }), title = input("", { maxlength: 60 }), artist = input("", { maxlength: 60 }), cta = input("Jetzt anhören", { maxlength: 24 });
    var linkSel = h("select", { "aria-label": "Release" });

    function draw() {
      if (!img) return;
      FORMATS.forEach(function (f) { render(canvases[f.key], f, img, { style: style, badge: badge.value.trim(), title: title.value.trim(), artist: artist.value.trim(), cta: cta.value.trim() }); });
      copyPreview();
    }
    function copyPreview() {
      if (!adPreview || !img) return;
      var c = canvases.feed;
      adPreview.width = c.width; adPreview.height = c.height;
      adPreview.getContext("2d").drawImage(c, 0, 0);
    }
    function pick() {
      link = data.links.filter(function (l) { return l.id === linkSel.value; })[0];
      if (!link) return;
      title.value = link.title || ""; artist.value = link.artist || "";
      if (onPick) onPick(link);
      img = null;
      var next = new Image(), wanted = link.id;
      next.onload = function () { if (link.id === wanted) { img = next; draw(); } };
      next.onerror = function () { toast("Cover konnte nicht geladen werden", "err"); };
      next.src = link.cover;
    }
    function download(f) {
      if (!img) return toast("Das Cover lädt noch", "err");
      var name = link.slug + "-" + f.key + ".jpg";
      canvases[f.key].toBlob(function (blob) {
        var a = h("a", { href: URL.createObjectURL(blob), download: name });
        document.body.appendChild(a); a.click(); a.remove();
      }, "image/jpeg", 0.92);
    }
    function show(key) {
      tab = key;
      TABS.forEach(function (t) {
        var on = t[0] === key;
        panels[t[0]].hidden = !on;
        tabButtons[t[0]].classList.toggle("active", on);
        tabButtons[t[0]].setAttribute("aria-selected", on ? "true" : "false");
      });
      if (key === "campaign") copyPreview();
    }
    function nextButton(text, key) { return h("button", { type: "button", class: "btn", text: text, onclick: function () { show(key); window.scrollTo(0, 0); } }); }

    function creativePanel(el) {
      var s = section("Werbemittel", "Aus Cover und Titel, direkt im Browser erzeugt. Kostet nichts.");
      data.links.forEach(function (l) { linkSel.appendChild(h("option", { value: l.id, text: (l.title || l.slug) + (l.artist ? " – " + l.artist : "") })); });
      var styleSel = h("select", { onchange: function (e) { style = e.target.value; draw(); } }, STYLES.map(function (x) { return h("option", { value: x[0], text: x[1] }); }));
      styleSel.value = style;
      s.appendChild(h("div", { class: "ad-grid" }, field("Release", linkSel), field("Stil", styleSel)));
      s.appendChild(h("div", { class: "ad-previews" }, FORMATS.map(function (f) {
        canvases[f.key] = h("canvas", { "aria-label": "Vorschau " + f.label });
        return h("figure", null, canvases[f.key], h("button", { type: "button", class: "btn small", title: f.label + " herunterladen", text: "↓ " + f.label, onclick: function () { download(f); } }));
      })));
      s.appendChild(h("details", { class: "more" }, h("summary", { text: "Texte ändern" }),
        h("div", { class: "ad-grid" }, field("Zeile oben", badge), field("Knopftext", cta), field("Titel", title), field("Artist", artist))));
      s.appendChild(h("div", { class: "ad-actions" },
        h("button", { type: "button", class: "btn primary", text: "Alle 3 herunterladen", onclick: function () { if (!img) return download(FORMATS[0]); FORMATS.forEach(download); } }),
        nextButton("Weiter zur Kampagne →", "campaign")));
      el.appendChild(s);
    }

    function accountSection() {
      var a = data.account || {};
      var s = section("Meta-Werbekonto", data.account ? "Verbunden (Konto " + a.ad_account_id + "). Das Token ist verschlüsselt gespeichert." : "Einmal je Workspace verbinden. Danach kannst du Kampagnen anlegen.");
      var acc = input(a.ad_account_id, { inputmode: "numeric", placeholder: "nur Ziffern" }, "ad_account_id"),
        page = input(a.page_id, { inputmode: "numeric", placeholder: "nur Ziffern" }, "page_id"),
        ig = input(a.instagram_id, { inputmode: "numeric" }, "instagram_id"),
        dsa = input(a.dsa_name, { maxlength: 100, placeholder: "z. B. Muster GmbH" }, "dsa_name"),
        token = input("", { type: "password", autocomplete: "off", placeholder: a.has_token ? "gespeichert – leer lassen" : "" }, "token");
      var btn = h("button", { type: "button", class: "btn primary", text: "Prüfen und speichern", onclick: function () {
        busy(btn, function () {
          return api(path, { method: "PUT", body: { ad_account_id: acc.value, page_id: page.value, instagram_id: ig.value, dsa_name: dsa.value, token: token.value } })
            .then(function (r) { toast("Verbunden mit " + r.name); return load(); });
        });
      } });
      var help = h("ol", { class: "ad-help" },
        h("li", null, h("a", { href: "https://developers.facebook.com/apps/creation", target: "_blank", rel: "noopener", text: "Meta-App anlegen" }), " (Marketing API), Datenschutz-URL eintragen, auf „Live“ stellen."),
        h("li", null, "In den ", h("a", { href: "https://business.facebook.com/settings", target: "_blank", rel: "noopener", text: "Business-Einstellungen" }), " einen Systemnutzer anlegen und App, Werbekonto und Seite zuweisen."),
        h("li", { text: "Token erzeugen mit ads_management, pages_show_list, pages_read_engagement." }));
      s.appendChild(h("details", { class: "more", open: !data.account }, h("summary", { text: data.account ? "Zugang ändern" : "Zugang eintragen" }),
        h("details", { class: "more" }, h("summary", { text: "Woher bekomme ich das?" }), help),
        h("div", { class: "ad-grid" }, field("Werbekonto-ID", acc), field("Facebook-Seiten-ID", page), field("Instagram-Konto-ID (optional)", ig),
          field("Werbetreibender und Zahler", dsa, "Zeigt Meta bei EU-Anzeigen an."), field("Systemnutzer-Token", token)),
        btn));
      return s;
    }

    function campaignPanel(el) {
      el.appendChild(accountSection());
      if (!data.account) return;
      var s = section("Kampagne anlegen", "Wird immer pausiert angelegt. Geld fließt erst, wenn du sie im Werbeanzeigenmanager startest.");
      var headline = input("", { maxlength: 80 }, "headline"), text = h("textarea", { rows: 3, maxlength: 500 }),
        goal = h("select", null, data.pixel ? h("option", { value: "conversions", text: "Klicks auf Streaming (über den Pixel)" }) : null, h("option", { value: "traffic", text: "Link-Klicks (Traffic)" })),
        budget = input("5", { type: "number", min: 1, max: data.max_daily, step: "0.5", inputmode: "decimal" }, "daily_budget"),
        ageMin = input("18", { type: "number", min: 18, max: 65 }), ageMax = input("45", { type: "number", min: 18, max: 65 });
      fields.text = text; fields.goal = goal;
      var boxes = data.countries.map(function (c) {
        var cb = h("input", { type: "checkbox", value: c }); cb.checked = c === "DE";
        return { code: c, cb: cb, el: h("label", { class: "check" }, cb, h("span", { text: NAMES[c] || c })) };
      });
      fields.countries = boxes[0].cb;
      var pickBoxes = function (main) { return boxes.filter(function (b) { return (MAIN_COUNTRIES.indexOf(b.code) >= 0) === main; }).map(function (b) { return b.el; }); };
      onPick = function (l) {
        headline.value = (l.title || "") + (l.artist ? " – " + l.artist : "");
        text.value = "Neu: " + (l.title || "") + (l.artist ? " von " + l.artist : "") + ". Jetzt bei deinem Dienst hören.";
      };
      adPreview = h("canvas", { class: "ad-thumb", "aria-label": "Bild der Anzeige" });
      var btn = h("button", { type: "button", class: "btn primary", text: "Pausiert anlegen", onclick: function () {
        if (!img) return toast("Das Cover lädt noch", "err");
        busy(btn, function () {
          return api(path + "/campaigns", { method: "POST", body: {
            link_id: link.id, goal: goal.value, daily_budget: budget.value, age_min: ageMin.value, age_max: ageMax.value,
            countries: boxes.filter(function (b) { return b.cb.checked; }).map(function (b) { return b.code; }),
            headline: headline.value, text: text.value, image: canvases.feed.toDataURL("image/jpeg", 0.9),
          } }).then(function () { toast("Kampagne pausiert angelegt"); return load(); });
        });
      } });
      s.appendChild(h("div", { class: "ad-compose" },
        h("figure", null, adPreview, h("button", { type: "button", class: "linklike small", text: "Bild ändern", onclick: function () { show("creative"); } })),
        h("div", null, field("Überschrift", headline), field("Anzeigentext", text))));
      s.appendChild(h("div", { class: "ad-grid" },
        field("Ziel", goal, data.pixel ? null : "Für Streaming-Klicks fehlt der Meta Pixel unter Tracking."),
        field("Tagesbudget in " + data.account.currency, budget, "1 bis " + data.max_daily + " pro Tag."),
        h("div", { class: "ad-pair" }, field("Alter von", ageMin), field("Alter bis", ageMax))));
      s.appendChild(h("div", { class: "field" }, h("span", { class: "ad-label", text: "Länder" }),
        h("div", { class: "ad-countries" }, pickBoxes(true)),
        h("details", { class: "more" }, h("summary", { text: "Weitere Länder" }), h("div", { class: "ad-countries" }, pickBoxes(false)))));
      s.appendChild(btn);
      el.appendChild(s);
      el.appendChild(listSection());
    }

    function listSection() {
      var s = section("Deine Kampagnen");
      if (!data.campaigns.length) { s.appendChild(h("p", { class: "muted", text: "Noch keine. Die erste legst du oben an." })); return s; }
      s.appendChild(h("p", { class: "small" }, h("a", { href: "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=" + encodeURIComponent(data.account.ad_account_id), target: "_blank", rel: "noopener", text: "Zum Starten im Werbeanzeigenmanager öffnen ↗" })));
      data.campaigns.forEach(function (c) {
        var btn = h("button", { type: "button", class: "btn small", text: "Pausieren", onclick: function () {
          busy(btn, function () { return api(path + "/campaigns/" + c.id + "/pause", { method: "POST", body: {} }).then(function () { toast("Pausiert"); return load(); }); });
        } });
        s.appendChild(h("div", { class: "ad-row" },
          h("div", null, h("b", { text: c.name }),
            h("small", { class: "muted", text: (STATUS[c.status] || c.status) + " · " + money(c.daily_budget) + " pro Tag · " + money(c.spend) + " ausgegeben · " + c.fans + (c.fans === 1 ? " Fan" : " Fans") })),
          c.status === "PAUSED" ? null : btn));
      });
      return s;
    }

    function budgetPanel(el) {
      if (!data.account) {
        el.appendChild(h("p", { class: "muted", text: "Zuerst unter „2 · Kampagne“ das Werbekonto verbinden." }));
        el.appendChild(nextButton("Zum Werbekonto →", "campaign"));
        return;
      }
      var a = data.account;
      var s = section("Budgetsteuerung", "Pausiert nur Kampagnen aus diesem Tool. Erhöht nie ein Budget und startet nie etwas. Prüfung stündlich, die Grenze kann bis dahin leicht überschritten werden.");
      var num = function (v, step, key) { return input(v, { type: "number", step: step, min: step, inputmode: "decimal" }, key); };
      var per = num(a.max_cost_per_fan, "0.05", "max_cost_per_fan"), min = num(a.min_spend, "1", "min_spend"), total = num(a.max_total, "1", "max_total");
      var auto = h("input", { type: "checkbox" }); auto.checked = !!a.auto_pause;
      var out = h("ul", { class: "ad-results", "aria-live": "polite" });
      var save = h("button", { type: "button", class: "btn primary", text: "Regeln speichern", onclick: function () {
        busy(save, function () { return api(path + "/rules", { method: "PUT", body: { max_cost_per_fan: per.value, min_spend: min.value, max_total: total.value, auto_pause: auto.checked } }).then(function () { toast("Gespeichert"); return load(); }); });
      } });
      var check = h("button", { type: "button", class: "btn", text: "Jetzt prüfen (ändert nichts)", onclick: function () {
        busy(check, function () {
          return api(path + "/check", { method: "POST", body: {} }).then(function (r) {
            out.textContent = "";
            r.results.forEach(function (x) {
              var c = data.campaigns.filter(function (y) { return y.id === x.id; })[0] || {};
              out.appendChild(h("li", { text: (c.name || x.id) + ": " + (x.error || (x.reason + (x.would_pause ? " → würde pausiert" : ""))) }));
            });
            if (!r.results.length) out.appendChild(h("li", { text: "Noch keine Kampagne angelegt." }));
          });
        });
      } });
      s.appendChild(h("div", { class: "ad-grid" },
        field("Höchstkosten je Fan (" + a.currency + ")", per, "Fan = klickt nach der Anzeige auf einen Dienst."),
        field("Erst urteilen ab Ausgabe (" + a.currency + ")", min),
        field("Höchstausgabe je Kampagne (" + a.currency + ")", total)));
      s.appendChild(h("label", { class: "check" }, auto, h("span", { text: "Automatisch pausieren, wenn eine Regel greift" })));
      s.appendChild(h("div", { class: "ad-actions" }, save, check));
      s.appendChild(out);
      el.appendChild(s);
      if (data.log.length) {
        var l = section("Protokoll");
        l.appendChild(h("ul", { class: "ad-results" }, data.log.map(function (e) {
          return h("li", { text: new Date(e.ts).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) + " · " + e.action + (e.detail ? " · " + e.detail : "") });
        })));
        el.appendChild(l);
      }
    }

    function build() {
      root.textContent = "";
      if (!data.links.length) {
        root.appendChild(h("p", { class: "muted", text: "Für Werbung brauchst du einen veröffentlichten Link mit Cover." }));
        root.appendChild(h("a", { class: "btn primary", href: "#/w/" + ws.slug + "/new", text: "+ Link anlegen" }));
        return;
      }
      var selected = linkSel.value;
      linkSel.textContent = ""; onPick = null; adPreview = null; fields = {};
      var bar = h("div", { class: "tabs ad-tabs", role: "tablist" }, TABS.map(function (t) {
        tabButtons[t[0]] = h("button", { type: "button", class: "tab", role: "tab", text: t[1], onclick: function () { show(t[0]); } });
        return tabButtons[t[0]];
      }));
      root.appendChild(bar);
      TABS.forEach(function (t) { panels[t[0]] = h("div", { role: "tabpanel" }); root.appendChild(panels[t[0]]); });
      creativePanel(panels.creative);
      if (data.ready) { campaignPanel(panels.campaign); budgetPanel(panels.budget); }
      else [panels.campaign, panels.budget].forEach(function (p) { p.appendChild(h("p", { class: "muted", text: "Dafür fehlt noch die Datenbank-Migration 018." })); });
      if (selected) linkSel.value = selected;
      show(tab);
      pick();
    }
    linkSel.addEventListener("change", pick);
    [badge, title, artist, cta].forEach(function (el) { el.addEventListener("input", draw); });
    function load() { return api(path).then(function (d) { data = d; build(); }).catch(onError); }
    load();
  };
})();
