import * as mdi from "@mdi/js";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

/** HaulMP has no public API: everything here relies on its keys, its public web pages and its local settings, read only. */
export type HaulFunction = {
	label: string;
	icon: string;
	/** Shared key to press, set once in the settings panel. */
	key?: KeyRole;
	/** Pressed as long as the Stream Deck key is. */
	hold?: boolean;
	url?: string;
	/** Opens the chat and types; `send` also presses Enter. */
	message?: { text: string; send: boolean; editable: boolean };
};
export type KeyRole = "tablet" | "cb" | "chat";

export const HAUL_FUNCTIONS: Record<string, HaulFunction> = {
	session: { label: "Session HaulMP", icon: mdi.mdiAccountGroup },
	tablet: { label: "Tablette", icon: mdi.mdiTablet, key: "tablet" },
	cb: { label: "Radio CB", icon: mdi.mdiRadioHandheld, key: "cb", hold: true },
	chat: { label: "Tchat", icon: mdi.mdiChat, key: "chat" },
	message: { label: "Message", icon: mdi.mdiMessageFlash, message: { text: "Thanks!", send: true, editable: true } },
	report: { label: "Signaler", icon: mdi.mdiFlag, message: { text: "/report ", send: false, editable: false } },
	map: { label: "Carte en direct", icon: mdi.mdiMapMarkerRadius, url: "https://map.haulmp.com/" },
	companies: { label: "Compagnies", icon: mdi.mdiDomain, url: "https://vtc.haulmp.com/" },
	stats: { label: "Statistiques", icon: mdi.mdiChartLine, url: "https://stats.haulmp.com/" },
	forum: { label: "Forum", icon: mdi.mdiForum, url: "https://forum.haulmp.com/" },
	discord: { label: "Discord", icon: mdi.mdiHeadset, url: "https://discord.haulmp.com/" },
};

const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].map((c) => [c, c.charCodeAt(0)] as const);
const functionKeys = Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0x70 + i] as const);
const numpad = Array.from({ length: 10 }, (_, i) => [`Pavé ${i}`, 0x60 + i] as const);
/** Windows virtual key codes: a letter means the key with that letter on the user's own layout. */
export const KEYS: Record<string, number> = Object.fromEntries([
	["Tab", 9], ...letters, ...functionKeys, ...numpad, ["Espace", 32], ["Entrée", 13], ["Retour arrière", 8], ["Verr. maj.", 20], ["Maj. gauche", 0xa0], ["Ctrl gauche", 0xa2], ["Ctrl droit", 0xa3], ["Alt gauche", 0xa4],
	["Inser", 45], ["Suppr", 46], ["Début", 36], ["Fin", 35], ["Page haut", 33], ["Page bas", 34], ["Haut", 38], ["Bas", 40], ["Gauche", 37], ["Droite", 39],
]);
/** Tab is documented by HaulMP. The other two are the game's own multiplayer keys and may need changing. */
export const DEFAULT_KEYS: Record<KeyRole, string> = { tablet: "Tab", cb: "X", chat: "Y" };

const GAMES = process.env.TRUCKDECK_TEST_HOME ? ["nothing.exe"] : ["eurotrucks2.exe", "amtrucks.exe"];
export type KeyResult = "ok" | "focus" | "blocked" | "error";

/** Talks to gamekeys.exe, which refuses to type unless the game is in front. */
export class GameKeys {
	#process?: ChildProcess;
	#waiting: ((r: KeyResult) => void)[] = [];
	constructor(readonly exe: string) {}

	#start(): ChildProcess {
		if (this.#process) return this.#process;
		const child = (this.#process = spawn(this.exe, GAMES, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true }));
		let rest = "";
		child.stdout!.on("data", (d: Buffer) => {
			const lines = (rest + d).split(/\r?\n/);
			rest = lines.pop()!;
			for (const line of lines) this.#waiting.shift()?.(line as KeyResult);
		});
		const ended = (): void => {
			if (this.#process !== child) return;
			this.#process = undefined;
			for (const done of this.#waiting.splice(0)) done("error");
		};
		child.on("error", ended);
		child.on("exit", ended);
		child.stdin!.on("error", () => {});
		return child;
	}
	#send(line: string): Promise<KeyResult> {
		return new Promise((resolve) => {
			const child = this.#start();
			this.#waiting.push(resolve);
			child.stdin!.write(`${line}\n`);
		});
	}
	press = (key: string): Promise<KeyResult> => this.#send(`D ${KEYS[key]}`);
	release = (key: string): Promise<KeyResult> => this.#send(`U ${KEYS[key]}`);
	tap = (key: string): Promise<KeyResult> => this.#send(`T ${KEYS[key]}`);
	message = (chatKey: string, text: string, send: boolean): Promise<KeyResult> => this.#send(`M ${KEYS[chatKey]} ${send ? 1 : 0} ${text.replace(/[\r\n]+/g, " ").slice(0, 120)}`);
}

/** What can be known about the HaulMP session from files on this computer. */
export class HaulSession {
	installed = false;
	/** The running game was started by HaulMP, not by Steam. */
	active = false;
	server = "";
	channel = "";
	since = 0;
	#launched = 0;
	#started = Date.now();
	#documents?: string;
	// Tests point this at a made-up folder.
	readonly #home = process.env.TRUCKDECK_TEST_HOME;
	readonly #dir = path.join(this.#home ?? process.env.LOCALAPPDATA ?? os.homedir(), "HaulMP");

	gameStarted(): void {
		this.#launched = Date.now();
	}
	gameStopped(): void {
		this.#launched = 0;
		this.active = false;
	}
	launch(): boolean {
		const exe = path.join(this.#dir, "HaulMP.exe");
		if (!fs.existsSync(exe)) return false;
		spawn(exe, [], { cwd: this.#dir, detached: true, stdio: "ignore" }).on("error", () => {}).unref();
		return true;
	}

	async #log(): Promise<string> {
		if (this.#home) return path.join(this.#home, "Documents", "Euro Truck Simulator 2", "game.log.txt");
		if (!this.#documents) {
			const { stdout } = await promisify(execFile)("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders", "/v", "Personal"]);
			this.#documents = /Personal\s+REG_SZ\s+(.+)/.exec(stdout)?.[1].trim() ?? path.join(os.homedir(), "Documents");
		}
		return path.join(this.#documents, "Euro Truck Simulator 2", "game.log.txt");
	}

	async refresh(): Promise<void> {
		this.installed = fs.existsSync(path.join(this.#dir, "HaulMP.exe"));
		if (!this.#launched) return;
		// The game rewrites its log when it starts; before that, the file describes the previous session.
		const fresh = Date.now() - this.#launched > 10000 || this.#launched - this.#started < 5000;
		if (!this.active && fresh) {
			const log = await fs.promises.readFile(await this.#log(), "utf8").catch(() => "");
			if (/loading 'haulmp/i.test(log) && this.#launched) {
				this.active = true;
				this.since = this.#launched;
			}
		}
		if (!this.active) return;
		const settings = await fs.promises.readFile(this.#settings(), "utf8").catch(() => "");
		this.server = /"selectedServer"\s*:\s*"([^"]{1,40})"/.exec(settings)?.[1] ?? "";
		const ui = await fs.promises.readFile(path.join(this.#dir, "ui-settings.ini"), "utf8").catch(() => "");
		this.channel = /^cbch=(\d{1,3})\s*$/m.exec(ui)?.[1] ?? "";
	}
	#settings = (): string => path.join(this.#home ? path.join(this.#home, "Roaming") : process.env.APPDATA ?? "", "HaulMP", "settings.json");
}
