# Contributing to WardMesh

Thank you for helping improve **WardMesh**. Because WardMesh is built for physical key metrology and 3D printing tolerances, contributions that improve optical edge precision, keyway specification tables, and manifold geometry reliability are especially welcome.

## Development Setup

```bash
npm install
npm run dev
```

Before opening a pull request, verify TypeScript checks and the production bundle build cleanly:

```bash
npm run lint
npm run build
```

## Adding a Keyway Blank Preset

Keyway presets live in `src/engine/keywayPresets.ts`. When contributing a new keyway profile, please include verified millimeter dimensions for:

1. `bladeHeightMm`, `bladeLengthMm`, `bladeThicknessMm`, and `bowThicknessMm`
2. `shoulderToFirstPinMm`, `pinSpacingMm`, `cutAngleDeg`, and `flatWidthMm`
3. Factory `depthsMm` table ordered from shallowest cut to deepest cut
4. Longitudinal `wardingGrooves` (`side`, `yFromSpineStartMm`, `yFromSpineEndMm`, `depthMm`, `bevelMm`)

## Python CLI Pipeline

Local Python changes live under `python/key_to_stl.py`. Please ensure any PR keeps all image processing and STL export strictly offline with zero network calls.
