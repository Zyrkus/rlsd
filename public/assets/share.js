// Teilen-Karte: fertiges Story- und Quadrat-Bild zu jedem Link, unten klein die Kurzadresse.
// Alles entsteht im Browser (Zeichenhilfen aus ads.js), es geht nichts an fremde Dienste.
(function () {
  "use strict";
  var FORMATS = [
    // Story: oben und unten liegen Name und Antwortfeld der App, unter dem Titel bleibt Platz für den Link-Sticker
    { key: "story", label: "Story 9:16", w: 1080, h: 1920, top: 260, url: 1640, sticker: 250, max: 820 },
    { key: "square", label: "Quadrat 1:1", w: 1080, h: 1080, top: 56, url: 1010, sticker: 0, max: 700 },
  ];
  var BACKGROUNDS = [["color", "Coverfarbe"], ["blur", "Unscharf"], ["dark", "Dunkel"], ["light", "Hell"]];
  var SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  function badgeFor(link) {
    if ((link.type === "release" || link.type === "prerelease") && link.release_date) {
      var today = new Date(); today = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      if (link.release_date > today) return "Ab " + link.release_date.slice(8, 10) + "." + link.release_date.slice(5, 7) + ".";
    }
    return { release: "Jetzt draußen", prerelease: "Bald", playlist: "Playlist", bio: "Alle Links", podcast: "Podcast", tour: "Live" }[link.type] || "";
  }

  // o: { bg, badge, title, artist, url }
  function render(canvas, fmt, cover, o) {
    var D = window.rlsdDraw, W = fmt.w, H = fmt.h;
    canvas.width = W; canvas.height = H;
    var x = canvas.getContext("2d");
    // Ohne Cover gibt es weder Coverfarbe noch unscharfen Hintergrund
    var bg = !cover && o.bg !== "light" ? "dark" : o.bg;
    var p = D.palette(bg, cover, "");
    x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
    if (bg === "blur") D.blurred(x, cover, W, H);
    var text = D.textBlock(x, { badge: o.badge, title: o.title, artist: o.artist, font: "sans" }, p, W - 140);
    var room = fmt.url - 50 - fmt.sticker - fmt.top, gap = 44;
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
    var fs = 36;
    x.font = "600 " + fs + "px " + SANS;
    while (fs > 22 && x.measureText(o.url).width > W - 140) { fs -= 2; x.font = "600 " + fs + "px " + SANS; }
    x.fillStyle = p.sub; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(o.url, W / 2, fmt.url);
  }

  // ui: { h, modal, toast, copy, slugify }. link: Titel, Artist, Typ, share_cover, status.
  function open(link, url, ui) {
    var h = ui.h, cover = null, files = {}, round = 0;
    var short = url.replace(/^https?:\/\//, "");
    var bg = "color";
    try { var saved = localStorage.getItem("rlsd.share.bg"); if (BACKGROUNDS.some(function (b) { return b[0] === saved; })) bg = saved; } catch (e) { /* egal */ }
    var badge = h("input", { maxlength: 40, placeholder: "z. B. Neue Single" });
    badge.value = badgeFor(link);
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
        ui.copy(url);
        navigator.share({ files: [file] }).catch(function (err) { if (err.name !== "AbortError") ui.toast("Teilen ging nicht, bitte herunterladen", "err"); });
      } }) : null;
      var el = h("figure", { class: "sharecard-item " + f.key },
        h("div", { class: "sharecard-frame" }, canvas, f.sticker ? h("span", { class: "sharecard-sticker", text: "Platz für den Link-Sticker" }) : null),
        h("figcaption", null, h("span", { class: "muted small", text: f.label }), h("div", { class: "sharecard-buttons" }, send, save)));
      return { fmt: f, canvas: canvas, buttons: [save, send], el: el };
    });

    // PNGs sofort erzeugen: Teilen muss direkt im Klick passieren
    function draw() {
      var mine = ++round;
      var o = { bg: bg, badge: badge.value.trim(), title: (link.title || link.slug || "").trim(), artist: (link.artist || "").trim(), url: short };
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
    var looks = h("div", { class: "segmented", role: "group", "aria-label": "Hintergrund" }, BACKGROUNDS.map(function (b) {
      return h("button", { type: "button", class: b[0] === bg ? "on" : "", text: b[1], onclick: function (e) {
        bg = b[0];
        looks.querySelectorAll("button").forEach(function (x) { x.classList.remove("on"); });
        e.currentTarget.classList.add("on");
        try { localStorage.setItem("rlsd.share.bg", bg); } catch (err) { /* egal */ }
        draw();
      } });
    }));
    var timer;
    badge.addEventListener("input", function () { files = {}; views.forEach(function (v) { v.buttons.forEach(function (b) { if (b) b.disabled = true; }); }); clearTimeout(timer); timer = setTimeout(draw, 250); });

    var modal = ui.modal("Teilen", h("div", { class: "sharecard" },
      link.status === "published" ? null : h("p", { class: "sharecard-warn", text: "Dieser Link ist noch nicht live. Erst veröffentlichen, dann teilen." }),
      h("div", { class: "share" }, h("code", { text: short }), h("button", { type: "button", class: "btn small", text: "Link kopieren", onclick: function () { ui.copy(url); } })),
      h("div", { class: "sharecard-options" }, h("label", { class: "field" }, h("span", { text: "Zeile über dem Titel" }), badge), looks),
      h("div", { class: "sharecard-grid" }, views.map(function (v) { return v.el; })),
      h("div", { class: "modal-actions" }, h("button", { type: "button", class: "btn", text: "Schließen", onclick: function () { modal.close(); } }))));

    if (!link.share_cover) { draw(); return; }
    var img = new Image();
    img.onload = function () { cover = img; draw(); };
    img.onerror = function () { ui.toast("Cover konnte nicht geladen werden", "err"); draw(); };
    // Nur Bilder von der eigenen Adresse lassen sich als PNG speichern (/img)
    img.crossOrigin = "anonymous";
    img.src = link.share_cover;
  }

  window.rlsdShare = { open: open };
})();
