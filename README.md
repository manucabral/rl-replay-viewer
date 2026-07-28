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
npm run test:e2e
npm run validate:replays
npm run benchmark:motion
```

Optional E2E tests against a real replay file:

```powershell
$env:RL_REPLAY_FIXTURE="C:\path\to\replay.replay"
npm run test:e2e
```

## Scope

Positions, rotations, cameras, boost and events are reconstructed from the
replay. A handful of car models are rendered exactly (Octane, Fennec,
Dominus, Breakout, Merc, Mantis, X-Devil); others fall back to the closest
hitbox family. Cosmetics, exact decals, original audio and stadium variants
are not included.

The viewer code is MIT licensed. 3D asset provenance hasn't been reviewed
yet, so this project is for local use only for now.
