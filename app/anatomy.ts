import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { type Organ, organKeys } from "../lib/evidence";

export type LungLayer = "Lobes" | "Airways" | "Arteries";

// BodyParts3D, © The Database Center for Life Science. CC BY 4.0.
// See docs/anatomy.md for the meshes, transformations and attribution.
const structures: Record<string, Organ | undefined> = {
  lobes: "lungs",
  bronchi: "lungs",
  arteries: "lungs",
  brain: "brain",
  nose: "nasal",
  liver: "liver",
  bowel: "gut",
};

function materialFor(name: string) {
  const bone = name === "cranium" || name === "skeleton" || name === "pelvis";
  const context = name === "context";
  const lobe = name === "lobes";
  return new T.ShaderMaterial({
    transparent: bone || context || lobe,
    depthWrite: !bone && !context,
    vertexColors: true,
    uniforms: {
      selected: { value: 0 },
      traceY: { value: -3 },
      hover: { value: 0 },
      density: { value: name === "cranium" ? 0.5 : 1 },
    },
    defines: {
      BONE: bone,
      CONTEXT: context,
      LOBE: lobe,
      AIRWAY: name === "bronchi",
      ARTERY: name === "arteries",
    },
    vertexShader: `
      varying vec3 viewNormal;
      varying float ambient;
      varying float screenY;
      void main() {
        viewNormal = normalize(normalMatrix * normal);
        ambient = color.r;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        screenY = gl_Position.y / gl_Position.w;
      }`,
    // The ramps are authored directly in display space. Vertex occlusion
    // preserves creases as the camera moves without screen-space effects.
    fragmentShader: `
      varying vec3 viewNormal;
      varying float ambient;
      varying float screenY;
      uniform float selected, hover, density, traceY;
      void main() {
        vec3 n = normalize(viewNormal);
        float key = dot(n, normalize(vec3(-.58, .77, .28))) * .5 + .5;
        float rim = pow(1. - abs(n.z), 2.1);
        float glint = pow(max(dot(n, normalize(vec3(-.32,.5,.86))),0.), 24.);
        float ao = smoothstep(.01, 1., ambient);
        float light = clamp((.03 + .97 * key) * (.20 + .80 * ao), 0., 1.);
        vec3 shade = mix(vec3(.018,.05,.17), vec3(.11,.032,.33), selected);
        vec3 mid = mix(vec3(.105,.29,.57), vec3(.40,.16,.9), selected);
        vec3 high = mix(vec3(.38,.72,.98), vec3(.84,.72,1.), selected);
        vec3 edge = mix(vec3(.37,.86,1.), vec3(.87,.84,1.), selected);
        vec3 ink = mix(shade, mid, smoothstep(.04,.62,light));
        ink = mix(ink, high, smoothstep(.54,1.,light)*.82);
        ink += glint * .145 * ao;
        float bounce = max(0.,dot(n,normalize(vec3(.9,-.37,.05))));
        ink += vec3(.12,.22,.34) * pow(bounce,2.) * ao;
        ink = mix(ink, edge, rim * (.16 + .8 * ao));
        float alpha = 1.;
        #ifdef BONE
          ink = mix(vec3(.17,.36,.69),vec3(.56,.86,1.),light + rim * .55);
          alpha = density * (.045 + .22 * light + .31 * rim);
        #endif
        #ifdef CONTEXT
          ink = mix(vec3(.06,.14,.34),vec3(.24,.55,.82),light + rim * .18);
          alpha = .6;
        #endif
        #ifdef LOBE
          ink = mix(ink, vec3(.38,.12,.98) + .52 * ink, selected * .6);
          ink = mix(ink,edge,.48*rim);
          alpha = clamp(density + .30 * rim + .14 * (1. - ao),.0,1.);
        #endif
        #ifdef AIRWAY
          ink = mix(vec3(.15,.35,.74),vec3(.78,.96,1.),light);
          ink = mix(ink, vec3(.31,.21,.65) + vec3(.85,.95,.58)*light + glint * .2, selected);
        #endif
        #ifdef ARTERY
          ink = mix(vec3(.46,.07,.29),vec3(1.,.68,.60),light) + .16*glint;
        #endif
        ink += hover * vec3(.12,.2,.17);
        // A short light pass across the selected surface follows the camera.
        if (selected > .5 && traceY > -2.) {
          float d = abs(screenY - traceY);
          float line = 1. - smoothstep(.002,.012,d);
          float glow = exp(-d * 19.);
          ink = mix(ink, vec3(.47, .97, 1.), .42 * glow);
          ink += vec3(.33, .5, .52) * line;
          alpha = max(alpha, .95 * glow);
        }
        gl_FragColor = vec4(ink, alpha);
      }`,
  });
}

export async function loadAnatomy(signal: AbortSignal) {
  const response = await fetch("/anatomy.glb", { signal });
  if (!response.ok) throw new Error("Could not load anatomy");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: body } = await loader.parseAsync(
    await response.arrayBuffer(),
    "",
  );
  const meshes: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[] = [];
  const bounds = new Map(organKeys.map((key) => [key, new T.Box3()]));
  body.updateMatrixWorld(true);
  body.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    const name = node.parent!.name;
    const key = structures[name];
    node.material.dispose();
    node.material = materialFor(name);
    node.userData.part = name;
    node.userData.key = key;
    node.renderOrder = name === "lobes" ? 2 : name === "context" ? 1 : 3;
    meshes.push(node);
    if (key) bounds.get(key)!.expandByObject(node);
  });
  const dispose = () => {
    for (const m of meshes) {
      m.geometry.dispose();
      m.material.dispose();
    }
  };
  if (signal.aborted || [...bounds.values()].some((box) => box.isEmpty())) {
    dispose();
    throw new Error("Incomplete anatomy");
  }
  const pickable = meshes.filter((m) => m.userData.key);
  function highlight(
    key: Organ,
    hovered: Organ | null,
    solo: boolean,
    frame: boolean,
    layer: LungLayer,
    traceY = -3,
  ) {
    for (const mesh of meshes) {
      const id = mesh.userData.key;
      const part = mesh.userData.part;
      mesh.visible = solo ? id === key : !!id || frame;
      const u = mesh.material.uniforms;
      if (part === "bronchi") mesh.visible &&= layer === "Airways";
      if (part === "arteries") mesh.visible &&= layer === "Arteries";
      if (part === "lobes") {
        u.density.value = !solo
          ? 0.56
          : layer === "Lobes"
            ? 1
            : layer === "Arteries"
              ? 0.24
              : 0.39;
      }
      u.traceY.value = traceY;
      u.selected.value = id === key ? 1 : 0;
      u.hover.value = id === hovered && !solo ? 1 : 0;
    }
  }
  return { body, bounds, pickable, highlight, dispose };
}
