import { Resvg } from "@resvg/resvg-js";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

let fontFiles: string[] = [];

/** Fonts are bundled so keys look the same on every machine; Segoe UI only backs up scripts Barlow lacks. */
export function useFonts(dir: string): void {
	fontFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".ttf")).map((f) => path.join(dir, f));
	const fallback = path.join(process.env.WINDIR ?? "C:\\Windows", "Fonts", "seguisb.ttf");
	if (fs.existsSync(fallback)) fontFiles.push(fallback);
}

function render(svg: string) {
	return new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Barlow Condensed" } }).render();
}

export function svgToPng(svg: string): Buffer {
	return render(svg).asPng();
}

export function svgToPixels(svg: string): { width: number; height: number; data: Buffer } {
	const image = render(svg);
	return { width: image.width, height: image.height, data: image.pixels };
}

export const dataUri = (png: Buffer): string => `data:image/png;base64,${png.toString("base64")}`;

const CRC = new Uint32Array(256).map((_, n) => {
	for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
	return n >>> 0;
});

function chunk(type: string, body: Buffer): Buffer {
	const out = Buffer.alloc(body.length + 12);
	out.writeUInt32BE(body.length, 0);
	out.write(type, 4, "latin1");
	body.copy(out, 8);
	let crc = 0xffffffff;
	for (let i = 4; i < body.length + 8; i++) crc = CRC[(crc ^ out[i]) & 0xff] ^ (crc >>> 8);
	out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 8);
	return out;
}

/** Cuts an opaque rectangle out of a rendered image and encodes it as PNG. */
export function cropToPng(image: { width: number; data: Buffer }, x: number, y: number, w: number, h: number): Buffer {
	const rows = Buffer.alloc(h * (w * 3 + 1));
	let o = 0;
	for (let r = 0; r < h; r++) {
		rows[o++] = 0;
		let i = ((y + r) * image.width + x) * 4;
		for (let c = 0; c < w; c++, i += 4) {
			rows[o++] = image.data[i];
			rows[o++] = image.data[i + 1];
			rows[o++] = image.data[i + 2];
		}
	}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(w, 0);
	header.writeUInt32BE(h, 4);
	header[8] = 8;
	header[9] = 2;
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", zlib.deflateSync(rows, { level: 3 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
