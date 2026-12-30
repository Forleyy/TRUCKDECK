import * as mdi from "@mdi/js";
import { CONTROLS, TONES } from "../controls.js";
import type { Game } from "../game.js";
import { METRICS, type Prefs, type Reading, speedOf } from "../metrics.js";
import { escapeXml } from "../map/render.js";
import { HAUL_FUNCTIONS, type HaulSession } from "../haulmp.js";

const INK = "#f2f5f8", MUTED = "#8d9aab", FAINT = "#2a333f", BACK = "#10151c", WARN = "#ffb020", CRIT = "#ff4238";
export const STYLES = ["arc", "ring", "bars", "digital", "neon", "solid"] as const;
export type Style = (typeof STYLES)[number];
export const DEFAULT_COLOR = "#28b4ff";

/** Barlow Condensed averages a bit under half an em per character. */
const fit = (text: string, width: number, size: number, min = 14): number => Math.max(min, Math.min(size, Math.floor(width / (text.length * 0.445))));
type TextOptions = { size: number; color?: string; weight?: number; anchor?: "start" | "middle" | "end"; width?: number };
function text(x: number, y: number, value: string, o: TextOptions): string {
	const size = o.width ? fit(value, o.width, o.size) : o.size;
	return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${o.weight ?? 600}" fill="${o.color ?? INK}" text-anchor="${o.anchor ?? "middle"}">${escapeXml(value)}</text>`;
}
const icon = (path: string, x: number, y: number, size: number, color: string): string => `<path transform="translate(${x} ${y}) scale(${size / 24})" d="${path}" fill="${color}"/>`;
const svg = (w: number, h: number, back: string, body: string): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Barlow Condensed"><rect width="${w}" height="${h}" fill="${back}"/>${body}</svg>`;

function arc(cx: number, cy: number, r: number, from: number, to: number, width: number, color: string, extra = ""): string {
	if (to - from < 0.5) return "";
	const p = (deg: number): string => `${(cx + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
	return `<path d="M${p(from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${p(to)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${extra}/>`;
}

function limitSign(cx: number, cy: number, r: number, limit: string): string {
	return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff" stroke="#e02424" stroke-width="${r * 0.24}"/>${text(cx, cy + r * 0.36, limit, { size: r * 1.02, color: "#111", weight: 700 })}`;
}

const mix = (hex: string, back: string, amount: number): string => {
	const c = (h: string, i: number): number => parseInt(h.slice(i, i + 2), 16);
	return "#" + [1, 3, 5].map((i) => Math.round(c(hex, i) * amount + c(back, i) * (1 - amount)).toString(16).padStart(2, "0")).join("");
};

export type FaceContext = { game: Game; prefs: Prefs; demo: boolean; now: number };
const blink = (now: number): boolean => now % 1000 < 600;
const overlay = (c: FaceContext, w: number, h: number, flash: boolean): string =>
	(flash && c.game.damageUntil > c.now && now250(c.now) ? `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="10" fill="none" stroke="${CRIT}" stroke-width="6"/>` : "") +
	(c.demo ? text(w - 6, 16, "DÉMO", { size: 14, color: WARN, anchor: "end" }) : "");
const now250 = (now: number): boolean => now % 500 < 300;

// ---------------------------------------------------------------- keys (144 x 144)

const BADGES = { up: mdi.mdiChevronUp, down: mdi.mdiChevronDown, plus: mdi.mdiPlus, minus: mdi.mdiMinus, next: mdi.mdiChevronRight, previous: mdi.mdiChevronLeft };

export type ControlSettings = { control?: string; label?: string; labelSize?: string; color?: string; feedback?: boolean };

export function controlFace(c: FaceContext, s: ControlSettings, pressed: boolean): string {
	const control = CONTROLS[s.control ?? ""];
	if (!control) return svg(144, 144, BACK, icon(mdi.mdiSteering, 38, 26, 68, MUTED) + text(72, 126, "À configurer", { size: 20, color: MUTED }));
	const known = c.game.connected && !!control.on;
	const on = known && !!control.on!(c.game.v);
	const lit = on && (control.lit ? !!control.lit(c.game.v) : true);
	const tone = s.color || TONES[control.tone ?? "white"];
	const ink = !c.game.connected ? "#5b6776" : control.on ? (lit ? tone : MUTED) : INK;
	const labelSize = { s: 17, m: 21, l: 26 }[s.labelSize ?? "m"];
	const label = s.label || control.label;
	const size = labelSize ? 64 : 84, y = labelSize ? 30 : 32, x = 72 - size / 2;

	let body = "";
	if (control.on) body += `<rect x="46" y="10" width="52" height="7" rx="3.5" fill="${lit ? tone : FAINT}"/>`;
	body += icon(control.iconWhen?.(c.game.v) ?? control.icon, x, y, size, ink);
	if (control.badge) body += `<circle cx="116" cy="38" r="16" fill="${FAINT}"/>${icon(BADGES[control.badge], 103, 25, 26, ink)}`;
	const value = c.game.connected ? control.value?.(c.game.v) : undefined;
	if (value) body += text(24, 48, value, { size: 34, color: tone, weight: 700 });
	if (labelSize) body += text(72, 126, label, { size: labelSize, width: 134, color: c.game.connected ? (on ? INK : "#c3ccd6") : MUTED });
	const back = pressed ? "#2b3645" : on ? mix(tone, BACK, lit ? 0.2 : 0.1) : BACK;
	return svg(144, 144, back, body + overlay(c, 144, 144, s.feedback !== false));
}

export type HaulSettings = { fn?: string; text?: string; send?: boolean; label?: string; labelSize?: string; color?: string };

export function haulFace(session: HaulSession, s: HaulSettings, pressed: boolean, now: number): string {
	const f = HAUL_FUNCTIONS[s.fn ?? "session"] ?? HAUL_FUNCTIONS.session, tone = s.color || DEFAULT_COLOR;
	const labelSize = { s: 17, m: 21, l: 26 }[s.labelSize ?? "m"];
	const back = pressed ? "#2b3645" : BACK;
	if (f === HAUL_FUNCTIONS.session) {
		const minutes = Math.floor((now - session.since) / 60000);
		const value = !session.installed ? "absent" : session.active ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : "Lancer";
		const sub = session.active ? session.server || "en ligne" : session.installed ? "hors session" : "non installé";
		return svg(144, 144, session.active ? mix(tone, BACK, 0.14) : back, `<rect x="46" y="10" width="52" height="7" rx="3.5" fill="${session.active ? TONES.green : FAINT}"/>` + icon(f.icon, 54, 22, 36, session.active ? tone : MUTED) +
			text(72, 92, value, { size: 38, width: 130, weight: 700, color: session.active ? INK : "#c3ccd6" }) + text(72, 112, sub, { size: 17, width: 134, color: MUTED }) + (labelSize ? text(72, 134, s.label || "HaulMP", { size: Math.min(labelSize, 20), width: 134, color: "#c3ccd6" }) : ""));
	}
	const ink = f.key || f.message ? (session.active ? tone : MUTED) : INK;
	if (f.message?.editable) {
		// The message itself is what tells these keys apart.
		const words = (s.label || s.text || f.message.text).trim().split(/\s+/), lines: string[] = [""];
		for (const w of words) (lines[lines.length - 1] + w).length > 13 && lines[lines.length - 1] ? lines.push(w) : (lines[lines.length - 1] += (lines[lines.length - 1] ? " " : "") + w);
		const shownLines = lines.slice(0, 3);
		return svg(144, 144, back, icon(f.icon, 52, 12, 40, ink) + shownLines.map((l, i) => text(72, (shownLines.length === 1 ? 100 : 82) + i * 25, l, { size: 25, width: 134, color: INK })).join(""));
	}
	const size = labelSize ? 64 : 84;
	return svg(144, 144, back, icon(f.icon, 72 - size / 2, labelSize ? 26 : 30, size, ink) + (s.fn === "cb" && session.active && session.channel ? text(134, 32, session.channel, { size: 28, color: tone, weight: 700, anchor: "end" }) : "") +
		(labelSize ? text(72, 126, s.label || f.label, { size: labelSize, width: 134, color: "#c3ccd6" }) : ""));
}

export type GaugeSettings = { metrics?: string[]; style?: Style; color?: string; labelSize?: string; label?: string; feedback?: boolean; every?: number; real?: boolean };

export function gaugeFace(c: FaceContext, s: GaugeSettings, metricId: string, real: boolean, acknowledged: boolean): string {
	const metric = METRICS[metricId] ?? METRICS.speed;
	const r: Reading | undefined = metric.read(c.game, c.prefs, real);
	const toast = c.game.toast;
	if (metricId === "speed" || metricId === "expenses") {
		if (toast && toast.until > c.now) return toastFace(toast.text, toast.amount ?? 0, toast.bad, c.game);
	}
	const accent = s.color || DEFAULT_COLOR;
	const level = r?.level ?? "ok";
	const color = !r ? FAINT : level === "crit" ? CRIT : level === "warn" ? WARN : accent;
	const style = s.style ?? "arc";
	const value = r?.value ?? "–", unit = r?.unit ?? "", sub = r?.sub ?? "";
	const label = s.label || metric.short;
	const labelSize = { s: 15, m: 18, l: 22 }[s.labelSize ?? "m"];
	const alerting = !!r?.alert && !acknowledged && blink(c.now);
	const overspeed = metricId === "speed" && level === "crit";
	const filled = style === "solid" || overspeed || alerting;
	const back = overspeed || alerting ? (level === "warn" ? WARN : "#d3261d") : style === "solid" ? (r ? color : FAINT) : BACK;
	const dark = filled && back !== "#d3261d" && back !== FAINT;
	const ink = dark ? "#10151c" : !r ? MUTED : INK, soft = dark ? "#10151c" : filled ? "#ffe1de" : MUTED;
	const gaugeColor = filled ? ink : color, track = filled ? (dark ? "#00000030" : "#ffffff35") : FAINT;
	const limit = metricId === "speed" && c.game.v["truck.navigation.speed.limit"] > 0 ? String(speedOf(c.game, c.prefs, c.game.v["truck.navigation.speed.limit"])) : "";
	const bottom = labelSize ? text(limit ? 58 : 72, 133, label, { size: labelSize, width: limit ? 78 : 132, color: soft }) : "";
	const sign = limit ? limitSign(120, 120, 19, limit) : "";

	let body: string;
	if (r?.text) {
		body = icon(metric.icon, 56, 14, 32, gaugeColor) + text(72, 82, value, { size: 38, width: 132, color: ink, weight: 700 }) + text(72, 106, sub, { size: 18, width: 132, color: soft }) + bottom;
	} else if (r?.ratio !== undefined && (style === "arc" || style === "neon")) {
		const end = 150 + 240 * r.ratio, neon = style === "neon";
		body = arc(72, 74, 58, 150, 390, neon ? 3 : 10, track);
		if (neon) body += arc(72, 74, 58, 150, end, 14, gaugeColor, 'opacity="0.22"') + arc(72, 74, 58, 150, end, 8, gaugeColor, 'opacity="0.4"');
		body += arc(72, 74, 58, 150, end, neon ? 4 : 10, gaugeColor);
		body += text(72, 87, value, { size: 44, width: 84, color: neon && !filled && level === "ok" ? accent : ink, weight: 700 }) + text(72, 105, unit || sub, { size: 17, width: 76, color: soft }) + icon(metric.icon, 61, 28, 22, soft) + bottom + sign;
	} else if (r?.ratio !== undefined && style === "ring") {
		body = arc(72, 62, 48, -90, 269.9, 12, track) + arc(72, 62, 48, -90, -90 + 359.9 * r.ratio, 12, gaugeColor) + text(72, 72, value, { size: 36, width: 74, color: ink, weight: 700 }) + text(72, 90, unit, { size: 15, color: soft }) + bottom + sign;
	} else if (r?.ratio !== undefined && style === "bars") {
		const count = 10, on = Math.round(r.ratio * count);
		const bars = Array.from({ length: count }, (_, i) => `<rect x="${10 + i * 12.6}" y="${96 - i * 1.6}" width="9.5" height="${12 + i * 1.6}" rx="2" fill="${i < on ? gaugeColor : track}"/>`).join("");
		body = icon(metric.icon, 10, 12, 26, soft) + text(134, 34, unit, { size: 19, color: soft, anchor: "end" }) + text(72, 80, value, { size: 50, width: 124, color: ink, weight: 700 }) + bars + bottom + sign;
	} else {
		body = icon(metric.icon, 58, 12, 28, r ? gaugeColor : MUTED) + text(72, 88, value, { size: 54, width: 128, color: ink, weight: 700 }) + text(72, 110, (limit ? unit : sub) || unit, { size: 18, width: 132, color: soft }) + bottom + sign;
	}
	return svg(144, 144, back, body + overlay(c, 144, 144, s.feedback !== false));
}

function toastFace(title: string, amount: number, bad: boolean, g: Game): string {
	const color = bad ? CRIT : amount > 0 ? TONES.green : WARN;
	return svg(144, 144, mix(color, BACK, 0.3), icon(bad ? mdi.mdiAlert : mdi.mdiCash, 48, 14, 48, color) + text(72, 94, title, { size: 24, width: 134 }) + text(72, 124, amountText(amount, g), { size: 28, width: 134, color, weight: 700 }));
}
const amountText = (n: number, g: Game): string => {
	const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+$)/g, " ");
	return `${n < 0 ? "−" : "+"}${g.id === "ats" ? `$${s}` : `${s} €`}`;
};

export function mapPlaceholder(message: string, detail: string): string {
	return svg(144, 144, "#141b24", icon(mdi.mdiMap, 42, 20, 60, "#4a5768") + text(72, 104, message, { size: 20, width: 134, color: "#c3ccd6" }) + text(72, 126, detail, { size: 16, width: 134, color: MUTED }));
}

// ---------------------------------------------------------------- touch strip (200 x 100 per dial)

export type StripContent = {
	title: string;
	icon: string;
	value: string;
	unit?: string;
	sub?: string;
	ratio?: number;
	color?: string;
	/** Draws the bar as separate steps (retarder). */
	steps?: number;
	fill?: string;
	dots?: { count: number; index: number };
};

export function stripFace(c: FaceContext, s: StripContent, flash = true): string {
	const color = s.color ?? DEFAULT_COLOR;
	let body = icon(s.icon, 12, 9, 22, s.fill ? INK : color) + text(40, 27, s.title, { size: 18, width: 140, color: s.fill ? INK : MUTED, anchor: "start" });
	const size = fit(s.value, s.unit ? 118 : 176, 44, 20);
	const valueWidth = s.value.length * size * 0.47;
	body += text(12, 71, s.value, { size, weight: 700, anchor: "start" });
	if (s.unit) body += text(18 + valueWidth, 71, s.unit, { size: 19, color: s.fill ? INK : MUTED, anchor: "start" });
	if (s.sub) body += text(188, 71, s.sub, { size: 18, width: Math.max(40, 172 - valueWidth - (s.unit?.length ?? 0) * 9), color: s.fill ? INK : MUTED, anchor: "end" });
	if (s.steps) {
		const w = (176 - (s.steps - 1) * 4) / s.steps, on = Math.round((s.ratio ?? 0) * s.steps);
		for (let i = 0; i < s.steps; i++) body += `<rect x="${12 + i * (w + 4)}" y="82" width="${w}" height="8" rx="3" fill="${i < on ? color : FAINT}"/>`;
	} else if (s.ratio !== undefined) {
		body += `<rect x="12" y="83" width="176" height="7" rx="3.5" fill="${s.fill ? "#ffffff40" : FAINT}"/><rect x="12" y="83" width="${Math.max(7, 176 * s.ratio)}" height="7" rx="3.5" fill="${s.fill ? "#fff" : color}"/>`;
	} else if (s.dots && s.dots.count > 1) {
		const start = 100 - ((s.dots.count - 1) * 12) / 2;
		for (let i = 0; i < s.dots.count; i++) body += `<circle cx="${start + i * 12}" cy="87" r="${i === s.dots.index ? 4 : 2.5}" fill="${i === s.dots.index ? color : "#4a5768"}"/>`;
	}
	return svg(200, 100, s.fill ?? "#0b0f14", body + overlay(c, 200, 100, flash));
}

/** Origin, destination and progress of the current job. */
export function tripFace(c: FaceContext, from: string, to: string, progress: number, left: string): string {
	const x = 14 + 172 * progress;
	return svg(200, 100, "#0b0f14",
		text(12, 28, from, { size: 21, width: 82, color: "#c3ccd6", anchor: "start" }) + text(188, 28, to, { size: 21, width: 82, weight: 700, anchor: "end" }) +
		`<rect x="14" y="49" width="172" height="6" rx="3" fill="${FAINT}"/><rect x="14" y="49" width="${172 * progress}" height="6" rx="3" fill="${DEFAULT_COLOR}"/>` +
		`<circle cx="186" cy="52" r="6" fill="#0b0f14" stroke="${INK}" stroke-width="3"/>` +
		`<path d="M${x + 9} 52l-15 -9l4 9l-4 9z" fill="#ffd23f"/>` + text(100, 88, left, { size: 22, width: 176 }) + overlay(c, 200, 100, true));
}
