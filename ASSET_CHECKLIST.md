# RETRO FLAG — Asset Checklist

Tick each file off as you draw it. Paths are relative to `public/assets/`.
Details (sizes, frame order) are in [ASSET_GUIDE.md](ASSET_GUIDE.md).

## Priority 1 — the playable core (draw these first)

Home team (your offense), 24 x 32 px frames, facing right:
- [ ] `sprites/players/home/run.png` — 4 frames (96 x 32)
- [ ] `sprites/players/home/idle.png` — 2 frames (48 x 32)
- [ ] `sprites/players/home/stance.png` — 1 frame (24 x 32)
- [ ] `sprites/players/home/throw.png` — 3 frames (72 x 32)
- [ ] `sprites/players/home/catch.png` — 3 frames (72 x 32)
- [ ] `sprites/players/home/reach.png` — 2 frames (48 x 32)

Away team (defense):
- [ ] `sprites/players/away/run.png` — 4 frames
- [ ] `sprites/players/away/idle.png` — 2 frames
- [ ] `sprites/players/away/stance.png` — 1 frame
- [ ] `sprites/players/away/flag_pull.png` — 3 frames (72 x 32)

Shared:
- [ ] `sprites/ball.png` — 2 frames of 8 x 8 (16 x 8)
- [ ] `sprites/flag_home.png` — 3 x 7
- [ ] `sprites/flag_away.png` — 3 x 7

## Priority 2 — signature moves

- [ ] `sprites/players/home/dip.png` — 2 frames
- [ ] `sprites/players/home/dive.png` — 4 frames of **32 x 32** (128 x 32)
- [ ] `sprites/players/home/spin.png` — 6 frames (144 x 32)
- [ ] `sprites/players/home/run_up.png` — 4 frames (back view)
- [ ] `sprites/players/home/run_down.png` — 4 frames (front view)
- [ ] `sprites/players/away/run_up.png` — 4 frames
- [ ] `sprites/players/away/run_down.png` — 4 frames
- [ ] `sprites/players/away/stumble.png` — 2 frames

## Priority 3 — polish

- [ ] `sprites/players/home/celebrate.png` — 4 frames
- [ ] `sprites/players/home/flag_pull.png` — 3 frames (used when your players chase an interception return)
- [ ] `sprites/players/home/stumble.png` — 2 frames
- [ ] `sprites/players/away/throw.png` — 3 frames (not used yet, keeps the set complete)
- [ ] `sprites/players/away/catch.png` — 3 frames (interceptions)
- [ ] `sprites/players/away/reach.png` — 2 frames
- [ ] `sprites/players/away/dive.png` — 4 frames of 32 x 32 (diving pass breakups)
- [ ] `sprites/players/away/dip.png`, `spin.png`, `celebrate.png` (pick-six celebration)
- [ ] `sprites/player_shadow.png` — 16 x 5
- [ ] `sprites/ball_shadow.png` — 6 x 3
- [ ] `sprites/fx/control_ring.png` — 22 x 9
- [ ] `sprites/fx/target_ring.png` — 20 x 10

## Roster portraits (32 x 32, head and upper body, shirt number on the chest)

- [ ] `sprites/portraits/home/7.png` — Vance, QB
- [ ] `sprites/portraits/home/55.png` — Okafor, C
- [ ] `sprites/portraits/home/11.png` — Pike, WR
- [ ] `sprites/portraits/home/3.png` — Dorsey, SLOT
- [ ] `sprites/portraits/home/18.png` — Moreau, WR

## Field (optional, code draws a default)

- [ ] `field/grass.png` — tileable 32/64 px (or 280 px wide with stripes)
- [ ] `field/endzone_home.png` — 280 x 480
- [ ] `field/endzone_away.png` — 280 x 480

## UI (optional, the CSS HUD works without images)

- [ ] `ui/logo.png`
- [ ] `ui/team_home.png`, `ui/team_away.png`
- [ ] `ui/panel.png`, `ui/button.png`, `ui/button_pressed.png`
- [ ] `ui/dip_bar_frame.png`, `ui/dip_bar_fill.png`

## Per-file checks

- [ ] Transparent background, no anti-aliased edges
- [ ] Height exactly 32 px (players). Width is frames x 24 (frames x 32 for `dive`)
- [ ] Feet on the bottom row, centred at x = 12
- [ ] Side views face right
- [ ] No flags drawn on the player bodies
