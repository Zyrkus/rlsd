import assert from "node:assert/strict";
import { cleanUses } from "../functions/_lib/designs.js";

assert.deepEqual(cleanUses([["video_stil", "vinyl"], ["bild", "cover"]]), [{ kind: "video_stil", design: "vinyl" }, { kind: "bild", design: "cover" }]);
// Freitext, fremde Arten und kaputte Eingaben werden verworfen, damit nie Personenbezug in der Tabelle landet
assert.deepEqual(cleanUses([["email", "a"], ["layout", "a@b.de"], ["layout", "x".repeat(25)], "layout", null]), []);
assert.deepEqual(cleanUses("x"), []);
assert.equal(cleanUses(Array(50).fill(["layout", "full"])).length, 12);
console.log("designs ok");
