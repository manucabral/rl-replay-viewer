# RL Replay Viewer

A local 3D viewer for Rocket League `.replay` files. Built with Vite, React,
WebAssembly and Three.js. Everything runs in your browser — files are never
uploaded anywhere.

## Run it

```powershell
npm install
npm run dev
```

Open the URL Vite prints, then:

1. Drag a `.replay` file in, or click **Open replay**.
2. In Chrome/Edge, **Open folder** to grant temporary access to your replay
   folder (e.g. `...\My Games\Rocket League\TAGame\DemosEpic`).
3. Pick a replay from your local library.

## Controls

- `Space` — play / pause
- `←` / `→` — jump back / forward 5 seconds
- `1` / `2` / `3` — orbit camera / ball orbit / follow player
- `B` — cycle camera: auto → ball → player
- `D` — toggle auto director (cuts camera automatically between key plays)
- `F` — fullscreen
- `Escape` — hide/show the side library panel

## What it shows

- **Analysis**: per-player stats, events, ball/player trajectories, pressure
  zones, shots, average position, and an A/B interval comparison.
- **Map**: synced 2D positions, estimated possession, and heatmaps.
- **Timeline**: full plays grouped together, possession by team, filterable
  by player or team.
- **Report**: strengths, risks, key moments and heatmaps per player.
- **Review**: reconstructed passes, challenges and possession changes from
  the replay's native contact data, with instant replay of each finding.

Quality presets (Smooth, Max, Extreme) trade off resolution, shadows and
detail level to keep playback smooth on your hardware, with an automatic mode
and per-device auto-calibration.

## Verify

```powershell
npm test
npm run build
npm run test:bundle
npm run test:e2e
npm run validate:replays
npm run benchmark:motion
```

Optional E2E tests against a real replay file:

```powershell
$env:RL_REPLAY_FIXTURE="C:\path\to\replay.replay"
$env:RL_REPLAY_FIXTURE_2="C:\path\to\second.replay"
npm run test:e2e
```

## Retrain the xG model

The checked-in xG artifact can be rebuilt from local Rocket League replays.
Replays are split by match, so validation shots never come from a match used
for training.

```powershell
$env:RL_REPLAY_DIR="C:\path\to\DemosEpic"
$env:RL_XG_MAX_REPLAYS="64" # optional
npm run train:xg
```

The command writes the versioned model and its validation metrics to
`src/lib/models/xg-model.json`.

## Load diagnostics

Every successful load dispatches a `replay-load-metrics` event from
`.three-viewport`. Its `detail` contains read, cache, parse, runtime, prepare,
mount and total timings, plus Chromium heap growth when available. The most
useful values are also exposed as `data-load-*` attributes for Playwright and
performance tooling. Visual plugins load as a second phase and dispatch
`replay-visual-enhancement` when installed.

`npm run test:bundle` enforces gzip budgets for initial JavaScript and CSS,
the deferred renderer, replay worker and WASM payload.

