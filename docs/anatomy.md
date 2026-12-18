# 3D anatomy in PathoShield

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.

[Database and attribution](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Archive license notice](https://dbarchive.biosciencedbc.jp/update_histories/180)

The adapted file `public/anatomy.glb` is distributed under CC BY 4.0. Its geometry comes from two releases of the [BodyParts3D archive](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html).

- [3.0 OBJ, 99% reduction](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/BodyParts3D_3.0_obj_99.zip) supplies the five lung lobes, the outer surface of the liver and additional brain structures.
- [4.0 PART-OF OBJ, 99% reduction](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/partof_BP3D_4.0_obj_99.zip) supplies the remaining regional structures, including the bronchial tree, pulmonary arteries, digestive tract, nasal bones and cartilage, and skeletal context.

The model is a partial educational illustration. The colors, transparency, lighting and emphasis are visual aids. The nasal view shows selected structures around the cavity. Some surfaces are simplified, and small branches or parts may be omitted. The model uses no uploaded data and makes no clinical measurements or predictions.

## Changes and asset preparation

The source meshes were grouped in their shared coordinate system, welded, resampled, smoothed and converted to Y-up coordinates. The export stores ambient occlusion in the vertex colors using 48 deterministic samples per vertex. The GLB uses Meshopt compression. The browser loads it only in 3D mode. The bundled Three.js decoder works offline.

The source IDs and triangle budgets are in `scripts/build_anatomy.py`. To regenerate the GLB, extract both archives under `release/anatomy` and run the commands below from the repository root with a separate Python 3.13 environment. This is optional for developers editing the geometry. The app and portable demo use the checked-in GLB directly.

```sh
python -m pip install numpy==2.5.5 scipy==1.18.1 trimesh==5.2.5 fast-simplification==0.2.0 embreex==4.4.0.post1 networkx==3.7
npm install --prefix release/anatomy gltfpack@1.3.0
python scripts/build_anatomy.py release/anatomy --gltfpack release/anatomy/node_modules/.bin/gltfpack
```

On Windows use `release\anatomy\node_modules\.bin\gltfpack.cmd` for the final argument. Rebuild the app and portable ZIP after replacing the GLB. Keep this attribution with copies of the model.
