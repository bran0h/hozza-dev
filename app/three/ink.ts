import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  type BufferGeometry,
  type IUniform,
} from "three";

/**
 * The engraving look every 3D piece on the site shares: flat paper faces, shade
 * built from hatching instead of gradients, ink outlines, one accent.
 *
 * Colours are read from the page's own tokens, so the theme toggle and the accent
 * picker reach the 3D without either of them knowing it exists.
 */
export type InkUniforms = {
  uPaper: IUniform<Color>;
  uInk: IUniform<Color>;
  uAccent: IUniform<Color>;
  /** 1 when the ink is lighter than the paper: hatching then marks light, not shade. */
  uInvert: IUniform<number>;
  /** Device pixels per CSS pixel, so line weight survives a retina screen. */
  uPx: IUniform<number>;
};

type Tone = "paper" | "accent" | "ink";

const shade = (gap = 3.6, edge = 0.55) => /* glsl */ `
  #define HATCH_GAP ${gap.toFixed(2)}
  #define EDGE ${edge.toFixed(2)}
  uniform vec3 uPaper, uInk, uAccent;
  uniform float uInvert, uPx;

  float ruled(float at, float spacing, float weight) {
    float d = abs(fract(at / spacing) - 0.5) * spacing;
    return 1.0 - smoothstep(weight * 0.5 - 0.5, weight * 0.5 + 0.5, d);
  }

  float hatch(vec3 n) {
    float lit = dot(normalize(n), normalize(vec3(-0.45, 0.8, 0.5))) * 0.5 + 0.5;
    float amount = mix(1.0 - lit, lit * 0.8, uInvert);
    vec2 p = gl_FragCoord.xy;
    float gap = HATCH_GAP * uPx;
    float a = ruled((p.x + p.y) * 0.7071, gap, smoothstep(0.14, 0.9, amount) * gap * 0.8);
    float b = ruled((p.x - p.y) * 0.7071, gap, smoothstep(0.62, 1.1, amount) * gap * 0.7);
    return max(a * step(0.16, amount), b * step(0.63, amount));
  }

  float boxEdge(vec2 uv) {
    vec2 d = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(1e-5));
    return 1.0 - smoothstep(EDGE * uPx, EDGE * uPx + 1.0, min(d.x, d.y));
  }

  vec3 engrave(vec3 n, vec2 uv, float edges, float accent) {
    float line = hatch(n);
    vec3 plain = mix(uPaper, uInk, line * 0.85);
    vec3 loud = mix(uAccent, mix(uInk, uPaper, uInvert), line * 0.35);
    return mix(mix(plain, loud, accent), uInk, boxEdge(uv) * edges);
  }
`;

export function createInkUniforms(): InkUniforms {
  return {
    uPaper: { value: new Color() },
    uInk: { value: new Color() },
    uAccent: { value: new Color() },
    uInvert: { value: 0 },
    uPx: { value: 1 },
  };
}

/** Any CSS colour to 0..1 sRGB. A 2D context normalises whatever was authored. */
export function readColor(
  probe: CanvasRenderingContext2D,
  css: string,
  into: Color,
) {
  probe.fillStyle = "#000";
  probe.fillStyle = css;
  const hex = Number.parseInt(String(probe.fillStyle).slice(1, 7), 16);
  // Written straight through: the shader outputs sRGB and does no conversion.
  into.setRGB(
    ((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255,
    (hex & 255) / 255,
  );
}

/** Keeps the uniforms in step with the page tokens. Returns a stop function. */
export function followTheme(u: InkUniforms, onChange: () => void) {
  const root = document.documentElement;
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return () => {};

  const read = () => {
    const css = getComputedStyle(root);
    readColor(probe, css.getPropertyValue("--bg").trim(), u.uPaper.value);
    readColor(probe, css.getPropertyValue("--fg").trim(), u.uInk.value);
    readColor(probe, css.getPropertyValue("--primary").trim(), u.uAccent.value);
    const sum = (c: Color) => c.r + c.g + c.b;
    u.uInvert.value = sum(u.uInk.value) > sum(u.uPaper.value) ? 1 : 0;
    onChange();
  };

  read();
  const observer = new MutationObserver(read);
  observer.observe(root, { attributeFilter: ["class", "style"] });
  return () => observer.disconnect();
}

/** `edges` outlines each face from its UVs, so it only makes sense on boxes. */
export function inkMaterial(u: InkUniforms, tone: Tone, edges = false) {
  return new ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vN = normalMatrix * normal;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vN;
      varying vec2 vUv;
      ${shade()}
      void main() {
        gl_FragColor = vec4(${
          tone === "ink"
            ? "uInk"
            : `engrave(vN, vUv, ${edges ? "1.0" : "0.0"}, ${tone === "accent" ? "1.0" : "0.0"})`
        }, 1.0);
      }
    `,
  });
}

/** Silhouette for curved shapes: the same mesh, swollen and seen from inside. */
export function outline(
  u: InkUniforms,
  geometry: BufferGeometry,
  width = 0.03,
) {
  return new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: u,
      side: BackSide,
      vertexShader: /* glsl */ `
        void main() {
          vec3 p = position + normalize(normal) * ${width.toFixed(4)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uInk;
        void main() { gl_FragColor = vec4(uInk, 1.0); }
      `,
    }),
  );
}

/** Instanced cells of the Life tower. `aCell` is x, age in generations, z. */
export function towerMaterial(
  u: InkUniforms,
  extra: { uSink: IUniform<number>; uDepth: IUniform<number> },
) {
  return new ShaderMaterial({
    uniforms: { ...u, ...extra },
    vertexShader: /* glsl */ `
      attribute vec3 aCell;
      uniform float uSink, uDepth;
      varying vec3 vN;
      varying vec2 vUv;
      varying float vNow;
      void main() {
        float age = aCell.y + uSink;
        float grow = clamp(age + 1.0, 0.0, 1.0);
        float keep = 1.0 - smoothstep(uDepth - 7.0, uDepth, age);
        vec3 p = vec3(position.x * keep, (position.y + 0.5) * grow - 0.5, position.z * keep);
        p += vec3(aCell.x, -age, aCell.z);
        vNow = 1.0 - clamp(age, 0.0, 1.0);
        vN = normalMatrix * normal;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vN;
      varying vec2 vUv;
      varying float vNow;
      ${shade(2.6, 0.28)}
      void main() { gl_FragColor = vec4(engrave(vN, vUv, 1.0, vNow), 1.0); }
    `,
  });
}
