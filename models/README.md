# Models

The turntables and records are written as Python scripts for Blender 5.1. There are no hand-made .blend files.

- `tex.py` makes the surfaces: walnut, rosewood, brushed metal, record grooves, wear in three stages, splatter and cosmic vinyl
- `decks.py` builds one turntable. Every part that moves (keys, fader, knobs, arm lift, meter needles, lamps) is an object of its own with its axis and travel stored in the file. It also bakes the soft shadows and renders the small picture for the settings
- `kit.py` holds the helpers for shapes, materials and studio light
- `pack.mjs` compresses everything and copies it into the app

One unit is 10 cm. The distance from pivot to spindle is 215 mm and the arm is 230 mm long. The app calculates with the same numbers in `apps/web/src/player/geometry.ts`.

```bash
blender -b --factory-startup -P tex.py
blender -b --factory-startup -P decks.py -- retro
npm install --no-save @gltf-transform/cli sharp
node pack.mjs retro
```

The lettering uses Bahnschrift, which comes with Windows. The Jaipur deck also needs Noto Serif Devanagari Bold, saved here as `nagari.ttf`.
