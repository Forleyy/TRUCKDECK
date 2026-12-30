import dgram from "node:dgram";
import { EventEmitter } from "node:events";

/** Tests use another port, so that they can never reach a game being played. */
const PORT = Number(process.env.TRUCKDECK_PORT ?? 45210);
export const DLL_VERSION = 1;

type Values = Record<string, any>;
export type Toast = { text: string; amount?: number; bad: boolean; until: number };

/** Everything known about the game, fed by the SDK plugin running inside it. */
export class Game extends EventEmitter {
	connected = false;
	paused = true;
	id: "eut2" | "ats" = "eut2";
	dllVersion = 0;
	inputReady = false;
	/** Latest telemetry channels, by SDK name. */
	v: Values = {};
	truck: Values = {};
	trailer: Values = {};
	job: Values = {};
	/** Fines, tolls and fares since the current job started. */
	expenses = 0;
	toast?: Toast;
	damageUntil = 0;

	#socket?: dgram.Socket;
	#lastMessage = 0;
	#damage = -1;

	start(): void {
		const socket = (this.#socket = dgram.createSocket("udp4"));
		socket.on("message", (data) => this.#receive(data));
		socket.on("error", () => {});
		socket.bind(0, "127.0.0.1");
		const beat = (): void => {
			this.#send("H");
			if (this.connected && Date.now() - this.#lastMessage > 3000) {
				this.connected = false;
				this.v = {};
				this.job = {};
				this.trailer = {};
				this.#damage = -1;
				this.emit("connection");
			}
		};
		beat();
		setInterval(beat, 1000);
	}

	press(input: string): void {
		this.#send(`P ${input}`);
	}
	release(input: string): void {
		this.#send(`R ${input}`);
	}
	tap(input: string, count = 1): void {
		this.#send(`T ${input} ${count}`);
	}

	#send(message: string): void {
		this.#socket?.send(message, PORT, "127.0.0.1", () => {});
	}

	#receive(data: Buffer): void {
		let message: any;
		try {
			message = JSON.parse(data.toString("utf8"));
		} catch {
			return;
		}
		this.#lastMessage = Date.now();
		switch (message.t) {
			case "hello":
				this.id = message.game === "ats" ? "ats" : "eut2";
				this.dllVersion = message.version;
				this.inputReady = message.input;
				break;
			case "frame":
				this.v = message.v;
				this.paused = message.paused;
				this.#watchDamage();
				break;
			case "config":
				this.#config(message.id, message.v);
				break;
			case "event":
				this.#event(message.id, message.v);
				break;
		}
		if (!this.connected) {
			this.connected = true;
			this.emit("connection");
		}
	}

	#config(id: string, v: Values): void {
		if (id === "truck") this.truck = v;
		else if (id === "trailer" || id === "trailer.0") this.trailer = v;
		else if (id === "job") {
			const key = (j: Values): string => [j["source.city.id"], j["destination.city.id"], j["cargo.id"] ?? j.cargo, j.income].join("|");
			if (key(v) !== key(this.job)) this.expenses = 0;
			this.job = v;
		}
	}

	#event(id: string, v: Values): void {
		const spend = (text: string, amount: number, bad = false): void => {
			this.expenses += amount;
			this.#toast(text, -amount, bad);
		};
		if (id === "player.fined") spend(FINES[v["fine.offence"]] ?? "Amende", v["fine.amount"] ?? 0, true);
		else if (id === "player.tollgate.paid") spend("Péage", v["pay.amount"] ?? 0);
		else if (id === "player.use.ferry") spend("Ferry", v["pay.amount"] ?? 0);
		else if (id === "player.use.train") spend("Train", v["pay.amount"] ?? 0);
		else if (id === "job.delivered") this.#toast("Livré", v.revenue ?? 0, false);
		else if (id === "job.cancelled") this.#toast("Mission annulée", -(v["cancel.penalty"] ?? 0), true);
	}

	#toast(text: string, amount: number, bad: boolean): void {
		this.toast = { text, amount, bad, until: Date.now() + 7000 };
	}

	#watchDamage(): void {
		const total = ["truck.wear.engine", "truck.wear.transmission", "truck.wear.cabin", "truck.wear.chassis", "truck.wear.wheels", "job.cargo.damage", "trailer.wear.body", "trailer.wear.chassis", "trailer.wear.wheels"]
			.reduce((sum, name) => sum + (this.v[name] ?? 0), 0);
		// Normal wear creeps up by tiny steps; a hit jumps.
		if (this.#damage >= 0 && total - this.#damage > 0.002 && total - this.#damage < 1) this.damageUntil = Date.now() + 3000;
		this.#damage = total;
	}
}

const FINES: Record<string, string> = {
	crash: "Accident", avoid_sleeping: "Fatigue", wrong_way: "Contresens", speeding_camera: "Radar", speeding: "Excès de vitesse",
	no_lights: "Feux éteints", red_signal: "Feu rouge", avoid_weighting: "Pesée évitée", illegal_trailer: "Remorque illégale",
	avoid_inspection: "Contrôle évité", illegal_border_crossing: "Frontière", hard_shoulder_violation: "Bande d'arrêt",
	damaged_vehicle_usage: "Camion abîmé", generic: "Infraction",
};

/** Believable moving values, so layouts can be tried without the game. */
export function demoGame(): Game {
	const game = new Game();
	game.connected = true;
	game.paused = false;
	game.truck = { brand: "Scania", name: "S", "fuel.capacity": 1000, "adblue.capacity": 80, "rpm.limit": 2500, "retarder.steps": 4 };
	game.job = {
		"source.city": "Calais", "source.city.id": "calais", "destination.city": "Lyon", "destination.city.id": "lyon", "destination.company": "Trameri",
		"destination.company.id": "trameri", cargo: "Fromage", income: 24350, "delivery.time": 4100, "planned_distance.km": 795, "cargo.loaded": true,
	};
	game.expenses = 86;
	const update = (): void => {
		const t = Date.now() / 1000, blink = t % 0.8 < 0.4;
		game.v = {
			"local.scale": 19, "game.time": 3515, "rest.stop": 268,
			"truck.speed": (84 + 9 * Math.sin(t / 5)) / 3.6, "truck.engine.rpm": 1280 + 220 * Math.sin(t / 4), "truck.displayed.gear": 12, "truck.cruise_control": 85 / 3.6,
			"truck.brake.parking": false, "truck.brake.motor": false, "truck.brake.retarder": 1, "truck.brake.air.pressure": 121, "truck.brake.temperature": 95,
			"truck.fuel.amount": 612, "truck.fuel.consumption.average": 0.31, "truck.fuel.range": 1830, "truck.adblue": 61, "truck.oil.pressure": 64, "truck.oil.temperature": 88,
			"truck.water.temperature": 81, "truck.battery.voltage": 27.8, "truck.electric.enabled": true, "truck.engine.enabled": true,
			"truck.lblinker": false, "truck.rblinker": true, "truck.light.rblinker": blink, "truck.light.lblinker": false, "truck.hazard.warning": false,
			"truck.light.parking": true, "truck.light.beam.low": true, "truck.light.beam.high": false, "truck.light.beacon": false, "truck.wipers": false,
			"truck.differential_lock": false, "truck.lift_axle": true, "truck.trailer.lift_axle": false, "trailer.connected": true,
			"truck.wear.engine": 0.03, "truck.wear.transmission": 0.02, "truck.wear.cabin": 0.01, "truck.wear.chassis": 0.04, "truck.wear.wheels": 0.02,
			"job.cargo.damage": 0.01, "trailer.wear.body": 0.01, "trailer.wear.chassis": 0.02, "trailer.wear.wheels": 0.01,
			"truck.odometer": 184220, "truck.navigation.distance": 412000, "truck.navigation.time": 19800, "truck.navigation.speed.limit": 90 / 3.6,
		};
	};
	update();
	setInterval(update, 100);
	return game;
}
