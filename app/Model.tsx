import * as T from "three";
import { useEffect, useRef, useState } from "react";
import { type Organ, organKeys, organs } from "../lib/evidence";
import { loadAnatomy, type LungLayer } from "./anatomy";

type ModelData = Awaited<ReturnType<typeof loadAnatomy>>;
const front = 0.09;
const angles: Record<Organ, [number, number]> = {
  lungs: [0.19, 0.08],
  brain: [0.91, 0.38],
  nasal: [0.84, 0.21],
  gut: [0.23, 0.11],
  liver: [-0.38, 0.29],
};

// Two short arcs orbit one selected structure, behind and in front of its
// surface. Their geometry is shared and only allocated in the annotated view.
function focusRings(body: T.Object3D) {
  const group = new T.Group();
  const band = new T.TorusGeometry(1, 0.009, 8, 112, Math.PI * 1.68);
  const tip = new T.SphereGeometry(0.028, 12, 10);
  const colors = [0x71fff0, 0xc6b1ff].map(
    (color) =>
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
  );
  const arcs = colors.map((material, i) => {
    const arc = new T.Mesh(band, material);
    const point = new T.Mesh(tip, material);
    point.position.x = 1;
    arc.add(point);
    arc.rotation.x = Math.PI / 2 + (i ? 0.33 : -0.33);
    arc.rotation.y = i ? 0.28 : -0.28;
    arc.renderOrder = point.renderOrder = 4;
    group.add(arc);
    return arc;
  });
  group.visible = false;
  body.add(group);
  return {
    draw(box: T.Box3, size: T.Vector3, phase: number) {
      group.visible = phase < 1;
      if (!group.visible) return;
      box.getCenter(group.position);
      const radius = Math.max(size.x, size.y, size.z) * (0.54 + 0.12 * phase);
      group.scale.setScalar(radius);
      arcs.forEach((arc, i) => {
        arc.rotation.z = i * Math.PI - phase * Math.PI * 2;
        arc.material.opacity = Math.sin(phase * Math.PI) * 0.9;
      });
    },
    dispose() {
      group.removeFromParent();
      band.dispose();
      tip.dispose();
      colors.forEach((color) => color.dispose());
    },
  };
}

export default function Model({
  organ,
  trace,
  select,
  zoom,
  reset,
  solo,
  spin,
  skeleton,
  layer,
  setZoom,
}: {
  organ: Organ;
  trace?: number;
  select: (key: Organ) => void;
  zoom: number;
  reset: number;
  solo: boolean;
  spin: boolean;
  skeleton: boolean;
  layer: LungLayer;
  setZoom: (value: number) => void;
}) {
  const host = useRef<HTMLCanvasElement>(null);
  const [model, setModel] = useState<ModelData>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    const cancel = new AbortController();
    let loaded: ModelData | undefined;
    loadAnatomy(cancel.signal)
      .then((data) => {
        if (cancel.signal.aborted) return data.dispose();
        loaded = data;
        setModel(data);
      })
      .catch(() => {
        if (!cancel.signal.aborted) setFailed("The 3D model could not load.");
      });
    return () => {
      cancel.abort();
      loaded?.dispose();
    };
  }, []);
  const callback = useRef(select);
  const marker = useRef<SVGSVGElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const update = useRef<
    (
      key: Organ,
      z: number,
      r: number,
      only: boolean,
      turn: boolean,
      bones: boolean,
      layer: LungLayer,
      replay?: number,
    ) => void
  >(() => {});
  useEffect(() => {
    if (!model) return;
    const canvas = host.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setFailed("3D needs WebGL.");
      return;
    }
    const { body, pickable, bounds, highlight } = model;
    const camera = new T.OrthographicCamera(-480, 480, 480, -480, 1, 4000);
    camera.position.z = 1800;
    let active = organ,
      only = solo,
      turning = spin,
      magnification = zoom,
      bones = skeleton,
      lungLayer = layer;
    let hovered: Organ | null = null;
    let yaw = (solo ? angles[organ][0] : front) - (still.matches ? 0 : 0.57);
    let pitch = 0,
      drift = 0,
      homing = true;
    let shownZoom = 1,
      availableWidth = 1,
      frame = 0,
      last = 0,
      visible = true;
    const offset = new T.Vector3();
    const target = new T.Vector3();
    const size = new T.Vector3();
    const anchor = new T.Vector3();

    const rings = trace !== undefined ? focusRings(body) : null;
    let lastTrace = trace;
    let elapsed = 0;

    // Project the manual selection every time the model moves. The annotation
    // is an anatomy label only, with no connection to the file overview.
    function locate() {
      const svg = marker.current;
      if (!svg) return;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      const x = w * (0.5 + anchor.x * 0.5);
      const y = h * (0.5 - anchor.y * 0.5);
      const labelWidth = active === "nasal" ? 86 : 48;
      const labelX = w - (w < 586 ? 58 : 70) - labelWidth;
      const labelY = T.MathUtils.clamp(
        y < h * 0.38 ? y + 72 : y - 72,
        32,
        h - 36,
      );
      const dy = labelY - y;
      const dx = labelX - 7 - x;
      const elbow = Math.min(Math.abs(dy), dx * 0.65);
      const line = svg.querySelector("path")!;
      const label = svg.querySelector("text")!;
      const showLabel = !only && dx >= 48 && labelX > 150;
      label.style.display = line.style.display = showLabel ? "" : "none";
      svg.style.transform = "translate(" + x + "px," + y + "px)";
      if (showLabel) {
        line.setAttribute("d", "M0 0h14l" + elbow + " " + dy + "H" + dx);
        label.setAttribute("x", String(dx + 5));
        label.setAttribute("y", String(dy + 4));
      }
    }

    function paint(dt: number) {
      const motion = !still.matches;
      const blend = motion ? 1 - Math.exp(-10 * dt) : 1;
      const box = bounds.get(active)!;
      box.getCenter(target);
      box.getSize(size);
      let desiredZoom = magnification;
      if (only) {
        // Leave space around the object for rotation and the two toolbars.
        const width = Math.max(size.x, size.z);
        desiredZoom *= Math.min(
          (1.54 * camera.top) / size.y,
          availableWidth / width,
        );
      } else {
        target.multiplyScalar(Math.max(0, 1 - 1 / magnification));
      }
      offset.lerp(target, blend);
      shownZoom = T.MathUtils.lerp(shownZoom, desiredZoom, blend);
      if (homing) {
        const [angle, tilt] = only ? angles[active] : [front, 0];
        const delta =
          T.MathUtils.euclideanModulo(angle - yaw + Math.PI, Math.PI * 2) -
          Math.PI;
        yaw += delta * blend;
        pitch = T.MathUtils.lerp(pitch, tilt, blend);
        if (Math.abs(delta) < 0.001 && Math.abs(pitch - tilt) < 0.001) {
          yaw = angle;
          pitch = tilt;
          homing = false;
        }
      } else if (!pointers.size) {
        const speed = turning ? 0.32 : 0;
        drift = T.MathUtils.lerp(
          drift,
          speed,
          motion ? 1 - Math.exp(-4 * dt) : 1,
        );
        yaw += drift * dt;
      }
      body.rotation.set(pitch, yaw, 0);
      body.position.copy(offset).applyQuaternion(body.quaternion).negate();
      camera.zoom = shownZoom;
      camera.updateProjectionMatrix();
      elapsed = motion ? Math.min(1, elapsed + dt / 1.65) : 1;
      const tracing = lastTrace !== undefined && elapsed < 1;
      rings?.draw(box, size, elapsed);
      body.updateMatrixWorld();
      camera.updateMatrixWorld();
      box.getCenter(anchor).applyMatrix4(body.matrixWorld).project(camera);
      // Overshoot the projected bounding sphere so the highlight fades out.
      const radius = (size.length() * 0.5 * shownZoom) / camera.top + 0.18;
      const sweep = tracing ? anchor.y + radius * (1 - 2 * elapsed) : -3;
      highlight(active, hovered, only, bones, lungLayer, sweep);
      renderer.render(body, camera);
      if (marker.current) locate();
      if (!only) {
        canvas.style.setProperty(
          "--glow-x",
          (50 + anchor.x * 50).toFixed(1) + "%",
        );
        canvas.style.setProperty(
          "--glow-y",
          (50 - anchor.y * 50).toFixed(1) + "%",
        );
      }
      return (
        tracing ||
        homing ||
        turning ||
        Math.abs(drift) > 0.002 ||
        offset.distanceToSquared(target) > 0.002 ||
        Math.abs(shownZoom - desiredZoom) > 0.0005
      );
    }

    // No continuous render loop while the view is at rest.
    function loop(now: number) {
      const dt = last ? Math.min(0.08, (now - last) / 1000) : 0.016;
      last = now;
      frame = paint(dt) ? requestAnimationFrame(loop) : 0;
      if (!frame) last = 0;
    }
    function kick() {
      if (!frame && visible && !document.hidden)
        frame = requestAnimationFrame(loop);
    }
    function halt() {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }

    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setSize(w, h, false);
      camera.top = Math.max(475, (328 * h) / w);
      camera.bottom = -camera.top;
      camera.right = (camera.top * w) / h;
      camera.left = -camera.right;
      // Reserve 62 CSS pixels on each side for controls on narrow displays.
      availableWidth = T.MathUtils.clamp(2 - 248 / w, 0.5, 1.37) * camera.right;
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
    canvas.addEventListener("webglcontextrestored", kick);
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
    update.current = (
      key,
      z,
      r,
      isolate,
      turn,
      frameVisible,
      nextLayer,
      replay,
    ) => {
      if (
        lastTrace !== replay ||
        active !== key ||
        isolate !== only ||
        nextLayer !== lungLayer ||
        reference !== r
      ) {
        lastTrace = replay;
        elapsed = 0;
      }
      clearTip();
      if (r !== reference || isolate !== only || (isolate && active !== key)) {
        homing = true;
        drift = 0;
      }
      bones = frameVisible;
      lungLayer = nextLayer;
      reference = r;
      active = key;
      only = isolate;
      turning = turn;
      magnification = z;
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
      pitch = T.MathUtils.clamp(pitch0 + (a.y - start.y) * 0.006, -1.45, 1.45);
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
        drift =
          performance.now() - stamp < 90
            ? T.MathUtils.clamp(swipe, -2.8, 2.8)
            : 0;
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
        const next =
          (step + (e.key === "ArrowUp" ? -1 : 1) + organKeys.length) %
          organKeys.length;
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
      canvas.removeEventListener("webglcontextrestored", kick);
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
      rings?.dispose();
      renderer.dispose();
    };
  }, [model, setZoom]);
  useEffect(() => {
    callback.current = select;
    update.current(organ, zoom, reset, solo, spin, skeleton, layer, trace);
  }, [model, organ, zoom, reset, select, solo, spin, skeleton, layer, trace]);
  return failed ? (
    <p className="fallback" role="status">
      {failed} Switch to Atlas to explore organs on this device.
    </p>
  ) : !model ? (
    <span className="loading-model" role="status">
      Loading 3D model…
    </span>
  ) : (
    <>
      {trace !== undefined && (
        <svg ref={marker} className="model-marker" aria-hidden="true">
          <g key={organ + "-" + trace + "-" + solo}>
            <path pathLength={1} />
            <circle className="trace-wave" r="9" />
            <circle className="trace-ring" r="9" />
            <circle className="trace-dot" r="3.5" />
            <text>{organs[organ].name}</text>
          </g>
        </svg>
      )}
      <span hidden className="part-tip" ref={tip} />
      <canvas
        tabIndex={0}
        aria-label="3D anatomy. Drag or press the left and right arrows to rotate. Press the up and down arrows to change organ."
        ref={host}
      />
    </>
  );
}
