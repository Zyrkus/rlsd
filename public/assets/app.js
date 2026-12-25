// Consent-Banner, Werbe-Pixel (Meta, TikTok – nur nach Zustimmung) und Klick-Ereignisse.
(function () {
  var body = document.body;
  var pixelId = body.getAttribute("data-pixel");
  var ttId = body.getAttribute("data-tt");
  var clickEvent = body.getAttribute("data-click-event") || "lead";
  var linkId = body.getAttribute("data-link");
  var banner = document.getElementById("consent");
  var hasPixel = !!(pixelId || ttId);

  function getCookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function getConsent() {
    var v = getCookie("sl_consent");
    return v === "1" || v === "0" ? v : null;
  }
  function setCookie(name, v, maxAge) {
    document.cookie = name + "=" + v + "; Max-Age=" + maxAge + "; Path=/; SameSite=Lax; Secure";
  }
  function setConsent(v) {
    setCookie("sl_consent", v, 60 * 60 * 24 * 180); // 6 Monate
    if (v === "0") ["sl_vid", "_fbp", "_fbc", "_ttp", "ttclid"].forEach(function (n) { setCookie(n, "", 0); });
  }
  function uuid() {
    return (crypto.randomUUID && crypto.randomUUID()) ||
      String(Date.now()) + "-" + Math.random().toString(16).slice(2);
  }
  // Pseudonyme Browser-Kennung (nur nach Zustimmung): verbessert die Zuordnung bei Meta/TikTok, wird dort nur gehasht übergeben
  function ensureVid() {
    if (!getCookie("sl_vid")) setCookie("sl_vid", uuid(), 60 * 60 * 24 * 180);
  }

  var loaded = false;
  function loadPixels() {
    if (loaded || !hasPixel) return;
    loaded = true;
    ensureVid();
    var eid = uuid();
    if (pixelId && !window.fbq) {
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
      n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
      document,'script','https://connect.facebook.net/en_US/fbevents.js');
      var vid = getCookie("sl_vid");
      window.fbq("init", pixelId, vid ? { external_id: vid } : {});
      window.fbq("track", "PageView");
      window.fbq("track", "ViewContent", { content_ids: [linkId], content_type: "product" }, { eventID: eid });
    }
    if (ttId && !window.ttq) {
      !function (w, d, t) {
        w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || [];
        ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];
        ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; };
        for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
        ttq.load = function (e, n) {
          var r = "https://analytics.tiktok.com/i18n/pixel/events.js";
          ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date(); ttq._o = ttq._o || {}; ttq._o[e] = n || {};
          var s = d.createElement("script"); s.type = "text/javascript"; s.async = !0; s.src = r + "?sdkid=" + e + "&lib=" + t;
          var f = d.getElementsByTagName("script")[0]; f.parentNode.insertBefore(s, f);
        };
        ttq.load(ttId); ttq.page();
      }(window, document, "ttq");
      window.ttq.track("ViewContent", { content_id: linkId, content_type: "product" }, { event_id: eid });
    }
    // Dasselbe Ereignis zusätzlich vom Server (Conversions API / Events API), gleiche ID = wird nur einmal gezählt
    try {
      var u = "/go/view/" + linkId + "?eid=" + encodeURIComponent(eid) + (location.search ? "&" + location.search.slice(1) : "");
      if (navigator.sendBeacon) navigator.sendBeacon(u); else fetch(u, { method: "POST", keepalive: true, credentials: "same-origin" });
    } catch (e) { /* egal */ }
  }

  function showBanner() { if (hasPixel) banner.hidden = false; }
  function hideBanner() { banner.hidden = true; }

  // Ohne Pixel braucht es kein Banner: es wird dann nichts an Dritte gesendet.
  var consent = getConsent();
  if (consent === "1") loadPixels();
  else if (consent === null) showBanner();

  document.getElementById("consent-accept").addEventListener("click", function () {
    setConsent("1"); hideBanner(); loadPixels();
  });
  document.getElementById("consent-deny").addEventListener("click", function () {
    var wasAccepted = getConsent() === "1" || loaded;
    setConsent("0"); hideBanner();
    // Widerruf: bereits geladene Pixel lassen sich nicht entladen, daher Seite ohne sie neu laden
    if (wasAccepted) location.reload();
  });
  document.getElementById("consent-reopen").addEventListener("click", function () {
    banner.hidden = false;
  });

  // Pre-Release-Countdown
  var cd = document.querySelector(".countdown");
  if (cd) {
    var target = new Date(cd.getAttribute("data-release")).getTime();
    var timer = null;
    // Nur neu laden, wenn die Uhr auf dieser Seite abgelaufen ist (sonst lädt sie sich endlos neu)
    var running = target > Date.now();
    var tick = function () {
      var diff = Math.max(0, target - Date.now());
      var parts = { d: Math.floor(diff / 864e5), h: Math.floor(diff / 36e5) % 24, m: Math.floor(diff / 6e4) % 60, s: Math.floor(diff / 1e3) % 60 };
      Object.keys(parts).forEach(function (k) {
        var el = cd.querySelector('[data-k="' + k + '"]');
        if (el) el.textContent = String(parts[k]).padStart(2, "0");
      });
      if (diff === 0 && running) { running = false; clearInterval(timer); setTimeout(function () { location.reload(); }, 1500); }
    };
    timer = setInterval(tick, 1000); tick();
  }

  // Klick: gleiche event_id an Browser-Pixel und Server (Deduplizierung bei Meta und TikTok).
  document.querySelectorAll("a.svc, a.show-btn, .socials a, .block-release a, .block-img a, .block-video a").forEach(function (a) {
    a.addEventListener("click", function () {
      var eid = uuid();
      var url = new URL(a.href, location.href);
      if (url.host !== location.host) return; // externe Links (ohne Weiterleitung über /go) nicht verändern
      url.searchParams.set("eid", eid);
      a.href = url.toString();
      if (getConsent() !== "1") return;
      var service = a.getAttribute("data-service") || (a.classList.contains("show-btn") ? "show" : "social");
      if (window.fbq) {
        var custom = clickEvent === "custom" || (clickEvent === "spotify_lead" && service !== "spotify");
        var name = clickEvent === "custom" ? (service === "spotify" ? "SpotifyClick" : "ServiceClick") : custom ? "ServiceClick" : "Lead";
        var data = { service: service, content_name: service, content_category: "music_service", content_ids: [linkId], link_id: linkId };
        if (custom) window.fbq("trackCustom", name, data, { eventID: eid });
        else window.fbq("track", name, data, { eventID: eid });
      }
      if (window.ttq) window.ttq.track("ClickButton", { content_id: linkId, content_name: service, content_type: "product" }, { event_id: eid });
    });
  });

  // Video-Block: Einbettung erst nach dem Tippen, der Klick wird vorher gezählt
  document.querySelectorAll(".block-video").forEach(function (box) {
    var a = box.querySelector("a.video-play");
    a.addEventListener("click", function (e) {
      var embed = box.getAttribute("data-embed");
      if (!/^https:\/\/(www\.youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/|open\.spotify\.com\/embed\/|w\.soundcloud\.com\/player\/|embed\.music\.apple\.com\/|widget\.deezer\.com\/widget\/)/.test(embed || "")) return;
      e.preventDefault();
      try { fetch(a.href, { keepalive: true, redirect: "manual", credentials: "same-origin" }); } catch (x) { /* egal */ }
      var f = document.createElement("iframe");
      f.src = embed; f.title = "Video"; f.loading = "lazy"; f.referrerPolicy = "strict-origin-when-cross-origin";
      f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true;
      f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-forms");
      var ht = parseInt(box.getAttribute("data-h"), 10) || 0;
      if (ht) { f.style.aspectRatio = "auto"; f.style.height = ht + "px"; }
      box.innerHTML = ""; box.appendChild(f);
    });
  });

  // E-Mail-Liste: Anmeldung ohne Seitenwechsel, ohne JavaScript funktioniert das Formular trotzdem
  document.querySelectorAll("form[data-signup]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = f.querySelector(".signup-btn"), msg = f.querySelector(".signup-msg");
      btn.disabled = true;
      fetch(f.action, { method: "POST", headers: { Accept: "application/json" }, body: new FormData(f), credentials: "same-origin" })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: "Das hat nicht geklappt." }; }); })
        .then(function (d) {
          msg.hidden = false; msg.textContent = d.message || ""; msg.className = "signup-msg" + (d.ok ? "" : " bad");
          if (d.ok) { f.querySelectorAll("input,button").forEach(function (x) { x.disabled = true; }); } else { btn.disabled = false; }
        })
        .catch(function () { msg.hidden = false; msg.className = "signup-msg bad"; msg.textContent = "Keine Verbindung. Bitte später noch einmal versuchen."; btn.disabled = false; });
    });
  });
})();
