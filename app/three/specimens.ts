import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  OrthographicCamera,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
  BufferGeometry,
  type Material,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  createInkUniforms,
  followTheme,
  inkMaterial,
  outline,
  type InkUniforms,
} from "./ink";

/**
 * One small working model per project, each doing what the project does.
 * They hold still until their row is hovered, focused or, on touch, centred.
 */
export type SpecimenKind =
  | "pinch"
  | "bloch"
  | "tile"
  | "crops"
  | "splitter"
  | "press"
  | "stack"
  | "cabinet"
  | "shuffle"
  | "artery"
  | "monorepo";

type Model = { body: Group; update: (phase: number) => void };

function kit(u: InkUniforms) {
  const paperBox = inkMaterial(u, "paper", true);
  const accentBox = inkMaterial(u, "accent", true);
  const paper = inkMaterial(u, "paper");
  const accent = inkMaterial(u, "accent");
  const solid = inkMaterial(u, "ink");

  const add = (
    to: Group,
    geometry: BufferGeometry,
    material: Material,
    x = 0,
    y = 0,
    z = 0,
  ) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  return { u, paperBox, accentBox, paper, accent, solid, add };
}
type Kit = ReturnType<typeof kit>;

const UP = new Vector3(0, 1, 0);

/** 0..1..0, easing at both ends. */
const swing = (p: number) => (1 - Math.cos(p)) / 2;

const builders: Record<SpecimenKind, (k: Kit) => Model> = {
  /** Opti-Music: two fingertips, and the gap between them is the note. */
  pinch(k) {
    const body = new Group();
    const shape = new CapsuleGeometry(0.3, 1.1, 8, 24);
    const nail = new RoundedBoxGeometry(0.34, 0.44, 0.12, 3, 0.06);
    const fingers = [-1, 1].map((side) => {
      const finger = new Group();
      k.add(finger, shape, k.paper, 0, -0.85);
      const line = outline(k.u, shape);
      line.position.y = -0.85;
      finger.add(line);
      k.add(finger, nail, k.paper, 0, -0.3, 0.31);
      const nailLine = outline(k.u, nail, 0.016);
      nailLine.position.set(0, -0.3, 0.31);
      finger.add(nailLine);
      finger.rotation.z = side * 0.5;
      body.add(finger);
      return finger;
    });
    const string = k.add(body, new TubeGeometry(), k.accent);
    // Room for the widest reach.
    body.scale.setScalar(0.82);

    return {
      body,
      update(p) {
        const half = 0.78 + Math.sin(p * 1.3) * 0.32;
        fingers[0]!.position.set(-half, 0.55, 0);
        fingers[1]!.position.set(half, 0.55, 0);
        const inner = half - 0.12;
        // Closer fingers, shorter string, higher note.
        const waves = 2.4 / (half * 2);
        const points = Array.from({ length: 49 }, (_, i) => {
          const s = i / 48;
          const swell = Math.sin(s * Math.PI);
          return new Vector3(
            (s * 2 - 1) * inner,
            0.45 + Math.sin(s * waves * Math.PI * 4 + p * 9) * 0.26 * swell,
            0,
          );
        });
        string.geometry.dispose();
        string.geometry = new TubeGeometry(
          new CatmullRomCurve3(points),
          72,
          0.045,
          6,
        );
      },
    };
  },

  /** Quantumania: a qubit's state vector on the Bloch sphere. */
  bloch(k) {
    const body = new Group();
    const ring = new TorusGeometry(1.25, 0.016, 6, 72);
    k.add(body, ring, k.solid);
    k.add(body, ring, k.solid).rotation.y = Math.PI / 2;
    k.add(body, ring, k.solid).rotation.x = Math.PI / 2;
    const axis = new CylinderGeometry(0.012, 0.012, 3, 6);
    k.add(body, axis, k.solid);
    const state = new Group();
    k.add(state, new CylinderGeometry(0.05, 0.05, 0.98, 12), k.accent, 0, 0.49);
    k.add(state, new ConeGeometry(0.15, 0.32, 20), k.accent, 0, 1.1);
    body.add(state);
    const dir = new Vector3();

    return {
      body,
      update(p) {
        const theta = 0.95 + Math.sin(p * 0.8) * 0.6;
        const phi = 0.5 + p * 1.6;
        dir.set(
          Math.sin(theta) * Math.cos(phi),
          Math.cos(theta),
          Math.sin(theta) * Math.sin(phi),
        );
        state.quaternion.setFromUnitVectors(UP, dir);
      },
    };
  },

  /** Better Mahjong: the five of circles. */
  tile(k) {
    const body = new Group();
    const turn = new Group();
    body.add(turn);
    const face = new RoundedBoxGeometry(1.7, 2.3, 0.72, 4, 0.14);
    const back = new RoundedBoxGeometry(1.7, 2.3, 0.42, 4, 0.14);
    k.add(turn, face, k.paper, 0, 0, 0.2);
    k.add(turn, back, k.accent, 0, 0, -0.34);
    const faceLine = outline(k.u, face);
    faceLine.position.z = 0.2;
    const backLine = outline(k.u, back);
    backLine.position.z = -0.34;
    turn.add(faceLine, backLine);

    const rim = new TorusGeometry(0.2, 0.04, 8, 32);
    const dot = new CylinderGeometry(0.09, 0.09, 0.05, 20);
    dot.rotateX(Math.PI / 2);
    for (const [x, y] of [
      [-0.45, 0.68],
      [0.45, 0.68],
      [0, 0],
      [-0.45, -0.68],
      [0.45, -0.68],
    ] as const) {
      const middle = !x;
      k.add(turn, rim, middle ? k.accent : k.solid, x, y, 0.57);
      k.add(turn, dot, middle ? k.accent : k.solid, x, y, 0.57);
    }

    return {
      body,
      update(p) {
        // Picked up, tilted to check the back, put down again.
        const lift = (1 - Math.cos(p * 1.6)) / 2;
        turn.rotation.y = lift * 1.9;
        turn.position.y = Math.sin(lift * Math.PI) * 0.18;
      },
    };
  },

  /** Farmtastic: a plot of voxel crops, each at its own point in the season. */
  crops(k) {
    const body = new Group();
    const soil = new BoxGeometry(2.5, 0.34, 2.5);
    k.add(body, soil, k.paperBox, 0, -0.85);
    const furrow = new BoxGeometry(2.3, 0.14, 0.46);
    const stalk = new BoxGeometry(0.2, 1, 0.2);
    stalk.translate(0, 0.5, 0);
    const head = new BoxGeometry(0.4, 0.4, 0.4);
    const plants: { stem: Mesh; crop: Mesh; at: number }[] = [];
    for (let row = 0; row < 3; row++) {
      const z = (row - 1) * 0.78;
      k.add(body, furrow, k.paperBox, 0, -0.62, z);
      for (let col = 0; col < 3; col++) {
        const x = (col - 1) * 0.78;
        plants.push({
          stem: k.add(body, stalk, k.paperBox, x, -0.55, z),
          crop: k.add(body, head, k.accentBox, x, 0, z),
          at: ((row * 3 + col * 5) % 9) / 9,
        });
      }
    }

    return {
      body,
      update(p) {
        for (const plant of plants) {
          const season = (plant.at + p * 0.22) % 1;
          const grown = Math.min(season / 0.7, 1);
          const height = 0.12 + grown * 1.05;
          const ripe = Math.min(Math.max((season - 0.35) / 0.35, 0.001), 1);
          plant.stem.scale.y = height;
          plant.crop.scale.setScalar(ripe);
          plant.crop.position.y = -0.55 + height;
        }
      },
    };
  },

  /** Forge: one belt in, three belts out, items dealt in turn. */
  splitter(k) {
    const body = new Group();
    const belt = new BoxGeometry(3.2, 0.16, 0.62);
    k.add(body, belt, k.paperBox, 0, -0.42);
    const arm = new BoxGeometry(0.62, 0.16, 1.3);
    k.add(body, arm, k.paperBox, 0, -0.42, 0.95);
    k.add(body, arm, k.paperBox, 0, -0.42, -0.95);
    k.add(body, new BoxGeometry(0.96, 0.86, 0.96), k.paperBox, 0, -0.02);
    const crate = new BoxGeometry(0.34, 0.34, 0.34);
    const items = [0, 1, 2, 3].map((i) => ({
      mesh: k.add(body, crate, k.accentBox),
      at: i / 4,
    }));

    return {
      body,
      update(p) {
        for (const [i, item] of items.entries()) {
          const run = item.at + 0.1 + p * 0.28;
          const s = run % 1;
          const exit = (Math.floor(run) * items.length + i) % 3;
          const y = -0.17;
          if (s < 0.5) item.mesh.position.set(-1.5 + s * 3, y, 0);
          else {
            const out = (s - 0.5) * 2.9;
            item.mesh.position.set(
              exit === 0 ? out : 0,
              y,
              exit === 0 ? 0 : exit === 1 ? out : -out,
            );
          }
        }
      },
    };
  },

  /** PDF Tools: pages, compressed. */
  press(k) {
    const body = new Group();
    const sheet = new BoxGeometry(1.7, 0.07, 2.2);
    const pages = Array.from({ length: 7 }, (_, i) => {
      const page = new Group();
      k.add(page, sheet, i === 3 ? k.accentBox : k.paperBox);
      body.add(page);
      return page;
    });
    const text = new BoxGeometry(1, 0.015, 0.07);
    text.translate(0.5, 0, 0);
    for (const [i, length] of [0.7, 1.2, 1.2, 1.05, 1.2, 0.5].entries()) {
      const line = k.add(
        pages[6]!,
        text,
        k.solid,
        -0.6,
        0.045,
        -0.75 + i * 0.28,
      );
      line.scale.x = length;
    }

    return {
      body,
      update(p) {
        const squeeze = (1 - Math.cos(p * 2)) / 2;
        const gap = 0.31 - squeeze * 0.22;
        pages.forEach((page, i) => (page.position.y = (i - 3) * gap));
      },
    };
  },

  /** Liftag: a weight machine with its QR code on top, stack going up and down. */
  stack(k) {
    const body = new Group();
    k.add(body, new BoxGeometry(2, 0.18, 1.1), k.paperBox, 0, -1.6);
    const rod = new CylinderGeometry(0.045, 0.045, 2.2, 10);
    k.add(body, rod, k.solid, -0.5, -0.45);
    k.add(body, rod, k.solid, 0.5, -0.45);
    k.add(body, new BoxGeometry(1.6, 0.16, 0.6), k.paperBox, 0, 0.6);

    const plate = new BoxGeometry(1.4, 0.17, 0.8);
    const plates = Array.from({ length: 6 }, (_, i) => ({
      mesh: k.add(body, plate, i === 3 ? k.accentBox : k.paperBox),
      rest: -1.4 + i * 0.19,
      // The pin sits in the fourth plate, so that one and all above it move.
      lifted: i >= 3,
    }));

    // Reads as a QR code: three finder squares and some noise, not a real one.
    const sign = new Group();
    sign.position.set(0, 1.24, 0);
    body.add(sign);
    k.add(sign, new BoxGeometry(1.12, 1.12, 0.1), k.paperBox);
    const cell = 0.128;
    const module = new BoxGeometry(cell, cell, 0.02);
    [
      "1110111",
      "1010101",
      "1110111",
      "0001010",
      "1110110",
      "1010011",
      "1110101",
    ].forEach((row, y) =>
      [...row].forEach((on, x) => {
        if (on === "1")
          k.add(sign, module, k.solid, (x - 3) * cell, (3 - y) * cell, 0.06);
      }),
    );

    return {
      body,
      update(p) {
        const lift = swing(p * 2.2) * 0.62;
        for (const { mesh, rest, lifted } of plates)
          mesh.position.y = rest + (lifted ? lift : 0);
      },
    };
  },

  /** HozzaCloud: my own filing cabinet, rather than somebody else's. */
  cabinet(k) {
    const body = new Group();
    k.add(body, new BoxGeometry(1.7, 2.5, 1.5), k.paperBox, 0, 0, -0.35);
    const front = new BoxGeometry(1.5, 0.7, 0.1);
    const handle = new BoxGeometry(0.5, 0.1, 0.1);
    for (const y of [-0.78, 0.78]) {
      k.add(body, front, k.paperBox, 0, y, 0.43);
      k.add(body, handle, k.solid, 0, y + 0.08, 0.5);
    }

    const drawer = new Group();
    body.add(drawer);
    k.add(drawer, front, k.paperBox, 0, 0, 0.43);
    k.add(drawer, handle, k.solid, 0, 0.08, 0.5);
    const side = new BoxGeometry(0.06, 0.5, 1.2);
    k.add(drawer, side, k.paperBox, -0.68, -0.06, -0.2);
    k.add(drawer, side, k.paperBox, 0.68, -0.06, -0.2);
    k.add(drawer, new BoxGeometry(1.3, 0.05, 1.2), k.paperBox, 0, -0.3, -0.2);
    const folder = new BoxGeometry(1.2, 0.56, 0.05);
    const tab = new BoxGeometry(0.32, 0.12, 0.05);
    const folders = Array.from({ length: 5 }, (_, i) => {
      const one = new Group();
      const material = i === 2 ? k.accentBox : k.paperBox;
      k.add(one, folder, material);
      k.add(one, tab, material, -0.4 + (i % 3) * 0.4, 0.33);
      one.position.z = 0.24 - i * 0.2;
      drawer.add(one);
      return one;
    });

    return {
      body,
      update(p) {
        drawer.position.z = 0.75 + Math.sin(p * 1.6) * 0.25;
        // The one you were looking for comes up out of the row.
        const found = swing(Math.max(p - 0.5, 0) * 1.6);
        folders.forEach((one, i) => {
          one.position.y = i === 2 ? 0.02 + found * 0.42 : 0;
        });
      },
    };
  },

  /** Shufflescape: a running man, seen from the ankles down. */
  shuffle(k) {
    const body = new Group();
    const profile = new Shape();
    profile.moveTo(-0.72, 0);
    profile.lineTo(0.78, 0);
    profile.quadraticCurveTo(1, 0.02, 0.96, 0.2);
    profile.quadraticCurveTo(0.9, 0.36, 0.55, 0.42);
    profile.quadraticCurveTo(0.2, 0.52, 0.02, 0.86);
    profile.lineTo(-0.6, 0.94);
    profile.quadraticCurveTo(-0.7, 0.5, -0.72, 0);
    const upper = new ExtrudeGeometry(profile, {
      depth: 0.4,
      bevelSize: 0.05,
      bevelThickness: 0.06,
      bevelSegments: 3,
      curveSegments: 14,
    });
    upper.translate(0, 0, -0.2);
    // Shared normals, or the outline comes apart at every facet.
    const skin = new BufferGeometry();
    skin.setAttribute("position", upper.getAttribute("position"));
    const hull = mergeVertices(skin);
    hull.computeVertexNormals();
    const collar = new RoundedBoxGeometry(0.5, 0.06, 0.34, 3, 0.03);
    const sole = new RoundedBoxGeometry(1.86, 0.2, 0.62, 3, 0.09);
    const lace = new BoxGeometry(0.05, 0.05, 0.42);

    body.scale.setScalar(1.15);
    const shoes = [-1, 1].map((side) => {
      const shoe = new Group();
      k.add(shoe, upper, k.paper);
      shoe.add(outline(k.u, hull, 0.03));
      k.add(shoe, collar, k.solid, -0.29, 0.95).rotation.z = -0.128;
      k.add(shoe, sole, k.accent, 0.12, -0.08);
      const line = outline(k.u, sole, 0.022);
      line.position.set(0.12, -0.08, 0);
      shoe.add(line);
      for (let i = 0; i < 4; i++)
        k.add(shoe, lace, k.solid, 0.1 + i * 0.12, 0.83 - i * 0.11);
      shoe.position.z = side * 0.55;
      body.add(shoe);
      return shoe;
    });

    return {
      body,
      update(p) {
        shoes.forEach((shoe, i) => {
          // One foot glides back flat while the other steps forward over it.
          const beat = p * 5 + 0.7 + i * Math.PI;
          const air = Math.max(Math.sin(beat), 0);
          shoe.position.x = -Math.cos(beat) * 0.5 - 0.1;
          shoe.position.y = -0.45 + air * 0.62;
          shoe.rotation.z = -air * 0.42;
        });
      },
    };
  },

  /** CardioElite: an artery cut open, and the plaque that treatment shrinks. */
  artery(k) {
    const body = new Group();
    const [outer, inner, long] = [1, 0.78, 3];
    const wall = new Shape();
    wall.absarc(0, 0, outer, Math.PI, Math.PI * 2, false);
    wall.absarc(0, 0, inner, Math.PI * 2, Math.PI, true);
    const pipe = new ExtrudeGeometry(wall, {
      depth: long,
      bevelEnabled: false,
      curveSegments: 40,
    });
    pipe.translate(0, 0, -long / 2);
    pipe.rotateY(Math.PI / 2);
    k.add(body, pipe, k.paper);

    for (const radius of [outer, inner]) {
      const rim = new TorusGeometry(radius, 0.018, 6, 40, Math.PI);
      rim.rotateX(Math.PI);
      rim.rotateY(Math.PI / 2);
      const edge = new CylinderGeometry(0.018, 0.018, long, 6);
      edge.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        k.add(body, rim, k.solid, (side * long) / 2);
        k.add(body, edge, k.solid, 0, 0, side * radius);
      }
    }

    const cut = new CylinderGeometry(0.018, 0.018, outer - inner, 6);
    cut.rotateX(Math.PI / 2);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        k.add(body, cut, k.solid, (x * long) / 2, 0, (z * (outer + inner)) / 2);

    const lump = new SphereGeometry(0.42, 24, 16);
    const plaque = (
      [
        [-0.25, -0.62, -0.3, 1],
        [0.32, -0.66, -0.12, 0.85],
        [0.02, -0.6, 0.3, 0.8],
      ] as const
    ).map(([x, y, z, size]) => {
      const one = new Group();
      k.add(one, lump, k.accent);
      one.add(outline(k.u, lump, 0.035));
      one.position.set(x, y, z);
      body.add(one);
      return { one, size };
    });

    const disc = new SphereGeometry(0.17, 18, 12);
    disc.scale(1, 0.5, 1);
    const cells = Array.from({ length: 5 }, (_, i) => {
      const cell = new Group();
      k.add(cell, disc, k.paper);
      cell.add(outline(k.u, disc, 0.028));
      body.add(cell);
      return { cell, at: i / 5, side: ((i * 2) % 5) / 5 - 0.4 };
    });
    body.position.y = 0.35;

    return {
      body,
      update(p) {
        const open = swing(p * 0.9);
        for (const { one, size } of plaque)
          one.scale.setScalar(size * (1 - open * 0.72));
        for (const { cell, at, side } of cells) {
          const s = (at + 0.08 + p * 0.3) % 1;
          const x = (s - 0.5) * (long - 0.3);
          // Cells have to climb over whatever is in the way.
          const hump = Math.exp(-(x * x) / 0.35) * (1 - open * 0.8);
          const ends = Math.min(s, 1 - s) * 12;
          cell.position.set(x, -0.38 + hump * 0.42, side * 0.8);
          cell.rotation.set(p * 1.5 + at * 9, 0, 0.3 + at * 5);
          cell.scale.setScalar(Math.min(Math.max(ends, 0.001), 1));
        }
      },
    };
  },

  /** OVB: a web app and a phone app, both standing on the same shared code. */
  monorepo(k) {
    const body = new Group();
    k.add(body, new BoxGeometry(3, 0.26, 1.5), k.paperBox, 0, -1.15);
    k.add(body, new BoxGeometry(2.7, 0.2, 1.2), k.accentBox, 0, -0.92);

    k.add(body, new BoxGeometry(1.75, 1.45, 0.12), k.paperBox, -0.42, 0, -0.2);
    k.add(body, new BoxGeometry(1.75, 0.2, 0.14), k.solid, -0.42, 0.64, -0.2);
    k.add(body, new BoxGeometry(0.72, 1.3, 0.12), k.paperBox, 0.98, -0.12, 0.3);
    k.add(body, new BoxGeometry(0.24, 0.05, 0.02), k.solid, 0.98, 0.42, 0.37);

    // The same chart on both, because it is the same component.
    const bar = new BoxGeometry(1, 1, 0.06);
    bar.translate(0, 0.5, 0);
    const bars = [
      { x: -0.42, y: -0.6, z: -0.11, step: 0.34, width: 0.22, tall: 0.95 },
      { x: 0.98, y: -0.64, z: 0.39, step: 0.14, width: 0.09, tall: 0.72 },
    ].flatMap(({ x, y, z, step, width, tall }) =>
      [0, 1, 2, 3].map((i) => {
        const mesh = k.add(
          body,
          bar,
          i === 3 ? k.accent : k.solid,
          x + (i - 1.5) * step,
          y,
          z,
        );
        mesh.scale.x = width;
        return { mesh, i, tall };
      }),
    );
    body.position.y = 0.2;

    return {
      body,
      update(p) {
        for (const { mesh, i, tall } of bars)
          mesh.scale.y =
            tall * (0.35 + i * 0.17 + Math.sin(p * 2.4 + i * 1.7) * 0.13);
      },
    };
  },
};

const POSE: Record<SpecimenKind, { yaw: number; pitch: number }> = {
  pinch: { yaw: -0.25, pitch: 0.12 },
  bloch: { yaw: 0.5, pitch: 0.36 },
  tile: { yaw: -0.55, pitch: 0.28 },
  crops: { yaw: 0.7, pitch: 0.55 },
  splitter: { yaw: 0.6, pitch: 0.65 },
  press: { yaw: 0.6, pitch: 0.5 },
  stack: { yaw: -0.5, pitch: 0.24 },
  cabinet: { yaw: -0.6, pitch: 0.5 },
  shuffle: { yaw: -0.45, pitch: 0.3 },
  artery: { yaw: 0.5, pitch: 0.75 },
  monorepo: { yaw: -0.45, pitch: 0.32 },
};

export type SpecimenStage = {
  /** Index of the model to run, or -1 to let them all come to rest. */
  setActive: (index: number) => void;
  dispose: () => void;
};

/**
 * One WebGL context draws every model and copies each result into that row's own
 * 2D canvas, so they scroll with the page and never hit the context limit.
 * Throws when WebGL is unavailable.
 */
export function createSpecimenStage(
  canvases: HTMLCanvasElement[],
  kinds: SpecimenKind[],
): SpecimenStage {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const camera = new OrthographicCamera(-1.95, 1.95, 1.95, -1.95, 0.1, 40);
  const ink = createInkUniforms();
  const parts = kit(ink);

  const items = canvases.map((canvas, i) => {
    const kind = kinds[i]!;
    const model = builders[kind](parts);
    const scene = new Scene();
    model.body.rotation.y = POSE[kind].yaw;
    scene.add(model.body);
    return {
      scene,
      model,
      pitch: POSE[kind].pitch,
      ctx: canvas.getContext("2d"),
      phase: 0,
      energy: 0,
    };
  });
  type Item = (typeof items)[number];

  let active = -1;
  let raf = 0;
  let last = 0;

  function draw(item: Item) {
    if (!item.ctx) return;
    item.model.update(item.phase);
    camera.position.set(
      0,
      Math.sin(item.pitch) * 20,
      Math.cos(item.pitch) * 20,
    );
    camera.lookAt(0, 0, 0);
    renderer.render(item.scene, camera);
    const { canvas } = item.ctx;
    item.ctx.clearRect(0, 0, canvas.width, canvas.height);
    item.ctx.drawImage(renderer.domElement, 0, 0);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(now - last, 64) / 1000;
    last = now;
    let moving = false;
    items.forEach((item, i) => {
      const goal = i === active ? 1 : 0;
      item.energy += (goal - item.energy) * (1 - Math.exp(-dt * 6));
      if (!goal && item.energy < 0.01) {
        item.energy = 0;
        return;
      }
      moving = true;
      item.phase += dt * item.energy;
      draw(item);
    });
    if (moving) raf = requestAnimationFrame(frame);
  }

  function resize() {
    const size = canvases[0]?.clientWidth;
    if (!size) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ink.uPx.value = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size, false);
    for (const canvas of canvases) {
      canvas.width = renderer.domElement.width;
      canvas.height = renderer.domElement.height;
    }
    items.forEach(draw);
  }

  const stopTheme = followTheme(ink, () => items.forEach(draw));
  const sized = new ResizeObserver(resize);
  if (canvases[0]) sized.observe(canvases[0]);

  return {
    setActive(index) {
      active = index;
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    dispose() {
      cancelAnimationFrame(raf);
      stopTheme();
      sized.disconnect();
      for (const { scene } of items)
        scene.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.geometry.dispose();
          (o.material as Material).dispose();
        });
      renderer.dispose();
    },
  };
}
