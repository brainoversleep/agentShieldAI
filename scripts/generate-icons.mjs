/**
 * Generates the AgentShield icon set (PNG + SVG) with zero dependencies.
 *
 * Design: an indigo→violet shield with a bold white check (trust) and a cyan
 * four-point "AI spark" at the top right (AI-aware). Small sizes drop the spark
 * and thicken the check so the mark stays legible at 16px.
 * A grey "-off" variant is shown in the toolbar while protection is paused.
 *
 * Run: npm run icons
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(OUT, { recursive: true });

// ── Geometry (128-unit design grid) ─────────────────────────────────────────
const SHIELD_D =
  'M64 6 C80 15 96 19 112 20 L112 58 C112 89 92 110 64 122 C36 110 16 89 16 58 L16 20 C32 19 48 15 64 6 Z';

function cubic(p0, p1, p2, p3, steps = 48) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

function shieldPolygon() {
  const P = (x, y) => [x, y];
  let pts = [P(64, 6)];
  pts = pts.concat(cubic(P(64, 6), P(80, 15), P(96, 19), P(112, 20)));
  pts.push(P(112, 58));
  pts = pts.concat(cubic(P(112, 58), P(112, 89), P(92, 110), P(64, 122)));
  pts = pts.concat(cubic(P(64, 122), P(36, 110), P(16, 89), P(16, 58)));
  pts.push(P(16, 20));
  pts = pts.concat(cubic(P(16, 20), P(32, 19), P(48, 15), P(64, 6)));
  return pts;
}

function starPolygon(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? R : r;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  return pts;
}

const SHIELD = shieldPolygon();
const CHECK = [[40, 64], [57, 81], [89, 47]];

function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function polyEdgeDist(poly, x, y) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(x, y, poly[j], poly[i]));
  return d;
}

function polylineDist(line, x, y) {
  let d = Infinity;
  for (let i = 1; i < line.length; i++) d = Math.min(d, segDist(x, y, line[i - 1], line[i]));
  return d;
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const THEMES = {
  on: { top: hex('#6366F1'), bottom: hex('#6D28D9'), rim: hex('#312E81'), spark: hex('#22D3EE') },
  off: { top: hex('#94A3B8'), bottom: hex('#64748B'), rim: hex('#334155'), spark: hex('#CBD5E1') },
};

// ── Rasterizer ───────────────────────────────────────────────────────────────
function render(size, theme) {
  const t = THEMES[theme];
  const small = size <= 32;
  const SS = 4; // 4x4 supersampling
  const scale = 128 / size;
  const checkHalf = small ? 11 : 8.5;
  const rimWidth = small ? 0 : 2.2;
  const spark = small ? null : starPolygon(104, 24, 17, 5.5);
  const sparkRing = spark ? starPolygon(104, 24, 23, 9) : null;
  const px = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = (x + (sx + 0.5) / SS) * scale;
          const uy = (y + (sy + 0.5) / SS) * scale;
          let col = null;
          let alpha = 0;
          if (inside(SHIELD, ux, uy)) {
            const k = Math.min(1, Math.max(0, (uy - 6) / 116 * 0.85 + (ux - 16) / 96 * 0.15));
            col = mix(t.top, t.bottom, k);
            alpha = 1;
            if (rimWidth && polyEdgeDist(SHIELD, ux, uy) < rimWidth) col = t.rim;
            if (polylineDist(CHECK, ux, uy) <= checkHalf) col = [255, 255, 255];
          }
          // Spark sits over the shield's top-right corner with a cut-out ring.
          if (sparkRing && inside(sparkRing, ux, uy)) {
            col = null;
            alpha = 0;
          }
          if (spark && inside(spark, ux, uy)) {
            col = t.spark;
            alpha = 1;
          }
          if (col) {
            r += col[0] * alpha; g += col[1] * alpha; b += col[2] * alpha; a += alpha;
          }
        }
      }
      const n = SS * SS;
      const i = (y * size + x) * 4;
      if (a > 0) {
        px[i] = Math.round(r / a); px[i + 1] = Math.round(g / a); px[i + 2] = Math.round(b / a);
      }
      px[i + 3] = Math.round((a / n) * 255);
    }
  }
  return px;
}

// ── PNG encoder ─────────────────────────────────────────────────────────────
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const theme of ['on', 'off']) {
  for (const size of [16, 32, 48, 128]) {
    const name = `icon${theme === 'off' ? '-off' : ''}-${size}.png`;
    writeFileSync(join(OUT, name), png(size, render(size, theme)));
    console.log('wrote', name);
  }
}
// Large preview for store listing / docs.
writeFileSync(join(OUT, 'icon-512.png'), png(512, render(512, 'on')));

// Vector master (used in docs and as the source of truth for the design).
const star = (cx, cy, R, r) =>
  starPolygon(cx, cy, R, r).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z';
writeFileSync(
  join(OUT, 'icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="AgentShield AI">
  <defs>
    <linearGradient id="g" x1="0.3" y1="0" x2="0.6" y2="1">
      <stop offset="0" stop-color="#6366F1"/><stop offset="1" stop-color="#6D28D9"/>
    </linearGradient>
    <mask id="m"><rect width="128" height="128" fill="#fff"/><path d="${star(104, 24, 23, 9)}" fill="#000"/></mask>
  </defs>
  <g mask="url(#m)">
    <path d="${SHIELD_D}" fill="url(#g)" stroke="#312E81" stroke-width="4.4" stroke-linejoin="round" paint-order="stroke"/>
    <path d="M40 64 L57 81 L89 47" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <path d="${star(104, 24, 17, 5.5)}" fill="#22D3EE"/>
</svg>
`,
);
console.log('wrote icon.svg, icon-512.png');
