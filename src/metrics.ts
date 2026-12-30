import * as mdi from "@mdi/js";
import type { Game } from "./game.js";

export type Prefs = { units: "auto" | "metric" | "imperial"; clock: "24" | "12" };
export type Level = "ok" | "warn" | "crit";
export type Reading = {
	value: string;
	unit?: string;
	sub?: string;
	/** 0..1 position on the gauge. */
	ratio?: number;
	level?: Level;
	/** The reading asks for attention: it blinks until acknowledged. */
	alert?: boolean;
	text?: boolean;
};
export type Metric = { label: string; short: string; group: string; icon: string; timer?: boolean; read: (g: Game, p: Prefs, real: boolean) => Reading | undefined };

const NONE = "–";
const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const imperial = (g: Game, p: Prefs): boolean => (p.units === "auto" ? g.id === "ats" : p.units === "imperial");
const group = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, " ");
export const mapScale = (g: Game): number => (g.id === "ats" ? 20 : 19);
export const money = (g: Game, n: number): string => (g.id === "ats" ? `$${group(n)}` : `${group(n)} €`);

export function speedOf(g: Game, p: Prefs, ms: number): number {
	return Math.round(Math.abs(ms) * (imperial(g, p) ? 2.236936 : 3.6));
}
export const speedUnit = (g: Game, p: Prefs): string => (imperial(g, p) ? "mph" : "km/h");
const distance = (g: Game, p: Prefs, km: number): { value: string; unit: string } => {
	const d = imperial(g, p) ? km * 0.621371 : km;
	return { value: d < 10 ? d.toFixed(1).replace(".", ",") : group(d), unit: imperial(g, p) ? "mi" : "km" };
};

const pad = (n: number): string => String(n).padStart(2, "0");
export function duration(minutes: number): string {
	const m = Math.max(0, Math.round(minutes)), h = Math.floor(m / 60);
	return h >= 48 ? `${Math.floor(h / 24)}j ${pad(h % 24)}h` : `${h}h${pad(m % 60)}`;
}
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
function clock(h: number, m: number, p: Prefs): string {
	return p.clock === "12" ? `${h % 12 || 12}:${pad(m)}${h < 12 ? "a" : "p"}` : `${pad(h)}:${pad(m)}`;
}
const gameClock = (minutes: number, p: Prefs): string => clock(Math.floor(minutes / 60) % 24, Math.floor(minutes) % 60, p);
const gameDay = (minutes: number): string => DAYS[Math.floor(minutes / 1440) % 7];

/** Speeding tolerance before the display turns red: the game fines well above the limit. */
export function speeding(g: Game): Level {
	const limit = g.v["truck.navigation.speed.limit"] ?? 0, speed = Math.abs(g.v["truck.speed"] ?? 0);
	if (limit <= 0 || speed <= limit + 1 / 3.6) return "ok";
	return speed > limit + 5 / 3.6 ? "crit" : "warn";
}

export const hasJob = (g: Game): boolean => !!g.job["destination.city"];
/** In-game minutes left on the GPS. */
export const navMinutes = (g: Game): number | undefined => (g.v["truck.navigation.time"] > 0 ? g.v["truck.navigation.time"] / 60 : undefined);
/** In-game minutes before the delivery deadline. */
function deadline(g: Game): number | undefined {
	const at = g.job["delivery.time"];
	return hasJob(g) && at > 0 && at < 4e9 && g.v["game.time"] !== undefined ? at - g.v["game.time"] : undefined;
}
const truckDamage = (g: Game): number | undefined =>
	g.v["truck.wear.engine"] === undefined ? undefined : Math.max(...["engine", "transmission", "cabin", "chassis", "wheels"].map((k) => g.v[`truck.wear.${k}`] ?? 0));
const trailerDamage = (g: Game): number | undefined =>
	g.v["trailer.connected"] ? Math.max(...["body", "chassis", "wheels"].map((k) => g.v[`trailer.wear.${k}`] ?? 0)) : undefined;
const cargoDamage = (g: Game): number | undefined => (hasJob(g) ? g.v["job.cargo.damage"] : undefined);
const damage = (n: number | undefined, sub?: string): Reading | undefined =>
	n === undefined ? undefined : { value: (n * 100).toFixed(n < 0.1 ? 1 : 0).replace(".", ","), unit: "%", ratio: clamp(n), level: n >= 0.1 ? "crit" : n >= 0.05 ? "warn" : "ok", sub };

function pressure(g: Game, p: Prefs, psi: number | undefined, max: number, low: boolean, critical = low): Reading | undefined {
	if (psi === undefined) return undefined;
	return { value: imperial(g, p) ? String(Math.round(psi)) : (psi / 14.5038).toFixed(1).replace(".", ","), unit: imperial(g, p) ? "psi" : "bar", ratio: clamp(psi / max), level: critical ? "crit" : low ? "warn" : "ok" };
}
function temperature(g: Game, p: Prefs, c: number | undefined, max: number, hot: number, warning = false): Reading | undefined {
	if (c === undefined) return undefined;
	return { value: String(Math.round(imperial(g, p) ? c * 1.8 + 32 : c)), unit: imperial(g, p) ? "°F" : "°C", ratio: clamp(c / max), level: warning || c >= hot * 1.15 ? "crit" : c >= hot ? "warn" : "ok" };
}
function volume(g: Game, p: Prefs, litres: number | undefined, capacity: number | undefined, warning: boolean): Reading | undefined {
	if (litres === undefined) return undefined;
	const ratio = capacity ? clamp(litres / capacity) : undefined;
	return { value: String(Math.round(imperial(g, p) ? litres / 3.78541 : litres)), unit: imperial(g, p) ? "gal" : "L", ratio, sub: ratio === undefined ? undefined : `${Math.round(ratio * 100)} %`, level: warning ? "crit" : ratio !== undefined && ratio < 0.2 ? "warn" : "ok" };
}

const M = "Moteur et conduite", F = "Fluides et pressions", J = "Trajet", X = "Dégâts";

export const METRICS: Record<string, Metric> = {
	speed: {
		label: "Vitesse et limitation", short: "Vitesse", group: M, icon: mdi.mdiSpeedometer,
		read: (g, p) => {
			if (g.v["truck.speed"] === undefined) return undefined;
			const limit = g.v["truck.navigation.speed.limit"] ?? 0;
			return { value: String(speedOf(g, p, g.v["truck.speed"])), unit: speedUnit(g, p), ratio: clamp(Math.abs(g.v["truck.speed"]) / (120 / 3.6)), level: speeding(g), sub: limit > 0 ? `max ${speedOf(g, p, limit)}` : undefined };
		},
	},
	cruise: {
		label: "Vitesse du régulateur", short: "Régulateur", group: M, icon: mdi.mdiCarCruiseControl,
		read: (g, p) => (g.v["truck.speed"] === undefined ? undefined : g.v["truck.cruise_control"] > 0 ? { value: String(speedOf(g, p, g.v["truck.cruise_control"])), unit: speedUnit(g, p) } : { value: "off" }),
	},
	rpm: {
		label: "Régime et rapport", short: "Régime", group: M, icon: mdi.mdiGauge,
		read: (g) => {
			const rpm = g.v["truck.engine.rpm"], max = g.truck["rpm.limit"] || 2500;
			return rpm === undefined ? undefined : { value: group(Math.round(rpm / 10) * 10), unit: "tr/min", ratio: clamp(rpm / max), level: rpm > max * 0.92 ? "crit" : rpm > max * 0.8 ? "warn" : "ok", sub: `rapport ${gearName(g)}` };
		},
	},
	gear: { label: "Rapport engagé", short: "Rapport", group: M, icon: mdi.mdiCarShiftPattern, read: (g) => (g.v["truck.displayed.gear"] === undefined ? undefined : { value: gearName(g), sub: `${group(Math.round((g.v["truck.engine.rpm"] ?? 0) / 10) * 10)} tr/min` }) },
	odometer: { label: "Compteur kilométrique", short: "Compteur", group: M, icon: mdi.mdiCounter, read: (g, p) => (g.v["truck.odometer"] === undefined ? undefined : distance(g, p, g.v["truck.odometer"])) },

	fuel: { label: "Carburant", short: "Carburant", group: F, icon: mdi.mdiGasStation, read: (g, p) => volume(g, p, g.v["truck.fuel.amount"], g.truck["fuel.capacity"], g.v["truck.fuel.warning"]) },
	range: {
		label: "Autonomie", short: "Autonomie", group: F, icon: mdi.mdiMapMarkerDistance,
		read: (g, p) => {
			const km = g.v["truck.fuel.range"];
			if (km === undefined) return undefined;
			const left = (g.v["truck.navigation.distance"] ?? 0) / 1000;
			return { ...distance(g, p, km), level: g.v["truck.fuel.warning"] ? "crit" : left > 0 && km < left ? "warn" : "ok", sub: left > 0 && km < left ? "plein à prévoir" : undefined };
		},
	},
	consumption: {
		label: "Consommation moyenne", short: "Conso", group: F, icon: mdi.mdiFuel,
		read: (g, p) => {
			const c = g.v["truck.fuel.consumption.average"];
			return !(c > 0) ? undefined : imperial(g, p) ? { value: (2.35215 / c).toFixed(1), unit: "mpg" } : { value: (c * 100).toFixed(1).replace(".", ","), unit: "L/100" };
		},
	},
	adblue: { label: "AdBlue", short: "AdBlue", group: F, icon: mdi.mdiWater, read: (g, p) => volume(g, p, g.v["truck.adblue"], g.truck["adblue.capacity"], g.v["truck.adblue.warning"]) },
	air: { label: "Pression d'air des freins", short: "Air freins", group: F, icon: mdi.mdiCarBrakeLowPressure, read: (g, p) => pressure(g, p, g.v["truck.brake.air.pressure"], 150, g.v["truck.brake.air.pressure.warning"], g.v["truck.brake.air.pressure.emergency"]) },
	oilp: { label: "Pression d'huile", short: "Huile", group: F, icon: mdi.mdiOil, read: (g, p) => pressure(g, p, g.v["truck.oil.pressure"], 100, g.v["truck.oil.pressure.warning"]) },
	oilt: { label: "Température d'huile", short: "Temp. huile", group: F, icon: mdi.mdiOilTemperature, read: (g, p) => temperature(g, p, g.v["truck.oil.temperature"], 150, 115) },
	water: { label: "Température d'eau", short: "Temp. eau", group: F, icon: mdi.mdiCoolantTemperature, read: (g, p) => temperature(g, p, g.v["truck.water.temperature"], 130, 100, g.v["truck.water.temperature.warning"]) },
	braket: { label: "Température des freins", short: "Temp. freins", group: F, icon: mdi.mdiCarBrakeTemperature, read: (g, p) => temperature(g, p, g.v["truck.brake.temperature"], 400, 220) },
	battery: { label: "Tension de batterie", short: "Batterie", group: F, icon: mdi.mdiCarBattery, read: (g) => (g.v["truck.battery.voltage"] === undefined ? undefined : { value: g.v["truck.battery.voltage"].toFixed(1).replace(".", ","), unit: "V", ratio: clamp((g.v["truck.battery.voltage"] - 18) / 12), level: g.v["truck.battery.voltage.warning"] ? "crit" : "ok" }) },

	distance: { label: "Distance restante", short: "Distance", group: J, icon: mdi.mdiMapMarkerPath, read: (g, p) => (g.v["truck.navigation.distance"] > 0 ? { ...distance(g, p, g.v["truck.navigation.distance"] / 1000), sub: hasJob(g) ? g.job["destination.city"] : undefined } : undefined) },
	eta: {
		label: "Heure d'arrivée", short: "Arrivée", group: J, icon: mdi.mdiFlagCheckered, timer: true,
		read: (g, p, real) => {
			const left = navMinutes(g), now = g.v["game.time"];
			if (left === undefined || now === undefined) return undefined;
			if (real) {
				const at = new Date(Date.now() + (left / mapScale(g)) * 60000);
				return { value: clock(at.getHours(), at.getMinutes(), p), sub: "heure réelle" };
			}
			const late = (deadline(g) ?? Infinity) < left;
			return { value: gameClock(now + left, p), sub: late ? "en retard" : `${gameDay(now + left)} · ${duration(left)}`, level: late ? "crit" : "ok" };
		},
	},
	remaining: {
		label: "Temps de route restant", short: "Route", group: J, icon: mdi.mdiTimerSand, timer: true,
		read: (g, _p, real) => {
			const left = navMinutes(g);
			return left === undefined ? undefined : real ? { value: duration(left / mapScale(g)), sub: "temps réel" } : { value: duration(left), sub: "temps du jeu" };
		},
	},
	delivery: {
		label: "Délai de livraison", short: "Livraison", group: J, icon: mdi.mdiPackageVariantClosed, timer: true,
		read: (g, _p, real) => {
			const left = deadline(g);
			if (left === undefined) return undefined;
			if (left <= 0) return { value: "RETARD", text: true, level: "crit", alert: true };
			const margin = left - (navMinutes(g) ?? 0);
			return { value: duration(real ? left / mapScale(g) : left), sub: real ? "temps réel" : margin < 0 ? "trop juste" : `marge ${duration(margin)}`, level: margin < 0 ? "crit" : margin < 60 ? "warn" : "ok", alert: margin < 60 };
		},
	},
	rest: {
		label: "Temps avant repos", short: "Repos", group: J, icon: mdi.mdiBed, timer: true,
		read: (g, _p, real) => {
			const left = g.v["rest.stop"];
			if (left === undefined) return undefined;
			if (left <= 0) return { value: "REPOS", text: true, sub: "maintenant", level: "crit", ratio: 0, alert: true };
			return { value: duration(real ? left / mapScale(g) : left), sub: real ? "temps réel" : "temps du jeu", ratio: clamp(left / 660), level: left < 30 ? "crit" : left < 90 ? "warn" : "ok", alert: left < 60 };
		},
	},
	destination: { label: "Destination", short: "Destination", group: J, icon: mdi.mdiMapMarker, read: (g) => (hasJob(g) ? { value: g.job["destination.city"], text: true, sub: g.job["destination.company"] } : undefined) },
	income: { label: "Gain de la mission", short: "Gain", group: J, icon: mdi.mdiCash, read: (g) => (hasJob(g) ? { value: money(g, g.job.income ?? 0), text: true, sub: g.job.cargo } : undefined) },
	expenses: { label: "Frais (amendes, péages, ferries)", short: "Frais", group: J, icon: mdi.mdiCashMinus, read: (g) => (g.connected ? { value: money(g, g.expenses), text: true, sub: "cette mission" } : undefined) },
	clock: { label: "Heure du jeu", short: "Heure", group: J, icon: mdi.mdiClockOutline, timer: true, read: (g, p, real) => {
		if (real) return { value: clock(new Date().getHours(), new Date().getMinutes(), p), sub: "heure réelle" };
		return g.v["game.time"] === undefined ? undefined : { value: gameClock(g.v["game.time"], p), sub: gameDay(g.v["game.time"]) };
	} },

	damage: {
		label: "Pire dégât (camion, remorque, cargaison)", short: "Dégâts", group: X, icon: mdi.mdiCarWrench,
		read: (g) => {
			const all: [string, number | undefined][] = [["camion", truckDamage(g)], ["remorque", trailerDamage(g)], ["cargaison", cargoDamage(g)]];
			const [name, worst] = all.reduce((a, b) => ((b[1] ?? -1) > (a[1] ?? -1) ? b : a));
			return damage(worst, name);
		},
	},
	truckdmg: { label: "Dégâts du camion", short: "Camion", group: X, icon: mdi.mdiTruckAlert, read: (g) => damage(truckDamage(g)) },
	trailerdmg: { label: "Dégâts de la remorque", short: "Remorque", group: X, icon: mdi.mdiTruckTrailer, read: (g) => damage(trailerDamage(g)) },
	cargodmg: { label: "Dégâts de la cargaison", short: "Cargaison", group: X, icon: mdi.mdiPackageVariantClosed, read: (g) => damage(cargoDamage(g)) },
	enginedmg: { label: "Usure du moteur", short: "Usure moteur", group: X, icon: mdi.mdiEngine, read: (g) => damage(g.v["truck.wear.engine"]) },
};

export function gearName(g: Game): string {
	const gear = g.v["truck.displayed.gear"];
	return gear === undefined ? NONE : gear === 0 ? "N" : gear < 0 ? `R${-gear}` : String(gear);
}
