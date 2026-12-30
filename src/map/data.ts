import fs from "node:fs";
import zlib from "node:zlib";

export type City = { id: string; name: string; x: number; y: number; p: number };
export type Company = { c: string; city: string; name: string; x: number; y: number; n: number };
/** x, y, kind, icon token */
export type Place = [number, number, string, string];
export type Icon = { w: number; h: number; png: string };

/** Uniform grid giving the items that may touch a rectangle. */
export class Grid {
	readonly #cells = new Map<number, number[]>();
	#stamp = 0;
	readonly #seen: Uint32Array;

	constructor(
		count: number,
		readonly size: number,
		bounds: (item: number) => [number, number, number, number],
	) {
		this.#seen = new Uint32Array(count);
		for (let i = 0; i < count; i++) {
			const [x0, y0, x1, y1] = bounds(i);
			this.#visit(x0, y0, x1, y1, (key) => {
				const cell = this.#cells.get(key);
				if (cell) cell.push(i);
				else this.#cells.set(key, [i]);
			});
		}
	}

	query(x0: number, y0: number, x1: number, y1: number): number[] {
		const stamp = ++this.#stamp;
		const found: number[] = [];
		this.#visit(x0, y0, x1, y1, (key) => {
			for (const i of this.#cells.get(key) ?? []) {
				if (this.#seen[i] === stamp) continue;
				this.#seen[i] = stamp;
				found.push(i);
			}
		});
		return found;
	}

	#visit(x0: number, y0: number, x1: number, y1: number, fn: (key: number) => void): void {
		const s = this.size;
		for (let cx = Math.floor(x0 / s); cx <= Math.floor(x1 / s); cx++) {
			for (let cy = Math.floor(y0 / s); cy <= Math.floor(y1 / s); cy++) fn((cx + 32768) * 65536 + cy + 32768);
		}
	}
}

const TYPES = { Uint8Array, Uint32Array, Float32Array };

/** The packed map written by scripts/pack-map.mjs. */
export class MapData {
	readonly version: string;
	readonly cities: City[];
	readonly companies: Company[];
	readonly places: Place[];
	readonly icons: Record<string, Icon>;

	readonly lineOffsets: Uint32Array;
	readonly lineCoords: Float32Array;
	readonly lineClass: Uint8Array;
	readonly lineWidth: Uint8Array;
	readonly areaOffsets: Uint32Array;
	readonly areaCoords: Float32Array;
	readonly areaColor: Uint8Array;

	/** Graph states are `node * 2 + side`, side 0 = forward, 1 = backward. */
	readonly graphCoords: Float32Array;
	readonly edgeStart: Uint32Array;
	readonly edgeTo: Uint32Array;
	readonly edgeFrom: Uint32Array;
	readonly edgeDistance: Float32Array;
	readonly edgeDuration: Float32Array;
	readonly edgeFerry: Uint8Array;
	readonly edgeShape: Uint32Array;
	readonly shapeCoords: Float32Array;

	readonly lineGrid: Grid;
	/** Only expressways and motorways: what remains visible when zoomed out. */
	readonly majorGrid: Grid;
	readonly majorLines: number[];
	readonly areaGrid: Grid;
	readonly edgeGrid: Grid;

	constructor(file: string) {
		const raw = zlib.gunzipSync(fs.readFileSync(file));
		const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
		const length = raw.readUInt32LE(0);
		const header = JSON.parse(raw.toString("utf8", 4, 4 + length));
		if (header.format !== 1) throw new Error(`Unsupported map format ${header.format}`);
		const base = Math.ceil((4 + length) / 8) * 8;
		const get = (name: string): any => {
			const [type, offset, count] = header.arrays[name];
			return new TYPES[type as keyof typeof TYPES](buffer, base + offset, count);
		};
		this.version = header.version;
		this.cities = header.cities;
		this.companies = header.companies;
		this.places = header.places;
		this.icons = header.icons;
		this.lineOffsets = get("lineOffsets");
		this.lineCoords = get("lineCoords");
		this.lineClass = get("lineClass");
		this.lineWidth = get("lineWidth");
		this.areaOffsets = get("areaOffsets");
		this.areaCoords = get("areaCoords");
		this.areaColor = get("areaColor");
		this.graphCoords = get("graphCoords");
		this.edgeStart = get("edgeStart");
		this.edgeTo = get("edgeTo");
		this.edgeDistance = get("edgeDistance");
		this.edgeDuration = get("edgeDuration");
		this.edgeFerry = get("edgeFerry");
		this.edgeShape = get("edgeShape");
		this.shapeCoords = get("shapeCoords");

		this.edgeFrom = new Uint32Array(this.edgeTo.length);
		for (let state = 0; state + 1 < this.edgeStart.length; state++) this.edgeFrom.fill(state, this.edgeStart[state], this.edgeStart[state + 1]);

		const bounds = (coords: Float32Array, from: number, to: number): [number, number, number, number] => {
			let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
			for (let k = from; k < to; k++) {
				const x = coords[k * 2], y = coords[k * 2 + 1];
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
			return [x0, y0, x1, y1];
		};
		const lineBounds = (i: number): [number, number, number, number] => bounds(this.lineCoords, this.lineOffsets[i], this.lineOffsets[i + 1]);
		this.lineGrid = new Grid(this.lineClass.length, 512, lineBounds);
		this.majorLines = [];
		for (let i = 0; i < this.lineClass.length; i++) if (this.lineClass[i] === 1 || this.lineClass[i] === 2) this.majorLines.push(i);
		this.majorGrid = new Grid(this.majorLines.length, 4096, (i) => lineBounds(this.majorLines[i]));
		this.areaGrid = new Grid(this.areaColor.length, 512, (i) => bounds(this.areaCoords, this.areaOffsets[i], this.areaOffsets[i + 1]));
		this.edgeGrid = new Grid(this.edgeTo.length, 256, (e) => {
			if (this.edgeFerry[e]) return [0, 0, -1, -1];
			const p = this.edgePoints(e);
			let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
			for (let k = 0; k < p.length; k += 2) {
				x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]);
				y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]);
			}
			return [x0, y0, x1, y1];
		});
	}

	/** Flat x,y list of the path followed by an edge, both ends included. */
	edgePoints(e: number): number[] {
		const from = this.edgeFrom[e] >> 1, to = this.edgeTo[e] >> 1;
		const points = [this.graphCoords[from * 2], this.graphCoords[from * 2 + 1]];
		for (let k = this.edgeShape[e] * 2; k < this.edgeShape[e + 1] * 2; k++) points.push(this.shapeCoords[k]);
		points.push(this.graphCoords[to * 2], this.graphCoords[to * 2 + 1]);
		return points;
	}
}
