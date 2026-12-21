// Cron-Worker: zieht fehlende Streaming-Links nach (Cloudflare Pages kann selbst keine Cron-Jobs).
import { runRescan } from "../functions/_lib/rescan.js";

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runRescan(env).then((r) => r.length && console.log(JSON.stringify(r))));
  },
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
