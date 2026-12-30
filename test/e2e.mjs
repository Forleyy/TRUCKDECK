// Safe while playing: the test DLL and the plugin talk on their own port, and no key is ever typed.
// Full chain without hardware nor game: fake Stream Deck <-> real plugin <-> real DLL <-> fake game.
//   node test/e2e.mjs [page index] [picture.png] [x,z,heading | demo]  (exits with 1 when a check fails)
// "demo" runs without the game, with the demo mode turned on.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";

const root = path.resolve(process.env.TRUCKDECK_PLUGIN ?? "com.truckdeck.ets2.sdPlugin");
const zip = fs.readFileSync(path.join(root, "profiles", "TruckDeck +.streamDeckProfile"));
const zlib = await import("node:zlib");
const pages = [];
for (let o = 0; zip.readUInt32LE(o) === 0x04034b50; ) {
	const size = zip.readUInt32LE(o + 18), name = zip.readUInt16LE(o + 26);
	const json = JSON.parse(zlib.inflateRawSync(zip.subarray(o + 30 + name, o + 30 + name + size)));
	if (json.Controllers?.[0].Actions) pages.push(json.Controllers);
	o += 30 + name + size;
}
const page = pages[Number(process.argv[2] ?? 0)];
// Calais to Lyon, like the fake game's job.
const demo = process.argv[4] === "demo";
const game = demo ? undefined : spawn("native/build/fakegame.exe", ["native/build/truckdeck-test.dll", "13", ...(process.argv[4] ?? "-28311,4357,-0.4471").split(",")]);
let log = "";
game?.stdout.on("data", (d) => (log += d));

const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
await new Promise((r) => wss.on("listening", r));
const info = { application: { font: "", language: "fr", platform: "windows", platformVersion: "11", version: "7.6.1" }, colors: {}, devicePixelRatio: 1, devices: [{ id: "D", name: "SD+", size: { columns: 4, rows: 2 }, type: 7 }], plugin: { uuid: "com.truckdeck.ets2", version: "1.0.0.0" } };
const home = fs.mkdtempSync(path.join(os.tmpdir(), "truckdeck-"));
for (const [file, content] of Object.entries({
	"HaulMP/HaulMP.exe": "", "HaulMP/ui-settings.ini": "[cb]\ncbch=16\n", "Roaming/HaulMP/settings.json": '{"selectedServer": "Server 1"}',
	"Documents/Euro Truck Simulator 2/game.log.txt": "00:00:11.264 : loading 'haulmp-telemetry' 'x'\n",
})) { fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true }); fs.writeFileSync(path.join(home, file), content); }
const plugin = spawn(process.execPath, [path.join(root, "bin/plugin.js"), "-port", wss.address().port, "-pluginUUID", "U", "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)], { cwd: root, env: { ...process.env, TRUCKDECK_TEST_HOME: home, TRUCKDECK_PORT: "45211" } });
let errors = "";
plugin.stderr.on("data", (d) => (errors += d));
plugin.stdout.on("data", (d) => (errors += d));

const images = new Map(), counts = new Map(), contexts = [];
const profileSwitches = [], urls = [], alerts = [];
wss.on("connection", (ws) => {
	const send = (event, extra) => ws.send(JSON.stringify({ event, ...extra }));
	ws.on("message", (raw) => {
		const m = JSON.parse(raw);
		if (m.event === "registerPlugin") {
			send("deviceDidConnect", { device: "D", deviceInfo: info.devices[0] });
			for (const [k, controller] of page.entries()) for (const [at, a] of Object.entries(controller.Actions)) {
				const [column, row] = at.split(",").map(Number), type = controller.Type;
				const c = { action: a.UUID, context: `${type}${at}`, device: "D", base: { controller: type, coordinates: { column, row }, isInMultiAction: false, settings: a.Settings, resources: {} } };
				contexts.push(c);
				send("willAppear", { action: c.action, context: c.context, device: "D", payload: { ...c.base, state: 0 } });
			}
			setTimeout(() => {
				const fire = (event, context, extra = {}) => { const c = contexts.find((x) => x.context === context); send(event, { action: c.action, context, device: "D", payload: { ...c.base, ...extra } }); };
				send("applicationDidLaunch", { payload: { application: "eurotrucks2.exe" } });
				for (const c of contexts.filter((x) => x.context.startsWith("Keypad"))) { fire("keyDown", c.context, { state: 0 }); setTimeout(() => fire("keyUp", c.context, { state: 0 }), 90); }
				contexts.filter((x) => x.context.startsWith("Encoder")).forEach((c, i) => {
					setTimeout(() => fire("dialRotate", c.context, { ticks: i % 2 ? -1 : 2, pressed: false }), 400);
				});
			}, 4500);
		}
		if (m.event === "getGlobalSettings") send("didReceiveGlobalSettings", { id: m.id, payload: { settings: { demo } } });
		const image = m.event === "setImage" ? m.payload.image : m.event === "setFeedback" ? m.payload.canvas : undefined;
		if (image) { images.set(m.context, image); counts.set(m.context, (counts.get(m.context) ?? 0) + 1); }
		if (m.event === "openUrl") urls.push(m.payload.url);
		if (m.event === "showAlert") alerts.push(m.context);
		if (m.event === "switchToProfile") profileSwitches.push(m.payload.profile);
	});
});

setTimeout(async () => {
	plugin.kill();
	fs.rmSync(home, { recursive: true, force: true });
	game?.kill();
	const inputs = [...log.matchAll(/input (\w+) = 1/g)].map((m) => m[1]);
	const releases = [...log.matchAll(/input (\w+) = 0/g)].map((m) => m[1]);
	console.log("inputs received by the game:", inputs.join(" "));
	console.log("images:", [...counts].map(([k, v]) => `${k}:${v}`).join(" "));
	console.log("opened:", urls.join(" "), "alerts:", alerts.join(" "));
	console.log("profile switches:", profileSwitches);
	const failures = [];
	if (images.size !== contexts.length) failures.push(`only ${images.size}/${contexts.length} keys drawn`);
	if (demo) contexts.forEach((c) => delete c.base.settings.control);
	if (inputs.length !== releases.length) failures.push("an input was left pressed");
	for (const c of contexts) { const w = c.base.settings.control; if (w && !inputs.includes(w)) failures.push(`${w} never reached the game`); }
	if (!profileSwitches.length) failures.push("no profile switch");
	if (errors) failures.push(errors.slice(0, 1500));
	if (process.argv[3]) {
		const at = (c) => { const { column, row } = c.base.coordinates; return c.base.controller === "Keypad" ? [20 + column * 180, 16 + row * 170, 144, 144] : [column * 178, 362, 178, 89]; };
		const { Resvg } = await import("@resvg/resvg-js");
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="724" height="466"><rect width="100%" height="100%" fill="#26282b"/>${contexts.filter((c) => images.has(c.context)).map((c) => { const [x, y, w, h] = at(c); return `<image x="${x}" y="${y}" width="${w}" height="${h}" href="${images.get(c.context)}"/>`; }).join("")}</svg>`;
		fs.writeFileSync(process.argv[3], new Resvg(svg).render().asPng());
	}
	console.log(failures.length ? "FAILED\n- " + failures.join("\n- ") : "OK");
	process.exit(failures.length ? 1 : 0);
}, 6800);
