// Teilen-Karte: fertiges Story- und Quadrat-Bild zu jedem Link, unten klein der Schriftzug RLSD. Die Adresse steht nicht im Bild, sie geht als Text mit.
// Alles entsteht im Browser (Zeichenhilfen aus ads.js), es geht nichts an fremde Dienste.
(function () {
  "use strict";
  var FORMATS = [
    // Story: Metas Schutzzonen (oben 14 %, unten 20 %, seitlich 6 %), unter dem Titel bleibt Platz für den Link-Sticker
    { key: "story", label: "Story 9:16", w: 1080, h: 1920, logo: 1500, top: 270, sticker: 200, max: 820 },
    { key: "square", label: "Quadrat 1:1", w: 1080, h: 1080, logo: 1018, top: 56, sticker: 0, max: 700 },
  ];
  var BACKGROUNDS = [["color", "Coverfarbe"], ["dark", "Dunkel"], ["light", "Hell"], ["cover", "Cover"], ["image", "Eigenes Foto"]];
  // Bei Foto-Hintergründen dieselben Regler wie im Link-Editor
  var EFFECTS = [["blur", "Unschärfe", ["Keine", "Leicht", "Stark"]], ["dim", "Abdunkeln", ["Keine", "Leicht", "Stark"]], ["fade", "Fade", ["Aus", "Nach unten"]]];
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

  // Startwerte: so wie der Hintergrund der Linkseite eingestellt ist
  function startLook(link) {
    var t = link.theme || {}, level = function (v, d) { return v === 0 || v === 1 || v === 2 ? v : d; };
    var own = !!link.share_bg && (t.bg_src === "image" || (!t.bg_src && !!t.bg_image));
    var src = own ? "image" : t.bg_src === "cover" && link.share_cover ? "cover" : "color";
    return { bg: src, blur: level(t.bg_blur, src === "image" ? 0 : 2), dim: level(t.bg_dim, 1), fade: t.bg_fade ? 1 : 0 };
  }

  // Foto formatfüllend, weichgezeichnet durch Verkleinern (ctx.filter gibt es in Safari nicht), abgedunkelt, mit Fade
  function photoBackground(x, D, img, W, H, look) {
    x.imageSmoothingQuality = "high";
    if (look.blur) {
      var f = look.blur === 2 ? 36 : 9;
      var small = document.createElement("canvas"); small.width = Math.round(W / f); small.height = Math.round(H / f);
      D.place(small.getContext("2d"), img, 0, 0, small.width, small.height);
      var mid = document.createElement("canvas"); mid.width = small.width * 3; mid.height = small.height * 3;
      var mx = mid.getContext("2d"); mx.imageSmoothingQuality = "high"; mx.drawImage(small, 0, 0, mid.width, mid.height);
      x.drawImage(mid, -20, -20, W + 40, H + 40);
    } else D.place(x, img, 0, 0, W, H);
    x.fillStyle = "rgba(10,12,18," + [0, 0.4, 0.65][look.dim] + ")"; x.fillRect(0, 0, W, H);
    if (look.fade) {
      var g = x.createLinearGradient(0, H * 0.35, 0, H);
      g.addColorStop(0, "rgba(10,12,18,0)"); g.addColorStop(1, "rgba(10,12,18,.92)");
      x.fillStyle = g; x.fillRect(0, H * 0.35, W, H * 0.65);
    }
  }

  // o: { bg, blur, dim, fade, photo, badge, title, artist }
  function render(canvas, fmt, cover, o) {
    var D = window.rlsdDraw, W = fmt.w, H = fmt.h;
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext("2d");
    var back = o.bg === "image" ? o.photo : o.bg === "cover" ? cover : null;
    // Ohne Cover bzw. Foto bleibt es bei Dunkel
    var bg = o.bg === "light" ? "light" : o.bg === "color" && cover ? "color" : "dark";
    var p = D.palette(bg, cover, "");
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    if (back) {
      photoBackground(x, D, back, W, H, o);
      // Schatten hält die Schrift auch auf hellen Fotos lesbar
      x.shadowColor = "rgba(0,0,0,.55)"; x.shadowBlur = 18;
    }
    var text = D.textBlock(x, { badge: o.badge, title: o.title, artist: o.artist, font: "sans" }, p, W - 140);
    var room = fmt.logo - 70 - fmt.sticker - fmt.top, gap = 44;
    var size = Math.min(fmt.max, room - text.height - gap);
    var y = fmt.top + Math.max(0, (room - size - gap - text.height) / 2);
    if (cover) D.place(x, cover, (W - size) / 2, y, size, size);
    else {
      x.fillStyle = "rgba(127,127,127,.22)"; x.fillRect((W - size) / 2, y, size, size);
      x.fillStyle = p.sub; x.font = "800 " + Math.round(size * 0.4) + "px " + SANS;
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText((o.title || "?").charAt(0).toUpperCase(), W / 2, y + size / 2);
    }
    text.draw(W / 2, y + size + gap);
    logo(x, W, fmt.logo, p.ink);
  }

  // ui: { h, modal, toast, copy, slugify }. link: Titel, Artist, Typ, share_cover, status.
  function open(link, url, ui) {
    var h = ui.h, cover = null, photo = null, files = {}, round = 0;
    var short = url.replace(/^https?:\/\//, "");
    var look = startLook(link);
    var badge = h("input", { maxlength: 40, placeholder: "z. B. Neue Single" });
    badge.value = badgeFor(link);
    var message = h("textarea", { rows: 3, maxlength: 500, "aria-label": "Text zum Mitschicken" });
    message.value = textFor(link, url);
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

    // Am Rechner: per QR-Code dieses Fenster am Handy öffnen und von dort posten.
    // Der Code enthält nur die Adresse, angemeldet werden muss man am Handy selbst.
    var phone = null;
    if (link.id && typeof qrcode === "function" && window.matchMedia("(pointer: fine)").matches) {
      var qr = qrcode(0, "M"); qr.addData(location.origin + "/admin#/s/" + link.id); qr.make();
      var code = h("div", { class: "sharecard-qr" });
      code.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); // SVG aus der Bibliothek, Inhalt = eigene Adresse
      phone = h("div", { class: "sharecard-phone" }, code, h("div", null, h("b", { text: "Am Handy posten" }),
        h("p", { class: "muted small", text: "Mit der Handy-Kamera scannen, dann öffnet sich dieses Fenster dort. Beim ersten Mal einmal mit E-Mail-Code anmelden." })));
    }
    var grid = h("div", { class: "sharecard-grid" }, views.map(function (v) { return v.el; }));

    // PNGs sofort erzeugen: Teilen muss direkt im Klick passieren
    function draw() {
      var mine = ++round;
      var o = { bg: look.bg, blur: look.blur, dim: look.dim, fade: look.fade, photo: photo, badge: badge.value.trim(), title: (link.title || link.slug || "").trim(), artist: (link.artist || "").trim() };
      files = {};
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
      load(src, function (im) { URL.revokeObjectURL(src); photo = im; sync(); draw(); }, "Dieses Bild kann nicht gelesen werden");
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

    var modal = ui.modal("Teilen", h("div", { class: "sharecard" },
      link.status === "published" ? null : h("p", { class: "sharecard-warn", text: "Dieser Link ist noch nicht live. Erst veröffentlichen, dann teilen." }),
      h("div", { class: "share" }, h("code", { text: short }), h("button", { type: "button", class: "btn small", text: "Link kopieren", onclick: function () { ui.copy(url); } })),
      h("div", { class: "sharecard-options" }, h("label", { class: "field" }, h("span", { text: "Zeile über dem Titel" }), badge), looks),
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

  window.rlsdShare = { open: open };
})();
