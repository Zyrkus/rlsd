// Cache für den Scanner: merkt sich gefundene Links je UPC (Tabelle release_cache, siehe supabase/007_scan.sql).
// Spart Anfragen bei erneuten Scans und beim Nachziehen per Zeitplan.
import { select, upsert } from "./supabase.js";

export function scanCache(env) {
  return {
    async get(upc) {
      const [row] = await select(env, "release_cache", `select=services&upc=eq.${encodeURIComponent(upc)}`);
      return row?.services || null;
    },
    async set(upc, services) {
      const old = (await this.get(upc).catch(() => null)) || {};
      await upsert(env, "release_cache", [{ upc, services: { ...old, ...services }, updated_at: new Date().toISOString() }], "upc");
    },
  };
}
