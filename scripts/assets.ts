// Generates what the manifest and the settings panel need from the plugin's own catalogues.
import * as mdi from "@mdi/js";
import fs from "node:fs";
import path from "node:path";
import { CONTROLS } from "../src/controls.js";
import { DEFAULT_KEYS, HAUL_FUNCTIONS, KEYS } from "../src/haulmp.js";
import { DIALS, GAUGES } from "../src/dials.js";
import { METRICS } from "../src/metrics.js";
import { svgToPng, useFonts } from "../src/render/raster.js";

const root = process.argv[2];
useFonts(path.join(root, "fonts"));
const imgs = path.join(root, "imgs");
fs.mkdirSync(imgs, { recursive: true });
const glyph = (d: string, size: number, color = "#ffffff"): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${d}" fill="${color}"/></svg>`;
fs.writeFileSync(path.join(imgs, "category.svg"), glyph(mdi.mdiTruck, 28));
for (const [name, icon] of Object.entries({ control: mdi.mdiSteering, gauge: mdi.mdiSpeedometer, map: mdi.mdiMap, dial: mdi.mdiKnob, haulmp: mdi.mdiAccountGroup })) {
	fs.writeFileSync(path.join(imgs, `${name}.svg`), glyph(icon, 20));
	fs.writeFileSync(path.join(imgs, `${name}-key.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="#10151c"/><path transform="translate(38 38) scale(2.84)" d="${icon}" fill="#8d9aab"/></svg>`);
}
const logo = (size: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256"><rect width="256" height="256" rx="48" fill="#10151c"/><path d="M58 206C58 150 104 156 118 122C128 96 104 78 122 40" fill="none" stroke="#073a5c" stroke-width="34" stroke-linecap="round"/><path d="M58 206C58 150 104 156 118 122C128 96 104 78 122 40" fill="none" stroke="#28b4ff" stroke-width="20" stroke-linecap="round"/><path transform="translate(92 100) scale(5.6)" d="${mdi.mdiTruck}" fill="#ffd23f"/></svg>`;
fs.writeFileSync(path.join(imgs, "plugin.png"), svgToPng(logo(256)));
fs.writeFileSync(path.join(imgs, "plugin@2x.png"), svgToPng(logo(512)));

const arrow: Record<string, string> = { up: " ▲", down: " ▼", next: " ▶", previous: " ◀" };
const catalog = {
	controls: Object.entries(CONTROLS).map(([id, c]) => [id, c.label + (arrow[c.badge ?? ""] ?? (["radioup"].includes(id) ? " +" : id === "radiodown" ? " −" : "")), c.group]),
	metrics: Object.entries(METRICS).map(([id, m]) => [id, m.label, m.group]),
	defaultGauges: GAUGES,
	haulmp: Object.entries(HAUL_FUNCTIONS).map(([id, f]) => [id, f.label]),
	haulKeys: Object.keys(KEYS),
	haulDefaults: DEFAULT_KEYS,
	dials: Object.entries(DIALS).map(([id, d]) => [id, d.label, d.hints]),
};
fs.writeFileSync(path.join(root, "ui", "catalog.js"), `const CATALOG = ${JSON.stringify(catalog)};\n`);
