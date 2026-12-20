// Cover über die eigene Domain ausliefern: Besucher laden keine Bilder direkt von Spotify, Apple & Co.
// So geht beim Seitenaufruf keine IP-Adresse an Musikdienste. Adressen sind signiert, damit /img kein offener Proxy ist.
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const toB64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

const secret = (env) => env.ADMIN_SESSION_SECRET || (env.ADMIN_PASSWORD ? `${env.ADMIN_PASSWORD}::img` : "");

async function sign(env, url) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode("img:" + url))).slice(0, 22);
}

// Liefert /img/<sig>/<url> für https-Bilder, sonst die Adresse unverändert (z. B. leer).
export async function proxied(env, url) {
  if (!url || !/^https:\/\//i.test(url) || !secret(env)) return url || "";
  return `/img/${await sign(env, url)}/${toB64url(url)}`;
}

export async function handleImage(env, sig, encoded) {
  let url;
  try {
    url = fromB64url(encoded || "");
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (!/^https:\/\//i.test(url) || !secret(env) || sig !== (await sign(env, url))) return new Response("Not found", { status: 404 });
  const upstream = await fetch(url, { headers: { Accept: "image/*" }, cf: { cacheEverything: true, cacheTtl: 2592000 } }).catch(() => null);
  const type = upstream?.headers.get("Content-Type") || "";
  const size = Number(upstream?.headers.get("Content-Length") || 0);
  if (!upstream || !upstream.ok || !/^image\/(jpeg|png|webp|gif|avif)/i.test(type) || size > 8_000_000) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=2592000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-site",
    },
  });
}
