// Anmeldung für den Admin-Bereich mit signiertem Session-Cookie (HMAC-SHA256).
// Zwei Wege: Betreiber-Passwort (Secret ADMIN_PASSWORD, Notzugang) oder E-Mail-Code für Nutzerkonten
// (siehe users.js). Das Cookie trägt nur Kennung und Ablauf – Rollen werden bei jeder Anfrage frisch geprüft.

const COOKIE = "sl_admin";
const SESSION_HOURS = 24 * 30; // 30 Tage: Backend läuft auch als App auf dem Handy
const enc = new TextEncoder();

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function secret(env) {
  if (env.ADMIN_SESSION_SECRET) return env.ADMIN_SESSION_SECRET;
  if (!env.ADMIN_PASSWORD) throw new Error("ADMIN_SESSION_SECRET oder ADMIN_PASSWORD ist nicht gesetzt.");
  return `${env.ADMIN_PASSWORD}::session`;
}

async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

function equalBytes(a, b) {
  const x = new Uint8Array(a), y = new Uint8Array(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function checkPassword(env, password) {
  if (typeof password !== "string" || !env.ADMIN_PASSWORD) return false;
  // Vergleich über HMAC, damit die Laufzeit nichts über das Passwort verrät.
  const [a, b] = await Promise.all([hmac("pw-check", password), hmac("pw-check", env.ADMIN_PASSWORD)]);
  return equalBytes(a, b);
}

// Pseudonymer Schlüssel je Anschluss für die Sperre nach Fehlversuchen
export async function loginKey(env, request) {
  return b64url(await hmac(secret(env), "login:" + (request.headers.get("CF-Connecting-IP") || "?")));
}

// claims: { op: true } für den Passwort-Zugang, { uid, email } für Nutzerkonten
export async function sessionCookie(env, claims = { op: true }) {
  const payload = b64url(enc.encode(JSON.stringify({ ...claims, exp: Date.now() + SESSION_HOURS * 3600e3 })));
  const sig = b64url(await hmac(secret(env), payload));
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

// Gibt die Session-Daten zurück (nur Signatur und Ablauf geprüft) oder null.
export async function readSession(env, request) {
  const cookie = (request.headers.get("Cookie") || "").split(";").map((s) => s.trim()).find((s) => s.startsWith(COOKIE + "="));
  if (!cookie) return null;
  const [payload, sig] = cookie.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig) return null;
  try {
    const expected = await hmac(secret(env), payload);
    if (!equalBytes(expected, fromB64url(sig))) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!(typeof data.exp === "number" && data.exp > Date.now())) return null;
    // Alte Cookies (nur Ablaufzeit) stammen vom Passwort-Zugang
    return data.uid ? { uid: data.uid, email: data.email || null, op: false } : { op: true, email: data.email || null };
  } catch {
    return null;
  }
}

export async function isLoggedIn(env, request) {
  return !!(await readSession(env, request));
}

// Schutz gegen Cross-Site-Requests: schreibende Anfragen nur von der eigenen Seite.
export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin;
}
