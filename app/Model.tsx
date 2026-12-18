import * as T from "three";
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
function anatomy() {
  const body = new T.Group();
  const parts = new Map<Organ, T.MeshPhysicalMaterial>();
  organKeys.forEach((k) =>
    parts.set(
      k,
      new T.MeshPhysicalMaterial({ clearcoat: 0.45, roughness: 0.38 }),
    ),
  );
  const outer = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `varying vec3 n;
      void main(){ n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 n;
      void main(){float edge=pow(1.-abs(normalize(n).z),2.);
      gl_FragColor=vec4(.07+.27*edge,.50+.34*edge,1.,.047+.74*edge);}`,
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
  return { body, parts };
}
export default function Model({
  organ,
  select,
  zoom,
  reset,
  solo,
  setZoom,
}: {
  organ: Organ;
  select: (key: Organ) => void;
  zoom: number;
  reset: number;
  solo: boolean;
  setZoom: (value: number) => void;
}) {
  const host = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const callback = useRef(select);
  const tip = useRef<HTMLSpanElement>(null);
  const update = useRef<
    (key: Organ, z: number, r: number, only: boolean) => void
  >(() => {});
  useEffect(() => {
    const canvas = host.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    const scene = new T.Scene();
    const { body, parts } = anatomy();
    const camera = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 70);
    camera.position.z = 12;
    const light = new T.DirectionalLight(0xffffff, 2.3);
    light.position.set(-4, 6, 6);
    const fill = new T.DirectionalLight(0xbad3ff, 2);
    fill.position.set(2, 3, -2);
    scene.add(
      body,
      light,
      fill,
      new T.HemisphereLight(0xffffff, 0xb5b5fa, 1.65),
    );
    const pickable = body.children.filter((m) => m.userData.key);
    // Store bounds before rotation so each isolated organ spins about its own center.
    const bounds = new Map<Organ, T.Box3>();
    for (const id of organKeys) {
      const box = new T.Box3();
      for (const mesh of pickable)
        if (mesh.userData.key === id) box.expandByObject(mesh);
      bounds.set(id, box);
    }
    let active = organ,
      only = false,
      magnification = zoom;
    const render = () => {
      if (only) {
        const bounds3D = bounds.get(active)!;
        const center = bounds3D.getCenter(new T.Vector3());
        const radius = bounds3D.getBoundingSphere(new T.Sphere()).radius;
        body.position.copy(center).applyQuaternion(body.quaternion).negate();
        camera.zoom =
          ((Math.min(camera.right, camera.top) * 0.78) / radius) *
          magnification;
        camera.position.y = 0;
      } else {
        body.position.set(0, 0, 0);
        camera.zoom = magnification;
        const centers = {
          brain: 3.2,
          nasal: 2.6,
          lungs: 0.1,
          liver: -1.4,
          gut: -2.6,
        };
        camera.position.y = (1 - 1 / magnification) * centers[active];
      }
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setSize(w, h, false);
      camera.top = Math.max(4.36, (3.3 * h) / w);
      camera.bottom = -camera.top;
      camera.right = (camera.top * w) / h;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      render();
    });
    observer.observe(canvas);
    let r0 = -1;
    const clearTip = () => {
      if (tip.current) tip.current.hidden = true;
      canvas.style.cursor = "";
    };
    update.current = (key, z, r, isolate) => {
      clearTip();
      if (r0 !== r) body.rotation.set(0, 0.25, 0);
      r0 = r;
      active = key;
      only = isolate;
      magnification = z;
      for (const mesh of body.children)
        mesh.visible = !only || mesh.userData.key === key;
      for (const [id, part] of parts) {
        part.color.set(id === key ? "#a075ff" : "#227ca6");
        part.emissive.set(id === key ? "#361377" : "#002745");
      }
      render();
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
    let yaw = 0,
      pitch = 0,
      pinchScale = 1,
      moved = false;
    function beginGesture() {
      const [a, b] = pointers.values();
      if (!a) return;
      start.copy(a);
      yaw = body.rotation.y;
      pitch = body.rotation.x;
      if (b) pinchScale = magnification / Math.max(1, a.distanceTo(b));
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      clearTip();
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
      moved = pointers.size > 1;
      beginGesture();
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
      body.rotation.y = yaw + (a.x - start.x) * 0.011;
      body.rotation.x = T.MathUtils.clamp(
        pitch + (a.y - start.y) * 0.006,
        -0.55,
        0.55,
      );
      render();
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
      }
      beginGesture();
    };
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        body.rotation.y += e.key === "ArrowLeft" ? -0.25 : 0.25;
        render();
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
      observer.disconnect();
      canvas.onpointerleave =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          null;
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onkeydown =
          null;
      body.children.forEach((mesh) => {
        if (mesh instanceof T.Mesh) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [setZoom]);
  useEffect(() => {
    callback.current = select;
    update.current(organ, zoom, reset, solo);
  }, [organ, zoom, reset, select, solo]);
  return failed ? (
    <p className="fallback">
      3D needs WebGL. Switch to Atlas to explore organs on this device.
    </p>
  ) : (
    <>
      <span hidden className="part-tip" ref={tip} />
      <canvas
        tabIndex={0}
        aria-label="3D anatomy. Drag or press the left and right arrows to rotate."
        ref={host}
      />
    </>
  );
}
