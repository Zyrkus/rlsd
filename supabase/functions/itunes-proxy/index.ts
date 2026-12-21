// Leitet nur iTunes-Lookup/Search weiter (Apple blockt Cloudflare-Adressen). Zugriff nur mit dem Service-Schlüssel.
// Bereitstellung: Supabase Edge Function "itunes-proxy", verify_jwt = false (Prüfung erfolgt hier).
const ALLOWED = new Set(["lookup", "search"]);

Deno.serve(async (req: Request) => {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!key || bearer !== key) return new Response("forbidden", { status: 403 });

  const url = new URL(req.url);
  const path = url.searchParams.get("path") || "";
  if (!ALLOWED.has(path)) return new Response("bad path", { status: 400 });
  url.searchParams.delete("path");

  const target = `https://itunes.apple.com/${path}?${url.searchParams.toString()}`;
  try {
    const r = await fetch(target, { headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(7000) });
    return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
  } catch (_e) {
    return new Response("upstream error", { status: 502 });
  }
});
