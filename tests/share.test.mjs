// Teilen-Schlüssel: gilt nur für den einen Link und nur kurz.
import assert from "node:assert/strict";
import { shareToken, readShareToken, SHARE_MINUTES } from "../functions/_lib/share-token.js";
import { onRequestPost } from "../functions/api/share.js";

const env = { ADMIN_SESSION_SECRET: "test" }, id = "11111111-1111-1111-1111-111111111111", now = Date.now();
const t = await shareToken(env, id, now);
assert.equal(await readShareToken(env, t, now), id);
assert.equal(await readShareToken(env, t, now + SHARE_MINUTES * 60e3 + 1), null, "abgelaufen");
assert.equal(await readShareToken(env, t.replace("1111", "2222"), now), null, "anderer Link");
const [a, exp, sig] = t.split(".");
assert.equal(await readShareToken(env, `${a}.${(parseInt(exp, 36) + 1e6).toString(36)}.${sig}`, now), null, "verlängert");
assert.equal(await readShareToken({ ADMIN_SESSION_SECRET: "anders" }, t, now), null);
assert.equal(await readShareToken(env, "", now), null);

const res = await onRequestPost({ env, request: new Request("https://x/api/share", { method: "POST", body: JSON.stringify({ token: "falsch" }) }) });
assert.equal(res.status, 403);
console.log("share: ok");
