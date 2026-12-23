import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Scene,
  Texture,
  TextureLoader,
  ShadowMaterial,
  Vector2,
  WebGLRenderer,
} from "three";
import { createInkUniforms, followTheme, readColor } from "./ink";
import { printPage } from "./pagePrint";

/**
 * The page as a crumpled sheet that opens flat.
 *
 * The motion is a cloth simulation run ahead of time (scripts/bake-paper.mjs) and
 * played back here, lit like an object on a desk. As the sheet comes to rest its
 * shading fades into the page's own colour and creases (.creases in main.css), so
 * the real page can take over without anything jumping.
 */
const OPEN_MS = 2300;

type Bake = {
  cols: number;
  rows: number;
  frames: Float32Array[];
  /** Width of the simulated sheet; its height is 1. */
  aspect: number;
};

async function loadBake(name: "wide" | "tall"): Promise<Bake> {
  const response = await fetch(`/paper/${name}.bin`);
  if (!response.ok || !response.body) throw new Error("No paper");
  const raw = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();

  const [cols, rows, count] = new Uint16Array(raw, 0, 3) as unknown as [
    number,
    number,
    number,
  ];
  const bytes = new Uint8Array(raw, 6);
  const size = cols * rows * 3;
  const total = size * count;
  const running = new Int16Array(size);
  const frames: Float32Array[] = [];
  for (let f = 0, n = 0; f < count; f++) {
    const frame = new Float32Array(size);
    for (let i = 0; i < size; i++, n++) {
      running[i]! += bytes[n]! | (bytes[total + n]! << 8);
      frame[i] = running[i]! / 8192;
    }
    frames.push(frame);
  }
  return { cols, rows, frames, aspect: name === "wide" ? 1.6 : 0.5 };
}

const clamp = (t: number) => Math.min(Math.max(t, 0), 1);
const smooth = (t: number) => t * t * (3 - 2 * t);

export type Paper = {
  /** Ease the ball slightly open, as an answer to hover. */
  loosen: (on: boolean) => void;
  /** Unfolds, then resolves once the sheet lies flat over the page. */
  open: () => Promise<void>;
  dispose: () => void;
};

/** Rejects when WebGL or the recording is unavailable. */
export async function createPaper(
  canvas: HTMLCanvasElement,
  page: HTMLElement,
): Promise<Paper> {
  // The same cut-off as the media query on .creases.
  const kind = window.matchMedia("(max-aspect-ratio: 9/10)").matches
    ? "tall"
    : "wide";
  const [bake, creases] = await Promise.all([
    loadBake(kind),
    new TextureLoader().loadAsync(`/paper/${kind}.webp`),
  ]);
  creases.premultiplyAlpha = true;
  const { cols, rows, frames } = bake;

  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  camera.position.z = 10;

  // ── The sheet ─────────────────────────────────────────────────────────────
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(cols * rows * 3), 3);
  const uv = new Float32Array(cols * rows * 2);
  const index: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      uv[i * 2] = c / (cols - 1);
      uv[i * 2 + 1] = 1 - r / (rows - 1);
      if (r === rows - 1 || c === cols - 1) continue;
      const [a, b, d, e] = [i, i + 1, i + cols, i + cols + 1];
      // Alternating diagonals, so folds don't all lean the same way.
      if ((r + c) & 1) index.push(a, d, b, b, d, e);
      else index.push(a, d, e, a, e, b);
    }
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(index);

  const ink = createInkUniforms();
  const own = {
    uPaper: ink.uPaper,
    uPrint: { value: new CanvasTexture(document.createElement("canvas")) },
    uCreases: { value: creases as Texture },
    uCreaseAlpha: { value: 1 },
    uSheet: { value: new Vector2(bake.aspect, 1) },
    /** 1 while it is an object in light, 0 once it is simply the page. */
    uLit: { value: 1 },
    uRadius: { value: 0.2 },
    uInk: ink.uInk,
    /** Dark paper is shown a little lighter until it is flat, or folds vanish. */
    uLift: { value: 0 },
  };
  const paper = new MeshLambertMaterial({ side: DoubleSide });
  paper.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vPage;\nvarying float vHigh;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPage = uv;\nvHigh = position.z;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        varying vec2 vPage;
        varying float vHigh;
        uniform vec3 uPaper;
        uniform sampler2D uPrint, uCreases;
        uniform float uCreaseAlpha;
        uniform vec2 uSheet;
        uniform float uLit, uRadius, uLift;
        uniform vec3 uInk;

        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        // Random heights joined by flat triangles: creased, where noise is lumpy.
        float facets(vec2 p) {
          vec2 q = vec2(p.x + p.y * 0.577, p.y * 1.155);
          vec2 i = floor(q), f = fract(q);
          float a = hash(i), d = hash(i + vec2(1, 1));
          return f.x > f.y
            ? a + (hash(i + vec2(1, 0)) - a) * (f.x - f.y) + (d - a) * f.y
            : a + (hash(i + vec2(0, 1)) - a) * (f.y - f.x) + (d - a) * f.x;
        }
        // Small dents between the big folds, too fine for the mesh to carry.
        float dents(vec2 p) {
          vec2 q = p + 0.16 * vec2(noise(p * 4.0), noise(p * 4.0 + 7.0));
          return facets(q * 7.0) + 0.45 * facets(q.yx * 17.0 + 3.0);
        }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
        {
          // Lean towards the true facet, so ridges stay crisp and hollows soft.
          vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          if (dot(facet, normal) < 0.0) facet = -facet;
          normal = normalize(mix(normal, facet, 0.35));

          vec2 at = vPage * uSheet;
          float e = 0.0015;
          float here = dents(at);
          vec2 slope = vec2(dents(at + vec2(e, 0.0)) - here,
                            dents(at + vec2(0.0, e)) - here) / e;
          normal = normalize(normal + vec3(slope * 0.028 * faceDirection, 0.0));
        }`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec4 printed = texture2D(uPrint, vPage);
        if (!gl_FrontFacing) printed.a = 0.0;
        vec3 surface = mix(uPaper, printed.rgb, printed.a);
        diffuseColor.rgb = pow(mix(surface, uInk, uLift * uLit), vec3(2.2));
        // Light reaches the bottom of a fold less easily than its rim.
        diffuseColor.rgb *= mix(1.0,
          0.6 + 0.4 * smoothstep(-0.3, 0.8, vHigh / uRadius), uLit);`,
      )
      .replace(
        "#include <dithering_fragment>",
        /* glsl */ `#include <dithering_fragment>
        float grain = (noise(vPage * uSheet * 900.0) - 0.5) * 0.02;
        vec4 fold = texture2D(uCreases, vPage) * uCreaseAlpha;
        vec3 flatPage = mix(uPaper * (1.0 - fold.a) + fold.rgb, printed.rgb, printed.a);
        gl_FragColor.rgb = mix(flatPage, gl_FragColor.rgb + grain, uLit);`,
      );
  };
  const sheet = new Mesh(geometry, paper);
  sheet.castShadow = true;
  sheet.receiveShadow = true;
  sheet.frustumCulled = false;
  scene.add(sheet);

  // ── The desk and the light ────────────────────────────────────────────────
  const ground = new ShadowMaterial({ opacity: 0.3 });
  const deskPlane = new PlaneGeometry(8, 8);
  const deskMesh = new Mesh(deskPlane, ground);
  deskMesh.receiveShadow = true;
  scene.add(deskMesh);

  const sun = new DirectionalLight(0xfff9f0, 2.15);
  sun.position.set(-1.5, 1.9, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 8;
  scene.add(sun);
  const sky = new AmbientLight(0xf8f3ea, 1.7);
  scene.add(sky);

  // ── Playback ──────────────────────────────────────────────────────────────
  let width = 1;
  const finish = frames.length - 1;

  /** Spline through the recorded frames, fitted to this window as it opens. */
  function pose(progress: number) {
    const time = clamp(progress) * finish;
    const k = Math.min(Math.floor(time), finish - 1);
    const t = time - k;
    const a = frames[Math.max(k - 1, 0)]!;
    const b = frames[k]!;
    const c = frames[k + 1]!;
    const d = frames[Math.min(k + 2, finish)]!;
    const t2 = t * t;
    const t3 = t2 * t;
    const wa = (-t3 + 2 * t2 - t) / 2;
    const wb = (3 * t3 - 5 * t2 + 2) / 2;
    const wc = (-3 * t3 + 4 * t2 + t) / 2;
    const wd = (t3 - t2) / 2;

    const opened = smooth(clamp(progress * 1.6));
    const settle = smooth(clamp((progress - 0.6) / 0.4));
    const ratio = width / bake.aspect;
    const ball = Math.sqrt(ratio);
    const sx = ball + (ratio - ball) * opened;
    const sy = ball + (1 - ball) * opened;
    const out = position.array;
    let lowest = 0;
    let highest = 0;
    for (let i = 0; i < out.length; i += 3) {
      const v = i / 3;
      const x = (a[i]! * wa + b[i]! * wb + c[i]! * wc + d[i]! * wd) * sx;
      const y =
        (a[i + 1]! * wa + b[i + 1]! * wb + c[i + 1]! * wc + d[i + 1]! * wd) *
        sy;
      const z =
        (a[i + 2]! * wa + b[i + 2]! * wb + c[i + 2]! * wc + d[i + 2]! * wd) *
        ball;
      out[i] = x + ((uv[v * 2]! - 0.5) * width - x) * settle;
      out[i + 1] = y + (uv[v * 2 + 1]! - 0.5 - y) * settle;
      out[i + 2] = z * (1 - settle);
      lowest = Math.min(lowest, out[i + 2]!);
      highest = Math.max(highest, out[i + 2]!);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    // It rests on the desk, whatever shape it is in.
    deskMesh.position.z = lowest - 0.004;
    own.uRadius.value = Math.max(highest, 0.02);
    own.uLit.value = 1 - smooth(clamp((progress - 0.72) / 0.28));
  }

  function print() {
    const old = own.uPrint.value;
    const texture = new CanvasTexture(
      printPage(page, canvas.clientWidth, canvas.clientHeight, ink.uPx.value),
    );
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    own.uPrint.value = texture;
    old.dispose();
  }

  let progress = 0;
  let loose = 0;
  let looseGoal = 0;
  let raf = 0;
  let last = 0;
  let opening: { from: number; at: number; done: () => void } | undefined;

  function render() {
    pose(progress);
    renderer.render(scene, camera);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(now - last, 64);
    last = now;
    if (opening) {
      opening.at += dt;
      const t = clamp(opening.at / OPEN_MS);
      // The simulation already accelerates like paper; only soften both ends.
      const eased = t + (smooth(t) - t) * 0.6;
      progress = opening.from + (1 - opening.from) * eased;
      render();
      if (t === 1) return opening.done();
    } else {
      loose += (looseGoal - loose) * (1 - Math.exp(-dt / 140));
      if (Math.abs(looseGoal - loose) < 0.0003) loose = looseGoal;
      progress = loose;
      render();
      if (loose === looseGoal) return;
    }
    raf = requestAnimationFrame(frame);
  }

  function wake() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    width = clientWidth / clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ink.uPx.value = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(clientWidth, clientHeight, false);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = 0.5;
    camera.bottom = -0.5;
    camera.updateProjectionMatrix();
    const reach = Math.hypot(width, 1) / 2 + 0.1;
    Object.assign(sun.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
    });
    sun.shadow.camera.updateProjectionMatrix();
    print();
    render();
  }

  const desk = new Color();
  const probe = document.createElement("canvas").getContext("2d");
  let sized = false;
  const stopTheme = followTheme(ink, () => {
    const css = getComputedStyle(document.documentElement);
    if (probe) readColor(probe, css.getPropertyValue("--bg3").trim(), desk);
    own.uCreaseAlpha.value =
      Number(css.getPropertyValue("--crease-alpha")) || 0;
    // Uniform colours bypass colour management; the clear colour does not.
    renderer.setClearColor(desk.clone().convertSRGBToLinear(), 1);
    const dark = ink.uInvert.value === 1;
    own.uLift.value = dark ? 0.24 : 0;
    ground.opacity = dark ? 0.5 : 0.24;
    if (sized) {
      print();
      render();
    }
  });
  resize();
  sized = true;
  window.addEventListener("resize", resize);

  return {
    loosen(on) {
      looseGoal = on ? 0.05 : 0;
      if (!opening) wake();
    },
    open() {
      // The page has settled since the first print; make the hand-over exact.
      print();
      return new Promise((done) => {
        opening = { from: progress, at: 0, done };
        wake();
      });
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      stopTheme();
      geometry.dispose();
      deskPlane.dispose();
      paper.dispose();
      ground.dispose();
      sun.dispose();
      own.uPrint.value.dispose();
      creases.dispose();
      renderer.dispose();
    },
  };
}
