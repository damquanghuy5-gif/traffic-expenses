// Vẽ icon app (nền xanh dương, tuyến đường A → B màu trắng) ra icons/icon-192.png và icon-512.png.
// Chạy: node tools/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc = (buf) => {
	let c = 0xffffffff;
	for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const td = Buffer.concat([Buffer.from(type), data]);
	const c = Buffer.alloc(4);
	c.writeUInt32BE(crc(td));
	return Buffer.concat([len, td, c]);
}

function icon(size) {
	const bg = [29, 78, 216];
	const fg = [255, 255, 255];
	const raw = Buffer.alloc(size * (size * 3 + 1));
	const s = size / 512;
	const cx = size / 2;
	// Hai điểm nối bằng đường chéo, nằm trong vùng an toàn của icon maskable (bán kính ~40%)
	const ax = cx - 95 * s, ay = cx + 95 * s, bx = cx + 95 * s, by = cx - 95 * s;
	const inside = (x, y) => {
		if (Math.hypot(x - ax, y - ay) <= 42 * s) return true;
		const db = Math.hypot(x - bx, y - by);
		if (db <= 46 * s && db >= 22 * s) return true; // điểm đến: vòng tròn rỗng
		// đoạn thẳng nối hai điểm, dày 26
		const vx = bx - ax, vy = by - ay;
		const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
		const px = ax + t * vx, py = ay + t * vy;
		return t < 0.78 && Math.hypot(x - px, y - py) <= 13 * s;
	};
	for (let y = 0; y < size; y++) {
		const row = y * (size * 3 + 1);
		raw[row] = 0;
		for (let x = 0; x < size; x++) {
			// khử răng cưa 4x4
			let hit = 0;
			for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) hit += inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4);
			const a = hit / 16;
			for (let k = 0; k < 3; k++) raw[row + 1 + x * 3 + k] = Math.round(bg[k] * (1 - a) + fg[k] * a);
		}
	}
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0);
	ihdr.writeUInt32BE(size, 4);
	ihdr[8] = 8;
	ihdr[9] = 2; // RGB
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0)),
	]);
}

for (const size of [192, 512]) writeFileSync(new URL(`../icons/icon-${size}.png`, import.meta.url), icon(size));
console.log('ok');
