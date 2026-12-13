import Phaser from 'phaser';
import { TUNING } from '../config/tuning';
import type { GameController } from '../GameController';
import type { Simulation } from '../sim/Simulation';
import type { Player, SimEvent } from '../sim/types';
import { BALL_DRAW_SCALE, PLAYER_DRAW_SCALE as S, PX_PER_YARD as PY, PX_PER_YARD_X as PX, playerTextureKey, type ImageAsset, type PlayerAnim } from './assetManifest';
import { PIXEL_FONT, drawField } from './FieldRenderer';
import { kitFigureTextures, kitFlagTexture, logoTexture, lookTextures, type MatchLooks } from './looks';
import { createPlayerAnims, generatePlaceholders } from './placeholders';

/**
 * Handoff animation slots. PLACEHOLDER: both use the existing 'catch' frames until
 * dedicated handoff animations are drawn; change these names to use them.
 */
const HANDOFF_ANIM: { give: PlayerAnim; take: PlayerAnim } = { give: 'catch', take: 'catch' };

/** Picks an animation from simulation state only (rendering never changes gameplay). */
function chooseAnim(p: Player, sim: Simulation): PlayerAnim {
  if (p.action === 'celebrate') return 'celebrate';
  if (p.spinTimer > 0) return 'spin';
  if (p.dipping) return 'dip';
  if (p.action === 'flag_pull') return 'flag_pull';
  if (p.action === 'stumble') return 'stumble';
  if (p.action === 'throw') return 'throw';
  // Handoff: no dedicated art yet, so the QB's give and the runner's take reuse the
  // catch frames (see HANDOFF_ANIM to point them at your own animations later).
  if (p.action === 'handoff') return p.role === 'QB' ? HANDOFF_ANIM.give : HANDOFF_ANIM.take;
  if (p.action === 'dive') return 'dive';
  if (p.action === 'catch') return 'catch';
  // Hands up as the ball arrives (intended receiver, or a defender breaking on it).
  const b = sim.ball;
  if (b.state === 'air' && b.target && b.flightTime - b.elapsed < 0.5) {
    const tracking = p.id === sim.intendedId || (p.team !== sim.setup.offense && p.breakOnBall && p.reactTimer <= 0);
    if (tracking && Math.hypot(p.pos.x - b.target.x, p.pos.y - b.target.y) < 4) return 'reach';
  }
  const speed = Math.hypot(p.vel.x, p.vel.y);
  if (speed > 0.8) {
    if (Math.abs(p.vel.y) > Math.abs(p.vel.x) * 1.2) return p.vel.y < 0 ? 'run_up' : 'run_down';
    return 'run';
  }
  return sim.phase === 'presnap' && sim.isSet() ? 'stance' : 'idle';
}

class PlayerView {
  readonly shadow: Phaser.GameObjects.Image;
  readonly sprite: Phaser.GameObjects.Sprite;
  readonly flags: Phaser.GameObjects.Image[];

  constructor(scene: Phaser.Scene, p: Player) {
    this.shadow = scene.add.image(0, 0, 'player_shadow').setDepth(-50).setScale(S);
    this.sprite = scene.add.sprite(0, 0, playerTextureKey(p.team, 'idle')).setOrigin(0.5, 1).setScale(S);
    this.flags = [0, 1].map(() => scene.add.image(0, 0, `flag_${p.team}`).setOrigin(0.5, 0).setScale(S));
  }

  /** Texture prefix of this player's look and kit (career), or null for the team placeholder. */
  prefix: string | null = null;
  flagKey: string | null = null;

  sync(p: Player, sim: Simulation): void {
    const x = Math.round(p.pos.x * PX);
    const y = Math.round(p.pos.y * PY);
    this.shadow.setPosition(x, y);
    this.sprite.setPosition(x, y + 1).setDepth(y);
    const anim = chooseAnim(p, sim);
    const key = this.prefix ? `${this.prefix}_${anim}` : playerTextureKey(p.team, anim);
    if (this.sprite.anims.currentAnim?.key !== key) this.sprite.play(key);
    if (anim === 'dive') {
      // Point the diving body along the dive direction (as seen on screen).
      const dir = p.diveVel.x !== 0 ? Math.sign(p.diveVel.x) : p.facing;
      const ang = Math.atan2(p.diveVel.y * PY, Math.abs(p.diveVel.x) * PX);
      const tilt = Phaser.Math.Clamp(ang, -1, 1);
      this.sprite.setFlipX(dir < 0).setRotation(dir < 0 ? -tilt : tilt);
    } else {
      this.sprite.setFlipX(p.facing < 0 && anim !== 'run_up' && anim !== 'run_down').setRotation(0);
    }
    const crouch = anim === 'dip' ? 3 : 0;
    this.flags.forEach((f, i) => {
      const fk = this.flagKey ?? `flag_${p.team}`;
      if (f.texture.key !== fk) f.setTexture(fk);
      f.setVisible(p.hasFlags);
      f.setPosition(x + (i === 0 ? -5 : 5) * S, y + (-12 + crouch) * S).setDepth(y + (i === 0 ? -0.5 : 0.5));
    });
  }
}

/** How much bigger play pop-ups are than their base size. */
const POPUP_SCALE = 2;

/** Handoff arrows: drawn above the player's head, tap radius in screen px. */
const ARROW_LIFT = 38 * S;
const ARROW_TAP_PX = 40;

export class GameScene extends Phaser.Scene {
  private views: PlayerView[] = [];
  private ball!: Phaser.GameObjects.Sprite;
  private ballShadow!: Phaser.GameObjects.Image;
  private controlRing!: Phaser.GameObjects.Image;
  private targetRing!: Phaser.GameObjects.Image;
  private aimGfx!: Phaser.GameObjects.Graphics;
  private markGfx!: Phaser.GameObjects.Graphics;
  private routeGfx!: Phaser.GameObjects.Graphics;
  private heldFlag!: Phaser.GameObjects.Image;
  private handoffGfx!: Phaser.GameObjects.Graphics;
  private handoffLabel!: Phaser.GameObjects.Text;
  /** 'RUN' over the designed runner's arrow on a run play, before a handoff is chosen. */
  private runLabel!: Phaser.GameObjects.Text;
  /** Labels over pass arrows (PASS / NO), the second QB, and the aim preview (BACKWARD, ILLEGAL...). */
  private passLabels: Phaser.GameObjects.Text[] = [];
  private qb2Label!: Phaser.GameObjects.Text;
  /** Marks a run play's RB from the play call until he has the ball (the QB hands off to him by himself). */
  private rbLabel!: Phaser.GameObjects.Text;
  private aimLabel!: Phaser.GameObjects.Text;
  private lastSim: Simulation | null = null;
  private lastScreen = '';
  private lastPlay = '';
  private pulledBy: number | null = null;
  private camX = 0;
  /** Looks of the current match; texture prefixes by `team|look` ('team|' = kit stand-in). */
  private looks: MatchLooks | null | undefined = undefined;
  private prefixes = new Map<string, string>();
  private flagKeys: Partial<Record<string, string>> = {};
  private fieldObjs: Phaser.GameObjects.GameObject[] = [];

  constructor(
    private readonly controller: GameController,
    private readonly assets: ImageAsset[],
  ) {
    super('game');
  }

  preload(): void {
    this.load.setPath(import.meta.env.BASE_URL ?? './');
    for (const a of this.assets) {
      if (a.frame) this.load.spritesheet(a.key, a.path, { frameWidth: a.frame.width, frameHeight: a.frame.height });
      else this.load.image(a.key, a.path);
    }
  }

  create(): void {
    generatePlaceholders(this);
    createPlayerAnims(this);
    const sim = this.controller.sim;
    this.fieldObjs = drawField(this, sim.field);
    this.markGfx = this.add.graphics().setDepth(-80);
    this.routeGfx = this.add.graphics().setDepth(-70);
    this.controlRing = this.add.image(0, 0, 'control_ring').setDepth(-45).setScale(S);
    this.targetRing = this.add.image(0, 0, 'target_ring').setDepth(-44).setVisible(false).setScale(S);
    this.views = sim.players.map((p) => new PlayerView(this, p));
    this.ballShadow = this.add.image(0, 0, 'ball_shadow').setDepth(-49).setScale(BALL_DRAW_SCALE);
    this.ball = this.add.sprite(0, 0, 'ball', 0).setScale(BALL_DRAW_SCALE);
    this.heldFlag = this.add.image(0, 0, 'flag_home').setVisible(false).setScale(S);
    this.aimGfx = this.add.graphics().setDepth(30000);
    this.handoffGfx = this.add.graphics().setDepth(30500);
    this.handoffLabel = this.add
      .text(0, 0, 'HANDOFF', { fontFamily: PIXEL_FONT, fontSize: '16px', color: '#ffffff', stroke: '#000000', strokeThickness: 5 })
      .setOrigin(0.5, 1)
      .setDepth(30501)
      .setVisible(false);
    this.runLabel = this.add
      .text(0, 0, 'RUN', { fontFamily: PIXEL_FONT, fontSize: '16px', color: '#ffd23f', stroke: '#000000', strokeThickness: 5 })
      .setOrigin(0.5, 1)
      .setDepth(30501)
      .setVisible(false);
    const label = (color: string, size = 16) =>
      this.add.text(0, 0, '', { fontFamily: PIXEL_FONT, fontSize: `${size}px`, color, stroke: '#000000', strokeThickness: 5 }).setOrigin(0.5, 1).setDepth(30501).setVisible(false);
    this.passLabels = [label('#ffffff'), label('#ffffff')];
    this.qb2Label = label('#c58bff', 14).setText('2ND QB');
    this.rbLabel = label('#6fc3ff', 14).setText('RB');
    this.aimLabel = label('#ffffff', 14).setDepth(30002);
    this.controller.pickHandoffTarget = (x, y) => this.pickHandoffTarget(x, y);

    this.input.addPointer(2);
    const now = () => performance.now();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.controller.pointerDown(p.id, p.x, p.y, now()));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && this.controller.pointerMove(p.id, p.x, p.y, now()));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.controller.pointerUp(p.id, p.x, p.y, now()));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.controller.pointerUp(p.id, p.x, p.y, now()));
    this.input.on('gameout', () => this.controller.gestures.reset());

    this.scale.on('resize', (size: Phaser.Structs.Size) => this.cameras.resize(size.width, size.height));
    const qb = sim.qb()!;
    this.camX = (qb.pos.x + 8) * PX;
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 100) / 1000;
    this.controller.update(dt, performance.now());
    const sim = this.controller.sim;
    const screen = this.controller.currentScreen;
    // Redraw the play diagram for a new play, a new screen, or a play picked before the snap.
    if (sim !== this.lastSim || screen !== this.lastScreen || sim.setup.playCall.name !== this.lastPlay) {
      if (sim !== this.lastSim) this.pulledBy = null;
      this.lastSim = sim;
      this.lastScreen = screen;
      this.lastPlay = sim.setup.playCall.name;
      this.drawMarkers(sim, screen === 'presnap' || screen === 'menu');
    }
    for (const e of this.controller.consumeFx()) this.handleFx(e, sim);

    if (this.controller.matchLooks !== this.looks) this.applyLooks(this.controller.matchLooks, sim);
    sim.players.forEach((p, i) => {
      const v = this.views[i];
      if (!v) return;
      v.prefix = this.prefixes.get(`${p.team}|${p.look ?? ''}`) ?? this.prefixes.get(`${p.team}|`) ?? null;
      v.flagKey = this.flagKeys[p.team] ?? null;
      v.sync(p, sim);
    });
    this.syncBall(sim);
    this.syncRings(sim);
    this.drawAim();
    this.drawHandoffArrows(sim);
    this.updateCamera(sim, dt);
  }

  private drawMarkers(sim: Simulation, showRoutes: boolean): void {
    const W = sim.field.width * PY;
    const g = this.markGfx;
    g.clear();
    g.fillStyle(0x3a7bff, 0.9).fillRect(sim.setup.los * PX - 2, 0, 4, W);
    if (sim.setup.lineToGain !== sim.field.attackGoal(sim.setup.offense)) {
      g.fillStyle(0xffd23f, 0.9).fillRect(sim.setup.lineToGain * PX - 2, 0, 4, W);
    }
    const r = this.routeGfx;
    r.clear();
    if (!showRoutes) return;
    // Bold route lines: dark outline, bright line, arrowhead at the end. On a run play the
    // designed runner's line is blue so you can see who takes the handoff.
    const runner = sim.designedRunner();
    const q2 = sim.secondQb();
    for (const path of sim.routePreview()) {
      const from = (p: Player | null) => !!p && path[0].x === p.alignment.x && path[0].y === p.alignment.y;
      // Blue: who carries the ball on a run (designed runner, the QB on a QB run). Purple: the second QB's drop.
      const isRunner = from(runner);
      const isQb2 = from(q2);
      const pts = path.map((p) => ({ x: p.x * PX, y: p.y * PY }));
      const end = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
      const head = (size: number) => {
        const a = { x: end.x + Math.cos(ang) * size, y: end.y + Math.sin(ang) * size };
        const b = { x: end.x + Math.cos(ang + 2.4) * size, y: end.y + Math.sin(ang + 2.4) * size };
        const c = { x: end.x + Math.cos(ang - 2.4) * size, y: end.y + Math.sin(ang - 2.4) * size };
        r.fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
      };
      for (const [width, color, alpha] of [
        [9, isQb2 ? 0x24113a : isRunner ? 0x0b1a3a : 0x0b2a0b, 0.7],
        [5, isQb2 ? 0xc58bff : isRunner ? 0x4fb3ff : 0x7cff4f, 1],
      ] as const) {
        r.lineStyle(width, color, alpha);
        r.beginPath();
        r.moveTo(pts[0].x, pts[0].y);
        for (const pt of pts.slice(1)) r.lineTo(pt.x, pt.y);
        r.strokePath();
        r.fillStyle(color, alpha);
        head(width === 9 ? 16 : 12);
      }
    }
  }

  private handleFx(e: SimEvent, sim: Simulation): void {
    const at = (id: number) => sim.byId(id);
    switch (e.type) {
      case 'catch': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'CATCH!', '#ffffff');
        break;
      }
      case 'interception': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'PICKED!', '#ff4f6d');
        break;
      }
      case 'incomplete':
        this.popup(sim.ball.pos.x, sim.ball.pos.y, e.reason.toUpperCase(), '#dddddd');
        break;
      case 'flagPull': {
        this.pulledBy = e.defenderId;
        const p = at(e.carrierId);
        if (p) this.popup(p.pos.x, p.pos.y, 'FLAG!', '#ffd23f');
        break;
      }
      case 'flagMiss': {
        const p = at(e.defenderId);
        if (p) this.popup(p.pos.x, p.pos.y, 'MISS', '#9fe0ff', 10);
        break;
      }
      case 'dive': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'DIVE!', '#ffffff', 10);
        break;
      }
      case 'spin': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'SPIN!', '#9fe0ff', 10);
        break;
      }
      case 'handoff': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'HANDOFF!', '#ffffff', 10);
        break;
      }
      case 'illegalPass': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'ILLEGAL PASS', '#ff4f6d', 10);
        break;
      }
      case 'tuck': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'RUN!', '#4fb3ff', 10);
        break;
      }
      case 'throw': {
        const p = e.passerId !== undefined ? at(e.passerId) : null;
        if (p && e.forward === false) this.popup(p.pos.x, p.pos.y, 'BACK PASS', '#7cff4f', 9);
        break;
      }
      case 'handoffCancel': {
        const p = at(e.targetId);
        if (p) this.popup(p.pos.x, p.pos.y, 'NO HANDOFF', '#dddddd', 9);
        break;
      }
      case 'fumble': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'FUMBLE!', '#ff4f6d');
        break;
      }
      case 'touchdown': {
        const p = at(e.playerId);
        if (p) this.popup(p.pos.x, p.pos.y, 'TOUCHDOWN!', '#ffd23f', 16);
        break;
      }
      default:
        break;
    }
  }

  /** Play pop-ups (CATCH!, FLAG!, ...): drawn twice the base size so they stay readable when the camera zooms out on phones. */
  private popup(x: number, y: number, text: string, color: string, size = 12): void {
    const px = Math.round(size * POPUP_SCALE);
    const t = this.add
      .text(x * PX, y * PY - 32 * S - 12, text, { fontFamily: PIXEL_FONT, fontSize: `${px}px`, color, stroke: '#000000', strokeThickness: Math.max(6, Math.round(px / 3.5)) })
      .setOrigin(0.5, 1)
      .setDepth(31000);
    // Keep the camera from pushing it off screen at the field edges.
    const cam = this.cameras.main;
    const view = cam.worldView;
    if (view.width > 0) t.x = Math.min(Math.max(t.x, view.x + t.width / 2 + 4), view.right - t.width / 2 - 4);
    // Stay fully readable for a moment, then drift up and fade.
    this.tweens.add({ targets: t, y: t.y - 30, alpha: 0, delay: 650, duration: 900, ease: 'Quad.easeIn', onComplete: () => t.destroy() });
  }

  private syncBall(sim: Simulation): void {
    const b = sim.ball;
    const x = b.pos.x * PX;
    const y = b.pos.y * PY;
    this.ballShadow.setPosition(x, y).setVisible(b.state !== 'held' || b.pos.z > 1.2);
    this.ball.setPosition(x, (b.pos.y - b.pos.z) * PY);
    if (b.state === 'air') {
      this.ball.setDepth(29000).setFrame(Math.floor(b.elapsed * 14) % 2);
      this.ball.setRotation(Math.atan2(b.vel.y - b.vel.z, b.vel.x));
    } else {
      this.ball.setFrame(0).setRotation(0).setDepth(b.pos.y * PY + 1);
    }
    const flagHolder = this.pulledBy !== null ? sim.byId(this.pulledBy) : null;
    if (flagHolder && sim.phase === 'dead') {
      const carrierTeam = flagHolder.team === 'home' ? 'away' : 'home';
      this.heldFlag
        .setTexture(this.flagKeys[carrierTeam] ?? `flag_${carrierTeam}`)
        .setVisible(true)
        .setPosition(flagHolder.pos.x * PX + flagHolder.facing * 3 * S, flagHolder.pos.y * PY - 34 * S)
        .setDepth(flagHolder.pos.y * PY + 2);
    } else this.heldFlag.setVisible(false);
  }

  private syncRings(sim: Simulation): void {
    const c = sim.controlled() ?? (sim.phase === 'presnap' ? sim.qb() : null);
    this.controlRing.setVisible(!!c && sim.phase !== 'dead');
    if (c) {
      this.controlRing.setPosition(c.pos.x * PX, c.pos.y * PY);
      this.controlRing.setAlpha(0.6 + 0.4 * Math.sin(this.time.now / 120));
    }
    const b = sim.ball;
    this.targetRing.setVisible(b.state === 'air' && !!b.target);
    if (b.target) this.targetRing.setPosition(b.target.x * PX, b.target.y * PY);
  }

  private drawAim(): void {
    const g = this.aimGfx;
    g.clear();
    const prev = this.controller.aimPreview();
    this.aimLabel.setVisible(!!prev);
    if (!prev) return;
    // Pass rules at a glance: yellow = forward pass, green = backward pass, red = not allowed (and why).
    const col = !prev.legal ? 0xff4f6d : prev.forward ? 0xffd23f : 0x7cff4f;
    const text = !prev.legal ? (prev.reason ?? 'ILLEGAL').toUpperCase() : prev.forward ? '' : 'BACKWARD PASS';
    this.aimLabel
      .setText(text)
      .setColor(!prev.legal ? '#ff4f6d' : '#7cff4f')
      .setVisible(!!text)
      .setPosition(prev.target.x * PX, prev.target.y * PY - Math.max(10, prev.spread * PY) - 4);
    const view = this.cameras.main.worldView;
    const half = this.aimLabel.width / 2;
    if (view.width > 0) this.aimLabel.x = Math.min(Math.max(this.aimLabel.x, view.x + half + 4), view.right - half - 4);
    for (const pt of prev.points) {
      g.fillStyle(0x000000, 0.18).fillRect(pt.x * PX - 1, pt.y * PY - 1, 2, 2);
    }
    prev.points.forEach((pt, i) => {
      if (i % 2) return;
      const x = Math.round(pt.x * PX);
      const y = Math.round((pt.y - pt.z) * PY);
      g.fillStyle(0x000000, 0.55).fillRect(x - 2, y - 2, 5, 5);
      g.fillStyle(0xffffff, 1).fillRect(x - 1, y - 1, 3, 3);
    });
    // Landing circle: the ball comes down anywhere inside it. Its size is the QB's
    // accuracy (bigger for weak passers, long throws and under pressure).
    const t = prev.target;
    const w = Math.max(22, prev.spread * 2 * PX);
    const h = Math.max(10, prev.spread * 2 * PY);
    g.fillStyle(col, 0.18).fillEllipse(t.x * PX, t.y * PY, w, h);
    g.lineStyle(2, col, 1).strokeEllipse(t.x * PX, t.y * PY, w, h);
    g.fillStyle(col, 1).fillRect(t.x * PX - 2, t.y * PY - 2, 4, 4);
  }

  /** Arrow tip position (world px) above a handoff target. */
  private arrowAt(p: Player): { x: number; y: number } {
    return { x: p.pos.x * PX, y: p.pos.y * PY - ARROW_LIFT };
  }

  /**
   * Handoff arrows over every teammate the QB can hand off to (yellow, the aim
   * colour), in the play-diagram arrow style: dark outline, bright fill. The
   * chosen runner's arrow turns white with a HANDOFF label until he has the ball.
   */
  private drawHandoffArrows(sim: Simulation): void {
    const g = this.handoffGfx;
    g.clear();
    const chosen = sim.handoff ? sim.byId(sim.handoff.targetId) : null;
    const pitches = chosen ? [] : this.controller.pitchTargets();
    const targets = chosen ? [chosen] : this.controller.handoffTargets().map((id) => sim.byId(id)!).filter((p) => !pitches.some((t) => t.id === p.id));
    const bob = Math.sin(this.time.now / 140) * 3;
    const arrow = (p: Player, color: number) => {
      const { x, y } = this.arrowAt(p);
      const tip = y + bob;
      const tri = (w: number, h: number, dy: number) => g.fillTriangle(x - w, tip - h + dy, x + w, tip - h + dy, x, tip + dy);
      g.fillStyle(0x0b2a0b, 0.85);
      tri(13, 18, 3);
      g.fillRect(x - 6, tip - 30, 12, 15);
      g.fillStyle(color, 1);
      tri(9, 13, 0);
      g.fillRect(x - 3, tip - 26, 6, 13);
    };
    for (const p of targets) arrow(p, chosen ? 0xffffff : 0xffd23f);
    // Pass arrows (double QB, option pitch): green = backward pass, yellow = the forward pass, red = not allowed.
    this.passLabels.forEach((l, i) => {
      const t = pitches[i];
      const p = t ? sim.byId(t.id) : null;
      l.setVisible(!!p);
      if (!t || !p) return;
      arrow(p, !t.legal ? 0xff4f6d : t.forward ? 0xffd23f : 0x7cff4f);
      const { x, y } = this.arrowAt(p);
      l.setText(t.legal ? 'PASS' : 'NO').setColor(t.legal ? '#ffffff' : '#ff4f6d').setPosition(x, y - 30 + bob);
    });
    // The second QB is marked until he has thrown or run with the ball.
    const q2 = sim.secondQb();
    const markQ2 = !!q2 && sim.phase !== 'dead' && sim.carrier() !== q2 && !sim.passes.some((x) => x.passerId === q2.id) && sim.runnerId !== q2.id && !pitches.some((t) => t.id === q2.id);
    this.qb2Label.setVisible(markQ2);
    if (markQ2) {
      const { x, y } = this.arrowAt(q2!);
      this.qb2Label.setPosition(x, y + 6);
    }
    const designed = sim.designedRunner();
    const markRb = !!designed && sim.phase !== 'dead' && sim.runnerId !== designed.id && (sim.phase === 'presnap' || sim.autoHandoff === 'pending');
    this.rbLabel.setVisible(markRb);
    if (markRb) {
      const { x, y } = this.arrowAt(designed!);
      this.rbLabel.setPosition(x, y + 6);
    }
    const showRun = !chosen && !!designed && targets.includes(designed);
    this.runLabel.setVisible(showRun);
    if (showRun) {
      const { x, y } = this.arrowAt(designed!);
      this.runLabel.setPosition(x, y - 30 + bob);
    }
    this.handoffLabel.setVisible(!!chosen);
    if (chosen) {
      const { x, y } = this.arrowAt(chosen);
      this.handoffLabel.setPosition(x, y - 30 + bob);
    }
  }

  /** The handoff target whose arrow (or body) is under a tap, in screen px. */
  private pickHandoffTarget(sx: number, sy: number): number | null {
    const sim = this.controller.sim;
    const ids = sim.handoff ? [sim.handoff.targetId] : [...this.controller.pitchTargets().map((t) => t.id), ...this.controller.handoffTargets()];
    if (!ids.length) return null;
    const cam = this.cameras.main;
    const w = cam.getWorldPoint(sx, sy);
    let best: number | null = null;
    let bd = ARROW_TAP_PX / cam.zoom;
    for (const id of ids) {
      const p = sim.byId(id)!;
      const a = this.arrowAt(p);
      const body = { x: p.pos.x * PX, y: p.pos.y * PY - 16 * S };
      const d = Math.min(Math.hypot(w.x - a.x, w.y - (a.y - 12)), Math.hypot(w.x - body.x, w.y - body.y));
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  /**
   * The camera always shows the whole field width (sideline to sideline) and
   * only pans left / right, following the action.
   */
  /**
   * Switches to a match's kits, player looks and stadium (or back to the plain
   * exhibition look). Player looks load in the background; until a sheet is
   * ready the player is drawn as the stand-in figure in the same kit.
   */
  private applyLooks(looks: MatchLooks | null, sim: Simulation): void {
    this.looks = looks;
    this.prefixes.clear();
    this.flagKeys = {};
    const redraw = (logoKey: string | null) => {
      for (const o of this.fieldObjs) o.destroy();
      this.fieldObjs = drawField(this, sim.field, looks ? { team: looks.venue, home: looks.home.team, away: looks.away.team, logoKey } : null);
    };
    redraw(null);
    if (!looks) return;
    for (const side of ['home', 'away'] as const) {
      const { kit } = looks[side];
      const other = looks[side === 'home' ? 'away' : 'home'].kit;
      this.prefixes.set(`${side}|`, kitFigureTextures(this, kit, side, other.colors.flag));
      this.flagKeys[side] = kitFlagTexture(this, kit);
      const lib = looks.lib;
      if (!lib) continue;
      const ids = new Set(sim.players.filter((p) => p.team === side && p.look).map((p) => p.look!));
      if (side === 'home') for (const id of looks.extraHome ?? []) ids.add(id);
      for (const id of ids)
        void lookTextures(this, lib, id, kit).then((prefix) => {
          if (prefix && this.looks === looks) this.prefixes.set(`${side}|${id}`, prefix);
        });
    }
    void logoTexture(this, looks.venue).then((key) => {
      if (key && this.looks === looks) redraw(key);
    });
  }

  private updateCamera(sim: Simulation, dt: number): void {
    const cam = this.cameras.main;
    const cfg = TUNING.camera;
    const W = sim.field.width;
    const visibleYards = W + cfg.marginTop + cfg.marginBottom;
    const zoom = this.scale.height / (visibleYards * PY);
    if (Math.abs(cam.zoom - zoom) > 0.001) cam.setZoom(zoom);
    const d = sim.field.dir(sim.setup.offense);
    const b = sim.ball;
    const focus = sim.carrier() ?? sim.controlled() ?? sim.qb()!;
    let tx: number;
    if (b.state === 'air' || b.state === 'loose') {
      tx = b.pos.x;
    } else if (sim.phase === 'presnap') {
      tx = sim.setup.los + d * 6;
    } else {
      const ahead = focus.team === sim.setup.offense ? d : -d;
      const look = focus.role === 'QB' && sim.isQbPhase() ? cfg.lookahead + 4 : cfg.lookahead;
      tx = focus.pos.x + ahead * look;
    }
    const k = 1 - Math.exp(-cfg.smoothing * dt);
    this.camX += (tx * PX - this.camX) * k;
    const halfW = cam.width / (2 * zoom);
    const lo = -4 * PX + halfW;
    const hi = (sim.field.length + 4) * PX - halfW;
    const cx = lo > hi ? (sim.field.length * PX) / 2 : Phaser.Math.Clamp(this.camX, lo, hi);
    const cy = ((W + cfg.marginBottom - cfg.marginTop) / 2) * PY;
    cam.centerOn(cx, cy);
  }
}
