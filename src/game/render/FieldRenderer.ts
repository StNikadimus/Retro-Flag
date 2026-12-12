import Phaser from 'phaser';
import type { Field } from '../sim/field';
import { TEAMS } from '../sim/teams';
import { PX_PER_YARD as PY, PX_PER_YARD_X as PX } from './assetManifest';

export const PIXEL_FONT = '"Press Start 2P", monospace';

/**
 * Draws the static field: grass, end zones, yard lines, hash marks, numbers and
 * no-run zone markers. Uses artist textures (field_grass, field_endzone_*) when present.
 */
export function drawField(scene: Phaser.Scene, field: Field): void {
  const L = field.length * PX;
  const W = field.width * PY;
  const margin = 6 * PX;
  const g = scene.add.graphics().setDepth(-100);

  // Surroundings.
  g.fillStyle(0x2c6a2a).fillRect(-margin, -margin, L + margin * 2, W + margin * 2);

  if (scene.textures.exists('field_grass')) {
    scene.add.tileSprite(0, 0, L, W, 'field_grass').setOrigin(0).setDepth(-99);
  } else {
    for (let x = 0; x < field.length; x += 5) {
      g.fillStyle((x / 5) % 2 === 0 ? 0x3d8c38 : 0x45973f).fillRect(x * PX, 0, 5 * PX, W);
    }
  }

  // End zones.
  const ez = field.endZone * PX;
  const endzones: [number, string, string][] = [
    [0, 'field_endzone_home', TEAMS.home.jersey],
    [L - ez, 'field_endzone_away', TEAMS.away.jersey],
  ];
  for (const [x, key, color] of endzones) {
    if (scene.textures.exists(key)) {
      scene.add.image(x, 0, key).setOrigin(0).setDisplaySize(ez, W).setDepth(-98);
    } else {
      const c = Phaser.Display.Color.HexStringToColor(color);
      g.fillStyle(Phaser.Display.Color.GetColor(c.red * 0.55, c.green * 0.55, c.blue * 0.55), 0.85).fillRect(x, 0, ez, W);
    }
  }
  const lines = scene.add.graphics().setDepth(-90);
  const white = 0xf4f4ec;

  // Yard lines every 5 yards, hash marks every yard.
  for (let y = field.endZone; y <= field.length - field.endZone; y++) {
    const x = y * PX;
    const fromGoal = y - field.endZone;
    if (fromGoal % 5 === 0) {
      const major = fromGoal === 0 || fromGoal === field.playLength || fromGoal === field.playLength / 2;
      lines.fillStyle(white, major ? 1 : 0.75).fillRect(x - (major ? 2 : 1), 0, major ? 4 : 2, W);
    } else {
      lines.fillStyle(white, 0.55);
      lines.fillRect(x - 1, 2, 2, 6);
      lines.fillRect(x - 1, W - 8, 2, 6);
      lines.fillRect(x - 1, W / 2 - 3, 2, 6);
    }
  }

  // No-run zone markers (dashed lines 5 yards before midfield and each goal line).
  const nrz = [field.midfield - field.noRunDepth, field.midfield + field.noRunDepth, field.endZone + field.noRunDepth, field.length - field.endZone - field.noRunDepth];
  for (const yd of nrz) {
    for (let y = 0; y < W; y += 16) lines.fillStyle(0xffd23f, 0.55).fillRect(yd * PX - 1, y + 4, 2, 8);
  }

  // Sidelines and end lines.
  lines.lineStyle(4, white, 1).strokeRect(-2, -2, L + 4, W + 4);

  // Yard numbers (distance to the nearest goal line).
  const style = { fontFamily: PIXEL_FONT, fontSize: '16px', color: '#f4f4ec' };
  for (let fromGoal = 10; fromGoal < field.playLength; fromGoal += 10) {
    const label = fromGoal === field.playLength / 2 ? 'MID' : String(Math.min(fromGoal, field.playLength - fromGoal));
    const x = (field.endZone + fromGoal) * PX;
    scene.add.text(x, 2.5 * PY, label, style).setOrigin(0.5).setAlpha(0.7).setDepth(-89);
    scene.add.text(x, W - 2.5 * PY, label, style).setOrigin(0.5).setAlpha(0.7).setDepth(-89).setAngle(180);
  }
  if (field.playLength % 10 !== 0) {
    const x = field.midfield * PX;
    scene.add.text(x, 2.5 * PY, 'MID', style).setOrigin(0.5).setAlpha(0.7).setDepth(-89);
    scene.add.text(x, W - 2.5 * PY, 'MID', style).setOrigin(0.5).setAlpha(0.7).setDepth(-89).setAngle(180);
  }

  // End zone names.
  const ezStyle = { fontFamily: PIXEL_FONT, fontSize: '24px', color: '#ffffff' };
  if (!scene.textures.exists('field_endzone_home'))
    scene.add.text(ez / 2, W / 2, TEAMS.home.abbr, ezStyle).setOrigin(0.5).setAngle(-90).setAlpha(0.6).setDepth(-89);
  if (!scene.textures.exists('field_endzone_away'))
    scene.add.text(L - ez / 2, W / 2, TEAMS.away.abbr, ezStyle).setOrigin(0.5).setAngle(90).setAlpha(0.6).setDepth(-89);
}
