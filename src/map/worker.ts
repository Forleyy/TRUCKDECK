// Runs the map in its own thread, so drawing never delays key presses.
import fs from "node:fs";
import { parentPort } from "node:worker_threads";
import { cropToPng, svgToPixels, useFonts } from "../render/raster.js";
import { MapData } from "./data.js";
import { renderMap, type View } from "./render.js";
import { locate, type Route, Router } from "./router.js";

export type Tile = { id: string; x: number; y: number; w: number; h: number };
export type MapRequest = {
	mapFile: string;
	fonts: string;
	view: Omit<View, "route" | "routeFrom" | "destination">;
	tiles: Tile[];
	/** Company the GPS leads to. */
	target?: { city: string; company: string };
	/** Remaining distance shown by the in-game GPS, in real metres (map scale included). */
	navDistance: number;
	scale: number;
};
export type MapReply = { tiles: { id: string; png: string }[]; error?: string };

let data: MapData | undefined, router: Router | undefined, loaded = "";
let route: Route | undefined, routeIndex = 0, routeKey = "", nextTry = 0;
let destination: View["destination"];

function updateRoute(r: MapRequest): void {
	const { x, y, heading } = r.view;
	const key = r.target ? `${r.target.company}|${r.target.city}` : "";
	if (key !== routeKey) {
		routeKey = key;
		route = destination = undefined;
		nextTry = 0;
	}
	if (!r.target || !data || !router) return;
	if (route) {
		const at = locate(route, x, y, routeIndex);
		routeIndex = at.index;
		if (at.distance < 60) return;
	}
	if (Date.now() < nextTry) return;
	nextTry = Date.now() + 4000;

	const goals = data.companies.filter((c) => c.c === r.target!.company && c.city === r.target!.city && c.n >= 0);
	if (!goals.length) return;
	const angle = heading * 2 * Math.PI, dx = -Math.sin(angle), dy = -Math.cos(angle);
	const candidates = (["fastest", "shortest"] as const).map((mode) => router!.find(x, y, dx, dy, goals.map((g) => g.n), mode)).filter((c) => c !== undefined);
	// The SDK gives the length of the in-game route but not its path: keep the closest match.
	const gap = (c: Route): number => (r.navDistance > 0 ? Math.abs((c.length * r.scale) / r.navDistance - 1) : 0);
	route = candidates.sort((a, b) => gap(a) - gap(b))[0];
	routeIndex = 0;
	if (route) {
		const ex = route.points.at(-2)!, ey = route.points.at(-1)!;
		const goal = goals.reduce((a, b) => (Math.hypot(b.x - ex, b.y - ey) < Math.hypot(a.x - ex, a.y - ey) ? b : a));
		destination = { x: goal.x, y: goal.y, name: goal.name };
	}
}

parentPort!.on("message", (r: MapRequest) => {
	const reply: MapReply = { tiles: [] };
	try {
		if (loaded !== r.mapFile) {
			loaded = r.mapFile;
			data = router = undefined;
			routeKey = "";
			if (fs.existsSync(r.mapFile)) {
				useFonts(r.fonts);
				data = new MapData(r.mapFile);
				router = new Router(data);
			}
		}
		if (!data) reply.error = "missing";
		else {
			updateRoute(r);
			const image = svgToPixels(renderMap(data, { ...r.view, route, routeFrom: routeIndex, destination }));
			reply.tiles = r.tiles.map((t) => ({ id: t.id, png: cropToPng(image, t.x, t.y, t.w, t.h).toString("base64") }));
		}
	} catch (e) {
		reply.error = String(e);
	}
	parentPort!.postMessage(reply);
});
