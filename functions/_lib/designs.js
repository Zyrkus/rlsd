// Anonyme Zählung, welche Designs genutzt werden. Gespeichert werden nur Art, Design und Zeit.
import { insert, rpc } from "./supabase.js";

export const KINDS = ["vorlage", "layout", "hintergrund", "schrift", "bild", "text", "video_stil", "video_ton", "video_text", "video_hintergrund", "video_balken", "teilen_format", "teilen_hintergrund", "teilen_stil", "teilen_text"];

export function cleanUses(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 12)
    .filter((u) => Array.isArray(u) && KINDS.includes(u[0]) && typeof u[1] === "string" && /^[a-z0-9_-]{1,24}$/.test(u[1]))
    .map(([kind, design]) => ({ kind, design }));
}

export async function recordUses(env, list) {
  const rows = cleanUses(list);
  if (rows.length) await insert(env, "design_uses", rows);
  return rows.length;
}

export async function designStats(env, days) {
  const since = new Date(days ? Date.now() - days * 86400000 : 0).toISOString();
  return (await rpc(env, "design_stats", { since })) || [];
}
