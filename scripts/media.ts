// Draws the pictures for the Marketplace page into docs/store.   npx tsx scripts/media.ts
// The keys shown on the thumbnail are the plugin's real drawings, with demo values.
import { Resvg } from "@resvg/resvg-js";
import fs from "node:fs";
import path from "node:path";
import { DIALS } from "../src/dials.js";
import { demoGame } from "../src/game.js";
import { MapData } from "../src/map/data.js";
import { renderMap } from "../src/map/render.js";
import { Router } from "../src/map/router.js";
import { controlFace, type FaceContext, gaugeFace } from "../src/render/faces.js";

const OUT = "docs/store", FONTS = "assets/fonts";
fs.mkdirSync(OUT, { recursive: true });
const fontFiles = fs.readdirSync(FONTS).filter((f) => f.endsWith(".ttf")).map((f) => path.join(FONTS, f));
const png = (svg: string, width: number): Buffer => new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Barlow Condensed" } }).render().asPng();

const NIGHT = "#10151c", YELLOW = "#ffd23f", ORANGE = "#ff8a2b", BLUE = "#28b4ff", GREEN = "#3ddc6e";
const box = (x: number, y: number, w: number, h: number, r: number, fill: string): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

/** Front of a truck whose grille is a deck: eight keys, and four dials on the bumper. Drawn in 512 x 512. */
function truck(body: string, dark: string, chrome: string): string {
	const keys = [BLUE, dark, dark, GREEN, dark, dark, BLUE, dark];
	const stack = (x: number): string => box(x, 52, 20, 320, 8, chrome) + box(x, 120, 20, 8, 0, dark) + box(x, 140, 20, 8, 0, dark);
	return box(118, 414, 70, 54, 12, chrome) + box(324, 414, 70, 54, 12, chrome) + stack(84) + stack(408) +
		box(40, 168, 32, 84, 12, body) + box(440, 168, 32, 84, 12, body) + box(64, 184, 60, 13, 0, body) + box(388, 184, 60, 13, 0, body) +
		`<path d="M150 100L176 44Q180 36 190 36H322Q332 36 336 44L362 100Z" fill="${body}"/>` + [212, 256, 300].map((x) => box(x - 13, 58, 26, 10, 5, dark)).join("") +
		`<path d="M112 372V118Q112 90 140 90H372Q400 90 400 118V372Z" fill="${body}"/>` +
		`<path d="M140 124H372L382 208Q382 220 370 220H142Q130 220 130 208Z" fill="${dark}"/><path d="M212 220Q214 188 252 176T292 124" fill="none" stroke="${BLUE}" stroke-width="22"/>` +
		box(120, 106, 272, 22, 8, chrome) +
		keys.map((c, i) => box(142 + (i % 4) * 59, 236 + Math.floor(i / 4) * 59, 51, 51, 11, c)).join("") +
		box(72, 360, 368, 72, 22, chrome) + [136, 216, 296, 376].map((x) => `<circle cx="${x}" cy="396" r="21" fill="${dark}"/><circle cx="${x}" cy="396" r="21" fill="none" stroke="${body}" stroke-width="6"/>`).join("");
}
const icon = (back: string, body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${back}"/>${body}</svg>`;
const nav = (x: number, y: number, s: number, fill: string, edge: string): string => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -30L24 26L0 14L-24 26Z" fill="${fill}" stroke="${edge}" stroke-width="5" stroke-linejoin="round"/>`;

const icons = {
	"icon-1-truck": icon(NIGHT, truck(ORANGE, NIGHT, "#566579")),
	"icon-2-truck-blue": icon("#1279c4", truck("#ffffff", NIGHT, "#0b3f69")),
	"icon-3-route": icon(NIGHT, box(66, 66, 380, 380, 76, "#1d2733") + `<clipPath id="k"><rect x="66" y="66" width="380" height="380" rx="76"/></clipPath><g clip-path="url(#k)"><path d="M40 210H200Q256 210 256 154V40M256 210Q360 220 480 150" fill="none" stroke="#66768b" stroke-width="22"/><path d="M170 470C170 340 330 350 330 236C330 170 300 130 306 40" fill="none" stroke="#073a5c" stroke-width="72"/><path d="M170 470C170 340 330 350 330 236C330 170 300 130 306 40" fill="none" stroke="${BLUE}" stroke-width="46"/></g>` + nav(253, 312, 3.1, YELLOW, NIGHT)),
};
for (const [name, svg] of Object.entries(icons)) fs.writeFileSync(path.join(OUT, `${name}.png`), png(svg, 288));

// ---------------------------------------------------------------- thumbnail (1920 x 960)

const KEY = 190, GAP = 24, SCALE = KEY / 144, X = 948, Y = 150;
const game = demoGame();
Object.assign(game.v, { "truck.speed": 84 / 3.6, "truck.engine.rpm": 1250, "truck.light.rblinker": true });
const c: FaceContext = { game, prefs: { units: "metric", clock: "24" }, demo: false, now: 700 };
const picture = (svg: string, x: number, y: number, w: number, h: number, r: number): string => {
	const id = `c${x}-${y}`.replaceAll(".", "_");
	return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath><image clip-path="url(#${id})" x="${x}" y="${y}" width="${w}" height="${h}" href="data:image/png;base64,${png(svg, w * 2).toString("base64")}"/>`;
};
const at = (column: number, row: number): [number, number] => [X + column * (KEY + GAP), Y + row * (KEY + GAP)];

const data = new MapData(path.join(process.env.LOCALAPPDATA!, "TruckDeck", "maps", "europe.map"));
const start = { x: -28311, y: 4357, heading: -0.4471 }, gap = GAP / SCALE, side = 288 + gap;
const route = new Router(data).find(start.x, start.y, start.heading, 1, data.companies.filter((k) => k.city === "lyon").map((k) => k.n), "fastest");
if (!route) throw new Error("no route");
// A motorway junction a little after the start.
const spot = Math.floor((route.points.length / 2) * 0.12), [px, py, nx, ny] = route.points.slice(spot * 2, spot * 2 + 4);
const map = renderMap(data, { x: px, y: py, heading: Math.atan2(px - nx, py - ny) / (2 * Math.PI), zoom: 5, northUp: false, width: side, height: side, anchor: [144 + gap + 72, 144 + gap + 72], gaps: [[144, 0, 144 + gap, side], [0, 144, side, 144 + gap]], limit: "90", route, routeFrom: spot });
const mapKey = (column: number, row: number): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${column * (144 + gap)} ${row * (144 + gap)} 144 144">${map}</svg>`;

const plain = { labelSize: "none" };
const faces: [number, number, string][] = [
	[0, 0, mapKey(0, 0)], [1, 0, mapKey(1, 0)], [0, 1, mapKey(0, 1)], [1, 1, mapKey(1, 1)],
	[2, 0, gaugeFace(c, plain, "speed", false, false)], [3, 0, gaugeFace(c, { ...plain, style: "ring" }, "rest", false, false)],
	[2, 1, controlFace(c, { ...plain, control: "rblinker" }, false)], [3, 1, controlFace(c, { ...plain, control: "light" }, false)],
];
const width = 4 * KEY + 3 * GAP, stripY = Y + 2 * KEY + GAP + 34, cell = width / 4;
const dial = (id: string, index = 0): string => DIALS[id].face(c, {}, { index, real: false, acknowledged: new Set() });
const text = (x: number, y: number, value: string, size: number, color: string, weight = 600): string => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${value}</text>`;
const thumbnail = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 960" font-family="Barlow Condensed">
<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17212d"/><stop offset="1" stop-color="#0a0e13"/></linearGradient></defs>
<rect width="1920" height="960" fill="url(#b)"/>
<path d="M-60 900C300 860 330 700 700 760S1200 1010 1980 820" fill="none" stroke="#1f2c3a" stroke-width="90"/><path d="M-60 900C300 860 330 700 700 760S1200 1010 1980 820" fill="none" stroke="#2f4256" stroke-width="5" stroke-dasharray="46 38"/>
<g transform="translate(90 72) scale(.64)">${truck(ORANGE, NIGHT, "#566579")}</g>
${text(112, 548, "TruckDeck", 186, "#ffffff", 700)}
${text(116, 624, "Your truck dashboard on Stream Deck +", 48, "#c3ccd6")}
${text(116, 684, "Euro Truck Simulator 2 · American Truck Simulator", 36, BLUE)}
<rect x="${X - 46}" y="${Y - 46}" width="${width + 92}" height="752" rx="64" fill="#05070a" stroke="#2b3644" stroke-width="3"/>
${faces.map(([column, row, svg]) => picture(svg, ...at(column, row), KEY, KEY, 22)).join("")}
${["cruise", "gear", "retarder", "trip"].map((id, i) => picture(dial(id), X + i * cell, stripY, cell, cell / 2, 0)).join("")}
${[0, 1, 2, 3].map((i) => { const x = X + (i + 0.5) * cell, y = stripY + cell / 2 + 76; return `<circle cx="${x}" cy="${y}" r="48" fill="#1b232d" stroke="#3a4655" stroke-width="4"/><circle cx="${x}" cy="${y}" r="34" fill="#232d39"/><rect x="${x - 3}" y="${y - 42}" width="6" height="20" rx="3" fill="#8d9aab"/>`; }).join("")}
</svg>`;
fs.writeFileSync(path.join(OUT, "thumbnail.png"), png(thumbnail, 1920));
process.exit(0);
