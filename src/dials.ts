import * as mdi from "@mdi/js";
import { TONES } from "./controls.js";
import type { Game } from "./game.js";
import { duration, gearName, hasJob, mapScale, METRICS, navMinutes, speeding, speedOf, speedUnit } from "./metrics.js";
import { DEFAULT_ZOOM, ZOOMS } from "./map/render.js";
import { type FaceContext, stripFace, tripFace } from "./render/faces.js";

export type DialSettings = { dial?: string; metrics?: string[]; feedback?: boolean };

/** Map view shared by the map keys and the zoom dial. */
export const mapView = { zoom: DEFAULT_ZOOM, northUp: false };
export const zoomBy = (steps: number): void => {
	mapView.zoom = Math.max(0, Math.min(ZOOMS.length - 1, mapView.zoom + steps));
};

export type DialState = { index: number; real: boolean; acknowledged: Set<string>; hold?: { input: string; timer: NodeJS.Timeout } };
export type Dial = {
	label: string;
	hints: { rotate: string; push: string; touch: string };
	face: (c: FaceContext, s: DialSettings, d: DialState) => string;
	rotate: (g: Game, ticks: number, s: DialSettings, d: DialState) => void;
	push?: (g: Game, s: DialSettings, d: DialState) => void;
	touch?: (g: Game, s: DialSettings, d: DialState) => void;
};

/** Holds an input while the dial keeps turning: suspensions and windows move as long as it is pressed. */
function hold(g: Game, d: DialState, input: string): void {
	if (d.hold && d.hold.input !== input) {
		clearTimeout(d.hold.timer);
		g.release(d.hold.input);
		d.hold = undefined;
	}
	if (d.hold) clearTimeout(d.hold.timer);
	else g.press(input);
	d.hold = {
		input,
		timer: setTimeout(() => {
			g.release(input);
			d.hold = undefined;
		}, 350),
	};
}
const each = (g: Game, ticks: number, up: string, down: string): void => g.tap(ticks > 0 ? up : down, Math.abs(ticks));
const wrap = (i: number, n: number): number => ((i % n) + n) % n;

const JOURNEY = ["trip", "eta", "delivery", "rest", "distance"];
export const GAUGES = ["fuel", "range", "adblue", "air", "water", "oilp", "braket", "damage"];
const SUSPENSIONS = [
	{ name: "arrière", icon: mdi.mdiTruckFlatbed, up: "rearsuspup", down: "rearsuspdwn" },
	{ name: "avant", icon: mdi.mdiCarLiftedPickup, up: "frontsuspup", down: "frontsuspdwn" },
	{ name: "remorque", icon: mdi.mdiTruckTrailer, up: "trlrsuspup", down: "trlrsuspdwn" },
];
const WINDOWS = [
	{ name: "gauche", up: "lwinclose", down: "lwinopen" },
	{ name: "droite", up: "rwinclose", down: "rwinopen" },
];

function metricStrip(c: FaceContext, id: string, d: DialState, count: number, flash: boolean): string {
	const m = METRICS[id] ?? METRICS.fuel, r = m.read(c.game, c.prefs, d.real);
	const blinking = !!r?.alert && !d.acknowledged.has(id) && c.now % 1000 < 600;
	return stripFace(c, {
		title: m.short, icon: m.icon, value: r?.value ?? "–", unit: r?.unit, sub: r?.sub, ratio: r?.ratio, dots: { count, index: wrap(d.index, count) },
		color: r?.level === "crit" ? TONES.red : r?.level === "warn" ? TONES.amber : undefined, fill: blinking ? "#b3221a" : undefined,
	}, flash);
}
const cycle = (list: (s: DialSettings) => string[]): Pick<Dial, "rotate" | "push" | "touch"> => ({
	rotate: (_g, ticks, s, d) => { d.index = wrap(d.index + ticks, list(s).length); },
	push: (_g, s, d) => { const id = list(s)[wrap(d.index, list(s).length)]; d.acknowledged.add(id); },
	touch: (_g, _s, d) => { d.real = !d.real; },
});
const gaugeList = (s: DialSettings): string[] => (s.metrics?.length ? s.metrics : GAUGES);

export const DIALS: Record<string, Dial> = {
	cruise: {
		label: "Régulateur de vitesse",
		hints: { rotate: "Vitesse de consigne", push: "Activer / couper", touch: "Reprendre" },
		rotate: (g, t) => each(g, t, "cruiectrlinc", "cruiectrldec"),
		push: (g) => g.tap("cruiectrl"),
		touch: (g) => g.tap("cruiectrlres"),
		face: (c, s) => {
			const g = c.game, set = g.v["truck.cruise_control"] ?? 0, speed = g.v["truck.speed"], level = speeding(g), limit = g.v["truck.navigation.speed.limit"] ?? 0;
			return stripFace(c, {
				title: "Régulateur", icon: mdi.mdiCarCruiseControl, color: set > 0 ? TONES.green : "#8d9aab", value: speed === undefined ? "–" : set > 0 ? String(speedOf(g, c.prefs, set)) : "off",
				unit: set > 0 ? speedUnit(g, c.prefs) : undefined, sub: speed === undefined ? undefined : `${speedOf(g, c.prefs, speed)}${limit > 0 ? ` / ${speedOf(g, c.prefs, limit)}` : ""}`,
				ratio: speed === undefined ? undefined : Math.min(1, Math.abs(speed) / (120 / 3.6)), fill: level === "crit" ? "#b3221a" : undefined,
			}, s.feedback !== false);
		},
	},
	gear: {
		label: "Boîte de vitesses",
		hints: { rotate: "Monter / descendre", push: "Point mort", touch: "Auto / manuel" },
		rotate: (g, t) => each(g, t, "gearup", "geardown"),
		push: (g) => g.tap("gear0"),
		touch: (g) => g.tap("transemi"),
		face: (c, s) => {
			const r = METRICS.rpm.read(c.game, c.prefs, false);
			return stripFace(c, { title: "Rapport", icon: mdi.mdiCarShiftPattern, value: gearName(c.game), sub: r ? `${r.value} tr/min` : undefined, ratio: r?.ratio, color: r?.level === "crit" ? TONES.red : r?.level === "warn" ? TONES.amber : undefined }, s.feedback !== false);
		},
	},
	retarder: {
		label: "Ralentisseur",
		hints: { rotate: "Plus / moins", push: "Frein moteur", touch: "Couper" },
		rotate: (g, t) => each(g, t, "retarderup", "retarderdown"),
		push: (g) => g.tap("engbraketog"),
		touch: (g) => g.tap("retarder0"),
		face: (c, s) => {
			const level = c.game.v["truck.brake.retarder"], steps = c.game.truck["retarder.steps"] || 0;
			return stripFace(c, { title: "Ralentisseur", icon: mdi.mdiCarBrakeRetarder, value: level === undefined ? "–" : level ? String(level) : "off", sub: c.game.v["truck.brake.motor"] ? "frein moteur" : undefined, ratio: steps ? (level ?? 0) / steps : undefined, steps: steps || undefined, color: level || c.game.v["truck.brake.motor"] ? TONES.green : "#8d9aab" }, s.feedback !== false);
		},
	},
	gauges: {
		label: "Instruments (au choix)",
		hints: { rotate: "Instrument suivant", push: "Acquitter l'alerte", touch: "Heure jeu / réelle" },
		...cycle(gaugeList),
		face: (c, s, d) => metricStrip(c, gaugeList(s)[wrap(d.index, gaugeList(s).length)], d, gaugeList(s).length, s.feedback !== false),
	},
	trip: {
		label: "Trajet",
		hints: { rotate: "Info suivante", push: "Acquitter l'alerte", touch: "Heure jeu / réelle" },
		...cycle(() => JOURNEY),
		face: (c, s, d) => {
			const id = JOURNEY[wrap(d.index, JOURNEY.length)], g = c.game;
			if (id !== "trip") return metricStrip(c, id, d, JOURNEY.length, s.feedback !== false);
			if (!hasJob(g)) return stripFace(c, { title: "Trajet", icon: mdi.mdiMapMarkerPath, value: "Pas de mission", dots: { count: JOURNEY.length, index: 0 }, color: "#8d9aab" });
			const planned = g.job["planned_distance.km"] || 0, left = (g.v["truck.navigation.distance"] ?? 0) / 1000;
			const km = METRICS.distance.read(g, c.prefs, false), eta = METRICS.eta.read(g, c.prefs, d.real), minutes = navMinutes(g);
			const line = [km && `${km.value} ${km.unit}`, minutes !== undefined && duration(d.real ? minutes / mapScale(g) : minutes), eta?.value].filter(Boolean).join(" · ");
			return tripFace(c, g.job["source.city"] ?? "", g.job["destination.city"], planned && left ? Math.max(0, Math.min(1, 1 - left / planned)) : 0, line);
		},
	},
	zoom: {
		label: "Zoom de la carte",
		hints: { rotate: "Zoomer", push: "Nord en haut / cap", touch: "Zoom par défaut" },
		rotate: (_g, t) => zoomBy(-t),
		push: () => { mapView.northUp = !mapView.northUp; },
		touch: () => { mapView.zoom = DEFAULT_ZOOM; },
		face: (c, s) => stripFace(c, { title: "Zoom carte", icon: mdi.mdiMagnify, value: `${ZOOMS.length - mapView.zoom}`, sub: mapView.northUp ? "nord en haut" : "cap en haut", ratio: 1 - mapView.zoom / (ZOOMS.length - 1) }, s.feedback !== false),
	},
	radio: {
		label: "Radio",
		hints: { rotate: "Volume", push: "Lecture / arrêt", touch: "Station suivante" },
		rotate: (g, t) => each(g, t, "radioup", "radiodown"),
		push: (g) => g.tap("radiotoggle"),
		touch: (g) => g.tap("radionext"),
		face: (c, s) => stripFace(c, { title: "Radio", icon: mdi.mdiRadio, value: "Volume", sub: "− / +" }, s.feedback !== false),
	},
	wipers: {
		label: "Essuie-glaces",
		hints: { rotate: "Vitesse", push: "Arrêter", touch: "Un cran de plus" },
		rotate: (g, t) => each(g, t, "wipers", "wipersback"),
		push: (g) => g.tap("wipers0"),
		touch: (g) => g.tap("wipers"),
		face: (c, s) => stripFace(c, { title: "Essuie-glaces", icon: mdi.mdiWiper, value: c.game.v["truck.wipers"] ? "Marche" : c.game.connected ? "Arrêt" : "–", color: c.game.v["truck.wipers"] ? TONES.green : "#8d9aab" }, s.feedback !== false),
	},
	suspension: {
		label: "Suspension",
		hints: { rotate: "Monter / descendre", push: "Hauteur de route", touch: "Arrière / avant / remorque" },
		rotate: (g, t, _s, d) => { const a = SUSPENSIONS[wrap(d.index, 3)]; hold(g, d, t > 0 ? a.up : a.down); },
		push: (g) => g.tap("suspreset"),
		touch: (_g, _s, d) => { d.index++; },
		face: (c, s, d) => { const a = SUSPENSIONS[wrap(d.index, 3)]; return stripFace(c, { title: "Suspension", icon: a.icon, value: a.name, dots: { count: 3, index: wrap(d.index, 3) } }, s.feedback !== false); },
	},
	windows: {
		label: "Vitres",
		hints: { rotate: "Fermer / ouvrir", push: "Gauche / droite", touch: "Gauche / droite" },
		rotate: (g, t, _s, d) => { const w = WINDOWS[wrap(d.index, 2)]; hold(g, d, t > 0 ? w.up : w.down); },
		push: (_g, _s, d) => { d.index++; },
		touch: (_g, _s, d) => { d.index++; },
		face: (c, s, d) => stripFace(c, { title: "Vitre", icon: mdi.mdiCarDoor, value: WINDOWS[wrap(d.index, 2)].name, dots: { count: 2, index: wrap(d.index, 2) } }, s.feedback !== false),
	},
};
