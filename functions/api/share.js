// Öffentlich, aber nur mit gültigem Schlüssel aus dem QR-Code: die Angaben, die für die Teilen-Bilder
// eines veröffentlichten Links nötig sind. Alles davon steht auch auf der öffentlichen Linkseite.
import { select } from "../_lib/supabase.js";
import { readShareToken } from "../_lib/share-token.js";
import { proxied } from "../_lib/images.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const id = await readShareToken(env, body.token);
  if (!id) return json({ error: "Dieser QR-Code ist abgelaufen. Am Rechner das Teilen-Fenster neu öffnen und noch einmal scannen." }, 403);
  const [link] = await select(env, "links", `select=slug,short_code,title,artist,type,release_date,status,cover_url,theme,workspaces(slug,workspace_domains(host,status))&id=eq.${encodeURIComponent(id)}`);
  if (!link || link.status !== "published") return json({ error: "Dieser Link ist nicht live." }, 404);

  const ws = link.workspaces;
  const own = (ws.workspace_domains || []).find((d) => d.status === "active");
  const base = (env.PUBLIC_BASE_URL || new URL(request.url).origin).replace(/\/$/, "");
  const url = own
    ? `https://${own.host}/${link.short_code ? "s/" + link.short_code : link.slug}`
    : !link.short_code ? `${base}/${ws.slug}/${link.slug}`
    : env.SHORT_HOST ? `https://${env.SHORT_HOST.toLowerCase()}/${link.short_code}` : `${base}/s/${link.short_code}`;
  const t = link.theme || {};
  return json({
    brand: env.BRAND_NAME || "Links",
    url,
    link: {
      slug: link.slug, title: link.title, artist: link.artist, type: link.type, release_date: link.release_date, status: link.status,
      theme: { bg_src: t.bg_src, bg_blur: t.bg_blur, bg_dim: t.bg_dim, bg_fade: t.bg_fade, bg_image: !!t.bg_image },
      share_cover: await proxied(env, link.cover_url),
      share_bg: await proxied(env, t.bg_image),
    },
  });
}
