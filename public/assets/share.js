// Teilen-Karte: fertiges Story-Bild (9:16) und Beitragsbild (3:4) zu jedem Link, unten klein der Schriftzug RLSD. Die Adresse steht nicht im Bild, sie geht als Text mit.
// Alles entsteht im Browser (Zeichenhilfen aus ads.js), es geht nichts an fremde Dienste.
(function () {
  "use strict";
  var FORMATS = [
    // Story: Metas Schutzzonen (oben 14 %, unten 20 %, seitlich 6 %), unter dem Titel bleibt Platz für den Link-Sticker
    { key: "story", label: "Story 9:16", w: 1080, h: 1920, logo: 1500, top: 270, sticker: 170, max: 820 },
    { key: "post", label: "Beitrag 3:4", w: 1080, h: 1440, logo: 1360, top: 90, sticker: 0, max: 880 },
  ];
  var BACKGROUNDS = [["color", "Coverfarbe"], ["dark", "Dunkel"], ["light", "Hell"], ["cover", "Cover"], ["image", "Eigenes Foto"]];
  // Bei Foto-Hintergründen dieselben Regler wie im Link-Editor
  var EFFECTS = [["blur", "Unschärfe", ["Keine", "Leicht", "Stark"]], ["dim", "Abdunkeln", ["Keine", "Leicht", "Stark"]], ["fade", "Fade", ["Aus", "Nach unten"]],
    ["posy", "Position", ["Oben", "Mitte", "Unten"]], ["posx", "Seitlich", ["Links", "Mitte", "Rechts"]]];
  var STYLES = [["cover", "Cover"], ["vinyl", "Vinyl"], ["player", "Player"]];
  var SIZES = [[0.82, "Klein"], [1, "Normal"], [1.22, "Groß"]];
  var SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  function badgeFor(link) {
    if ((link.type === "release" || link.type === "prerelease") && link.release_date) {
      var today = new Date(); today = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      if (link.release_date > today) return "Ab " + link.release_date.slice(8, 10) + "." + link.release_date.slice(5, 7) + ".";
    }
    return { release: "Jetzt draußen", prerelease: "Bald", playlist: "Playlist", bio: "Alle Links", podcast: "Podcast", tour: "Live" }[link.type] || "";
  }

  // Kurztext zum Mitschicken (WhatsApp, Nachricht, Post); der Link steht darunter
  function textFor(link, url) {
    var badge = badgeFor(link), name = [link.artist, link.title || link.slug].filter(Boolean).join(" – ");
    if (link.type === "playlist" || link.type === "bio") name = link.title || link.slug || "";
    var age = link.release_date ? (Date.now() - new Date(link.release_date).getTime()) / 86400000 : 0;
    var lead = badge === "Jetzt draußen" ? (age > 30 ? "Jetzt anhören" : "Neu draußen") : badge === "Bald" ? "Bald da" : badge;
    return (lead ? lead + ": " : "") + name + "\n" + url;
  }

  // RLSD als Schriftzug wie in der Kopfzeile: fett und eng, ohne Zeichen
  function logo(x, W, y, color) {
    x.font = "800 40px " + SANS;
    if ("letterSpacing" in x) x.letterSpacing = "-0.4px";
    x.fillStyle = color; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText("RLSD", W / 2, y);
    if ("letterSpacing" in x) x.letterSpacing = "0px";
  }

  // Startwerte: eigenes Foto der Linkseite wie dort eingestellt, sonst das Cover stark unscharf,
  // damit keine angeschnittene Schrift aus dem Hintergrund durchscheint
  function startLook(link) {
    var t = link.theme || {}, level = function (v, d) { return v === 0 || v === 1 || v === 2 ? v : d; };
    if (link.share_bg && (t.bg_src === "image" || (!t.bg_src && !!t.bg_image)))
      return { bg: "image", blur: level(t.bg_blur, 0), dim: level(t.bg_dim, 1), fade: t.bg_fade ? 1 : 0, posx: 1, posy: 1 };
    return { bg: link.share_cover ? "cover" : "color", blur: 2, dim: 1, fade: 0, posx: 1, posy: 1 };
  }

  // Formatfüllend an die gewählte Stelle setzen (posx/posy: 0 links bzw. oben, 1 Mitte, 2 rechts bzw. unten)
  function cover3(x, img, W, H, posx, posy) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var k = Math.max(W / iw, H / ih);
    // Ohne Spielraum in der gewählten Richtung etwas heranzoomen, sonst hätte die Wahl keine Wirkung
    if (posx !== 1 && iw * k < W * 1.3) k = Math.max(k, W * 1.3 / iw);
    if (posy !== 1 && ih * k < H * 1.3) k = Math.max(k, H * 1.3 / ih);
    x.drawImage(img, (W - iw * k) * posx / 2, (H - ih * k) * posy / 2, iw * k, ih * k);
  }

  // Foto formatfüllend, weichgezeichnet durch Verkleinern (ctx.filter gibt es in Safari nicht), abgedunkelt, mit Fade
  function photoBackground(x, D, img, W, H, look) {
    var posx = look.posx == null ? 1 : look.posx, posy = look.posy == null ? 1 : look.posy;
    x.imageSmoothingQuality = "high";
    if (look.blur) {
      var f = look.blur === 2 ? 72 : 12;
      var small = document.createElement("canvas"); small.width = Math.round(W / f); small.height = Math.round(H / f);
      var sm = small.getContext("2d"); sm.imageSmoothingQuality = "high";
      cover3(sm, img, small.width, small.height, posx, posy);
      // In Zweierschritten vergrößern, sonst entstehen Klötze, in denen man noch Buchstaben ahnt
      while (small.width * 2 < W) {
        var next = document.createElement("canvas"); next.width = small.width * 2; next.height = small.height * 2;
        var nx = next.getContext("2d"); nx.imageSmoothingQuality = "high"; nx.drawImage(small, 0, 0, next.width, next.height);
        small = next;
      }
      x.drawImage(small, -30, -30, W + 60, H + 60);
    } else cover3(x, img, W, H, posx, posy);
    x.fillStyle = "rgba(10,12,18," + [0, 0.4, 0.65][look.dim] + ")"; x.fillRect(0, 0, W, H);
    if (look.fade) {
      var g = x.createLinearGradient(0, H * 0.35, 0, H);
      g.addColorStop(0, "rgba(10,12,18,0)"); g.addColorStop(1, "rgba(10,12,18,.92)");
      x.fillStyle = g; x.fillRect(0, H * 0.35, W, H * 0.65);
    }
  }

  // Textblock verkleinert zeichnen, damit das Cover größer werden kann
  function text(x, D, o, p, max, f) {
    var t = D.textBlock(x, { badge: o.badge, title: o.title, artist: o.artist, font: "sans" }, p, max / f);
    return { height: t.height * f, draw: function (ax, y) { x.save(); x.scale(f, f); t.draw(ax / f, y / f); x.restore(); } };
  }

  // Ohne Cover: ruhige Fläche mit dem Anfangsbuchstaben
  function placeholder(title) {
    var c = document.createElement("canvas"); c.width = c.height = 600;
    var x = c.getContext("2d");
    x.fillStyle = "#3a3d46"; x.fillRect(0, 0, 600, 600);
    x.fillStyle = "#fff"; x.font = "800 260px " + SANS; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText((title || "?").charAt(0).toUpperCase(), 300, 315);
    return c;
  }

  // Cover mit runden Ecken und weichem Schatten
  function sleeve(x, D, art, left, top, size, r) {
    x.save();
    x.shadowColor = "rgba(0,0,0,.4)"; x.shadowBlur = 50; x.shadowOffsetY = 18;
    x.fillStyle = "#000"; x.beginPath(); x.roundRect(left, top, size, size, r); x.fill();
    x.restore();
    x.save(); x.beginPath(); x.roundRect(left, top, size, size, r); x.clip();
    D.place(x, art, left, top, size, size);
    x.restore();
  }

  // Schallplatte mit dem Cover als Etikett
  function disc(x, D, art, cx, cy, r) {
    x.save();
    x.shadowColor = "rgba(0,0,0,.4)"; x.shadowBlur = 50; x.shadowOffsetY = 18;
    x.fillStyle = "#0a0a0a"; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    x.restore();
    x.lineWidth = 2; x.strokeStyle = "rgba(255,255,255,.1)";
    for (var k = 0.66; k <= 0.98; k += 0.055) { x.beginPath(); x.arc(cx, cy, r * k, 0, 7); x.stroke(); }
    x.save(); x.beginPath(); x.arc(cx, cy, r * 0.62, 0, 7); x.clip();
    D.place(x, art, cx - r * 0.62, cy - r * 0.62, r * 1.24, r * 1.24);
    x.restore();
    x.fillStyle = "#0a0a0a"; x.beginPath(); x.arc(cx, cy, r * 0.035, 0, 7); x.fill();
  }

  // Fortschrittsbalken und Knöpfe wie in einem Musikplayer (nur Zierde)
  function controls(x, left, width, y) {
    x.fillStyle = "#e3e5ec"; x.beginPath(); x.roundRect(left, y, width, 8, 4); x.fill();
    x.fillStyle = "#14161c"; x.beginPath(); x.roundRect(left, y, width * 0.38, 8, 4); x.fill();
    x.beginPath(); x.arc(left + width * 0.38, y + 4, 13, 0, 7); x.fill();
    var cx = left + width / 2, cy = y + 66;
    x.beginPath(); x.arc(cx, cy, 36, 0, 7); x.fill();
    x.fillStyle = "#fff"; x.beginPath(); x.moveTo(cx - 10, cy - 16); x.lineTo(cx + 17, cy); x.lineTo(cx - 10, cy + 16); x.fill();
    x.fillStyle = "#14161c";
    [-1, 1].forEach(function (d) {
      [0, 20].forEach(function (off) {
        var sx = cx + d * (100 + off);
        x.beginPath(); x.moveTo(sx, cy - 13); x.lineTo(sx + d * 20, cy); x.lineTo(sx, cy + 13); x.fill();
      });
    });
  }

  // o: { style, textSize, bg, blur, dim, fade, photo, badge, title, artist }
  function render(canvas, fmt, cover, o) {
    var D = window.rlsdDraw, W = fmt.w, H = fmt.h;
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext("2d");
    var art = cover || placeholder(o.title);
    var back = o.bg === "image" ? o.photo : o.bg === "cover" ? cover : null;
    // Ohne Cover bzw. Foto bleibt es bei Dunkel
    var bg = o.bg === "light" ? "light" : o.bg === "color" && cover ? "color" : "dark";
    var p = D.palette(bg, cover, "");
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    if (back) photoBackground(x, D, back, W, H, o);
    // Unter dem Inhalt bleibt Platz für den Link-Sticker (Story) und den Schriftzug
    var bottom = fmt.logo - 70 - fmt.sticker, room = bottom - fmt.top, mid = fmt.top + room / 2;
    var shade = function () { if (back) { x.shadowColor = "rgba(0,0,0,.55)"; x.shadowBlur = 18; } };
    var grow = o.textSize || 1;
    if (o.style === "player") {
      var cp = { bg: "#ffffff", ink: "#14161c", sub: "#5b6070", btn: "#14161c", btnInk: "#ffffff" };
      // Text mit Rand zur Karte; in der Story bleibt Abstand zur Fläche für den Link-Sticker
      var tp = text(x, D, o, cp, 670, 0.72 * grow);
      var free = room - (fmt.sticker ? 36 : 0);
      var side = Math.min(800, free - tp.height - 40 - 28 - 140);
      var high = side + tp.height + 208, wide = Math.max(side + 80, 760), cy = fmt.top + (free - high) / 2;
      x.save();
      x.shadowColor = "rgba(0,0,0,.35)"; x.shadowBlur = 60; x.shadowOffsetY = 20;
      x.fillStyle = "#fff"; x.beginPath(); x.roundRect((W - wide) / 2, cy, wide, high, 44); x.fill();
      x.restore();
      x.save(); x.beginPath(); x.roundRect((W - side) / 2, cy + 40, side, side, 22); x.clip();
      D.place(x, art, (W - side) / 2, cy + 40, side, side);
      x.restore();
      tp.draw(W / 2, cy + 40 + side + 28);
      controls(x, (W - side) / 2, side, cy + 40 + side + 28 + tp.height + 6);
    } else {
      var t = text(x, D, o, p, W - 130, 0.85 * grow), gap = 48;
      var size = Math.min(fmt.max, room - t.height - gap);
      var y = mid - (size + gap + t.height) / 2;
      // Vinyl: Platte mittig mit rundem Cover als Etikett, wie im Kurzvideo
      if (o.style === "vinyl") disc(x, D, art, W / 2, y + size / 2, size / 2);
      else sleeve(x, D, art, (W - size) / 2, y, size, 36);
      x.save(); shade(); t.draw(W / 2, y + size + gap); x.restore();
    }
    x.save(); shade(); logo(x, W, fmt.logo, p.ink); x.restore();
  }

  // Einstellungen vom Rechner, die der QR-Code ans Handy mitgibt (nur bekannte Werte werden übernommen)
  function packLook(look, style, textSize) {
    return { s: style, t: String(textSize), bg: look.bg, e: [look.blur, look.dim, look.fade, look.posx, look.posy].join("") };
  }
  function unpackLook(q, look) {
    var out = { look: look, style: null, textSize: null };
    if (STYLES.some(function (v) { return v[0] === q.get("s"); })) out.style = q.get("s");
    SIZES.forEach(function (v) { if (String(v[0]) === q.get("t")) out.textSize = v[0]; });
    if (BACKGROUNDS.some(function (v) { return v[0] === q.get("bg"); })) look.bg = q.get("bg");
    var e = q.get("e") || "";
    if (/^[0-2]{2}[01][0-2]{2}$/.test(e)) ["blur", "dim", "fade", "posx", "posy"].forEach(function (k, i) { look[k] = Number(e[i]); });
    return out;
  }

  // ui: { h, modal, toast, copy, slugify, phoneLink?, preset? }. link: Titel, Artist, Typ, share_cover, status.
  function open(link, url, ui) {
    var h = ui.h, cover = null, photo = null, files = {}, round = 0;
    var short = url.replace(/^https?:\/\//, "");
    var look = startLook(link), style = "cover";
    try { var saved = localStorage.getItem("rlsd.share.style"); if (STYLES.some(function (v) { return v[0] === saved; })) style = saved; } catch (e) { /* egal */ }
    var textSize = 1;
    try { var kept = Number(localStorage.getItem("rlsd.share.textsize")); if (SIZES.some(function (v) { return v[0] === kept; })) textSize = kept; } catch (e) { /* egal */ }
    var preset = new URLSearchParams(ui.preset || ""), taken = unpackLook(preset, look);
    if (taken.style) style = taken.style;
    if (taken.textSize) textSize = taken.textSize;
    var badge = h("input", { maxlength: 40, placeholder: "z. B. Neue Single" });
    badge.value = preset.has("l") ? preset.get("l").slice(0, 40) : badgeFor(link);
    var message = h("textarea", { rows: 3, maxlength: 500, "aria-label": "Text zum Mitschicken" });
    message.value = preset.has("m") ? preset.get("m").slice(0, 500) : textFor(link, url);
    var ownPhoto = false, phoneUpdate = function () {};
    var canShare = false;
    try { canShare = !!navigator.canShare && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }); } catch (e) { /* kein Datei-Teilen */ }

    var views = FORMATS.map(function (f) {
      var canvas = h("canvas", { "aria-label": "Vorschau " + f.label });
      var save = h("button", { type: "button", class: "btn small" + (canShare ? "" : " primary"), text: "Herunterladen", disabled: true, onclick: function () {
        var file = files[f.key]; if (!file) return;
        var a = h("a", { href: URL.createObjectURL(file), download: file.name });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      } });
      // Direkt ans Handy-Menü (Instagram, WhatsApp …); der Link liegt dann schon in der Zwischenablage
      var send = canShare ? h("button", { type: "button", class: "btn small primary", text: "Teilen", disabled: true, onclick: function () {
        var file = files[f.key]; if (!file) return;
        // Kurztext immer mitgeben. Manche Apps lassen ihn neben einem Bild weg, dann hilft die Zwischenablage
        // (Story: nur der Link, für den Sticker).
        if (f.sticker) ui.copy(url, "Link kopiert (für den Sticker)");
        else ui.copy(message.value, "Text kopiert, falls er fehlt: einfügen");
        navigator.share({ files: [file], text: message.value }).catch(function (err) { if (err.name !== "AbortError") ui.toast("Teilen ging nicht, bitte herunterladen", "err"); });
      } }) : null;
      var el = h("figure", { class: "sharecard-item " + f.key },
        h("div", { class: "sharecard-frame" }, f.sticker ? window.rlsdDraw.zoneBox(h, "fill", 20, canvas) : canvas, f.sticker ? h("span", { class: "sharecard-sticker", text: "Platz für den Link-Sticker" }) : null),
        h("figcaption", null, h("span", { class: "muted small", text: f.label }), h("div", { class: "sharecard-buttons" }, send, save)));
      return { fmt: f, canvas: canvas, buttons: [save, send], el: el };
    });

    // Für alle, die den Link-Sticker noch nie benutzt haben
    var howto = h("details", { class: "sharecard-howto", open: true },
      h("summary", { text: "So kommt der Link in deine Instagram-Story" }),
      h("ol", null, [
        canShare ? "Bei „Story 9:16“ auf „Teilen“ tippen und Instagram wählen (Story). Der Link wird dabei schon kopiert."
          : "Am einfachsten am Handy: bei „Story 9:16“ das Bild herunterladen, oben „Link kopieren“ tippen und in Instagram eine neue Story mit dem Bild starten.",
        "In der Story oben auf das Sticker-Symbol (eckiges Gesicht) tippen und „Link“ wählen.",
        "Den Link einfügen (lange ins Feld drücken, „Einsetzen“) und auf „Fertig“ tippen.",
        "Den Sticker auf die freie Fläche unter dem Titel ziehen und die Story posten.",
      ].map(function (t) { return h("li", { text: t }); })),
      h("p", { class: "muted small", text: "Nur über den Sticker ist der Link in der Story antippbar." }));

    // Am Rechner: per QR-Code die Bilder am Handy holen und von dort posten.
    // Der Code führt auf eine Seite nur für diesen Link, ohne Anmeldung und nur kurz gültig.
    var phone = null;
    if (ui.phoneLink && link.status === "published" && typeof qrcode === "function" && window.matchMedia("(pointer: fine)").matches) {
      phone = h("div", { class: "sharecard-phone", hidden: true });
      ui.phoneLink().then(function (address) {
        var code = h("div", { class: "sharecard-qr" });
        var note = h("p", { class: "muted small" });
        phone.appendChild(code);
        phone.appendChild(h("div", null, h("b", { text: "Am Handy posten" }), note));
        // Der Code nimmt die aktuellen Einstellungen mit, deshalb nach jeder Änderung neu
        phoneUpdate = function () {
          var keep = packLook(look, style, textSize);
          var own = look.bg === "image" && ownPhoto; // ein hier gewähltes Foto bleibt in diesem Browser
          if (own) { delete keep.bg; delete keep.e; }
          if (badge.value.trim() !== badgeFor(link)) keep.l = badge.value.trim();
          if (message.value !== textFor(link, url)) keep.m = message.value;
          var qr = qrcode(0, "M"); qr.addData(address + "~" + new URLSearchParams(keep).toString()); qr.make();
          code.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); // SVG aus der Bibliothek, Inhalt = eigene Adresse
          note.textContent = "Erst oben alles einstellen, dann mit der Handy-Kamera scannen. Dort liegen die Bilder genauso fertig zum Teilen, ohne Anmeldung. Der Code gilt 30 Minuten."
            + (own ? " Dein eigenes Foto bleibt am Rechner, bitte am Handy noch einmal wählen." : "");
        };
        phoneUpdate();
        phone.hidden = false;
      }).catch(function () { /* ohne QR-Code weiter */ });
    }
    var grid = h("div", { class: "sharecard-grid" }, views.map(function (v) { return v.el; }));

    // PNGs sofort erzeugen: Teilen muss direkt im Klick passieren
    function draw() {
      var mine = ++round;
      var o = { style: style, textSize: textSize, bg: look.bg, blur: look.blur, dim: look.dim, fade: look.fade, posx: look.posx, posy: look.posy, photo: photo, badge: badge.value.trim(), title: (link.title || link.slug || "").trim(), artist: (link.artist || "").trim() };
      files = {};
      phoneUpdate();
      views.forEach(function (v) {
        render(v.canvas, v.fmt, cover, o);
        v.buttons.forEach(function (b) { if (b) b.disabled = true; });
        v.canvas.toBlob(function (blob) {
          if (mine !== round || !blob) return;
          files[v.fmt.key] = new File([blob], (ui.slugify(o.title) || "link") + "-" + v.fmt.key + ".png", { type: "image/png" });
          v.buttons.forEach(function (b) { if (b) b.disabled = false; });
        }, "image/png");
      });
    }
    function seg(label, options, current, pick) {
      var box = h("div", { class: "segmented", role: "group", "aria-label": label }, options.map(function (o) {
        return h("button", { type: "button", class: o[0] === current ? "on" : "", text: o[1], onclick: function (e) {
          box.querySelectorAll("button").forEach(function (x) { x.classList.remove("on"); });
          e.currentTarget.classList.add("on");
          pick(o[0]);
        } });
      }));
      return box;
    }
    // Eigenes Foto bleibt im Browser, es wird nirgends hochgeladen
    var file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
    var pickPhoto = h("button", { type: "button", class: "btn small", onclick: function () { file.click(); } });
    file.addEventListener("change", function () {
      var f = file.files[0]; if (!f) return;
      var src = URL.createObjectURL(f);
      load(src, function (im) { URL.revokeObjectURL(src); photo = im; ownPhoto = !!im; sync(); draw(); }, "Dieses Bild kann nicht gelesen werden");
      file.value = "";
    });
    var effects = h("div", { class: "sharecard-fx" }, EFFECTS.map(function (f) {
      return h("div", { class: "field" }, h("span", { text: f[1] }), seg(f[1], f[2].map(function (t, i) { return [i, t]; }), look[f[0]], function (v) { look[f[0]] = v; draw(); }));
    }));
    function sync() {
      pickPhoto.hidden = look.bg !== "image";
      pickPhoto.textContent = photo ? "Anderes Foto wählen" : "Foto wählen";
      effects.hidden = !(look.bg === "cover" ? link.share_cover : look.bg === "image" && photo);
    }
    var styles = h("div", { class: "sharecard-bg" }, h("span", { class: "sharecard-label", text: "Stil" }),
      seg("Stil", STYLES, style, function (v) {
        style = v;
        try { localStorage.setItem("rlsd.share.style", v); } catch (e) { /* egal */ }
        draw();
      }));
    var sizes = h("div", { class: "sharecard-bg" }, h("span", { class: "sharecard-label", text: "Textgröße" }),
      seg("Textgröße", SIZES, textSize, function (v) {
        textSize = v;
        try { localStorage.setItem("rlsd.share.textsize", v); } catch (e) { /* egal */ }
        draw();
      }));
    var looks = h("div", { class: "sharecard-bg" }, h("span", { class: "sharecard-label", text: "Hintergrund" }),
      seg("Hintergrund", BACKGROUNDS, look.bg, function (v) {
        look.bg = v; sync(); draw();
        if (v === "image" && !photo) file.click();
      }), pickPhoto, file, effects);
    function load(src, done, fail) {
      var img = new Image();
      img.onload = function () { done(img); };
      img.onerror = function () { ui.toast(fail, "err"); done(null); };
      // Nur Bilder von der eigenen Adresse lassen sich als PNG speichern (/img)
      img.crossOrigin = "anonymous";
      img.src = src;
    }
    var timer;
    badge.addEventListener("input", function () { files = {}; views.forEach(function (v) { v.buttons.forEach(function (b) { if (b) b.disabled = true; }); }); clearTimeout(timer); timer = setTimeout(draw, 250); });

    message.addEventListener("input", function () { phoneUpdate(); });

    var modal = ui.modal("Teilen", h("div", { class: "sharecard" },
      link.status === "published" ? null : h("p", { class: "sharecard-warn", text: "Dieser Link ist noch nicht live. Erst veröffentlichen, dann teilen." }),
      h("div", { class: "share" }, h("code", { text: short }), h("button", { type: "button", class: "btn small", text: "Link kopieren", onclick: function () { ui.copy(url); } })),
      h("div", { class: "sharecard-options" }, h("label", { class: "field" }, h("span", { text: "Zeile über dem Titel" }), badge), styles, sizes, looks),
      grid, window.rlsdDraw.zoneToggle(h, grid), phone, howto,
      h("div", { class: "field sharecard-text" }, h("span", { class: "sharecard-label", text: "Text zum Mitschicken" }), message,
        h("div", { class: "sharecard-buttons" },
          h("button", { type: "button", class: "btn small", text: "Text kopieren", onclick: function () { ui.copy(message.value, "Text kopiert"); } }),
          navigator.share ? h("button", { type: "button", class: "btn small", text: "Als Nachricht senden", onclick: function () {
            navigator.share({ text: message.value }).catch(function (err) { if (err.name !== "AbortError") ui.toast("Senden ging nicht, bitte kopieren", "err"); });
          } }) : null)),
      h("div", { class: "modal-actions" }, h("button", { type: "button", class: "btn", text: "Schließen", onclick: function () { modal.close(); } }))));

    sync();
    if (link.share_bg) load(link.share_bg, function (im) { if (!photo) photo = im; sync(); draw(); }, "Foto der Linkseite konnte nicht geladen werden");
    if (link.share_cover) load(link.share_cover, function (im) { cover = im; draw(); }, "Cover konnte nicht geladen werden");
    else draw();
  }

  // Hintergründe und Regler nutzt auch das Kurzvideo der Werbung
  window.rlsdShare = { open: open, photoBackground: photoBackground, BACKGROUNDS: BACKGROUNDS, EFFECTS: EFFECTS };
})();
