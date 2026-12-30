// Writes the Stream Deck + profile bundled with the plugin.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";

const root = process.argv[2], ID = "com.truckdeck.ets2";
const version = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).Version;

const control = (id) => ["control", "Commande de jeu", { control: id }];
const gauge = (style, ...metrics) => ["gauge", "Instrument", { style, metrics }];
const dial = (id) => ["dial", "Molette", { dial: id }];
const haul = (fn, more) => ["haulmp", "HaulMP", { fn, ...more }];
const map = ["map", "Carte GPS", {}];

/** Eight keys (two rows of four) then four dials. */
const PAGES = [
	["Conduite", [gauge("arc", "speed"), gauge("ring", "rest"), control("parkingbrake"), control("engine"), control("lblinker"), control("flasher4way"), control("rblinker"), control("light")], ["cruise", "gear", "retarder", "trip"]],
	["Carte", Array(8).fill(map), ["zoom", "trip", "gauges", "cruise"]],
	["Feux et cabine", [control("light"), control("hblight"), control("lighthorn"), control("beacon"), control("horn"), control("airhorn"), control("cabinlight"), control("showmirrors")], ["wipers", "windows", "radio", "cruise"]],
	["Remorque", [control("attach"), control("diflock"), control("liftaxle"), control("liftaxlet"), control("geardrive"), control("gear0"), control("gearreverse"), control("trailerbrake")], ["suspension", "gear", "retarder", "gauges"]],
	["Instruments", [gauge("arc", "rpm"), gauge("arc", "fuel", "range", "consumption"), gauge("arc", "water", "oilt", "oilp"), gauge("arc", "air", "braket"), gauge("arc", "damage", "truckdmg", "trailerdmg", "cargodmg"), gauge("digital", "delivery"), gauge("digital", "eta"), gauge("digital", "income", "expenses")], ["trip", "gauges", "cruise", "retarder"]],
	["Vues et jeu", [control("cam1"), control("cam2"), control("cam3"), control("camcycle"), control("activate"), control("navmap"), control("quicksave"), control("screenshot")], ["radio", "windows", "wipers", "trip"]],
	// Shared chat is English only on HaulMP.
	["HaulMP", [haul("session"), haul("tablet"), haul("cb"), haul("chat"), haul("message", { text: "Thanks!" }), haul("message", { text: "Sorry!" }), haul("report"), haul("map")], ["cruise", "trip", "radio", "gauges"]],
];

// Identifiers are derived from names so that rebuilding gives the same profile.
const uuid = (name) => { const h = crypto.createHash("sha1").update(`${ID}/${name}`).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const entry = (where, [kind, name, settings]) => ({
	ActionID: uuid(where), LinkedTitle: true, Name: name, Plugin: { Name: "TruckDeck", UUID: ID, Version: version }, Resources: null, Settings: settings, State: 0, States: [{}], UUID: `${ID}.${kind}`,
});
const place = (page, kind, items) => Object.fromEntries(items.map((item, i) => [`${i % 4},${Math.floor(i / 4)}`, entry(`${page}/${kind}/${i}`, item)]));

const files = {}, profile = `Profiles/${uuid("profile").toUpperCase()}.sdProfile`;
const pageFile = (name, keys, dials) => {
	files[`${profile}/Profiles/${uuid(name).toUpperCase()}/manifest.json`] = { Controllers: [{ Actions: keys, Type: "Keypad" }, { Actions: dials, Type: "Encoder" }], Icon: "", Name: "" };
	return uuid(name);
};
const pages = PAGES.map(([name, keys, dials]) => pageFile(name, place(name, "key", keys), place(name, "dial", dials.map(dial))));
files["package.json"] = { AppVersion: "7.3.0.22513", DeviceModel: "20GBD9901", DeviceSettings: null, FormatVersion: 1, OSType: "Windows", OSVersion: "10.0.26200", RequiredPlugins: [ID] };
files[`${profile}/manifest.json`] = {
	Device: { Model: "20GBD9901", UUID: "" }, Name: "TruckDeck +",
	Pages: { Current: "00000000-0000-0000-0000-000000000000", Default: pageFile("default", null, null), Pages: pages }, Version: "3.0",
};

const local = [], central = [];
let offset = 0;
for (const [name, content] of Object.entries(files)) {
	const raw = Buffer.from(JSON.stringify(content)), data = zlib.deflateRawSync(raw), file = Buffer.from(name);
	const common = Buffer.alloc(26);
	common.writeUInt16LE(20, 0); common.writeUInt16LE(0x800, 2); common.writeUInt16LE(8, 4); common.writeUInt16LE(0x5c21, 8);
	common.writeUInt32LE(zlib.crc32(raw), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(raw.length, 18); common.writeUInt16LE(file.length, 22);
	local.push(Buffer.from("PK\x03\x04", "latin1"), common, file, data);
	const tail = Buffer.alloc(14);
	tail.writeUInt32LE(offset, 10);
	central.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail.subarray(0, 14), file);
	offset += 30 + file.length + data.length;
}
const directory = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(files).length;
end.write("PK\x05\x06", 0, "latin1"); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
fs.mkdirSync(path.join(root, "profiles"), { recursive: true });
fs.writeFileSync(path.join(root, "profiles", "TruckDeck +.streamDeckProfile"), Buffer.concat([...local, directory, end]));
