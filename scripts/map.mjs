// Rebuilds the maps from the installed games. Run it after a game update or a new map DLC.
//   npm run map            every installed game
//   npm run map -- ets2    only one (ets2 or ats)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Extraction relies on https://github.com/truckermudgeon/maps (GPL-3.0), used as a separate tool.
const COMMIT = "ac1991128fbac444c581bc67fc9a9da126b40004";
const tool = path.resolve(".cache/maps"), parsed = path.resolve(".cache/parsed");
/** Outside the plugin folder, whose files must not change once installed (Marketplace DRM). */
const output = path.join(process.env.LOCALAPPDATA, "TruckDeck", "maps");
fs.mkdirSync(output, { recursive: true });
const GAMES = { ets2: ["Euro Truck Simulator 2", "europe"], ats: ["American Truck Simulator", "usa"] };

/** The extractor needs Node 24.13+; Stream Deck ships a recent one. */
function findNode() {
	const enough = (v) => { const [a, b] = v.split(".").map(Number); return a > 24 || (a === 24 && b >= 13); };
	if (enough(process.versions.node)) return process.execPath;
	const dir = path.join(process.env.APPDATA, "Elgato", "StreamDeck", "NodeJS");
	const version = fs.existsSync(dir) ? fs.readdirSync(dir).filter((v) => /^\d/.test(v) && enough(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() : undefined;
	if (!version) throw new Error("Node 24.13 ou plus récent est nécessaire.");
	return path.join(dir, version, "node.exe");
}
const node = findNode(), npm = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin");
const env = { ...process.env, PATH: `${path.dirname(node)};${process.env.PATH}`, NODE_OPTIONS: "--max-old-space-size=12288" };
const must = (command, args, cwd) => { if (spawnSync(command, args, { cwd, env, stdio: "inherit" }).status !== 0) throw new Error(`Échec : ${path.basename(command)} ${args.join(" ")}`); };
const run = (name, args, cwd) => new Promise((resolve, reject) => {
	const p = spawn(node, args, { cwd, env });
	let log = "";
	for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (log += d));
	p.on("close", (code) => (code === 0 ? resolve(log) : reject(new Error(`${name}\n${log.slice(-3000)}`))));
});

function steamLibraries() {
	const steam = /SteamPath\s+REG_SZ\s+(.+)/.exec(spawnSync("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"], { encoding: "utf8" }).stdout)?.[1].trim();
	if (!steam) return [];
	const vdf = fs.readFileSync(path.join(steam, "steamapps", "libraryfolders.vdf"), "utf8");
	return [...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replaceAll("\\\\", "\\"));
}

if (!fs.existsSync(path.join(tool, "package.json"))) {
	fs.mkdirSync(tool, { recursive: true });
	must("git", ["init", "-q"], tool);
	must("git", ["fetch", "-q", "--depth", "1", "https://github.com/truckermudgeon/maps.git", COMMIT], tool);
	must("git", ["checkout", "-q", "FETCH_HEAD"], tool);
	must("git", ["submodule", "update", "--init", "--depth", "1", "packages/clis/parser/gdeflate/libdeflate"], tool);
}
const parser = path.join(tool, "packages", "clis", "parser"), generator = path.join(tool, "packages", "clis", "generator");
if (!fs.existsSync(path.join(tool, "node_modules", "tsx"))) must(node, [path.join(npm, "npm-cli.js"), "install", "--ignore-scripts", "--no-audit", "--no-fund"], tool);
if (!fs.existsSync(path.join(parser, "build", "Release", "gdeflate.node"))) must(node, [path.join(npm, "npx-cli.js"), "--yes", "node-gyp", "rebuild"], parser);

const wanted = process.argv.slice(2);
const libraries = steamLibraries();
const results = await Promise.allSettled(Object.entries(GAMES).filter(([id]) => !wanted.length || wanted.includes(id)).map(async ([, [folder, map]]) => {
	const game = libraries.map((l) => path.join(l, "steamapps", "common", folder)).find((d) => fs.existsSync(path.join(d, "base_map.scs")));
	if (!game) return console.log(`${folder} : non installé`);
	const out = path.join(parsed, map);
	console.log(`${folder} : lecture des fichiers du jeu…`);
	await run("parser", ["--import", "tsx", "index.ts", "-i", game, "-o", out], parser);
	console.log(`${folder} : calcul du réseau routier…`);
	await run("graph", ["--import", "tsx", "index.ts", "graph", "-m", map, "-i", out, "-o", out], generator);
	console.log((await run("pack", ["scripts/pack-map.mjs", out, map, path.join(output, `${map}.map`)], process.cwd())).trim());
}));
for (const r of results) if (r.status === "rejected") { console.error(r.reason.message); process.exitCode = 1; }
