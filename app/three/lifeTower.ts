import {
  BoxGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { createInkUniforms, followTheme, towerMaterial } from "./ink";

/**
 * Conway's Life with time as height. The live generation is printed on top in the
 * accent colour, then sinks one step at a time into its own history: still lifes
 * leave columns, blinkers leave lattices, gliders leave staircases.
 */
const SIZE = 16;
const DEPTH = 24;
const STEP_MS = 1100;
const SINK_MS = 480;
/** Long enough to read a pattern, short enough that it never settles for good. */
const TEND_EVERY = 20;

const GLIDER = [
  [1, 0],
  [2, 1],
  [0, 2],
  [1, 2],
  [2, 2],
] as const;

const wrap = (n: number) => ((n % SIZE) + SIZE) % SIZE;
const at = (x: number, y: number) => wrap(y) * SIZE + wrap(x);

function evolve(cells: Uint8Array) {
  const next = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let n = -cells[at(x, y)]!;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) n += cells[at(x + dx, y + dy)]!;
      next[at(x, y)] = n === 3 || (n === 2 && cells[at(x, y)]) ? 1 : 0;
    }
  }
  return next;
}

function addGlider(cells: Uint8Array) {
  const ox = Math.floor(Math.random() * SIZE);
  const oy = Math.floor(Math.random() * SIZE);
  const flipX = Math.random() < 0.5;
  const flipY = Math.random() < 0.5;
  // Clear a margin first, or it lands on a neighbour and is rubble a step later.
  for (let y = -1; y <= 3; y++)
    for (let x = -1; x <= 3; x++) cells[at(ox + x, oy + y)] = 0;
  for (const [x, y] of GLIDER)
    cells[at(ox + (flipX ? 2 - x : x), oy + (flipY ? 2 - y : y))] = 1;
}

export type LifeTower = {
  dropGlider: () => void;
  setPlaying: (on: boolean) => void;
  dispose: () => void;
};

/** Throws when WebGL is unavailable; the caller is expected to drop the figure. */
export function createLifeTower(
  canvas: HTMLCanvasElement,
  options: { playing: boolean; calm: boolean },
): LifeTower {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 200);
  const pivot = new Group();
  scene.add(pivot);

  const ink = createInkUniforms();
  const uSink = { value: 1 };
  const uDepth = { value: DEPTH };

  const box = new BoxGeometry(0.94, 1, 0.94);
  const geometry = new InstancedBufferGeometry();
  geometry.index = box.index;
  for (const name of ["position", "normal", "uv"])
    geometry.setAttribute(name, box.getAttribute(name));
  const cells = new InstancedBufferAttribute(
    new Float32Array(SIZE * SIZE * (DEPTH + 1) * 3),
    3,
  );
  geometry.setAttribute("aCell", cells);
  const material = towerMaterial(ink, { uSink, uDepth });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.position.y = DEPTH / 2 - 1.5;
  pivot.add(mesh);

  /** Newest first. */
  let history: Uint8Array[] = [];
  let sinceTended = 0;

  function advance(glider = false) {
    const next = evolve(history[0]!);
    sinceTended++;
    const population = next.reduce((sum, c) => sum + c, 0);
    if (glider || sinceTended >= TEND_EVERY || population < 24) {
      addGlider(next);
      sinceTended = 0;
    }
    history = [next, ...history.slice(0, DEPTH)];
  }

  function upload() {
    let count = 0;
    history.forEach((layer, i) => {
      for (let j = 0; j < layer.length; j++) {
        if (!layer[j]) continue;
        cells.setXYZ(
          count++,
          (j % SIZE) - (SIZE - 1) / 2,
          i - 1,
          Math.floor(j / SIZE) - (SIZE - 1) / 2,
        );
      }
    });
    geometry.instanceCount = count;
    cells.needsUpdate = true;
  }

  const seed = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < 4; i++) addGlider(seed);
  history = [seed];
  // Start with the past already written, so it never appears as a bare plate.
  for (let i = 0; i < DEPTH + 12; i++) advance();
  upload();

  let yaw = 0.62;
  let pitch = 0.5;
  let spin = 0;
  let playing = options.playing;
  let visible = false;
  let raf = 0;
  let last = 0;
  /** Milliseconds into the current generation. */
  let clock = SINK_MS;

  function step(glider = false) {
    advance(glider);
    upload();
    clock = options.calm && !playing ? SINK_MS : 0;
  }

  function render() {
    const t = Math.min(clock / SINK_MS, 1);
    uSink.value = 1 - (1 - t) ** 3;
    pivot.rotation.y = yaw;
    camera.position.set(0, Math.sin(pitch) * 80, Math.cos(pitch) * 80);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(now - last, 64);
    last = now;

    clock += dt;
    if (playing && clock >= STEP_MS) step();
    if (!dragging && spin) {
      yaw += spin * dt;
      spin *= Math.exp(-dt / 260);
      if (Math.abs(spin) < 0.00002) spin = 0;
    }
    render();
    if (playing || spin || dragging || clock < SINK_MS) wake();
  }

  function wake() {
    if (raf || !visible || document.hidden) return;
    const resting = performance.now() - last > 100;
    if (resting) last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ink.uPx.value = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    // Fit the turning footprint in both directions.
    const half = Math.max(16.5, (12.2 * h) / w);
    camera.top = half;
    camera.bottom = -half;
    camera.right = (half * w) / h;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    render();
  }

  // ── Turning it by hand ────────────────────────────────────────────────────
  let dragging = false;
  let px = 0;
  let py = 0;
  let pt = 0;

  const onDown = (e: PointerEvent) => {
    if (e.button) return;
    dragging = true;
    spin = 0;
    px = e.clientX;
    py = e.clientY;
    pt = e.timeStamp;
    canvas.setPointerCapture(e.pointerId);
    wake();
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = (e.clientX - px) * 0.008;
    yaw += dx;
    // Touch keeps vertical movement for scrolling the page.
    if (e.pointerType !== "touch")
      pitch = Math.min(1.35, Math.max(0.12, pitch + (e.clientY - py) * 0.006));
    spin = options.calm ? 0 : dx / Math.max(e.timeStamp - pt, 8);
    px = e.clientX;
    py = e.clientY;
    pt = e.timeStamp;
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (e.timeStamp - pt > 80) spin = 0;
    wake();
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  document.addEventListener("visibilitychange", wake);

  const stopTheme = followTheme(ink, render);
  const sized = new ResizeObserver(resize);
  sized.observe(canvas);
  const seen = new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    if (visible) wake();
    else {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  });
  seen.observe(canvas);

  return {
    dropGlider() {
      step(true);
      if (options.calm && !playing) render();
      else wake();
    },
    setPlaying(on) {
      playing = on;
      wake();
    },
    dispose() {
      cancelAnimationFrame(raf);
      visible = false;
      stopTheme();
      sized.disconnect();
      seen.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      document.removeEventListener("visibilitychange", wake);
      box.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
