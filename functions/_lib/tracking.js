// Hilfsfunktionen für Tracking: Cookies, Gerätetyp, Meta Conversions API.

export function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function hasConsent(request) {
  return getCookie(request, "sl_consent") === "1";
}

export function deviceType(request) {
  const ua = request.headers.get("User-Agent") || "";
  if (/bot|crawl|spider|facebookexternalhit|preview/i.test(ua)) return "bot";
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone/i.test(ua)) return "mobile";
  return "desktop";
}

export function referrerHost(request) {
  try {
    return new URL(request.headers.get("Referer") || "").hostname || null;
  } catch {
    return null;
  }
}

// fbc-Wert: aus dem _fbc-Cookie oder aus dem fbclid der Anzeige gebildet.
function fbcValue(request, url) {
  const cookie = getCookie(request, "_fbc");
  if (cookie) return cookie;
  const fbclid = url.searchParams.get("fbclid");
  return fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined;
}

// Sendet ein Ereignis an die Meta Conversions API. Nur aufrufen, wenn Einwilligung vorliegt.
// IP und User-Agent werden nur hier weitergegeben und nicht gespeichert.
export async function sendCapiEvent(env, request, url, { eventName, eventId, customData = {} }) {
  if (!env.META_PIXEL_ID || !env.META_CAPI_TOKEN) return "disabled";
  const body = {
    data: [
      {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: "website",
        event_source_url: url.toString(),
        user_data: {
          client_ip_address: request.headers.get("CF-Connecting-IP") || undefined,
          client_user_agent: request.headers.get("User-Agent") || undefined,
          fbc: fbcValue(request, url),
          fbp: getCookie(request, "_fbp") || undefined,
          country: request.cf?.country ? [await sha256(request.cf.country.toLowerCase())] : undefined,
        },
        custom_data: customData,
      },
    ],
  };
  if (env.META_TEST_EVENT_CODE) body.test_event_code = env.META_TEST_EVENT_CODE;
  const version = env.META_API_VERSION || "v21.0";
  const res = await fetch(
    `https://graph.facebook.com/${version}/${env.META_PIXEL_ID}/events?access_token=${encodeURIComponent(env.META_CAPI_TOKEN)}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  );
  return res.ok ? "sent" : `error_${res.status}`;
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
