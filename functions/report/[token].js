// Artist-Report unter /report/{geheimer Schlüssel}: nur lesen, ohne Anmeldung, ohne Cookies und ohne Zählung.
import { loadReport, renderReport, renderReportMissing, TOKEN, PERIODS } from "../_lib/report.js";

const html = (body, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });

export async function onRequestGet({ env, request, params }) {
  const token = String(params.token || "");
  if (!TOKEN.test(token)) return html(renderReportMissing(), 404);
  const t = Number(new URL(request.url).searchParams.get("t"));
  try {
    const report = await loadReport(env, token, PERIODS.includes(t) ? t : 30);
    if (!report) return html(renderReportMissing(), 404);
    return html(renderReport(report, token, env.BRAND_NAME || "Links"));
  } catch (err) {
    console.error(err);
    return new Response("Vorübergehender Fehler. Bitte gleich nochmal versuchen.", { status: 503 });
  }
}
