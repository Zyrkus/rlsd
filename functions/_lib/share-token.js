// Kurz gültiger Schlüssel für die Teilen-Seite am Handy (QR-Code im Teilen-Fenster).
// Er gilt nur für einen Link und nur zum Ansehen der Teilen-Bilder, eine Anmeldung entsteht dadurch nicht.
export const SHARE_MINUTES = 30;
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const secret = (env) => env.ADMIN_SESSION_SECRET || (env.ADMIN_PASSWORD ? `${env.ADMIN_PASSWORD}::share` : "");

async function sign(env, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode("share:" + data))).slice(0, 32);
}

export async function shareToken(env, linkId, now = Date.now()) {
  if (!secret(env)) return "";
  const data = `${linkId}.${(now + SHARE_MINUTES * 60e3).toString(36)}`;
  return `${data}.${await sign(env, data)}`;
}

// Gibt die Link-Kennung zurück oder null (falsch oder abgelaufen)
export async function readShareToken(env, token, now = Date.now()) {
  const [id, exp, sig, extra] = String(token || "").split(".");
  if (!secret(env) || !id || !exp || !sig || extra !== undefined) return null;
  if (sig !== (await sign(env, `${id}.${exp}`))) return null;
  return parseInt(exp, 36) > now ? id : null;
}
