"""Offline asset preparation only. See docs/anatomy.md for sources and tools."""

import argparse
import subprocess
from pathlib import Path

import numpy as np
import trimesh as tm
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
from scipy.sparse import coo_matrix


# FMA names refer to BodyParts3D 3.0. The numeric FJ parts use the 4.0
# PART-OF tree. Use entire lobes for the lung envelope, independently of
# the smaller bronchial structures. Coordinates are shared across releases.
# Name, component list, target triangle count, smoothing iterations.
PARTS = [
    ("lobes", ["FMA7333", "FMA7337", "FMA7383", "FMA7370", "FMA7371"], 32000, 5),
    ("bronchi", range(2441, 2542), 52000, 1),
    ("arteries", [
        *range(2881, 2896), *range(2902, 2925), *range(2966, 3020),
    ], 36500, 1),
    ("brain", [
        1732, 1733, 1739, 1740, *range(1744, 1750), 1758, 1769, 1770, 1775,
        1781, *range(1783, 1793), 1797, 1798, 1800, 1801, 1806, 1817, 1822,
        1830, 1831, 1833, 1834, 1835, 1836, 1841, 1842,
        "FMA72800", "FMA72801", "FMA72804", "FMA72805", "FMA258714",
        "FMA258716", "FMA72828", "FMA72829", "FMA72830", "FMA72831",
        "FMA72832", "FMA72833",
    ], 84000, 2),
    ("nose", [2554, 2555, 2556, 2557, 2558, 3263, 3272, 3369, 3378, 3395], 15500, 1),
    ("liver", ["FMA7197"], 15500, 2),
    ("bowel", [2566, 2567, 2571, 2572, *range(2573, 2629)], 44000, 2),
    ("cranium", [
        1252, 1253, 3199, 3200, 3265, 3269, 3273, 3274, 3281, 3287, 3289,
        3309, 3371, 3375, 3379, 3380, 3386, 3392, 3394,
    ], 23500, 1),
    ("skeleton", [
        *range(3153, 3179), 3201, *range(3225, 3238), 3239, 3242, 3245,
        3248, 3251, 3254, 3255, 3262, 3277, 3279, 3286, 3290,
        *range(3330, 3350), 3362, 3368, 3384, 3391,
    ], 48000, 1),
    ("pelvis", [3152, 3288, 3393], 9000, 2),
    ("context", [
        1931, 1932, 2422, 2423, 2438, 2439, 2563, 2564,
        3145, 3147, 3411, 3413, 3441, 3645, 3659,
    ], 17500, 1),
]


def smooth(mesh, count):
    # Taubin smoothing preserves narrow branches and gaps between folds.
    edges = mesh.edges
    adjacency = coo_matrix((np.ones(len(edges)), edges.T),
                           shape=(len(mesh.vertices),) * 2).tocsr()
    weights = adjacency.multiply(1 / np.maximum(adjacency.sum(axis=1), 1)).tocsr()
    vertices = mesh.vertices.copy()
    for _ in range(count):
        for strength in (0.54, -0.49):
            vertices += strength * (weights @ vertices - vertices)
    mesh.vertices = vertices
    return weights


def shade(mesh, weights):
    # Deterministic cosine-weighted hemisphere samples, in millimetres.
    scene = EmbreeScene()
    surface = TriangleMesh(scene, mesh.vertices.astype("f"), mesh.faces.astype("i"))
    n = mesh.vertex_normals.astype("f")
    ref = np.where((np.abs(n[:, 1]) < 0.9)[:, None], [0, 1, 0], [1, 0, 0])
    x = np.cross(n, ref).astype("f")
    x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-6)
    y = np.cross(n, x)
    origins = (mesh.vertices + n * 0.16).astype("f")
    samples = 48
    ao = np.ones(len(n))
    for i in range(samples):
        angle = i * np.pi * (3 - np.sqrt(5))
        r2 = (i + 0.5) / samples
        direction = (x * np.cos(angle) + y * np.sin(angle)) * np.sqrt(r2) + n * np.sqrt(1 - r2)
        dist = scene.run(origins, direction.astype("f"), query="DISTANCE")
        ao -= np.exp(-np.maximum(0, dist) / 19) / samples
    ao = 0.5 * (ao + weights @ ao)
    gray = np.clip(ao * 255, 0, 255).astype("uint8")
    mesh.visual.vertex_colors = np.column_stack((gray, gray, gray, np.full_like(gray, 255)))


def main():
    args = argparse.ArgumentParser()
    args.add_argument("directory", type=Path, help="Extracted source OBJ files")
    args.add_argument("--gltfpack", default="gltfpack")
    options = args.parse_args()
    files = {p.stem: p for p in options.directory.rglob("*.obj")}
    scene = tm.Scene()
    for name, ids, budget, iterations in PARTS:
        sources = [files[f"FJ{i}" if isinstance(i, int) else i] for i in ids]
        mesh = tm.util.concatenate([tm.load_mesh(p, process=False, maintain_order=True)
                                    for p in sources])
        mesh.merge_vertices(merge_norm=True, digits_vertex=3)
        mesh.remove_unreferenced_vertices()
        if name in ("liver", "bowel"):
            mesh = mesh.subdivide_loop(iterations=1)
        if len(mesh.faces) > budget:
            mesh = mesh.simplify_quadric_decimation(face_count=budget)
        weights = smooth(mesh, iterations)
        shade(mesh, weights)
        # Convert to Three.js coordinates with the chest near the origin.
        mesh.apply_transform([[1, 0, 0, 0], [0, 0, 1, -1200],
                              [0, -1, 0, -98], [0, 0, 0, 1]])
        scene.add_geometry(mesh, geom_name=name, node_name=name)
        print(name, len(mesh.faces), mesh.bounds.round(1).tolist(), flush=True)
    temp = options.directory / "raw.glb"
    scene.export(temp, include_normals=True)
    subprocess.run([options.gltfpack, "-i", str(temp), "-o", "public/anatomy.glb",
                    "-cc", "-ce", "ext", "-kn", "-vp", "15", "-vn", "10"], check=True)


if __name__ == "__main__":
    main()
