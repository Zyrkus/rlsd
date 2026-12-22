// Label-Konten und Roster-Übersicht.
// Ein Konto gehört zu einem Label: seine Verwalter sind Besitzer aller Workspaces des Kontos und legen
// selbst neue Artists an, bis das Limit erreicht ist. Konten und Limits verwaltet der Betreiber.
import { select, rpc } from "./supabase.js";

// Konten eines Nutzers samt Workspace-IDs. Ohne Migration 017 gibt es einfach keine.
export async function loadAccounts(env, userId) {
  const rows = await select(env, "account_members", `select=account_id&user_id=eq.${userId}`).catch(() => []);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.account_id).join(",");
  const [accounts, workspaces] = await Promise.all([
    select(env, "accounts", `select=id,name,workspace_limit&id=in.(${ids})`),
    select(env, "workspaces", `select=id,account_id&account_id=in.(${ids})`),
  ]);
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    limit: a.workspace_limit,
    workspaceIds: workspaces.filter((w) => w.account_id === a.id).map((w) => w.id),
  }));
}

async function all(env, table, query) {
  const out = [];
  for (let page = 0; page < 20; page++) {
    const rows = await select(env, table, `${query}&limit=1000&offset=${page * 1000}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// Eine Zeile je Workspace: Zahlen der letzten `days` Tage, Vergleich davor und was noch fehlt.
// Bewusst wenige Datenbankanfragen (unabhängig von der Zahl der Workspaces).
export async function roster(env, workspaces, days) {
  if (!workspaces.length) return [];
  const ids = workspaces.map((w) => w.id).join(",");
  const [links, info] = await Promise.all([
    all(env, "links", `select=id,workspace_id,status&workspace_id=in.(${ids})&order=id.asc`),
    select(env, "workspaces", `select=id,imprint,imprint_url&id=in.(${ids})`),
  ]);
  const wsOf = new Map(links.map((l) => [l.id, l.workspace_id]));
  const rows = new Map(workspaces.map((w) => [w.id, { slug: w.slug, name: w.name, links: 0, published: 0, visits: 0, clicks: 0, previous_visits: 0, previous_clicks: 0, imprint: false }]));
  for (const l of links) {
    const r = rows.get(l.workspace_id);
    r.links++;
    if (l.status === "published") r.published++;
  }
  for (const w of info) if (rows.has(w.id)) rows.get(w.id).imprint = !!(w.imprint?.name || w.imprint_url);
  if (links.length) {
    const since = new Date(Date.now() - days * 864e5), before = new Date(Date.now() - 2 * days * 864e5);
    const p_links = links.map((l) => l.id);
    const [cur, prev] = await Promise.all([
      rpc(env, "rlsd_breakdown", { p_links, p_since: since.toISOString() }),
      rpc(env, "rlsd_breakdown", { p_links, p_since: before.toISOString(), p_until: since.toISOString() }),
    ]);
    const add = (br, v, c) => {
      for (const x of br?.links || []) {
        const r = rows.get(wsOf.get(x.link_id));
        if (r) { r[v] += Number(x.visits) || 0; r[c] += Number(x.clicks) || 0; }
      }
    };
    add(cur, "visits", "clicks");
    add(prev, "previous_visits", "previous_clicks");
  }
  return [...rows.values()];
}
