// Imitates what Marketplace DRM does to a plugin: unreadable manifest, and no file may change.
// The real protection is applied by Elgato's Maker Console and has to be tried from there.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "truckdeck-drm-")), "com.truckdeck.ets2.sdPlugin");
fs.cpSync("com.truckdeck.ets2.sdPlugin", copy, { recursive: true });
fs.rmSync(path.join(copy, "logs"), { recursive: true, force: true });
fs.writeFileSync(path.join(copy, "manifest.json"), crypto.randomBytes(2048));
const hashes = () => Object.fromEntries(fs.readdirSync(copy, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)).filter((f) => !f.startsWith(path.join(copy, "logs"))).map((f) => [f, crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")]));
const before = JSON.stringify(hashes());
let ok = true;
try { console.log(execFileSync(process.execPath, ["test/e2e.mjs", "1"], { env: { ...process.env, TRUCKDECK_PLUGIN: copy }, encoding: "utf8" }).trim().split("\n").pop()); } catch (e) { ok = false; console.log(e.stdout); }
if (JSON.stringify(hashes()) !== before) { ok = false; console.log("FAILED: the plugin changed its own files"); }
fs.rmSync(path.dirname(copy), { recursive: true, force: true });
console.log(ok ? "DRM conditions: OK" : "DRM conditions: FAILED");
process.exit(ok ? 0 : 1);
