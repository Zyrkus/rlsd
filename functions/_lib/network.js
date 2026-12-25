// Label-Netzwerk: Jede Artist-Seite zeigt das neueste Release eines anderen Artists desselben Labels.
// „Label“ ist das Label-Konto (alle seine Workspaces), ohne Konto der Workspace selbst.
import { select } from "./supabase.js";

const norm = (s) => String(s || "").trim().toLowerCase();

export async function loadNetworkRelease(env, link, today) {
  if (link.settings?.hide_network || !link.workspace_id) return null;
  const [ws] = await select(env, "workspaces", `select=id,slug,name,account_id,accounts(name)&id=eq.${link.workspace_id}&limit=1`);
  if (!ws) return null;
  const members = ws.account_id ? await select(env, "workspaces", `select=id,slug&account_id=eq.${ws.account_id}`) : [ws];
  const slugs = new Map(members.map((w) => [w.id, w.slug]));
  const rows = await select(
    env,
    "links",
    `select=id,slug,title,artist,cover_url,release_date,workspace_id&workspace_id=in.(${[...slugs.keys()].join(",")})` +
      `&status=eq.published&type=in.(release,prerelease)&id=neq.${link.id}&order=release_date.desc.nullslast,created_at.desc&limit=50`
  );
  // Nur fremde Artists. Ohne Artist-Angabe zählt ein Release nur, wenn es aus einem anderen Workspace kommt.
  const own = norm(link.artist);
  const hit = rows.find((r) => (norm(r.artist) ? norm(r.artist) !== own : r.workspace_id !== link.workspace_id));
  if (!hit) return null;
  return {
    ...hit,
    workspaceSlug: slugs.get(hit.workspace_id),
    label: ws.accounts?.name || ws.name,
    upcoming: !!hit.release_date && hit.release_date > today,
  };
}
