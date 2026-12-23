/**
 * Crumples a sheet of paper and opens it again, then saves the opening.
 *
 *   node scripts/bake-paper.mjs
 *
 * Position-based cloth: stretch is almost rigid, bending is weak, and the hard
 * folds made while crushing become the sheet's new rest shape. That last part is
 * what makes it paper and not fabric: it opens creased. Too slow for page load,
 * so the frames ship as public/paper/*.bin and app/three/paper.ts plays them.
 *
 * File, gzipped: uint16 columns, rows, frames, then x, y, z of every vertex as
 * int16 (1/8192 of the sheet's height), each frame a difference from the last,
 * low bytes and high bytes apart because that compresses far better.
 *
 * Also writes the creases that stay in the page afterwards, public/paper/*.webp:
 * shade as black, light as white, strength in the alpha channel.
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// Comes with @nuxt/image; pnpm keeps it out of the top-level node_modules.
const sharp = createRequire(
  new URL("../node_modules/.pnpm/node_modules/", import.meta.url),
)("sharp");

const FRAMES = 14;
const SHEETS = [
  { name: "wide", aspect: 1.6, cols: 89, rows: 57, seed: 5 },
  { name: "tall", aspect: 0.5, cols: 51, rows: 99, seed: 8 },
];

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── The creases left in the page ────────────────────────────────────────────
// hash, noise, facets and dents mirror the shader in app/three/paper.ts, so the
// animation settles into exactly the folds that are waiting underneath it.
const fract = (v) => v - Math.floor(v);
const mix = (a, b, t) => a + (b - a) * t;
function hash(x, y) {
  x = fract(x * 123.34);
  y = fract(y * 456.21);
  const d = x * (x + 45.32) + y * (y + 45.32);
  return fract((x + d) * (y + d));
}
function noise(x, y) {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  let [fx, fy] = [x - ix, y - iy];
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return mix(
    mix(hash(ix, iy), hash(ix + 1, iy), fx),
    mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx),
    fy,
  );
}
function facets(px, py) {
  const x = px + py * 0.577;
  const y = py * 1.155;
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - ix, y - iy];
  const a = hash(ix, iy);
  const d = hash(ix + 1, iy + 1);
  return fx > fy
    ? a + (hash(ix + 1, iy) - a) * (fx - fy) + (d - a) * fy
    : a + (hash(ix, iy + 1) - a) * (fy - fx) + (d - a) * fx;
}
function dents(x, y) {
  const qx = x + 0.16 * noise(x * 4, y * 4);
  const qy = y + 0.16 * noise(x * 4 + 7, y * 4 + 7);
  return facets(qx * 7, qy * 7) + 0.45 * facets(qy * 17 + 3, qx * 17 + 3);
}

async function saveCreases({ name, aspect, cols, rows }, frame) {
  const height = aspect > 1 ? 1000 : 1600;
  const width = Math.round(height * aspect);
  const sun = [-1.5, 1.9, 3.1].map((v) => v / Math.hypot(1.5, 1.9, 3.1));
  const z = (c, r) =>
    frame[
      (Math.min(Math.max(r, 0), rows - 1) * cols +
        Math.min(Math.max(c, 0), cols - 1)) *
        3 +
        2
    ];
  // Smoothly sampled height of the last recorded, still creased, frame.
  const sheet = (x, down) => {
    const c = x * (cols - 1);
    const r = down * (rows - 1);
    const [ic, ir] = [Math.floor(c), Math.floor(r)];
    const s = (t) => t * t * (3 - 2 * t);
    const [u, v] = [s(c - ic), s(r - ir)];
    return mix(
      mix(z(ic, ir), z(ic + 1, ir), u),
      mix(z(ic, ir + 1), z(ic + 1, ir + 1), u),
      v,
    );
  };

  const shade = (x, down) => {
    const [px, py] = [x * aspect, 1 - down];
    const e = 0.0015;
    const here = dents(px, py);
    let nx = ((dents(px + e, py) - here) / e) * 0.028;
    let ny = ((dents(px, py + e) - here) / e) * 0.028;
    if (down >= 0 && down <= 1) {
      // The sheet's own folds fade towards the edges: copies meet at top and
      // bottom, and a curled side would leave a dark smudge.
      const keep =
        (Math.min(down, 1 - down, 0.12) / 0.12) *
        (Math.min(Math.max(x, 0), Math.max(1 - x, 0), 0.12) / 0.12);
      const w = 0.004;
      nx -=
        ((sheet(x + w, down) - sheet(x - w, down)) / (2 * w * aspect)) * keep;
      ny += ((sheet(x, down + w) - sheet(x, down - w)) / (2 * w)) * keep;
    }
    const n = Math.hypot(nx, ny, 1);
    const facing = Math.max((nx * sun[0] + ny * sun[1] + sun[2]) / n, 0);
    const light = (2.15 * facing + 1.7) / (2.15 * sun[2] + 1.7);
    return light ** (1 / 2.2) - 1;
  };

  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [u, v] = [x / width, y / height];
      // The page is taller than one sheet: run the bottom into the next top.
      const join = Math.max((v - 0.86) / 0.14, 0);
      const blend = join * join * (3 - 2 * join);
      let s = shade(u, v);
      if (blend) s = mix(s, shade(u, v - 1), blend);
      const i = (y * width + x) * 4;
      pixels.fill(s > 0 ? 255 : 0, i, i + 3);
      pixels[i + 3] = Math.round(Math.min(Math.abs(s), 1) * 255);
    }
  const file = new URL(`../public/paper/${name}.webp`, import.meta.url);
  const { size } = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .webp({ quality: 60, alphaQuality: 70, effort: 6 })
    .toFile(file.pathname);
  console.warn(name, "creases", `${Math.round(size / 1024)} kB`);
}

async function bake({ name, aspect, cols, rows, seed }) {
  const rnd = random(seed);
  const count = cols * rows;
  const cell = 1 / (rows - 1);
  const flat = new Float64Array(count * 3);
  const p = new Float64Array(count * 3);
  const old = new Float64Array(count * 3);

  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = (r * cols + c) * 3;
      flat[i] = (c / (cols - 1) - 0.5) * aspect;
      flat[i + 1] = 0.5 - r / (rows - 1);
    }
  p.set(flat);
  // A few broad random bulges decide which way it buckles first.
  const bulges = Array.from({ length: 9 }, () => [
    (rnd() - 0.5) * aspect,
    rnd() - 0.5,
    (rnd() - 0.5) * 0.12,
    0.1 + rnd() * 0.2,
  ]);
  for (let i = 0; i < count * 3; i += 3)
    for (const [x, y, h, w] of bulges)
      p[i + 2] +=
        h * Math.exp(-((p[i] - x) ** 2 + (p[i + 1] - y) ** 2) / (w * w)) +
        (rnd() - 0.5) * cell * 0.05;
  old.set(p);

  const A = [];
  const B = [];
  const rest = [];
  const stiff = [];
  const link = (r1, c1, r2, c2, k) => {
    if (r2 < 0 || c2 < 0 || r2 >= rows || c2 >= cols) return;
    const a = (r1 * cols + c1) * 3;
    const b = (r2 * cols + c2) * 3;
    A.push(a);
    B.push(b);
    rest.push(Math.hypot(flat[a] - flat[b], flat[a + 1] - flat[b + 1]));
    stiff.push(k);
  };
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      link(r, c, r, c + 1, 1);
      link(r, c, r + 1, c, 1);
      link(r, c, r + 1, c + 1, 0.9);
      link(r, c, r + 1, c - 1, 0.9);
    }
  const bendFrom = A.length;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      link(r, c, r, c + 2, 0.12);
      link(r, c, r + 2, c, 0.12);
      link(r, c, r + 2, c + 2, 0.05);
      link(r, c, r + 2, c - 2, 0.05);
    }
  const flatRest = rest.slice();

  // Alternate direction each pass, or the sheet drifts towards one corner.
  function solve(passes) {
    for (let n = 0; n < passes; n++)
      for (let q = 0; q < A.length; q++) {
        const j = n & 1 ? A.length - 1 - q : q;
        const a = A[j];
        const b = B[j];
        const dx = p[b] - p[a];
        const dy = p[b + 1] - p[a + 1];
        const dz = p[b + 2] - p[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const f = ((d - rest[j]) / d) * 0.5 * stiff[j];
        p[a] += dx * f;
        p[a + 1] += dy * f;
        p[a + 2] += dz * f;
        p[b] -= dx * f;
        p[b + 1] -= dy * f;
        p[b + 2] -= dz * f;
      }
  }

  const gap = cell * 0.75;
  function keepApart() {
    const grid = new Map();
    const at = (v) => Math.floor(v / gap) + 512;
    for (let i = 0; i < count; i++) {
      const key =
        (at(p[i * 3]) << 20) | (at(p[i * 3 + 1]) << 10) | at(p[i * 3 + 2]);
      const list = grid.get(key);
      if (list) list.push(i);
      else grid.set(key, [i]);
    }
    for (let i = 0; i < count; i++) {
      const a = i * 3;
      const [gx, gy, gz] = [at(p[a]), at(p[a + 1]), at(p[a + 2])];
      for (let x = gx - 1; x <= gx + 1; x++)
        for (let y = gy - 1; y <= gy + 1; y++)
          for (let z = gz - 1; z <= gz + 1; z++) {
            const list = grid.get((x << 20) | (y << 10) | z);
            if (!list) continue;
            for (const j of list) {
              if (j <= i) continue;
              const near =
                Math.abs((i % cols) - (j % cols)) < 3 &&
                Math.abs(Math.floor(i / cols) - Math.floor(j / cols)) < 3;
              if (near) continue;
              const b = j * 3;
              const dx = p[b] - p[a];
              const dy = p[b + 1] - p[a + 1];
              const dz = p[b + 2] - p[a + 2];
              const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
              if (d >= gap || d < 1e-9) continue;
              const f = ((gap - d) / d) * 0.4;
              p[a] -= dx * f;
              p[a + 1] -= dy * f;
              p[a + 2] -= dz * f;
              p[b] += dx * f;
              p[b + 1] += dy * f;
              p[b + 2] += dz * f;
            }
          }
    }
  }

  function coast(damping) {
    for (let i = 0; i < p.length; i++) {
      const v = (p[i] - old[i]) * damping;
      old[i] = p[i];
      p[i] += v;
    }
  }

  // ── Crush: a hand closing, lumpy rather than a perfect sphere ─────────────
  const lumps = Array.from({ length: 7 }, () => {
    const z = rnd() * 2 - 1;
    const t = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    return [Math.cos(t) * s, Math.sin(t) * s, z, (rnd() - 0.6) * 0.3];
  });
  // Left alone, the sheet only lines the inside of the hand and stays hollow.
  // Some patches get pushed deeper than others, which is what folds it through.
  const waves = Array.from({ length: 6 }, () => {
    const t = rnd() * Math.PI * 2;
    const f = 9 + rnd() * 14;
    return [Math.cos(t) * f, Math.sin(t) * f, rnd() * 6.28];
  });
  const depth = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (const [x, y, at] of waves)
      sum += Math.sin(flat[i * 3] * x + flat[i * 3 + 1] * y + at);
    depth[i] = Math.min(Math.max(0.72 + sum * 0.15, 0.3), 1);
  }

  const CRUSH = 460;
  const from = Math.hypot(aspect, 1) / 2;
  const to = 0.185 * Math.sqrt(aspect);
  for (let step = 0; step < CRUSH; step++) {
    const t = Math.min(step / (CRUSH * 0.85), 1);
    const radius = from + (to - from) * (1 - (1 - t) ** 1.7);
    coast(0.9);
    solve(10);
    keepApart();
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.hypot(p[i], p[i + 1], p[i + 2]) || 1e-9;
      const free = Math.max((t - 0.8) / 0.2, 0);
      let limit = radius * (depth[i / 3] + (1 - depth[i / 3]) * free * 0.75);
      for (const [x, y, z, h] of lumps) {
        const facing = (p[i] * x + p[i + 1] * y + p[i + 2] * z) / d;
        if (facing > 0) limit += radius * h * facing ** 4 * t;
      }
      if (d <= limit) continue;
      const f = 1 + (limit / d - 1) * 0.6;
      p[i] *= f;
      p[i + 1] *= f;
      p[i + 2] *= f;
    }
    solve(4);
  }

  // The folds set: bends keep most of the shape they were crushed into.
  for (let j = bendFrom; j < A.length; j++) {
    const d = Math.hypot(
      p[A[j]] - p[B[j]],
      p[A[j] + 1] - p[B[j] + 1],
      p[A[j] + 2] - p[B[j] + 2],
    );
    const bent = 1 - Math.min(d / flatRest[j], 1);
    // Gentle curves spring back; only sharp folds are remembered.
    rest[j] =
      flatRest[j] * (1 - Math.min(Math.max(bent - 0.03, 0) * 0.75, 0.3));
  }

  // ── Open: pulled out by its edges, the middle follows ─────────────────────
  // Edges tucked behind, so the reader faces the closed, printed side.
  let front = 0;
  for (let i = 0; i < p.length; i += 3) {
    const edge = Math.max(Math.abs(flat[i] / aspect), Math.abs(flat[i + 1]));
    front += p[i + 2] * (edge - 0.33);
  }
  if (front > 0) for (let i = 2; i < p.length; i += 3) p[i] *= -1;
  const frames = [p.slice()];
  const creased = rest.slice();
  const OPEN = 390;
  old.set(p);
  for (let step = 1; step <= OPEN; step++) {
    const t = step / OPEN;
    coast(0.86);
    // Pleats give way as the sheet tightens; held longer, they twist into cords.
    const give = Math.min(Math.max(t / 0.28, 0), 1) * 0.96;
    for (let j = bendFrom; j < A.length; j++)
      rest[j] = creased[j] + (flatRest[j] - creased[j]) * give;
    for (let i = 0; i < p.length; i += 3) {
      const edge = Math.max(
        Math.abs(flat[i] / aspect) * 2,
        Math.abs(flat[i + 1]) * 2,
      );
      const pull =
        (0.0007 + 0.075 * t ** 2.3) *
        (0.25 + 0.75 * Math.max(edge ** 3, Math.min(t * 2.2, 1)));
      p[i] += (flat[i] - p[i]) * pull;
      p[i + 1] += (flat[i + 1] - p[i + 1]) * pull;
      p[i + 2] -= p[i + 2] * pull * 0.6;
    }
    solve(10);
    if (step % (OPEN / (FRAMES - 1)) === 0) frames.push(p.slice());
  }

  // ── Save ──────────────────────────────────────────────────────────────────
  const total = count * 3 * FRAMES;
  const bytes = new Uint8Array(6 + total * 2);
  new Uint16Array(bytes.buffer, 0, 3).set([cols, rows, FRAMES]);
  let last = new Int16Array(count * 3);
  let n = 0;
  frames.forEach((frame) => {
    const now = Int16Array.from(frame, (v) => Math.round(v * 8192));
    for (let i = 0; i < now.length; i++) {
      const delta = (now[i] - last[i]) & 0xffff;
      bytes[6 + n] = delta & 255;
      bytes[6 + total + n] = delta >> 8;
      n++;
    }
    last = now;
  });
  const packed = gzipSync(bytes, { level: 9 });
  writeFileSync(
    new URL(`../public/paper/${name}.bin`, import.meta.url),
    packed,
  );

  // Share of the sheet still bunched up, per frame. Should reach 0 before the end.
  const bunched = (f) => {
    let n = 0;
    for (let j = 0; j < bendFrom; j++)
      if (
        Math.hypot(f[A[j]] - f[B[j]], f[A[j] + 1] - f[B[j] + 1]) <
        flatRest[j] * 0.6
      )
        n++;
    return `${((n / bendFrom) * 100).toFixed(1)}%`;
  };
  await saveCreases({ name, aspect, cols, rows }, frames[FRAMES - 1]);

  const spread = (f) =>
    [0, 1, 2].map((axis) => {
      let max = 0;
      for (let i = axis; i < f.length; i += 3)
        max = Math.max(max, Math.abs(f[i]));
      return +max.toFixed(3);
    });
  console.warn(
    name,
    `${Math.round(packed.length / 1024)} kB`,
    frames.map(bunched).join(" "),
    frames.map((f) => spread(f)[0]).join(" "),
  );
}

const only = process.argv[2];
for (const sheet of SHEETS) if (!only || only === sheet.name) await bake(sheet);
