// Erzeugt die App-Icons als PNG ohne externe Abhängigkeiten (nur zlib).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
function inPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Silhouette eines Schlachtschiffs in Einheitskoordinaten (0..1)
const hull = [[0.08, 0.60], [0.92, 0.60], [0.86, 0.68], [0.16, 0.68]];
const parts = [
  hull,
  [[0.40, 0.60], [0.58, 0.60], [0.56, 0.50], [0.42, 0.50]], // Aufbau
  [[0.45, 0.50], [0.52, 0.50], [0.51, 0.38], [0.46, 0.38]], // Mast/Brücke
  [[0.58, 0.60], [0.64, 0.60], [0.63, 0.47], [0.59, 0.47]], // Schornstein
  [[0.22, 0.60], [0.32, 0.60], [0.31, 0.555], [0.23, 0.555]], // Turm vorn
  [[0.30, 0.575], [0.38, 0.565], [0.38, 0.575]], // Rohr
  [[0.68, 0.60], [0.78, 0.60], [0.77, 0.555], [0.69, 0.555]], // Turm achtern
];
function sample(u, v) {
  // Hintergrund: Himmel/Meer-Verlauf
  let col;
  if (v < 0.64) { const t = v / 0.64; col = [11 + 40 * t, 26 + 60 * t, 42 + 80 * t]; }
  else { const t = (v - 0.64) / 0.36; col = [16 - 8 * t, 52 - 20 * t, 82 - 30 * t]; }
  // Sonne
  const dx = u - 0.72, dy = v - 0.3;
  if (dx * dx + dy * dy < 0.012) col = [242, 196, 92];
  for (const p of parts) if (inPoly(u, v, p)) col = [20, 24, 30];
  // Kielwasser
  if (v > 0.68 && v < 0.70 && u > 0.18 && u < 0.95) col = [190, 210, 225];
  return col;
}
function render(size) {
  const ss = 3;
  return png(size, (x, y) => {
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < ss; i++) for (let j = 0; j < ss; j++) {
      const c = sample((x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size);
      r += c[0]; g += c[1]; b += c[2];
    }
    const n = ss * ss;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}
mkdirSync('public/icons', { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180], ['favicon.png', 64]]) {
  writeFileSync(`public/icons/${name}`, render(size));
}
console.log('Icons erzeugt.');
