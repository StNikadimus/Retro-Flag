# RETRO FLAG

A retro pixel-art **5v5 flag football** game for iPhone (landscape), built with TypeScript,
Phaser 3, React, Vite and Capacitor.

You control the QB, every other player is driven by AI, and when a receiver catches your pass
you take control of him automatically. Run with him, dodge defenders with spins and dips, and the
play ends with a touchdown or a pulled flag.

## Run it

```powershell
npm install
npm run dev
```

Open http://localhost:5173. On a desktop, use the mouse as a finger: click and hold to dip,
and click-drag to aim.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server, also reachable from your local network |
| `npm test` | Headless gameplay and gesture tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run cap:sync` | Build and copy into the native iOS project (after `npx cap add ios`) |

## Test on your iPhone

1. Connect the phone to the same Wi-Fi as this computer.
2. Run `npm run dev`. Vite prints `Network: http://192.168.x.x:5173`.
3. Open that address in Safari on the iPhone and turn the phone sideways.
4. For full-screen play without Safari's bars, tap Share → **Add to Home Screen**, then launch
   RETRO FLAG from the home screen icon.
5. If the page does not load, allow Node.js through the Windows firewall on private networks.

### Native iOS app (later)

Capacitor is already configured (`capacitor.config.ts`, app id `com.retroflag.game`). Building
the native app needs a Mac with Xcode:

```powershell
npm run build
npx cap add ios
npx cap sync ios
npx cap open ios
```

In Xcode, set Device Orientation to Landscape Left and Landscape Right only.

## Controls

| Gesture (anywhere on screen) | Action |
| --- | --- |
| Tap | Snap the ball (before the play) |
| Quick swipe up / down | Move toward the top or bottom of the field |
| Quick swipe forward (right) | Spin move (1.4 s cooldown) |
| Touch and hold still | Dip, while energy lasts (`DIPPING` and the energy bar, bottom left) |
| QB: touch, then drag | Aim. The dotted arc shows the real ball flight. Release to throw, or drag back to the start to cancel |
| Ball carrier: touch and drag slowly | Steer continuously up or down |
| Ball carrier: hold, then drag | Dip and steer at the same time |
| Second finger swipe while holding | Lateral move or spin while dipping |

Before the snap, pick a play at the bottom (VERTS, SLANTS, CURL-FLAT, SMASH, MESH). The
route lines on the field show it. `DEF: MAN` or `DEF: ZONE` tells you the defense's coverage.

## Architecture

```
src/
├── game/
│   ├── config/        rules.ts (football rules), tuning.ts (feel / physics)
│   ├── sim/           pure TypeScript simulation, no rendering
│   │   ├── Simulation.ts   one play: players, ball, catches, flag pulls, play end
│   │   ├── Match.ts        score, clock, downs, possession, CPU drives
│   │   ├── ballPhysics.ts  throw planning + integration (shared with the aim preview)
│   │   ├── playbook.ts     routes, play calls, formations, defensive calls
│   │   ├── field.ts, teams.ts, types.ts, math.ts, rng.ts
│   ├── ai/            offenseAI.ts (routes, escort, returns), defenseAI.ts (man, zone, rush,
│   │                  pursuit), steering.ts
│   ├── input/         GestureRecognizer.ts (tap / swipe / spin / dip / aim / steer)
│   ├── render/        Phaser: GameScene, FieldRenderer, placeholders, asset manifest + discovery
│   └── GameController.ts   connects the match, the current play, input and the UI store
└── ui/                React HUD and menus (Overlay.tsx), store.ts, PhaserHost.tsx
tests/                 simulation + gesture tests, including 300 bot-played plays
```

- The **simulation** runs at a fixed 60 Hz with a seeded RNG. Every player has a real position,
  velocity and AI decision, and the ball is a 3D physics object. Rendering only reads it.
- **Rendering** chooses animations from simulation state, so replacing art never touches gameplay.
- **Assets.** See [ASSET_GUIDE.md](ASSET_GUIDE.md) and [ASSET_CHECKLIST.md](ASSET_CHECKLIST.md).
- **Rules.** See [RULES.md](RULES.md) for the rule set and every interpretation.
