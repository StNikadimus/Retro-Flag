# RETRO FLAG — Asset Guide

Every sprite in the game today is a generated placeholder. To replace one, save your PNG at the
path listed below (inside `public/`) and reload the game. Nothing else is needed:

- The game checks at startup which files exist (`src/game/render/assetDiscovery.ts`).
- If your file exists, it is used. If not, the placeholder is drawn instead.
- Gameplay never reads art. Animations are chosen from simulation state
  (`chooseAnim` in `src/game/render/GameScene.ts`), so changing art cannot break the game.
- The browser console prints `[RETRO FLAG] using N custom asset(s)` with the files it found.

The full list of paths is defined in `src/game/render/assetManifest.ts`.

## General rules

| Rule | Value |
| --- | --- |
| Format | PNG, 32-bit RGBA |
| Background | **Fully transparent** (alpha 0). No matte, no colored background |
| Edges | Hard pixel edges. No anti-aliasing, no semi-transparent edge pixels (shadows excepted) |
| Scale | Draw at 1x. The game scales with nearest-neighbour filtering |
| World scale | 16 px per yard across the field, 28 px per yard along it (the field is drawn 1.75x stretched lengthwise so the camera can pan). A player is 24 x 32 px |
| Facing | Draw every side-view player **facing right** (toward the opponent's end zone). The game mirrors sprites for left-facing players |
| Sheets | One PNG per animation: a **single horizontal row** of frames, left to right, no padding or gaps |

## Directory structure

```
public/assets/
├── sprites/
│   ├── players/
│   │   ├── home/          your team (offense), 14 animation strips
│   │   └── away/          opponent (defense), 14 animation strips
│   ├── portraits/
│   │   └── home/          roster card portraits, one per player: 7.png, 55.png, 11.png, 3.png, 18.png
│   ├── ball.png
│   ├── ball_shadow.png
│   ├── player_shadow.png
│   ├── flag_home.png
│   ├── flag_away.png
│   └── fx/
│       ├── control_ring.png
│       ├── target_ring.png
│       └── aim_dot.png
├── field/
│   ├── grass.png
│   ├── endzone_home.png
│   └── endzone_away.png
└── ui/                    reserved for UI art (see "UI assets")
```

## Player sprites

**Frame size: 24 x 32 px.** Feet touch the bottom row of the frame, centred horizontally
(x = 12). The game anchors the sprite at the bottom-centre, which is the player's position on the field.
The top 3 rows are free for raised arms.

Each team needs the same 14 files in `public/assets/sprites/players/home/` and `.../away/`.
The frame count is read from the image width (`width / 24`), so you may use more or fewer
frames than recommended. The playback speed is set per animation in `PLAYER_ANIMS` (`assetManifest.ts`).

| File | Frames | FPS | Loop | When it plays | Frame order |
| --- | --- | --- | --- | --- | --- |
| `idle.png` | 2 | 3 | yes | Standing still | 1 neutral, 2 slight breath (1 px down) |
| `stance.png` | 1 | – | yes | Set in formation before the snap | 1 crouched ready stance |
| `run.png` | 4 | 12 | yes | Running mostly forward or backward (mirrored) | 1 front leg forward, 2 passing (body 1 px down), 3 back leg forward, 4 passing |
| `run_up.png` | 4 | 12 | yes | Running toward the top of the screen | Back view: same 4-beat cycle as `run` |
| `run_down.png` | 4 | 12 | yes | Running toward the bottom of the screen | Front view: same 4-beat cycle as `run` |
| `throw.png` | 3 | 12 | no | QB releases a pass (0.3 s) | 1 wind-up (ball behind head), 2 release (arm high), 3 follow-through |
| `reach.png` | 2 | 8 | yes | Ball arriving: the receiver (or a defender) puts his hands up | Hands up, small 2-frame stride |
| `catch.png` | 3 | 10 | no | Making a catch (0.35 s) | 1 ball hits the hands, 2 ball secured at chest, 3 ball tucked away, running again |
| `dive.png` | 4 | 9 | no | Diving for a ball just out of reach | **32 x 32 frames** (128 x 32 strip), body horizontal, head to the right: 1 launch (leaning, pushing off), 2 fully stretched in the air, arms reaching, 3 landing on the chest, 4 lying on the ground (held while he slides to a stop) |
| `spin.png` | 6 | 16 | yes | Spin move (0.42 s) | Full 360°: 1 side, 2 front, 3 side mirrored, 4 back, 5 side, 6 front |
| `dip.png` | 2 | 6 | yes | Dipping (held) | Low crouch, leaning forward, 2-frame shuffle |
| `flag_pull.png` | 3 | 12 | no | Defender grabs at a flag (0.35 s) | 1 reach, 2 grab (lunging), 3 flag held up high |
| `celebrate.png` | 4 | 8 | yes | After a touchdown | Free, for example arms up and jumping |
| `stumble.png` | 2 | 8 | yes | Defender missed a flag pull (0.4 s) | Off balance, leaning forward |

Notes:
- `run_up` and `run_down` are not mirrored. `run` and all other side views are mirrored for left-facing players.
- `spin` is not mirrored either, so draw it as a full rotation.
- `dive` frames are 32 px wide (the only exception to 24 px). The sprite is mirrored for dives
  to the left and tilted by the game to match the dive direction, so draw it flat and heading right.
- **Do not draw flags on the player sprites.** Flags are separate overlay sprites (below), so the
  game can remove them when they are pulled. Leave room at the hips (around y = 19–26).
- Jersey colors come from your art. The home team is the user's team and plays offense.
- Keep a 1 px dark outline if you want players readable on grass.

## Roster portraits

Each roster card shows a portrait of the player: head and upper body, with the shirt number readable on the chest.

- File: `sprites/portraits/home/{shirt number}.png`, one per player.
  The current Harbor Hawks are **7** Vance (QB), **55** Okafor (C), **11** Pike (WR), **3** Dorsey (SLOT) and **18** Moreau (WR).
- Size: exactly **32 x 32 px**, transparent background (the card draws the striped backdrop).
- Front-facing, head and upper body (chest down to about the bottom edge), in the team jersey.
  The shoulders and chest touch the bottom edge so the portrait sits on the card's name strip.
- **Draw the player's shirt number on the chest**, large enough to read (the placeholder uses 6 x 10 px digits).
  The card no longer shows the number anywhere else.
- This is the place to give each player a different face, skin tone or hair. The field sprites are shared by the whole team.
- Shown at about 2x on the cards and 3x in the player detail popup.
- Until a portrait exists, the card shows a generated placeholder bust with the right number on it.

## Ball and effects

| File | Size | Frames | Notes |
| --- | --- | --- | --- |
| `sprites/ball.png` | 8 x 8 per frame | 2 (16 x 8 strip) | Frame 1 is the ball side-on and is used when the ball is held or at rest. Frames alternate in flight as a spin effect. The sprite is rotated to follow the flight path, so draw it pointing right |
| `sprites/ball_shadow.png` | 6 x 3 | 1 | Semi-transparent black (about 35% alpha) |
| `sprites/player_shadow.png` | 16 x 5 | 1 | Semi-transparent black (about 30% alpha), centred under the feet |
| `sprites/flag_home.png` | 3 x 7 | 1 | Hanging flag. Two are drawn at the hips (x ±5 px from centre, top at 12 px above the feet). Also shown in the defender's hand after a pull |
| `sprites/flag_away.png` | 3 x 7 | 1 | Same, for the away team |
| `sprites/fx/control_ring.png` | 22 x 9 | 1 | Ellipse under the player you control. It pulses in alpha |
| `sprites/fx/target_ring.png` | 20 x 10 | 1 | Where a thrown ball will come down |
| `sprites/fx/aim_dot.png` | 4 x 4 | 1 | Reserved for the trajectory dots (currently drawn as white squares) |

## Field

The field is drawn in code: yard lines, hashes, numbers, sidelines, no-run zone markers, the
line of scrimmage (blue) and the line to gain (yellow). These stay in code so they always match
the configurable rules. You can add textures underneath them:

| File | Size | Notes |
| --- | --- | --- |
| `field/grass.png` | 32 x 32 or 64 x 64 (tileable) | Tiled across the 70 x 30 yd field (1960 x 480 px). Must tile seamlessly. For 5-yard mowing stripes, use 140 px (5 yd) wide stripes in a 280 px wide tile |
| `field/endzone_home.png` | 280 x 480 | Left end zone (10 x 30 yd). Lettering should read bottom-to-top. Replaces the generated colour and team code |
| `field/endzone_away.png` | 280 x 480 | Right end zone. Lettering should read top-to-bottom |

Field geometry in pixels: total 1960 x 480 (28 px per yard lengthwise, 16 px per yard across).
End zones are 0–280 and 1680–1960. Goal lines are at x = 280 and x = 1680, and midfield is at x = 980.
`FIELD_STRETCH_X` in `assetManifest.ts` controls the stretch.

## UI assets

The HUD is built with React and CSS (`src/ui/Overlay.tsx`, `src/styles.css`) using the free
**Press Start 2P** font (SIL Open Font License, bundled through npm). It needs no images. If you
want image-based UI later, put the files in `public/assets/ui/` and reference them from
`styles.css`. Suggested set:

| File | Suggested size | Used for |
| --- | --- | --- |
| `ui/logo.png` | 320 x 80 | Title screen logo (replaces the CSS text logo) |
| `ui/team_home.png`, `ui/team_away.png` | 32 x 32 | Team badges in the scorebug |
| `ui/panel.png` | 48 x 48, 9-slice with 16 px borders | Card and scorebug frame |
| `ui/button.png`, `ui/button_pressed.png` | 48 x 24, 9-slice with 8 px borders | Buttons |
| `ui/dip_bar_frame.png`, `ui/dip_bar_fill.png` | 150 x 12 | Dip energy meter |

## Testing your art

1. `npm run dev`, then open the game.
2. Save the PNG to the path above and reload the page.
3. Check the console line that lists the custom assets it found.
4. A wrong frame size shows as cut-off frames. Check that the image width is a multiple of 24 and the height is exactly 32.
