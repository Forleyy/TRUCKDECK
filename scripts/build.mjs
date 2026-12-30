// Assembles the plugin folder. Usage: node scripts/build.mjs
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = "com.truckdeck.ets2.sdPlugin";
const copy = (from, to) => fs.cpSync(from, path.join(root, to), { recursive: true });

if (!fs.existsSync("native/build/truckdeck.dll")) throw new Error("Compile d'abord la DLL : npm run native");
for (const dir of ["bin", "data", "fonts", "game", "node_modules"]) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
await build({
	entryPoints: { plugin: "src/plugin.ts", "map-worker": "src/map/worker.ts" }, outdir: path.join(root, "bin"), bundle: true, platform: "node", format: "esm", target: "node24", minify: true, external: ["@resvg/resvg-js"],
	banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' }, logLevel: "warning",
});
fs.writeFileSync(path.join(root, "bin", "package.json"), '{ "type": "module" }\n');
copy("assets/fonts", "fonts");
copy("native/build/truckdeck.dll", "game/truckdeck.dll");
copy("native/build/gamekeys.exe", "game/gamekeys.exe");
copy("node_modules/@resvg/resvg-js", "node_modules/@resvg/resvg-js");
copy("node_modules/@resvg/resvg-js-win32-x64-msvc", "node_modules/@resvg/resvg-js-win32-x64-msvc");
const node = (...args) => execFileSync(process.execPath, args, { stdio: "inherit" });
node("--import", "tsx", "scripts/assets.ts", root);
node("scripts/profile.mjs", root);
console.log("Plugin prêt dans", root);
