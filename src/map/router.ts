import type { MapData } from "./data.js";

export type Mode = "fastest" | "shortest";
export type Route = {
	/** Flat x,y list. */
	points: number[];
	/** Distance from the start to each point, in map metres. */
	along: number[];
	/** Total length, in map metres. */
	length: number;
	ferry: boolean;
};

/** Computes itineraries on the game's road graph. The SDK does not expose the in-game GPS route. */
export class Router {
	readonly #cost: Float64Array;
	readonly #via: Int32Array;

	constructor(readonly data: MapData) {
		this.#cost = new Float64Array(data.edgeStart.length - 1);
		this.#via = new Int32Array(data.edgeStart.length - 1);
	}

	/** Edge the truck is driving on: close to it and going the same way. */
	nearestEdge(x: number, y: number, dx: number, dy: number): { edge: number; distance: number; rest: number } | undefined {
		let best: { edge: number; distance: number; rest: number } | undefined;
		let bestScore = Infinity;
		for (const radius of [60, 250, 900]) {
			for (const edge of this.data.edgeGrid.query(x - radius, y - radius, x + radius, y + radius)) {
				const p = this.data.edgePoints(edge);
				for (let k = 0; k + 3 < p.length; k += 2) {
					const sx = p[k + 2] - p[k], sy = p[k + 3] - p[k + 1];
					const l = Math.hypot(sx, sy);
					if (l < 0.01) continue;
					const t = Math.max(0, Math.min(1, ((x - p[k]) * sx + (y - p[k + 1]) * sy) / (l * l)));
					const distance = Math.hypot(x - p[k] - t * sx, y - p[k + 1] - t * sy);
					const alignment = (sx * dx + sy * dy) / l;
					const score = distance + (1 - alignment) * 25;
					if (score < bestScore) {
						bestScore = score;
						best = { edge, distance, rest: k };
					}
				}
			}
			if (best) return best;
		}
		return best;
	}

	find(x: number, y: number, dx: number, dy: number, goals: number[], mode: Mode): Route | undefined {
		const data = this.data;
		const start = this.nearestEdge(x, y, dx, dy);
		if (!start || !goals.length) return undefined;
		const weights = mode === "fastest" ? data.edgeDuration : data.edgeDistance;
		const goalNodes = new Set(goals);
		const cost = this.#cost.fill(Infinity), via = this.#via.fill(-1);
		const heap = new Heap();
		const first = data.edgeTo[start.edge];
		cost[first] = 0;
		heap.push(first, 0);
		// Turning around is allowed but only as a last resort.
		cost[first ^ 1] = mode === "fastest" ? 240 : 2500;
		heap.push(first ^ 1, cost[first ^ 1]);

		let end = -1;
		while (heap.size) {
			const [state, c] = heap.pop();
			if (c > cost[state]) continue;
			if (goalNodes.has(state >> 1)) {
				end = state;
				break;
			}
			for (let e = data.edgeStart[state]; e < data.edgeStart[state + 1]; e++) {
				const next = c + weights[e], to = data.edgeTo[e];
				if (next < cost[to]) {
					cost[to] = next;
					via[to] = e;
					heap.push(to, next);
				}
			}
		}
		if (end < 0) return undefined;

		const edges: number[] = [];
		for (let state = end; via[state] >= 0; state = data.edgeFrom[via[state]]) edges.push(via[state]);
		edges.reverse();
		const points = [x, y, ...data.edgePoints(start.edge).slice(start.rest + 2)];
		let ferry = false;
		for (const e of edges) {
			ferry ||= data.edgeFerry[e] === 1;
			const p = data.edgePoints(e);
			for (let k = 2; k < p.length; k++) points.push(p[k]);
		}
		const along = [0];
		for (let k = 2; k < points.length; k += 2) along.push(along[along.length - 1] + Math.hypot(points[k] - points[k - 2], points[k + 1] - points[k - 1]));
		return { points, along, length: along[along.length - 1], ferry };
	}
}

/** Position on a route: distance to it, and index of the segment, searching around the previous one first. */
export function locate(route: Route, x: number, y: number, hint: number): { index: number; distance: number; along: number } {
	const p = route.points, count = p.length / 2 - 1;
	const scan = (from: number, to: number) => {
		let best = { index: from, distance: Infinity, along: 0 };
		for (let i = Math.max(0, from); i < Math.min(count, to); i++) {
			const sx = p[i * 2 + 2] - p[i * 2], sy = p[i * 2 + 3] - p[i * 2 + 1];
			const l2 = sx * sx + sy * sy;
			const t = l2 ? Math.max(0, Math.min(1, ((x - p[i * 2]) * sx + (y - p[i * 2 + 1]) * sy) / l2)) : 0;
			const distance = Math.hypot(x - p[i * 2] - t * sx, y - p[i * 2 + 1] - t * sy);
			if (distance < best.distance) best = { index: i, distance, along: route.along[i] + t * Math.sqrt(l2) };
		}
		return best;
	};
	const local = scan(hint - 20, hint + 200);
	return local.distance < 40 ? local : scan(0, count);
}

class Heap {
	readonly #items: number[] = [];
	readonly #costs: number[] = [];

	get size(): number {
		return this.#items.length;
	}

	push(item: number, cost: number): void {
		const items = this.#items, costs = this.#costs;
		let i = items.length;
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (costs[parent] <= cost) break;
			items[i] = items[parent];
			costs[i] = costs[parent];
			i = parent;
		}
		items[i] = item;
		costs[i] = cost;
	}

	pop(): [number, number] {
		const items = this.#items, costs = this.#costs;
		const top: [number, number] = [items[0], costs[0]];
		const item = items.pop()!, cost = costs.pop()!;
		const n = items.length;
		if (n) {
			let i = 0;
			for (;;) {
				let child = i * 2 + 1;
				if (child >= n) break;
				if (child + 1 < n && costs[child + 1] < costs[child]) child++;
				if (costs[child] >= cost) break;
				items[i] = items[child];
				costs[i] = costs[child];
				i = child;
			}
			items[i] = item;
			costs[i] = cost;
		}
		return top;
	}
}
