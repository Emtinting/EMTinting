# HiTEK PPF 3D configurator

Section `#ppf-3d` on the homepage. It stays **hidden and never downloads anything** until a
licensed vehicle model is installed and `data-enabled="true"` is set on the section in `index.html`.

## Files
- `src/ppf3d.js` – Three.js scene: showroom lighting, paint, PPF film layer, packages, camera.
- `src/main.js` – UI (packages, color PPF, quote hand-off).
- `../../em-ppf-3d.js` – built bundle (`npm install && npm run build` here).
- `../../em-ppf-3d-boot.js` – lazy loader (WebGL2 check, loads the bundle near the PPF section).
- `../../vendor/draco/` – Draco decoder for compressed models.

## Installing the vehicle
1. Put the licensed model at `media/ppf-3d/vehicle.glb` (Draco-compressed glTF binary, ideally < 15 MB).
2. Copy `vehicle.example.json` to `media/ppf-3d/vehicle.json` and fill in the real mesh/material names.
3. Set `data-enabled="true"` on `<section id="ppf-3d">` in `index.html`.

### What the model needs
- Real-world scale not required (`lengthMeters` rescales it). Y-up glTF.
- **Four wheel nodes** that can be found by name (`wheels`), used to orient the car and measure axles.
- **Body paint** as its own material(s) (`bodyMaterials`) – only these change color in Color PPF mode;
  wheels, glass, lights and trim must use other materials.
- **Separate meshes per panel** (hood, bumpers, fenders, doors, mirrors, roof, rockers, quarters,
  trunk) mapped in `panels`. Film boundaries then match the real panel seams exactly. Hood and
  fender meshes are split for Partial Front at `partialCutFromFrontM` from the nose.
- If the body is a single mesh, leave `panels` empty: panels are computed on the surface from the
  measured layout. Coverage still follows the geometry exactly, but boundaries are approximations
  of the factory seams.

### Example: BMW X7 M60i (`media/ppf-3d/vehicle.json`)
Wheels without per-corner names can be matched with one pattern (`wheels.all`, exactly 4 nodes)
plus a `front` node pattern; corners are then assigned from their positions. Note that three.js
removes `.` from node names on load (`m_m_tire_f.001` → `m_m_tire_f001`), so patterns must allow
for that. Body regions without their own mesh (roof, rockers, quarters) are computed on the surface.

The `.glb` itself is **not** committed (public repo; Sketchfab Standard license – don't redistribute
the source file). Optimize it before hosting:
`npx @gltf-transform/cli optimize in.glb vehicle.glb --compress draco --texture-compress webp --simplify false --join false --flatten false --instance false --palette false --weld false`
(X7: 19.4 MB → 1.8 MB, node names preserved).
