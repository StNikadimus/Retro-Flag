import { ATTRIBUTE_EFFECTS, attrFactor, attrValue } from '../config/attributes';
import type { RulesConfig } from '../config/rules';
import { TUNING } from '../config/tuning';
import { runAiCarrier, runAiQb, runEscort, runOffenseInFlight, runRoute } from '../ai/offenseAI';
import { runCoverage, runDefenseInFlight, runPursuit } from '../ai/defenseAI';
import { seek } from '../ai/steering';
import { planThrow, sampleTrajectory, stepBall } from './ballPhysics';
import { Field } from './field';
import { add, approach, approachVec, clamp, clampLen, dist, len, lerp, norm, scale, sub, vec, type Vec2, type Vec3 } from './math';
import {
  DEFENSE_CALLS,
  OFFENSE_FORMATION,
  buildRoute,
  insideSignFor,
  otherTeam,
} from './playbook';
import { Rng } from './rng';
import { AWAY_DEFENSE, HOME_OFFENSE, type RosterEntry } from './teams';
import type {
  Attributes,
  DefenseCallName,
  Ball,
  DefenseRole,
  Handoff,
  OffenseRole,
  PlayCall,
  PlayResult,
  PlaySetup,
  Player,
  Role,
  SimEvent,
  TeamSide,
} from './types';

/** Lineups for one play. Missing lineups use the built-in teams (teams.ts). */
export interface SimRosters {
  offense?: RosterEntry<OffenseRole>[];
  defense?: RosterEntry<DefenseRole>[];
}

/** Scales by an optional 0..1 attribute: `lo` at 0, `hi` at 1, exactly 1 when the attribute is missing. */
const E = ATTRIBUTE_EFFECTS;

export type PlayPhase = 'presnap' | 'live' | 'dead';

/** The team the user controls. The user always plays offense in live plays. */
export const USER_TEAM: TeamSide = 'home';

/**
 * One play of football: ten players, the ball and the rules that end the play.
 * Pure TypeScript with no rendering, so it runs headless in tests.
 */
export class Simulation {
  readonly t = TUNING;
  readonly field: Field;
  readonly rng: Rng;
  readonly setup: PlaySetup;
  players: Player[] = [];
  ball: Ball;
  phase: PlayPhase = 'presnap';
  /** Seconds since the snap. */
  time = 0;
  /** Seconds since the whistle. */
  deadTime = 0;
  result: PlayResult | null = null;
  controlledId: number | null = null;
  passThrown = false;
  intercepted = false;
  /** Receiver the AI thinks the pass is meant for. */
  intendedId: number | null = null;
  /** Shared dipping energy, 0..1. */
  energy: number;
  /** True while the user holds the screen to dip. */
  dipHeld = false;
  /** Where the QB is currently aiming (the defense reads his eyes). */
  aimTarget: Vec2 | null = null;
  /** A handoff in progress (the QB still has the ball), or null. */
  handoff: Handoff | null = null;
  /** The runner who took a handoff this play (a run play), or null. */
  runnerId: number | null = null;
  private regenDelay = 0;
  private dived = new Set<number>();
  private events: SimEvent[] = [];
  private rosters: SimRosters;

  constructor(
    readonly rules: RulesConfig,
    setup: PlaySetup,
    energy = 1,
    rosters: SimRosters = {},
  ) {
    this.rosters = rosters;
    this.setup = { ...setup };
    this.field = new Field(rules);
    this.rng = new Rng(setup.seed);
    this.energy = energy;
    this.ball = {
      state: 'held',
      holderId: null,
      pos: { x: setup.los, y: 15, z: 0.8 },
      vel: { x: 0, y: 0, z: 0 },
      target: null,
      flightTime: 0,
      elapsed: 0,
      throwerId: null,
      attempted: new Set(),
    };
    this.build();
  }

  // ---------------------------------------------------------------- setup

  private build(): void {
    const off = this.setup.offense;
    const def = otherTeam(off);
    const d = this.field.dir(off);
    const L = this.setup.los;
    let id = 0;
    const make = <R extends Role>(team: TeamSide, e: RosterEntry<R>, alignment: Vec2, spawnBack: number): Player => {
      const dirT = this.field.dir(team);
      const pos = vec(alignment.x - dirT * spawnBack, alignment.y + this.rng.range(-1.2, 1.2));
      return {
        id: id++,
        team,
        role: e.role,
        number: e.number,
        name: e.name,
        look: e.look,
        pos,
        vel: vec(),
        facing: dirT,
        attrs: { ...e.attrs },
        hasFlags: true,
        action: 'none',
        actionTimer: 0,
        spinTimer: 0,
        spinCooldown: 0,
        dipping: false,
        stumbleTimer: 0,
        pullCooldown: 0,
        diveTimer: 0,
        diveVel: vec(),
        lateralTarget: alignment.y,
        alignment,
        route: null,
        assignment: null,
        lagPos: { ...alignment },
        breakOnBall: false,
        reactTimer: 0,
      };
    };

    for (const e of this.rosters.offense ?? HOME_OFFENSE) {
      const [back, y] = OFFENSE_FORMATION[e.role];
      this.players.push(make(off, e, vec(L - d * back, y), this.rng.range(1.5, 3)));
    }
    const call = DEFENSE_CALLS[this.setup.defenseCall];
    for (const e of this.matchCoverage(this.rosters.defense ?? AWAY_DEFENSE, this.rosters.offense ?? HOME_OFFENSE, call)) {
      const a = call.players.find((p) => p.role === e.role)!;
      const x = clamp(L + d * a.spot[0], 0.5, this.field.length - 0.5);
      // Defenders spawn on the side of the field they defend and walk into position.
      this.players.push(make(def, e, vec(x, a.spot[1]), -this.rng.range(1.5, 3)));
    }
    for (const p of this.players) {
      if (p.team !== def) continue;
      const a = call.players.find((c) => c.role === p.role)!;
      if (a.rush) p.assignment = { kind: 'rush' };
      else if (a.man) {
        const target = this.players.find((o) => o.team === off && o.role === a.man)!;
        p.assignment = { kind: 'man', targetId: target.id };
      } else if (a.zone) {
        const [depth, y, halfWidth, deep] = a.zone;
        p.assignment = {
          kind: 'zone',
          anchor: vec(clamp(L + d * depth, 0.8, this.field.length - 0.8), y),
          halfWidth,
          deep,
        };
      }
    }
    const center = this.roleOf(off, 'C')!;
    this.ball.holderId = center.id;
  }

  /**
   * Man coverage uses the defenders' strengths: the best cover men (speed and
   * awareness) take the most dangerous receivers (speed and hands). Only for
   * rated rosters (career); the built-in teams line up exactly as before.
   */
  private matchCoverage(defense: RosterEntry<DefenseRole>[], offense: RosterEntry<OffenseRole>[], call: (typeof DEFENSE_CALLS)[DefenseCallName]): RosterEntry<DefenseRole>[] {
    if (defense.some((e) => e.attrs.agility === undefined)) return defense;
    const manRoles = call.players.filter((p) => p.man).map((p) => ({ role: p.role, target: offense.find((o) => o.role === p.man) }));
    if (manRoles.length < 2 || manRoles.some((m) => !m.target)) return defense;
    const threat = (a: Attributes) => a.speed / 8 + a.catching * 0.5;
    const cover = (a: Attributes) => a.speed / 8 + a.awareness * 0.5;
    const roles = [...manRoles].sort((x, y) => threat(y.target!.attrs) - threat(x.target!.attrs)).map((m) => m.role);
    const men = defense.filter((e) => manRoles.some((m) => m.role === e.role)).sort((x, y) => cover(y.attrs) - cover(x.attrs));
    const moved = new Map(men.map((e, i) => [e, roles[i]]));
    return defense.map((e) => (moved.has(e) ? { ...e, role: moved.get(e)! } : e));
  }

  // ---------------------------------------------------------------- queries

  byId(id: number | null): Player | null {
    if (id === null) return null;
    return this.players[id] ?? null;
  }
  roleOf(team: TeamSide, role: Role): Player | null {
    return this.players.find((p) => p.team === team && p.role === role) ?? null;
  }
  qb(): Player | null {
    return this.roleOf(this.setup.offense, 'QB');
  }
  carrier(): Player | null {
    return this.ball.state === 'held' ? this.byId(this.ball.holderId) : null;
  }
  controlled(): Player | null {
    return this.byId(this.controlledId);
  }
  teammatesOf(p: Player): Player[] {
    return this.players.filter((o) => o.team === p.team);
  }
  opponentsOf(p: Player): Player[] {
    return this.players.filter((o) => o.team !== p.team);
  }
  nearestOpponent(p: Player): Player | null {
    let best: Player | null = null;
    let bd = Infinity;
    for (const o of this.players) {
      if (o.team === p.team) continue;
      const d = dist(o.pos, p.pos);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }
  eligibleReceivers(): Player[] {
    return this.players.filter((p) => p.team === this.setup.offense && p.role !== 'QB');
  }
  /** True when the QB still holds the ball before the pass (sack territory). */
  isQbPhase(): boolean {
    const c = this.carrier();
    return this.ball.state === 'snap' || (!!c && c.role === 'QB' && c.team === this.setup.offense && !this.passThrown);
  }
  /** All players are at their pre-snap alignment. */
  isSet(): boolean {
    return this.players.every((p) => dist(p.pos, p.alignment) < 0.4);
  }
  isUserControllable(p: Player): boolean {
    if (p.id !== this.controlledId || this.phase !== 'live') return false;
    if (this.ball.state === 'held') return this.ball.holderId === p.id;
    return this.ball.state === 'snap' && p.role === 'QB';
  }
  canThrow(): boolean {
    const qb = this.qb();
    return !!qb && this.controlledId === qb.id && this.qbMayRelease();
  }

  /** The QB has the ball behind the line and is not in the middle of a handoff. */
  private qbMayRelease(): boolean {
    const qb = this.qb();
    if (!qb || this.phase !== 'live' || this.passThrown || this.handoff) return false;
    if (this.ball.state !== 'held' || this.ball.holderId !== qb.id) return false;
    const d = this.field.dir(qb.team);
    return this.rules.qbMayCrossLos || (qb.pos.x - this.setup.los) * d < 0;
  }

  /** Route lines for the pre-snap play diagram. */
  routePreview(): Vec2[][] {
    const off = this.setup.offense;
    const d = this.field.dir(off);
    return this.players
      .filter((p) => p.team === off && p.role !== 'QB')
      .map((p) => {
        const role = p.role as Exclude<OffenseRole, 'QB'>;
        const r = buildRoute(
          this.setup.playCall.routes[role],
          p.alignment,
          d,
          insideSignFor(p.alignment.y, this.field, this.setup.playCall.centerBreak),
          this.field,
        );
        const path = [p.alignment, ...r.waypoints];
        // The designed runner's line continues upfield: where he runs after the handoff.
        if (this.setup.playCall.run === role) {
          const last = path[path.length - 1];
          path.push(vec(clamp(last.x + d * 7, 1, this.field.length - 1), last.y));
        }
        return path;
      });
  }

  /** The designed ball carrier of a run play, or null on a pass play. */
  designedRunner(): Player | null {
    const role = this.setup.playCall.run;
    return role ? (this.roleOf(this.setup.offense, role) ?? null) : null;
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------------------------------------------------------------- user commands

  setPlayCall(call: PlayCall): void {
    if (this.phase === 'presnap') this.setup.playCall = call;
  }

  snap(): boolean {
    if (this.phase !== 'presnap') return false;
    const off = this.setup.offense;
    const d = this.field.dir(off);
    for (const p of this.players) {
      p.pos = { ...p.alignment };
      p.vel = vec();
      p.lagPos = { ...p.pos };
      if (p.team === off && p.role !== 'QB') {
        const role = p.role as Exclude<OffenseRole, 'QB'>;
        p.route = buildRoute(
          this.setup.playCall.routes[role],
          p.alignment,
          d,
          insideSignFor(p.alignment.y, this.field, this.setup.playCall.centerBreak),
          this.field,
        );
      }
    }
    const qb = this.qb()!;
    const center = this.roleOf(off, 'C')!;
    center.action = 'snap';
    center.actionTimer = this.t.pass.snapTime;
    qb.lateralTarget = qb.pos.y;
    this.ball.state = 'snap';
    this.ball.elapsed = 0;
    this.ball.holderId = null;
    this.phase = 'live';
    this.time = 0;
    if (off === USER_TEAM) this.controlledId = qb.id;
    this.events.push({ type: 'snap' });
    return true;
  }

  /** Swipe up/down: move the controlled player toward that side of the field. */
  nudgeLateral(yards: number): void {
    const p = this.controlled();
    if (!p || !this.isUserControllable(p) || this.handoff) return;
    const base = Math.abs(p.lateralTarget - p.pos.y) > 10 ? p.pos.y : p.lateralTarget;
    this.setLateralTarget(base + yards);
  }

  setLateralTarget(y: number): void {
    const p = this.controlled();
    if (!p || !this.isUserControllable(p) || this.handoff) return;
    const W = this.field.width;
    p.lateralTarget = this.isQbPhase() ? clamp(y, 1, W - 1) : clamp(y, -1.5, W + 1.5);
  }

  /** Forward swipe: spin move. */
  requestSpin(): boolean {
    const p = this.controlled();
    if (!p || !this.isUserControllable(p) || this.handoff || p.spinCooldown > 0 || p.spinTimer > 0) return false;
    p.spinTimer = this.t.spin.duration;
    p.spinCooldown = this.t.spin.cooldown * attrFactor(p.attrs.agility, E.spinCooldown);
    p.action = 'spin';
    p.actionTimer = this.t.spin.duration;
    const opp = this.nearestOpponent(p);
    const away = opp ? Math.sign(p.pos.y - opp.pos.y) || 1 : 1;
    this.setLateralTarget(p.lateralTarget + away * this.t.spin.jinkYards * attrFactor(p.attrs.agility, E.spinJink));
    this.events.push({ type: 'spin', playerId: p.id });
    return true;
  }

  /** Clamps an aim point to the QB's maximum throwing distance. */
  clampAim(target: Vec2): Vec2 {
    const qb = this.qb();
    if (!qb) return target;
    const off = sub(target, qb.pos);
    return add(qb.pos, clampLen(off, this.t.pass.maxDistance * attrFactor(qb.attrs.throwPower, E.throwDistance)));
  }

  releasePoint(): Vec3 {
    const qb = this.qb()!;
    return { x: qb.pos.x + qb.facing * 0.3, y: qb.pos.y, z: this.t.pass.releaseHeight };
  }

  /** Predicted ball path for the aim preview (same physics as the real throw). */
  previewThrow(target: Vec2): { target: Vec2; points: Vec3[]; spread: number } | null {
    if (!this.canThrow()) return null;
    const tgt = this.clampAim(target);
    const from = this.releasePoint();
    const qb = this.qb()!;
    return { target: tgt, points: sampleTrajectory(from, planThrow(from, tgt, this.throwSpeed()), 1 / this.t.stepHz, 3), spread: this.throwSpread(qb, dist(qb.pos, tgt)) };
  }

  throwTo(target: Vec2): boolean {
    if (!this.canThrow()) return false;
    return this.release(target);
  }

  /** The AI quarterback's throw (offense not controlled by the user). */
  aiThrowTo(target: Vec2): boolean {
    const qb = this.qb();
    if (!qb || this.controlledId === qb.id || !this.qbMayRelease()) return false;
    return this.release(target);
  }

  private release(target: Vec2): boolean {
    const qb = this.qb()!;
    let tgt = this.clampAim(target);
    // The ball lands anywhere inside the accuracy circle (uniform over its area).
    const spread = this.throwSpread(qb, dist(qb.pos, tgt));
    if (spread > 0) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = spread * Math.sqrt(this.rng.next());
      tgt = this.clampAim({ x: tgt.x + Math.cos(a) * r, y: tgt.y + Math.sin(a) * r });
    }
    const from = this.releasePoint();
    const plan = planThrow(from, tgt, this.throwSpeed());
    const b = this.ball;
    b.state = 'air';
    b.holderId = null;
    b.pos = { ...from };
    b.vel = { ...plan.vel };
    b.target = plan.target;
    b.flightTime = plan.flightTime;
    b.elapsed = 0;
    b.throwerId = qb.id;
    b.attempted = new Set([qb.id]);
    this.dived.clear();
    this.passThrown = true;
    this.aimTarget = null;
    qb.action = 'throw';
    qb.actionTimer = 0.3;
    qb.dipping = false;
    this.decideReactions(plan.target, plan.flightTime);
    this.events.push({ type: 'throw', target: plan.target, flightTime: plan.flightTime });
    return true;
  }

  /** Ball speed factor from the QB's throw power. */
  throwSpeed(): number {
    return attrFactor(this.qb()?.attrs.throwPower, E.throwSpeed);
  }

  /**
   * Radius (yards) of the circle a throw of `distance` lands in around the aim point:
   * accuracy, plus pressure from the nearest defender (less for a poised, aware QB),
   * plus fatigue. Built-in players without accuracy throw exactly as before.
   */
  throwSpread(qb: Player, distance: number): number {
    if (qb.attrs.throwAccuracy === undefined) return 0;
    const base = attrFactor(qb.attrs.throwAccuracy, E.throwScatterBase);
    let perYard = attrFactor(qb.attrs.throwAccuracy, E.throwScatter);
    const opp = this.nearestOpponent(qb);
    if (opp) {
      const pressure = clamp(1 - dist(opp.pos, qb.pos) / E.pressureRadius, 0, 1);
      perYard += pressure * E.pressureScatter * (1 - attrValue(qb.attrs.awareness, E.pressurePoise, 0));
    }
    perYard += (qb.attrs.fatigue ?? 0) * E.fatigue.maxScatter;
    return base + perYard * distance;
  }

  // ---------------------------------------------------------------- handoffs

  /**
   * True when the QB may hand off now: live play, he holds the ball, no pass or
   * handoff yet, and the line of scrimmage is not in a no-run zone (official
   * flag rule: no running plays within 5 yards of midfield or the goal line).
   */
  handoffAllowed(): boolean {
    const qb = this.qb();
    if (!qb || this.phase !== 'live' || this.passThrown || this.handoff || this.runnerId !== null) return false;
    if (this.ball.state !== 'held' || this.ball.holderId !== qb.id) return false;
    return !this.inNoRunZone();
  }

  /** The line of scrimmage is inside one of the offense's no-run zones. */
  inNoRunZone(): boolean {
    const L = this.setup.los;
    const d = this.field.dir(this.setup.offense);
    // A zone covers the yards just before the line it protects (not the line itself).
    return this.field.noRunZones(this.setup.offense).some(([a, b]) => (d > 0 ? L >= a && L < b : L > a && L <= b));
  }

  /** A teammate the QB can hand the ball to right now (near enough, not too far downfield, on his feet). */
  canTakeHandoff(p: Player): boolean {
    const qb = this.qb();
    if (!qb || p.team !== qb.team || p === qb || p.diveTimer > 0 || p.stumbleTimer > 0) return false;
    const h = this.t.handoff;
    const d = this.field.dir(qb.team);
    const inField = p.pos.y > 0.5 && p.pos.y < this.field.width - 0.5;
    return inField && dist(p.pos, qb.pos) <= h.maxRange && (p.pos.x - this.setup.los) * d <= h.maxPastLos;
  }

  /** Teammates the QB can hand off to now (empty when a handoff is not allowed). */
  handoffTargets(): Player[] {
    if (!this.handoffAllowed()) return [];
    return this.players.filter((p) => this.canTakeHandoff(p));
  }

  /**
   * Starts a handoff to a teammate. The user's QB only when the user controls
   * him; the AI's QB with `byAi`. The QB keeps the ball until the exchange ends.
   */
  requestHandoff(targetId: number, byAi = false): boolean {
    const qb = this.qb();
    const r = this.byId(targetId);
    if (!qb || !r || !this.handoffAllowed() || !this.canTakeHandoff(r)) return false;
    if (byAi ? this.controlledId === qb.id : this.controlledId !== qb.id) return false;
    // He takes it on his side of the QB, unless that would put the exchange out of bounds.
    let side: 1 | -1 = r.pos.y >= qb.pos.y ? 1 : -1;
    const meetY = qb.pos.y + side * this.t.handoff.meetSide;
    if (meetY < 0.8 || meetY > this.field.width - 0.8) side = side > 0 ? -1 : 1;
    this.handoff = {
      targetId,
      phase: 'approach',
      t: 0,
      exchangeTime: this.t.handoff.exchangeTime * attrFactor(qb.attrs.awareness, E.handoffTiming),
      side,
      byAi,
    };
    qb.dipping = false;
    this.aimTarget = null;
    this.events.push({ type: 'handoffStart', qbId: qb.id, targetId });
    return true;
  }

  /** Calls off a handoff before the exchange starts (the QB keeps the ball). */
  cancelHandoff(reason = 'Cancelled'): boolean {
    const h = this.handoff;
    if (!h || h.phase !== 'approach') return false;
    this.handoff = null;
    const r = this.byId(h.targetId);
    if (r?.route) {
      // He settles in space instead of running his old route back downfield.
      r.route.index = r.route.waypoints.length;
      r.route.after = 'sit';
    }
    this.events.push({ type: 'handoffCancel', targetId: h.targetId, reason });
    return true;
  }

  /** Where the runner takes the ball: beside the QB, a step ahead of him. */
  handoffMeetPoint(): Vec2 | null {
    const h = this.handoff;
    const qb = this.qb();
    if (!h || !qb) return null;
    const d = this.field.dir(qb.team);
    return vec(qb.pos.x + d * this.t.handoff.meetAhead, qb.pos.y + h.side * this.t.handoff.meetSide);
  }

  private updateHandoff(dt: number): void {
    const h = this.handoff;
    const qb = this.qb();
    const r = h ? this.byId(h.targetId) : null;
    if (!h || !qb || !r) return;
    if (this.ball.holderId !== qb.id || this.ball.state !== 'held') {
      this.handoff = null;
      return;
    }
    h.t += dt;
    if (h.phase === 'approach') {
      if (r.diveTimer > 0 || r.stumbleTimer > 0) {
        this.cancelHandoff('Runner went down');
        return;
      }
      if (h.t > this.t.handoff.approachTimeout) {
        this.cancelHandoff('Too slow to the QB');
        return;
      }
      const meet = this.handoffMeetPoint()!;
      if (dist(r.pos, meet) <= this.t.handoff.exchangeRange) {
        h.phase = 'exchange';
        h.t = 0;
        qb.action = 'handoff';
        qb.actionTimer = h.exchangeTime + 0.1;
        r.action = 'handoff';
        r.actionTimer = h.exchangeTime + 0.3;
      }
      return;
    }
    if (h.t >= h.exchangeTime) this.finishHandoff(qb, r);
  }

  /** The ball reaches the runner's hands: he becomes the carrier (or it is fumbled). */
  private finishHandoff(qb: Player, r: Player): void {
    const h = this.t.handoff;
    this.handoff = null;
    const opp = this.nearestOpponent(qb);
    const pressure = opp ? clamp(1 - dist(opp.pos, qb.pos) / E.pressureRadius, 0, 1) : 0;
    const chance =
      (h.fumbleBase + h.fumblePressure * pressure * (1 - attrValue(qb.attrs.awareness, E.handoffPoise, 0))) *
      attrFactor(r.attrs.catching, E.handoffSecurity);
    if (this.rng.chance(chance)) {
      // Flag football: a fumble is dead where the ball hits the ground; the offense keeps it.
      const b = this.ball;
      b.state = 'loose';
      b.holderId = null;
      b.vel = { x: 0, y: 0, z: 0 };
      this.events.push({ type: 'fumble', playerId: r.id });
      this.endPlay({ kind: 'fumble', team: this.setup.offense, spotX: clamp(b.pos.x, 0, this.field.length), completed: false, intercepted: false, reason: 'Fumbled handoff', carrierName: r.name });
      return;
    }
    this.ball.holderId = r.id;
    this.runnerId = r.id;
    r.lateralTarget = r.pos.y;
    // Defenders need a moment (awareness) to read the run before they chase.
    for (const o of this.opponentsOf(r)) o.reactTimer = attrValue(o.attrs.awareness, E.runRead, 0.25);
    this.events.push({ type: 'handoff', qbId: qb.id, playerId: r.id });
    if (r.team === USER_TEAM) {
      this.controlledId = r.id;
      this.events.push({ type: 'controlTransfer', playerId: r.id });
    }
  }

  /** The QB and runner during a handoff: their movement is scripted so inputs cannot break the exchange. */
  private moveForHandoff(p: Player, dt: number): void {
    const h = this.handoff!;
    const qb = this.qb()!;
    const hs = this.t.handoff;
    p.dipping = false;
    const meet = this.handoffMeetPoint()!;
    const d = this.field.dir(p.team);
    if (p === qb) {
      // The QB stays put (he cannot cross the line) and steps toward the runner's side.
      const runner = this.byId(h.targetId)!;
      const wantY = h.phase === 'approach' ? clamp(qb.pos.y + (runner.pos.y - qb.pos.y) * 0.25, 1, this.field.width - 1) : qb.pos.y;
      const desired = vec(0, clamp((wantY - qb.pos.y) * 3, -hs.qbStepSpeed, hs.qbStepSpeed));
      this.drive(p, desired, hs.qbStepSpeed, dt);
      return;
    }
    if (h.phase === 'approach') {
      // Come back to the QB; awareness gives a sharper, faster approach, agility (drive) a quicker turn.
      const speed = p.attrs.speed * attrFactor(p.attrs.awareness, E.handoffApproach);
      this.drive(p, seek(p.pos, meet, speed, 2.5), speed, dt);
      return;
    }
    // Exchange: stay next to the QB, already leaning upfield.
    const hold = vec(meet.x + d * 0.3, meet.y);
    this.drive(p, seek(p.pos, hold, hs.exchangeRunSpeed, 1), hs.exchangeRunSpeed, dt);
  }

  private decideReactions(target: Vec2, flight: number): void {
    let best: Player | null = null;
    let bestEta = Infinity;
    for (const p of this.players) {
      if (p.team === this.setup.offense) {
        if (p.role === 'QB') continue;
        const eta = dist(p.pos, target) / p.attrs.speed;
        if (eta < bestEta) {
          bestEta = eta;
          best = p;
        }
      } else {
        p.reactTimer = attrValue(p.attrs.awareness, E.throwReaction, 0.25);
        const eta = dist(p.pos, target) / p.attrs.speed + p.reactTimer;
        p.breakOnBall = eta <= flight + 0.1;
      }
    }
    this.intendedId = best && bestEta <= flight + 0.9 ? best.id : null;
  }

  // ---------------------------------------------------------------- simulation step

  step(dt: number): void {
    if (this.phase === 'presnap') {
      this.updatePresnap(dt);
      return;
    }
    if (this.phase === 'dead') {
      this.deadTime += dt;
      this.updateDead(dt);
      return;
    }
    this.time += dt;
    this.updateTimers(dt);
    if (this.ball.state === 'air') this.considerDives();
    this.updateHandoff(dt);
    const qbId = this.qb()?.id;
    for (const p of this.players) {
      if (p.diveTimer > 0) this.updateDive(p, dt);
      else if (this.handoff && (p.id === this.handoff.targetId || p.id === qbId)) this.moveForHandoff(p, dt);
      else if (this.isUserControllable(p)) this.controlUser(p, dt);
      else this.runAI(p, dt);
    }
    this.updateEnergy(dt);
    this.integrate(dt);
    this.updateBall(dt);
    if (this.phase === 'live') this.checkFlagPulls();
    if (this.phase === 'live') this.checkBoundaries();
    if (this.phase === 'live') this.checkClocks();
  }

  /** Steering helper used by every AI: accelerate toward a desired velocity. */
  drive(p: Player, desired: Vec2, maxSpeed: number, dt: number): void {
    let ms = maxSpeed;
    if (p.stumbleTimer > 0) ms *= this.t.flag.stumbleSpeedFactor;
    const want = clampLen(desired, ms);
    const step = p.attrs.accel * dt;
    const grip = attrFactor(p.attrs.agility, E.turnGrip);
    const sp = len(p.vel);
    if (grip === 1 || sp < 1) {
      p.vel = approachVec(p.vel, want, step);
      return;
    }
    // Agility: the part of the change across the running direction uses only `grip` of the
    // acceleration, so less agile players carry more momentum through cuts and turns.
    const dir = { x: p.vel.x / sp, y: p.vel.y / sp };
    const dv = sub(want, p.vel);
    const along = dv.x * dir.x + dv.y * dir.y;
    const across = { x: dv.x - along * dir.x, y: dv.y - along * dir.y };
    const acrossLen = len(across);
    const total = Math.hypot(along, acrossLen * (1 / grip));
    const k = total <= step ? 1 : step / total;
    p.vel = { x: p.vel.x + (along * dir.x + across.x) * k, y: p.vel.y + (along * dir.y + across.y) * k };
  }

  private updateTimers(dt: number): void {
    for (const p of this.players) {
      p.spinTimer = Math.max(0, p.spinTimer - dt);
      p.spinCooldown = Math.max(0, p.spinCooldown - dt);
      p.stumbleTimer = Math.max(0, p.stumbleTimer - dt);
      p.pullCooldown = Math.max(0, p.pullCooldown - dt);
      p.reactTimer = Math.max(0, p.reactTimer - dt);
      if (p.diveTimer > 0) {
        p.diveTimer = Math.max(0, p.diveTimer - dt);
        if (p.diveTimer === 0 && p.action === 'dive') p.action = 'none';
      }
      if (p.actionTimer > 0) {
        p.actionTimer -= dt;
        if (p.actionTimer <= 0 && p.action !== 'celebrate') p.action = 'none';
      }
    }
  }

  private controlUser(p: Player, dt: number): void {
    const t = this.t;
    const d = this.field.dir(p.team);
    const qbPre = this.isQbPhase() && p.role === 'QB';
    p.dipping = this.dipHeld && (p.dipping ? this.energy > 0 : this.energy >= t.dip.minToStart);

    // Automatic forward running.
    let fwd = qbPre ? t.player.qbPocketSpeed : p.attrs.speed * t.player.carrierSpeedFactor;
    if (p.action === 'catch') fwd *= t.player.catchSlowdown;
    if (qbPre && !this.rules.qbMayCrossLos) {
      const maxX = this.setup.los - d * t.player.qbStopBeforeLos;
      fwd *= clamp(((maxX - p.pos.x) * d) / 2.5, 0, 1);
    }
    if (p.spinTimer > 0) fwd *= t.spin.speedBoost;
    if (p.dipping) fwd *= t.dip.speedFactor;

    // Lateral steering toward the swipe target.
    const latMax = (qbPre ? t.player.qbLateralSpeed : t.player.carrierLateralSpeed) * attrFactor(p.attrs.agility, E.lateralSpeed);
    const desiredVy = clamp((p.lateralTarget - p.pos.y) * 5, -latMax, latMax);
    p.vel.y = approach(p.vel.y, desiredVy, t.player.lateralAccel * dt);
    const fwdComp = qbPre ? fwd : Math.sqrt(Math.max(0, fwd * fwd - 0.5 * p.vel.y * p.vel.y));
    p.vel.x = approach(p.vel.x, d * fwdComp, p.attrs.accel * dt);
  }

  private updateEnergy(dt: number): void {
    const c = this.controlled();
    const dip = this.t.dip;
    if (c && c.dipping && this.isUserControllable(c)) {
      this.energy -= dip.drainPerSec * attrFactor(c.attrs.stamina, E.dipDrain) * dt;
      if (this.energy <= 0) {
        this.energy = 0;
        c.dipping = false;
      }
      this.regenDelay = dip.regenDelay;
    } else if (this.regenDelay > 0) {
      this.regenDelay -= dt;
    } else {
      this.energy = Math.min(dip.maxEnergy, this.energy + dip.regenPerSec * dt);
    }
  }

  private runAI(p: Player, dt: number): void {
    p.dipping = false;
    const off = this.setup.offense;
    const ball = this.ball;
    if (ball.state === 'air') {
      if (p.team === off) runOffenseInFlight(this, p, dt);
      else runDefenseInFlight(this, p, dt);
      return;
    }
    if (ball.state === 'loose') {
      this.drive(p, vec(), p.attrs.speed, dt);
      return;
    }
    if (this.isQbPhase()) {
      if (p.team === off) {
        if (p.role === 'QB') runAiQb(this, p, dt);
        else runRoute(this, p, dt);
      } else runCoverage(this, p, dt);
      return;
    }
    const carrier = this.carrier();
    if (!carrier) {
      this.drive(p, vec(), p.attrs.speed, dt);
      return;
    }
    if (p === carrier) runAiCarrier(this, p, dt);
    else if (p.team === carrier.team) runEscort(this, p, carrier, dt);
    else if (p.reactTimer > 0 && this.runnerId === carrier.id) runCoverage(this, p, dt); // still reading the handoff
    else runPursuit(this, p, carrier, dt);
  }

  private integrate(dt: number): void {
    const W = this.field.width;
    for (const p of this.players) {
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.distRun = (p.distRun ?? 0) + Math.hypot(p.vel.x, p.vel.y) * dt;
    }
    // The QB cannot run past the line of scrimmage (official rule) and stays in bounds.
    if (this.isQbPhase() && !this.rules.qbMayCrossLos) {
      const qb = this.qb()!;
      const d = this.field.dir(qb.team);
      const maxX = this.setup.los - d * this.t.player.qbStopBeforeLos;
      if ((qb.pos.x - maxX) * d > 0) {
        qb.pos.x = maxX;
        qb.vel.x = 0;
      }
      qb.pos.y = clamp(qb.pos.y, 0.8, W - 0.8);
    }
    // Soft separation (off by default: tuning player.collisions): players never overlap and nobody body-checks the ball carrier.
    const carrier = this.carrier();
    const n = this.t.player.collisions ? this.players.length : 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.players[i];
        const b = this.players[j];
        const dd = dist(a.pos, b.pos);
        if (a === carrier || b === carrier) {
          const other = a === carrier ? b : a;
          if (other.team !== carrier.team && dd < 0.55 && dd > 1e-4) {
            const push = scale(sub(other.pos, carrier.pos), (0.55 - dd) / dd);
            other.pos = add(other.pos, push);
          }
          continue;
        }
        const minD = this.t.player.separationRadius * 0.9;
        if (dd < minD && dd > 1e-4) {
          const push = scale(sub(a.pos, b.pos), ((minD - dd) / dd) * 0.25);
          a.pos = add(a.pos, push);
          b.pos = sub(b.pos, push);
        }
      }
    }
    for (const p of this.players) {
      const def = this.field.dir(p.team);
      p.facing = Math.abs(p.vel.x) > 2.5 ? (p.vel.x > 0 ? 1 : -1) : def;
    }
  }

  private updateBall(dt: number): void {
    const b = this.ball;
    switch (b.state) {
      case 'held': {
        const h = this.byId(b.holderId);
        if (h) b.pos = { x: h.pos.x + h.facing * 0.35, y: h.pos.y + 0.05, z: 1.1 };
        // Handoff exchange: the ball travels from the QB's hands into the runner's.
        const ho = this.handoff;
        const r = ho?.phase === 'exchange' ? this.byId(ho.targetId) : null;
        if (ho && h && r) {
          const k = clamp(ho.t / ho.exchangeTime, 0, 1);
          const e = k * k * (3 - 2 * k);
          b.pos = { x: lerp(h.pos.x, r.pos.x, e), y: lerp(h.pos.y + 0.05, r.pos.y + 0.05, e), z: 1.1 - Math.sin(e * Math.PI) * 0.15 };
        }
        break;
      }
      case 'snap': {
        b.elapsed += dt;
        const c = this.roleOf(this.setup.offense, 'C')!;
        const q = this.qb()!;
        const k = Math.min(1, b.elapsed / this.t.pass.snapTime);
        b.pos = {
          x: lerp(c.pos.x, q.pos.x, k),
          y: lerp(c.pos.y, q.pos.y, k),
          z: 0.8 + Math.sin(k * Math.PI) * 0.6,
        };
        if (k >= 1) {
          b.state = 'held';
          b.holderId = q.id;
        }
        break;
      }
      case 'air': {
        b.elapsed += dt;
        stepBall(b.pos, b.vel, dt);
        this.checkCatch();
        if (b.state === 'air' && b.pos.z <= 0) {
          const out =
            b.pos.y < 0 || b.pos.y > this.field.width || b.pos.x < 0 || b.pos.x > this.field.length;
          this.incomplete(out ? 'Out of bounds' : this.intendedId === null ? 'Nobody there' : 'Off target');
        }
        break;
      }
      case 'loose': {
        b.vel.x *= 0.9;
        b.vel.y *= 0.9;
        b.pos.x += b.vel.x * dt;
        b.pos.y += b.vel.y * dt;
        b.pos.z = Math.max(0, b.pos.z - 4 * dt);
        break;
      }
    }
  }

  private checkCatch(): void {
    const b = this.ball;
    const pass = this.t.pass;
    const c = this.t.catching;
    if (b.pos.z > pass.reachHeightMax || b.pos.z < 0) return;
    const reachOf = (p: Player) => (this.isAirborne(p) ? this.t.dive.reach : pass.reachRadius);
    const candidates = this.players
      .filter(
        (p) =>
          !b.attempted.has(p.id) &&
          p.stumbleTimer <= 0 &&
          (p.diveTimer <= 0 || this.isAirborne(p)) &&
          dist(p.pos, b.pos) <= reachOf(p),
      )
      .sort((p, q) => dist(p.pos, b.pos) - dist(q.pos, b.pos));
    for (const p of candidates) {
      b.attempted.add(p.id);
      const dd = dist(p.pos, b.pos);
      const prox = (1 - c.edgePenalty * (dd / reachOf(p)) ** 2) * (this.isAirborne(p) ? this.t.dive.catchFactor : 1);
      const inBounds = p.pos.y >= 0 && p.pos.y <= this.field.width && p.pos.x >= 0 && p.pos.x <= this.field.length;
      if (p.team === this.setup.offense) {
        let pc = c.base * (c.floor + (1 - c.floor) * p.attrs.catching) * prox;
        const opp = this.nearestOpponent(p);
        if (opp) {
          const od = dist(opp.pos, p.pos);
          if (od < c.contestRadius) pc *= 1 - Math.min(0.9, c.contestedPenalty * attrFactor(p.attrs.catching, E.contestedHands)) * (1 - od / c.contestRadius);
        }
        if (this.rng.chance(pc)) {
          if (!inBounds) this.incomplete('Caught out of bounds');
          else this.completeCatch(p);
        } else {
          this.incomplete(opp && dist(opp.pos, p.pos) < c.contestRadius ? 'Knocked away' : 'Dropped');
        }
        return;
      }
      const pi = c.interceptBase * p.attrs.catching * attrFactor(p.attrs.awareness, E.interceptRead) * prox;
      if (inBounds && this.rng.chance(pi)) {
        this.intercept(p);
        return;
      }
      if (this.rng.chance(c.deflectBase)) {
        this.incomplete('Broken up');
        return;
      }
    }
  }

  /** Receivers (and defenders breaking on the ball) lay out for balls just out of reach. */
  private considerDives(): void {
    const b = this.ball;
    const dv = this.t.dive;
    if (!b.target) return;
    const tr = b.flightTime - b.elapsed;
    if (tr > dv.leadTime || tr < -0.1) return;
    for (const p of this.players) {
      if (p.diveTimer > 0 || this.dived.has(p.id) || b.attempted.has(p.id) || p.stumbleTimer > 0) continue;
      const offense = p.team === this.setup.offense;
      if (offense ? p.id !== this.intendedId : !p.breakOnBall || p.reactTimer > 0) continue;
      const t = Math.max(tr, 0.05);
      const pred = add(p.pos, scale(p.vel, t));
      const gap = dist(pred, b.target);
      if (gap <= this.t.pass.reachRadius * 0.85 || dist(p.pos, b.target) > dv.maxGap + this.t.pass.reachRadius) continue;
      // No dive for a ball he can still get to by running (from his current speed, with his acceleration): he catches it on his feet.
      const toBall = norm(sub(b.target, p.pos));
      const v0 = Math.max(0, p.vel.x * toBall.x + p.vel.y * toBall.y);
      const onFoot = Math.min(p.attrs.speed * t, v0 * t + 0.5 * p.attrs.accel * t * t) * dv.runReach;
      if (dist(p.pos, b.target) - this.t.pass.reachRadius <= onFoot) continue;
      this.dived.add(p.id);
      if (!offense && !this.rng.chance(dv.defenderChance)) continue;
      const d = dist(p.pos, b.target);
      const speed = clamp(d / Math.max(t, 0.15), 4, dv.maxSpeed);
      p.diveVel = scale(norm(sub(b.target, p.pos)), speed);
      p.diveTimer = dv.airTime + dv.groundTime;
      p.action = 'dive';
      p.actionTimer = 0;
      this.events.push({ type: 'dive', playerId: p.id });
    }
  }

  isAirborne(p: Player): boolean {
    return p.diveTimer > this.t.dive.groundTime;
  }

  private updateDive(p: Player, dt: number): void {
    p.dipping = false;
    if (this.isAirborne(p)) p.vel = { ...p.diveVel };
    else p.vel = scale(p.vel, Math.exp(-9 * dt)); // slide to a stop on the ground
  }

  private completeCatch(p: Player): void {
    const b = this.ball;
    b.state = 'held';
    b.holderId = p.id;
    b.target = null;
    this.intendedId = null;
    if (p.action !== 'dive') {
      p.action = 'catch';
      p.actionTimer = 0.35;
    }
    this.events.push({ type: 'catch', playerId: p.id });
    if (p.team === USER_TEAM) {
      // Automatic control transfer: the catcher becomes the user's player immediately.
      this.controlledId = p.id;
      p.lateralTarget = p.pos.y;
      this.events.push({ type: 'controlTransfer', playerId: p.id });
    }
  }

  private intercept(p: Player): void {
    const b = this.ball;
    b.state = 'held';
    b.holderId = p.id;
    b.target = null;
    this.intercepted = true;
    this.intendedId = null;
    this.controlledId = null;
    if (p.action !== 'dive') {
      p.action = 'catch';
      p.actionTimer = 0.25;
    }
    this.events.push({ type: 'interception', playerId: p.id });
    if (!this.rules.interceptionReturns) {
      this.endPlay({ kind: 'interception', team: p.team, spotX: p.pos.x, completed: false, intercepted: true, defenderName: p.name });
    }
  }

  private incomplete(reason: string): void {
    const b = this.ball;
    b.state = 'loose';
    b.holderId = null;
    b.vel = { x: b.vel.x * 0.25, y: b.vel.y * 0.25, z: 0 };
    this.events.push({ type: 'incomplete', reason });
    this.endPlay({
      kind: 'incomplete',
      team: this.setup.offense,
      spotX: this.setup.los,
      completed: false,
      intercepted: false,
      reason,
    });
  }

  private checkFlagPulls(): void {
    const c = this.carrier();
    if (!c) return;
    const f = this.t.flag;
    for (const o of this.opponentsOf(c)) {
      if (o.pullCooldown > 0 || o.stumbleTimer > 0) continue;
      const dd = dist(o.pos, c.pos);
      if (dd > f.reach * attrFactor(o.attrs.pulling, E.pullReach)) continue;
      o.pullCooldown = f.cooldown;
      let pc = f.baseChance * (0.5 + 0.5 * o.attrs.pulling);
      if (c.dipping) pc *= this.t.dip.pullChanceFactor * attrFactor(c.attrs.dipSkill, E.dipProtect);
      if (c.spinTimer > 0) pc *= this.t.spin.pullChanceFactor;
      const cv = norm(c.vel);
      const rel = sub(o.pos, c.pos);
      const headOn = dd > 1e-3 && (rel.x * cv.x + rel.y * cv.y) / dd > 0.5;
      pc *= headOn ? 0.85 : 1.1;
      if (dd < 0.55) pc *= 1.15;
      pc = clamp(pc, 0.05, 0.95);
      o.action = 'flag_pull';
      o.actionTimer = 0.35;
      if (this.rng.chance(pc)) {
        c.hasFlags = false;
        this.events.push({ type: 'flagPull', defenderId: o.id, carrierId: c.id });
        const sack = c.role === 'QB' && c.team === this.setup.offense && !this.passThrown;
        this.endPlay({
          kind: sack ? 'sack' : this.intercepted ? 'interception' : 'flag',
          team: c.team,
          spotX: c.pos.x,
          completed: this.passThrown && !this.intercepted,
          intercepted: this.intercepted,
          carrierName: c.name,
          defenderName: o.name,
        });
        return;
      }
      o.stumbleTimer = f.stumbleTime;
      o.action = 'stumble';
      o.actionTimer = f.stumbleTime;
      this.events.push({ type: 'flagMiss', defenderId: o.id });
    }
  }

  private checkBoundaries(): void {
    const c = this.carrier();
    if (!c) return;
    const W = this.field.width;
    const inY = c.pos.y >= 0 && c.pos.y <= W;
    if (inY && this.field.inScoringEndZone(c.team, c.pos.x)) {
      c.action = 'celebrate';
      c.actionTimer = 99;
      this.events.push({ type: 'touchdown', playerId: c.id });
      this.endPlay({
        kind: 'touchdown',
        team: c.team,
        spotX: this.field.attackGoal(c.team),
        completed: this.passThrown && !this.intercepted,
        intercepted: this.intercepted,
        carrierName: c.name,
      });
      return;
    }
    if (c.diveTimer > 0 && inY) {
      // Diving catch: the player is down by going to the ground.
      this.endPlay({
        kind: this.intercepted ? 'interception' : 'diveCatch',
        team: c.team,
        spotX: clamp(c.pos.x, 0, this.field.length),
        completed: !this.intercepted,
        intercepted: this.intercepted,
        carrierName: c.name,
        defenderName: c.name,
      });
      return;
    }
    if (!inY || c.pos.x < 0 || c.pos.x > this.field.length) {
      this.endPlay({
        kind: this.intercepted ? 'interception' : 'outOfBounds',
        team: c.team,
        spotX: clamp(c.pos.x, 0, this.field.length),
        completed: this.passThrown && !this.intercepted,
        intercepted: this.intercepted,
        reason: 'Out of bounds',
        carrierName: c.name,
      });
      return;
    }
    if (this.isQbPhase() && !this.rules.qbMayCrossLos) {
      const d = this.field.dir(c.team);
      if ((c.pos.x - this.setup.los) * d > 0) {
        this.endPlay({ kind: 'illegalRun', team: c.team, spotX: this.setup.los, completed: false, intercepted: false, reason: 'QB crossed the line' });
      }
    }
  }

  private checkClocks(): void {
    if (this.isQbPhase() && this.time > this.rules.passClockSeconds) {
      this.endPlay({
        kind: 'passClock',
        team: this.setup.offense,
        spotX: this.setup.los,
        completed: false,
        intercepted: false,
        reason: `${this.rules.passClockSeconds}-second pass clock`,
      });
      return;
    }
    if (this.time > this.rules.maxPlaySeconds) {
      const c = this.carrier();
      this.endPlay({
        kind: 'timeout',
        team: c ? c.team : this.setup.offense,
        spotX: c ? c.pos.x : this.setup.los,
        completed: this.passThrown && !this.intercepted,
        intercepted: this.intercepted,
        reason: 'Play whistled dead',
      });
    }
  }

  private endPlay(r: PlayResult): void {
    if (this.phase !== 'live') return;
    this.phase = 'dead';
    this.result = r;
    this.handoff = null;
    this.deadTime = 0;
    this.aimTarget = null;
    for (const p of this.players) p.dipping = false;
    this.events.push({ type: 'dead', result: r });
  }

  private updatePresnap(dt: number): void {
    const jog = this.t.player.presnapJogSpeed;
    for (const p of this.players) {
      this.drive(p, seek(p.pos, p.alignment, jog, 3), jog, dt);
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.facing = this.field.dir(p.team);
    }
    this.updateBall(dt);
  }

  private updateDead(dt: number): void {
    this.updateTimers(dt);
    for (const p of this.players) {
      this.drive(p, vec(), p.attrs.speed, dt * 0.6);
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
    }
    this.updateBall(dt);
  }
}
