// Fan-Mailliste: Anmeldung über den Block „email_signup“ mit Double-Opt-in.
//   POST /go/signup/{linkId}/{blockId}   Anmeldung (Formular oder fetch, JSON-Antwort bei Accept: application/json)
//   GET|POST /go/confirm/{token}         Bestätigung (GET zeigt nur eine Seite mit Knopf, damit Mail-Scanner nichts bestätigen)
//   GET|POST /go/unsub/{token}           Abmeldung
import { select, insert, update } from "./supabase.js";
import { sendMail, mailConfigured } from "./mail.js";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[0-9a-f]{32}$/;
const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[a-z]{2,24}$/i;

export const normalizeEmail = (v) => String(v || "").trim().toLowerCase().slice(0, 254);
export const validFanEmail = (v) => EMAIL.test(v) && !v.includes("..");

// Wortlaut der Einwilligung: wird serverseitig gebildet und mit der Eintragung gespeichert
export function consentText(senderName) {
  return `Ich möchte per E-Mail über neue Veröffentlichungen und Neuigkeiten von ${senderName} informiert werden. Ich kann mich jederzeit abmelden.`;
}

function page(brand, title, msg, form) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/assets/styles.css"></head>
<body><div class="backdrop" aria-hidden="true"></div><main class="card"><h1>${esc(title)}</h1><p class="artist">${esc(msg)}</p>${form || ""}</main>
<footer><span class="powered">Powered by <b>${esc(brand)}</b></span></footer></body></html>`;
}
const htmlRes = (body, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const jsonRes = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export async function handleSignup(context, linkId, blockId) {
  const { request, env } = context;
  const brand = env.BRAND_NAME || "Links";
  const wantsJson = (request.headers.get("Accept") || "").includes("application/json");
  const reply = (ok, message, status = ok ? 200 : 400) =>
    wantsJson ? jsonRes({ ok, message }, status) : htmlRes(page(brand, ok ? "Danke!" : "Das hat nicht geklappt", message), status);
  if (!UUID.test(linkId || "") || !UUID.test(blockId || "")) return reply(false, "Ungültiger Link.", 404);

  let form = {};
  const ctype = request.headers.get("Content-Type") || "";
  try {
    if (ctype.includes("application/json")) form = await request.json();
    else form = Object.fromEntries((await request.formData()).entries());
  } catch { return reply(false, "Ungültige Anfrage."); }
  // Honeypot: Bots füllen das versteckte Feld aus und bekommen trotzdem „Danke“
  if (form.website) return reply(true, "Danke!");
  const email = normalizeEmail(form.email);
  if (!validFanEmail(email)) return reply(false, "Bitte eine gültige E-Mail-Adresse eingeben.");
  if (!(form.consent === true || form.consent === "on" || form.consent === "1" || form.consent === "true")) return reply(false, "Bitte stimme dem Erhalt der E-Mails zu (Häkchen setzen).");

  // Ohne Mail-Dienst gibt es keine Bestätigung: dann gar nicht erst eintragen (der Eintrag würde nach 14 Tagen verfallen)
  if (!mailConfigured(env)) return reply(false, "Die Anmeldung ist gerade nicht möglich. Bitte später noch einmal versuchen.", 503);

  const [b] = await select(env, "link_blocks", `select=id,kind,visible,link_id,links!inner(id,slug,status,workspace_id,workspaces!inner(id,slug,name,legal_name,imprint))&id=eq.${blockId}&link_id=eq.${linkId}&limit=1`).catch(() => []);
  if (!b || b.kind !== "email_signup" || b.visible === false || b.links.status !== "published") return reply(false, "Diese Anmeldung ist nicht verfügbar.", 404);
  const ws = b.links.workspaces;

  // Bremse gegen Massen-Eintragungen (je Workspace und Stunde)
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const recent = await select(env, "fans", `select=id&workspace_id=eq.${ws.id}&created_at=gte.${encodeURIComponent(hourAgo)}&limit=301`).catch(() => []);
  if (recent.length > 300) return reply(false, "Gerade sind sehr viele Anmeldungen eingegangen. Bitte später noch einmal versuchen.", 429);

  const sender = ws.legal_name || (ws.imprint && ws.imprint.name) || ws.name || brand;
  const text = consentText(sender);
  const url = new URL(request.url);
  const [existing] = await select(env, "fans", `select=id,status,token,mail_sent_at&workspace_id=eq.${ws.id}&email=eq.${encodeURIComponent(email)}&limit=1`).catch(() => []);
  const ch = /^[a-z0-9]{2,12}$/.test(form.ch || "") ? form.ch : null;
  let fan = existing;
  if (!existing) {
    const token = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
    await insert(env, "fans", [{ workspace_id: ws.id, link_id: b.link_id, block_id: b.id, email, consent_text: text, status: "pending", token, country: request.cf?.country || null, channel_code: ch }]);
    fan = { status: "pending", token, mail_sent_at: null };
  } else if (existing.status === "unsubscribed") {
    // Wer sich abgemeldet hat und neu einträgt, bestätigt neu
    await update(env, "fans", `id=eq.${existing.id}`, { status: "pending", consent_text: text, unsubscribed_at: null, confirmed_at: null, created_at: new Date().toISOString(), block_id: b.id, link_id: b.link_id });
    fan = { ...existing, status: "pending" };
  }
  // Bestätigungs-Mail (nur bei offenen Eintragungen, höchstens alle 2 Minuten)
  let mailed = false;
  const recentlyMailed = fan.mail_sent_at && Date.now() - new Date(fan.mail_sent_at).getTime() < 120e3;
  if (fan.status === "pending" && !recentlyMailed) {
    const link = `${url.origin}/go/confirm/${fan.token}`;
    const r = await sendMail(env, {
      to: email,
      subject: `Bitte bestätige deine E-Mail-Adresse – ${sender}`,
      text: `Hallo,\n\ndu hast dich auf einer Seite von ${sender} für Neuigkeiten per E-Mail eingetragen.\nBitte bestätige deine Adresse mit diesem Link:\n\n${link}\n\nWenn du das nicht warst, ignoriere diese Mail einfach. Es passiert dann nichts weiter.\n`,
    });
    mailed = r.ok;
    if (r.ok) await update(env, "fans", `token=eq.${fan.token}`, { mail_sent_at: new Date().toISOString() }).catch(() => {});
  }
  // Gleiche Antwort, egal ob die Adresse schon bekannt war (verrät nichts über vorhandene Adressen)
  return reply(true, mailed || fan.status === "pending"
    ? "Fast geschafft: Wir haben dir eine E-Mail geschickt. Bitte bestätige dort deine Adresse."
    : "Danke, du bist vorgemerkt.");
}

async function byToken(env, token) {
  if (!TOKEN.test(token || "")) return null;
  const [f] = await select(env, "fans", `select=id,status,workspace_id,workspaces!inner(name,legal_name)&token=eq.${token}&limit=1`).catch(() => []);
  return f || null;
}

export async function handleConfirm(context, token, action) {
  const { request, env } = context;
  const brand = env.BRAND_NAME || "Links";
  const fan = await byToken(env, token);
  if (!fan) return htmlRes(page(brand, "Link ungültig", "Dieser Link ist abgelaufen oder ungültig."), 404);
  const sender = fan.workspaces.legal_name || fan.workspaces.name;
  const isUnsub = action === "unsub";
  if (request.method === "POST") {
    if (isUnsub) {
      await update(env, "fans", `id=eq.${fan.id}`, { status: "unsubscribed", unsubscribed_at: new Date().toISOString() });
      return htmlRes(page(brand, "Abgemeldet", `Du bekommst keine E-Mails mehr von ${sender}.`));
    }
    if (fan.status !== "confirmed") await update(env, "fans", `id=eq.${fan.id}`, { status: "confirmed", confirmed_at: new Date().toISOString() });
    return htmlRes(page(brand, "Bestätigt", `Danke! Du bekommst ab jetzt Neuigkeiten von ${sender}. Abmelden geht jederzeit über den Link in jeder E-Mail.`));
  }
  const btn = (label) => `<form method="post" action="${esc(new URL(request.url).pathname)}"><button class="btn" type="submit" style="margin-top:12px;padding:12px 20px;border-radius:12px;border:0;background:var(--accent,#5B5BF7);color:#fff;font-weight:600;cursor:pointer">${esc(label)}</button></form>`;
  return isUnsub
    ? htmlRes(page(brand, "Abmelden?", `Möchtest du keine E-Mails mehr von ${sender} bekommen?`, btn("Ja, abmelden")))
    : htmlRes(page(brand, "E-Mail bestätigen", `Bitte bestätige, dass du E-Mails von ${sender} bekommen möchtest.`, btn("Ja, bestätigen")));
}
