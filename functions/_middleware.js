// Testbetrieb: mit NOINDEX = "1" in wrangler.toml tauchen Seiten nicht in Suchmaschinen auf.
export async function onRequest({ next, env }) {
  const res = await next();
  if (env.NOINDEX !== "1") return res;
  const out = new Response(res.body, res);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}
