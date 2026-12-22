// Liefert die Admin-Oberfläche aus. Die Daten lädt sie über /api/admin (mit Login-Prüfung).
// Version der Oberfläche: ändert sich mit jeder Änderung an admin.js/admin.css, damit Browser nie eine alte Datei zeigen
const V = "20261222v24";

export async function onRequestGet({ env, request }) {
  if (new URL(request.url).pathname === "/admin/manifest.webmanifest") return manifest(env);
  const brand = (env.BRAND_NAME || "Links").replace(/[<>&"]/g, "");
  return new Response(
    `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a0a0a">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="${brand}">
<link rel="manifest" href="/admin/manifest.webmanifest">
<link rel="apple-touch-icon" href="/assets/app-icon-180.png?v=2">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/app-icon-192.png?v=2">
<meta name="robots" content="noindex,nofollow">
<title>Admin – ${brand}</title>
<link rel="stylesheet" href="/assets/admin.css?v=${V}">
</head>
<body>
<div id="app" data-brand="${brand}"><div class="boot">Lädt …</div></div>
<div id="toasts" aria-live="polite"></div>
<script src="/assets/qrcode.js" defer></script>
<script src="/assets/ads.js?v=${V}" defer></script>
<script src="/assets/ads-video.js?v=${V}" defer></script>
<script src="/assets/share.js?v=${V}" defer></script>
<script src="/assets/import.js?v=${V}" defer></script>
<script src="/assets/admin.js?v=${V}" defer></script>
</body>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
      },
    }
  );
}

// Web-App-Manifest: „Zum Home-Bildschirm“ öffnet das Backend wie eine App, ohne App Store.
function manifest(env) {
  const brand = env.BRAND_NAME || "Links";
  const body = {
    name: brand,
    short_name: brand,
    description: "Smartlinks erstellen und auswerten",
    start_url: "/admin",
    scope: "/admin",
    display: "standalone",
    background_color: "#fafafa",
    theme_color: "#0a0a0a",
    lang: "de",
    icons: [
      { src: "/assets/app-icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { src: "/assets/app-icon-512.png?v=2", sizes: "512x512", type: "image/png" },
      { src: "/assets/app-icon-512-maskable.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
