import type { MapData } from "./data.js";
import type { Route } from "./router.js";

/** Metres per pixel, from street level to country level. */
export const ZOOMS = [0.7, 1.1, 1.7, 2.6, 4, 6.5, 10, 16, 26, 42, 70, 120];
export const DEFAULT_ZOOM = 3;

export type View = {
	x: number;
	y: number;
	/** SCS heading: 0 = north, counter-clockwise, 1 = full turn. */
	heading: number;
	zoom: number;
	northUp: boolean;
	width: number;
	height: number;
	/** Where the truck is drawn. */
	anchor: [number, number];
	/** Rectangles hidden behind the frame between keys: labels avoid them. */
	gaps: [number, number, number, number][];
	/** Bottom-left overlay. */
	limit?: string;
	speeding?: boolean;
	route?: Route;
	routeFrom?: number;
	destination?: { x: number; y: number; name: string };
};

const COLORS = {
	land: "#141b24",
	areas: ["#36414f", "#27313d", "#1e2731", "#1b3128"],
	casing: "#0c1118",
	local: "#66768b",
	expressway: "#a3b1c2",
	motorway: "#d8a13d",
	service: "#4a5768",
	route: "#28b4ff",
	routeCasing: "#073a5c",
	city: "#ffffff",
	company: "#b9c6d6",
};
const ROADS = [
	{ color: COLORS.local, min: 1.4, maxZoom: 26 },
	{ color: COLORS.expressway, min: 2, maxZoom: Infinity },
	{ color: COLORS.motorway, min: 2.6, maxZoom: Infinity },
	{ color: COLORS.service, min: 1, maxZoom: 6.5 },
];
const PLACES: Record<string, { max: number; size: number; rank: number }> = {
	road: { max: 45, size: 30, rank: 1 },
	toll: { max: 16, size: 26, rank: 3 },
	border: { max: 45, size: 24, rank: 4 },
	ferry: { max: 45, size: 30, rank: 2 },
	train: { max: 45, size: 30, rank: 2 },
	gas: { max: 10, size: 28, rank: 5 },
	service: { max: 6.5, size: 28, rank: 6 },
	parking: { max: 6.5, size: 26, rank: 7 },
	weigh: { max: 6.5, size: 26, rank: 8 },
	garage: { max: 6.5, size: 28, rank: 6 },
	dealer: { max: 4, size: 26, rank: 9 },
	recruitment: { max: 4, size: 26, rank: 9 },
};

export const escapeXml = (s: string): string => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
const f = (n: number): string => (Math.round(n * 10) / 10).toString();

export function renderMap(data: MapData, view: View): string {
	const { width, height } = view;
	const mpp = ZOOMS[view.zoom];
	const angle = view.northUp ? 0 : view.heading * Math.PI * 2;
	const cos = Math.cos(angle) / mpp, sin = Math.sin(angle) / mpp;
	const [cx, cy] = view.anchor;
	const sx = (x: number, y: number): number => cx + (x - view.x) * cos - (y - view.y) * sin;
	const sy = (x: number, y: number): number => cy + (x - view.x) * sin + (y - view.y) * cos;

	// World rectangle covering the (possibly rotated) screen.
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const [px, py] of [[0, 0], [width, 0], [0, height], [width, height]]) {
		const dx = (px - cx) * mpp, dy = (py - cy) * mpp;
		const wx = view.x + dx * Math.cos(angle) + dy * Math.sin(angle), wy = view.y - dx * Math.sin(angle) + dy * Math.cos(angle);
		x0 = Math.min(x0, wx); x1 = Math.max(x1, wx);
		y0 = Math.min(y0, wy); y1 = Math.max(y1, wy);
	}

	// Points closer than a pixel to the previous one are dropped; round caps hide the difference.
	const path = (coords: Float32Array, from: number, to: number): string => {
		let d = "", lastX = 0, lastY = 0;
		for (let k = from; k < to; k++) {
			const px = sx(coords[k * 2], coords[k * 2 + 1]), py = sy(coords[k * 2], coords[k * 2 + 1]);
			if (k > from && Math.abs(px - lastX) + Math.abs(py - lastY) < 1.2 && (k < to - 1 || !d.includes("L"))) continue;
			d += `${k === from ? "M" : "L"}${f(px)} ${f(py)}`;
			lastX = px;
			lastY = py;
		}
		return d.includes("L") ? d : "";
	};

	const out: string[] = [];

	if (mpp <= 26) {
		const areas = ["", "", "", ""];
		for (const i of data.areaGrid.query(x0, y0, x1, y1)) {
			const color = data.areaColor[i];
			if (color > 3) continue;
			const d = path(data.areaCoords, data.areaOffsets[i], data.areaOffsets[i + 1]);
			if (d) areas[color] += d + "Z";
		}
		for (const color of [3, 2, 1, 0]) if (areas[color]) out.push(`<path d="${areas[color]}" fill="${COLORS.areas[color]}"/>`);
	}

	// Roads, grouped by class and width so each group is a single path.
	const groups = new Map<string, { cls: number; width: number; d: string }>();
	const lines = mpp > 26 ? data.majorGrid.query(x0, y0, x1, y1).map((i) => data.majorLines[i]) : data.lineGrid.query(x0, y0, x1, y1);
	for (const i of lines) {
		const cls = data.lineClass[i];
		if (mpp > ROADS[cls].maxZoom) continue;
		const w = Math.max(ROADS[cls].min, Math.round((data.lineWidth[i] / mpp) * 2) / 2);
		const key = `${cls}|${w}`;
		let group = groups.get(key);
		if (!group) groups.set(key, (group = { cls, width: w, d: "" }));
		group.d += path(data.lineCoords, data.lineOffsets[i], data.lineOffsets[i + 1]);
	}
	const order = [...groups.values()].sort((a, b) => (a.cls === 3 ? -1 : a.cls) - (b.cls === 3 ? -1 : b.cls));
	const casing = mpp < 10 ? 3 : 1.6;
	for (const g of order) out.push(`<path d="${g.d}" stroke="${COLORS.casing}" stroke-width="${g.width + casing}"/>`);
	for (const g of order) out.push(`<path d="${g.d}" stroke="${ROADS[g.cls].color}" stroke-width="${g.width}"/>`);

	const route = view.route;
	if (route) {
		let d = `M${f(cx)} ${f(cy)}`;
		const margin = 200 * mpp, p = route.points;
		let inside = true, lastX = cx, lastY = cy;
		for (let i = (view.routeFrom ?? 0) + 1; i < p.length / 2; i++) {
			const x = p[i * 2], y = p[i * 2 + 1];
			const px = sx(x, y), py = sy(x, y);
			if (x > x0 - margin && x < x1 + margin && y > y0 - margin && y < y1 + margin) {
				if (inside && Math.hypot(px - lastX, py - lastY) < 1.5) continue;
				d += `${inside ? "L" : "M"}${f(px)} ${f(py)}`;
				inside = true;
				lastX = px;
				lastY = py;
			} else inside = false;
		}
		const w = Math.max(5, Math.min(11, 9 / mpp));
		out.push(`<path d="${d}" stroke="${COLORS.routeCasing}" stroke-width="${w + 4}"/><path d="${d}" stroke="${COLORS.route}" stroke-width="${w}"/>`);
	}

	// Labels and markers, most important first, never overlapping each other.
	const boxes: [number, number, number, number][] = [...view.gaps, [cx - 24, cy - 28, cx + 24, cy + 26]];
	if (view.limit) boxes.push([0, height - 72, 72, height]);
	const free = (x: number, y: number, w: number, h: number, pad = 3): boolean => {
		const b: [number, number, number, number] = [x - w / 2 - pad, y - h / 2 - pad, x + w / 2 + pad, y + h / 2 + pad];
		if (b[0] < 0 || b[1] < 0 || b[2] > width || b[3] > height) return false;
		if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false;
		boxes.push(b);
		return true;
	};
	const text = (x: number, y: number, size: number, color: string, label: string): string =>
		`<text x="${f(x)}" y="${f(y + size * 0.35)}" font-size="${size}" fill="${color}" text-anchor="middle" stroke="${COLORS.casing}" stroke-width="4" paint-order="stroke" font-weight="600">${escapeXml(label)}</text>`;
	const labels: string[] = [];

	if (view.destination) {
		const px = sx(view.destination.x, view.destination.y), py = sy(view.destination.x, view.destination.y);
		if (px > 0 && py > 20 && px < width && py < height) {
			boxes.push([px - 16, py - 36, px + 16, py + 4]);
			labels.push(`<path d="M${f(px)} ${f(py)}c-4 -10 -13 -14 -13 -23a13 13 0 0 1 26 0c0 9 -9 13 -13 23z" fill="${COLORS.route}" stroke="#fff" stroke-width="2.5"/><circle cx="${f(px)}" cy="${f(py - 23)}" r="4.5" fill="#fff"/>`);
		}
	}
	const visible = <T extends { x: number; y: number }>(list: T[]): (T & { px: number; py: number })[] =>
		list.filter((o) => o.x > x0 && o.x < x1 && o.y > y0 && o.y < y1).map((o) => ({ ...o, px: sx(o.x, o.y), py: sy(o.x, o.y) }));

	if (mpp >= 2.6) {
		for (const city of visible(data.cities).sort((a, b) => b.p - a.p)) {
			const size = city.p > 400000 ? 26 : city.p > 100000 ? 22 : 19;
			if (free(city.px, city.py, city.name.length * size * 0.46, size)) labels.push(text(city.px, city.py, size, COLORS.city, city.name));
		}
	}
	const places = data.places
		.filter(([x, y, kind]) => x > x0 && x < x1 && y > y0 && y < y1 && mpp <= PLACES[kind].max)
		.sort((a, b) => PLACES[a[2]].rank - PLACES[b[2]].rank);
	for (const [x, y, kind, token] of places) {
		const icon = data.icons[token];
		if (!icon) continue;
		const scale = PLACES[kind].size / Math.max(icon.h, icon.w * 0.7);
		const w = icon.w * scale, h = icon.h * scale, px = sx(x, y), py = sy(x, y);
		if (free(px, py, w, h, kind === "road" ? 14 : 3))
			labels.push(`<image x="${f(px - w / 2)}" y="${f(py - h / 2)}" width="${f(w)}" height="${f(h)}" href="data:image/png;base64,${icon.png}"/>`);
	}
	if (mpp <= 4) {
		for (const c of visible(data.companies)) {
			if (free(c.px, c.py, c.name.length * 7.6 + 6, 17, 1)) labels.push(text(c.px, c.py, 17, COLORS.company, c.name));
		}
	}
	out.push(...labels);

	const turn = view.northUp ? -view.heading * 360 : 0;
	out.push(`<g transform="translate(${f(cx)} ${f(cy)}) rotate(${f(turn)})"><path d="M0 -24L17 18L0 9L-17 18Z" fill="#ffd23f" stroke="#10151c" stroke-width="3"/></g>`);

	if (view.limit) {
		const y = height - 36;
		const ring = view.speeding ? "#fff" : "#e02424", fill = view.speeding ? "#e02424" : "#fff", ink = view.speeding ? "#fff" : "#111";
		out.push(`<circle cx="36" cy="${y}" r="29" fill="${fill}" stroke="${ring}" stroke-width="7"/><text x="36" y="${y + 10.5}" font-size="30" font-weight="700" fill="${ink}" text-anchor="middle">${view.limit}</text>`);
	}

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Barlow Condensed"><rect width="100%" height="100%" fill="${COLORS.land}"/><g fill="none" stroke-linejoin="round" stroke-linecap="round">${out.join("")}</g></svg>`;
}
