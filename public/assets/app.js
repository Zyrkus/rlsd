// Consent-Banner, Meta Pixel (nur nach Zustimmung) und Klick-Ereignisse.
(function () {
  var body = document.body;
  var pixelId = body.getAttribute("data-pixel");
  var banner = document.getElementById("consent");

  function getConsent() {
    var m = document.cookie.match(/(?:^|; )sl_consent=([01])/);
    return m ? m[1] : null;
  }
  function setConsent(v) {
    var maxAge = 60 * 60 * 24 * 180; // 6 Monate
    document.cookie = "sl_consent=" + v + "; Max-Age=" + maxAge + "; Path=/; SameSite=Lax; Secure";
  }
  function uuid() {
    return (crypto.randomUUID && crypto.randomUUID()) ||
      String(Date.now()) + "-" + Math.random().toString(16).slice(2);
  }

  function loadPixel() {
    if (!pixelId || window.fbq) return;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
    n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
    document,'script','https://connect.facebook.net/en_US/fbevents.js');
    window.fbq("init", pixelId);
    window.fbq("track", "PageView");
    window.fbq("track", "ViewContent", { content_ids: [body.getAttribute("data-link")] });
  }

  function showBanner() { if (pixelId) banner.hidden = false; }
  function hideBanner() { banner.hidden = true; }

  // Ohne Pixel-ID braucht es kein Banner: es wird dann nichts an Dritte gesendet.
  var consent = getConsent();
  if (consent === "1") loadPixel();
  else if (consent === null) showBanner();

  document.getElementById("consent-accept").addEventListener("click", function () {
    setConsent("1"); hideBanner(); loadPixel();
  });
  document.getElementById("consent-deny").addEventListener("click", function () {
    setConsent("0"); hideBanner();
  });
  document.getElementById("consent-reopen").addEventListener("click", function () {
    banner.hidden = false;
  });

  // Pre-Release-Countdown
  var cd = document.querySelector(".countdown");
  if (cd) {
    var target = new Date(cd.getAttribute("data-release")).getTime();
    var tick = function () {
      var diff = Math.max(0, target - Date.now());
      var parts = { d: Math.floor(diff / 864e5), h: Math.floor(diff / 36e5) % 24, m: Math.floor(diff / 6e4) % 60, s: Math.floor(diff / 1e3) % 60 };
      Object.keys(parts).forEach(function (k) {
        var el = cd.querySelector('[data-k="' + k + '"]');
        if (el) el.textContent = String(parts[k]).padStart(2, "0");
      });
      if (diff === 0) { clearInterval(timer); setTimeout(function () { location.reload(); }, 1500); }
    };
    var timer = setInterval(tick, 1000); tick();
  }

  // Klick: gleiche event_id an Browser-Pixel und Server (Deduplizierung bei Meta).
  document.querySelectorAll("a.svc, a.show-btn, .socials a").forEach(function (a) {
    a.addEventListener("click", function () {
      var eid = uuid();
      var url = new URL(a.href, location.href);
      url.searchParams.set("eid", eid);
      a.href = url.toString();
      if (getConsent() === "1" && window.fbq) {
        var service = a.getAttribute("data-service") || (a.classList.contains("show-btn") ? "show" : "social");
        window.fbq("trackCustom", service === "spotify" ? "SpotifyClick" : "ServiceClick",
          { service: service }, { eventID: eid });
      }
    });
  });
})();
