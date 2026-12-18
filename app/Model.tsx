import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { useEffect, useRef, useState } from "react";
import { type Organ, organKeys, organs } from "../lib/evidence";

type Point = [number, number, number];
type Section = [
  height: number,
  radius: number,
  depth: number,
  horizontal?: number,
  front?: number,
];

// Smooth, elliptical cross sections in illustration coordinates.
function shell(sections: Section[]) {
  const side = new T.CatmullRomCurve3(
    sections.map(([y, w, d]) => new T.Vector3(w, y, d)),
  );
  const offset = new T.CatmullRomCurve3(
    sections.map(([y, , , x = 0, z = 0]) => new T.Vector3(x, y, z)),
  );
  side.curveType = offset.curveType = "catmullrom";
  const points = [],
    indices = [];
  const n = 64;
  for (let i = 0; i <= n; i++) {
    const s = side.getPoint(i / n),
      c = offset.getPoint(i / n);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * 2 * Math.PI;
      points.push(c.x + s.x * Math.cos(a), s.y, c.z + s.z * Math.sin(a));
      if (i) {
        const b = (i - 1) * n + j,
          d = (i - 1) * n + ((j + 1) % n);
        indices.push(b, b + n, d, d, b + n, d + n);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// One clock drives the shell sweep, the halo and the orbiting dust.
const clock = { value: 0 };

function anatomy() {
  const body = new T.Group();
  const parts = new Map<Organ, T.MeshPhysicalMaterial>();
  organKeys.forEach((k) =>
    parts.set(
      k,
      new T.MeshPhysicalMaterial({
        roughness: 0.29,
        metalness: 0.06,
        clearcoat: 0.74,
        clearcoatRoughness: 0.22,
        sheen: 0.5,
        sheenColor: new T.Color("#9adcff"),
        iridescence: 0.22,
        iridescenceIOR: 1.25,
      }),
    ),
  );
  // A glass skin: fresnel rim light plus a slow vertical scan band.
  const sweep = { value: -4.4 };
  const outer = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { uTime: clock, uSweep: sweep },
    vertexShader: `varying vec3 n; varying vec3 p;
      void main(){ n=normalMatrix*normal; p=position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float uTime; uniform float uSweep;
      varying vec3 n; varying vec3 p;
      void main(){
        float edge = pow(1. - abs(normalize(n).z), 2.1);
        float band = exp(-pow((p.y - uSweep) * 3.6, 2.));
        float weave = .5 + .5 * sin(p.y * 46. - uTime * 2.4);
        vec3 col = vec3(.07 + .3 * edge, .5 + .36 * edge, 1.)
                 + vec3(.45, .85, 1.) * band * .42;
        float a = .04 + .58 * edge + .13 * band + .04 * weave * edge;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const bone = new T.MeshPhysicalMaterial({
    color: "#6bbee5",
    roughness: 0.4,
    clearcoat: 0.7,
  });
  const line = new T.MeshPhysicalMaterial({ color: "#167fae", roughness: 0.6 });
  const rib = new T.MeshBasicMaterial({
    color: "#6beaff",
    transparent: true,
    opacity: 0.105,
    depthWrite: false,
  });
  function add(shape: T.BufferGeometry, m: T.Material | Organ) {
    const mesh = new T.Mesh(shape, typeof m === "string" ? parts.get(m) : m);
    if (typeof m === "string") mesh.userData.key = m;
    body.add(mesh);
    return mesh;
  }
  function oval(pos: Point, size: Point, m: T.Material | Organ) {
    const mesh = add(new T.SphereGeometry(1, 36, 28), m);
    mesh.scale.set(...size);
    mesh.position.set(...pos);
    return mesh;
  }
  function tube(points: Point[], r: number, m: T.Material | Organ) {
    const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
    return add(
      new T.TubeGeometry(path, Math.max(18, points.length * 7), r, 10),
      m,
    );
  }
  add(
    shell([
      [-3.92, 0.1, 0.06],
      [-3.86, 1.26, 0.76],
      [-3.47, 1.6, 0.9],
      [-2, 1.43, 0.83],
      [-0.4, 1.79, 1.02],
      [0.66, 2.05, 0.86],
      [1, 1.74, 0.73],
      [1.4, 0.78, 0.57],
      [1.65, 0.5, 0.49],
      [2.3, 0.52, 0.52],
      [2.44, 0.05, 0.05],
    ]),
    outer,
  );
  add(
    shell([
      [1.89, 0.04, 0.02, 0, 0.59],
      [2, 0.4, 0.43, 0, 0.32],
      [2.34, 0.65, 0.72, 0, 0.11],
      [2.87, 0.77, 0.91],
      [3.43, 0.71, 0.84],
      [3.77, 0.48, 0.56],
      [3.92, 0.01, 0.02],
    ]),
    outer,
  );
  tube(
    [
      [0, -3.4, -0.68],
      [0, -2, -0.56],
      [0, 0.3, -0.68],
      [0, 2.4, -0.3],
    ],
    0.135,
    bone,
  );
  for (let j = 0; j < 28; j++)
    oval(
      [0, 1.84 - j * 0.18, -0.39 - 0.29 * Math.min(1, j / 10)],
      [0.19, 0.07, 0.18],
      line,
    );
  tube(
    [
      [0, 2.45, 0.46],
      [0, 1.44, 0.22],
    ],
    0.12,
    bone,
  );
  const airway = new T.MeshPhysicalMaterial({
    color: "#b5eaff",
    roughness: 0.45,
  });
  const branch = (points: Point[], radius: number) => {
    tube(points, radius, airway).userData.key = "lungs";
  };
  branch(
    [
      [0, 1.46, 0.22],
      [0, 1, 0.22],
      [0, 0.52, 0.25],
    ],
    0.112,
  );
  oval([0, 2.61, 0.82], [0.115, 0.19, 0.17], "nasal").rotation.x = -0.4;
  for (const s of [-1, 1]) {
    add(
      shell([
        [-3.94, 0.02, 0.03, 2.79 * s],
        [-3.8, 0.3, 0.33, 2.79 * s],
        [-2.25, 0.39, 0.44, 2.45 * s],
        [-1.69, 0.33, 0.42, 2.32 * s],
        [-0.28, 0.47, 0.56, 2.16 * s],
        [0.46, 0.54, 0.62, 1.98 * s],
        [0.89, 0.33, 0.46, 1.83 * s],
        [1, 0.04, 0.06, 1.69 * s],
      ]),
      outer,
    );
    oval([s * 0.74, 2.66, 0.01], [0.1, 0.22, 0.15], outer);
    oval([s * 0.315, 3.26, -0.04], [0.35, 0.49, 0.77], "brain");
    for (let i = -3; i <= 3; i++) {
      const path: Point[] = [];
      for (let j = 0; j < 24; j++) {
        const a = Math.PI * (j / 23 - 0.26);
        const f = Math.sqrt(1 - (i / 4) ** 2);
        path.push([
          s * (0.315 + f * 0.322 * Math.cos(a)),
          3.26 + f * 0.45 * Math.sin(a),
          -0.04 + i * 0.177 + Math.sin(j * 0.8 + i) * 0.028,
        ]);
      }
      tube(path, 0.071, "brain");
    }
    add(
      shell([
        [-1.05, 0.02, 0.03, 0.99 * s],
        [-0.92, 0.42, 0.46, 0.93 * s],
        [-0.67, 0.63, 0.65, 0.83 * s],
        [0.22, 0.55, 0.67, 0.739 * s],
        [0.95, 0.33, 0.43, 0.55 * s],
        [1.13, 0.03, 0.03, 0.48 * s],
      ]),
      "lungs",
    );
    branch(
      [
        [0, 0.54, 0.25],
        [s * 0.3, 0.33, 0.51],
        [s * 0.57, 0.08, 0.66],
        [s * 0.73, -0.26, 0.665],
        [s * 0.92, -0.64, 0.63],
      ],
      0.054,
    );
    for (const [x, y, dx, dy] of [
      [0.33, 0.3, 0.19, 0.53],
      [0.47, 0.17, 0.53, 0.31],
      [0.59, 0.04, 0.59, -0.06],
      [0.61, -0.02, -0.27, -0.32],
      [0.73, -0.26, 0.52, -0.21],
      [0.75, -0.32, -0.16, -0.44],
      [0.83, -0.5, 0.25, -0.31],
    ]) {
      const startZ = x < 0.4 ? 0.53 : 0.67;
      const endZ = y > 0.1 ? 0.45 : 0.54;
      branch(
        [
          [s * x, y, startZ],
          [s * (x + dx * 0.5), y + dy * 0.52, 0.67],
          [s * (x + dx), y + dy, endZ],
        ],
        0.028,
      );
      for (const direction of [-1, 1]) {
        branch(
          [
            [s * (x + dx * 0.5), y + dy * 0.52, 0.67],
            [
              s * (x + dx * 0.72 - direction * dy * 0.17),
              y + dy * 0.72 + direction * dx * 0.17,
              0.64,
            ],
            [
              s * (x + dx * 0.81 - direction * dy * 0.39),
              y + dy * 0.81 + direction * dx * 0.39,
              endZ,
            ],
          ],
          0.012,
        );
      }
    }
    for (let j = 0; j < 8; j++) {
      const y = 0.88 - 0.237 * j,
        k = 1 - 0.022 * Math.abs(j - 4) ** 1.85;
      tube(
        [
          [0, y + 0.2, -0.64],
          [s * 1.04 * k, y + 0.16, -0.68],
          [s * 1.57 * k, y, 0],
          [s * 1.05 * k, y - 0.16, 0.709],
          [s * 0.14, y - 0.05, 0.925],
        ],
        0.038,
        rib,
      );
    }
  }
  add(
    shell([
      [-1.92, 0.025, 0.02, -0.96],
      [-1.75, 0.36, 0.38, -0.83],
      [-1.41, 0.76, 0.62, -0.52],
      [-1.14, 0.84, 0.63, -0.44],
      [-0.92, 0.52, 0.41, -0.65],
      [-0.89, 0.04, 0.02, -0.68],
    ]),
    "liver",
  );
  tube(
    [
      [-0.8, -3, 0.08],
      [-0.91, -2.36, 0.19],
      [-0.73, -1.98, 0.28],
      [0.1, -2.08, 0.32],
      [0.9, -1.86, 0.21],
      [0.87, -2.61, 0.22],
      [0.74, -3.14, 0.3],
      [0.08, -3.31, 0.17],
      [0, -3.62, 0.06],
    ],
    0.175,
    "gut",
  );
  for (let i = 0; i < 22; i++)
    oval(
      [
        0.09 + 0.735 * Math.cos(i * 0.31),
        -2.642 + 0.478 * Math.sin(i * 0.31),
        0.18,
      ],
      [0.18, 0.181, 0.2],
      "gut",
    );
  tube(
    Array.from(
      { length: 76 },
      (_, j) =>
        [
          0.566 * Math.sin(j * 0.267),
          -2.18 - j * 0.013,
          0.32 + 0.09 * Math.cos(j * 0.3),
        ] as Point,
    ),
    0.127,
    "gut",
  );
  return { body, parts, sweep };
}

// A full screen quad: gradient, scanner rings and star dust in one pass,
// drawn behind the body so its scale never follows the model zoom.
function backdrop() {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    uTime: clock,
    uSize: { value: new T.Vector2(1, 1) },
    uFocus: { value: new T.Vector2(0, 0) },
  };
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms,
      vertexShader: `varying vec2 uvs;
        void main(){ uvs=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `uniform float uTime; uniform vec2 uSize; uniform vec2 uFocus;
        varying vec2 uvs;
        float noise(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main(){
          vec2 p = (uvs - .5 - uFocus) * vec2(max(1., uSize.x / uSize.y), 1.) * 2.;
          float r = length(p);
          float a = atan(p.y, p.x);
          vec3 col = mix(vec3(.021, .055, .117), vec3(.031, .157, .263),
                         smoothstep(1.5, 0., r));
          col += vec3(.04, .19, .34) * exp(-r * r * 1.7);
          float rings = smoothstep(.9, 1., abs(sin(r * 14. - uTime * .45)));
          col += vec3(.09, .4, .69) * rings * smoothstep(1.55, .2, r) * .5;
          float spokes = smoothstep(.972, 1., abs(sin(a * 16.)));
          col += vec3(.07, .28, .52) * spokes * smoothstep(1.3, .25, r) * .42;
          vec2 cell = floor(uvs * uSize / 3.);
          float seed = noise(cell);
          float twinkle = .45 + .55 * sin(uTime * 1.9 + seed * 31.);
          col += vec3(.72, .86, 1.) * step(.9977, seed) * (.3 + .7 * twinkle);
          col *= .22 + .78 * smoothstep(2.4, .35, r);
          gl_FragColor = vec4(col, 1.);
        }`,
    }),
  );
  quad.frustumCulled = false;
  scene.add(quad);
  return { scene, camera, uniforms, quad };
}

// A soft billboard glow plus dust orbiting whichever organ is selected.
function focusGlow() {
  const group = new T.Group();
  const halo = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uTime: clock, uTint: { value: new T.Color("#7d55ff") } },
      vertexShader: `varying vec2 uvs;
        void main(){ uvs=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uTime; uniform vec3 uTint; varying vec2 uvs;
        void main(){
          float r = length(uvs - .5) * 2.;
          float pulse = .82 + .18 * sin(uTime * 2.3);
          float core = exp(-r * r * 4.6) * pulse;
          float ring = smoothstep(.035, 0., abs(r - .62 - .05 * sin(uTime * 1.7)));
          gl_FragColor = vec4(uTint * (core * .5 + ring * .3), (core * .3 + ring * .18));
        }`,
    }),
  );
  const count = 110;
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = Math.random() * Math.PI * 2;
    seeds[i * 3 + 1] = (Math.random() - 0.5) * 1.5;
    seeds[i * 3 + 2] = 0.22 + Math.random() * 0.55;
  }
  const dustGeometry = new T.BufferGeometry();
  dustGeometry.setAttribute("position", new T.BufferAttribute(seeds, 3));
  dustGeometry.setAttribute("seed", new T.BufferAttribute(seeds, 3));
  const dustSize = { value: 3 };
  const dustRadius = { value: 1 };
  const dust = new T.Points(
    dustGeometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { uTime: clock, uSize: dustSize, uRadius: dustRadius },
      vertexShader: `attribute vec3 seed; uniform float uTime; uniform float uSize;
        uniform float uRadius; varying float fade;
        void main(){
          float t = seed.x + uTime * seed.z;
          vec3 at = vec3(cos(t) * cos(seed.y), sin(seed.y) * .9, sin(t) * cos(seed.y)) * uRadius;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.);
          gl_PointSize = uSize * (.6 + .5 * (1. + sin(t * 2.)));
          fade = .25 + .75 * smoothstep(-1., 1., sin(t));
        }`,
      fragmentShader: `varying float fade;
        void main(){
          float d = length(gl_PointCoord - .5);
          if (d > .5) discard;
          gl_FragColor = vec4(vec3(.72, .62, 1.), smoothstep(.5, .05, d) * fade * .85);
        }`,
    }),
  );
  dust.frustumCulled = false;
  group.add(halo, dust);
  return { group, halo, dust, dustSize, dustRadius };
}

const centers: Record<Organ, number> = {
  brain: 3.2,
  nasal: 2.6,
  lungs: 0.1,
  liver: -1.4,
  gut: -2.6,
};
const palette = {
  rest: { color: "#1d6d93", emissive: "#01233c" },
  hover: { color: "#3fb0d8", emissive: "#0b4f71" },
  active: { color: "#a075ff", emissive: "#3f1b8a" },
};
// Exponential smoothing that behaves the same at any frame rate.
const ease = (from: number, to: number, lambda: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-lambda * dt));

export default function Model({
  organ,
  select,
  zoom,
  reset,
  solo,
  spin,
  setZoom,
}: {
  organ: Organ;
  select: (key: Organ) => void;
  zoom: number;
  reset: number;
  solo: boolean;
  spin: boolean;
  setZoom: (value: number) => void;
}) {
  const host = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const callback = useRef(select);
  const tip = useRef<HTMLSpanElement>(null);
  const update = useRef<
    (key: Organ, z: number, r: number, only: boolean, turn: boolean) => void
  >(() => {});
  useEffect(() => {
    const canvas = host.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    const scene = new T.Scene();
    const { body, parts, sweep } = anatomy();
    const sky = backdrop();
    const glow = focusGlow();
    const camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 70);
    camera.position.z = 12;
    const light = new T.DirectionalLight(0xffffff, 2.3);
    light.position.set(-4, 6, 6);
    const fill = new T.DirectionalLight(0xbad3ff, 2);
    fill.position.set(2, 3, -2);
    const rim = new T.PointLight(0x9f7bff, 15, 26, 2);
    rim.position.set(0, 1, -5);
    scene.add(
      body,
      glow.group,
      light,
      fill,
      rim,
      new T.HemisphereLight(0xffffff, 0xb5b5fa, 1.65),
    );
    const pickable = body.children.filter((m) => m.userData.key);
    // Store bounds before rotation so each isolated organ spins about its own center.
    const bounds = new Map<Organ, T.Box3>();
    const spheres = new Map<Organ, T.Sphere>();
    for (const id of organKeys) {
      const box = new T.Box3();
      for (const mesh of pickable)
        if (mesh.userData.key === id) box.expandByObject(mesh);
      bounds.set(id, box);
      spheres.set(id, box.getBoundingSphere(new T.Sphere()));
    }

    let composer: EffectComposer | null = null;
    let bloom: UnrealBloomPass | null = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(sky.scene, sky.camera));
      const main = new RenderPass(scene, camera);
      main.clear = false;
      composer.addPass(main);
      bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.42, 0.72, 0.74);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    } catch {
      // Older drivers may refuse float render targets; draw without the glow.
      composer?.dispose();
      composer = null;
    }

    let active = organ,
      only = solo,
      turning = spin,
      magnification = zoom;
    let hovered: Organ | null = null;
    // Eased view state, so switching organ or isolating glides into place.
    const offset = new T.Vector3();
    let shownZoom = zoom,
      shownY = 0,
      pulse = 0;
    // Glide in from an angle once, so the depth of the model reads immediately.
    let yaw = still.matches ? 0.25 : -0.85,
      pitch = 0,
      drift = 0,
      homing = !still.matches;
    const target = new T.Vector3();
    const anchor = new T.Vector3();

    function paint(dt: number) {
      const motion = !still.matches;
      const lambda = motion ? 7.5 : 1e4;
      const sphere = spheres.get(active)!;
      if (only) {
        target.copy(sphere.center);
        const frame = Math.min(camera.right, camera.top) * 0.78;
        shownZoom = ease(
          shownZoom,
          (frame / sphere.radius) * magnification,
          lambda,
          dt,
        );
        shownY = ease(shownY, 0, lambda, dt);
      } else {
        target.set(0, 0, 0);
        shownZoom = ease(shownZoom, magnification, lambda, dt);
        shownY = ease(
          shownY,
          (1 - 1 / magnification) * centers[active],
          lambda,
          dt,
        );
      }
      offset.lerp(target, 1 - Math.exp(-lambda * dt));
      if (homing) {
        yaw = ease(yaw, 0.25, 3.6, dt);
        pitch = ease(pitch, 0, 3.6, dt);
        if (Math.abs(yaw - 0.25) < 0.002 && Math.abs(pitch) < 0.002) {
          yaw = 0.25;
          pitch = 0;
          homing = false;
        }
      } else {
        if (motion && turning) drift = ease(drift, 0.34, 2.4, dt);
        else drift = ease(drift, 0, motion ? 3.2 : 1e4, dt);
        yaw += drift * dt;
      }
      body.rotation.set(pitch, yaw, 0);
      body.position.copy(offset).applyQuaternion(body.quaternion).negate();
      camera.zoom = shownZoom;
      camera.position.y = shownY;
      camera.updateProjectionMatrix();

      // Glow and dust follow the selected organ through every rotation.
      anchor
        .copy(sphere.center)
        .applyQuaternion(body.quaternion)
        .add(body.position);
      glow.group.position.copy(anchor);
      const reach = sphere.radius * (only ? 1.15 : 2.5);
      glow.halo.scale.setScalar(reach * 2);
      glow.halo.position.z = -sphere.radius - 0.6;
      glow.dustRadius.value = reach * 0.78;
      glow.dustSize.value =
        Math.min(5.5, 2.2 * Math.sqrt(shownZoom)) * renderer.getPixelRatio();
      glow.group.visible = motion || only;

      if (motion) {
        sweep.value = ((clock.value * 0.55) % 2.6) * 3.6 - 4.6;
        pulse = 1.08 + 0.3 * Math.sin(clock.value * 2.3);
      } else {
        sweep.value = -40;
        pulse = 1.1;
      }
      for (const [id, part] of parts) {
        const tone =
          id === active
            ? palette.active
            : id === hovered
              ? palette.hover
              : palette.rest;
        part.color.set(tone.color);
        part.emissive.set(tone.emissive);
        part.emissiveIntensity = id === active ? pulse : 1;
      }
      if (composer) composer.render();
      else renderer.render(scene, camera);
    }

    let frame = 0,
      last = 0,
      settling = true,
      visible = true;
    function loop(now: number) {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      clock.value += dt;
      paint(dt);
      const idle =
        still.matches &&
        !homing &&
        Math.abs(drift) < 0.001 &&
        offset.distanceTo(target) < 0.001;
      if (idle && !settling) {
        frame = 0;
        return;
      }
      settling = false;
      frame = requestAnimationFrame(loop);
    }
    function kick() {
      settling = true;
      if (!frame && visible) frame = requestAnimationFrame(loop);
    }
    function halt() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }

    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(composer ? 1.75 : 2, devicePixelRatio));
      renderer.setSize(w, h, false);
      composer?.setSize(w, h);
      bloom?.setSize(w, h);
      sky.uniforms.uSize.value.set(w, h);
      camera.top = Math.max(4.36, (3.3 * h) / w);
      camera.bottom = -camera.top;
      camera.right = (camera.top * w) / h;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      kick();
    });
    observer.observe(canvas);
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) kick();
      else halt();
    });
    watcher.observe(canvas);
    const wake = () => {
      if (document.hidden) halt();
      else kick();
    };
    document.addEventListener("visibilitychange", wake);
    still.addEventListener("change", kick);

    const clearTip = () => {
      if (tip.current) tip.current.hidden = true;
      canvas.style.cursor = "";
      if (hovered) {
        hovered = null;
        kick();
      }
    };
    let reference = reset;
    update.current = (key, z, r, isolate, turn) => {
      clearTip();
      if (last && r !== reference) homing = true;
      reference = r;
      active = key;
      only = isolate;
      turning = turn;
      magnification = z;
      for (const mesh of body.children)
        mesh.visible = !only || mesh.userData.key === key;
      kick();
    };

    const ray = new T.Raycaster();
    function hit(e: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      ray.setFromCamera(
        new T.Vector2((2 * x) / rect.width - 1, 1 - (2 * y) / rect.height),
        camera,
      );
      const first = ray.intersectObjects(
        pickable.filter((mesh) => mesh.visible),
        false,
      )[0];
      return { id: first?.object.userData.key as Organ | undefined, x, y };
    }
    const pointers = new Map<number, T.Vector2>();
    const start = new T.Vector2();
    let yaw0 = 0,
      pitch0 = 0,
      pinchScale = 1,
      moved = false,
      swipe = 0,
      stamp = 0;
    function beginGesture() {
      const [a, b] = pointers.values();
      if (!a) return;
      start.copy(a);
      yaw0 = yaw;
      pitch0 = pitch;
      swipe = 0;
      stamp = performance.now();
      if (b) pinchScale = magnification / Math.max(1, a.distanceTo(b));
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      clearTip();
      homing = false;
      drift = 0;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
      moved = pointers.size > 1;
      beginGesture();
      kick();
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (e.pointerType !== "mouse" || pointers.size || !tip.current) return;
        const { id, x, y } = hit(e);
        if (!id) {
          clearTip();
          return;
        }
        if (id !== hovered) {
          hovered = id;
          kick();
        }
        canvas.style.cursor = "pointer";
        const t = tip.current;
        t.textContent = organs[id].name;
        t.hidden = false;
        t.style.left =
          Math.min(canvas.clientWidth - t.offsetWidth - 8, x + 13) + "px";
        t.style.top = (y > 46 ? y - 39 : y + 15) + "px";
        return;
      }
      p.set(e.clientX, e.clientY);
      const [a, b] = pointers.values();
      if (b) {
        setZoom(
          T.MathUtils.clamp(
            Math.round(a.distanceTo(b) * pinchScale * 100) / 100,
            0.75,
            2,
          ),
        );
        return;
      }
      if (a.distanceTo(start) > 5) moved = true;
      if (!moved) return;
      const next = yaw0 + (a.x - start.x) * 0.011;
      swipe =
        (next - yaw) / Math.max(0.008, (performance.now() - stamp) / 1000);
      stamp = performance.now();
      yaw = next;
      pitch = T.MathUtils.clamp(pitch0 + (a.y - start.y) * 0.006, -0.55, 0.55);
      kick();
    };
    const release = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (
        e.type === "pointerup" &&
        !moved &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 5
      ) {
        const { id } = hit(e);
        if (id) callback.current(id);
      } else if (!pointers.size && !still.matches) {
        // Let a flick carry on, then settle back into the idle drift.
        drift = T.MathUtils.clamp(swipe, -3.4, 3.4);
      }
      beginGesture();
      kick();
    };
    const keydown = (e: KeyboardEvent) => {
      const step = organKeys.indexOf(active);
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        homing = false;
        yaw += e.key === "ArrowLeft" ? -0.25 : 0.25;
        kick();
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = (step + (e.key === "ArrowUp" ? -1 : 1) + 5) % 5;
        callback.current(organKeys[next]);
      }
    };
    canvas.onpointerdown = down;
    canvas.onpointermove = move;
    canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        release;
    canvas.onpointerleave = clearTip;
    canvas.onkeydown = keydown;
    return () => {
      halt();
      observer.disconnect();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", wake);
      still.removeEventListener("change", kick);
      canvas.onpointerleave =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          null;
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onkeydown =
          null;
      for (const group of [body, glow.group]) {
        group.children.forEach((mesh) => {
          if (mesh instanceof T.Mesh || mesh instanceof T.Points) {
            mesh.geometry.dispose();
            (mesh.material as T.Material).dispose();
          }
        });
      }
      sky.quad.geometry.dispose();
      (sky.quad.material as T.Material).dispose();
      composer?.dispose();
      renderer.dispose();
    };
  }, [setZoom]);
  useEffect(() => {
    callback.current = select;
    update.current(organ, zoom, reset, solo, spin);
  }, [organ, zoom, reset, select, solo, spin]);
  return failed ? (
    <p className="fallback">
      3D needs WebGL. Switch to Atlas to explore organs on this device.
    </p>
  ) : (
    <>
      <span hidden className="part-tip" ref={tip} />
      <canvas
        tabIndex={0}
        aria-label="3D anatomy. Drag or press the left and right arrows to rotate. Press the up and down arrows to change organ."
        ref={host}
      />
    </>
  );
}
