import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const GAMES = [
	{ id: "eut2", name: "Euro Truck Simulator 2", folder: "Euro Truck Simulator 2", exe: "eurotrucks2.exe" },
	{ id: "ats", name: "American Truck Simulator", folder: "American Truck Simulator", exe: "amtrucks.exe" },
];
export type GameStatus = { id: string; name: string; path: string; state: "missing" | "outdated" | "ok" };

const hash = (file: string): string => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const target = (gamePath: string): string => path.join(gamePath, "bin", "win_x64", "plugins", "truckdeck.dll");

async function steamLibraries(): Promise<string[]> {
	const { stdout } = await run("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"]);
	const steam = /SteamPath\s+REG_SZ\s+(.+)/.exec(stdout)?.[1].trim();
	if (!steam) return [];
	const vdf = path.join(steam, "steamapps", "libraryfolders.vdf");
	const paths = fs.existsSync(vdf) ? [...fs.readFileSync(vdf, "utf8").matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replaceAll("\\\\", "\\")) : [];
	return [...new Set([steam, ...paths].map((p) => path.resolve(p)))];
}

export async function status(dll: string): Promise<GameStatus[]> {
	const libraries = await steamLibraries().catch(() => []);
	const wanted = hash(dll);
	const found: GameStatus[] = [];
	for (const game of GAMES) {
		for (const library of libraries) {
			const dir = path.join(library, "steamapps", "common", game.folder);
			if (!fs.existsSync(path.join(dir, "bin", "win_x64", game.exe))) continue;
			const file = target(dir);
			found.push({ id: game.id, name: game.name, path: dir, state: !fs.existsSync(file) ? "missing" : hash(file) === wanted ? "ok" : "outdated" });
			break;
		}
	}
	return found;
}

const explain = (e: any, name: string): Error =>
	new Error(["EBUSY", "EPERM", "EACCES"].includes(e?.code) ? `Impossible de modifier ${name} : ferme le jeu puis réessaie.` : String(e?.message ?? e));

export async function install(dll: string): Promise<void> {
	for (const game of await status(dll)) {
		if (game.state === "ok") continue;
		try {
			fs.mkdirSync(path.dirname(target(game.path)), { recursive: true });
			fs.copyFileSync(dll, target(game.path));
		} catch (e) {
			throw explain(e, game.name);
		}
	}
}

export async function uninstall(dll: string): Promise<void> {
	for (const game of await status(dll)) {
		if (game.state === "missing") continue;
		try {
			fs.rmSync(target(game.path));
		} catch (e) {
			throw explain(e, game.name);
		}
	}
}
