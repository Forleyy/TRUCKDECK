import streamDeck, { type DialAction, type KeyAction, SingletonAction } from "@elgato/streamdeck";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { type DialSettings, DIALS, type DialState, mapView, zoomBy } from "./dials.js";
import { demoGame, Game } from "./game.js";
import { DEFAULT_KEYS, GameKeys, HAUL_FUNCTIONS, HaulSession, type KeyRole, KEYS } from "./haulmp.js";
import { install, status, uninstall } from "./install.js";
import type { MapReply, MapRequest, Tile } from "./map/worker.js";
import { mapScale, METRICS, type Prefs, speeding, speedOf } from "./metrics.js";
import { controlFace, type ControlSettings, type FaceContext, gaugeFace, type GaugeSettings, haulFace, type HaulSettings, mapPlaceholder } from "./render/faces.js";
import { dataUri, svgToPng, useFonts } from "./render/raster.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FONTS = path.join(ROOT, "fonts"), DLL = path.join(ROOT, "game", "truckdeck.dll");
const ID = "com.truckdeck.ets2";
/** Maps live outside the plugin: with Marketplace DRM, installed files must never change. */
const MAPS = [path.join(process.env.LOCALAPPDATA ?? "", "TruckDeck", "maps"), path.join(ROOT, "data")];
const mapFile = (name: string): string => MAPS.map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) ?? path.join(MAPS[0], name);
const KEY = 144, STRIP_PROFILE = "profiles/TruckDeck +";

type Globals = Partial<Prefs> & { demo?: boolean; autoSwitch?: boolean; gap?: boolean; haulKeys?: Partial<Record<KeyRole, string>> };
let globals: Globals = {};
const prefs = (): Prefs => ({ units: globals.units ?? "auto", clock: globals.clock ?? "24" });

useFonts(FONTS);
const live = new Game();
let demo: Game | undefined;
/** The game shown on keys: the real one whenever it runs, sample values only on request. */
const shown = (): Game => (live.connected || !globals.demo ? live : (demo ??= demoGame()));
const context = (): FaceContext => ({ game: shown(), prefs: prefs(), demo: shown() !== live, now: Date.now() });

// ---------------------------------------------------------------- drawing

/** One visible key or dial. `last` avoids sending an unchanged picture. */
type Slot = { draw: () => string; send: (image: string) => Promise<void>; last: string };
const slots = new Map<string, Slot>();

function refresh(id?: string): void {
	for (const [key, slot] of slots) {
		if (id && key !== id) continue;
		const face = slot.draw();
		if (face === slot.last) continue;
		slot.last = face;
		slot.send(dataUri(svgToPng(face))).catch(() => {});
	}
}
setInterval(refresh, 100);

const keySlot = (action: KeyAction<any>, draw: () => string): Slot => ({ draw, last: "", send: (image) => action.setImage(image) });

// ---------------------------------------------------------------- game control keys

class ControlAction extends SingletonAction<ControlSettings> {
	override readonly manifestId = `${ID}.control`;
	readonly #settings = new Map<string, ControlSettings>();
	readonly #pressed = new Map<string, string>();

	override onWillAppear(ev: any): void {
		const id = ev.action.id;
		this.#settings.set(id, ev.payload.settings);
		slots.set(id, keySlot(ev.action, () => controlFace(context(), this.#settings.get(id) ?? {}, this.#pressed.has(id))));
	}
	override onWillDisappear(ev: any): void {
		this.#release(ev.action.id);
		slots.delete(ev.action.id);
		this.#settings.delete(ev.action.id);
	}
	override onDidReceiveSettings(ev: any): void {
		this.#settings.set(ev.action.id, ev.payload.settings);
	}
	override onKeyDown(ev: any): void {
		const control = ev.payload.settings.control;
		if (!control) return void ev.action.showAlert();
		if (ev.payload.isInMultiAction) return live.tap(control);
		// Held as long as the key is: horns, windows and suspensions need it.
		live.press(control);
		this.#pressed.set(ev.action.id, control);
		if (!live.connected && !globals.demo) void ev.action.showAlert();
		refresh(ev.action.id);
	}
	override onKeyUp(ev: any): void {
		this.#release(ev.action.id);
		refresh(ev.action.id);
	}
	#release(id: string): void {
		const control = this.#pressed.get(id);
		if (control) live.release(control);
		this.#pressed.delete(id);
	}
}

// ---------------------------------------------------------------- instrument keys

type GaugeState = { settings: GaugeSettings; index: number; real: boolean; acknowledged: Set<string>; since: number };

class GaugeAction extends SingletonAction<GaugeSettings> {
	override readonly manifestId = `${ID}.gauge`;
	readonly #states = new Map<string, GaugeState>();

	#metric(s: GaugeState): string {
		const list = s.settings.metrics?.length ? s.settings.metrics : ["speed"];
		return list[s.index % list.length];
	}
	override onWillAppear(ev: any): void {
		const settings: GaugeSettings = ev.payload.settings;
		const state: GaugeState = { settings, index: 0, real: !!settings.real, acknowledged: new Set(), since: Date.now() };
		this.#states.set(ev.action.id, state);
		slots.set(ev.action.id, keySlot(ev.action, () => {
			const every = (state.settings.every ?? 0) * 1000;
			if (every && Date.now() - state.since >= every) {
				state.since = Date.now();
				state.index++;
			}
			const id = this.#metric(state), c = context();
			// An acknowledged alert is armed again once the situation is back to normal.
			if (state.acknowledged.has(id) && !METRICS[id]?.read(c.game, c.prefs, false)?.alert) state.acknowledged.delete(id);
			return gaugeFace(c, state.settings, id, state.real, state.acknowledged.has(id));
		}));
	}
	override onWillDisappear(ev: any): void {
		slots.delete(ev.action.id);
		this.#states.delete(ev.action.id);
	}
	override onDidReceiveSettings(ev: any): void {
		const state = this.#states.get(ev.action.id);
		if (!state) return;
		state.settings = ev.payload.settings;
		state.real = !!state.settings.real;
		state.index = 0;
	}
	/** Acknowledges an alert, else shows the next value, else swaps game and real time. */
	override onKeyDown(ev: any): void {
		const state = this.#states.get(ev.action.id);
		if (!state) return;
		const id = this.#metric(state), metric = METRICS[id], c = context();
		if (metric?.read(c.game, c.prefs, state.real)?.alert && !state.acknowledged.has(id)) state.acknowledged.add(id);
		else if ((state.settings.metrics?.length ?? 0) > 1) {
			state.index++;
			state.since = Date.now();
		} else if (metric?.timer) state.real = !state.real;
		refresh(ev.action.id);
	}
}

// ---------------------------------------------------------------- HaulMP keys

const haul = new HaulSession(), keys = new GameKeys(path.join(ROOT, "game", "gamekeys.exe"));
setInterval(() => void haul.refresh().catch(() => {}), 2000);
void haul.refresh().catch(() => {});
const haulKey = (role: KeyRole): string => (KEYS[globals.haulKeys?.[role] ?? ""] ? globals.haulKeys![role]! : DEFAULT_KEYS[role]);
/** Keeps a nervous thumb from flooding the shared chat. */
const MESSAGE_DELAY = 4000;

class HaulAction extends SingletonAction<HaulSettings> {
	override readonly manifestId = `${ID}.haulmp`;
	readonly #settings = new Map<string, HaulSettings>();
	readonly #held = new Map<string, string>();
	readonly #pressed = new Set<string>();
	#lastMessage = 0;

	override onWillAppear(ev: any): void {
		const id = ev.action.id;
		this.#settings.set(id, ev.payload.settings);
		slots.set(id, keySlot(ev.action, () => haulFace(haul, this.#settings.get(id) ?? {}, this.#pressed.has(id), Date.now())));
	}
	override onWillDisappear(ev: any): void {
		this.#release(ev.action.id);
		slots.delete(ev.action.id);
		this.#settings.delete(ev.action.id);
	}
	override onDidReceiveSettings(ev: any): void {
		this.#settings.set(ev.action.id, ev.payload.settings);
	}
	override async onKeyDown(ev: any): Promise<void> {
		const id = ev.action.id, s: HaulSettings = ev.payload.settings, f = HAUL_FUNCTIONS[s.fn ?? "session"];
		if (!f) return void ev.action.showAlert();
		this.#pressed.add(id);
		refresh(id);
		let done = true;
		if (f.url) await streamDeck.system.openUrl(f.url);
		else if (f.message) {
			const text = f.message.editable ? s.text || f.message.text : f.message.text, send = f.message.editable ? s.send !== false : false;
			done = Date.now() - this.#lastMessage > MESSAGE_DELAY && (await keys.message(haulKey("chat"), text, send)) === "ok";
			if (done) this.#lastMessage = Date.now();
		} else if (f.key) {
			const key = haulKey(f.key);
			// A multi-action never reports the release, so nothing may be held there.
			if (f.hold && !ev.payload.isInMultiAction) {
				this.#held.set(id, key);
				done = (await keys.press(key)) === "ok";
			} else done = (await keys.tap(key)) === "ok";
		} else if (!haul.active) done = haul.launch();
		if (!done) void ev.action.showAlert();
	}
	override onKeyUp(ev: any): void {
		this.#release(ev.action.id);
		refresh(ev.action.id);
	}
	#release(id: string): void {
		const key = this.#held.get(id);
		if (key) void keys.release(key);
		this.#held.delete(id);
		this.#pressed.delete(id);
	}
}

// ---------------------------------------------------------------- live map

type MapKey = { action: KeyAction<any>; device: string; column: number; row: number };

class MapAction extends SingletonAction {
	override readonly manifestId = `${ID}.map`;
	readonly #keys = new Map<string, MapKey>();
	readonly #last = new Map<string, string>();
	#worker?: Worker;
	#busySince = 0;
	#error?: string;
	#queue: string[] = [];

	constructor() {
		super();
		setInterval(() => this.#update(), 200);
	}
	override onWillAppear(ev: any): void {
		const at = ev.action.coordinates;
		if (!at) return;
		this.#keys.set(ev.action.id, { action: ev.action, device: ev.action.device.id, column: at.column, row: at.row });
	}
	override onWillDisappear(ev: any): void {
		this.#keys.delete(ev.action.id);
		this.#last.delete(ev.action.id);
	}
	/** Upper keys zoom in, lower keys zoom out: useful on decks without dials. */
	override onKeyDown(ev: any): void {
		const key = this.#keys.get(ev.action.id);
		if (!key) return;
		const rows = [...this.#keys.values()].filter((k) => k.device === key.device).map((k) => k.row);
		zoomBy(key.row > (Math.min(...rows) + Math.max(...rows)) / 2 ? 1 : -1);
	}

	#show(id: string, image: string): void {
		if (this.#last.get(id) === image) return;
		this.#last.set(id, image);
		this.#keys.get(id)?.action.setImage(image).catch(() => {});
	}
	#message(title: string, detail: string): void {
		const image = dataUri(svgToPng(mapPlaceholder(title, detail)));
		for (const id of this.#keys.keys()) this.#show(id, image);
	}

	#update(): void {
		if (!this.#keys.size) return;
		const game = shown(), at = game.v["truck.world.placement"] ?? (game !== live ? [-31140, 0, -5500, 0.6] : undefined);
		if (!game.connected || !at) return this.#message("Carte", "jeu non connecté");
		if (this.#error) return this.#message("Carte", this.#error === "missing" ? "non installée" : "erreur, voir journal");
		if (this.#busySince) {
			if (Date.now() - this.#busySince < 20000) return;
			void this.#worker?.terminate();
			this.#worker = undefined;
		}

		// One picture per device; several decks take turns.
		const devices = [...new Set([...this.#keys.values()].map((k) => k.device))];
		this.#queue = this.#queue.filter((d) => devices.includes(d));
		if (!this.#queue.length) this.#queue = devices;
		const device = this.#queue.shift()!;
		const keys = [...this.#keys].filter(([, k]) => k.device === device);
		const left = Math.min(...keys.map(([, k]) => k.column)), top = Math.min(...keys.map(([, k]) => k.row));
		const columns = Math.max(...keys.map(([, k]) => k.column)) - left + 1, rows = Math.max(...keys.map(([, k]) => k.row)) - top + 1;
		const gap = globals.gap === false ? 0 : 26, step = KEY + gap;
		const width = columns * step - gap, height = rows * step - gap;
		const gaps: [number, number, number, number][] = [];
		if (gap) {
			for (let i = 1; i < columns; i++) gaps.push([i * step - gap, 0, i * step, height]);
			for (let i = 1; i < rows; i++) gaps.push([0, i * step - gap, width, i * step]);
		}
		const tiles: Tile[] = keys.map(([id, k]) => ({ id, x: (k.column - left) * step, y: (k.row - top) * step, w: KEY, h: KEY }));
		// The truck sits in the middle of a key, never behind the frame between two of them.
		const middle = (index: number): number => index * step + KEY / 2;
		const anchor: [number, number] = [middle(Math.floor((columns - 1) / 2)), middle(mapView.northUp ? Math.floor((rows - 1) / 2) : rows > 1 ? Math.floor(rows * 0.7) : 0)];
		const limit = game.v["truck.navigation.speed.limit"] ?? 0, job = game.job;
		// Before the trailer is picked up, the GPS leads to the sender.
		const side = job["cargo.loaded"] === false ? "source" : "destination";
		const request: MapRequest = {
			mapFile: mapFile(game.id === "ats" ? "usa.map" : "europe.map"), fonts: FONTS, tiles, scale: mapScale(game), navDistance: game.v["truck.navigation.distance"] ?? 0,
			target: job[`${side}.city.id`] && job[`${side}.company.id`] ? { city: job[`${side}.city.id`], company: job[`${side}.company.id`] } : undefined,
			view: { x: at[0], y: at[2], heading: at[3], zoom: mapView.zoom, northUp: mapView.northUp, width, height, anchor, gaps, limit: limit > 0 ? String(speedOf(game, prefs(), limit)) : undefined, speeding: speeding(game) === "crit" },
		};
		this.#busySince = Date.now();
		this.#getWorker().postMessage(request);
	}

	#getWorker(): Worker {
		if (this.#worker) return this.#worker;
		const worker = (this.#worker = new Worker(new URL("./map-worker.js", import.meta.url)));
		worker.on("message", (reply: MapReply) => {
			this.#busySince = 0;
			if (reply.error) {
				this.#error = reply.error;
				streamDeck.logger.error(`Map: ${reply.error}`);
				setTimeout(() => (this.#error = undefined), 10000);
			}
			for (const tile of reply.tiles) if (this.#keys.has(tile.id)) this.#show(tile.id, `data:image/png;base64,${tile.png}`);
		});
		worker.on("error", (e) => {
			streamDeck.logger.error(`Map worker: ${e}`);
			this.#busySince = 0;
			this.#worker = undefined;
		});
		return worker;
	}
}

// ---------------------------------------------------------------- dials

class DialsAction extends SingletonAction<DialSettings> {
	override readonly manifestId = `${ID}.dial`;
	readonly #states = new Map<string, DialState & { settings: DialSettings }>();

	#dial = (s: DialSettings) => DIALS[s.dial ?? "cruise"] ?? DIALS.cruise;

	override onWillAppear(ev: any): void {
		const action: DialAction<any> = ev.action, state = { settings: ev.payload.settings as DialSettings, index: 0, real: false, acknowledged: new Set<string>() };
		this.#states.set(action.id, state);
		slots.set(action.id, { last: "", draw: () => this.#dial(state.settings).face(context(), state.settings, state), send: (image) => action.setFeedback({ canvas: image }) });
		this.#describe(action, state.settings);
	}
	override onWillDisappear(ev: any): void {
		slots.delete(ev.action.id);
		this.#states.delete(ev.action.id);
	}
	override onDidReceiveSettings(ev: any): void {
		const state = this.#states.get(ev.action.id);
		if (!state) return;
		state.settings = ev.payload.settings;
		state.index = 0;
		this.#describe(ev.action, state.settings);
	}
	#describe(action: DialAction<any>, s: DialSettings): void {
		void action.setTriggerDescription(this.#dial(s).hints);
	}
	#run(ev: any, act: (s: DialState & { settings: DialSettings }) => void): void {
		const state = this.#states.get(ev.action.id);
		if (!state) return;
		act(state);
		refresh(ev.action.id);
	}
	override onDialRotate(ev: any): void {
		this.#run(ev, (s) => this.#dial(s.settings).rotate(live, ev.payload.ticks, s.settings, s));
	}
	override onDialDown(ev: any): void {
		this.#run(ev, (s) => this.#dial(s.settings).push?.(live, s.settings, s));
	}
	override onTouchTap(ev: any): void {
		this.#run(ev, (s) => this.#dial(s.settings).touch?.(live, s.settings, s));
	}
}

// ---------------------------------------------------------------- settings panel and startup

async function sendStatus(error?: string): Promise<void> {
	await streamDeck.ui.sendToPropertyInspector({ type: "status", games: await status(DLL), connected: live.connected, controls: live.inputReady, error: error ?? null });
}
streamDeck.ui.onSendToPlugin(async (ev: any) => {
	const command = ev.payload?.command;
	let error: string | undefined;
	try {
		if (command === "install") await install(DLL);
		if (command === "uninstall") await uninstall(DLL);
	} catch (e: any) {
		error = e.message;
	}
	await sendStatus(error);
});

streamDeck.settings.onDidReceiveGlobalSettings<Globals>((ev) => (globals = ev.settings));

function switchProfiles(enter: boolean): void {
	if (globals.autoSwitch === false) return;
	for (const device of streamDeck.devices) {
		if (device.type === 7 && device.isConnected) void streamDeck.profiles.switchToProfile(device.id, enter ? STRIP_PROFILE : undefined);
	}
}
streamDeck.system.onApplicationDidLaunch((ev) => {
	if (ev.application === "eurotrucks2.exe") haul.gameStarted();
	switchProfiles(true);
});
streamDeck.system.onApplicationDidTerminate((ev) => {
	if (ev.application === "eurotrucks2.exe") haul.gameStopped();
	switchProfiles(false);
});

for (const action of [new ControlAction(), new GaugeAction(), new MapAction(), new DialsAction(), new HaulAction()]) streamDeck.actions.registerAction(action);
live.on("connection", () => {
	streamDeck.logger.info(live.connected ? `Game connected (${live.id}, controls: ${live.inputReady})` : "Game disconnected");
	refresh();
});
live.start();
await streamDeck.connect();
globals = await streamDeck.settings.getGlobalSettings<Globals>();
