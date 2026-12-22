// Stößt die Budgetregeln an (pg_cron, stündlich). Ohne Anmeldung aufrufbar, aber ohne Wirkung nach außen:
// Er pausiert höchstens nach den gespeicherten Regeln, höchstens alle 50 Minuten je Workspace, und gibt nichts preis.
import { tick } from "../_lib/ads.js";

export async function onRequestPost({ env }) {
  try {
    await tick(env);
  } catch (e) {
    console.error(e);
  }
  return new Response(null, { status: 204 });
}
