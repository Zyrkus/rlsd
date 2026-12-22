// Werbung (nur Superadmin): Werbemittel aus Cover und Titel, Kampagnen als pausierte Entwürfe, Budgetregeln.
// Die Bilder entstehen im Browser (Canvas), ohne Kosten und ohne fremde Dienste.
(function () {
  "use strict";
  var FORMATS = [
    { key: "feed", label: "Feed 4:5", w: 1080, h: 1350, top: 0, bottom: 0 },
    { key: "portrait", label: "Post 3:4", w: 1080, h: 1440, top: 0, bottom: 0 },
    // Story/Reel: Metas Schutzzonen (oben 14 %, unten 35 %, seitlich 6 %), dort liegen Name, Text und Knöpfe der App
    { key: "story", label: "Story 9:16", w: 1080, h: 1920, top: 270, bottom: 672 },
  ];
  var LAYOUTS = [["center", "Cover mittig"], ["full", "Bild groß"], ["poster", "Poster"]];
  var BACKGROUNDS = [["color", "Coverfarbe"], ["blur", "Unscharf"], ["dark", "Dunkel"], ["light", "Hell"]];
  var FONTS = [["sans", "Modern"], ["serif", "Klassisch"]];
  var SIZES = [[0.85, "Klein"], [1, "Normal"], [1.2, "Groß"]];
  var FAMILY = { sans: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif", serif: "Georgia, 'Times New Roman', serif" };
  var SWATCHES = ["#FFFFFF", "#14161C", "#5B5BF7", "#FF4D8D", "#F97316", "#10B981", "#0EA5E9", "#FACC15"];
  var NAMES = { DE: "Deutschland", AT: "Österreich", CH: "Schweiz", NL: "Niederlande", BE: "Belgien", LU: "Luxemburg", FR: "Frankreich", IT: "Italien", ES: "Spanien", PT: "Portugal", PL: "Polen", CZ: "Tschechien", DK: "Dänemark", SE: "Schweden", NO: "Norwegen", FI: "Finnland", IE: "Irland", GB: "Großbritannien", US: "USA" };

  function mainColor(img) {
    var c = document.createElement("canvas"); c.width = c.height = 24;
    var x = c.getContext("2d"); x.drawImage(img, 0, 0, 24, 24);
    var d = x.getImageData(0, 0, 24, 24).data, r = 0, g = 0, b = 0, n = 0;
    for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return [r / n, g / n, b / n].map(Math.round);
  }
  // Helligkeit 0–255 einer #rrggbb-Farbe
  function lum(hex) { var n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); }
  function palette(bg, img, accent) {
    var p;
    if (bg === "light") p = { bg: "#f4f2ee", ink: "#14161c", sub: "#5b6070", btn: "#14161c" };
    else if (bg === "dark" || bg === "blur") p = { bg: "#0d0f14", ink: "#ffffff", sub: "rgba(255,255,255,.8)", btn: "#ffffff" };
    else {
      // Coverfarbe abgedunkelt, damit weiße Schrift immer lesbar bleibt
      var m = mainColor(img), l = (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) || 1, f = Math.min(1, 62 / l);
      p = { bg: "rgb(" + m.map(function (v) { return Math.round(v * f); }).join(",") + ")", ink: "#ffffff", sub: "rgba(255,255,255,.78)", btn: "#ffffff" };
    }
    if (accent) p.btn = accent;
    p.btnInk = lum(p.btn) > 150 ? "#14161c" : "#ffffff";
    return p;
  }
  // Bild formatfüllend (cover) oder vollständig (contain) in ein Rechteck zeichnen
  function place(x, img, rx, ry, rw, rh, contain) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var k = (contain ? Math.min : Math.max)(rw / iw, rh / ih);
    if (contain) return x.drawImage(img, rx + (rw - iw * k) / 2, ry + (rh - ih * k) / 2, iw * k, ih * k);
    x.drawImage(img, (iw - rw / k) / 2, (ih - rh / k) / 2, rw / k, rh / k, rx, ry, rw, rh);
  }
  // Weichzeichnen durch Verkleinern und Vergrößern (ctx.filter gibt es in Safari nicht)
  function blurred(x, img, W, H) {
    var small = document.createElement("canvas"); small.width = Math.round(W / 40); small.height = Math.round(H / 40);
    place(small.getContext("2d"), img, 0, 0, small.width, small.height);
    var mid = document.createElement("canvas"); mid.width = small.width * 4; mid.height = small.height * 4;
    var mx = mid.getContext("2d"); mx.imageSmoothingQuality = "high"; mx.drawImage(small, 0, 0, mid.width, mid.height);
    x.imageSmoothingQuality = "high"; x.drawImage(mid, -20, -20, W + 40, H + 40);
    x.fillStyle = "rgba(10,12,18,.45)"; x.fillRect(0, 0, W, H);
  }
  // Text einpassen: erst verkleinern, dann mit … kürzen
  function fit(x, text, weight, size, min, max, family) {
    var font = function (s) { return weight + " " + s + "px " + family; };
    x.font = font(size);
    while (size > min && x.measureText(text).width > max) { size -= 2; x.font = font(size); }
    while (text.length > 1 && x.measureText(text).width > max) text = text.slice(0, -2) + "…";
    return { text: text, size: size };
  }
  // Titel auf höchstens zwei Zeilen verteilen, erst dann kürzen
  function wrap(x, text, weight, size, min, max, family) {
    var one = fit(x, text, weight, size, size - 12, max, family);
    if (one.text === text) return [one];
    var words = text.split(/\s+/), best = null;
    x.font = weight + " " + size + "px " + family;
    for (var i = 1; i < words.length; i++) {
      var l = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      var w = Math.max(x.measureText(l[0]).width, x.measureText(l[1]).width);
      if (!best || w < best.w) best = { l: l, w: w };
    }
    if (!best) return [fit(x, text, weight, size, min, max, family)];
    var parts = best.l.map(function (t) { return fit(x, t, weight, size, min, max, family); });
    var small = Math.min(parts[0].size, parts[1].size);
    return best.l.map(function (t) { return fit(x, t, weight, small, small, max, family); });
  }

  // Textblock (Zeile oben, Titel, Artist, Knopf, Dienst-Logos) vorbereiten: Höhe messen, später zeichnen
  function textBlock(x, o, p, max, left) {
    // Textgröße: alles gemeinsam vergrößern oder verkleinern, der Umbruch rechnet die neue Breite mit
    var f = o.textScale || 1;
    if (f !== 1) {
      var t = textBlock(x, Object.assign({}, o, { textScale: 1 }), p, max / f, left);
      return { height: t.height * f, draw: function (ax, y) { x.save(); x.scale(f, f); t.draw(ax / f, y / f); x.restore(); } };
    }
    var family = FAMILY[o.font] || FAMILY.sans, lines = [];
    var add = function (t, weight, color, gap) { lines.push({ text: t.text, size: t.size, weight: weight, color: color, gap: gap || 0 }); };
    if (o.badge) add(fit(x, o.badge, 600, 38, 28, max, family), 600, p.sub, 12);
    if (o.title) wrap(x, o.title, 800, 78, 48, max, family).forEach(function (t) { add(t, 800, p.ink); });
    if (o.artist) add(fit(x, o.artist, 500, 48, 32, max, family), 500, p.sub);
    var btn = o.cta ? fit(x, o.cta, 700, 42, 30, Math.min(max, 700), family) : null;
    var icons = o.icons || [];
    var height = lines.reduce(function (n, l) { return n + l.size * 1.28 + l.gap; }, 0) + (btn ? 118 : 0) + (icons.length ? 82 : 0);
    return { height: height, draw: function (ax, y) {
      x.textAlign = left ? "left" : "center"; x.textBaseline = "top";
      lines.forEach(function (l) {
        x.font = l.weight + " " + l.size + "px " + family; x.fillStyle = l.color; x.fillText(l.text, ax, y); y += l.size * 1.28 + l.gap;
      });
      if (btn) {
        x.font = "700 " + btn.size + "px " + family;
        var bw = x.measureText(btn.text).width + 110, bh = 92, bx = left ? ax : ax - bw / 2;
        y += 26;
        x.fillStyle = p.btn; x.beginPath(); x.roundRect(bx, y, bw, bh, 46); x.fill();
        x.fillStyle = p.btnInk; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(btn.text, bx + bw / 2, y + bh / 2 + 2);
        y += bh;
      }
      if (icons.length) {
        var s = 46, step = 82, total = step * (icons.length - 1) + s, ix = left ? ax : ax - total / 2;
        y += 34;
        x.fillStyle = p.ink;
        icons.forEach(function (d) { x.save(); x.translate(ix, y); x.scale(s / 24, s / 24); x.fill(new Path2D(d)); x.restore(); ix += step; });
      }
    } };
  }

  // o: { layout, bg, accent, font, badge, title, artist, cta, icons, photo, finished }
  function render(canvas, fmt, cover, o) {
    canvas.width = fmt.w; canvas.height = fmt.h;
    var x = canvas.getContext("2d"), W = fmt.w, H = fmt.h;
    // Fertige Anzeige (z. B. aus Canva): ganz zeigen, Ränder mit dem unscharfen Bild füllen
    if (o.finished && o.photo) { blurred(x, o.photo, W, H); place(x, o.photo, 0, 0, W, H, true); return; }
    var art = o.photo || cover, pad = 56, p = palette(o.bg, art, o.accent);
    // Rand oben und unten nur ohne Schutzzone, sonst ist der Abstand schon drin
    var edges = fmt.top ? 0 : 2 * pad;
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    if (o.layout === "full") {
      var t = textBlock(x, o, p, W - 140);
      // Mit Schutzzone endet der Text genau an ihrer Kante, auch wenn er hoch ist
      var panel = fmt.bottom ? t.height + pad + fmt.bottom : Math.min(H * 0.62, t.height + 2 * pad);
      var ah = H - panel;
      if (W / ah > (fmt.top ? 1.1 : 1.6)) {
        // Breite Fläche (z. B. Story mit Schutzzone): Cover ganz zeigen statt anzuschneiden
        x.save(); x.beginPath(); x.rect(0, 0, W, ah); x.clip(); blurred(x, art, W, H); x.restore();
        place(x, art, 0, 0, W, ah, true);
      } else place(x, art, 0, 0, W, ah);
      if (o.bg === "blur") { x.save(); x.beginPath(); x.rect(0, H - panel, W, panel); x.clip(); blurred(x, art, W, H); x.restore(); }
      t.draw(W / 2, H - panel + pad);
      return;
    }
    if (o.bg === "blur") blurred(x, art, W, H);
    if (o.layout === "poster") {
      // Linksbündig: Cover oben breit, Text darunter
      var tl = textBlock(x, o, p, W - 180, true);
      var room = H - fmt.top - fmt.bottom;
      var sz = Math.min(W - 180, room - tl.height - (edges ? edges + pad : pad));
      var top = fmt.top + Math.max(edges ? pad : 0, (room - sz - pad - tl.height) / 2);
      place(x, art, 90, top, sz, sz);
      tl.draw(90, top + sz + pad);
      return;
    }
    var tc = textBlock(x, o, p, W - 140);
    var avail = H - fmt.top - fmt.bottom;
    var size = Math.min(W - 2 * 90, avail - tc.height - (edges ? edges + pad : pad));
    var y = fmt.top + Math.max(edges ? pad : 0, (avail - size - pad - tc.height) / 2);
    place(x, art, (W - size) / 2, y, size, size);
    tc.draw(W / 2, y + size + pad);
  }

  // Fertige Vorlagen: ein Tipp setzt Layout, Farben und Texte
  var TEMPLATES = [
    { key: "freitag", name: "Neu am Freitag", layout: "center", bg: "blur", font: "sans", accent: "", badge: "Neu am Freitag", cta: "Jetzt anhören" },
    { key: "draussen", name: "Jetzt draußen", layout: "full", bg: "color", font: "sans", accent: "#FFFFFF", badge: "Jetzt draußen", cta: "Jetzt streamen" },
    { key: "single", name: "Neue Single", layout: "poster", bg: "light", font: "serif", accent: "#14161C", badge: "Neue Single", cta: "Reinhören" },
    { key: "nachts", name: "Nachts", layout: "center", bg: "dark", font: "sans", accent: "#FACC15", badge: "Jetzt überall hören", cta: "Jetzt anhören" },
  ];
  // Schutzzone nur in der Vorschau, nie im Bild: rot ist, was die App verdecken kann
  function zoneBox(h, cls, bottom, children) {
    return h("div", { class: "zonebox " + cls }, children, h("span", { class: "zone", style: "bottom:" + bottom + "%", "aria-hidden": "true" }));
  }
  function zoneToggle(h, target) {
    var box = h("input", { type: "checkbox" });
    box.addEventListener("change", function () { target.classList.toggle("zones-on", box.checked); });
    return h("label", { class: "check" }, box, h("span", { text: "Schutzzone zeigen" }));
  }
  var DRAW = { palette: palette, place: place, blurred: blurred, textBlock: textBlock, zoneBox: zoneBox, zoneToggle: zoneToggle };
  // auch für die Teilen-Karte (share.js)
  window.rlsdDraw = DRAW;

  var STATUS = { ACTIVE: "Läuft", PAUSED: "Pausiert", ARCHIVED: "Archiviert", DELETED: "Gelöscht", IN_PROCESS: "Wird geprüft", WITH_ISSUES: "Problem bei Meta" };
  var MAIN_COUNTRIES = ["DE", "AT", "CH"];
  var TABS = [["creative", "1 · Werbemittel"], ["campaign", "2 · Kampagne"], ["budget", "3 · Budget"]];

  window.rlsdAds = function (root, ws, ui) {
    var h = ui.h, api = ui.api, toast = ui.toast, onError = ui.onError;
    var path = "workspaces/" + encodeURIComponent(ws.slug) + "/ads";
    var data = null, link = null, img = null, tab = "creative";
    // Design-Wahl je Workspace in diesem Browser merken
    var PREF = "rlsd.ads." + ws.slug, design = { layout: "center", bg: "color", accent: "", font: "sans", icons: false, video: "cover", bars: false, vbg: "cover", vblur: 2, vdim: 1, vfade: 0, vposx: 1, vposy: 1, tsize: 1, vsize: 1 };
    try { var saved = JSON.parse(localStorage.getItem(PREF) || "{}"); Object.keys(design).forEach(function (k) { if (typeof saved[k] === typeof design[k]) design[k] = saved[k]; }); } catch (e) { /* egal */ }
    var photo = null, finished = false, credit = null, videoPhoto = null;
    var syncs = [], templateCanvases = [], styleCanvases = [];
    // Kurzvideo: hochgeladener Song, laufende Wiedergabe und fertige Aufnahme
    var audio = null, audioContext = null, playing = null, clip = null, videoCanvas = null, onClip = null, silent = false;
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

    function iconsOf(l) {
      var seen = {};
      return (l.link_destinations || []).map(function (d) { return d.service; }).filter(function (k) {
        if (seen[k] || k === "custom" || !(ui.services[k] || {}).icon || ui.services[k].group === "social") return false;
        return (seen[k] = true);
      }).slice(0, 6).map(function (k) { return ui.services[k].icon; });
    }
    // Dienste mit Name und Zeichen für den Stil „Linkseite“
    function servicesOf(l) {
      var seen = {};
      return (l.link_destinations || []).map(function (d) { return d.service; }).filter(function (k) {
        if (seen[k] || k === "custom" || !(ui.services[k] || {}).label || ui.services[k].group === "social") return false;
        return (seen[k] = true);
      }).slice(0, 3).map(function (k) { return { label: ui.services[k].label, icon: ui.services[k].icon }; });
    }
    function videoBg() { return { bg: design.vbg, blur: design.vblur, dim: design.vdim, fade: design.vfade, posx: design.vposx, posy: design.vposy, photo: videoPhoto }; }
    function draw() {
      if (!img || !link) return;
      var o = { layout: design.layout, bg: design.bg, accent: design.accent, font: design.font, textScale: design.tsize, icons: design.icons ? iconsOf(link) : [], photo: photo, finished: finished,
        badge: badge.value.trim(), title: title.value.trim(), artist: artist.value.trim(), cta: cta.value.trim() };
      FORMATS.forEach(function (f) { render(canvases[f.key], f, img, o); });
      copyPreview();
      o.video = design.video; o.textScale = design.vsize; o.bars = design.bars; o.services = servicesOf(link); o.videoBg = videoBg();
      if (videoCanvas && !playing && window.rlsdVideo) window.rlsdVideo.still(DRAW, videoCanvas, img, o, silent);
      drawStyles(o);
    }
    // Kleine Standbilder zur Stil-Wahl beim Kurzvideo
    function drawStyles(o) {
      if (!styleCanvases.length) return;
      var full = document.createElement("canvas");
      styleCanvases.forEach(function (c) {
        window.rlsdVideo.still(DRAW, full, img, Object.assign({}, o, { video: c.getAttribute("data-style") }), silent);
        c.width = 216; c.height = 384;
        c.getContext("2d").drawImage(full, 0, 0, 216, 384);
      });
    }
    function options() {
      return { video: design.video, bars: design.bars, services: servicesOf(link), videoBg: videoBg(), textScale: design.vsize, layout: "center", bg: design.bg, accent: design.accent, font: design.font, icons: design.icons ? iconsOf(link) : [], photo: photo,
        badge: badge.value.trim(), title: title.value.trim(), artist: artist.value.trim(), cta: cta.value.trim() };
    }
    // Für die anonyme Design-Statistik: was gerade eingestellt ist
    function imageUses() {
      var t = TEMPLATES.filter(function (t) { return t.layout === design.layout && t.bg === design.bg && t.font === design.font && t.accent === design.accent; })[0];
      var picture = photo ? (finished ? "fertig" : credit ? "stock" : "eigen") : "cover";
      if (picture === "fertig") return [["bild", picture]];
      return [["vorlage", t ? t.key : "eigen"], ["layout", design.layout], ["hintergrund", design.bg], ["schrift", design.font], ["bild", picture], ["text", sizeName(design.tsize)]];
    }
    function sizeName(v) { return v < 1 ? "klein" : v > 1 ? "gross" : "normal"; }
    function videoUses() {
      var uses = [["video_stil", design.video], ["video_ton", silent ? "stumm" : "song"], ["video_text", sizeName(design.vsize)]];
      if (design.video !== "full") uses.push(["video_hintergrund", design.vbg]);
      if (!silent && ["cover", "vinyl", "full"].indexOf(design.video) >= 0) uses.push(["video_balken", design.bars ? "an" : "aus"]);
      return uses;
    }
    function track(uses) { if (ui.track) ui.track(uses); }
    function stopPlaying() { if (playing) playing.stop(); playing = null; }
    // Nach jeder Änderung passt das aufgenommene Video nicht mehr
    function dropClip() { stopPlaying(); if (clip) { clip = null; if (onClip) onClip(); } }
    function drawTemplates() {
      templateCanvases.forEach(function (c, i) {
        var t = TEMPLATES[i], full = document.createElement("canvas");
        render(full, FORMATS[0], img, { layout: t.layout, bg: t.bg, font: t.font, accent: t.accent, badge: t.badge, cta: t.cta, title: title.value.trim(), artist: artist.value.trim(), icons: [], photo: photo });
        c.width = 216; c.height = 270; c.getContext("2d").drawImage(full, 0, 0, 216, 270);
      });
    }
    function applyTemplate(t) {
      ["layout", "bg", "font", "accent"].forEach(function (k) { design[k] = t[k]; });
      badge.value = t.badge; cta.value = t.cta; finished = false;
      syncs.forEach(function (f) { f(); });
      change("layout", t.layout);
    }
    function change(key, value) {
      dropClip();
      design[key] = value;
      try { localStorage.setItem(PREF, JSON.stringify(design)); } catch (e) { /* egal */ }
      draw();
    }
    // Auswahlknöpfe wie im Link-Editor
    function choice(label, key, options) {
      var box = h("div", { class: "segmented", role: "group", "aria-label": label }, options.map(function (o) {
        return h("button", { type: "button", class: design[key] === o[0] ? "on" : "", text: o[1], onclick: function (e) {
          box.querySelectorAll("button").forEach(function (b) { b.classList.remove("on"); });
          e.currentTarget.classList.add("on"); change(key, o[0]);
        } });
      }));
      syncs.push(function () { box.querySelectorAll("button").forEach(function (b, i) { b.classList.toggle("on", options[i][0] === design[key]); }); });
      return h("div", { class: "field" }, h("span", { class: "ad-label", text: label }), box);
    }
    function accentField() {
      var custom = h("input", { type: "color", value: design.accent || "#ffffff", "aria-label": "Eigene Farbe" });
      var auto = h("button", { type: "button", class: "btn small", text: "Automatisch", onclick: function () { change("accent", ""); } });
      custom.addEventListener("input", function () { change("accent", custom.value); });
      var page = h("button", { type: "button", class: "btn small", text: "Wie Linkseite", onclick: function () {
        var a = link && link.theme && link.theme.accent;
        if (!a) return toast("Die Linkseite hat keine eigene Akzentfarbe", "err");
        change("accent", a);
      } });
      return h("div", { class: "field" }, h("span", { class: "ad-label", text: "Knopffarbe" }),
        h("div", { class: "swatches" }, SWATCHES.map(function (c) {
          return h("button", { type: "button", class: "swatch", style: "background:" + c + ";border:1px solid var(--line)", title: c, "aria-label": "Farbe " + c, onclick: function () { change("accent", c); } });
        }), custom),
        h("div", { class: "ad-mini" }, auto, page));
    }
    function loadImage(src, done, fail) {
      var next = new Image();
      next.onload = function () { done(next); };
      next.onerror = function () { toast(fail, "err"); };
      next.src = src;
    }

    // Eigenes Bild (Foto oder fertiger Entwurf aus Canva) und Stock-Fotos. Eigene Dateien bleiben im Browser.
    function imageSection() {
      var file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
      var status = h("p", { class: "muted small" }), mode = h("input", { type: "checkbox" });
      var remove = h("button", { type: "button", class: "btn small", text: "Bild entfernen", onclick: function () { setPhoto(null, ""); } });
      var modeRow = h("label", { class: "check" }, mode, h("span", { text: "Das ist schon die fertige Anzeige (keine Texte darüberlegen)" }));
      function setPhoto(image, label, by) {
        photo = image; credit = by || null; if (!image) { finished = false; mode.checked = false; }
        status.textContent = image ? label : "Noch kein eigenes Bild, es wird das Cover verwendet.";
        if (credit) status.appendChild(h("a", { href: credit, target: "_blank", rel: "noopener", text: " Auf Pexels ansehen ↗" }));
        remove.hidden = modeRow.hidden = !image;
        dropClip(); draw();
        if (img) drawTemplates();
      }
      mode.addEventListener("change", function () { finished = mode.checked; draw(); });
      file.addEventListener("change", function () {
        var f = file.files[0]; if (!f) return;
        var url = URL.createObjectURL(f);
        loadImage(url, function (im) { setPhoto(im, "Eigenes Bild: " + f.name); }, "Dieses Bild kann nicht gelesen werden");
        file.value = "";
      });
      var q = h("input", { type: "search", placeholder: "z. B. Konzert, Nacht, Meer", "aria-label": "Stock-Fotos suchen" });
      var hits = h("div", { class: "ad-stock", "aria-live": "polite" });
      var go = h("button", { type: "button", class: "btn", text: "Suchen", onclick: search });
      q.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); search(); } });
      function search() {
        if (!q.value.trim()) return q.focus();
        busy(go, function () {
          return api(path + "/stock?q=" + encodeURIComponent(q.value.trim())).then(function (r) {
            hits.textContent = "";
            if (!r.configured) {
              hits.appendChild(h("p", { class: "muted small" }, "Dafür fehlt noch ein kostenloser ",
                h("a", { href: "https://www.pexels.com/api/", target: "_blank", rel: "noopener", text: "Pexels-Schlüssel" }),
                ". In Cloudflare beim Projekt rlsd als Secret PEXELS_API_KEY eintragen und neu deployen."));
              return;
            }
            if (!r.photos.length) hits.appendChild(h("p", { class: "muted small", text: "Nichts gefunden. Probiere ein anderes Wort." }));
            r.photos.forEach(function (ph) {
              hits.appendChild(h("button", { type: "button", title: "Foto von " + ph.by, onclick: function () {
                loadImage(ph.full, function (im) { setPhoto(im, "Foto von " + ph.by + " (Pexels).", ph.url); }, "Foto konnte nicht geladen werden");
              } }, h("img", { src: ph.thumb, alt: ph.alt || "Foto von " + ph.by, loading: "lazy" })));
            });
          });
        });
      }
      var box = h("div", { class: "ad-block" }, h("h3", { text: "Eigenes Bild, Canva oder Stock-Foto" }),
        h("div", { class: "ad-mini" },
          h("button", { type: "button", class: "btn", text: "Bild hochladen", onclick: function () { file.click(); } }),
          h("a", { class: "btn", href: "https://www.canva.com/", target: "_blank", rel: "noopener", text: "Canva öffnen ↗" }),
          remove, file),
        h("p", { class: "hint-text", text: "Aus Canva: als PNG herunterladen und hier hochladen. Am besten 1080 × 1350." }),
        status, modeRow,
        h("div", { class: "ad-search" }, q, go),
        h("p", { class: "hint-text" }, "Fotos von ", h("a", { href: "https://www.pexels.com", target: "_blank", rel: "noopener", text: "Pexels" }), "."),
        hits);
      setPhoto(photo, "Eigenes Bild gewählt.", credit);
      return box;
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
      img = null; dropClip();
      var next = new Image(), wanted = link.id;
      next.onload = function () { if (link.id === wanted) { img = next; draw(); drawTemplates(); } };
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
      if (key !== "creative") stopPlaying();
      TABS.forEach(function (t) {
        var on = t[0] === key;
        panels[t[0]].hidden = !on;
        tabButtons[t[0]].classList.toggle("active", on);
        tabButtons[t[0]].setAttribute("aria-selected", on ? "true" : "false");
      });
      if (key === "campaign") copyPreview();
    }
    function nextButton(text, key) { return h("button", { type: "button", class: "btn", text: text, onclick: function () { show(key); window.scrollTo(0, 0); } }); }

    // Am Rechner links die Einstellungen, rechts die Vorschauen. Das Kurzvideo ist ein eigenes Feld darunter.
    function creativePanel(el) {
      var s = section("Werbemittel", "Aus Cover und Titel, direkt im Browser erzeugt. Kostet nichts.");
      data.links.forEach(function (l) { linkSel.appendChild(h("option", { value: l.id, text: (l.title || l.slug) + (l.artist ? " – " + l.artist : "") })); });
      templateCanvases = [];
      var templates = h("div", { class: "ad-templates" }, TEMPLATES.map(function (t) {
        var c = h("canvas", { "aria-hidden": "true" }); templateCanvases.push(c);
        return h("button", { type: "button", onclick: function () { if (img) applyTemplate(t); } }, c, h("span", { text: t.name }));
      }));
      var head = h("div", { class: "ad-head" }, field("Release", linkSel), h("div", { class: "field" }, h("span", { class: "ad-label", text: "Vorlage" }), templates));
      var previews = h("div", { class: "ad-previews" }, FORMATS.map(function (f) {
        canvases[f.key] = h("canvas", { "aria-label": "Vorschau " + f.label });
        return h("figure", null, f.bottom ? zoneBox(h, "fill", 35, canvases[f.key]) : canvases[f.key], h("button", { type: "button", class: "btn small", title: f.label + " herunterladen", text: "↓ " + f.label, onclick: function () { download(f); if (img) track(imageUses()); } }));
      }));
      var output = h("div", { class: "ad-output" }, previews);
      output.appendChild(zoneToggle(h, output));
      output.appendChild(h("div", { class: "ad-actions" },
        h("button", { type: "button", class: "btn primary", text: "Alle 3 herunterladen", onclick: function () { if (!img) return download(FORMATS[0]); FORMATS.forEach(download); track(imageUses()); } }),
        nextButton("Weiter zur Kampagne →", "campaign")));
      var icons = h("input", { type: "checkbox" }); icons.checked = design.icons;
      icons.addEventListener("change", function () { change("icons", icons.checked); });
      var edit = h("div", { class: "ad-edit" },
        h("div", { class: "ad-grid" }, field("Titel", title), field("Artist", artist), field("Zeile oben", badge), field("Knopftext", cta)),
        h("div", { class: "ad-block" }, h("h3", { text: "Design" }),
          h("div", { class: "ad-design" }, choice("Layout", "layout", LAYOUTS), choice("Hintergrund", "bg", BACKGROUNDS), choice("Schrift", "font", FONTS), choice("Textgröße", "tsize", SIZES), accentField()),
          h("label", { class: "check" }, icons, h("span", { text: "Logos der Dienste zeigen" }))),
        imageSection());
      s.appendChild(head);
      s.appendChild(edit);
      el.appendChild(h("div", { class: "ad-studio" },
        h("div", { class: "ad-left" }, s),
        h("div", { class: "ad-right" }, output)));
      el.appendChild(videoSection());
    }

    function videoSection() {
      var s = section("Kurzvideo 9:16", "Bewegtes Cover, mit deinem Song oder ohne Ton. Entsteht im Browser und kostet nichts.");
      s.className = "ad-section ad-videocard";
      if (!window.rlsdVideo || !window.rlsdVideo.type()) { s.appendChild(h("p", { class: "muted", text: "Dieser Browser kann keine Videos aufnehmen. Nimm aktuelles Safari oder Chrome." })); return s; }
      videoCanvas = h("canvas", { class: "ad-video", "aria-label": "Vorschau Kurzvideo" });
      var file = h("input", { type: "file", accept: "audio/*", hidden: true }), name = h("p", { class: "muted small", text: "Noch kein Song gewählt." });
      var start = input("30", { type: "number", min: 0, step: 1, inputmode: "numeric" }), length = h("select", null, [["6", "6 Sekunden"], ["10", "10 Sekunden"], ["15", "15 Sekunden"], ["30", "30 Sekunden"]].map(function (o) { return h("option", { value: o[0], text: o[1] }); }));
      length.value = "15";
      var rights = h("input", { type: "checkbox" });
      var status = h("p", { class: "muted small", "aria-live": "polite" }), player = h("video", { class: "ad-video", controls: true, playsinline: true, hidden: true });
      var listen = h("button", { type: "button", class: "btn", text: "Vorschau mit Ton", onclick: function () { run(false); } });
      var record = h("button", { type: "button", class: "btn primary", text: "Video erstellen", onclick: function () { run(true); } });
      var songBox = h("div", null,
        h("button", { type: "button", class: "btn", text: "Song wählen", onclick: function () { file.click(); } }), file, name);
      var rightsBox = h("label", { class: "check" }, rights, h("span", { text: "Wir haben die Werberechte an diesem Song." }));
      var silentHint = h("p", { class: "muted small", text: "Zum selbst Posten: Video in Instagram hochladen und dort den Sound aus der Bibliothek wählen." });
      var startField = field("Ab Sekunde", start);
      var soundBox = h("div", { class: "segmented", role: "group", "aria-label": "Ton" }, [[false, "Mit eigenem Song"], [true, "Ohne Ton"]].map(function (o) {
        return h("button", { type: "button", class: silent === o[0] ? "on" : "", text: o[1], onclick: function (e) {
          soundBox.querySelectorAll("button").forEach(function (b) { b.classList.remove("on"); });
          e.currentTarget.classList.add("on");
          silent = o[0]; dropClip(); mode(); draw();
        } });
      }));
      var stop = h("button", { type: "button", class: "btn", text: "Stopp", hidden: true, onclick: function () { stopPlaying(); } });
      var save = h("button", { type: "button", class: "btn", text: "Video herunterladen", hidden: true, onclick: function () {
        var a = h("a", { href: clip.url, download: link.slug + "-video." + (clip.blob.type === "video/mp4" ? "mp4" : "webm") });
        document.body.appendChild(a); a.click(); a.remove();
        track(videoUses());
      } });
      var share = h("button", { type: "button", class: "btn", text: "Teilen oder aufs Handy sichern", hidden: true, onclick: function () {
        navigator.share({ files: [clipFile()] }).then(function () { track(videoUses()); }).catch(function () { /* abgebrochen */ });
      } });
      function clipFile() { return new File([clip.blob], link.slug + "-video." + (clip.blob.type === "video/mp4" ? "mp4" : "webm"), { type: clip.blob.type }); }
      var bars = h("input", { type: "checkbox" }); bars.checked = design.bars;
      bars.addEventListener("change", function () { change("bars", bars.checked); });
      var barsBox = h("label", { class: "check" }, bars, h("span", { text: "Pegelbalken zum Takt zeigen" }));
      var back = backgroundPicker();
      function mode() {
        back.hidden = design.video === "full";
        songBox.hidden = rightsBox.hidden = startField.hidden = silent;
        barsBox.hidden = silent || ["cover", "vinyl", "full"].indexOf(design.video) < 0;
        silentHint.hidden = !silent;
        listen.textContent = silent || !audio ? "Vorschau" : "Vorschau mit Ton";
      }
      // Zeigt je nach Stand Zeichenfläche oder fertiges Video
      onClip = function () {
        player.hidden = save.hidden = !clip; videoCanvas.hidden = !!clip;
        share.hidden = !(clip && navigator.canShare && navigator.canShare({ files: [clipFile()] }));
        if (clip) player.src = clip.url; else { player.removeAttribute("src"); status.textContent = ""; }
      };
      function running(on) { stop.hidden = !on; listen.disabled = record.disabled = on; }
      function run(rec) {
        if (!img) return toast("Das Cover lädt noch", "err");
        var mute = silent || (!rec && !audio);
        if (!mute && !audio) return toast("Erst einen Song wählen oder „Ohne Ton“ nehmen", "err");
        if (!silent && rec && !rights.checked) { rights.focus(); return toast("Bitte die Werberechte am Song bestätigen", "err"); }
        var from = 0;
        if (!mute) {
          from = Math.max(0, Math.min(Number(start.value) || 0, Math.max(0, audio.duration - Number(length.value))));
          start.value = Math.floor(from);
          audioContext.resume();
        }
        dropClip();
        running(true);
        var wanted = link.id;
        var current = playing = window.rlsdVideo.play(DRAW, videoCanvas, img, options(), mute ? null : audio, {
          context: audioContext, start: from, seconds: Number(length.value), record: rec,
          progress: function (v) { if (rec) status.textContent = "Aufnahme läuft, " + Math.round(v * 100) + " %. Diesen Tab offen lassen."; },
        });
        current.done.then(function (blob) {
          running(false);
          if (playing === current) playing = null;
          if (rec && blob && link.id === wanted) {
            window.rlsdVideo.still(DRAW, videoCanvas, img, options(), silent);
            clip = { blob: blob, url: URL.createObjectURL(blob), thumb: videoCanvas.toDataURL("image/jpeg", 0.85) };
            onClip();
            status.textContent = "Fertig, " + (blob.size / 1e6).toFixed(1).replace(".", ",") + " MB" + (blob.type === "video/mp4" ? " (MP4)." : " (WebM). Instagram nimmt nur MP4: erstelle es dafür in Safari oder aktuellem Chrome.");
          } else if (rec) status.textContent = "Aufnahme abgebrochen.";
          draw();
        });
      }
      file.addEventListener("change", function () {
        var f = file.files[0]; if (!f) return;
        file.value = "";
        dropClip(); audio = null; mode(); name.textContent = "Lade " + f.name + " …";
        audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
        f.arrayBuffer().then(function (buf) { return audioContext.decodeAudioData(buf); }).then(function (decoded) {
          audio = decoded; mode();
          var sec = Math.floor(decoded.duration % 60);
          name.textContent = f.name + " (" + Math.floor(decoded.duration / 60) + ":" + (sec < 10 ? "0" : "") + sec + ")";
        }).catch(function () { name.textContent = "Diese Datei kann nicht gelesen werden. Nimm MP3, WAV oder M4A."; });
      });
      s.appendChild(h("div", { class: "ad-videobox" },
        h("div", { class: "ad-vprev" }, zoneBox(h, "fit", 35, [videoCanvas, player]), zoneToggle(h, s)),
        h("div", null,
          stylePicker(mode), back, choice("Textgröße", "vsize", SIZES), soundBox, silentHint, songBox,
          h("div", { class: "ad-pair" }, startField, field("Länge", length)),
          barsBox, rightsBox,
          h("div", { class: "ad-actions" }, record, listen, stop, save, share), status)));
      mode();
      return s;
    }
    // Hintergrund des Kurzvideos, gleiche Auswahl und Regler wie bei der Teilen-Karte
    function backgroundPicker() {
      var share = window.rlsdShare;
      function seg(label, options, key, after) {
        var box = h("div", { class: "segmented", role: "group", "aria-label": label }, options.map(function (o) {
          return h("button", { type: "button", class: design[key] === o[0] ? "on" : "", text: o[1], onclick: function (e) {
            box.querySelectorAll("button").forEach(function (b) { b.classList.remove("on"); });
            e.currentTarget.classList.add("on");
            change(key, o[0]);
            if (after) after(o[0]);
          } });
        }));
        return box;
      }
      var file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
      var pickPhoto = h("button", { type: "button", class: "btn small", onclick: function () { file.click(); } });
      var effects = h("div", { class: "ad-fx" }, share.EFFECTS.map(function (f) {
        return h("div", { class: "field" }, h("span", { class: "ad-label", text: f[1] }), seg(f[1], f[2].map(function (t, i) { return [i, t]; }), "v" + f[0]));
      }));
      function sync() {
        pickPhoto.hidden = design.vbg !== "image";
        pickPhoto.textContent = videoPhoto ? "Anderes Foto wählen" : "Foto wählen";
        effects.hidden = !(design.vbg === "cover" || (design.vbg === "image" && videoPhoto));
      }
      file.addEventListener("change", function () {
        var f = file.files[0]; if (!f) return;
        var url = URL.createObjectURL(f);
        file.value = "";
        loadImage(url, function (im) { videoPhoto = im; dropClip(); sync(); draw(); }, "Dieses Bild kann nicht gelesen werden");
      });
      var box = h("div", { class: "field ad-vbg" }, h("span", { class: "ad-label", text: "Hintergrund" }),
        seg("Hintergrund", share.BACKGROUNDS, "vbg", function (v) { sync(); if (v === "image" && !videoPhoto) file.click(); }), pickPhoto, file, effects);
      sync();
      return box;
    }
    function stylePicker(changed) {
      styleCanvases = [];
      var box = h("div", { class: "ad-templates", role: "group", "aria-label": "Stil" }, window.rlsdVideo.styles.map(function (v) {
        var c = h("canvas", { "aria-hidden": "true", "data-style": v[0] }); styleCanvases.push(c);
        return h("button", { type: "button", "aria-pressed": String(design.video === v[0]), onclick: function (e) {
          box.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
          e.currentTarget.setAttribute("aria-pressed", "true");
          change("video", v[0]);
          changed();
        } }, c, h("span", { text: v[1] }));
      }));
      return h("div", { class: "field ad-styles" }, h("span", { class: "ad-label", text: "Stil" }), box);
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

    // Video zu Meta hochladen und warten, bis es dort verarbeitet ist
    function uploadClip(btn, c) {
      btn.textContent = "Video wird hochgeladen …";
      var check = function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || "Fehler " + res.status); return d; }); };
      return fetch("/api/admin/" + path + "/video", { method: "POST", credentials: "same-origin", headers: { "Content-Type": c.blob.type }, body: c.blob }).then(check).then(function (up) {
        var tries = 0;
        var wait = function () {
          btn.textContent = "Meta verarbeitet das Video …";
          return api(path + "/video/" + up.id).then(function (st) {
            if (st.ready) return up.id;
            if (st.error) throw new Error("Meta konnte das Video nicht verarbeiten.");
            if (++tries > 40) throw new Error("Meta braucht länger als gewohnt. Bitte in ein paar Minuten noch einmal.");
            return new Promise(function (r) { setTimeout(r, 3000); }).then(wait);
          });
        };
        return wait();
      });
    }

    function campaignPanel(panel) {
      var el = h("div", null);
      panel.appendChild(el);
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
      var media = h("select", null, h("option", { value: "image", text: "Bild (Feed 4:5)" }), h("option", { value: "video", text: "Kurzvideo (9:16)" }));
      var mediaHint = h("span", { class: "hint-text" });
      media.addEventListener("change", function () { mediaHint.textContent = media.value === "video" && !clip ? "Erst unter „1 · Werbemittel“ ein Video erstellen." : ""; });
      var btn = h("button", { type: "button", class: "btn primary", text: "Pausiert anlegen", onclick: function () {
        if (!img) return toast("Das Cover lädt noch", "err");
        var video = media.value === "video";
        if (video && !clip) return toast("Erst ein Kurzvideo erstellen", "err");
        busy(btn, function () {
          var body = {
            link_id: link.id, goal: goal.value, daily_budget: budget.value, age_min: ageMin.value, age_max: ageMax.value,
            countries: boxes.filter(function (b) { return b.cb.checked; }).map(function (b) { return b.code; }),
            headline: headline.value, text: text.value, image: video ? clip.thumb : canvases.feed.toDataURL("image/jpeg", 0.9),
          };
          return (video ? uploadClip(btn, clip) : Promise.resolve(null)).then(function (id) {
            if (id) body.video_id = id;
            return api(path + "/campaigns", { method: "POST", body: body });
          }).then(function () { track(video ? videoUses() : imageUses()); toast("Kampagne pausiert angelegt"); return load(); });
        });
      } });
      s.appendChild(h("div", { class: "ad-compose" },
        h("figure", null, adPreview, h("button", { type: "button", class: "linklike small", text: "Bild ändern", onclick: function () { show("creative"); } })),
        h("div", null, field("Überschrift", headline), field("Anzeigentext", text))));
      s.appendChild(h("div", { class: "ad-grid" },
        h("label", { class: "field" }, h("span", { class: "ad-label", text: "Anzeige mit" }), media, mediaHint),
        field("Ziel", goal, data.pixel ? null : "Für Streaming-Klicks fehlt der Meta Pixel unter Tracking."),
        field("Tagesbudget in " + data.account.currency, budget, "1 bis " + data.max_daily + " pro Tag."),
        h("div", { class: "ad-pair" }, field("Alter von", ageMin), field("Alter bis", ageMax))));
      s.appendChild(h("div", { class: "field" }, h("span", { class: "ad-label", text: "Länder" }),
        h("div", { class: "ad-countries" }, pickBoxes(true)),
        h("details", { class: "more" }, h("summary", { text: "Weitere Länder" }), h("div", { class: "ad-countries" }, pickBoxes(false)))));
      s.appendChild(btn);
      el.appendChild(s);
      panel.appendChild(h("div", null, listSection()));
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
      dropClip(); linkSel.textContent = ""; onPick = null; adPreview = null; fields = {}; syncs = []; videoCanvas = null; onClip = null;
      var bar = h("div", { class: "tabs ad-tabs", role: "tablist" }, TABS.map(function (t) {
        tabButtons[t[0]] = h("button", { type: "button", class: "tab", role: "tab", text: t[1], onclick: function () { show(t[0]); } });
        return tabButtons[t[0]];
      }));
      root.appendChild(bar);
      TABS.forEach(function (t) { panels[t[0]] = h("div", { role: "tabpanel", class: "ad-panel ad-panel-" + t[0] }); root.appendChild(panels[t[0]]); });
      creativePanel(panels.creative);
      if (data.ready) { campaignPanel(panels.campaign); budgetPanel(panels.budget); }
      else [panels.campaign, panels.budget].forEach(function (p) { p.appendChild(h("p", { class: "muted", text: "Dafür fehlt noch die Datenbank-Migration 018." })); });
      if (selected) linkSel.value = selected;
      show(tab);
      pick();
    }
    linkSel.addEventListener("change", pick);
    [badge, title, artist, cta].forEach(function (el) { el.addEventListener("input", function () { dropClip(); draw(); }); });
    title.addEventListener("change", function () { if (img) drawTemplates(); });
    function load() { return api(path).then(function (d) { data = d; build(); }).catch(onError); }
    load();
  };
})();
