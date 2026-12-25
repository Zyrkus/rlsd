// Admin-Oberfläche: Workspaces und Links verwalten. Reines JavaScript, keine Abhängigkeiten.
(function () {
  "use strict";
  var app = document.getElementById("app");
  var ME = null;
  var SVC = {};
  var workspacesCache = null;
  // Link, der per /admin?url=… übergeben wurde (Kurzbefehl, Lesezeichen, Teilen). Wird im nächsten neuen Link eingesetzt.
  var pendingSource = (function () {
    try {
      var q = new URLSearchParams(location.search);
      var v = (q.get("url") || q.get("text") || "").trim();
      var m = v.match(/https:\/\/\S+/);
      if (m) v = m[0];
      if (v) history.replaceState(null, "", location.pathname + location.hash);
      return v.slice(0, 500);
    } catch (e) { return ""; }
  })();

  // ---------- Helfer ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "html") el.innerHTML = v; // nur für feste, eigene Inhalte
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "style") el.setAttribute("style", v);
      else if (k in el && typeof v !== "string") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) return c.forEach(function (x) { append(el, x); });
    el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function slugify(s) {
    return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
  function svgIcon(key, size) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", size || 20); svg.setAttribute("height", size || 20);
    svg.setAttribute("fill", "currentColor"); svg.setAttribute("aria-hidden", "true");
    var path = document.createElementNS(ns, "path");
    path.setAttribute("d", (SVC[key] || SVC.custom || {}).icon || "");
    svg.appendChild(path);
    return svg;
  }
  // Dienst aus einem eingefügten Link erkennen (gleiche Regeln wie der Server)
  var HOSTS = [
    [/(^|\.)open\.spotify\.com$|^spotify\.link$/, "spotify"], [/(^|\.)podcasts\.apple\.com$/, "apple_podcasts"],
    [/(^|\.)music\.apple\.com$|(^|\.)itunes\.apple\.com$/, "apple_music"], [/(^|\.)music\.youtube\.com$/, "youtube_music"],
    [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"], [/(^|\.)deezer\.com$|^deezer\.page\.link$|^link\.deezer\.com$/, "deezer"],
    [/(^|\.)music\.amazon\.[a-z.]+$/, "amazon_music"], [/(^|\.)tidal\.com$/, "tidal"], [/(^|\.)soundcloud\.com$/, "soundcloud"],
    [/(^|\.)beatport\.com$/, "beatport"], [/(^|\.)traxsource\.com$/, "traxsource"], [/(^|\.)bandcamp\.com$/, "bandcamp"],
    [/(^|\.)pandora\.com$/, "pandora"], [/(^|\.)audiomack\.com$/, "audiomack"], [/(^|\.)napster\.com$/, "napster"],
    [/(^|\.)shazam\.com$/, "shazam"], [/(^|\.)pocketcasts\.com$|^pca\.st$/, "pocket_casts"], [/(^|\.)overcast\.fm$/, "overcast"],
    [/(^|\.)castbox\.fm$/, "castbox"], [/(^|\.)podcastaddict\.com$/, "podcast_addict"], [/(^|\.)audible\.[a-z.]+$/, "audible"],
    [/(^|\.)bandsintown\.com$/, "bandsintown"], [/(^|\.)songkick\.com$/, "songkick"], [/(^|\.)ticketmaster\.[a-z.]+$/, "ticketmaster"], [/(^|\.)eventim(-light)?\.[a-z.]+$/, "eventim"],
    [/(^|\.)eventim\.[a-z.]+$|(^|\.)reservix\.de$|(^|\.)dice\.fm$/, "tickets"], [/(^|\.)instagram\.com$/, "instagram"],
    [/(^|\.)tiktok\.com$/, "tiktok"], [/(^|\.)facebook\.com$/, "facebook"], [/(^|\.)x\.com$|(^|\.)twitter\.com$/, "x"],
    [/(^|\.)threads\.(net|com)$/, "threads"], [/(^|\.)snapchat\.com$/, "snapchat"], [/(^|\.)twitch\.tv$/, "twitch"],
    [/(^|\.)discord\.(gg|com)$/, "discord"], [/(^|\.)patreon\.com$/, "patreon"], [/(^|\.)whatsapp\.com$|^wa\.me$/, "whatsapp"],
  ];
  function detectService(u) {
    try { var host = new URL(u).hostname.toLowerCase(); for (var i = 0; i < HOSTS.length; i++) if (HOSTS[i][0].test(host)) return HOSTS[i][1]; } catch (e) {}
    return null;
  }

  function fmt(n) { return new Intl.NumberFormat("de-DE").format(n || 0); }
  function rate(c, v) { return v ? (Math.round((c / v) * 1000) / 10).toLocaleString("de-DE") + " %" : "–"; }

  function toast(msg, type) {
    var t = h("div", { class: "toast " + (type || "ok"), text: msg });
    document.getElementById("toasts").appendChild(t);
    setTimeout(function () { t.classList.add("out"); setTimeout(function () { t.remove(); }, 300); }, 3200);
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch("/api/admin/" + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && path.indexOf("login") !== 0) { renderLogin(); var e0 = new Error("auth"); e0.silent = true; throw e0; }
        if (!res.ok) { var e = new Error(data.error || "Fehler " + res.status); e.field = data.field; throw e; }
        noteDomains(data);
        return data;
      });
    });
  }
  // Aktive eigene Domain je Workspace (Kopier-Links und QR-Codes nutzen sie statt der Haupt-Adresse)
  var WS_BASE = {};
  function noteDomains(d) {
    var w = d && d.workspace_domains ? d : d && d.workspaces && d.workspaces.workspace_domains ? d.workspaces : null;
    if (!w || !w.slug) return;
    var act = w.workspace_domains.filter(function (x) { return x.status === "active"; })[0];
    if (act) WS_BASE[w.slug] = "https://" + act.host; else delete WS_BASE[w.slug];
  }
  function onError(err) { if (!err.silent) toast(err.message || "Fehler", "err"); }

  function copy(text, done) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
      function () { toast(done || "Link kopiert"); },
      function () { window.prompt("Kopieren:", text); }
    );
  }
  function publicUrl(ws, slug) {
    // Auf der eigenen Domain eines Workspace gibt es keinen Workspace-Präfix
    if (WS_BASE[ws]) return WS_BASE[ws] + "/" + slug;
    return ME.baseUrl.replace(/\/$/, "") + "/" + ws + "/" + slug;
  }
  function shortUrl(ws, code) {
    if (WS_BASE[ws]) return WS_BASE[ws] + "/s/" + code;
    return ME.shortBase + code;
  }
  // Adresse zum Teilen: bevorzugt die Kurz-URL (rlsd.me/<code>), sonst die lange Adresse
  function linkUrl(ws, slug, code) {
    return code ? shortUrl(ws, code) : publicUrl(ws, slug);
  }

  var TYPES = [
    ["release", "Release"], ["prerelease", "Pre-Release"], ["playlist", "Playlist"], ["bio", "Bio"],
    ["podcast", "Podcast"], ["tour", "Tour"], ["content", "Sonstiges"],
  ];
  var TYPE_LABEL = {}; TYPES.forEach(function (t) { TYPE_LABEL[t[0]] = t[1]; });
  var STATUS_LABEL = { published: "Live", draft: "Entwurf", archived: "Archiv" };
  var SWATCHES = ["#5B5BF7", "#FF4D8D", "#F97316", "#10B981", "#0EA5E9", "#8B5CF6", "#111827", "#E11D48"];
  var QUICK = ["spotify", "apple_music", "youtube_music", "deezer", "amazon_music", "tidal", "soundcloud", "beatport"];

  // ---------- Login ----------
  // Standard: E-Mail-Adresse eingeben, Code aus der Mail eintippen. Der Betreiber hat zusätzlich den Passwort-Zugang.
  function renderLogin(mode, email) {
    app.innerHTML = "";
    // Link aus der Einladungs-/Code-Mail: ?email=… springt direkt zur Code-Eingabe (der Code ist ja schon unterwegs)
    try {
      var qe = new URLSearchParams(location.search).get("email");
      if (qe && !mode && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(qe)) {
        mode = "code"; email = qe.trim().toLowerCase();
        history.replaceState(null, "", location.pathname + location.hash);
      }
    } catch (e) { /* egal */ }
    mode = mode === "password" || mode === "code" ? mode : "email";
    var card = h("div", { class: "login-card" },
      h("div", { class: "logo-mark big" }),
      h("h1", { text: app.dataset.brand }),
      h("p", { class: "muted", text: mode === "code" ? "Wir haben dir einen Code gemailt" : "Bitte anmelden" }));
    function busy(btn, on, label) { btn.disabled = on; btn.textContent = on ? "Prüfe …" : label; }

    if (mode === "password") {
      var pw = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true, placeholder: "Betreiber-Passwort" });
      var pbtn = h("button", { class: "btn primary wide", type: "submit", text: "Anmelden" });
      card.appendChild(h("form", { onsubmit: function (e) {
        e.preventDefault(); busy(pbtn, true);
        api("login", { method: "POST", body: { password: pw.value } })
          .then(function () { boot(); })
          .catch(function (err) { onError(err); pw.select(); })
          .then(function () { busy(pbtn, false, "Anmelden"); });
      } }, h("label", { for: "pw", class: "sr", text: "Passwort" }), pw, pbtn));
      card.appendChild(h("button", { class: "linklike", type: "button", text: "Stattdessen per E-Mail-Code anmelden", onclick: function () { renderLogin("email"); } }));
    } else if (mode === "email") {
      var em = h("input", { type: "email", id: "em", autocomplete: "email", required: true, placeholder: "deine@email.de", value: email || "" });
      var ebtn = h("button", { class: "btn primary wide", type: "submit", text: "Code senden" });
      card.appendChild(h("form", { onsubmit: function (e) {
        e.preventDefault(); busy(ebtn, true);
        api("login/code", { method: "POST", body: { email: em.value } })
          .then(function () { renderLogin("code", em.value.trim()); })
          .catch(function (err) { onError(err); busy(ebtn, false, "Code senden"); });
      } }, h("label", { for: "em", class: "sr", text: "E-Mail" }), em, ebtn));
      card.appendChild(h("button", { class: "linklike", type: "button", text: "Betreiber-Passwort verwenden", onclick: function () { renderLogin("password"); } }));
      setTimeout(function () { em.focus(); }, 0);
    } else {
      var code = h("input", { type: "text", id: "code", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9 ]{6,12}", required: true, placeholder: "Code aus der Mail", class: "code-input" });
      var cbtn = h("button", { class: "btn primary wide", type: "submit", text: "Anmelden" });
      card.appendChild(h("p", { class: "muted small", text: "Gesendet an " + email + ". Falls nichts ankommt: Spam prüfen – oder die Adresse hat (noch) keinen Zugang." }));
      card.appendChild(h("form", { onsubmit: function (e) {
        e.preventDefault(); busy(cbtn, true);
        api("login/verify", { method: "POST", body: { email: email, code: code.value } })
          .then(function () { boot(); })
          .catch(function (err) { onError(err); code.select(); busy(cbtn, false, "Anmelden"); });
      } }, h("label", { for: "code", class: "sr", text: "Code" }), code, cbtn));
      card.appendChild(h("button", { class: "linklike", type: "button", text: "Neuen Code senden", onclick: function () {
        api("login/code", { method: "POST", body: { email: email } }).then(function () { toast("Neuer Code gesendet"); }).catch(onError);
      } }));
      card.appendChild(h("button", { class: "linklike", type: "button", text: "Andere E-Mail-Adresse", onclick: function () { renderLogin("email", email); } }));
      setTimeout(function () { code.focus(); }, 0);
    }
    app.appendChild(h("div", { class: "login-wrap" }, card));
  }

  // ---------- Grundgerüst ----------
  // Workspace-Marke: Logo, sonst Anfangsbuchstabe
  function wsMark(w, cls) {
    return w.logo_url ? h("img", { class: cls + " has-img", src: w.logo_url, alt: "", loading: "lazy" })
      : h("span", { class: cls, text: w.name.charAt(0).toUpperCase() });
  }
  // Logo hochladen: quadratisch zuschneiden, PNG (Transparenz bleibt), max. 512 px
  function uploadLogoFile(file, done) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast("Bitte JPEG, PNG oder WebP wählen", "err"); return Promise.resolve(); }
    return new Promise(function (resolve) {
      var img = new Image(), objUrl = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(objUrl);
        var side = Math.min(img.width, img.height), k = Math.min(1, 512 / side);
        var cv = document.createElement("canvas"); cv.width = cv.height = Math.round(side * k);
        cv.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, cv.width, cv.height);
        cv.toBlob(function (blob) {
          if (!blob) { toast("Bild konnte nicht gelesen werden", "err"); resolve(); return; }
          fetch("/api/admin/cover", { method: "POST", headers: { "Content-Type": "image/png" }, body: blob, credentials: "same-origin" })
            .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || "Upload fehlgeschlagen"); return d; }); })
            .then(function (d) { done(d.url); }).catch(onError).then(resolve);
        }, "image/png");
      };
      img.onerror = function () { URL.revokeObjectURL(objUrl); toast("Bild konnte nicht gelesen werden", "err"); resolve(); };
      img.src = objUrl;
    });
  }
  function loadWorkspaces(force) {
    if (workspacesCache && !force) return Promise.resolve(workspacesCache);
    return api("workspaces").then(function (list) { workspacesCache = list; return list; });
  }

  // Kleine Strichsymbole für die Seitenleiste
  var NAV_ICONS = {
    ads: "M3 11v2a1 1 0 0 0 1 1h3l8 5V5L7 10H4a1 1 0 0 0-1 1zM19 9a4 4 0 0 1 0 6M8 14v5h3v-3",
    fans: "M4 6h16v12H4zM4 7l8 6 8-6",
    links: "M4 6h16M4 12h16M4 18h16", plus: "M12 5v14M5 12h14", import: "M12 4v11m0 0l-4-4m4 4l4-4M5 20h14",
    channels: "M4 9h16M4 15h16M10 3L8 21M16 3l-2 18", tracking: "M12 12m-2 0a2 2 0 104 0 2 2 0 10-4 0M12 12m-6 0a6 6 0 1012 0 6 6 0 10-12 0M12 3v3M12 18v3M3 12h3M18 12h3", export: "M12 20V9m0 0l-4 4m4-4l4 4M5 4h14",
    team: "M16 20v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 18.5V20M10 12a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM20 20v-1.5a3.5 3.5 0 00-2.5-3.35M15 5.2a3.5 3.5 0 010 6.6",
    domains: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.300 6.300-3.800 9c-2.500-2.700-3.800-5.700-3.800-9s1.300-6.300 3.800-9z",
    settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 100 4 2 2 0 000-4zM9 15a2 2 0 100 4 2 2 0 000-4z",
    chart: "M4 20V10M10 20V4M16 20v-7M22 20H2", chevron: "M6 9l6 6 6-6", grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  };
  function navIcon(name, size) {
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", size || 18); svg.setAttribute("height", size || 18);
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.setAttribute("aria-hidden", "true");
    var path = document.createElementNS(ns, "path"); path.setAttribute("d", NAV_ICONS[name] || ""); svg.appendChild(path);
    return svg;
  }
  // Workspace frisch laden und dann einen der Dialoge öffnen (aus der Seitenleiste heraus)
  function withWs(slug, fn) {
    return api("workspaces/" + encodeURIComponent(slug)).then(fn).catch(onError);
  }

  // ctx (optional): { slug, name, role, section } – dann zeigt die Seitenleiste die Bereiche dieses Workspace
  function shell(activeSlug, content, ctx) {
    return loadWorkspaces().then(function (list) {
      app.innerHTML = "";
      var count = function (w) { return (w.links && w.links[0] && w.links[0].count) || 0; };
      var active = list.filter(function (w) { return w.slug === activeSlug; })[0];

      // Workspace-Wechsler: aktueller Workspace oben, Liste klappt auf. Ohne aktiven Workspace steht die Liste offen.
      var switcher = h("div", { class: "ws-switch" + (active ? "" : " open") });
      var listBox = h("div", { class: "ws-list" });
      function drawList(q) {
        listBox.innerHTML = "";
        list.filter(function (w) { return !q || (w.name + " " + w.slug).toLowerCase().indexOf(q) >= 0; }).forEach(function (w) {
          listBox.appendChild(h("a", { href: "#/w/" + w.slug, class: "ws-item" + (w.slug === activeSlug ? " active" : "") },
            wsMark(w, "ws-dot"), h("span", { class: "ws-name", text: w.name }), h("em", { text: String(count(w)) })));
        });
      }
      drawList("");
      if (active) {
        switcher.appendChild(h("button", { type: "button", class: "ws-current", "aria-expanded": "false", onclick: function (e) {
          var open = switcher.classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded", open ? "true" : "false");
        } },
          wsMark(active, "ws-dot on"),
          h("span", { class: "ws-name", text: active.name }), navIcon("chevron", 16)));
      } else {
        switcher.appendChild(h("p", { class: "nav-label", text: "Workspaces" }));
      }
      if (list.length > 7) switcher.appendChild(h("input", { class: "ws-find", type: "search", placeholder: "Workspace suchen …", oninput: function (e) { drawList(e.target.value.trim().toLowerCase()); } }));
      switcher.appendChild(listBox);
      if (canAddWorkspace()) switcher.appendChild(h("button", { class: "ws-add", type: "button", onclick: openWorkspaceModal, text: "+ Neuer Workspace" }));

      // Bereiche des Workspace
      var sections = null, system = null;
      var item = function (icon, label, opts) {
        opts = opts || {};
        var attrs = { class: "nav-item" + (opts.on ? " active" : "") + (opts.sub ? " sub" : ""), title: label };
        var kids = [navIcon(icon), h("span", { text: label }), opts.badge != null ? h("em", { text: String(opts.badge) }) : null];
        return opts.href ? h("a", Object.assign({ href: opts.href }, attrs), kids)
          : h("button", Object.assign({ type: "button", onclick: opts.click }, attrs), kids);
      };
      if (ctx && ctx.slug) {
        var rank = ROLE_RANK[ctx.role] || 0, isEd = rank >= ROLE_RANK.editor, isAd = rank >= ROLE_RANK.admin;
        var base = "#/w/" + ctx.slug;
        sections = h("nav", { class: "ws-sections", "aria-label": "Bereiche von " + ctx.name },
          h("p", { class: "nav-label", text: "Links" }),
          item("chart", "Dashboard", { href: base + "/stats", on: ctx.section === "stats" }),
          item("links", "Alle Links", { href: base, on: ctx.section === "links", badge: active ? count(active) : null }),
          isEd ? item("plus", "Neuer Link", { href: base + "/new", on: ctx.section === "new" }) : null,
          isEd ? item("import", "Dienst wechseln", { href: base + "/import", on: ctx.section === "import" }) : null,
          (isEd || isAd) ? h("p", { class: "nav-label", text: "Workspace" }) : null,
          isAd ? item("channels", "Kanäle", { sub: true, href: base + "/channels", on: ctx.section === "channels" }) : null,
          ME.user.operator ? item("ads", "Werbung", { sub: true, href: base + "/ads", on: ctx.section === "ads" }) : null,
          isAd ? item("tracking", "Tracking", { sub: true, href: base + "/tracking", on: ctx.section === "tracking" }) : null,
          isEd ? item("fans", "Fans", { sub: true, href: base + "/fans", on: ctx.section === "fans" }) : null,
          isEd ? item("export", "Export", { sub: true, href: base + "/export", on: ctx.section === "export" }) : null,
          isAd ? item("domains", "Domain", { sub: true, href: base + "/domains", on: ctx.section === "domains" }) : null,
          isAd ? item("team", "Team", { sub: true, href: base + "/team", on: ctx.section === "team" }) : null,
          isAd ? item("settings", "Einstellungen", { sub: true, href: base + "/settings", on: ctx.section === "settings" }) : null);
      }

      if (ME.user.operator) {
        system = h("nav", { class: "ws-sections", "aria-label": "System" },
          h("p", { class: "nav-label", text: "System" }),
          item("team", "Nutzer", { href: "#/users", on: !!ctx && ctx.section === "users" }),
          item("domains", "Label-Konten", { href: "#/accounts", on: !!ctx && ctx.section === "accounts" }));
      }
      var side = h("aside", { class: "side" },
        h("a", { class: "brand", href: "#/" }, h("span", { class: "logo-mark" }), h("span", { text: ME.brand })),
        switcher,
        sections,
        system,
        h("div", { class: "side-foot" },
          h("button", { class: "linklike who", type: "button", title: "Mein Profil", text: ME.user.name || ME.user.email || "Mein Profil", onclick: function () { openProfile(); } }),
          h("a", { href: "/", target: "_blank", rel: "noopener", text: "Hauptseite ↗" }),
          h("button", { class: "linklike", type: "button", text: "Abmelden", onclick: function () {
            api("logout", { method: "POST" }).then(renderLogin);
          } })
        )
      );
      app.appendChild(h("div", { class: "layout" }, side, h("main", { class: "main" }, content)));
    });
  }

  // ---------- Startseite ----------
  // Übersicht der Workspaces: Suche, Filter, Sortierung, Liste/Kacheln (Einstellung wird im Browser gemerkt)
  var WS_SORTS = {
    name: { label: "Name A–Z", fn: function (a, b) { return cmpText(a.name, b.name); } },
    namez: { label: "Name Z–A", fn: function (a, b) { return cmpText(b.name, a.name); } },
    new: { label: "Neueste zuerst", fn: function (a, b) { return cmpDate(b.created_at, a.created_at); } },
    old: { label: "Älteste zuerst", fn: function (a, b) { return cmpDate(a.created_at, b.created_at); } },
    links: { label: "Meiste Links", fn: function (a, b) { return wsCount(b) - wsCount(a) || cmpText(a.name, b.name); } },
  };
  function wsCount(w) { return (w.links && w.links[0] && w.links[0].count) || 0; }
  function loadPrefs(key, sorts, defSort) {
    var d = { view: "grid", sort: defSort, filter: "all" };
    try { var v = JSON.parse(localStorage.getItem(key) || "{}"); if (v.view === "list") d.view = "list"; if (sorts[v.sort]) d.sort = v.sort; if (v.filter) d.filter = v.filter; } catch (e) { /* egal */ }
    return d;
  }
  function savePrefs(key, p) { try { localStorage.setItem(key, JSON.stringify(p)); } catch (e) { /* egal */ } }
  function selectOf(label, opts, value, onchange) {
    return h("select", { class: "chip-select", "aria-label": label, onchange: function (e) { onchange(e.target.value); } },
      opts.map(function (o) { return h("option", { value: o[0], text: o[1], selected: o[0] === value }); }));
  }
  function viewToggleOf(prefs, key, onchange) {
    var btns = {};
    return h("div", { class: "view-toggle", role: "group", "aria-label": "Ansicht" }, [["list", "Liste", "list"], ["grid", "Kacheln", "grid"]].map(function (v) {
      btns[v[0]] = h("button", { type: "button", class: "view-btn" + (prefs.view === v[0] ? " on" : ""), title: v[1], "aria-label": v[1], "aria-pressed": prefs.view === v[0] ? "true" : "false", onclick: function () {
        prefs.view = v[0]; savePrefs(key, prefs);
        Object.keys(btns).forEach(function (k) { btns[k].classList.toggle("on", k === prefs.view); btns[k].setAttribute("aria-pressed", k === prefs.view ? "true" : "false"); });
        onchange();
      } }, navIcon(v[2], 17));
      return btns[v[0]];
    }));
  }

  function viewHome() {
    return loadWorkspaces(true).then(function (list) {
      // Übergebener Link: bei nur einem Workspace direkt in den neuen Link
      if (pendingSource && list.length === 1) { location.hash = "#/w/" + list[0].slug + "/new"; return; }
      var KEY = "rlsd.wsprefs", prefs = loadPrefs(KEY, WS_SORTS, "name"), query = "";
      var listEl = h("div"), countEl = h("span", { class: "muted small result-count" });
      function draw() {
        listEl.innerHTML = "";
        var items = list.filter(function (w) {
          var okF = prefs.filter === "all" || (prefs.filter === "empty" ? wsCount(w) === 0 : wsCount(w) > 0);
          return okF && (!query || (w.name + " " + w.slug).toLowerCase().indexOf(query) >= 0);
        }).sort(WS_SORTS[prefs.sort].fn);
        countEl.textContent = items.length + (items.length === 1 ? " Workspace" : " Workspaces");
        listEl.className = prefs.view === "list" ? "link-list" : "ws-grid";
        items.forEach(function (w) {
          var count = wsCount(w), lbl = count + (count === 1 ? " Link" : " Links");
          listEl.appendChild(prefs.view === "list"
            ? h("a", { class: "link-row ws-row", href: "#/w/" + w.slug },
                wsMark(w, "ws-avatar"),
                h("div", { class: "link-main" }, h("b", { text: w.name }), h("span", { class: "muted", text: "/" + w.slug })),
                h("span", { class: "count", text: lbl }))
            : h("a", { class: "ws-card", href: "#/w/" + w.slug },
                wsMark(w, "ws-avatar"),
                h("div", null, h("h3", { text: w.name }), h("p", { class: "muted", text: "/" + w.slug })),
                h("span", { class: "count", text: lbl })));
        });
        if (canAddWorkspace() && prefs.filter === "all" && !query) {
          listEl.appendChild(h("button", { class: "ws-card add", type: "button", onclick: openWorkspaceModal },
            h("span", { class: "ws-avatar plus", text: "+" }), h("div", null, h("h3", { text: "Neuer Workspace" }),
              h("p", { class: "muted", text: "Für einen Artist, ein Label oder eine Playlist-Marke" }))));
        }
        if (!items.length && list.length) listEl.appendChild(h("p", { class: "muted", text: "Keine Treffer." }));
      }
      draw();
      return shell(null, [
        h("header", { class: "page-head" },
          h("div", null, h("h1", { text: "Workspaces" }), h("p", { class: "muted", text: "Jeder Workspace bündelt die Links eines Artists oder Labels." }))),
        pendingSource && list.length ? h("div", { class: "hint" }, h("b", { text: "Link bereit: " }), "Wähle den Workspace – der neue Link startet dann automatisch mit dem Scan.") : null,
        list.length ? null : ME.user.operator
          ? h("div", { class: "hint" }, h("b", { text: "Los geht's: " }), "Lege deinen ersten Workspace an – pro Label, Artist oder Playlist-Marke einen.")
          : canAddWorkspace() ? h("div", { class: "hint" }, h("b", { text: "Los geht's: " }), "Lege deinen ersten Artist an.")
          : h("div", { class: "hint" }, h("b", { text: "Noch kein Zugang: " }), "Dein Konto ist noch keinem Workspace zugeordnet. Bitte den Besitzer des Workspace, dich im Team einzuladen."),
        list.length > 1 ? rosterCard() : null,
        (ME.accounts || []).length ? h("p", { class: "muted small", text: ME.accounts.map(function (a) { return a.name + ": " + a.used + " von " + a.limit + " Artists"; }).join(" · ") }) : null,
        list.length > 1 ? h("div", { class: "list-tools" },
          selectOf("Filtern", [["all", "Alle"], ["with", "Mit Links"], ["empty", "Ohne Links"]], prefs.filter, function (v) { prefs.filter = v; savePrefs(KEY, prefs); draw(); }),
          h("div", { class: "list-controls" },
            h("input", { class: "search", type: "search", placeholder: "Suchen: Name …", oninput: function (e) { query = e.target.value.trim().toLowerCase(); draw(); } }),
            selectOf("Sortieren", Object.keys(WS_SORTS).map(function (k) { return [k, WS_SORTS[k].label]; }), prefs.sort, function (v) { prefs.sort = v; savePrefs(KEY, prefs); draw(); }),
            viewToggleOf(prefs, KEY, draw))) : null,
        list.length > 1 ? h("div", { class: "result-line" }, countEl) : null,
        listEl,
      ]);
    });
  }

  // Neue Workspaces: Betreiber immer, Label-Verwalter solange ein Platz frei ist
  function freeAccounts() { return (ME.accounts || []).filter(function (a) { return a.used < a.limit; }); }
  function canAddWorkspace() { return ME.user.operator || freeAccounts().length > 0; }

  // Roster-Übersicht: alle Artists mit Zahlen und offenen Punkten; wird nach dem Seitenaufbau geladen
  function rosterCard() {
    var days = 30, box = h("div", null, h("p", { class: "muted", text: "Lade …" }));
    function delta(cur, prev) {
      if (!prev) return "";
      var p = Math.round((cur - prev) / prev * 100);
      return " (" + (p > 0 ? "+" : "") + p + " %)";
    }
    function todo(r) {
      var out = [];
      if (!r.imprint) out.push("Impressum fehlt");
      if (!r.published) out.push("kein Link online");
      else if (!r.visits && r.previous_visits) out.push("keine Besuche mehr");
      return out.join(", ");
    }
    api("roster?days=" + days).then(function (res) {
      box.innerHTML = "";
      var rows = res.rows.slice().sort(function (a, b) { return b.clicks - a.clicks || b.visits - a.visits || cmpText(a.name, b.name); });
      box.appendChild(h("table", { class: "roster" },
        h("thead", null, h("tr", null, ["Artist", "Links online", "Besuche", "Klicks", "Offen"].map(function (t) { return h("th", { text: t }); }))),
        h("tbody", null, rows.map(function (r) {
          return h("tr", null,
            h("td", null, h("a", { href: "#/w/" + r.slug + "/stats", text: r.name })),
            h("td", { text: fmt(r.published) }),
            h("td", { text: fmt(r.visits) + delta(r.visits, r.previous_visits) }),
            h("td", { text: fmt(r.clicks) + delta(r.clicks, r.previous_clicks) }),
            h("td", { class: "muted", text: todo(r) }));
        }))));
    }).catch(function (e) { box.innerHTML = ""; box.appendChild(h("p", { class: "muted", text: e.message })); });
    return h("section", { class: "page-card roster-card" }, h("h2", { text: "Roster · letzte " + days + " Tage" }), box);
  }

  // ---------- Label-Konten (nur Betreiber) ----------
  function viewAccounts() {
    if (!ME.user.operator) { location.hash = "#/"; return Promise.resolve(); }
    return api("accounts").then(function (data) {
      var reload = function () { workspacesCache = null; route(); };
      var send = function (path, method, body) { return api(path, { method: method, body: body }).then(reload).catch(onError); };
      var name = h("input", { placeholder: "Name des Labels", maxlength: 80, required: true });
      var limit = h("input", { type: "number", min: 0, max: 1000, value: 10, "aria-label": "Artist-Limit" });
      var cards = data.accounts.map(function (a) {
        var base = "accounts/" + a.id;
        var lim = h("input", { type: "number", min: 0, max: 1000, value: a.limit, "aria-label": "Artist-Limit" });
        var mail = h("input", { type: "email", placeholder: "E-Mail des Label-Verwalters", required: true });
        var pick = h("select", { "aria-label": "Workspace zuordnen" }, [h("option", { value: "", text: "Workspace zuordnen …" })].concat(data.free.map(function (w) { return h("option", { value: w.slug, text: w.name }); })));
        pick.addEventListener("change", function () { if (pick.value) send(base + "/workspaces", "POST", { slug: pick.value }); });
        var chip = function (text, path) {
          return h("li", null, h("span", { text: text }), " ", h("button", { type: "button", class: "linklike", text: "Entfernen", onclick: function () { send(path, "DELETE"); } }));
        };
        return h("section", { class: "page-card" },
          h("h2", { text: a.name }),
          h("p", { class: "muted", text: a.workspaces.length + " von " + a.limit + " Artists" }),
          h("form", { class: "inline-form", onsubmit: function (e) { e.preventDefault(); send(base, "PUT", { limit: Number(lim.value) }); } }, lim, h("button", { class: "btn small", type: "submit", text: "Limit speichern" })),
          h("h3", { text: "Verwalter" }),
          h("ul", { class: "plain" }, a.members.map(function (m) { return chip(m.email, base + "/members/" + m.user_id); })),
          h("form", { class: "inline-form", onsubmit: function (e) { e.preventDefault(); send(base + "/members", "POST", { email: mail.value }); } }, mail, h("button", { class: "btn small", type: "submit", text: "Einladen" })),
          h("h3", { text: "Artists" }),
          h("ul", { class: "plain" }, a.workspaces.map(function (w) { return chip(w.name, base + "/workspaces/" + w.slug); })),
          pick);
      });
      return shell(null, [
        h("header", { class: "page-head" }, h("div", null, h("h1", { text: "Label-Konten" }), h("p", { class: "muted", text: "Ein Konto fasst die Artists eines Labels zusammen. Verwalter sehen alle und legen bis zum Limit selbst neue an." }))),
        h("section", { class: "page-card" }, h("form", { class: "inline-form", onsubmit: function (e) { e.preventDefault(); send("accounts", "POST", { name: name.value, limit: Number(limit.value) }); } }, name, limit, h("button", { class: "btn primary", type: "submit", text: "Konto anlegen" }))),
      ].concat(cards), { section: "accounts" });
    });
  }

  function openWorkspaceModal() {
    var name = h("input", { id: "ws-name", placeholder: "z. B. Mein Label", maxlength: 80, required: true });
    var slug = h("input", { id: "ws-slug", placeholder: "meinlabel", maxlength: 80 });
    var slugTouched = false;
    var preview = h("p", { class: "muted small" });
    function upd() {
      if (!slugTouched) slug.value = slugify(name.value);
      preview.textContent = "Links sehen dann so aus: " + publicUrl(slug.value || "…", "songname");
    }
    name.addEventListener("input", upd);
    slug.addEventListener("input", function () { slugTouched = true; slug.value = slugify(slug.value); upd(); });
    upd();
    var submit = h("button", { class: "btn primary", type: "submit", text: "Workspace anlegen" });
    var account = !ME.user.operator && freeAccounts().length > 1 ? h("select", { id: "ws-account" }, freeAccounts().map(function (a) { return h("option", { value: a.id, text: a.name }); })) : null;
    var modal = modalBox("Neuer Workspace", h("form", {
      onsubmit: function (e) {
        e.preventDefault(); submit.disabled = true;
        api("workspaces", { method: "POST", body: { name: name.value, slug: slug.value, account_id: account ? account.value : undefined } })
          .then(function (ws) { return api("me").then(function (me) { ME.accounts = me.accounts; return ws; }); })
          .then(function (ws) { close(); toast("Workspace „" + ws.name + "“ angelegt"); workspacesCache = null; location.hash = "#/w/" + ws.slug; })
          .catch(onError).then(function () { submit.disabled = false; });
      },
    },
      h("label", { for: "ws-name", text: "Name" }), name,
      h("label", { for: "ws-slug", text: "Kurzname in der Link-Adresse" }), slug, preview,
      account ? h("label", { for: "ws-account", text: "Label-Konto" }) : null, account,
      h("p", { class: "small" }, h("a", { href: "#/umzug", text: "Von einem anderen Dienst wechseln? Workspaces direkt mit Links anlegen →" })),
      h("div", { class: "modal-actions" }, h("button", { class: "btn", type: "button", text: "Abbrechen", onclick: function () { close(); } }), submit)
    ));
    var close = modal.close;
    name.focus();
  }

  // Seitenmodus: Die Dialoge (Team, Einstellungen, Kanäle, Export, Import) erscheinen als eigene Seite im Hauptbereich
  var pageHost = null, pageSlug = null;
  function closeTop() {
    if (pageHost) { location.hash = "#/w/" + encodeURIComponent(pageSlug); return; }
    var o = document.querySelector(".overlay"); if (o) o.remove();
    route();
  }
  function modalBox(title, body) {
    if (pageHost) {
      pageHost.appendChild(h("header", { class: "page-head" }, h("h1", { text: title })));
      pageHost.appendChild(h("section", { class: "page-card" }, body));
      return { close: function () {} };
    }
    var overlay = h("div", { class: "overlay", onclick: function (e) { if (e.target === overlay) close(); } },
      h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title }, h("h2", { text: title }), body));
    function close() { overlay.remove(); document.removeEventListener("keydown", esc); }
    function esc(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", esc);
    document.body.appendChild(overlay);
    return { close: close };
  }

  function openShare(link, url) {
    // Ziel des QR-Codes: kurz gültige Teilen-Seite ohne Anmeldung
    var phoneLink = link.id ? function () {
      return api("links/" + link.id + "/share-token").then(function (d) { return location.origin + "/assets/teilen#" + d.token; });
    } : null;
    window.rlsdShare.open(link, url, { h: h, modal: modalBox, toast: toast, copy: copy, slugify: slugify, phoneLink: phoneLink });
  }

  // ---------- Workspace ----------
  // Merkt sich Ansicht, Sortierung und Typ-Filter pro Browser (nur Komfort; ohne Speicher läuft alles trotzdem)
  var LIST_PREF_KEY = "rlsd.listprefs";
  function loadListPrefs() {
    var d = { view: "list", sort: "new", type: "all" };
    try { var v = JSON.parse(localStorage.getItem(LIST_PREF_KEY) || "{}"); if (v.view === "grid") d.view = "grid"; if (SORTS[v.sort]) d.sort = v.sort; if (v.type) d.type = v.type; } catch (e) { /* egal */ }
    return d;
  }
  function saveListPrefs(p) { try { localStorage.setItem(LIST_PREF_KEY, JSON.stringify(p)); } catch (e) { /* egal */ } }
  var cmpText = function (a, b) { return String(a || "").localeCompare(String(b || ""), "de", { sensitivity: "base", numeric: true }); };
  var cmpDate = function (a, b) { return String(a || "") < String(b || "") ? -1 : String(a || "") > String(b || "") ? 1 : 0; };
  // Sortierungen: label + Vergleichsfunktion. Leere Werte stehen immer hinten.
  var SORTS = {
    new: { label: "Neueste zuerst", fn: function (a, b) { return cmpDate(b.created_at, a.created_at); } },
    old: { label: "Älteste zuerst", fn: function (a, b) { return cmpDate(a.created_at, b.created_at); } },
    edited: { label: "Zuletzt bearbeitet", fn: function (a, b) { return cmpDate(b.updated_at, a.updated_at); } },
    title: { label: "Titel A–Z", fn: function (a, b) { return cmpText(a.title || a.slug, b.title || b.slug); } },
    artist: { label: "Artist A–Z", fn: function (a, b) {
      if (!a.artist !== !b.artist) return a.artist ? -1 : 1;
      return cmpText(a.artist, b.artist) || cmpText(a.title || a.slug, b.title || b.slug); } },
    release: { label: "Release-Datum", fn: function (a, b) {
      if (!a.release_date !== !b.release_date) return a.release_date ? -1 : 1;
      return cmpDate(b.release_date, a.release_date); } },
    clicks: { label: "Meiste Klicks (30 T.)", fn: function (a, b) { return (b.stats.clicks || 0) - (a.stats.clicks || 0); } },
  };

  function viewWorkspace(slug) {
    if (pendingSource) { location.hash = "#/w/" + encodeURIComponent(slug) + "/new"; return Promise.resolve(); }
    return api("workspaces/" + encodeURIComponent(slug)).then(function (ws) {
      var prefs = loadListPrefs();
      var filter = "all", query = "";
      var isAdmin = ROLE_RANK[ws.my_role] >= ROLE_RANK.admin, isEditor = ROLE_RANK[ws.my_role] >= ROLE_RANK.editor;
      var listEl = h("div", { class: "link-list" });
      var countEl = h("span", { class: "muted small result-count" });
      var selected = {};
      var bulkBar = h("div", { class: "bulk-bar", hidden: true });

      // „Offen“: Scanner-Vorschläge warten oder ein wichtiger Dienst fehlt noch
      var KEY_SERVICES = ["spotify", "apple_music"];
      function openReasons(l) {
        if (l.status === "archived") return [];
        var out = [];
        // Nur Vorschläge, die noch nicht als Ziel eingetragen sind (sonst ist es längst erledigt)
        var haveSvc = (l.link_destinations || []).filter(function (d) { return !d.country; }).map(function (d) { return d.service; });
        var sug = (l.scan_found || []).filter(function (f) { return f && f.fuzzy && haveSvc.indexOf(f.service) < 0; });
        if (sug.length) out.push(sug.length + (sug.length === 1 ? " Vorschlag wartet" : " Vorschläge warten"));
        if (l.type === "release" || l.type === "prerelease") {
          var have = (l.link_destinations || []).filter(function (d) { return !d.country; }).map(function (d) { return d.service; });
          var miss = KEY_SERVICES.filter(function (k) { return have.indexOf(k) < 0; });
          if (miss.length) out.push("fehlt: " + miss.map(function (k) { return (SVC[k] || { label: k }).label; }).join(", "));
        }
        return out;
      }
      var openCount = ws.links.filter(function (l) { return openReasons(l).length; }).length;

      // Nachscannen: höchstens 3 Links je Aufruf, damit nichts in ein Zeitlimit läuft
      function rescan(ids) {
        var done = 0, found = 0;
        function step() {
          var part = ids.slice(done, done + 3);
          if (!part.length) { toast(found ? found + " neue Treffer / Vorschläge" : "Nachgescannt – nichts Neues"); workspacesCache = null; route(); return Promise.resolve(); }
          toast("Scanne " + Math.min(done + part.length, ids.length) + " von " + ids.length + " …");
          return api("workspaces/" + ws.slug + "/rescan", { method: "POST", body: { ids: part } }).then(function (r) {
            (r.report || []).forEach(function (x) { found += (x.found || []).length + (x.suggestions || []).length; });
            done += part.length; return step();
          });
        }
        return step().catch(onError);
      }
      function bulk(action, tag) {
        var ids = Object.keys(selected);
        return api("workspaces/" + ws.slug + "/bulk", { method: "POST", body: { ids: ids, action: action, tag: tag } })
          .then(function (r) { toast(r.changed + " Links geändert"); workspacesCache = null; route(); }).catch(onError);
      }
      function drawBulk() {
        var ids = Object.keys(selected);
        bulkBar.hidden = !ids.length;
        bulkBar.innerHTML = "";
        if (!ids.length) return;
        var b = function (label, fn, cls) { return h("button", { type: "button", class: "btn small" + (cls ? " " + cls : ""), text: label, onclick: fn }); };
        bulkBar.appendChild(h("b", { text: ids.length + " ausgewählt" }));
        bulkBar.appendChild(b("Live schalten", function () { bulk("publish"); }));
        bulkBar.appendChild(b("Entwurf", function () { bulk("draft"); }));
        bulkBar.appendChild(b("Archivieren", function () { bulk("archive"); }));
        var tagIn = h("input", { class: "bulk-tag", type: "text", placeholder: "Tag …", maxlength: 40, "aria-label": "Tag" });
        bulkBar.appendChild(tagIn);
        bulkBar.appendChild(b("+ Tag", function () { if (tagIn.value.trim()) bulk("tag_add", tagIn.value.trim()); else tagIn.focus(); }));
        bulkBar.appendChild(b("− Tag", function () { if (tagIn.value.trim()) bulk("tag_remove", tagIn.value.trim()); else tagIn.focus(); }));
        bulkBar.appendChild(b("Nachscannen", function () { rescan(ids); }));
        bulkBar.appendChild(b("Alle sichtbaren", function () { visible().forEach(function (l) { selected[l.id] = true; }); draw(); }, "ghost"));
        bulkBar.appendChild(b("Auswahl aufheben", function () { selected = {}; draw(); }, "ghost"));
      }
      function checkEl(l) {
        if (!isEditor) return null;
        return h("input", { type: "checkbox", class: "sel-check", checked: !!selected[l.id], "aria-label": "Auswählen: " + (l.title || l.slug),
          onclick: function (e) { e.stopPropagation(); }, onchange: function (e) { if (e.target.checked) selected[l.id] = true; else delete selected[l.id]; drawBulk(); } });
      }

      function visible() {
        var items = ws.links.filter(function (l) {
          var okStatus = filter === "all" ? l.status !== "archived" : filter === "open" ? openReasons(l).length > 0 : l.status === filter;
          var okType = prefs.type === "all" || l.type === prefs.type;
          var hay = [l.title, l.artist, l.slug].concat(l.tags || []).join(" ").toLowerCase();
          return okStatus && okType && (!query || hay.indexOf(query) >= 0);
        });
        return items.slice().sort(SORTS[prefs.sort].fn);
      }
      function actions(l, url) {
        return [
          h("button", { class: "btn small", type: "button", text: "Teilen", title: "Story- und Beitragsbild zum Link", onclick: function () { openShare(l, url); } }),
          h("button", { class: "icon-btn", type: "button", title: "Link kopieren", "aria-label": "Link kopieren", text: "⧉", onclick: function () { copy(url); } }),
          h("a", { class: "icon-btn", href: url, target: "_blank", rel: "noopener", title: "Öffnen", "aria-label": "Öffnen", text: "↗" }),
        ].concat(isEditor && (l.type === "release" || l.type === "prerelease") ? [
          h("button", { class: "icon-btn", type: "button", title: "Jetzt nachscannen", "aria-label": "Jetzt nachscannen", text: "↻", onclick: function () { rescan([l.id]); } }),
        ] : []);
      }
      function rowEl(l) {
        var url = linkUrl(ws.slug, l.slug, l.short_code);
        return h("div", { class: "link-row" },
          h("div", { class: "sel-wrap" }, l.cover_url ? h("img", { class: "thumb", src: l.cover_url, alt: "", loading: "lazy" }) : h("div", { class: "thumb ph" }), checkEl(l)),
          h("a", { class: "link-main", href: "#/l/" + l.id },
            h("b", { text: l.title || l.slug }),
            h("span", { class: "muted", text: [l.artist, "/" + ws.slug + "/" + l.slug].filter(Boolean).join(" · ") }),
            openReasons(l).length ? h("span", { class: "open-note", text: "Offen: " + openReasons(l).join(" · ") }) : null,
            (l.tags && l.tags.length) ? h("span", { class: "tags" }, l.tags.slice(0, 4).map(function (t) { return h("em", { text: "#" + t }); })) : null),
          h("span", { class: "tag", text: TYPE_LABEL[l.type] || l.type }),
          h("span", { class: "pill " + l.status, text: STATUS_LABEL[l.status] }),
          h("div", { class: "kpis" },
            h("span", null, h("b", { text: fmt(l.stats.visits) }), " Besuche"),
            h("span", null, h("b", { text: fmt(l.stats.clicks) }), " Klicks"),
            h("span", null, h("b", { text: rate(l.stats.clicks, l.stats.visits) }), " Quote")),
          h("div", { class: "row-actions" }, actions(l, url),
            h("a", { class: "btn small", href: "#/l/" + l.id, text: isEditor ? "Bearbeiten" : "Ansehen" })));
      }
      function cardEl(l) {
        var url = linkUrl(ws.slug, l.slug, l.short_code);
        return h("div", { class: "link-card" },
          h("a", { class: "card-cover", href: "#/l/" + l.id, "aria-label": (l.title || l.slug) + (isEditor ? " bearbeiten" : " ansehen") },
            l.cover_url ? h("img", { src: l.cover_url, alt: "", loading: "lazy" }) : h("span", { class: "card-ph", text: (l.title || l.slug || "?").charAt(0).toUpperCase() }),
            h("span", { class: "pill " + l.status, text: STATUS_LABEL[l.status] })),
          h("div", { class: "card-check" }, checkEl(l)),
          h("div", { class: "card-body" },
            h("a", { class: "card-title", href: "#/l/" + l.id, text: l.title || l.slug }),
            h("span", { class: "muted small card-artist", text: l.artist || "–" }),
            h("div", { class: "card-meta" },
              h("span", { class: "tag", text: TYPE_LABEL[l.type] || l.type }),
              h("span", { class: "muted small", text: fmt(l.stats.clicks) + " Klicks" }),
              h("div", { class: "row-actions" }, actions(l, url)))));
      }
      function draw() {
        listEl.innerHTML = "";
        listEl.className = prefs.view === "grid" ? "link-grid" : "link-list";
        var items = visible();
        // Auswahl nur für sichtbare Links behalten, damit nichts Verstecktes mitgeändert wird
        var vis = {}; items.forEach(function (l) { vis[l.id] = true; });
        Object.keys(selected).forEach(function (id) { if (!vis[id]) delete selected[id]; });
        drawBulk();
        countEl.textContent = items.length + (items.length === 1 ? " Link" : " Links");
        if (!items.length) {
          listEl.className = "link-list";
          listEl.appendChild(h("div", { class: "empty-state" },
            h("div", { class: "empty-art" }),
            h("h3", { text: ws.links.length ? "Keine Links in dieser Ansicht" : "Noch keine Links" }),
            h("p", { class: "muted", text: ws.links.length ? "Filter oder Suche zurücksetzen, um alle Links zu sehen." : "Füge einen Spotify-Link oder eine UPC ein – den Rest erledigt der Scanner." }),
            isEditor && !ws.links.length ? h("a", { class: "btn primary", href: "#/w/" + ws.slug + "/new", text: "+ Ersten Link anlegen" }) : null,
            isEditor && !ws.links.length ? h("p", null, h("a", { href: "#/w/" + ws.slug + "/import", text: "Von einem anderen Dienst wechseln →" })) : null));
          return;
        }
        var lastGroup = null;
        items.forEach(function (l) {
          // Bei „Artist A–Z“ erscheinen Überschriften je Artist
          if (prefs.sort === "artist") {
            var g = l.artist || "Ohne Artist";
            if (g !== lastGroup) {
              lastGroup = g;
              var n = items.filter(function (x) { return (x.artist || "Ohne Artist") === g; }).length;
              listEl.appendChild(h("div", { class: "group-head" }, h("b", { text: g }), h("span", { class: "muted small", text: String(n) })));
            }
          }
          listEl.appendChild(prefs.view === "grid" ? cardEl(l) : rowEl(l));
        });
      }

      var tabs = h("div", { class: "tabs" }, [["all", "Alle"], ["published", "Live"], ["draft", "Entwürfe"]].concat(openCount && isEditor ? [["open", "Offen (" + openCount + ")"]] : []).concat([["archived", "Archiv"]]).map(function (t) {
        return h("button", { type: "button", class: "tab" + (t[0] === filter ? " active" : ""), text: t[1], onclick: function (e) {
          filter = t[0];
          tabs.querySelectorAll(".tab").forEach(function (b) { b.classList.remove("active"); });
          e.currentTarget.classList.add("active"); draw();
        } });
      }));
      var sortSel = h("select", { class: "chip-select", "aria-label": "Sortieren", onchange: function (e) { prefs.sort = e.target.value; saveListPrefs(prefs); draw(); } },
        Object.keys(SORTS).map(function (k) { return h("option", { value: k, text: SORTS[k].label, selected: k === prefs.sort }); }));
      // Nur Typen anbieten, die es im Workspace gibt
      var usedTypes = TYPES.filter(function (t) { return ws.links.some(function (l) { return l.type === t[0]; }); });
      if (prefs.type !== "all" && !usedTypes.some(function (t) { return t[0] === prefs.type; })) prefs.type = "all";
      var typeSel = usedTypes.length > 1 ? h("select", { class: "chip-select", "aria-label": "Nach Art filtern", onchange: function (e) { prefs.type = e.target.value; saveListPrefs(prefs); draw(); } },
        [h("option", { value: "all", text: "Alle Arten", selected: prefs.type === "all" })].concat(
          usedTypes.map(function (t) { return h("option", { value: t[0], text: t[1], selected: t[0] === prefs.type }); }))) : null;
      var viewBtns = {};
      var viewToggle = h("div", { class: "view-toggle", role: "group", "aria-label": "Ansicht" }, [["list", "Liste", "list"], ["grid", "Große Symbole", "grid"]].map(function (v) {
        viewBtns[v[0]] = h("button", { type: "button", class: "view-btn" + (prefs.view === v[0] ? " on" : ""), title: v[1], "aria-label": v[1], "aria-pressed": prefs.view === v[0] ? "true" : "false", onclick: function () {
          prefs.view = v[0]; saveListPrefs(prefs);
          Object.keys(viewBtns).forEach(function (k) { viewBtns[k].classList.toggle("on", k === prefs.view); viewBtns[k].setAttribute("aria-pressed", k === prefs.view ? "true" : "false"); });
          draw();
        } }, navIcon(v[2], 17));
        return viewBtns[v[0]];
      }));
      var totals = ws.links.reduce(function (a, l) { a.v += l.stats.visits; a.c += l.stats.clicks; a.s += l.stats.spotify_clicks; return a; }, { v: 0, c: 0, s: 0 });
      draw();
      return shell(ws.slug, [
        h("header", { class: "page-head" },
          h("div", null, h("h1", { text: ws.name }), h("p", { class: "muted", text: ME.baseUrl.replace(/^https?:\/\//, "") + "/" + ws.slug + "/…" })),
          h("div", { class: "head-actions" },
            isEditor ? h("a", { class: "btn primary", href: "#/w/" + ws.slug + "/new", text: "+ Neuer Link" }) : h("span", { class: "tag", text: "Nur Ansicht" }))),
        isAdmin && !ws.imprint_url && !(ws.imprint && ws.imprint.name) ? h("div", { class: "hint soft" }, "Deine Links zeigen im Seitenfuß noch das Impressum von " + ME.brand + ". ",
          h("button", { class: "linklike", type: "button", text: "Eigenes Impressum hinterlegen", onclick: function () { location.hash = "#/w/" + ws.slug + "/settings"; } })) : null,
        h("div", { class: "stat-tiles" },
          tile("Links", fmt(ws.links.length)), tile("Besuche (30 T.)", fmt(totals.v)),
          tile("Klicks (30 T.)", fmt(totals.c)), tile("Klickquote", rate(totals.c, totals.v)), tile("Spotify-Klicks", fmt(totals.s))),
        h("div", { class: "list-tools" },
          tabs,
          h("div", { class: "list-controls" },
            h("input", { class: "search", type: "search", placeholder: "Suchen: Titel, Artist, Tag …", oninput: function (e) { query = e.target.value.trim().toLowerCase(); draw(); } }),
            typeSel, sortSel, viewToggle)),
        h("div", { class: "result-line" }, countEl),
        bulkBar,
        listEl,
      ], { slug: ws.slug, name: ws.name, role: ws.my_role, section: "links" });
    });
  }
  var ROLE_RANK = { viewer: 1, editor: 2, admin: 3, owner: 4 };
  var ROLE_LABEL = { viewer: "Betrachter", editor: "Bearbeiter", admin: "Admin", owner: "Besitzer" };
  var ROLE_HELP = {
    viewer: "sieht Links und Statistik",
    editor: "legt Links an, bearbeitet und löscht sie, exportiert Daten",
    admin: "zusätzlich Team, Kanäle und Einstellungen des Workspace",
    owner: "wie Admin, darf außerdem Besitzer ernennen",
  };

  // Team eines Workspace: Mitglieder einladen, Rollen ändern, entfernen
  function openTeam(ws) {
    var canOwner = ws.my_role === "owner" || ME.user.operator;
    var listEl = h("div", { class: "team-list" });
    function roleSelect(value, onchange, disabled) {
      var sel = h("select", { disabled: disabled, onchange: onchange });
      Object.keys(ROLE_LABEL).forEach(function (r) {
        if (r === "owner" && !canOwner && value !== "owner") return;
        sel.appendChild(h("option", { value: r, text: ROLE_LABEL[r], selected: r === value }));
      });
      return sel;
    }
    function load() {
      return api("workspaces/" + ws.slug + "/members").then(function (members) {
        listEl.innerHTML = "";
        members.forEach(function (m) {
          var locked = m.role === "owner" && !canOwner;
          var sel = roleSelect(m.role, function () {
            api("workspaces/" + ws.slug + "/members/" + m.user_id, { method: "PUT", body: { role: sel.value } })
              .then(function () { toast("Rolle geändert"); }).catch(function (e) { onError(e); load(); });
          }, locked);
          listEl.appendChild(h("div", { class: "team-row" },
            h("div", { class: "team-who" }, h("b", { text: m.email }),
              h("span", { class: "muted small", text: m.disabled ? "gesperrt" : m.last_login_at ? "zuletzt angemeldet " + new Date(m.last_login_at).toLocaleDateString("de-DE") : "noch nicht angemeldet" })),
            sel,
            locked ? null : h("button", { class: "linklike danger", type: "button", text: "Entfernen", onclick: function () {
              if (!window.confirm(m.email + " aus dem Team entfernen? Der Zugriff endet sofort.")) return;
              api("workspaces/" + ws.slug + "/members/" + m.user_id, { method: "DELETE" })
                .then(function () { toast("Entfernt"); return load(); }).catch(onError);
            } })));
        });
        if (!members.length) listEl.appendChild(h("p", { class: "muted", text: "Noch niemand im Team." }));
      }).catch(onError);
    }
    var email = h("input", { type: "email", id: "tm-mail", required: true, placeholder: "name@email.de", autocomplete: "off" });
    var help = h("p", { class: "muted small", text: ROLE_HELP.editor });
    var role = roleSelect("editor", function () { help.textContent = ROLE_HELP[role.value]; }, false);
    var add = h("button", { class: "btn primary", type: "submit", text: "Einladen" });
    var modal = modalBox("Team von " + ws.name, h("div", null,
      listEl,
      h("form", { class: "team-add", onsubmit: function (e) {
        e.preventDefault(); add.disabled = true;
        api("workspaces/" + ws.slug + "/members", { method: "POST", body: { email: email.value, role: role.value } })
          .then(function (r) { toast(r && r.mailed ? "Eingeladen – Anmelde-Code per Mail gesendet" : "Eingeladen – Person kann sich jetzt mit E-Mail-Code anmelden"); email.value = ""; return load(); })
          .catch(onError).then(function () { add.disabled = false; });
      } },
        h("label", { for: "tm-mail", text: "Person einladen" }),
        h("div", { class: "team-add-row" }, email, role, add),
        help,
        h("p", { class: "muted small", text: "Die Person öffnet " + location.origin + "/admin, gibt ihre E-Mail-Adresse ein und bekommt einen Anmelde-Code. Ein Passwort gibt es nicht." })),
      h("div", { class: "modal-actions" }, h("button", { class: "btn", type: "button", text: "Schließen", onclick: function () { closeTop(); } }))));
    load();
  }

  // Workspace-Einstellungen: Name und (optional) eigene Rechtstexte für den Seitenfuß
  function openSettings(ws) {
    var I = ws.imprint || {};
    var mode = I.name ? "hosted" : ws.imprint_url ? "link" : "std";
    var name = h("input", { value: ws.name || "", maxlength: 80 });
    var logoUrl = ws.logo_url || "";
    var logoThumb = h("div", { class: "logo-thumb" });
    var logoFile = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1" });
    var logoUp = h("button", { class: "btn small", type: "button", text: "Logo hochladen" });
    var logoDel = h("button", { class: "linklike", type: "button", text: "Entfernen" });
    function drawLogo() {
      logoThumb.innerHTML = "";
      logoThumb.appendChild(wsMark({ name: name.value || ws.name || "?", logo_url: logoUrl }, "ws-avatar big"));
      logoDel.hidden = !logoUrl;
      logoUp.textContent = logoUrl ? "Logo ersetzen" : "Logo hochladen";
    }
    logoUp.addEventListener("click", function () { logoFile.click(); });
    logoDel.addEventListener("click", function () { logoUrl = ""; drawLogo(); });
    logoFile.addEventListener("change", function () {
      logoUp.disabled = true; logoUp.textContent = "Lade hoch …";
      uploadLogoFile(logoFile.files[0], function (url) { logoUrl = url; }).then(function () { logoUp.disabled = false; drawLogo(); });
    });
    var slugIn = h("input", { value: ws.slug || "", maxlength: 80, autocapitalize: "off", spellcheck: "false" });
    var legal = h("input", { value: ws.legal_name || "", maxlength: 120, placeholder: "leer = " + (ws.name || "Name des Workspace") });
    var imp = h("input", { value: ws.imprint_url || "", type: "url", placeholder: "https://deine-seite.de/impressum" });
    var pri = h("input", { value: ws.privacy_url || "", type: "url", placeholder: "https://deine-seite.de/datenschutz" });
    var f = {
      name: h("input", { value: I.name || "", maxlength: 120, placeholder: "Vor- und Nachname oder Firma" }),
      address: h("textarea", { rows: 3, maxlength: 300, placeholder: "Straße Nr.\nPLZ Ort\nLand" }),
      email: h("input", { value: I.email || "", type: "email", maxlength: 160 }),
      phone: h("input", { value: I.phone || "", maxlength: 60, placeholder: "optional" }),
      representative: h("input", { value: I.representative || "", maxlength: 160, placeholder: "optional, z. B. Geschäftsführer" }),
      register: h("input", { value: I.register || "", maxlength: 160, placeholder: "optional, z. B. Amtsgericht …, HRB …" }),
      vat: h("input", { value: I.vat || "", maxlength: 40, placeholder: "optional" }),
    };
    f.address.value = I.address || "";
    var err = h("p", { class: "form-error" });
    var row = function (label, input, hint) { return h("div", { class: "field" }, h("label", { text: label }), input, hint ? h("p", { class: "hint-text", text: hint }) : null); };
    var opt = function (val, title, sub) {
      var r = h("input", { type: "radio", name: "legal-mode", value: val });
      r.checked = mode === val;
      r.addEventListener("change", function () { mode = val; sync(); });
      return h("label", { class: "choice" }, r, h("span", null, h("b", { text: title }), h("small", { class: "muted", text: sub })));
    };
    var linkBox = h("div", { class: "choice-body" }, row("Link zum Impressum", imp), row("Link zur Datenschutzerklärung", pri));
    var hostBox = h("div", { class: "choice-body" },
      row("Name / Firma", f.name), row("Anschrift", f.address, "Muss eine erreichbare Postanschrift sein. Wer die Privatadresse nicht zeigen will, nutzt eine Impressum-Adresse eines Dienstleisters."),
      row("E-Mail", f.email), row("Telefon", f.phone), row("Vertreten durch", f.representative), row("Registereintrag", f.register), row("USt-IdNr.", f.vat),
      h("p", { class: "muted small", text: "Wir erstellen daraus dein Impressum und eine passende Datenschutzerklärung – unter " + ME.baseUrl.replace(/^https?:\/\//, "") + "/" + ws.slug + "/impressum." }));
    function sync() { linkBox.hidden = mode !== "link"; hostBox.hidden = mode !== "hosted"; }
    var save = h("button", { class: "btn primary", type: "button", text: "Speichern" });
    var card = function (title, sub, kids) {
      return h("section", { class: "set-card" }, h("header", null, h("h3", { text: title }), sub ? h("p", { class: "muted small", text: sub }) : null), kids);
    };
    var m = modalBox("Einstellungen – " + ws.name, h("div", { class: "settings sections" },
      card("Profil", "So erscheint dieser Workspace im Backend.", h("div", { class: "profile-grid" },
        h("div", { class: "logo-col" }, logoThumb, h("div", { class: "cover-actions" }, logoUp, logoDel, logoFile),
          h("p", { class: "hint-text", text: "Quadratisch ist am besten. JPEG, PNG oder WebP." })),
        h("div", { class: "profile-fields" },
          row("Name", name),
          row("Workspace-URL", slugIn, "Deine Links liegen unter " + ME.baseUrl.replace(/^https?:\/\//, "") + "/" + ws.slug + "/… Ändern ist gefahrlos: Die alte Adresse leitet weiter, Links und QR-Codes laufen weiter.")))),
      card("Anzeige auf den Link-Seiten", "Was Besucher im Seitenfuß deiner Links sehen.",
        row("Im Seitenfuß angezeigt als", legal, "Erscheint als „Eine Seite von …“. Leer = Name des Workspace.")),
      card("Impressum & Datenschutz", "Pflichtangaben im Seitenfuß aller Links dieses Workspace.", h("div", null,
        h("div", { class: "choices" },
          opt("std", "Standard von " + ME.brand, "Links verweisen auf Impressum und Datenschutz von " + ME.brand + "."),
          opt("link", "Meine Website", "Ich habe eigene Seiten und verlinke sie."),
          opt("hosted", "Hier anlegen", "Ich habe keine eigene Website – " + ME.brand + " zeigt mein Impressum.")),
        linkBox, hostBox)),
      h("div", { class: "set-save" }, err, save)));
    sync(); drawLogo();
    name.addEventListener("input", function () { if (!logoUrl) drawLogo(); });
    save.addEventListener("click", function () {
      err.textContent = ""; save.disabled = true;
      var body = { name: name.value, slug: slugIn.value, logo_url: logoUrl, legal_name: legal.value, imprint_url: "", privacy_url: "", imprint: null };
      if (mode === "link") { body.imprint_url = imp.value; body.privacy_url = pri.value; }
      if (mode === "hosted") { body.imprint = {}; Object.keys(f).forEach(function (k) { body.imprint[k] = f[k].value; }); }
      api("workspaces/" + ws.slug, { method: "PUT", body: body })
        .then(function (res) {
          m.close(); toast("Gespeichert"); workspacesCache = null;
          var ns = res && res.slug;
          if (ns && ns !== ws.slug) location.hash = "#/w/" + ns + "/settings"; else route();
        })
        .catch(function (e) { err.textContent = (e && e.message) || "Speichern fehlgeschlagen."; })
        .then(function () { save.disabled = false; });
    });
  }

  // Daten-Export (CSV) – im Paket Label Pro
  function openExport(ws) {
    var allowed = ws.plan === "label_pro" || ws.plan === "enterprise";
    if (!allowed) {
      modalBox("Daten-Export", h("div", null,
        h("p", { text: "Mit dem Export lädst du alle Besuche und Klicks deiner Links als Tabelle herunter – für Excel, Google Sheets oder dein eigenes Reporting." }),
        h("p", { class: "muted small", text: "Der Export ist im Paket Label Pro enthalten. Die Statistik im Dashboard steht dir in jedem Paket zur Verfügung." })));
      return;
    }
    var kind = h("select", null, h("option", { value: "clicks", text: "Klicks auf Dienste" }), h("option", { value: "visits", text: "Besuche" }));
    var days = h("select", null, h("option", { value: "30", text: "Letzte 30 Tage" }), h("option", { value: "90", text: "Letzte 90 Tage" }), h("option", { value: "365", text: "Letztes Jahr" }));
    days.value = "90";
    var go = h("button", { class: "btn primary", type: "button", text: "CSV herunterladen" });
    var m = modalBox("Daten-Export – " + ws.name, h("div", null,
      h("p", { class: "muted small", text: "Eine Zeile pro Besuch bzw. Klick, mit Link, Kanal, Land, Gerät und Kampagne. Ohne IP-Adressen. Öffnet direkt in Excel." }),
      h("div", { class: "field" }, h("label", { text: "Daten" }), kind),
      h("div", { class: "field" }, h("label", { text: "Zeitraum" }), days),
      h("div", { class: "modal-actions" }, go)));
    go.addEventListener("click", function () {
      go.disabled = true;
      fetch("/api/admin/workspaces/" + encodeURIComponent(ws.slug) + "/export?kind=" + kind.value + "&days=" + days.value, { credentials: "same-origin" })
        .then(function (res) {
          if (!res.ok) return res.json().then(function (d) { throw new Error(d.error || "Export fehlgeschlagen"); });
          var name = ((res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/) || [])[1] || "export.csv";
          return res.blob().then(function (b) {
            var a = h("a", { href: URL.createObjectURL(b), download: name }); document.body.appendChild(a); a.click(); a.remove();
            toast("Export heruntergeladen"); m.close();
          });
        })
        .catch(onError)
        .then(function () { go.disabled = false; });
    });
  }

  // ---------- Fans: E-Mail-Liste ----------
  function openFans(ws) {
    var status = "all", q = "";
    var listHost = h("div", null, h("p", { class: "muted", text: "Lade …" }));
    var info = h("div");
    var STAT = { pending: "unbestätigt", confirmed: "bestätigt", unsubscribed: "abgemeldet" };
    function load() {
      api("workspaces/" + ws.slug + "/fans?status=" + (status === "all" ? "" : status) + "&q=" + encodeURIComponent(q)).then(function (r) {
        info.innerHTML = "";
        info.appendChild(h("p", null, h("b", { text: fmt(r.counts.confirmed) }), " bestätigt · ", fmt(r.counts.pending), " unbestätigt · ", fmt(r.counts.unsubscribed), " abgemeldet"));
        if (!r.mail_ready) info.appendChild(h("p", { class: "tag", text: "Bestätigungs-Mails sind noch nicht eingerichtet (Mail-Dienst fehlt). Bis dahin ist der Block „E-Mail-Liste“ auf deinen Seiten ausgeblendet und nimmt keine Eintragungen an." }));
        listHost.innerHTML = "";
        if (!r.fans.length) { listHost.appendChild(h("p", { class: "muted", text: "Noch keine Eintragungen. Füge in einer Bio-Seite den Block „E-Mail-Liste“ hinzu." })); return; }
        r.fans.forEach(function (f) {
          listHost.appendChild(h("div", { class: "ch-row" },
            h("div", { class: "ch-main" }, h("b", { text: f.email }), h("small", { class: "muted", text: STAT[f.status] + " · " + new Date(f.created_at).toLocaleDateString("de-DE") + (f.link ? " · " + f.link : "") + (f.channel_code ? " · " + f.channel_code : "") })),
            h("button", { class: "btn small", type: "button", text: "Löschen", onclick: function () {
              if (!confirm(f.email + " endgültig löschen?")) return;
              api("workspaces/" + ws.slug + "/fans/" + f.id, { method: "DELETE" }).then(function () { toast("Gelöscht"); load(); }).catch(onError);
            } })));
        });
      }).catch(onError);
    }
    var sel = h("select", null, [["all", "Alle"], ["confirmed", "Bestätigt"], ["pending", "Unbestätigt"], ["unsubscribed", "Abgemeldet"]].map(function (o) { return h("option", { value: o[0], text: o[1] }); }));
    sel.addEventListener("change", function () { status = sel.value; load(); });
    var search = h("input", { placeholder: "E-Mail suchen", type: "search" });
    search.addEventListener("input", function () { q = search.value; clearTimeout(search._t); search._t = setTimeout(load, 300); });
    function download(all) {
      fetch("/api/admin/workspaces/" + encodeURIComponent(ws.slug) + "/export?kind=fans" + (all ? "&status=all" : ""), { credentials: "same-origin" })
        .then(function (res) {
          if (!res.ok) return res.json().then(function (d) { throw new Error(d.error || "Export fehlgeschlagen"); });
          return res.blob().then(function (b) { var a = h("a", { href: URL.createObjectURL(b), download: ws.slug + "-fans.csv" }); document.body.appendChild(a); a.click(); a.remove(); });
        }).catch(onError);
    }
    modalBox("Fans – " + ws.name, h("div", null,
      h("p", { class: "muted small", text: "Eintragungen über den Block „E-Mail-Liste“ deiner Bio-Seiten. Nur bestätigte Adressen (Double-Opt-in) dürfen Mails bekommen. Die Liste gehört dir: Export jederzeit als CSV, passend für Mailchimp & Co." }),
      info,
      h("div", { class: "modal-actions" }, sel, search,
        h("button", { class: "btn primary", type: "button", text: "Bestätigte als CSV", onclick: function () { download(false); } }),
        h("button", { class: "btn", type: "button", text: "Alle als CSV", onclick: function () { download(true); } })),
      listHost));
    load();
  }

  function openChannels(ws) {
    var list = h("div", { class: "ch-list" });
    function draw() {
      list.innerHTML = "";
      (ws.channels || []).forEach(function (c) {
        list.appendChild(h("div", { class: "ch-row" },
          h("span", { class: "ch-code", text: c.code }),
          h("div", { class: "ch-main" }, h("b", { text: c.name }), h("small", { class: "muted", text: c.kind === "paid" ? "Bezahlt (Ads)" : "Eigene Kanäle" })),
          h("button", { type: "button", class: "icon-btn danger", title: "Kanal löschen", text: "✕", onclick: function () {
            if (!confirm("Kanal „" + c.name + "“ löschen? Bereits gezählte Besuche bleiben erhalten.")) return;
            api("channels/" + c.id, { method: "DELETE" }).then(function () { ws.channels = ws.channels.filter(function (x) { return x.id !== c.id; }); draw(); }).catch(onError);
          } })));
      });
      if (!(ws.channels || []).length) list.appendChild(h("p", { class: "muted small", text: "Noch keine Kanäle." }));
    }
    var name = h("input", { placeholder: "z. B. Plakat Berlin" });
    var codeIn = h("input", { placeholder: "Kürzel, z. B. plakat", maxlength: "12", style: "max-width:150px", oninput: function (e) { e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""); } });
    var kind = h("select", null, h("option", { value: "owned", text: "Eigene Kanäle" }), h("option", { value: "paid", text: "Bezahlt (Ads)" }));
    function reload() { return api("workspaces/" + ws.slug).then(function (fresh) { ws.channels = fresh.channels; draw(); }); }
    draw();
    modalBox("Kanäle – " + ws.name, h("div", null,
      h("p", { class: "muted small", text: "Jeder Kanal hat ein Kürzel (2–12 Buchstaben oder Ziffern). Link-Beispiel: …/" + ws.slug + "/songname/ig – so siehst du genau, woher Besuche und Klicks kommen." }),
      list,
      h("div", { class: "ch-add" }, name, codeIn, kind, h("button", { class: "btn", type: "button", text: "Hinzufügen", onclick: function () {
        api("workspaces/" + ws.slug + "/channels", { method: "POST", body: { name: name.value, code: codeIn.value, kind: kind.value } })
          .then(function () { name.value = ""; codeIn.value = ""; return reload(); }).catch(onError);
      } })),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", type: "button", text: "Standard-Kanäle anlegen", onclick: function () {
          api("workspaces/" + ws.slug + "/channels/defaults", { method: "POST" }).then(function (r) { toast(r.added + " Kanäle angelegt"); return reload(); }).catch(onError);
        } }),
        h("button", { class: "btn primary", type: "button", text: "Fertig", onclick: function () { closeTop(); } }))));
  }

  // ---------- Tracking: Meta Pixel + Conversions API, TikTok Pixel + Events API ----------
  var LIGHT = { green: ["#16a34a", "Läuft"], yellow: ["#d97706", "Eingeschränkt"], red: ["#dc2626", "Fehler"], grey: ["#9ca3af", "Noch keine Daten"] };
  var CLICK_EVENT_LABEL = {
    lead: "Lead (empfohlen: Meta kennt „Lead“ fertig, Kampagnen können direkt darauf optimieren)",
    spotify_lead: "Lead nur bei Spotify-Klicks, andere Dienste als „ServiceClick“",
    custom: "Eigene Ereignisse „SpotifyClick“ / „ServiceClick“ (Conversion in Meta von Hand anlegen)",
  };
  function openTracking(ws) {
    var host = h("div", { class: "page-host" });
    var body = h("div", null, h("p", { class: "muted", text: "Lade …" }));
    modalBox("Tracking – " + ws.name, body);
    function field(label, input, hint) {
      return h("label", { class: "field" }, h("span", { text: label }), input, hint ? h("small", { class: "muted", text: hint }) : null);
    }
    var banner = null;
    function say(ok, text) {
      if (!banner) return;
      banner.className = "track-result " + (ok ? "ok" : "bad"); banner.textContent = (ok ? "✓ " : "✗ ") + text;
      banner.hidden = false; banner.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    function draw(st) {
      body.innerHTML = "";
      banner = h("div", { class: "track-result", hidden: true, role: "status" });
      body.appendChild(banner);
      var hl = st.health, light = hl ? LIGHT[hl.level] : LIGHT.grey;
      if (hl && hl.level === "grey") light = [LIGHT.grey[0], (st.meta || st.tiktok) ? "Verbunden – wartet auf die ersten Besuche" : "Noch kein Pixel eingerichtet"];
      body.appendChild(h("div", { class: "track-health" },
        h("i", { class: "dot", style: "background:" + light[0] }),
        h("div", null, h("b", { text: light[1] }),
          h("small", { class: "muted", text: hl ? " · letzte 7 Tage: " + fmt(hl.visits) + " Besuche, " + fmt(hl.clicks) + " Klicks" + (hl.consent_rate != null ? ", " + hl.consent_rate + " % Zustimmung" : "") : "" }),
          h("ul", { class: "track-notes" }, ((hl && hl.notes) || []).map(function (n) { return h("li", { text: n }); })))));
      // Einrichtungs-Assistent: zeigt, welche Schritte erledigt sind und was als Nächstes fehlt
      (function () {
        var mm = st.meta || {}, tt = st.tiktok || {};
        var steps = [
          [!!(mm.id || tt.id || st.global_meta), "Pixel-ID eingetragen", "Trage unten die Pixel-ID aus dem Meta Events Manager (oder den TikTok-Pixel-Code) ein."],
          [!!(mm.has_token || tt.has_token || (st.global_meta && st.global_meta.has_token)), "Zugriffstoken eingetragen (Server-Tracking)", "Erzeuge im Events Manager unter Conversions API ein Zugriffstoken und füge es ein. Ohne Token läuft nur der Browser-Pixel, den Adblocker oft stoppen."],
          [!!(hl && hl.sent > 0), "Server-Ereignisse kommen bei Meta/TikTok an", "Öffne deine Link-Seite in einem privaten Tab, stimme dem Cookie-Hinweis zu und klicke einen Dienst an. Bei Meta erscheint das Ereignis unter „Test-Ereignisse“ (dafür den Test-Code unter „Erweitert“ eintragen)."],
          [!!(hl && hl.visits > 0), "Erste echte Besuche gezählt", "Teile einen Kanal-Link (z. B. …/songname/meta) in deiner Anzeige als Ziel-URL."],
          [!!(hl && hl.consent_rate != null && hl.consent_rate >= 15), "Zustimmungsquote im Blick (ab ca. 15 % brauchbar)", "Meta optimiert nur auf zugestimmte Besucher. Eine niedrige Quote ist normal, Kampagnenbudget daher etwas höher ansetzen."],
        ];
        var next = steps.filter(function (x) { return !x[0]; })[0];
        body.appendChild(h("section", { class: "panel" }, h("h2", { text: "Einrichtungs-Assistent" }),
          h("ul", { class: "track-notes" }, steps.map(function (x) { return h("li", { text: (x[0] ? "✓ " : "○ ") + x[1] }); })),
          next ? h("p", { class: "small" }, h("b", { text: "Als Nächstes: " }), next[2]) : h("p", { class: "small", text: "Alles erledigt. In Meta bei der Kampagne das Ziel „Leads“ bzw. „Conversions“ wählen und als Ereignis „Lead“ verwenden." })));
      })();
      body.appendChild(h("p", { class: "muted small", text: "Besuche und Klicks zählt RLSD immer selbst, mit und ohne Pixel (ohne IP-Speicherung). Die Pixel unten senden zusätzlich Ereignisse an Meta und TikTok, damit Anzeigen auf echte Klicks zu Spotify & Co. optimieren. Das passiert nur nach Zustimmung im Cookie-Hinweis, im Browser und doppelt abgesichert vom Server (gleiche Ereignis-ID, wird einmal gezählt)." }));
      if (st.global_meta) body.appendChild(h("p", { class: "tag", text: "Aktuell gilt der globale Meta-Pixel " + st.global_meta.id + " aus den Cloudflare-Einstellungen. Ein Pixel hier überschreibt ihn für diesen Workspace." }));

      var m = st.meta || {}, t = st.tiktok || {};
      var mId = h("input", { value: m.id || "", placeholder: "z. B. 123456789012345", inputmode: "numeric" });
      var mTok = h("input", { type: "password", placeholder: m.has_token ? "•••••••• gespeichert – leer lassen zum Behalten" : "Token einfügen", autocomplete: "off" });
      var mTest = h("input", { value: m.test_code || "", placeholder: "Nur zum Testen, z. B. TEST12345" });
      var ev = h("select", null, st.click_events.map(function (k) { return h("option", { value: k, text: CLICK_EVENT_LABEL[k] || k, selected: (m.click_event || "lead") === k }); }));
      var tId = h("input", { value: t.id || "", placeholder: "z. B. C1AB2CD3EF4GH5IJ6KL7" });
      var tTok = h("input", { type: "password", placeholder: t.has_token ? "•••••••• gespeichert – leer lassen zum Behalten" : "Token einfügen", autocomplete: "off" });

      body.appendChild(h("section", { class: "panel" }, h("h2", { text: "Meta einrichten (3 Schritte)" }),
        h("p", { class: "muted small" }, "Noch nie mit Meta oder TikTok gearbeitet? ", h("a", { href: "/assets/hilfe/meta-tracking.html", target: "_blank", rel: "noopener", text: "Ausführliche Schritt-für-Schritt-Anleitung öffnen" }), "."),
        h("ol", { class: "track-steps" },
          h("li", null, "Öffne den ", h("a", { href: "https://business.facebook.com/events_manager2", target: "_blank", rel: "noopener", text: "Meta Events Manager" }), " und wähle dein Pixel (oder „Datenquelle verbinden → Web“, falls du noch keins hast). Die Pixel-ID steht oben."),
          h("li", null, "Dort: Einstellungen → Conversions API. Falls dort noch „Direkte Integration einrichten“ steht, das zuerst anklicken (Meta verknüpft dann die API). Danach „Zugriffstoken generieren“ und kopieren."),
          h("li", null, "Beides unten einfügen und auf „Speichern & prüfen“ klicken. RLSD prüft sofort und schickt ein Testereignis.")),
        field("1. Pixel-ID", mId), field("2. Zugriffstoken", mTok, "Wird verschlüsselt gespeichert und nie wieder angezeigt. Ohne Token läuft nur der Browser-Pixel, mit Token kommen die Ereignisse zusätzlich vom Server."),
        h("details", { class: "track-adv" }, h("summary", { text: "Erweitert" }),
          field("Klick-Ereignis", ev), field("Test-Code (optional)", mTest, "Mit Test-Code erscheinen Ereignisse nur unter „Test-Ereignisse“ in Meta und zählen nicht für Kampagnen. Gilt automatisch nur 2 Stunden, danach laufen echte Ereignisse wieder normal."))));
      var tTest = h("input", { value: t.test_code || "", placeholder: "Nur zum Testen, z. B. TEST12345" });
      body.appendChild(h("section", { class: "panel" }, h("h2", { text: "TikTok einrichten (optional)" }),
        h("p", { class: "muted small" }, "Neu bei TikTok-Werbung? ", h("a", { href: "/assets/hilfe/tiktok-tracking.html", target: "_blank", rel: "noopener", text: "Ausführliche TikTok-Anleitung öffnen" }), "."),
        h("ol", { class: "track-steps" },
          h("li", null, "Öffne den ", h("a", { href: "https://ads.tiktok.com", target: "_blank", rel: "noopener", text: "TikTok Ads Manager" }), " (oben Tools → Events → Web-Ereignisse) und lege einen Pixel an oder wähle deinen. Den Pixel-Code findest du in der Pixel-Übersicht."),
          h("li", null, "Dort bei „Events API“ das Zugriffstoken generieren und kopieren."),
          h("li", null, "Beides hier einfügen und „Speichern & prüfen“ klicken. RLSD sendet sofort ein Testereignis.")),
        field("1. Pixel-Code", tId), field("2. Zugriffstoken", tTok, "Wird verschlüsselt gespeichert und nie wieder angezeigt. Ohne Token läuft nur der Browser-Pixel."),
        h("details", { class: "track-adv" }, h("summary", { text: "Erweitert" }),
          field("Test-Code (optional)", tTest, "Mit Test-Code erscheinen Ereignisse nur unter „Test-Ereignisse“ in TikTok. Gilt automatisch nur 2 Stunden.")),
        t.id ? h("div", { class: "modal-actions" }, h("button", { class: "btn", type: "button", text: "Testereignis senden", onclick: function () { runTest("tiktok"); } })) : null));
      body.appendChild(h("div", { class: "modal-actions" },
        h("button", { class: "btn primary", type: "button", text: "Speichern & prüfen", onclick: function (e) {
          var btn = e.target; btn.disabled = true; btn.textContent = "Prüfe …";
          var payload = {
            meta: mId.value.trim() ? { id: mId.value, token: mTok.value, test_code: mTest.value, click_event: ev.value } : (m.id ? null : undefined),
            tiktok: tId.value.trim() ? { id: tId.value, token: tTok.value, test_code: tTest.value } : (t.id ? null : undefined),
          };
          api("workspaces/" + ws.slug + "/tracking", { method: "PUT", body: payload }).then(function (r) {
            draw(r);
            var cs = [r.check, r.check_tiktok].filter(Boolean);
            if (cs.length) say(cs.every(function (c) { return c.ok; }), cs.map(function (c) { return c.message; }).join(" ")); else say(true, "Gespeichert.");
          }).catch(function (err) { btn.disabled = false; btn.textContent = "Speichern & prüfen"; say(false, err.message); });
        } })));

      function runTest(p) {
        api("workspaces/" + ws.slug + "/tracking/test", { method: "POST", body: { provider: p } })
          .then(function (r) { say(r.ok, r.message); })
          .catch(function (e) { say(false, e.message); });
      }
    }
    api("workspaces/" + ws.slug + "/tracking").then(draw).catch(function (e) { body.innerHTML = ""; body.appendChild(h("p", { class: "bad", text: e.message })); });
  }

  // Eigene Domain: Kunden zeigen ihre Links unter link.deinlabel.de
  function openDomains(ws) {
    var allowed = ws.plan === "label_pro" || ws.plan === "enterprise" || ME.user.operator;
    var list = h("div", { class: "ch-list" });
    var STATUS = { pending: "Wartet auf DNS", dns_ok: "DNS ok – wird freigeschaltet", active: "Aktiv" };
    function draw() {
      list.innerHTML = "";
      var doms = ws.workspace_domains || [];
      doms.forEach(function (d) {
        var msg = h("small", { class: "muted", text: STATUS[d.status] || d.status });
        list.appendChild(h("div", { class: "ch-row" },
          h("span", { class: "ch-code", text: d.status === "active" ? "✓" : "…" }),
          h("div", { class: "ch-main" }, h("b", { text: d.host }), msg),
          d.status !== "active" ? h("button", { type: "button", class: "btn small", text: "Prüfen", onclick: function () {
            api("workspaces/" + ws.slug + "/domains/" + d.id + "/check", { method: "POST" }).then(function (r) { d.status = r.status; toast(r.message || "Geprüft"); noteDomains(ws); draw(); }).catch(onError);
          } }) : null,
          (d.status === "dns_ok" && ME.user.operator) ? h("button", { type: "button", class: "btn small", text: "Freischalten", onclick: function () {
            api("workspaces/" + ws.slug + "/domains/" + d.id + "/activate", { method: "POST" }).then(function (r) { d.status = r.status; noteDomains(ws); toast(r.message); draw(); }).catch(onError);
          } }) : null,
          h("button", { type: "button", class: "icon-btn danger", title: "Domain entfernen", text: "✕", onclick: function () {
            if (!confirm("Domain " + d.host + " entfernen? Links unter dieser Domain sind danach nicht mehr erreichbar.")) return;
            api("workspaces/" + ws.slug + "/domains/" + d.id, { method: "DELETE" }).then(function () {
              ws.workspace_domains = ws.workspace_domains.filter(function (x) { return x.id !== d.id; }); noteDomains(ws); draw();
            }).catch(onError);
          } })));
      });
      if (!doms.length) list.appendChild(h("p", { class: "muted small", text: "Noch keine eigene Domain." }));
    }
    var host = h("input", { placeholder: "link.deinlabel.de" });
    var help = h("div", { class: "muted small", style: "margin-top:10px" });
    var add = h("button", { class: "btn primary", type: "button", text: "Hinzufügen" });
    add.addEventListener("click", function () {
      api("workspaces/" + ws.slug + "/domains", { method: "POST", body: { host: host.value } }).then(function (r) {
        ws.workspace_domains = (ws.workspace_domains || []).concat([{ id: r.id, host: r.host, status: r.status }]);
        host.value = "";
        help.textContent = "Lege jetzt bei deinem Domain-Anbieter einen CNAME-Eintrag an: " + r.host + " → " + r.target + ". Danach auf „Prüfen“ klicken.";
        draw();
      }).catch(onError);
    });
    ws.workspace_domains = ws.workspace_domains || [];
    draw();
    modalBox("Eigene Domain – " + ws.name, h("div", null,
      h("p", { class: "muted small", text: "Deine Links erscheinen unter deiner eigenen Adresse, z. B. link.deinlabel.de/songname. Das Tracking läuft dann über deine Domain." }),
      allowed ? null : h("p", { class: "muted small", text: "Eigene Domains sind im Paket Label Pro enthalten." }),
      list,
      allowed ? h("div", { class: "ch-add" }, host, add) : null,
      help,
      h("p", { class: "muted small", text: "So geht’s: 1. Subdomain wählen (nicht die Hauptdomain). 2. Beim Domain-Anbieter einen CNAME auf " + ME.domains.cnameTarget + " anlegen. 3. Hier auf „Prüfen“ klicken." + (ME.domains.auto ? "" : " Die Freischaltung übernimmt danach der Betreiber.") })));
  }

  function openImport(ws) {
    modalBox("Dienst wechseln – " + ws.name, RLSDImport.view({ h: h, api: api, toast: toast, ws: ws, slugify: slugify, SVC: SVC, done: function () { workspacesCache = null; } }));
  }

  function tile(label, value) { return h("div", { class: "tile" }, h("span", { text: label }), h("b", { text: value })); }

  // ---------- Link-Editor ----------
  // Neuer Link, Schritt 1: Link-Art wählen, danach geht es im Editor weiter
  var TYPE_HINT = {
    release: "Song, EP oder Album, das schon erschienen ist", prerelease: "Kommt bald: Seite mit Countdown",
    playlist: "Playlist oder Sammlung auf den Streamingdiensten", bio: "Link-in-Bio: Profil mit Social-Icons und Release-Liste",
    podcast: "Podcast oder einzelne Folge", tour: "Tourdaten mit Ticket-Klicks pro Show", content: "Eigene Buttons: Tickets, Merch, Videos …",
  };
  function viewNewType(wsSlug) {
    return api("workspaces/" + encodeURIComponent(wsSlug)).then(function (ws) {
      if ((ROLE_RANK[ws.my_role] || 0) < ROLE_RANK.editor) { location.hash = "#/w/" + encodeURIComponent(wsSlug); return; }
      var host = h("div", { class: "page-host" },
        h("header", { class: "page-head" }, h("h1", { text: "Neuer Link" }), h("p", { class: "muted", text: "Was möchtest du anlegen?" })),
        h("div", { class: "type-grid" }, TYPES.map(function (t) {
          return h("a", { class: "type-card", href: "#/w/" + encodeURIComponent(ws.slug) + "/new/" + t[0] },
            h("b", { text: t[1] }), h("small", { class: "muted", text: TYPE_HINT[t[0]] || "" }));
        })));
      return shell(wsSlug, host, { slug: ws.slug, name: ws.name, role: ws.my_role, section: "new" });
    });
  }

  function viewEditor(id, wsSlug, type) {
    var load = id
      ? api("links/" + id)
      : api("workspaces/" + encodeURIComponent(wsSlug)).then(function (ws) {
          return { workspaces: ws, type: TYPE_LABEL[type] ? type : "release", status: "draft", theme: {}, link_destinations: [], stats: null, _new: true, my_role: ws.my_role };
        });
    return load.then(function (data) { return editor(data); });
  }

  function editor(data) {
    var ws = data.workspaces;
    var isNew = !!data._new;
    var state = {
      type: data.type || "release", status: data.status || "draft", title: data.title || "", artist: data.artist || "",
      cover_url: data.cover_url || "", release_date: data.release_date || "", upc: data.upc || "", isrc: data.isrc || "",
      slug: data.slug || "", accent: (data.theme && data.theme.accent) || "#5B5BF7",
      style: (data.theme && data.theme.style) || "minimal", scheme: (data.theme && data.theme.scheme) || "glass",
      bg_image: (data.theme && data.theme.bg_image) || "", bg_src: (data.theme && data.theme.bg_src) || (data.theme && data.theme.bg_image ? "image" : data._new ? "cover" : "default"), bg_blur: data.theme && typeof data.theme.bg_blur === "number" ? data.theme.bg_blur : (data._new ? 1 : 0), bg_fade: data.theme && data.theme.bg_fade !== undefined ? (data.theme.bg_fade ? 1 : 0) : (data._new ? 1 : 0), bg_dim: data.theme && typeof data.theme.bg_dim === "number" ? data.theme.bg_dim : 1,
      tags: (data.tags || []).join(", "), fallback_url: data.fallback_url || "",
      og_title: data.og_title || "", og_description: data.og_description || "", og_image: data.og_image || "",
      redirect_returning: !!(data.settings && data.settings.redirect_returning),
      show_releases: data.settings ? !!data.settings.show_releases : true,
      show_network: !(data.settings && data.settings.hide_network),
      description: (data.settings && data.settings.description) || "",
      blocks: (data.link_blocks || []).map(function (b) { return { id: b.id, kind: b.kind, data: b.data || {}, visible: b.visible !== false, clicks: b.clicks || 0, item_clicks: b.item_clicks || [] }; }),
      shows: (data.link_shows || []).map(function (sh) {
        return { starts_on: sh.starts_on, title: sh.title || "", venue: sh.venue || "", ticket_url: sh.ticket_url || "", action_text: sh.action_text || "", visible: sh.visible !== false };
      }),
      destinations: (data.link_destinations || []).map(function (d) {
        return { service: d.service, label: d.label || "", url: d.url, country: d.country || "", source: d.source || "manual" };
      }),
    };
    var slugTouched = !isNew;
    var dirty = false;

    // Formularfelder
    function field(label, input, hint) {
      return h("div", { class: "field" }, h("label", { text: label }), input, hint ? h("p", { class: "hint-text", text: hint }) : null);
    }
    function bind(input, key, after) {
      input.value = state[key] || "";
      input.addEventListener("input", function () { state[key] = input.value; dirty = true; if (after) after(); refresh(); });
      return input;
    }

    // ---- Schritt 1: ein Feld für alles. Einfügen genügt, der Scan startet von selbst. ----
    var CORE = ["spotify", "apple_music", "youtube_music", "deezer", "amazon_music", "tidal", "soundcloud"];
    var LINK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
    var sourceIn = h("input", { class: "src-input", placeholder: "Link, UPC oder ISRC einfügen", "aria-label": "Link, UPC oder ISRC",
      value: data.upc || data.isrc || "", autocomplete: "off", autocapitalize: "off", spellcheck: "false", inputmode: "url", enterkeyhint: "search" });
    var artistHint = h("input", { placeholder: "Artist (nur nötig, wenn nichts gefunden wird)" });
    var scanBtn = h("button", { class: "btn primary", type: "button", text: "Suchen" });
    var clearBtn = h("button", { class: "src-clear", type: "button", "aria-label": "Feld leeren", title: "Leeren", text: "×" });
    var srcHint = h("p", { class: "src-hint" });
    var scanNotes = h("ul", { class: "notes" });
    var scanResult = h("div", { class: "scan-result", "aria-live": "polite" });
    var lastScanned = "", scanning = false, scanSeq = 0;

    // Aus Teilen-Texten („Hör mal rein: https://… “) nur den Link ziehen
    function extractSource(t) {
      t = String(t || "").trim();
      var m = t.match(/https?:\/\/[^\s<>"']+/i) || t.match(/spotify:[a-z]+:[A-Za-z0-9]+/);
      if (m) return m[0].replace(/[.,;:!?)\]]+$/, "").replace(/^http:\/\//i, "https://");
      return t;
    }
    function looksComplete(v) { return /^https:\/\/\S+\.\S+\/\S+/.test(v) || /^\d{12,14}$/.test(v.replace(/[\s-]/g, "")) || /^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/i.test(v.trim()) || /^spotify:/.test(v); }
    function setHint(text, kind) { srcHint.textContent = text || ""; srcHint.className = "src-hint" + (kind ? " " + kind : ""); }
    // UPC und ISRC gibt es nur bei Releases; bei Playlist, Podcast usw. ist nur von Links die Rede
    function hasCodes() { return state.type === "release" || state.type === "prerelease"; }
    function updateHint(final) {
      var v = extractSource(sourceIn.value);
      srcBox.classList.toggle("has-value", !!sourceIn.value);
      srcBox.classList.remove("bad");
      if (!v) { setHint("Spotify, Apple Music, Deezer, TIDAL, YouTube …" + (hasCodes() ? " oder UPC / ISRC" : "")); return; }
      if (!looksComplete(v)) {
        if (final) { srcBox.classList.add("bad"); setHint("Das sieht nicht nach einem Link aus. Erwartet: https://…" + (hasCodes() ? " oder UPC / ISRC." : ""), "bad"); }
        else setHint("");
        return;
      }
      var svc = /^https:/.test(v) ? detectService(v) : (/^spotify:/.test(v) ? "spotify" : null);
      if (svc && SVC[svc]) setHint(SVC[svc].label + "-Link erkannt – Enter oder „Suchen“", "ok");
      else if (/^https:/.test(v)) setHint("Link erkannt – Enter oder „Suchen“", "ok");
      else setHint((/^\d/.test(v) ? "UPC" : "ISRC") + " erkannt – Enter oder „Suchen“", "ok");
    }

    // Ladeansicht: gleiche Zeilen wie später im Ergebnis, damit nichts springt
    function drawScanning() {
      scanResult.innerHTML = "";
      scanResult.appendChild(h("div", { class: "found-grid" }, CORE.map(function (k) {
        var info = SVC[k];
        return h("div", { class: "miss-row pending" },
          h("span", { class: "badge sm", style: "background:" + info.color + ";color:" + info.fg }, svgIcon(k, 15)),
          h("b", { text: info.label }),
          h("span", { class: "muted small scanning", text: "Suche …" }));
      })));
    }

    function runScan(again) {
      var v = extractSource(sourceIn.value);
      if (!v) { sourceIn.focus(); return; }
      if (scanning) return;
      if (!looksComplete(v)) { updateHint(true); sourceIn.focus(); return; }
      if (v !== sourceIn.value) sourceIn.value = v;
      lastScanned = v; scanning = true;
      var seq = ++scanSeq;
      updateHint();
      scanBtn.disabled = true; scanBtn.classList.add("loading"); scanBtn.textContent = "Suche …";
      scanNotes.innerHTML = "";
      drawScanning();
      api("scan", { method: "POST", body: { source: v, artist: artistHint.value || state.artist } })
        .then(function (r) {
          if (seq !== scanSeq) return;
          if (r.title && !state.title) state.title = r.title;
          if (r.artist && !state.artist) state.artist = r.artist;
          if (r.cover && !state.cover_url) state.cover_url = r.cover;
          if (r.upc) state.upc = r.upc;
          if (r.isrc) state.isrc = r.isrc;
          // Link-Art automatisch: Zukunft = Pre-Release, Playlist = Playlist
          var future = r.releaseDate && new Date(r.releaseDate + "T00:00:00") > new Date();
          if (isNew && future) { state.type = "prerelease"; state.release_date = r.releaseDate; }
          else if (isNew && r.kind === "Playlist") state.type = "playlist";
          if (r.releaseDate && !state.release_date) state.release_date = r.releaseDate;
          r.destinations.forEach(function (d) {
            var existing = state.destinations.find(function (x) { return x.service === d.service && !x.country; });
            if (existing && existing.url) return;
            if (existing) existing.url = d.url; else state.destinations.push({ service: d.service, label: "", url: d.url, country: "", source: "scan", note: d.note });
          });
          if (!slugTouched) state.slug = slugify(state.title || "");
          (r.notes || []).forEach(function (n) { scanNotes.appendChild(h("li", { text: n })); });
          drawScanResult(r);
          syncInputs(); syncType(); drawDests(); refresh(); dirty = true;
        })
        .catch(function (err) {
          if (seq !== scanSeq) return;
          scanResult.innerHTML = "";
          if (err.silent) return;
          lastScanned = "";
          scanResult.appendChild(h("div", { class: "scan-error" },
            h("span", { text: err.message || "Die Suche hat nicht geklappt." }),
            h("button", { class: "btn small", type: "button", text: "Nochmal versuchen", onclick: function () { runScan(); } })));
        })
        .then(function () {
          if (seq !== scanSeq) return;
          scanning = false;
          scanBtn.disabled = false; scanBtn.classList.remove("loading"); scanBtn.textContent = again ? "Neu suchen" : "Suchen";
          scanBtn.textContent = lastScanned ? "Neu suchen" : "Suchen";
        });
    }
    scanBtn.addEventListener("click", function () { runScan(); });
    clearBtn.addEventListener("click", function () {
      sourceIn.value = ""; lastScanned = ""; updateHint(); sourceIn.focus();
      scanBtn.textContent = "Suchen";
    });
    // Einfügen per Knopf (Handy: kein langes Halten und Tippen nötig)
    var clipBtn = null;
    if (navigator.clipboard && navigator.clipboard.readText) {
      clipBtn = h("button", { class: "btn ghost src-paste", type: "button", text: "Einfügen" });
      clipBtn.addEventListener("click", function () {
        navigator.clipboard.readText().then(function (t) {
          t = extractSource(t);
          if (!t) { toast("Zwischenablage ist leer"); return; }
          sourceIn.value = t; updateHint(); runScan();
        }).catch(function () { toast("Kein Zugriff auf die Zwischenablage – bitte direkt ins Feld einfügen"); sourceIn.focus(); });
      });
    }
    var srcBox = h("div", { class: "src-box" }, h("span", { class: "src-ico", html: LINK_ICON }), sourceIn, clearBtn, clipBtn, scanBtn);
    sourceIn.addEventListener("input", function () { updateHint(); if (lastScanned && extractSource(sourceIn.value) !== lastScanned) scanBtn.textContent = "Suchen"; });
    sourceIn.addEventListener("blur", function () { updateHint(true); });
    // Einfügen ins Feld: ganzer Teilen-Text → nur der Link, dann sofort scannen
    sourceIn.addEventListener("paste", function (e) {
      var t = (e.clipboardData && e.clipboardData.getData("text")) || "";
      var v = extractSource(t);
      if (!v || !looksComplete(v)) return;
      e.preventDefault();
      sourceIn.value = v; updateHint(); runScan();
    });
    sourceIn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); runScan(); } });
    sourceIn.addEventListener("change", function () { var v = extractSource(sourceIn.value); if (v && v !== lastScanned && looksComplete(v)) runScan(); });
    updateHint();
    if (isNew && pendingSource) { sourceIn.value = extractSource(pendingSource); pendingSource = ""; updateHint(); setTimeout(runScan, 0); }
    else if (isNew && window.matchMedia && matchMedia("(hover:hover)").matches) setTimeout(function () { sourceIn.focus(); }, 60);

    // Ergebnis: oben gefundene Dienste als Chips, darunter nur das, was noch fehlt
    function drawScanResult(r) {
      scanResult.innerHTML = "";
      var haveSet = CORE.filter(function (k) { return state.destinations.some(function (d) { return d.service === k && d.url; }); });
      var missing = CORE.filter(function (k) { return haveSet.indexOf(k) < 0; });
      scanBtn.textContent = "Neu suchen";
      scanResult.appendChild(h("div", { class: "res-head" },
        h("b", { text: haveSet.length + " von " + CORE.length + " Diensten gefunden" }),
        h("span", { class: "muted small", text: missing.length ? "Fehlende unten ergänzen" : "Alles da" })));
      scanResult.appendChild(h("div", { class: "res-bar", role: "presentation" }, h("i", { style: "width:" + Math.round(haveSet.length / CORE.length * 100) + "%" })));
      if (haveSet.length) scanResult.appendChild(h("div", { class: "chips" }, haveSet.map(function (k) {
        var info = SVC[k];
        return h("span", { class: "found-chip" },
          h("span", { class: "badge sm", style: "background:" + info.color + ";color:" + info.fg }, svgIcon(k, 15)),
          info.label, h("span", { class: "tick", text: "✓" }));
      })));
      if (missing.length) {
        scanResult.appendChild(h("p", { class: "miss-title", text: "Noch offen" }));
        scanResult.appendChild(h("div", { class: "found-grid" }, missing.map(function (k) {
          var info = SVC[k];
          var miss = (r.missing || []).find(function (m) { return m.service === k; });
          var paste = h("input", { class: "paste-in", placeholder: "Link einfügen", "aria-label": info.label + "-Link", autocomplete: "off", spellcheck: "false" });
          function take() {
            var u = extractSource(paste.value);
            if (!/^https:\/\//.test(u)) return;
            var svc = detectService(u);
            if (svc && svc !== k) toast("Das ist ein " + ((SVC[svc] || {}).label || "anderer") + "-Link – ich ordne ihn dort zu.");
            addOrUpdate(svc || k, u);
            drawScanResult(r);
          }
          paste.addEventListener("paste", function () { setTimeout(take, 30); });
          paste.addEventListener("change", take);
          paste.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); take(); } });
          return h("div", { class: "miss-row" },
            h("span", { class: "badge sm", style: "background:" + info.color + ";color:" + info.fg }, svgIcon(k, 15)),
            h("b", { text: info.label }),
            miss ? h("a", { class: "btn small", href: miss.search, target: "_blank", rel: "noopener", text: "Suchen ↗" }) : h("span"),
            paste);
        })));
        scanResult.appendChild(h("p", { class: "muted tiny", text: "„Suchen ↗“ öffnet die Suche beim Dienst – Link kopieren und hier einfügen." }));
      }
      if (r.sources && r.sources.length) scanResult.appendChild(h("p", { class: "muted tiny", text: "Quellen: " + r.sources.join(", ") + (r.upc ? " · UPC " + r.upc : "") + (r.label ? " · " + r.label : "") }));
    }

    var titleIn = bind(h("input", { maxlength: 200, placeholder: "Songtitel, Playlist-Name …" }), "title", autoSlug);
    var artistIn = bind(h("input", { maxlength: 200, placeholder: "Artist" }), "artist", autoSlug);
    var coverIn = bind(h("input", { placeholder: "https://…" }), "cover_url", function () { setThumb(); });
    var coverThumb = h("div", { class: "cover-thumb", title: "Bild hierher ziehen" });
    // Manueller Upload: Quadrat zuschneiden, auf max. 1200 px verkleinern, als JPEG speichern
    var coverFile = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1" });
    var coverUpBtn = h("button", { class: "btn small", type: "button", text: "Bild hochladen" });
    // Gemeinsamer Upload: square = Quadrat zuschneiden (Cover), sonst Seitenverhältnis behalten (Social Card)
    function uploadImage(file, btn, idle, square, done, maxSide) {
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast("Bitte JPEG, PNG oder WebP wählen", "err"); return; }
      function reset() { btn.disabled = false; btn.textContent = idle; }
      btn.disabled = true; btn.textContent = "Lade hoch …";
      var img = new Image(), objUrl = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(objUrl);
        var sw = img.width, sh = img.height, sx = 0, sy = 0;
        if (square) { var side = Math.min(sw, sh); sx = (sw - side) / 2; sy = (sh - side) / 2; sw = sh = side; }
        var k = Math.min(1, (maxSide || 1200) / Math.max(sw, sh));
        var cv = document.createElement("canvas"); cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
        cv.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
        cv.toBlob(function (blob) {
          if (!blob) { reset(); toast("Bild konnte nicht gelesen werden", "err"); return; }
          fetch("/api/admin/cover", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob, credentials: "same-origin" })
            .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || "Upload fehlgeschlagen"); return d; }); })
            .then(function (d) { done(d.url); dirty = true; refresh(); toast("Bild hochgeladen"); })
            .catch(onError)
            .then(reset);
        }, "image/jpeg", 0.9);
      };
      img.onerror = function () { URL.revokeObjectURL(objUrl); reset(); toast("Bild konnte nicht gelesen werden", "err"); };
      img.src = objUrl;
    }
    function uploadCoverFile(file) { uploadImage(file, coverUpBtn, "Bild hochladen", true, function (url) { state.cover_url = url; coverIn.value = url; setThumb(); }); }
    coverUpBtn.addEventListener("click", function () { coverFile.click(); });
    coverFile.addEventListener("change", function () { uploadCoverFile(coverFile.files[0]); });
    coverThumb.addEventListener("dragover", function (e) { e.preventDefault(); coverThumb.classList.add("drop"); });
    coverThumb.addEventListener("dragleave", function () { coverThumb.classList.remove("drop"); });
    coverThumb.addEventListener("drop", function (e) { e.preventDefault(); coverThumb.classList.remove("drop"); uploadCoverFile(e.dataTransfer.files[0]); });
    var coverRemoveBtn = h("button", { class: "linklike", type: "button", text: "Entfernen", onclick: function () { state.cover_url = ""; coverIn.value = ""; setThumb(); dirty = true; refresh(); } });
    function setThumb() { if (typeof bgShow === "function" && bgSrcSeg) bgShow(); coverRemoveBtn.style.display = state.cover_url ? "" : "none"; coverThumb.style.backgroundImage = /^https:\/\//.test(state.cover_url) ? "url(\"" + state.cover_url.replace(/["\\]/g, "") + "\")" : ""; }
    setThumb();
    var dateIn = bind(h("input", { type: "date" }), "release_date");
    var upcIn = bind(h("input", { placeholder: "UPC" }), "upc");
    var isrcIn = bind(h("input", { placeholder: "ISRC" }), "isrc");
    var slugIn = h("input", { maxlength: 80, placeholder: "songname" });
    slugIn.value = state.slug;
    var slugState = h("span", { class: "slug-state" });
    slugIn.addEventListener("input", function () { slugTouched = true; state.slug = slugify(slugIn.value); dirty = true; checkSlug(); refresh(); });
    slugIn.addEventListener("blur", function () { slugIn.value = state.slug; });
    function autoSlug() {
      if (slugTouched) return;
      state.slug = slugify((state.artist ? state.artist + "-" : "") + state.title);
      slugIn.value = state.slug; checkSlug();
    }
    function openAdvanced() { var d = document.querySelector(".adv-fold"); if (d) d.open = true; }
    var checkSlug = debounce(function () {
      if (!state.slug) { slugState.textContent = ""; return; }
      api("check-slug?workspace_id=" + ws.id + "&slug=" + encodeURIComponent(state.slug) + (data.id ? "&exclude=" + data.id : ""))
        .then(function (r) {
          slugState.textContent = r.available ? "✓ frei" : "✕ vergeben";
          slugState.className = "slug-state " + (r.available ? "ok" : "bad");
          if (!r.available) openAdvanced();
        }).catch(function () {});
    }, 350);
    function syncInputs() {
      titleIn.value = state.title; artistIn.value = state.artist; coverIn.value = state.cover_url; setThumb();
      upcIn.value = state.upc; isrcIn.value = state.isrc; slugIn.value = state.slug; checkSlug();
    }

    // Je nach Link-Art nur die passenden Felder zeigen (Bio: Name + Profilbild, kein Datum, keine Codes, kein Scanner)
    function applyTypeUI() {
      var t = state.type, root = document.querySelector(".editor-form");
      if (!root) return;
      var rel = t === "release" || t === "prerelease";
      var scannable = rel || t === "playlist" || t === "podcast";
      var q = function (sel) { return root.querySelector(sel); };
      if (q(".scan-panel")) q(".scan-panel").hidden = !scannable;
      if (q(".codes-more")) q(".codes-more").hidden = !rel;
      sourceIn.placeholder = rel ? "Link, UPC oder ISRC einfügen" : "Link einfügen";
      sourceIn.setAttribute("aria-label", rel ? "Link, UPC oder ISRC" : "Link");
      updateHint();
      dateWrap.hidden = !rel;
      var tl = titleIn.closest(".field") && titleIn.closest(".field").querySelector("label");
      if (tl) tl.textContent = t === "bio" ? "Name" : "Titel";
      titleIn.placeholder = t === "bio" ? "Name des Artists oder Labels" : t === "tour" ? "Titel der Tour" : "Songtitel, Playlist-Name …";
      var al = artistIn.closest(".field");
      if (al) al.hidden = t === "bio" || t === "tour";
      var cl = q(".cover-label"); if (cl) cl.textContent = t === "bio" ? "Profilbild" : "Cover";
      var ch = q(".cover-hint"); if (ch) ch.textContent = t === "bio" ? "Eigenes Bild hochladen (JPEG, PNG, WebP; wird quadratisch zugeschnitten). Erscheint rund oben auf der Seite." : "Kommt beim Scannen automatisch – oder eigenes Bild hochladen (JPEG, PNG, WebP; wird quadratisch zugeschnitten).";
    }
    var rescanBtn = h("button", { class: "btn small", type: "button", text: "↻ Jetzt nachscannen", onclick: function () {
      rescanBtn.disabled = true; rescanBtn.textContent = "Scanne …";
      api("workspaces/" + ws.slug + "/rescan", { method: "POST", body: { ids: [data.id] } })
        .then(function (r) {
          var x = (r.report || [])[0] || {};
          var n = (x.found || []).length + (x.suggestions || []).length;
          toast(x.error ? "Scan fehlgeschlagen: " + x.error : n ? n + " neue Treffer – Seite lädt neu" : "Nachgescannt – nichts Neues");
          if (n) route();
        })
        .catch(onError)
        .then(function () { rescanBtn.disabled = false; rescanBtn.textContent = "↻ Jetzt nachscannen"; });
    } });
    var rescanRow = !isNew && (data.type === "release" || data.type === "prerelease") && ROLE_RANK[data.my_role] >= ROLE_RANK.editor
      ? h("div", { class: "rescan-row" }, rescanBtn, h("span", { class: "muted small", text: "Sucht jetzt nach Diensten, die noch fehlen. Der automatische Scan läuft zusätzlich weiter." })) : null;
    function syncType() {
      dateIn.value = state.release_date || "";
      showsPanel.hidden = state.type !== "tour";
      bioPanel.hidden = state.type !== "bio";
      applyTypeUI();
    }
    var dateWrap = field("Release-Datum", dateIn, "Bei Pre-Releases läuft bis zu diesem Tag ein Countdown. Für Pre-Save unten den Spotify-Countdown-Link (open.spotify.com/prerelease/…) und den Apple-Music-Album-Link eintragen.");
    dateWrap.hidden = !(state.type === "prerelease" || state.type === "release");

    // Dienste
    var destWrap = h("div", { class: "dests" });
    // Vorschläge des Nachzieh-Workers (nur per Namen gefunden) – erst nach Bestätigung übernehmen
    var sugWrap = h("div", { class: "suggestions" });
    var suggestions = (data.scan_found || []).filter(function (f) { return f && f.service && f.url; });
    function drawSuggestions() {
      sugWrap.innerHTML = "";
      var open = suggestions.filter(function (f) { return !state.destinations.some(function (d) { return d.service === f.service; }); });
      if (!open.length) return;
      sugWrap.appendChild(h("p", { class: "sug-head", text: "Vorschläge vom Scanner – bitte kurz prüfen" }));
      open.forEach(function (f) {
        var info = SVC[f.service] || { label: f.service };
        function drop() {
          suggestions = suggestions.filter(function (x) { return x.service !== f.service; });
          if (data.id) api("links/" + data.id + "/dismiss-suggestion", { method: "POST", body: { service: f.service } }).catch(function () {});
          drawSuggestions();
        }
        sugWrap.appendChild(h("div", { class: "sug" },
          h("div", { class: "sug-main" }, h("b", { text: info.label || f.service }),
            h("a", { href: f.url, target: "_blank", rel: "noopener", text: f.url }),
            f.fuzzy ? h("span", { class: "sug-note", text: "über den Namen gefunden" }) : null),
          h("div", { class: "sug-actions" },
            h("button", { type: "button", class: "btn small primary", text: "Übernehmen", onclick: function () {
              state.destinations.push({ service: f.service, label: "", url: f.url, country: "", source: "scan", note: "Vorschlag übernommen" });
              dirty = true; drawDests(); drawSuggestions(); refresh();
            } }),
            h("button", { type: "button", class: "btn small", text: "Verwerfen", onclick: drop }))));
      });
    }
    var quickWrap = h("div", { class: "quick" });
    function drawDests() {
      destWrap.innerHTML = "";
      state.destinations.forEach(function (d, i) {
        var sel = h("select", { "aria-label": "Dienst" }, Object.keys(ME.groups).map(function (g) {
          return h("optgroup", { label: ME.groups[g] }, ME.services.filter(function (s) { return s.group === g; }).map(function (s) {
            return h("option", { value: s.key, text: s.label, selected: s.key === d.service });
          }));
        }));
        sel.addEventListener("change", function () { d.service = sel.value; dirty = true; drawDests(); refresh(); });
        var url = h("input", { class: "url", placeholder: "https://…", value: d.url });
        url.addEventListener("input", function () { d.url = url.value.trim(); d.source = "manual"; dirty = true; refresh(); });
        var label = d.service === "custom" ? h("input", { class: "lbl", placeholder: "Beschriftung, z. B. Tickets", value: d.label, maxlength: 60 }) : null;
        if (label) label.addEventListener("input", function () { d.label = label.value; dirty = true; refresh(); });
        var country = h("input", { class: "cty", placeholder: "Land", title: "Optional: nur für dieses Land, z. B. AT", value: d.country, maxlength: 2 });
        country.addEventListener("input", function () { country.value = country.value.toUpperCase().replace(/[^A-Z]/g, ""); d.country = country.value; dirty = true; });
        var info = SVC[d.service] || { color: "#64748b", fg: "#fff" };
        destWrap.appendChild(h("div", { class: "dest" },
          h("span", { class: "badge", style: "background:" + info.color + ";color:" + info.fg }, svgIcon(d.service, 20)),
          h("div", { class: "dest-fields" }, h("div", { class: "dest-top" }, sel, label, country), url,
            d.source === "scan" ? h("span", { class: "found", text: d.note ? "gefunden · " + d.note : "automatisch gefunden" }) : null),
          h("div", { class: "dest-actions" },
            h("button", { type: "button", class: "icon-btn", title: "Nach oben", text: "↑", disabled: i === 0, onclick: function () { move(i, -1); } }),
            h("button", { type: "button", class: "icon-btn", title: "Nach unten", text: "↓", disabled: i === state.destinations.length - 1, onclick: function () { move(i, 1); } }),
            h("button", { type: "button", class: "icon-btn danger", title: "Entfernen", text: "✕", onclick: function () { state.destinations.splice(i, 1); dirty = true; drawDests(); refresh(); } }))));
      });
      if (!state.destinations.length) destWrap.appendChild(h("p", { class: "muted small", text: "Noch keine Dienste – scanne oben oder füge unten welche hinzu." }));
      drawSuggestions();
      quickWrap.innerHTML = "";
      QUICK.filter(function (k) { return !state.destinations.some(function (d) { return d.service === k; }); }).forEach(function (k) {
        quickWrap.appendChild(h("button", { type: "button", class: "chip-btn", style: "--c:" + SVC[k].ink, onclick: function () { addDest(k); } },
          svgIcon(k, 16), SVC[k].label));
      });
      var more = h("select", { class: "chip-select", "aria-label": "Weiteren Dienst hinzufügen" },
        h("option", { value: "", text: "+ Weitere Dienste …" }),
        Object.keys(ME.groups).map(function (g) {
          return h("optgroup", { label: ME.groups[g] }, ME.services.filter(function (s) { return s.group === g && QUICK.indexOf(s.key) < 0; }).map(function (s) {
            return h("option", { value: s.key, text: s.label });
          }));
        }));
      more.addEventListener("change", function () { if (more.value) addDest(more.value); });
      quickWrap.appendChild(h("button", { type: "button", class: "chip-btn", style: "--c:#6366F1", onclick: function () { addDest("custom"); } }, svgIcon("custom", 16), "Eigener Button"));
      quickWrap.appendChild(more);
    }
    function addOrUpdate(service, url) {
      var ex = state.destinations.find(function (d) { return d.service === service && !d.country && service !== "custom"; });
      if (ex) ex.url = url; else state.destinations.push({ service: service, label: "", url: url, country: "", source: "manual" });
      dirty = true; drawDests(); refresh();
    }
    function addDest(k) {
      state.destinations.push({ service: k, label: "", url: "", country: "", source: "manual" }); dirty = true; drawDests(); refresh();
      var inputs = destWrap.querySelectorAll(".dest:last-child input"); if (inputs.length) inputs[inputs.length > 1 && k === "custom" ? 0 : inputs.length - 1].focus();
    }
    function move(i, dir) {
      var d = state.destinations.splice(i, 1)[0]; state.destinations.splice(i + dir, 0, d); dirty = true; drawDests(); refresh();
    }

    // Design
    var colorIn = h("input", { type: "color", value: state.accent, "aria-label": "Akzentfarbe" });
    colorIn.addEventListener("input", function () { state.accent = colorIn.value; dirty = true; refresh(); });
    var swatches = h("div", { class: "swatches" }, SWATCHES.map(function (c) {
      return h("button", { type: "button", class: "swatch", style: "background:" + c, title: c, onclick: function () { state.accent = c; colorIn.value = c; dirty = true; refresh(); } });
    }), colorIn);

    var STYLE_DEFS = [["cards", "Karten", "Logo-Kachel, weiße Zeile"], ["brand", "Markenfarbe", "Ganze Zeile in Dienstfarbe"], ["minimal", "Minimal", "Logo, Linien, Pfeil"], ["outline", "Pille", "Runde Buttons mit Rand"]];
    var styleGrid = h("div", { class: "style-grid" }, STYLE_DEFS.map(function (st) {
      return h("button", { type: "button", class: "style-opt" + (st[0] === state.style ? " on" : ""), "data-style": st[0], onclick: function (e) {
        state.style = st[0]; dirty = true;
        styleGrid.querySelectorAll(".style-opt").forEach(function (b) { b.classList.remove("on"); });
        e.currentTarget.classList.add("on"); refresh();
      } }, h("span", { class: "mini mini-" + st[0] }, ["spotify", "apple_music", "deezer"].map(function (k) {
        var i = SVC[k];
        return h("i", { style: "--c:" + i.color + ";--fg:" + i.fg + ";--ink:" + i.ink }, svgIcon(k, 12));
      })), h("b", { text: st[1] }), h("small", { text: st[2] }));
    }));
    var schemeSeg = h("div", { class: "segmented" }, [["light", "Hell"], ["dark", "Dunkel"], ["glass", "Transparent"]].map(function (sc) {
      return h("button", { type: "button", class: sc[0] === state.scheme ? "on" : "", text: sc[1], onclick: function (e) {
        state.scheme = sc[0]; dirty = true;
        schemeSeg.querySelectorAll("button").forEach(function (b) { b.classList.remove("on"); });
        e.currentTarget.classList.add("on"); refresh();
      } });
    }));

    // Hintergrund: Standard (unscharfes Cover), Cover als Vollbild oder eigenes Foto – plus Effekte
    function seg(opts, get, set) {
      var el = h("div", { class: "segmented" }, opts.map(function (o) {
        return h("button", { type: "button", "data-v": String(o[0]), text: o[1], onclick: function () { set(o[0]); dirty = true; bgShow(); refresh(); } });
      }));
      el._sync = function () { el.querySelectorAll("button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-v") === String(get())); }); };
      return el;
    }
    var bgFile = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1" });
    var bgUpBtn = h("button", { class: "btn small", type: "button", text: "Foto hochladen" });
    var bgThumb = h("div", { class: "bg-thumb" });
    var bgRemoveBtn = h("button", { class: "linklike", type: "button", text: "Entfernen", onclick: function () { state.bg_image = ""; bgShow(); dirty = true; refresh(); } });
    var bgSrcSeg = seg([["default", "Standard"], ["cover", "Cover"], ["image", "Eigenes Foto"]], function () { return state.bg_src; }, function (v) { state.bg_src = v; if (v === "cover" && !state.bg_blur && !state.bg_fade) { state.bg_blur = 1; state.bg_fade = 1; } });
    var bgFadeSeg = seg([[0, "Aus"], [1, "Nach unten"]], function () { return state.bg_fade; }, function (v) { state.bg_fade = v; });
    var bgBlurSeg = seg([[0, "Keine"], [1, "Leicht"], [2, "Stark"]], function () { return state.bg_blur; }, function (v) { state.bg_blur = v; });
    var bgDimSeg = seg([[0, "Keine"], [1, "Leicht"], [2, "Stark"]], function () { return state.bg_dim; }, function (v) { state.bg_dim = v; });
    var bgUploadRow = h("div", { class: "cover-actions" }, bgThumb, bgUpBtn, bgRemoveBtn, bgFile);
    var bgFx = h("div", { class: "bg-fx" },
      h("div", { class: "grid2" }, field("Fade", bgFadeSeg), field("Unschärfe", bgBlurSeg)),
      field("Überlagerung", bgDimSeg, "Hell bzw. dunkel je nach Farbschema – macht Text und Buttons besser lesbar."));
    var bgHint = h("p", { class: "hint-text" });
    function bgShow() {
      var src = state.bg_src;
      bgUploadRow.style.display = src === "image" ? "" : "none";
      bgRemoveBtn.style.display = state.bg_image ? "" : "none";
      bgThumb.style.display = state.bg_image ? "" : "none";
      bgThumb.style.backgroundImage = /^https:\/\//.test(state.bg_image) ? "url(\"" + state.bg_image.replace(/["\\]/g, "") + "\")" : "";
      var active = src === "image" ? !!state.bg_image : src === "cover" ? !!state.cover_url : false;
      bgFx.style.display = active ? "" : "none";
      bgHint.textContent = src === "default" ? "Das Cover erscheint weich und unscharf oben im Hintergrund." :
        src === "cover" ? (state.cover_url ? "Das Cover füllt den Hintergrund – mit Fade und Unschärfe anpassbar." : "Noch kein Cover vorhanden – zuerst scannen oder eines hochladen.") :
        (state.bg_image ? "" : "Foto hochladen (am besten Hochformat, mind. 1080 × 1920).");
      [bgSrcSeg, bgFadeSeg, bgBlurSeg, bgDimSeg].forEach(function (g) { g._sync(); });
    }
    bgShow();
    bgUpBtn.addEventListener("click", function () { bgFile.click(); });
    bgFile.addEventListener("change", function () { uploadImage(bgFile.files[0], bgUpBtn, "Foto hochladen", false, function (url) { state.bg_image = url; bgShow(); bgFile.value = ""; }, 1600); });
    var bgField = h("div", { class: "field" }, h("label", { text: "Hintergrund" }), bgSrcSeg, bgHint, bgUploadRow, bgFx);

    var anyLink = h("input", { class: "big-input sm", placeholder: "+ Link hinzufügen (Instagram, Tickets, Bandcamp, Shop …)" });
    anyLink.addEventListener("input", function () {
      var u = anyLink.value.trim();
      if (!/^https:\/\/\S+\.\S+/.test(u)) return;
      var svc = detectService(u);
      if (svc) { addOrUpdate(svc, u); toast((SVC[svc] || {}).label + " hinzugefügt"); }
      else { state.destinations.push({ service: "custom", label: "", url: u, country: "", source: "manual" }); dirty = true; drawDests(); refresh(); toast("Als eigener Button hinzugefügt – bitte Beschriftung eintragen"); }
      anyLink.value = "";
    });

    // Shows (Tour-Links)
    var showsWrap = h("div", { class: "shows-edit" });
    function drawShows() {
      showsWrap.innerHTML = "";
      state.shows.forEach(function (sh, i) {
        function inp(key, attrs) {
          var el = h("input", attrs); el.value = sh[key] || "";
          el.addEventListener("input", function () { sh[key] = el.value; dirty = true; refresh(); });
          return el;
        }
        var vis = h("input", { type: "checkbox", checked: sh.visible, title: "Auf der Seite anzeigen" });
        vis.addEventListener("change", function () { sh.visible = vis.checked; dirty = true; refresh(); });
        showsWrap.appendChild(h("div", { class: "show-row" },
          inp("starts_on", { type: "date", "aria-label": "Datum" }),
          inp("title", { placeholder: "Stadt, z. B. Berlin", "aria-label": "Stadt" }),
          inp("venue", { placeholder: "Location, Adresse", "aria-label": "Location" }),
          inp("ticket_url", { placeholder: "Ticket-URL https://…", "aria-label": "Ticket-URL", class: "wide" }),
          inp("action_text", { placeholder: "Tickets", "aria-label": "Button-Text", class: "short" }),
          h("label", { class: "vis" }, vis, h("span", { text: "sichtbar" })),
          h("button", { type: "button", class: "icon-btn danger", title: "Show entfernen", text: "✕", onclick: function () { state.shows.splice(i, 1); dirty = true; drawShows(); refresh(); } })));
      });
      if (!state.shows.length) showsWrap.appendChild(h("p", { class: "muted small", text: "Noch keine Termine." }));
    }
    var showsPanel = h("section", { class: "panel" },
      h("h2", null, h("span", { class: "step", text: "♪" }), "Tourdaten"),
      h("p", { class: "muted small", text: "Vergangene Termine werden automatisch ausgeblendet. Ticket-Klicks werden pro Show gezählt." }),
      showsWrap,
      h("button", { type: "button", class: "chip-btn", style: "margin-top:10px", text: "+ Show hinzufügen", onclick: function () {
        state.shows.push({ starts_on: "", title: "", venue: "", ticket_url: "", action_text: "", visible: true }); dirty = true; drawShows();
      } }));
    showsPanel.hidden = state.type !== "tour";

    // Bio-Seite
    var descIn = h("textarea", { rows: 3, maxlength: 300, placeholder: "Kurzer Text unter dem Namen, z. B. „Lo-Fi aus dem Garten – neue Musik jeden Freitag.“" });
    descIn.value = state.description;
    descIn.addEventListener("input", function () { state.description = descIn.value; dirty = true; refresh(); });
    var relCheck = h("input", { type: "checkbox", checked: state.show_releases });
    relCheck.addEventListener("change", function () { state.show_releases = relCheck.checked; dirty = true; refresh(); });
    // Bio-Baukasten: Blöcke (Link, Social-Icons, Release, Text, Überschrift, Bild) mit Klickzähler je Block
    var BLOCK_LABEL = { custom_link: "Link", socials: "Social-Icons", release: "Release", heading: "Überschrift", text: "Text", image: "Bild", video: "Embed (Video/Audio)", email_signup: "E-Mail-Liste" };
    var blocksWrap = h("div", { class: "blocks-list" });
    var wsLinksP = null;
    function wsLinks() { return wsLinksP || (wsLinksP = api("workspaces/" + encodeURIComponent(ws.slug)).then(function (w) { return w.links || []; }).catch(function () { return []; })); }
    function newId() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }); }
    function blocksChanged() { dirty = true; refresh(); }
    function addBlock(kind, data) {
      var b = { id: newId(), kind: kind, data: data || ({ custom_link: { label: "", url: "", service: "" }, socials: { items: [{ service: "instagram", url: "" }] }, release: { link_id: "" }, heading: { text: "" }, text: { text: "" }, image: { url: "", alt: "", href: "" }, video: { url: "", title: "" }, email_signup: { title: "Bleib auf dem Laufenden", text: "", button: "Eintragen" } })[kind], visible: true, clicks: 0, item_clicks: [] };
      state.blocks.push(b); return b;
    }
    function moveBlock(i, dir) { var j = i + dir; if (j < 0 || j >= state.blocks.length) return; var t = state.blocks[i]; state.blocks[i] = state.blocks[j]; state.blocks[j] = t; drawBlocks(); blocksChanged(); }
    function textIn(obj, key, ph, max, multi) {
      var el = h(multi ? "textarea" : "input", { placeholder: ph, maxlength: max, rows: multi ? 3 : undefined });
      el.value = obj[key] || "";
      el.addEventListener("input", function () { obj[key] = el.value; blocksChanged(); });
      return el;
    }
    function blockBody(b) {
      var d = b.data;
      if (b.kind === "custom_link") {
        var u = h("input", { placeholder: "https://… (Link einfügen, das Icon wird erkannt)" });
        u.value = d.url || "";
        u.addEventListener("input", function () { d.url = u.value.trim(); var svc = detectService(d.url); d.service = svc || ""; blocksChanged(); });
        u.addEventListener("paste", function () { setTimeout(function () { u.value = extractSource(u.value); d.url = u.value.trim(); d.service = detectService(d.url) || ""; if (!d.label && SVC[d.service]) { d.label = SVC[d.service].label; drawBlocks(); } blocksChanged(); }, 30); });
        return h("div", { class: "block-fields" }, textIn(d, "label", "Beschriftung, z. B. Tickets", 60), u);
      }
      if (b.kind === "socials") {
        var rows = h("div", { class: "social-rows" });
        (function drawItems() {
          rows.innerHTML = "";
          d.items.forEach(function (it, n) {
            var sel = h("select", { "aria-label": "Netzwerk" }, ME.services.filter(function (x) { return x.group === "social"; }).map(function (x) { return h("option", { value: x.key, text: x.label, selected: x.key === it.service }); }));
            sel.addEventListener("change", function () { it.service = sel.value; blocksChanged(); });
            var url = h("input", { placeholder: "https://…" }); url.value = it.url || "";
            url.addEventListener("input", function () { it.url = url.value.trim(); var svc = detectService(it.url); if (svc && (SVC[svc] || {}).group === "social") { it.service = svc; sel.value = svc; } blocksChanged(); });
            var cnt = b.item_clicks && b.item_clicks[n] ? h("span", { class: "muted tiny", text: fmt(b.item_clicks[n]) + " Klicks" }) : null;
            rows.appendChild(h("div", { class: "social-row" }, sel, url, cnt,
              h("button", { type: "button", class: "icon-btn", title: "Entfernen", text: "✕", disabled: d.items.length < 2, onclick: function () { d.items.splice(n, 1); drawItems(); blocksChanged(); } })));
          });
          rows.appendChild(h("button", { type: "button", class: "chip-btn", text: "+ Icon", onclick: function () { d.items.push({ service: "tiktok", url: "" }); drawItems(); blocksChanged(); } }));
        })();
        return rows;
      }
      if (b.kind === "release" && d.auto) {
        var cnt = h("select", { "aria-label": "Anzahl" }, [3, 6, 9, 12, 24].map(function (n) { return h("option", { value: n, text: n + " neueste", selected: n === (d.count || 6) }); }));
        cnt.addEventListener("change", function () { d.count = parseInt(cnt.value, 10); blocksChanged(); });
        var kindSel = h("select", { "aria-label": "Was zeigen" }, [["all", "Releases und Playlisten gemischt"], ["release", "Nur Releases (Singles, Alben)"], ["playlist", "Nur Playlisten"]].map(function (o) { return h("option", { value: o[0], text: o[1], selected: (d.kind || "all") === o[0] }); }));
        kindSel.addEventListener("change", function () { if (kindSel.value === "all") delete d.kind; else d.kind = kindSel.value; drawBlocks(); blocksChanged(); });
        var ttl = h("input", { placeholder: "Überschrift, z. B. Releases oder Playlisten (leer = keine)", maxlength: 60 });
        ttl.value = typeof d.title === "string" ? d.title : "";
        if (typeof d.title !== "string") ttl.placeholder = "Überschrift (automatisch: Releases bzw. Playlisten)";
        ttl.addEventListener("input", function () { d.title = ttl.value; blocksChanged(); });
        var lab = function (t, el) { return h("label", { class: "field" }, h("span", { text: t }), el); };
        return h("div", { class: "block-fields" }, lab("Zeigt", kindSel), lab("Überschrift auf der Seite", ttl), lab("Anzahl", cnt), h("p", { class: "muted tiny", text: "Automatisch: neue Releases erscheinen hier von selbst, nichts von Hand anlegen. Klicks werden je Platz gezählt." }));
      }
      if (b.kind === "release") {
        var rsel = h("select", { "aria-label": "Release" }, h("option", { value: "", text: "Lade Releases …" }));
        wsLinks().then(function (list) {
          rsel.innerHTML = "";
          rsel.appendChild(h("option", { value: "", text: "Release wählen …" }));
          list.filter(function (l) { return l.type !== "bio" && l.id !== data.id; }).forEach(function (l) {
            rsel.appendChild(h("option", { value: l.id, text: [l.artist, l.title].filter(Boolean).join(" – ") + (l.status === "published" ? "" : " (Entwurf)"), selected: l.id === d.link_id }));
          });
        });
        rsel.addEventListener("change", function () { d.link_id = rsel.value; blocksChanged(); });
        return h("div", { class: "block-fields" }, rsel, h("p", { class: "muted tiny", text: "Nur veröffentlichte Releases erscheinen auf der Seite." }));
      }
      if (b.kind === "heading") return h("div", { class: "block-fields" }, textIn(d, "text", "Überschrift, z. B. Neu", 80));
      if (b.kind === "text") return h("div", { class: "block-fields" }, textIn(d, "text", "Text", 600, true));
      if (b.kind === "email_signup") {
        return h("div", { class: "block-fields" }, textIn(d, "title", "Überschrift, z. B. Bleib auf dem Laufenden", 80), textIn(d, "text", "Optionaler Text, z. B. Neue Releases direkt ins Postfach", 200), textIn(d, "button", "Beschriftung des Knopfs", 24),
          h("p", { class: "muted tiny", text: "Der Block erscheint erst, wenn der Mail-Versand eingerichtet ist. Die Einwilligung (mit Link zur Datenschutzerklärung) und die Bestätigungs-Mail (Double-Opt-in) laufen automatisch. Die Fans findest du links unter „Fans“." }));
      }
      if (b.kind === "video") {
        var vu = h("input", { placeholder: "YouTube, Vimeo, Spotify, SoundCloud, Apple Music oder Deezer-Link" });
        vu.value = d.url || "";
        vu.addEventListener("input", function () { d.url = vu.value.trim(); blocksChanged(); });
        vu.addEventListener("paste", function () { setTimeout(function () { vu.value = extractSource(vu.value); d.url = vu.value.trim(); blocksChanged(); }, 30); });
        return h("div", { class: "block-fields" }, vu, textIn(d, "title", "Optionaler Titel über dem Player", 80),
          h("p", { class: "muted tiny", text: "Der Player lädt erst nach dem Antippen (kein Datenabfluss beim Seitenaufruf). Das Antippen zählt als Klick." }));
      }
      var up = h("button", { type: "button", class: "btn small", text: d.url ? "Bild ersetzen" : "Bild hochladen" });
      var file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1" });
      up.addEventListener("click", function () { file.click(); });
      file.addEventListener("change", function () { uploadImage(file.files[0], up, "Bild hochladen", false, function (url) { d.url = url; file.value = ""; drawBlocks(); blocksChanged(); }, 1200); });
      var thumb = d.url ? h("img", { class: "block-thumb", src: d.url, alt: "" }) : null;
      return h("div", { class: "block-fields" }, h("div", { class: "block-img-row" }, thumb, up, file), textIn(d, "alt", "Bildbeschreibung (für Screenreader)", 120), textIn(d, "href", "Optional: Link beim Antippen, https://…", 1000));
    }
    // Sprechender Titel je Block (damit man mehrere gleiche Blöcke auseinanderhält)
    function blockTitle(b) {
      var d = b.data || {};
      if (b.kind === "release" && d.auto) return (d.kind === "playlist" ? "Playlisten" : d.kind === "release" ? "Releases" : "Releases & Playlisten") + " (automatisch)";
      if (b.kind === "release") return "Einzelnes Release";
      if (b.kind === "email_signup" || b.kind === "heading" || b.kind === "video") return BLOCK_LABEL[b.kind] + (d.title || d.text ? ": " + String(d.title || d.text).slice(0, 24) : "");
      if (b.kind === "custom_link" && d.label) return "Link: " + String(d.label).slice(0, 24);
      return BLOCK_LABEL[b.kind] || b.kind;
    }
    function drawBlocks() {
      blocksWrap.innerHTML = "";
      if (!state.blocks.length) blocksWrap.appendChild(h("p", { class: "muted small", text: "Noch keine Blöcke. Unten Links einfügen oder Blöcke hinzufügen." }));
      state.blocks.forEach(function (b, i) {
        blocksWrap.appendChild(h("div", { class: "block-card" + (b.visible ? "" : " off") },
          h("div", { class: "block-head" },
            h("b", { text: blockTitle(b) }),
            h("span", { class: "block-clicks", title: "Klicks der letzten 30 Tage", text: b.clicks ? fmt(b.clicks) + " Klicks" : "" }),
            h("span", { class: "block-actions" },
              h("button", { type: "button", class: "icon-btn", title: "Nach oben", text: "↑", disabled: i === 0, onclick: function () { moveBlock(i, -1); } }),
              h("button", { type: "button", class: "icon-btn", title: "Nach unten", text: "↓", disabled: i === state.blocks.length - 1, onclick: function () { moveBlock(i, 1); } }),
              h("label", { class: "switch", title: b.visible ? "Auf der Seite sichtbar – zum Ausblenden antippen" : "Ausgeblendet – zum Einblenden antippen" },
                h("input", { type: "checkbox", checked: !!b.visible, "aria-label": "Block sichtbar", onchange: function (e) { b.visible = e.target.checked; drawBlocks(); blocksChanged(); } }),
                h("span", { class: "switch-ui", "aria-hidden": "true" })),
              h("button", { type: "button", class: "icon-btn", title: "Löschen", text: "✕", onclick: function () { state.blocks.splice(i, 1); drawBlocks(); blocksChanged(); } }))),
          blockBody(b)));
      });
    }
    // Schnell-Anlage: Links einfügen (einer pro Zeile, optional „Text https://…“) – Social-Profile werden zur Icon-Leiste, der Rest zu Link-Blöcken
    var quickIn = h("textarea", { rows: 4, placeholder: "Links hier einfügen, einer pro Zeile\nInstagram, TikTok, Spotify-Profil, Tickets …\nMit eigenem Text: Tickets https://…", "aria-label": "Links einfügen" });
    function quickAdd() {
      var lines = quickIn.value.split(/\n+/), added = 0;
      lines.forEach(function (line) {
        var m = line.match(/https:\/\/\S+/); if (!m) return;
        var url = m[0].replace(/[),.;]+$/, ""), text = line.replace(m[0], "").replace(/[:\-–|]+\s*$/, "").trim().slice(0, 60);
        var svc = detectService(url), info = SVC[svc] || null;
        if (info && info.group === "social" && !text) {
          var soc = state.blocks.filter(function (b) { return b.kind === "socials"; })[0] || addBlock("socials", { items: [] });
          if (!soc.data.items.some(function (it) { return it.url === url; })) { soc.data.items.push({ service: svc, url: url }); added++; }
        } else {
          var host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch (e) {}
          addBlock("custom_link", { label: text || (info && info.label) || host || "Link", url: url, service: svc || "" }); added++;
        }
      });
      if (!added) { toast("Kein Link mit https:// gefunden", "err"); return; }
      quickIn.value = ""; drawBlocks(); blocksChanged(); toast(added + (added === 1 ? " Block angelegt" : " Blöcke angelegt"));
    }
    var fromDestBtn = h("button", { type: "button", class: "btn small", text: "Aus bisherigen Links übernehmen", onclick: function () {
      state.destinations.filter(function (x) { return x.url; }).forEach(function (x) {
        var info = SVC[x.service] || {};
        if (info.group === "social") { var soc = state.blocks.filter(function (b) { return b.kind === "socials"; })[0] || addBlock("socials", { items: [] }); soc.data.items.push({ service: x.service, url: x.url }); }
        else addBlock("custom_link", { label: x.label || info.label || "Link", url: x.url, service: x.service === "custom" ? "" : x.service });
      });
      if (state.show_releases) addBlock("release", { auto: true, count: 6 });
      drawBlocks(); blocksChanged();
    } });
    function latestReleases(list, n) { return list.filter(function (l) { return l.status === "published" && ["release", "prerelease"].indexOf(l.type) >= 0 && l.id !== data.id; }).slice(0, n); }
    var addBar = h("div", { class: "block-add" }, ["custom_link", "socials", "release", "video", "email_signup", "heading", "text", "image"].map(function (k) {
      return h("button", { type: "button", class: "chip-btn", text: "+ " + BLOCK_LABEL[k], onclick: function () { addBlock(k); drawBlocks(); blocksChanged(); } });
    }));
    var latestBtn = h("button", { type: "button", class: "btn small", text: "Release-Liste automatisch", title: "Zeigt die neuesten Releases des Workspace, ohne sie einzeln anzulegen", onclick: function () {
      addBlock("release", { auto: true, count: 6 }); drawBlocks(); blocksChanged();
    } });
    var allBtn = h("button", { type: "button", class: "btn small", text: "Alle Releases einzeln einfügen", onclick: function () {
      wsLinks().then(function (list) {
        var have = state.blocks.filter(function (b) { return b.kind === "release"; }).map(function (b) { return b.data.link_id; });
        var add = latestReleases(list, 40).filter(function (l) { return have.indexOf(l.id) < 0; });
        if (!add.length) { toast("Keine weiteren veröffentlichten Releases gefunden"); return; }
        add.forEach(function (l) { addBlock("release", { link_id: l.id }); }); drawBlocks(); blocksChanged(); toast(add.length + " Releases eingefügt");
      });
    } });
    state._rel = {};
    if (state.type === "bio" || state.blocks.length) wsLinks().then(function (list) { list.forEach(function (l) { state._rel[l.id] = l; }); refresh(); });
    drawBlocks();
    var bioPanel = h("section", { class: "panel" },
      h("h2", null, h("span", { class: "step", text: "★" }), "Bio-Seite"),
      field("Beschreibung", descIn),
      h("h3", { class: "blocks-title", text: "Blöcke" }),
      h("p", { class: "muted small", text: "Die Seite besteht aus Blöcken in dieser Reihenfolge. Jeder Klick wird je Block gezählt (auch je Social-Icon) und läuft durch dein Pixel-Tracking." }),
      blocksWrap, addBar,
      h("div", { class: "quick-add" }, h("label", { text: "Schnell-Anlage" }), quickIn,
        h("div", { class: "quick-actions" }, h("button", { type: "button", class: "btn small primary", text: "Blöcke erzeugen", onclick: quickAdd }), latestBtn, allBtn, state.destinations.some(function (x) { return x.url; }) ? fromDestBtn : null)),
      h("label", { class: "check" }, relCheck, h("span", { text: "Ohne Blöcke: neueste Releases automatisch anzeigen" })),
      h("p", { class: "muted small", text: "Sobald Blöcke angelegt sind, ersetzen sie die bisherigen „Dienste & Buttons“ auf der Bio-Seite. Das Cover wird als rundes Profilbild genutzt." }));
    bioPanel.hidden = state.type !== "bio";

    // Erweitert: Tags, Fallback, Social Card, Wiederkehrende Besucher
    var tagsIn = bind(h("input", { placeholder: "z. B. single, sommer-kampagne" }), "tags");
    var fallbackIn = bind(h("input", { placeholder: "https://… (wenn im Land kein Dienst verfügbar ist)" }), "fallback_url");
    var ogTitleIn = bind(h("input", { maxlength: 120, placeholder: "Standard: Artist – Titel" }), "og_title");
    var ogDescIn = bind(h("input", { maxlength: 300, placeholder: "Standard: Jetzt hören auf Spotify, Apple Music …" }), "og_description");
    var ogImgIn = bind(h("input", { placeholder: "https://… (Standard: Cover)" }), "og_image");
    var ogFile = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", tabindex: "-1" });
    var ogUpBtn = h("button", { class: "btn small", type: "button", text: "Bild hochladen" });
    var ogRemoveBtn = h("button", { class: "linklike", type: "button", text: "Entfernen", onclick: function () { state.og_image = ""; ogImgIn.value = ""; ogShow(); dirty = true; refresh(); } });
    var ogThumb = h("div", { class: "cover-thumb og-thumb" });
    function ogShow() { ogRemoveBtn.style.display = state.og_image ? "" : "none"; if (cardImg) drawCardPreview(); ogThumb.style.backgroundImage = /^https:\/\//.test(state.og_image) ? "url(\"" + state.og_image.replace(/["\\]/g, "") + "\")" : ""; }
    ogShow();
    ogUpBtn.addEventListener("click", function () { ogFile.click(); });
    ogFile.addEventListener("change", function () { uploadImage(ogFile.files[0], ogUpBtn, "Bild hochladen", false, function (url) { state.og_image = url; ogImgIn.value = url; ogShow(); ogFile.value = ""; }); });
    var returning = h("input", { type: "checkbox", checked: state.redirect_returning });
    returning.addEventListener("change", function () { state.redirect_returning = returning.checked; dirty = true; });
    var netCheck = h("input", { type: "checkbox", checked: state.show_network });
    netCheck.addEventListener("change", function () { state.show_network = netCheck.checked; dirty = true; });

    // Vorschau
    var frame = h("iframe", { class: "preview-frame", title: "Vorschau", sandbox: "allow-same-origin" });
    var urlLine = h("span", { class: "url-line" });
    function drawUrlLine() { urlLine.textContent = state.slug ? ME.baseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") + "/" + ws.slug + "/" + state.slug : "Adresse entsteht aus Artist und Titel"; }
    var refresh = debounce(function () { frame.srcdoc = previewHtml(state); drawCardPreview(); drawUrlLine(); }, 120);
    // Vorschau der Social Card (so erscheint der Link beim Teilen in WhatsApp, Instagram, iMessage …)
    var cardImg = h("div", { class: "sc-img" }), cardHost = h("span", { class: "sc-host" }), cardTitle = h("b", { class: "sc-title" }), cardDesc = h("span", { class: "sc-desc" });
    var cardPreview = h("div", { class: "sc-card" }, cardImg, h("div", { class: "sc-body" }, cardHost, cardTitle, cardDesc));
    function drawCardPreview() {
      var img = state.og_image || state.cover_url;
      cardImg.style.backgroundImage = /^https:\/\//.test(img) ? "url(\"" + img.replace(/["\\]/g, "") + "\")" : "";
      cardImg.classList.toggle("empty", !/^https:\/\//.test(img));
      cardHost.textContent = ME.baseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
      cardTitle.textContent = state.og_title || [state.artist, state.title].filter(Boolean).join(" – ") || "Titel";
      cardDesc.textContent = state.og_description || state.description || "Jetzt hören auf Spotify, Apple Music, YouTube Music und mehr";
    }
    drawCardPreview(); drawUrlLine();

    // Aktionen
    var statusSeg = h("div", { class: "segmented status" }, [["draft", "Entwurf"], ["published", "Live"], ["archived", "Archiv"]].map(function (s) {
      return h("button", { type: "button", class: s[0] === state.status ? "on " + s[0] : "", text: s[1], onclick: function (e) {
        state.status = s[0]; dirty = true;
        statusSeg.querySelectorAll("button").forEach(function (b) { b.className = ""; });
        e.currentTarget.className = "on " + s[0];
      } });
    }));
    var saveBtn = h("button", { class: "btn primary", type: "button", text: isNew ? "Link anlegen" : "Speichern", onclick: save });
    function save() {
      if (!state.slug) { toast("Bitte eine Link-Adresse vergeben.", "err"); slugIn.focus(); return; }
      saveBtn.disabled = true;
      var body = {
        workspace_id: ws.id, slug: state.slug, type: state.type, status: state.status, title: state.title, artist: state.artist,
        cover_url: state.cover_url, release_date: state.release_date, upc: state.upc, isrc: state.isrc,
        theme: { accent: state.accent, style: state.style, scheme: state.scheme, bg_image: state.bg_image, bg_src: state.bg_src, bg_blur: state.bg_blur, bg_fade: state.bg_fade, bg_dim: state.bg_dim },
        tags: state.tags, fallback_url: state.fallback_url, og_title: state.og_title, og_description: state.og_description,
        og_image: state.og_image,
        settings: { redirect_returning: state.redirect_returning, show_releases: state.show_releases, hide_network: !state.show_network, description: state.description },
        shows: state.type === "tour" ? state.shows : [],
        destinations: state.destinations,
        blocks: state.type === "bio" ? state.blocks.map(function (b) { return { id: b.id, kind: b.kind, data: b.data, visible: b.visible }; }) : [],
      };
      api(isNew ? "links" : "links/" + data.id, { method: isNew ? "POST" : "PUT", body: body })
        .then(function (saved) {
          dirty = false; workspacesCache = null;
          toast(state.status === "published" ? "Gespeichert – der Link ist live" : "Gespeichert");
          if (isNew) location.hash = "#/l/" + saved.id; else route();
        })
        .catch(function (err) { if (err.field === "slug") openAdvanced(); onError(err); })
        .then(function () { saveBtn.disabled = false; });
    }

    var url = data.id ? linkUrl(ws.slug, data.slug, data.short_code) : null;
    var share = url ? h("div", { class: "share" },
      h("code", { text: url.replace(/^https?:\/\//, "") }),
      h("button", { class: "btn small primary", type: "button", text: "Teilen", onclick: function () { openShare(data, url); } }),
      h("button", { class: "btn small", type: "button", text: "Kopieren", onclick: function () { copy(url); } }),
      h("a", { class: "btn small", href: url, target: "_blank", rel: "noopener", text: "Öffnen ↗" })) : null;

    // Kurz-URL und eigene Domain: Felder unter „Link-Adresse“ (Erweitert). Alte Kurzcodes bleiben gültig.
    function shortField() {
      var isEd = data.my_role === "editor" || data.my_role === "admin" || data.my_role === "owner";
      var prefix = function () { return shortUrl(ws.slug, "").replace(/^https?:\/\//, ""); };
      var inp = h("input", { value: data.short_code || "", maxlength: 40, placeholder: "wird beim Speichern vergeben", "aria-label": "Kurzcode" });
      inp.disabled = !data.short_code || !isEd;
      var pre = h("span", { class: "prefix", text: prefix() });
      var saveBtn = h("button", { type: "button", class: "btn small", text: "Ändern" });
      saveBtn.hidden = true;
      inp.addEventListener("input", function () { saveBtn.hidden = inp.value.trim().toLowerCase() === data.short_code; });
      saveBtn.addEventListener("click", function () {
        api("links/" + data.id + "/short", { method: "PUT", body: { short_code: inp.value } })
          .then(function (r) { data.short_code = r.short_code; inp.value = r.short_code; saveBtn.hidden = true; toast("Kurzcode geändert – der alte bleibt gültig"); })
          .catch(onError);
      });
      var tools = data.short_code ? [
        h("button", { type: "button", class: "icon-btn", title: "Kurz-URL kopieren", text: "⧉", onclick: function () { copy(shortUrl(ws.slug, data.short_code)); } }),
        h("button", { type: "button", class: "icon-btn", title: "QR-Code der Kurz-URL", text: "▦", onclick: function () { openQr(shortUrl(ws.slug, data.short_code), (data.title || data.slug) + " – Kurz-URL"); } }),
      ] : [];
      return h("div", { class: "field" }, h("label", { text: "Kurz-URL" }),
        h("div", { class: "slug-row" }, pre, inp, saveBtn, tools),
        h("p", { class: "hint-text", text: "Kürzer als die Link-Adresse, gut für QR-Codes und Bio-Zeilen. Ein geänderter Code macht den alten nicht ungültig." }));
    }
    function domainField() {
      var act = WS_BASE[ws.slug];
      var inp = h("input", { value: act ? act.replace(/^https?:\/\//, "") : "", placeholder: "keine eigene Domain eingerichtet", "aria-label": "Eigene Domain" });
      inp.disabled = true;
      var canManage = data.my_role === "admin" || data.my_role === "owner" || ME.user.operator;
      return h("div", { class: "field" }, h("label", { text: "Eigene Domain" }), inp,
        h("p", { class: "hint-text" }, act ? "Dieser Link läuft über deine Domain – ohne Workspace-Präfix. " : "Mit eigener Domain, z. B. links.deinlabel.de, laufen alle Links des Workspace darüber. ",
          canManage ? h("a", { href: "#/w/" + ws.slug + "/domains", text: "Domain verwalten" }) : "Einrichten kann ein Admin des Workspace."));
    }

    var channels = (ws.channels || []);
    var chName = {}; channels.forEach(function (c) { chName[c.code] = c.name; });
    var sharePanel = url ? h("section", { class: "panel share-panel" },
      h("h2", { text: "Teilen & QR-Codes" }),
      h("p", { class: "muted small", text: "Pro Kanal ein eigener Link – so siehst du, woher die Klicks kommen." }),
      h("div", { class: "ch-list" },
        [{ code: "", name: "Standard-Link" }].concat(channels).map(function (c) {
          var u = url + (c.code ? "/" + c.code : "");
          return h("div", { class: "ch-row" },
            h("span", { class: "ch-code", text: c.code || "–" }),
            h("div", { class: "ch-main" }, h("b", { text: c.name }), h("code", { text: u.replace(/^https?:\/\//, "") })),
            h("button", { type: "button", class: "icon-btn", title: "Kopieren", text: "⧉", onclick: function () { copy(u); } }),
            h("button", { type: "button", class: "icon-btn", title: "QR-Code", text: "▦", onclick: function () { openQr(u, (data.title || data.slug) + (c.code ? " – " + c.name : "")); } }));
        })),
      (function () {
        // Kampagnen-Link: Kanal + Kampagnenname → fertiger Link mit utm_campaign zum Kopieren
        var chSel = h("select", null, [{ code: "", name: "Standard-Link" }].concat(channels).map(function (c) { return h("option", { value: c.code, text: c.name }); }));
        var camp = h("input", { placeholder: "Kampagnenname, z. B. winter-release", maxlength: "60" });
        var out = h("code", { class: "camp-out" });
        var svcs = (data.link_destinations || []).filter(function (d) { return d.url && !d.country && d.service !== "custom"; }).map(function (d) { return d.service; });
        svcs = svcs.filter(function (x, i) { return svcs.indexOf(x) === i; });
        var goSel = h("select", null, h("option", { value: "", text: "Ziel: Zwischenseite (Standard)" }),
          svcs.map(function (k) { return h("option", { value: k, text: "Direkt zu " + ((SVC[k] || {}).label || k) }); }));
        function build() {
          var name = camp.value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
          var u = url + (chSel.value ? "/" + chSel.value : "") + (goSel.value ? "/" + goSel.value : "") + (name ? "?utm_campaign=" + encodeURIComponent(name) : "");
          out.textContent = u.replace(/^https?:\/\//, "");
          return u;
        }
        chSel.addEventListener("change", build); goSel.addEventListener("change", build); camp.addEventListener("input", build); build();
        return h("div", { class: "camp-box" },
          h("h3", { text: "Kampagnen-Link bauen" }),
          h("p", { class: "muted small", text: "Wähle Kanal und Ziel und gib der Kampagne einen Namen. „Direkt zu …“ überspringt die Zwischenseite, dann sendet RLSD nur nach früherer Zustimmung Ereignisse an Meta/TikTok. Für Anzeigen die Zwischenseite wählen." }),
          h("div", { class: "camp-row" }, chSel, goSel, camp),
          h("div", { class: "camp-result" }, out,
            h("button", { type: "button", class: "icon-btn", title: "Kopieren", text: "⧉", onclick: function () { copy(build()); } })));
      })(),
      channels.length ? null : h("p", { class: "muted small", style: "margin-top:8px" }, "Noch keine Kanäle – ", h("a", { href: "#/w/" + ws.slug, text: "im Workspace anlegen" }), ".")) : null;

    var stats = data.stats ? h("section", { class: "panel" },
      h("h2", { text: "Statistik (30 Tage)" }),
      h("div", { class: "stat-tiles compact" }, tile("Besuche", fmt(data.stats.visits)), tile("Klicks", fmt(data.stats.clicks)),
        tile("Klickquote", rate(data.stats.clicks, data.stats.visits))),
      data.stats.byService.length ? h("div", { class: "bars" }, data.stats.byService.map(function (s) {
        var max = data.stats.byService[0].clicks || 1;
        return h("div", { class: "bar" }, h("span", { text: (SVC[s.service] || {}).label || s.service }),
          h("i", { style: "width:" + Math.max(4, (s.clicks / max) * 100) + "%;background:" + ((SVC[s.service] || {}).color || "#94a3b8") }),
          h("b", { text: fmt(s.clicks) }));
      })) : h("p", { class: "muted small", text: "Noch keine Klicks." }),
      data.stats.detail ? h("div", { class: "stat-tiles compact" }, tile("Besucher", fmt(data.stats.detail.totals.visitors)), tile("Klickende", fmt(data.stats.detail.totals.clickers)), tile("Zustimmung", rate(data.stats.detail.totals.consent_visits, data.stats.detail.totals.visits))) : null,
      data.stats.detail && data.stats.detail.sources.length ? h("div", { class: "ch-stats" }, h("h3", { text: "Quellen und Kanäle" }),
        data.stats.detail.sources.map(function (c) {
          return h("div", { class: "ch-stat" }, h("span", { text: c.name }),
            h("em", { text: fmt(c.visits) + " Besuche · " + fmt(c.clicks) + " Klicks · " + rate(c.clicks, c.visits) }));
        })) : null,
      !data.stats.detail && (data.stats.byChannel || []).length ? h("div", { class: "ch-stats" }, h("h3", { text: "Nach Kanal" }),
        data.stats.byChannel.slice().sort(function (a, b) { return b.visits - a.visits; }).map(function (c) {
          return h("div", { class: "ch-stat" }, h("span", { text: c.channel_code ? (chName[c.channel_code] || "Kanal " + c.channel_code) : "Standard-Link" }),
            h("em", { text: fmt(c.visits) + " Besuche · " + fmt(c.clicks) + " Klicks · " + rate(c.clicks, c.visits) }));
        })) : null) : null;

    var del = !isNew ? h("button", { class: "linklike danger", type: "button", text: "Link löschen", onclick: function () {
      if (!confirm("Diesen Link mit allen Statistiken endgültig löschen? Das lässt sich nicht rückgängig machen. Tipp: „Archiv“ blendet ihn nur aus.")) return;
      api("links/" + data.id, { method: "DELETE" }).then(function () { toast("Link gelöscht"); workspacesCache = null; location.hash = "#/w/" + ws.slug; }).catch(onError);
    } }) : null;

    drawDests();
    drawShows();
    refresh();
    if (!isNew) checkSlug();
    window.onbeforeunload = function () { return dirty ? "Ungespeicherte Änderungen" : undefined; };

    return shell(ws.slug, [
      h("header", { class: "page-head" },
        h("div", null,
          h("a", { class: "back", href: "#/w/" + ws.slug, text: "← " + ws.name }),
          h("h1", { text: isNew ? "Neuer Link" : (data.title || data.slug) })),
        share),
      h("div", { class: "editor" },
        tabbed(h("div", { class: "editor-form" },
          h("section", { class: "panel scan-panel" },
            h("h2", null, h("span", { class: "step", text: "1" }), "Link einfügen"),
            h("p", { class: "muted small", text: "Einfach einfügen – Titel, Cover, Artist und alle auffindbaren Dienste kommen automatisch." }),
            srcBox, srcHint, scanResult, scanNotes,
            h("details", { class: "more" }, h("summary", { text: "Nichts gefunden? Artist angeben" }), artistHint)),
          h("section", { class: "panel panel-fold" },
            h("details", { class: "adv-fold", open: !!(state.tags || state.fallback_url || state.redirect_returning) || !isNew },
              h("summary", null, h("h2", null, h("span", { class: "step", text: "2" }), "Erweitert"), h("span", { class: "muted small", text: "Link-Adresse, Tags, Fallback" }), urlLine),
              h("div", { class: "fold-body" },
            h("div", { class: "field" }, h("label", { text: "Link-Adresse" }),
              h("div", { class: "slug-row" }, h("span", { class: "prefix", text: WS_BASE[ws.slug] ? WS_BASE[ws.slug].replace(/^https?:\/\//, "") + "/" : ME.baseUrl.replace(/^https?:\/\//, "") + "/" + ws.slug + "/" }), slugIn, slugState),
              h("div", { class: "soon-grid" }, shortField(), domainField())),
                field("Tags", tagsIn, "Mit Komma trennen – zum Filtern in der Linkliste."),
                field("Fallback-URL", fallbackIn, "Ziel, wenn im Land des Besuchers kein Dienst eingetragen ist."),
                h("label", { class: "check" }, returning, h("span", { text: "Wiederkehrende Besucher direkt zu ihrem zuletzt gewählten Dienst weiterleiten" })),
                h("label", { class: "check" }, netCheck, h("span", { text: "Label-Netzwerk: neuestes Release eines anderen Artists vom Label zeigen (nicht für Besucher aus Anzeigen)" }))))),
          h("section", { class: "panel" },
            h("h2", null, h("span", { class: "step", text: "3" }), "Details"),
            h("div", { class: "grid2" }, field("Titel", titleIn), field("Artist", artistIn)),
            h("div", { class: "cover-field" }, coverThumb, h("div", { class: "cover-edit" }, h("label", { class: "cover-label", text: "Cover" }), h("p", { class: "hint-text cover-hint", text: "Kommt beim Scannen automatisch – oder eigenes Bild hochladen (JPEG, PNG, WebP; wird quadratisch zugeschnitten)." }),
                h("div", { class: "cover-actions" }, coverUpBtn, coverRemoveBtn), coverFile)),
            dateWrap,
            h("details", { class: "more codes-more" }, h("summary", { text: "Codes (UPC / ISRC)" }), h("div", { class: "grid2" }, field("UPC", upcIn), field("ISRC", isrcIn)))),
          h("section", { class: "panel" },
            h("h2", null, h("span", { class: "step", text: "4" }), "Dienste & Buttons"),
            h("div", { class: "any-link" }, anyLink, h("span", { class: "muted small", text: "Beliebigen Link einfügen – der Dienst wird automatisch erkannt." })),
            rescanRow, sugWrap, destWrap, quickWrap),
          showsPanel,
          bioPanel,
          h("section", { class: "panel" },
            h("h2", null, h("span", { class: "step", text: "5" }), "Design"),
            field("Button-Design", styleGrid),
            h("div", { class: "grid2" }, field("Farbschema", schemeSeg), field("Akzentfarbe", swatches)),
            bgField),
          h("section", { class: "panel panel-fold" },
            h("details", { open: !!(state.og_title || state.og_description || state.og_image) },
              h("summary", null, h("h2", null, h("span", { class: "step", text: "6" }), "Social Card"), h("span", { class: "muted small", text: "Vorschau beim Teilen in WhatsApp, Instagram …" })),
              h("div", { class: "fold-body" },
                h("p", { class: "muted small", text: "So sieht dein Link aus, wenn er geteilt wird. Leere Felder nutzen Cover und Titel." }),
                h("div", { class: "sc-edit" },
                  h("div", { class: "sc-fields" },
                    field("Titel", ogTitleIn), field("Beschreibung", ogDescIn),
                    h("div", { class: "field" }, h("label", { text: "Bild" }), h("p", { class: "hint-text", text: "Leer = Cover. Am besten Querformat, z. B. 1200 × 630." }),
                      h("div", { class: "cover-actions" }, ogUpBtn, ogRemoveBtn, ogFile))),
                  cardPreview)))),
          h("div", { class: "actionbar" }, h("div", null, h("span", { class: "muted small", text: "Status" }), statusSeg), h("div", { class: "actionbar-right" }, del, saveBtn)))),
        h("aside", { class: "editor-side" },
          h("div", { class: "phone-frame" }, frame),
          sharePanel,
          stats))
    ], { slug: ws.slug, name: ws.name, role: data.my_role, section: isNew ? "new" : "edit" }).then(function (r) { applyTypeUI(); return r; });
  }

  // Editor in Reiter aufteilen: Inhalt, Dienste, Design, Erweitert (Aktionsleiste bleibt immer sichtbar)
  var EDITOR_TABS = [["content", "Inhalt", [0, 2, 4, 5]], ["services", "Dienste", [3]], ["design", "Design & Teilen", [6, 7]], ["adv", "Erweitert", [1]]];
  function tabbed(form) {
    var kids = Array.prototype.slice.call(form.children);
    var bar = h("div", { class: "tabs editor-tabs", role: "tablist" });
    var btns = {};
    function show(key) {
      EDITOR_TABS.forEach(function (t) {
        var on = t[0] === key;
        btns[t[0]].classList.toggle("active", on);
        btns[t[0]].setAttribute("aria-selected", on ? "true" : "false");
        t[2].forEach(function (i) { if (kids[i]) kids[i].classList.toggle("tab-off", !on); });
      });
    }
    EDITOR_TABS.forEach(function (t) {
      btns[t[0]] = h("button", { type: "button", class: "tab", role: "tab", text: t[1], onclick: function () { show(t[0]); } });
      bar.appendChild(btns[t[0]]);
    });
    form.classList.add("tabbed");
    form.insertBefore(bar, form.firstChild);
    show("content");
    return form;
  }

  // Vorschau mit denselben Styles wie die echte Landingpage
  // Version der Oberfläche aus der Adresse dieses Skripts: so lädt die Vorschau immer dasselbe Stylesheet wie die echte Seite
  var ASSET_V = (function () { var t = document.querySelector('script[src*="admin.js"]'); var m = t && (t.getAttribute("src") || "").match(/v=([\w.-]+)/); return m ? m[1] : String(Date.now()); })();
  // Wie functions/_lib/presave.js: Beschriftung eines Dienst-Buttons vor dem Release
  function preAction(service, url) {
    var u; try { u = new URL(url); } catch (e) { return "Öffnen"; }
    if (service === "spotify" && u.hostname === "open.spotify.com" && /^(\/intl-[a-z-]+)?\/prerelease\//.test(u.pathname)) return "Pre-Save";
    if (service === "apple_music" && /\/album\//.test(u.pathname)) return "Pre-Add";
    return /\/artist\//.test(u.pathname) ? "Folgen" : "Öffnen";
  }
  function previewHtml(s) {
    var until = s.type === "prerelease" && s.release_date ? new Date(s.release_date + "T00:00:00").getTime() - Date.now() : 0;
    var isPre = until > 0;
    var isBio = s.type === "bio";
    var blockMode = isBio && s.blocks && s.blocks.length > 0;
    var dests = blockMode ? [] : s.destinations.filter(function (d) { return d.url; });
    var socials = isBio ? dests.filter(function (d) { return (SVC[d.service] || {}).group === "social"; }) : [];
    var buttons = isBio ? dests.filter(function (d) { return (SVC[d.service] || {}).group !== "social"; }) : dests;
    function icon(key, size) { return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="currentColor"><path d="' + esc((SVC[key] || SVC.custom || {}).icon || "") + '"/></svg>'; }
    var rows = buttons.map(function (d) {
      var info = SVC[d.service] || { label: d.service, color: "#64748b" };
      var name = d.service === "custom" ? d.label || "Link" : info.label;
      var ink = (s.scheme === "dark" || s.scheme === "glass") ? (lumDark(info.color) ? "#F5F6FB" : info.color) : (info.ink || info.color);
      return '<a class="svc" style="--svc:' + info.color + ';--svc-fg:' + (info.fg || "#fff") + ';--svc-ink:' + ink + '"><span class="svc-badge">' + icon(d.service, 22) +
        '</span><span class="svc-name">' + esc(name) + '</span><span class="svc-action">' + esc(isPre && d.service !== "custom" ? preAction(d.service, d.url) : isBio && d.service === "custom" ? "Öffnen" : (info.action || "Play")) + '</span></a>';
    }).join("");
    var today = new Date().toISOString().slice(0, 10);
    var shows = s.type === "tour" ? s.shows.filter(function (x) { return x.visible && x.title && x.starts_on >= today; })
      .sort(function (a, b) { return a.starts_on.localeCompare(b.starts_on); }) : [];
    var showHtml = shows.map(function (x) {
      var d = new Date(x.starts_on + "T12:00:00");
      return '<div class="show"><span class="show-date"><b>' + d.toLocaleDateString("de-DE", { day: "2-digit" }) + "</b>" +
        esc(d.toLocaleDateString("de-DE", { month: "short" }).replace(".", "")) + '</span><span class="show-info"><b>' + esc(x.title) + "</b>" +
        (x.venue ? "<small>" + esc(x.venue) + "</small>" : "") + "</span>" +
        (x.ticket_url ? '<a class="show-btn">' + esc(x.action_text || "Tickets") + "</a>" : '<span class="show-btn off">' + esc(x.action_text || "Bald") + "</span>") + "</div>";
    }).join("");
    var chip = { release: "Out now", prerelease: isPre ? "Pre-Release" : "Out now", playlist: "Playlist", podcast: "Podcast", tour: "Live" }[s.type] || "";
    var head;
    if (isBio) {
      head = '<div class="bio-head">' + (s.cover_url ? '<img class="avatar" src="' + esc(s.cover_url) + '" alt="">' : '<div class="avatar cover-fallback"></div>') + "</div>" +
        "<h1>" + esc(s.title || "Name") + "</h1>" + (s.artist ? '<p class="artist">' + esc(s.artist) + "</p>" : "") +
        (s.description ? '<p class="bio-text">' + esc(s.description) + "</p>" : "") +
        (socials.length ? '<nav class="socials">' + socials.map(function (d) {
          var info = SVC[d.service] || {}; return '<a style="--svc-ink:' + ((s.scheme === "dark" || s.scheme === "glass") ? (lumDark(info.color) ? "#F5F6FB" : info.color) : info.ink) + '">' + icon(d.service, 22) + "</a>";
        }).join("") + "</nav>" : "");
    } else {
      var cover = s.cover_url ? '<img class="cover" src="' + esc(s.cover_url) + '" alt="">' : '<div class="cover cover-fallback"></div>';
      head = '<div class="cover-wrap">' + cover + "</div>" + (chip ? '<p class="chip-row"><span class="chip">' + chip + "</span></p>" : "") +
        "<h1>" + esc(s.title || "Titel") + "</h1>" + (s.artist ? '<p class="artist">' + esc(s.artist) + "</p>" : "");
      if (isPre) {
        var box = function (n, label) { return "<div><b>" + String(n).padStart(2, "0") + "</b><span>" + label + "</span></div>"; };
        head += '<div class="countdown">' + box(Math.floor(until / 864e5), "Tage") + box(Math.floor(until / 36e5) % 24, "Std") +
          box(Math.floor(until / 6e4) % 60, "Min") + box(Math.floor(until / 1e3) % 60, "Sek") + "</div>" +
          '<p class="sub">Erscheint am ' + esc(new Date(s.release_date + "T00:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })) + "</p>" +
          '<p class="remind"><span>Am Release-Tag erinnern:</span><a>Kalender</a><a>Google</a></p>';
      }
    }
    var bgUrl = s.bg_src === "image" ? s.bg_image : s.bg_src === "cover" ? s.cover_url : "";
    var blockHtml = "";
    if (blockMode) {
      var dark = s.scheme === "dark" || s.scheme === "glass";
      blockHtml = '<div class="blocks">' + s.blocks.filter(function (b) { return b.visible; }).map(function (b) {
        var d = b.data;
        if (b.kind === "heading") return d.text ? '<p class="choose block-heading">' + esc(d.text) + "</p>" : "";
        if (b.kind === "text") return d.text ? '<p class="bio-text block-text">' + esc(d.text) + "</p>" : "";
        if (b.kind === "socials") return '<nav class="socials block-socials">' + d.items.filter(function (it) { return it.url; }).map(function (it) {
          var info = SVC[it.service] || {}; return '<a style="--svc-ink:' + (dark ? (lumDark(info.color) ? "#F5F6FB" : info.color) : info.ink) + '">' + icon(it.service, 22) + "</a>";
        }).join("") + "</nav>";
        if (b.kind === "custom_link") {
          if (!d.url) return "";
          var info2 = SVC[d.service] || SVC.custom || { color: "#64748b" };
          return '<nav class="services block-link"><a class="svc" style="--svc:' + info2.color + ';--svc-fg:' + (info2.fg || "#fff") + ';--svc-ink:' + (dark ? (lumDark(info2.color) ? "#F5F6FB" : info2.color) : (info2.ink || info2.color)) + '"><span class="svc-badge">' + icon(d.service || "custom", 22) +
            '</span><span class="svc-name">' + esc(d.label || "Link") + '</span><span class="svc-action">Öffnen</span></a></nav>';
        }
        if (b.kind === "release" && d.auto) {
          var autoList = Object.keys(s._rel || {}).map(function (k) { return s._rel[k]; }).filter(function (l) { return l.status === "published" && (d.kind === "playlist" ? ["playlist"] : d.kind === "release" ? ["release", "prerelease"] : ["release", "prerelease", "playlist"]).indexOf(l.type) >= 0; }).slice(0, d.count || 6);
          var autoHead = typeof d.title === "string" ? d.title : autoList.length && (d.kind === "playlist" || autoList.every(function (l) { return l.type === "playlist"; })) ? "Playlisten" : "Releases";
          return (autoHead ? '<p class="choose block-heading">' + esc(autoHead) + "</p>" : "") + '<div class="releases block-releases">' + autoList.map(function (r) { return '<a class="rel">' + (r.cover_url ? '<img src="' + esc(r.cover_url) + '" alt="">' : '<span class="rel-ph"></span>') + "<b>" + esc(r.title || r.slug) + "</b>" + (r.artist ? "<small>" + esc(r.artist) + "</small>" : "") + "</a>"; }).join("") + "</div>";
        }
        if (b.kind === "release") {
          var r = (s._rel || {})[d.link_id]; if (!r) return "";
          return '<div class="releases block-release"><a class="rel">' + (r.cover_url ? '<img src="' + esc(r.cover_url) + '" alt="">' : '<span class="rel-ph"></span>') + "<b>" + esc(r.title || r.slug) + "</b>" + (r.artist ? "<small>" + esc(r.artist) + "</small>" : "") + "</a></div>";
        }
        if (b.kind === "email_signup") return '<div class="block-signup"><p class="choose block-heading">' + esc(d.title || "Bleib auf dem Laufenden") + "</p>" + (d.text ? '<p class="bio-text">' + esc(d.text) + "</p>" : "") + '<input class="signup-mail" placeholder="Deine E-Mail-Adresse" disabled><label class="signup-consent"><input type="checkbox" disabled><span>Ich möchte per E-Mail über neue Veröffentlichungen und Neuigkeiten informiert werden. Ich kann mich jederzeit abmelden. <a href="#">Datenschutz</a></span></label><button class="signup-btn" type="button">' + esc(d.button || "Eintragen") + "</button></div>";
        if (b.kind === "video") return d.url ? '<div class="block-video is-audio"><a class="video-play"><span class="video-btn"></span><span class="video-title">' + esc(d.title || "Abspielen") + "</span></a></div>" : "";
        if (b.kind === "image") return /^https:\/\//.test(d.url || "") ? '<figure class="block-img"><img src="' + esc(d.url) + '" alt=""></figure>' : "";
        return "";
      }).join("") + "</div>";
    }
    var releasesHint = isBio && s.show_releases && !blockMode ? '<p class="choose">Neueste Releases</p><p class="sub">Erscheinen hier automatisch</p>' : "";
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<link rel="stylesheet" href="/assets/styles.css?v=' + ASSET_V + '"><style>:root{--accent:' + esc(s.accent) + '}body{padding:18px 12px}.card{animation:none}</style></head>' +
      '<body class="style-' + esc(s.style) + ' scheme-' + (s.scheme === "light" ? "light" : "dark") + (s.scheme === "glass" ? " scheme-glass" : "") + ' type-' + esc(s.type) + '">' +
      '<div class="backdrop' + (bgUrl ? ' has-photo dim-' + s.bg_dim + ' blur-' + s.bg_blur + ' fade-' + s.bg_fade : '') + '">' + (bgUrl ? '<div class="backdrop-photo" style="background-image:url(\'' + esc(bgUrl) + '\')"></div>' : '') + (s.cover_url && !bgUrl ? '<div class="backdrop-img" style="background-image:url(\'' + esc(s.cover_url) + '\')"></div>' : "") + "</div>" +
      '<main class="card">' + head +
      (showHtml ? '<p class="choose">Tourdaten</p><div class="shows">' + showHtml + "</div>" : "") +
      (rows ? (isBio ? "" : '<p class="choose">' + (isPre ? (buttons.some(function (d) { return /^Pre-/.test(preAction(d.service, d.url)); }) ? "Jetzt vormerken" : "Folge vorab auf") : s.type === "tour" ? "Weitere Links" : "Wähle deinen Dienst") + "</p>") +
        '<nav class="services">' + rows + "</nav>" : (showHtml || isBio ? "" : '<p class="empty">Noch keine Dienste</p>')) +
      blockHtml + releasesHint + "</main></body></html>";
  }

  // QR-Code als SVG anzeigen und herunterladen (SVG für Druck, PNG für Social/Web)
  function openQr(u, label) {
    if (typeof qrcode !== "function") { toast("QR-Bibliothek nicht geladen", "err"); return; }
    var qr = qrcode(0, "M"); qr.addData(u); qr.make();
    var svgText = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
    var holder = h("div", { class: "qr-box" }); holder.innerHTML = svgText; // SVG aus der Bibliothek, Inhalt = eigene URL
    var fname = slugify(label || "qr") || "qr";
    function dl(blob, ext) { var a = h("a", { href: URL.createObjectURL(blob), download: fname + "." + ext }); document.body.appendChild(a); a.click(); a.remove(); }
    var m = modalBox("QR-Code", h("div", null, h("p", { class: "muted small", text: u }), holder,
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", type: "button", text: "SVG (Druck)", onclick: function () { dl(new Blob([svgText], { type: "image/svg+xml" }), "svg"); } }),
        h("button", { class: "btn primary", type: "button", text: "PNG", onclick: function () {
          var img = new Image(); img.onload = function () {
            var c = document.createElement("canvas"); c.width = c.height = 1024;
            var ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 1024, 1024); ctx.drawImage(img, 0, 0, 1024, 1024);
            c.toBlob(function (b) { dl(b, "png"); }, "image/png");
          };
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
        } }))));
    return m;
  }

  function lumDark(hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex || "")) return false;
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 0.06;
  }

  // ---------- Dashboard ----------
  function delta(cur, prev) {
    if (!prev) return cur ? h("small", { class: "delta up", text: "neu" }) : null;
    var d = Math.round(((cur - prev) / prev) * 100);
    return h("small", { class: "delta " + (d > 0 ? "up" : d < 0 ? "down" : ""), text: (d > 0 ? "▲ " : d < 0 ? "▼ " : "") + Math.abs(d) + " %" });
  }
  function kpiTile(label, value, cur, prev, noDelta) {
    return h("div", { class: "tile" }, h("span", { text: label }), h("div", { class: "tile-row" }, h("b", { text: value }), noDelta ? null : delta(cur, prev)));
  }
  // Liniendiagramm (SVG, ohne Bibliothek): Besuche grau, Klicks schwarz; Tooltip je Tag
  function lineChart(daily) {
    var ns = "http://www.w3.org/2000/svg", W = 820, H = 240, L = 40, R = 10, T = 12, B = 28;
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "chart"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Besuche und Klicks pro Tag");
    var max = Math.max(4, Math.max.apply(null, daily.map(function (d) { return Math.max(d.visits, d.clicks); })));
    var step = Math.pow(10, Math.floor(Math.log10(max / 4))), nice = [1, 2, 5, 10].filter(function (m) { return m * step * 4 >= max; })[0] * step;
    var top = nice * 4, n = daily.length;
    var x = function (i) { return L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1)); };
    var y = function (v) { return T + (H - T - B) * (1 - v / top); };
    function el(tag, attrs, text) { var e = document.createElementNS(ns, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (text != null) e.textContent = text; svg.appendChild(e); return e; }
    for (var g = 0; g <= 4; g++) {
      var gv = (nice * g);
      el("line", { x1: L, x2: W - R, y1: y(gv), y2: y(gv), stroke: "#ececec" });
      el("text", { x: L - 8, y: y(gv) + 4, "text-anchor": "end", "font-size": 11, fill: "#8a8a8a" }, fmt(gv));
    }
    var fmtDay = function (s) { var p = s.split("-"); return p[2] + "." + p[1] + "."; };
    [0, Math.floor((n - 1) / 2), n - 1].forEach(function (i, k) {
      if (k && i === 0) return;
      el("text", { x: x(i), y: H - 8, "text-anchor": k === 0 ? "start" : k === 2 ? "end" : "middle", "font-size": 11, fill: "#8a8a8a" }, fmtDay(daily[i].day));
    });
    function line(key, color, w) {
      var pts = daily.map(function (d, i) { return x(i).toFixed(1) + "," + y(d[key]).toFixed(1); }).join(" ");
      el("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": w, "stroke-linejoin": "round", "stroke-linecap": "round" });
    }
    line("visits", "#b5b5b5", 2); line("clicks", "#0a0a0a", 2.4);
    var bw = Math.max(4, (W - L - R) / Math.max(n - 1, 1));
    daily.forEach(function (d, i) {
      var r = el("rect", { x: x(i) - bw / 2, y: T, width: bw, height: H - T - B, fill: "transparent", class: "hit" });
      var t = document.createElementNS(ns, "title"); t.textContent = fmtDay(d.day) + " · " + fmt(d.visits) + " Besuche · " + fmt(d.clicks) + " Klicks"; r.appendChild(t);
    });
    return svg;
  }
  function barList(items, labelFn, valueKey, unit) {
    var max = Math.max.apply(null, items.map(function (i) { return i[valueKey]; }).concat([1]));
    if (!items.length) return h("p", { class: "muted small", text: "Noch keine Daten." });
    return h("div", { class: "bars2" }, items.map(function (i) {
      return h("div", { class: "bar2" },
        h("span", { class: "bar2-label" }, labelFn(i)),
        h("span", { class: "bar2-track" }, h("i", { style: "width:" + Math.max(2, Math.round((i[valueKey] / max) * 100)) + "%" })),
        h("b", { text: fmt(i[valueKey]) + (unit || "") }));
    }));
  }
  function EVENT_LABEL(s) {
    var map = { sent: "An Meta gesendet", no_consent: "Keine Zustimmung (nichts gesendet)", no_pixel: "Kein Pixel eingerichtet", disabled: "Nicht eingerichtet", unbekannt: "Älter / unbekannt" };
    return String(s).split(" ").map(function (p) {
      var tt = p.indexOf("tt:") === 0, k = p.replace(/^tt:/, "");
      var label = map[k] || (k.indexOf("error") === 0 ? "Fehler " + k.replace("error_", "") : k);
      return tt ? label.replace("Meta", "TikTok") + " (TikTok)" : label;
    }).join(" + ");
  }
  // Zahlen aus einem früheren Tool: bewusst getrennt von den selbst gemessenen
  function importedCard(im) {
    if (!im || !im.links.length) return null;
    var max = 24;
    return h("section", { class: "page-card", style: "margin-top:14px" }, h("h2", { text: "Übernommene Zahlen" }),
      h("p", { class: "muted small", text: "Aus dem früheren Tool, gesamter Zeitraum: " + fmt(im.totals.visits) + " Besuche, " + fmt(im.totals.clicks) + " Klicks. Nicht in den Zahlen oben enthalten." }),
      h("div", { class: "dash-grid" },
        h("div", null, h("h3", { text: "Links" }), barList(im.links.slice(0, 10), function (l) { return h("a", { href: "#/l/" + l.link_id, text: l.title || l.slug }); }, "clicks", " Klicks")),
        im.services.length ? h("div", null, h("h3", { text: "Dienste" }), barList(im.services, function (x) { return (SVC[x.service] || {}).label || x.service; }, "clicks")) : null,
        im.months.length ? h("div", null, h("h3", { text: "Monate" }), barList(im.months.slice(-max), function (m) { return m.month.slice(5) + "/" + m.month.slice(0, 4); }, "clicks", " Klicks")) : null));
  }

  // Artist-Report: ein Link je Artist zum Weiterleiten, ohne Anmeldung
  function reportCard(ws) {
    var box = h("div", null, h("p", { class: "muted small", text: "Lädt …" }));
    var path = "workspaces/" + encodeURIComponent(ws.slug) + "/reports";
    function draw() {
      return api(path).then(function (d) {
        var byArtist = {}; d.reports.forEach(function (r) { byArtist[r.artist] = r.token; });
        var rows = [{ name: "", label: "Alle Links von " + ws.name }].concat(d.artists.map(function (a) { return { name: a.name, label: a.name, links: a.links }; }));
        // Links, deren Artist inzwischen umbenannt wurde, bleiben sichtbar und abschaltbar
        d.reports.forEach(function (r) { if (!rows.some(function (x) { return x.name === r.artist; })) rows.push({ name: r.artist, label: r.artist, links: 0 }); });
        box.innerHTML = "";
        box.appendChild(h("ul", { class: "plain report-list" }, rows.map(function (a) {
          var token = byArtist[a.name], url = token ? location.origin + "/report/" + token : "";
          var create = function () {
            return api(path, { method: "POST", body: { artist: a.name } }).then(function (r) { copy(location.origin + "/report/" + r.token); return draw(); }).catch(onError);
          };
          return h("li", null,
            h("span", { class: "report-name" }, a.label, a.links != null ? h("span", { class: "muted small", text: " · " + a.links + (a.links === 1 ? " Link" : " Links") }) : null),
            token
              ? [h("a", { class: "btn small", href: url, target: "_blank", rel: "noopener", text: "Ansehen" }),
                 h("button", { class: "btn small", type: "button", text: "Link kopieren", onclick: function () { copy(url); } }),
                 h("button", { class: "linklike", type: "button", text: "Abschalten", onclick: function () {
                   if (confirm("Diesen Report-Link abschalten? Wer ihn hat, sieht dann nichts mehr.")) api(path, { method: "DELETE", body: { artist: a.name } }).then(draw).catch(onError);
                 } })]
              : h("button", { class: "btn small", type: "button", text: "Report-Link erstellen", onclick: create }));
        })));
      }).catch(function (e) { box.innerHTML = ""; box.appendChild(h("p", { class: "muted small", text: e.message })); });
    }
    draw();
    return h("section", { class: "page-card", style: "margin-top:14px" }, h("h2", { text: "Artist-Report" }),
      h("p", { class: "muted small", text: "„Das hat Klicks gebracht“ je Artist. Link kopieren und weiterleiten: Wer ihn hat, sieht nur Summen, ohne Anmeldung." }), box);
  }

  function viewStats(slug, days) {
    days = [7, 30, 90].indexOf(days) >= 0 ? days : 30;
    return Promise.all([api("workspaces/" + encodeURIComponent(slug)), api("workspaces/" + encodeURIComponent(slug) + "/stats?days=" + days), api("workspaces/" + encodeURIComponent(slug) + "/imported").catch(function () { return null; })]).then(function (res) {
      var ws = res[0], st = res[1], t = st.totals, pv = st.previous;
      var tabs = h("div", { class: "tabs" }, [7, 30, 90].map(function (d) {
        return h("a", { class: "tab" + (d === days ? " active" : ""), href: "#/w/" + ws.slug + "/stats/" + d, text: d + " Tage" });
      }));
      var empty = !t.visits && !t.clicks && !pv.visits && !pv.clicks;
      return shell(ws.slug, [
        h("header", { class: "page-head" },
          h("div", null, h("h1", { text: "Dashboard" }), h("p", { class: "muted", text: ws.name + " · letzte " + days + " Tage, Änderung gegenüber den " + days + " Tagen davor" })), tabs),
        h("div", { class: "stat-tiles" },
          kpiTile("Besuche", fmt(t.visits), t.visits, pv.visits), kpiTile("Besucher (eindeutig)", fmt(t.visitors), t.visitors, pv.visitors),
          kpiTile("Klicks", fmt(t.clicks), t.clicks, pv.clicks),
          kpiTile("Klickquote", rate(t.clicks, t.visits), 0, 0, true), kpiTile("Spotify-Klicks", fmt(t.spotify_clicks), t.spotify_clicks, pv.spotify_clicks)),
        h("p", { class: "muted small", text: "Besuche = alle Aufrufe, Besucher = dieselbe Person zählt pro Tag einmal. Eigene Aufrufe (im Backend angemeldet) und Bots zählen nicht." }),
        h("section", { class: "page-card" },
          h("div", { class: "chart-head" }, h("h2", { text: "Verlauf" }),
            h("span", { class: "legend" }, h("i", { class: "k" }), " Klicks ", h("i", { class: "g" }), " Besuche")),
          empty ? h("p", { class: "muted", text: "Im gewählten Zeitraum gab es noch keine Besuche. Sobald Links geteilt werden, erscheint hier der Verlauf." }) : lineChart(st.daily)),
        h("div", { class: "dash-grid" },
          h("section", { class: "page-card" }, h("h2", { text: "Top-Links" }),
            barList(st.links, function (l) { return h("a", { href: "#/l/" + l.id, text: l.title || l.slug }); }, "clicks", " Klicks")),
          h("section", { class: "page-card" }, h("h2", { text: "Dienste" }),
            barList(st.services, function (x) { return (SVC[x.service] || {}).label || x.service; }, "clicks")),
          h("section", { class: "page-card" }, h("h2", { text: "Quellen und Kanäle" }),
            barList(st.sources || [], function (c) { return c.name; }, "visits", " Besuche")),
          h("section", { class: "page-card" }, h("h2", { text: "Kampagnen (utm_campaign)" }),
            barList(st.campaigns || [], function (c) { return c.name; }, "visits", " Besuche")),
          h("section", { class: "page-card" }, h("h2", { text: "Länder" }),
            barList(st.countries || [], function (c) { return c.country || "Unbekannt"; }, "visits", " Besuche")),
          h("section", { class: "page-card" }, h("h2", { text: "Geräte" }),
            barList(st.devices || [], function (c) { return ({ mobile: "Handy", desktop: "Computer", tablet: "Tablet" })[c.device] || c.device || "Unbekannt"; }, "visits", " Besuche")),
          h("section", { class: "page-card" }, h("h2", { text: "Herkunfts-Websites" }),
            barList(st.referrers || [], function (c) { return c.host; }, "visits", " Besuche")),
          h("section", { class: "page-card" }, h("h2", { text: "Server-Ereignisse (Meta / TikTok)" }),
            barList((st.server_events || []).map(function (e) { return { s: e.status, n: e.n }; }), function (e) { return EVENT_LABEL(e.s); }, "n"),
            h("p", { class: "muted small" }, h("a", { href: "#/w/" + ws.slug + "/tracking", text: "Pixel und Ampel ansehen →" })))),
        ROLE_RANK[ws.my_role] >= ROLE_RANK.editor ? reportCard(ws) : null,
        importedCard(res[2]),
      ], { slug: ws.slug, name: ws.name, role: ws.my_role, section: "stats" });
    });
  }

  // ---------- Nutzerverwaltung (nur Betreiber) ----------
  function viewUsers() {
    if (!ME.user.operator) { location.hash = "#/"; return Promise.resolve(); }
    return Promise.all([api("users"), loadWorkspaces(true)]).then(function (res) {
      var users = res[0], query = "";
      var UKEY = "rlsd.userprefs", USORTS = {
        email: { label: "E-Mail A–Z", fn: function (a, b) { return cmpText(a.email, b.email); } },
        name: { label: "Name A–Z", fn: function (a, b) { return cmpText(a.name || a.email, b.name || b.email); } },
        login: { label: "Zuletzt angemeldet", fn: function (a, b) { if (!a.last_login_at !== !b.last_login_at) return a.last_login_at ? -1 : 1; return cmpDate(b.last_login_at, a.last_login_at); } },
        new: { label: "Neueste zuerst", fn: function (a, b) { return cmpDate(b.created_at, a.created_at); } },
      };
      var up = loadPrefs(UKEY, USORTS, "email");
      var listEl = h("div", { class: "user-list" }), countEl = h("span", { class: "muted small result-count" });
      function draw() {
        listEl.innerHTML = "";
        var items = users.filter(function (u) {
          var hay = [u.email, u.name].concat(u.memberships.map(function (m) { return m.name; })).join(" ").toLowerCase();
          var okF = up.filter === "all" || (up.filter === "off" ? u.disabled : up.filter === "op" ? u.operator : up.filter === "none" ? !u.memberships.length : !u.disabled);
          return okF && (!query || hay.indexOf(query) >= 0);
        }).sort(USORTS[up.sort].fn);
        countEl.textContent = items.length + (items.length === 1 ? " Konto" : " Konten");
        if (!items.length) { listEl.appendChild(h("p", { class: "muted", text: users.length ? "Keine Treffer." : "Noch keine Konten." })); return; }
        items.forEach(function (u) {
          listEl.appendChild(h("div", { class: "user-row" + (u.disabled ? " off" : "") },
            h("span", { class: "ws-dot", text: (u.name || u.email).charAt(0).toUpperCase() }),
            h("div", { class: "user-who" },
              h("b", { text: u.name || u.email }),
              u.name ? h("span", { class: "muted small", text: u.email }) : null),
            h("div", { class: "user-ws" }, u.memberships.length
              ? u.memberships.slice(0, 4).map(function (m) { return h("span", { class: "tag", text: m.name + " · " + (ROLE_LABEL[m.role] || m.role) }); }).concat(u.memberships.length > 4 ? [h("span", { class: "muted small", text: "+" + (u.memberships.length - 4) })] : [])
              : h("span", { class: "muted small", text: "kein Workspace" })),
            h("span", { class: "muted small user-login", text: u.last_login_at ? "zuletzt " + new Date(u.last_login_at).toLocaleDateString("de-DE") : "noch nie angemeldet" }),
            u.operator ? h("span", { class: "pill published", text: "Betreiber" }) : null,
            u.disabled ? h("span", { class: "pill archived", text: "Gesperrt" }) : null,
            h("button", { class: "btn small", type: "button", text: "Bearbeiten", onclick: function () { openUserEditor(u); } })));
        });
      }
      draw();
      return shell(null, [
        h("header", { class: "page-head" },
          h("div", null, h("h1", { text: "Nutzer" }), h("p", { class: "muted", text: users.length + (users.length === 1 ? " Konto" : " Konten") + " in allen Workspaces" })),
          h("div", { class: "head-actions" }, h("button", { class: "btn primary", type: "button", text: "+ Nutzer anlegen", onclick: function () { openUserCreate(); } }))),
        h("div", { class: "hint soft" }, "Betreiber (Superadmins) sehen und verwalten alle Workspaces und Nutzer. Die Rolle vergibst du pro Konto unter „Bearbeiten“. Adressen im Secret OPERATOR_EMAILS sind immer Betreiber (Notzugang)."),
        h("div", { class: "list-tools" },
          selectOf("Filtern", [["all", "Alle Konten"], ["active", "Aktiv"], ["off", "Gesperrt"], ["op", "Betreiber"], ["none", "Ohne Workspace"]], up.filter, function (v) { up.filter = v; savePrefs(UKEY, up); draw(); }),
          h("div", { class: "list-controls" },
            h("input", { class: "search", type: "search", placeholder: "Suchen: Name, E-Mail, Workspace …", oninput: function (e) { query = e.target.value.trim().toLowerCase(); draw(); } }),
            selectOf("Sortieren", Object.keys(USORTS).map(function (k) { return [k, USORTS[k].label]; }), up.sort, function (v) { up.sort = v; savePrefs(UKEY, up); draw(); }))),
        h("div", { class: "result-line" }, countEl),
        listEl,
      ], { section: "users" });
    });
  }

  // Mein Profil: Betreiber öffnen ihr Konto im vollen Editor (inkl. Anmelde-Code ohne E-Mail), alle anderen ändern ihren Namen
  function openProfile() {
    if (ME.user.operator) {
      loadWorkspaces().then(function () { return api("users"); }).then(function (users) {
        var me = users.filter(function (u) { return u.email === ME.user.email; })[0];
        if (me) { openUserEditor(me); return; }
        modalBox("Mein Profil", h("div", { class: "settings" },
          h("p", { text: ME.user.email ? ME.user.email + " hat noch kein Konto in der Nutzerliste." : "Du bist mit dem Betreiber-Passwort angemeldet, daher gibt es kein persönliches Profil." }),
          h("p", { class: "muted small", text: "Lege dein Konto unter „Nutzer“ an (E-Mail eintragen, Betreiber ankreuzen). Danach öffnet „Mein Profil“ direkt dein Konto." }),
          h("div", { class: "modal-actions" }, h("a", { class: "btn primary", href: "#/users", text: "Zu den Nutzern", onclick: function () { closeTop(); } }))));
      }).catch(onError);
      return;
    }
    var name = h("input", { value: ME.user.name || "", maxlength: 120, placeholder: "Anzeigename" });
    var save = h("button", { class: "btn primary", type: "button", text: "Speichern" });
    var m = modalBox("Mein Profil", h("div", { class: "settings" },
      h("label", { text: "E-Mail (Anmelde-Adresse)" }), h("input", { value: ME.user.email || "", disabled: true }),
      h("p", { class: "hint-text", text: "Die Adresse ändert dein Betreiber auf Anfrage." }),
      h("label", { text: "Anzeigename" }), name,
      h("div", { class: "modal-actions" }, save)));
    save.addEventListener("click", function () {
      save.disabled = true;
      api("profile", { method: "PUT", body: { name: name.value } })
        .then(function () { ME.user.name = name.value.trim() || null; m.close(); toast("Gespeichert"); route(); })
        .catch(onError).then(function () { save.disabled = false; });
    });
  }

  function openUserCreate() {
    var wss = workspacesCache || [];
    var email = h("input", { type: "email", required: true, placeholder: "name@email.de", autocomplete: "off" });
    var name = h("input", { placeholder: "Anzeigename (optional)", maxlength: 120 });
    var ws = h("select", null, [h("option", { value: "", text: "Kein Workspace (später zuordnen)" })].concat(wss.map(function (w) { return h("option", { value: w.slug, text: w.name }); })));
    var role = h("select", null, Object.keys(ROLE_LABEL).map(function (r) { return h("option", { value: r, text: ROLE_LABEL[r], selected: r === "editor" }); }));
    var invite = h("input", { type: "checkbox", checked: true });
    var isOp = h("input", { type: "checkbox" });
    var err = h("p", { class: "form-error" });
    var go = h("button", { class: "btn primary", type: "submit", text: "Konto anlegen" });
    var m = modalBox("Nutzer anlegen", h("form", { onsubmit: function (e) {
      e.preventDefault(); go.disabled = true; err.textContent = "";
      api("users", { method: "POST", body: { email: email.value, name: name.value, workspace: ws.value, role: role.value, invite: invite.checked, is_operator: isOp.checked } })
        .then(function (r) { m.close(); toast(r.mailed ? "Konto angelegt – Anmelde-Code gesendet" : "Konto angelegt"); route(); })
        .catch(function (e2) { err.textContent = e2.message || "Fehler"; }).then(function () { go.disabled = false; });
    } },
      h("label", { text: "E-Mail" }), email, h("label", { text: "Anzeigename" }), name,
      h("label", { text: "Workspace und Rolle" }), h("div", { class: "team-add-row" }, ws, role),
      h("label", { class: "check" }, isOp, h("span", { text: "Betreiber (Superadmin): sieht und verwaltet alles" })),
      h("label", { class: "check" }, invite, h("span", { text: "Anmelde-Code jetzt per Mail senden" })),
      err, h("div", { class: "modal-actions" }, h("button", { class: "btn", type: "button", text: "Abbrechen", onclick: function () { m.close(); } }), go)));
    email.focus();
  }

  function openUserEditor(u) {
    var name = h("input", { value: u.name || "", maxlength: 120, placeholder: "Anzeigename" });
    var email = h("input", { type: "email", value: u.email, autocomplete: "off", disabled: !!u.env_operator });
    var off = h("input", { type: "checkbox", checked: !!u.disabled });
    var op = h("input", { type: "checkbox", checked: !!u.operator, disabled: !!u.env_operator });
    var err = h("p", { class: "form-error" });
    var codeOut = h("span", { class: "code-out" });
    var memberBox = h("div", { class: "team-list" });
    var wss = workspacesCache || [];
    function drawMembers() {
      memberBox.innerHTML = "";
      u.memberships.forEach(function (mb) {
        var sel = h("select", { onchange: function () {
          api("workspaces/" + mb.slug + "/members/" + u.id, { method: "PUT", body: { role: sel.value } })
            .then(function () { mb.role = sel.value; toast("Rolle geändert"); }).catch(function (e) { onError(e); sel.value = mb.role; });
        } }, Object.keys(ROLE_LABEL).map(function (r) { return h("option", { value: r, text: ROLE_LABEL[r], selected: r === mb.role }); }));
        memberBox.appendChild(h("div", { class: "team-row" },
          h("div", { class: "team-who" }, h("b", { text: mb.name }), h("span", { class: "muted small", text: "/" + mb.slug })), sel,
          h("button", { class: "linklike danger", type: "button", text: "Entfernen", onclick: function () {
            if (!window.confirm(u.email + " aus „" + mb.name + "“ entfernen?")) return;
            api("workspaces/" + mb.slug + "/members/" + u.id, { method: "DELETE" })
              .then(function () { u.memberships = u.memberships.filter(function (x) { return x !== mb; }); drawMembers(); toast("Entfernt"); }).catch(onError);
          } })));
      });
      if (!u.memberships.length) memberBox.appendChild(h("p", { class: "muted small", text: "In keinem Workspace." }));
    }
    drawMembers();
    var free = wss.filter(function (w) { return !u.memberships.some(function (x) { return x.slug === w.slug; }); });
    var addWs = h("select", null, free.map(function (w) { return h("option", { value: w.slug, text: w.name }); }));
    var addRole = h("select", null, Object.keys(ROLE_LABEL).map(function (r) { return h("option", { value: r, text: ROLE_LABEL[r], selected: r === "editor" }); }));
    var save = h("button", { class: "btn primary", type: "button", text: "Speichern" });
    var m = modalBox("Konto bearbeiten", h("div", { class: "settings" },
      h("label", { text: "Anzeigename" }), name,
      h("label", { text: "E-Mail (Anmelde-Adresse)" }), email,
      h("p", { class: "hint-text", text: u.env_operator ? "Betreiber-Adresse – wird in den Secrets verwaltet." : "Bei einer Änderung geht der Anmelde-Code künftig an die neue Adresse. Laufende Anmeldungen bleiben bestehen." }),
      h("label", { class: "check" }, op, h("span", { text: "Betreiber (Superadmin): sieht und verwaltet alle Workspaces und Nutzer" })),
      u.env_operator ? h("p", { class: "hint-text", text: "Diese Adresse steht im Secret OPERATOR_EMAILS und bleibt immer Betreiber." }) : null,
      h("label", { class: "check" }, off, h("span", { text: "Konto sperren (Zugriff endet sofort)" })),
      h("h3", { class: "sub-head", text: "Workspaces" }), memberBox,
      free.length ? h("div", { class: "team-add-row" }, addWs, addRole, h("button", { class: "btn", type: "button", text: "Hinzufügen", onclick: function () {
        api("workspaces/" + addWs.value + "/members", { method: "POST", body: { email: u.email, role: addRole.value } })
          .then(function () { toast("Hinzugefügt"); m.close(); route(); }).catch(onError);
      } })) : null,
      h("div", { class: "code-box" },
        h("button", { class: "btn small", type: "button", text: "Anmelde-Code anzeigen", onclick: function (e) {
          var b = e.currentTarget; b.disabled = true;
          api("users/" + u.id + "/code", { method: "POST" }).then(function (r) {
            codeOut.innerHTML = ""; codeOut.appendChild(h("b", { class: "code-show", text: r.code }));
            codeOut.appendChild(h("span", { class: "muted small", text: " gilt 1 Stunde – Anmeldung unter /admin mit " + u.email }));
          }).catch(onError).then(function () { b.disabled = false; });
        } }), codeOut),
      err,
      h("div", { class: "modal-actions spread" },
        h("button", { class: "linklike danger", type: "button", text: "Konto löschen", onclick: function () {
          if (!window.confirm(u.email + " endgültig löschen? Das Konto verschwindet aus allen Workspaces und lässt sich nicht wiederherstellen.")) return;
          api("users/" + u.id, { method: "DELETE" }).then(function () { m.close(); toast("Konto gelöscht"); route(); }).catch(function (e) { err.textContent = e.message; });
        } }),
        save)));
    save.addEventListener("click", function () {
      err.textContent = ""; save.disabled = true;
      var body = { name: name.value, disabled: off.checked };
      if (!u.env_operator && op.checked !== !!u.operator) body.is_operator = op.checked;
      if (!u.env_operator && email.value.trim().toLowerCase() !== u.email) body.email = email.value;
      api("users/" + u.id, { method: "PUT", body: body })
        .then(function () { m.close(); toast("Gespeichert"); route(); })
        .catch(function (e) { err.textContent = e.message || "Speichern fehlgeschlagen."; })
        .then(function () { save.disabled = false; });
    });
  }

  // Eigene Seiten im Workspace: /settings, /team, /channels, /export, /import
  var WS_PAGES = { settings: openSettings, team: openTeam, channels: openChannels, tracking: openTracking, domains: openDomains, export: openExport, import: openImport, fans: openFans, ads: openAds };
  // Werbung (nur Superadmin): Oberfläche liegt in ads.js
  function openAds(ws) {
    var body = h("div", null, h("p", { class: "muted", text: "Lade …" }));
    modalBox("Werbung – " + ws.name, body);
    if (!ME.user.operator || !window.rlsdAds) { location.hash = "#/w/" + ws.slug; return; }
    window.rlsdAds(body, ws, { h: h, api: api, toast: toast, onError: onError, services: SVC });
  }
  function viewWsPage(slug, section) {
    return api("workspaces/" + encodeURIComponent(slug)).then(function (ws) {
      var rank = ROLE_RANK[ws.my_role] || 0;
      var need = section === "export" || section === "import" ? ROLE_RANK.editor : ROLE_RANK.admin;
      if (rank < need) { location.hash = "#/w/" + encodeURIComponent(slug); return; }
      var host = h("div", { class: "page-host" });
      return shell(slug, host, { slug: ws.slug, name: ws.name, role: ws.my_role, section: section }).then(function () {
        pageHost = host; pageSlug = ws.slug;
        try { WS_PAGES[section](ws); } finally { pageHost = null; }
      });
    });
  }

  // Ganze Workspaces aus einem anderen Dienst anlegen
  function viewMove() {
    if (!canAddWorkspace()) { location.hash = "#/"; return Promise.resolve(); }
    return loadWorkspaces(true).then(function (list) {
      var account = !ME.user.operator && freeAccounts().length > 1 ? h("select", { "aria-label": "Label-Konto" }, freeAccounts().map(function (a) { return h("option", { value: a.id, text: a.name }); })) : null;
      return shell(null, [
        h("header", { class: "page-head" }, h("h1", { text: "Dienst wechseln" })),
        h("section", { class: "page-card" }, account, RLSDImport.newView({
          h: h, api: api, toast: toast, slugify: slugify, SVC: SVC, workspaces: list.slice(),
          accountId: function () { return account ? account.value : undefined; },
          done: function () { workspacesCache = null; api("me").then(function (me) { ME.accounts = me.accounts; }); },
        })),
      ], { section: "move" });
    });
  }

  // ---------- Router ----------
  function route() {
    window.onbeforeunload = null;
    document.querySelectorAll(".overlay").forEach(function (o) { o.remove(); });
    var hash = location.hash.replace(/^#\/?/, "");
    var p = hash.split("/").filter(Boolean);
    var job;
    if (p[0] === "w" && p[1] && p[2] === "new") job = (p[3] || pendingSource) ? viewEditor(null, decodeURIComponent(p[1]), p[3]) : viewNewType(decodeURIComponent(p[1]));
    else if (p[0] === "users") job = viewUsers();
    else if (p[0] === "umzug") job = viewMove();
    else if (p[0] === "accounts") job = viewAccounts();
    else if (p[0] === "w" && p[1] && p[2] === "stats") job = viewStats(decodeURIComponent(p[1]), parseInt(p[3], 10));
    else if (p[0] === "w" && p[1] && WS_PAGES[p[2]]) job = viewWsPage(decodeURIComponent(p[1]), p[2]);
    else if (p[0] === "w" && p[1]) job = viewWorkspace(decodeURIComponent(p[1]));
    else if (p[0] === "l" && p[1]) job = viewEditor(p[1]);
    else job = viewHome();
    job.then(function () { window.scrollTo(0, 0); }).catch(function (err) {
      onError(err);
      if (!err.silent && hash) location.hash = "#/";
    });
  }

  function boot() {
    api("me").then(function (me) {
      ME = me;
      me.services.forEach(function (s) { SVC[s.key] = s; });
      window.onhashchange = route;
      route();
    }).catch(onError);
  }

  boot();
})();
