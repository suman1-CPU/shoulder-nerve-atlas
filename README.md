# Shoulder & Nerve 3D Atlas

Interactive 3D biomechanics atlas of the human right shoulder, neck, arm, muscles, ligaments, vessels, brain, and brachial plexus nerves — built with real **BodyParts3D 4.0** meshes and **Three.js r170**.

**Live demo:** https://suman1-cpu.github.io/shoulder-nerve-atlas/

## What it shows
- **6 posture presets:** Blade off ribs, Blade set flat, Forced back & down, Arm raised 95°, Desk hunch, and Side bend + reach.
- **Live 3D nerve pinch & stretch:** Costoclavicular gap (collarbone–rib 1), subacromial gap (acromion–arm bone), interscalene narrowing, and brachial plexus stretch computed live from the deformed 3D bone meshes.
- **Localized nerve glow & signals:** Pinched segments glow amber-red with volumetric halos, pain sparks accelerate with irritation, and touch/motor/blood pulses follow real anatomical routes.
- **11 live angle sliders:** Shoulder shrug, protraction/retraction, scapular tilt/winging/upward rotation, arm abduction/flexion/rotation, elbow bend, forward head, and side bend (with optional 2:1 scapulohumeral rhythm).
- **Dissection & inspection:** Muscle peel slider, skin ghost slider, layer toggles, click-to-inspect clinical notes, and X-ray isolate mode.

## Run locally
Double-click `start.command` on macOS, or run:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8765/`.

## Credits & Licenses
- **BodyParts3D 4.0** (3D anatomy meshes): © The Database Center for Life Science (DBCLS), licensed under **CC BY-SA 2.1 JP**.
- **Three.js v0.170.0** (3D renderer & addons, vendored locally): MIT License.
- **Poly Haven `studio_small_09` HDRI** (studio reflections): CC0 1.0.

See [assets/CREDITS.md](assets/CREDITS.md) for full details.

## Note
This interactive model is for visual learning and exploration, not medical diagnosis.
