// Creates dist/com.truckdeck.ets2.streamDeckPlugin, ready for Maker Console: no file taken from the games.
//   node scripts/pack.mjs --with-map   adds this computer's maps, for personal use only (dist/perso)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = "com.truckdeck.ets2.sdPlugin", data = path.join(root, "data"), withMap = process.argv.includes("--with-map");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const library = JSON.parse(fs.readFileSync("node_modules/@elgato/streamdeck/package.json", "utf8")).version;
// What Elgato asks for before it can protect a plugin.
if (manifest.SDKVersion < 3 || parseFloat(manifest.Software.MinimumVersion) < 6.9 || parseInt(library) < 2) throw new Error("Le manifeste ne remplit plus les conditions du DRM.");
fs.rmSync(path.join(root, "logs"), { recursive: true, force: true });
fs.rmSync(data, { recursive: true, force: true });
try {
	if (withMap) fs.cpSync(path.join(process.env.LOCALAPPDATA, "TruckDeck", "maps"), data, { recursive: true });
	execFileSync(process.execPath, ["node_modules/@elgato/cli/bin/streamdeck.mjs", "pack", root, "--output", withMap ? "dist/perso" : "dist", "--force"], { stdio: "inherit" });
} finally {
	fs.rmSync(data, { recursive: true, force: true });
}
