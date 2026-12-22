// Versand von Bestätigungs-Mails (Double-Opt-in). Nutzt Resend, sobald die Secrets RESEND_API_KEY und MAIL_FROM gesetzt sind.
// Ohne diese Secrets wird nichts versendet; Eintragungen bleiben dann „unbestätigt“.
export const mailConfigured = (env) => !!(env.RESEND_API_KEY && env.MAIL_FROM);

export async function sendMail(env, { to, subject, text }) {
  if (!mailConfigured(env)) return { ok: false, reason: "not_configured" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
  });
  if (!res.ok) {
    console.error("Mail senden fehlgeschlagen", res.status, (await res.text()).slice(0, 200));
    return { ok: false, reason: "failed" };
  }
  return { ok: true };
}
