import { ATTRIBUTE_EFFECTS, attrFactor, attrValue } from '../config/attributes';
import { add, clamp, dist, norm, scale, sub, vec, type Vec2 } from '../sim/math';
import type { Player } from '../sim/types';
import type { Simulation } from '../sim/Simulation';
import { seek, separation } from './steering';

/** Small repeatable noise in -1..1 (no draws from the play's random stream, so other plays stay unchanged). */
export function jitter(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** Receivers running their assigned route before the throw. */
export function runRoute(sim: Simulation, p: Player, dt: number): void {
  const r = p.route;
  const speed = p.attrs.speed;
  const d = sim.field.dir(p.team);
  const W = sim.field.width;
  if (!r || (p.role === 'C' && sim.time < 0.3)) {
    sim.drive(p, vec(), speed, dt);
    return;
  }
  if (supportPasser(sim, p, dt)) return;
  let desired: Vec2;
  // Route precision (awareness): sloppy route runners start their cut early and round it off.
  const cut = attrValue(p.attrs.awareness, ATTRIBUTE_EFFECTS.routeCutRadius, 0.8);
  while (r.index < r.waypoints.length && dist(p.pos, r.waypoints[r.index]) < cut) r.index++;

  const endLine = d > 0 ? sim.field.length : 0;
  const nearEndLine = (endLine - p.pos.x) * d < 2.5;

  if (r.index < r.waypoints.length) {
    desired = scale(norm(sub(r.waypoints[r.index], p.pos)), speed);
  } else if (r.after === 'screen') {
    runScreen(sim, p, dt);
    return;
  } else if (r.after === 'continue' && !nearEndLine) {
    if ((p.pos.y < 2.2 && r.lastDir.y < 0) || (p.pos.y > W - 2.2 && r.lastDir.y > 0)) {
      r.lastDir = { x: d, y: 0 }; // hit the sideline: turn upfield
    }
    desired = scale(r.lastDir, speed);
  } else {
    desired = sitInSpace(sim, p);
  }
  desired = add(desired, scale(separation(p, sim.teammatesOf(p), 2.2), 4));
  sim.drive(p, desired, speed, dt);
}

/** Settled receivers drift away from the nearest defender and mirror QB scrambles. */
function sitInSpace(sim: Simulation, p: Player): Vec2 {
  const opp = sim.nearestOpponent(p);
  const qb = sim.qb();
  let target = { ...p.pos };
  if (opp) {
    const dd = dist(opp.pos, p.pos);
    if (dd < 5) target = add(target, scale(norm(sub(p.pos, opp.pos)), (5 - dd) * 0.8));
  }
  if (qb) target.y += (qb.pos.y - p.pos.y) * 0.12;
  const d = sim.field.dir(p.team);
  const endLine = d > 0 ? sim.field.length : 0;
  target.x = d > 0 ? Math.min(target.x, endLine - 1.5) : Math.max(target.x, endLine + 1.5);
  target.y = clamp(target.y, 1.5, sim.field.width - 1.5);
  return seek(p.pos, target, sim.t.ai.receiverSitSpeed, 2);
}

/** While the ball is in the air the intended receiver attacks the landing spot. */
export function runOffenseInFlight(sim: Simulation, p: Player, dt: number): void {
  const target = sim.ball.target;
  if (p.id === sim.intendedId && target) {
    sim.drive(p, seek(p.pos, target, p.attrs.speed, 6), p.attrs.speed, dt);
    return;
  }
  if (p.role === 'QB') {
    sim.drive(p, vec(), 2, dt);
    return;
  }
  runRoute(sim, p, dt);
}

/**
 * The second QB and the option pitch man while the QB still has the ball: they keep a spot
 * behind him (so a pitch to them is a backward pass) and to his side. Returns false when
 * this player has no such job right now.
 */
function supportPasser(sim: Simulation, p: Player, dt: number): boolean {
  const qb = sim.qb();
  const passer = sim.passer();
  if (!qb || passer !== qb || sim.ball.state !== 'held') return false;
  const second = p === sim.secondQb();
  if (!second && p !== sim.pitchMan()) return false;
  const r = p.route;
  // The second QB first runs his drop (his route); the pitch man takes his spot right away.
  if (second && r && r.index < r.waypoints.length) return false;
  const d = sim.field.dir(p.team);
  const side = Math.sign(p.pos.y - qb.pos.y) || (p.pos.y < sim.field.width / 2 ? -1 : 1);
  const spot = second ? vec(qb.pos.x - d * 3, qb.pos.y + side * 5.5) : vec(qb.pos.x - d * 1.5, qb.pos.y + side * 4.5);
  spot.y = clamp(spot.y, 1.5, sim.field.width - 1.5);
  const speed = second ? p.attrs.speed * 0.6 : p.attrs.speed * 0.85;
  sim.drive(p, seek(p.pos, spot, speed, 2), speed, dt);
  return true;
}

/** The QB after a pitch to the second QB: trail him, behind and to the side, open for a pass back. */
export function runQbSupport(sim: Simulation, p: Player, dt: number): void {
  const c = sim.carrier();
  if (!c || c === p) {
    sim.drive(p, vec(), 2, dt);
    return;
  }
  const d = sim.field.dir(p.team);
  const side = Math.sign(p.pos.y - c.pos.y) || (c.pos.y < sim.field.width / 2 ? 1 : -1);
  const spot = vec(c.pos.x - d * 3, clamp(c.pos.y + side * 5, 1.5, sim.field.width - 1.5));
  // Away from defenders closing on him.
  const opp = sim.nearestOpponent(p);
  if (opp && dist(opp.pos, p.pos) < 4) spot.y += Math.sign(p.pos.y - opp.pos.y) * 1.5;
  const speed = p.attrs.speed * 0.8;
  sim.drive(p, seek(p.pos, spot, speed, 2), speed, dt);
}

/**
 * A screener (legal in flag: no contact): stands between the most dangerous defender
 * and the ball, so the defender has to go around him. Screeners split up the threats.
 */
export function runScreen(sim: Simulation, p: Player, dt: number): void {
  const carrier = sim.carrier();
  const ball = carrier && carrier.team === p.team && carrier.id !== sim.pocketId ? carrier : (sim.designedRunner() ?? sim.qb());
  if (!ball) {
    sim.drive(p, vec(), p.attrs.speed, dt);
    return;
  }
  const d = sim.field.dir(p.team);
  const mates = sim.teammatesOf(p).filter((m) => m !== p && m.route?.after === 'screen');
  const threats = sim
    .opponentsOf(p)
    .filter((o) => (o.pos.x - ball.pos.x) * d > -2 && o.stumbleTimer <= 0)
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos));
  // Take the nearest threat no other screener is closer to.
  const mine = threats.find((o) => !mates.some((m) => dist(m.pos, o.pos) < dist(p.pos, o.pos))) ?? threats[0];
  if (!mine) {
    runEscortSpot(sim, p, ball, dt);
    return;
  }
  const toBall = norm(sub(ball.pos, mine.pos));
  const spot = add(mine.pos, scale(toBall, 1.2));
  const speed = p.attrs.speed * 0.95;
  sim.drive(p, seek(p.pos, spot, speed, 1.5), speed, dt);
}

function runEscortSpot(sim: Simulation, p: Player, carrier: Player, dt: number): void {
  const d = sim.field.dir(carrier.team);
  const target = vec(carrier.pos.x + d * 4, clamp(carrier.pos.y + (p.pos.y < carrier.pos.y ? -4 : 4), 1, sim.field.width - 1));
  const speed = p.attrs.speed * sim.t.ai.escortSpeedFactor;
  sim.drive(p, seek(p.pos, target, speed, 2), speed, dt);
}

/** Teammates of the ball carrier run alongside and ahead (no blocking contact in flag); screeners keep screening. */
export function runEscort(sim: Simulation, p: Player, carrier: Player, dt: number): void {
  if (p.route?.after === 'screen' && p.role !== 'QB') {
    runScreen(sim, p, dt);
    return;
  }
  const d = sim.field.dir(carrier.team);
  const mates = sim.teammatesOf(carrier).filter((m) => m !== carrier);
  const idx = mates.indexOf(p);
  const offsets = [-5, 5, -9, 9];
  const ahead = p.role === 'QB' ? -4 : 4;
  const target = vec(
    carrier.pos.x + d * ahead,
    clamp(carrier.pos.y + (offsets[idx] ?? 0), 1, sim.field.width - 1),
  );
  const speed = p.attrs.speed * sim.t.ai.escortSpeedFactor;
  const desired = add(seek(p.pos, target, speed, 2), scale(separation(p, sim.players, 1.8), 3));
  sim.drive(p, desired, speed, dt);
}

/** AI ball carrier's current lane (heading, radians off straight upfield) and when he reads again. */
const laneMind = new WeakMap<Player, { next: number; heading: number }>();

/**
 * Picks a running lane: for each heading, how far he gets before a defender can meet
 * him (his speed against theirs), weighed by forward progress, the sidelines, screens,
 * his speed (fast runners bounce outside) and down and distance (short yardage: go
 * straight). Awareness sets how well he reads it: poor readers pick worse lanes.
 */
export function chooseLane(sim: Simulation, p: Player): number {
  const d = sim.field.dir(p.team);
  const W = sim.field.width;
  const speed = p.attrs.speed * sim.t.player.carrierSpeedFactor;
  const defenders = sim.opponentsOf(p).filter((o) => o.stumbleTimer <= 0);
  const screeners = sim.teammatesOf(p).filter((m) => m !== p && m.route?.after === 'screen');
  const toGain = Math.max(0, (sim.setup.lineToGain - p.pos.x) * d);
  const shortYardage = toGain > 0 && toGain <= 3;
  const fast = clamp((p.attrs.speed - 6.5) / 2, 0, 1);
  const noise = (1 - (p.attrs.awareness ?? 0.6)) * 0.9;
  let best = 0;
  let bestScore = -Infinity;
  for (let h = -1.1; h <= 1.1001; h += 0.22) {
    const dir = { x: d * Math.cos(h), y: Math.sin(h) };
    let free = 2.4;
    for (let t = 0.2; t <= 2.4; t += 0.2) {
      const pt = add(p.pos, scale(dir, speed * t));
      if (pt.y < 0.6 || pt.y > W - 0.6) {
        free = Math.min(free, t);
        break;
      }
      let blocked = false;
      for (const o of defenders) {
        // A screener near this defender's path slows him down.
        const screened = screeners.some((m) => dist(m.pos, o.pos) < 1.6);
        const reach = Math.max(0, dist(o.pos, pt) - sim.t.flag.reach) / (o.attrs.speed * (screened ? 0.6 : 1)) + o.reactTimer;
        if (reach < t) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        free = Math.min(free, t);
        break;
      }
    }
    const gain = free * speed * Math.cos(h);
    let score = gain + Math.abs(Math.sin(h)) * fast * 1.2 - Math.abs(h) * 1.2 - (shortYardage ? Math.abs(h) * 4 : 0);
    score += jitter(p.id * 7 + h * 13, Math.floor(sim.time * 4)) * noise * 3;
    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }
  return best;
}

/** AI ball carrier (AI offense runs, interception returns): reads a lane, re-reads it often, cuts with his agility. */
export function runAiCarrier(sim: Simulation, p: Player, dt: number): void {
  const d = sim.field.dir(p.team);
  // Option / second QB on the run: pitch back when a defender commits to him and the trailer is open.
  if (sim.controlledId !== p.id) {
    const opp = sim.nearestOpponent(p);
    const pressed = !!opp && dist(opp.pos, p.pos) < 2.6;
    for (const t of pressed ? sim.pitchTargets() : []) {
      if (behind(sim, t, p) && space(sim, t) > 3 && sim.requestPitch(t.id, true)) return;
    }
  }
  // Spin move when a defender is about to reach him; agile runners time it better.
  const close = sim.nearestOpponent(p);
  const cd = close ? dist(close.pos, p.pos) : 99;
  const spun = cd < sim.t.flag.reach + 0.9 && jitter(p.id + sim.setup.seed, Math.floor(sim.time * 5)) < (p.attrs.agility ?? 0.6) * 1.2 - 0.2 && sim.aiSpin(p);
  let m = laneMind.get(p);
  if (!m || sim.time >= m.next || spun) {
    // Agile, aware runners read and cut more often.
    const every = attrValue(p.attrs.agility, [0.45, 0.2], 0.3);
    m = { next: sim.time + every, heading: chooseLane(sim, p) };
    laneMind.set(p, m);
  }
  const speed = p.attrs.speed * sim.t.player.carrierSpeedFactor * (p.spinTimer > 0 ? sim.t.spin.speedBoost : 1);
  const desired = scale({ x: d * Math.cos(m.heading), y: Math.sin(m.heading) }, speed);
  sim.drive(p, desired, speed, dt);
}

/** A handoff option the AI weighed: who, how good, and why. */
export interface HandoffChoice {
  target: Player;
  score: number;
  reasons: string[];
}

/** The AI hands off when the best option scores at least this. */
export const HANDOFF_THRESHOLD = 0.55;

/**
 * Rates a handoff to every eligible teammate from the situation (down and
 * distance, field position, pressure, coverage) and the runner (speed, agility,
 * hands, how far he has to come back, defenders near his lane). Returns the best
 * option, or null when a handoff is not allowed.
 */
export function evaluateHandoff(sim: Simulation): HandoffChoice | null {
  const qb = sim.qb();
  const targets = sim.handoffTargets();
  if (!qb || !targets.length) return null;
  const d = sim.field.dir(qb.team);
  const los = sim.setup.los;
  const toGo = Math.max(0, (sim.setup.lineToGain - los) * d);
  const defenders = sim.opponentsOf(qb);
  const v = (x: number | undefined) => x ?? 0.5;

  // Situation. Short yardage is always a no-run zone (the line to gain is midfield or
  // the goal line), so runs are for manageable distances on early downs.
  let situation = 0;
  const why: string[] = [];
  const down = sim.setup.down ?? 1;
  const last = down >= sim.rules.downsPerSeries;
  if (toGo <= 10) {
    situation += last ? 0.05 : 0.2;
    why.push('manageable distance');
  } else if (toGo >= 15) {
    situation -= 0.25;
    why.push('long yardage');
  }
  if (last && toGo > 10) {
    situation -= 0.2;
    why.push('last down, must pass');
  }
  // Zone defense keeps its defenders deep: room to run underneath.
  if (sim.setup.defenseCall === 'cover2') {
    situation += 0.1;
    why.push('zone defense');
  }
  // Every receiver is covered: a run beats forcing a throw.
  const downfield = sim.eligibleReceivers().filter((r) => (r.pos.x - los) * d > 3);
  const open = downfield.filter((r) => Math.min(...defenders.map((o) => dist(o.pos, r.pos))) > 2.5);
  if (downfield.length && !open.length) {
    situation += 0.15;
    why.push('receivers covered');
  }
  // A rusher closing on the QB: get rid of it quickly.
  const rush = Math.min(...defenders.map((o) => dist(o.pos, qb.pos)));
  if (rush < 4) {
    situation += 0.1;
    why.push('pressure');
  }

  let best: HandoffChoice | null = null;
  for (const r of targets) {
    const a = r.attrs;
    const runner = clamp((a.speed - 5) / 3, 0, 1) * 0.45 + v(a.agility) * 0.25 + v(a.catching) * 0.15 + v(a.awareness) * 0.15;
    // His lane: where he will take the ball and run from, and who is around it.
    const spot = vec(qb.pos.x + d * 1.5, r.pos.y + (qb.pos.y - r.pos.y) * 0.5);
    const near = defenders.map((o) => dist(o.pos, spot));
    const lane = clamp((Math.min(...near) - 3) / 6, 0, 1) - 0.08 * near.filter((x) => x < 6).length;
    const trip = dist(r.pos, qb.pos) / sim.t.handoff.maxRange;
    // Run play: the designed runner is set up for it, so the call itself favours him.
    const designed = sim.designedRunner() === r;
    const score = 0.35 + situation + (runner - 0.5) * 0.6 + lane * 0.35 - trip * 0.3 + (designed ? 0.35 : 0);
    if (!best || score > best.score) best = { target: r, score, reasons: [...why, ...(designed ? ['run play'] : []), `runner ${runner.toFixed(2)}`, `lane ${lane.toFixed(2)}`] };
  }
  return best;
}

/** Per-simulation memory of the AI QB (when he looks again, when he throws). */
const qbMind = new WeakMap<Simulation, { nextLook: number; throwAt: number }>();

/**
 * The AI quarterback (offense not controlled by the user): reads the field once
 * the ball is in his hands, hands off when the situation and the runner favour
 * it, otherwise throws to the most open receiver.
 */
export function runAiQb(sim: Simulation, qb: Player, dt: number): void {
  sim.drive(qb, vec(), qb.attrs.speed, dt);
  if (sim.ball.state !== 'held' || sim.ball.holderId !== qb.id || sim.handoff || sim.passThrown) return;
  let mind = qbMind.get(sim);
  if (!mind) {
    // Aware QBs read the play sooner.
    mind = { nextLook: attrValue(qb.attrs.awareness, [0.8, 0.35], 0.55), throwAt: attrValue(qb.attrs.awareness, [2.6, 1.9], 2.2) };
    qbMind.set(sim, mind);
  }
  const rush = Math.min(...sim.opponentsOf(qb).map((o) => dist(o.pos, qb.pos)));
  if (sim.time >= mind.nextLook && sim.time < mind.throwAt) {
    mind.nextLook = sim.time + 0.3;
    if (designedQbDecision(sim, qb, rush)) return;
    const pick = evaluateHandoff(sim);
    if (pick && pick.score >= HANDOFF_THRESHOLD && sim.requestHandoff(pick.target.id, true)) return;
  }
  if (sim.time < mind.throwAt && rush > 2.5) return;
  // Double QB play: get it to the second QB if he is there, even late.
  const q2 = sim.secondQb();
  if (q2 && sim.pitchTargets().includes(q2) && behind(sim, q2, qb) && sim.requestPitch(q2.id, true)) return;
  // Throw to the most open receiver, leading him.
  let target: Player | null = null;
  let sep = -Infinity;
  for (const r of sim.eligibleReceivers()) {
    if (r === q2) continue;
    const s = Math.min(...sim.opponentsOf(r).map((o) => dist(o.pos, r.pos)));
    if (s > sep) {
      sep = s;
      target = r;
    }
  }
  if (target) sim.aiThrowTo(add(target.pos, scale(target.vel, dist(qb.pos, target.pos) / 20)));
}

/** `a` is behind `b` (a pass from b to a goes backward). */
function behind(sim: Simulation, a: Player, b: Player): boolean {
  return (a.pos.x - b.pos.x) * sim.field.dir(b.team) < -0.3;
}

/** Closest defender to a point. */
function space(sim: Simulation, p: Player, at = p.pos): number {
  return Math.min(...sim.opponentsOf(p).map((o) => dist(o.pos, at)));
}

/** Room straight ahead: the nearest defender in front of him (within a 45 degree cone). */
function roomAhead(sim: Simulation, p: Player): number {
  const d = sim.field.dir(p.team);
  let best = 20;
  for (const o of sim.opponentsOf(p)) {
    const ahead = (o.pos.x - p.pos.x) * d;
    if (ahead > -1 && Math.abs(o.pos.y - p.pos.y) < ahead + 3) best = Math.min(best, dist(o.pos, p.pos));
  }
  return best;
}

/**
 * The AI QB's play-specific reads: pitch to the second QB on a double QB play once he
 * has dropped and is open; on an option, keep or pitch off the nearest defender; on a
 * scramble, run when the lane opens. Returns true when he acted.
 */
function designedQbDecision(sim: Simulation, qb: Player, rush: number): boolean {
  const call = sim.setup.playCall;
  const aw = qb.attrs.awareness ?? 0.6;
  const misread = jitter(qb.id + sim.setup.seed, Math.floor(sim.time * 3)) * (1 - aw) * 2;
  const q2 = sim.secondQb();
  if (q2) {
    const dropped = !q2.route || q2.route.index >= q2.route.waypoints.length || sim.time > 1.3;
    if (dropped && behind(sim, q2, qb) && space(sim, q2) + misread > 3 && sim.requestPitch(q2.id, true)) return true;
    return false;
  }
  if (call.qbRun === 'option' && sim.time > 0.5) {
    const pm = sim.pitchMan();
    // The read: a defender attacking the QB means pitch; otherwise keep if there is room.
    if (pm && rush + misread < 4.5 && behind(sim, pm, qb) && space(sim, pm) > 3 && sim.requestPitch(pm.id, true)) return true;
    if (roomAhead(sim, qb) + misread > 4 && sim.aiTuck()) return true;
    return false;
  }
  if (call.qbRun === 'scramble' && sim.time > 1.1) {
    const open = sim.eligibleReceivers().some((r) => space(sim, r) > 3.5 && (r.pos.x - sim.setup.los) * sim.field.dir(qb.team) > 4);
    if ((roomAhead(sim, qb) + misread > 6 || (!open && rush < 4)) && sim.aiTuck()) return true;
  }
  return false;
}

/** One option the AI second QB weighed. */
export interface PasserChoice {
  kind: 'pass' | 'pitch' | 'run';
  score: number;
  target?: Player;
  at?: Vec2;
}

/**
 * The second QB's decision with the ball: a forward pass to the most open receiver (only
 * when the rules allow it), the pass back to the QB (only when he is behind and open), or
 * running himself. Uses his own accuracy, power and awareness; poor readers misjudge.
 */
export function decideSecondQb(sim: Simulation, p: Player): PasserChoice[] {
  const d = sim.field.dir(p.team);
  const aw = p.attrs.awareness ?? 0.6;
  const noise = (i: number) => jitter(p.id * 31 + i, Math.floor(sim.time * 3) + sim.setup.seed) * (1 - aw) * 0.35;
  const out: PasserChoice[] = [];
  const maxDist = sim.t.pass.maxDistance * attrFactor(p.attrs.throwPower, ATTRIBUTE_EFFECTS.throwDistance);
  sim.eligibleReceivers().forEach((r, i) => {
    if (r === p || (r.pos.x - p.pos.x) * d <= 1) return;
    const at = add(r.pos, scale(r.vel, dist(p.pos, r.pos) / 20));
    if (dist(p.pos, at) > maxDist || !sim.passLegality(at, p).ok) return;
    const sep = space(sim, r);
    const depth = clamp(((r.pos.x - sim.setup.los) * d) / 20, 0, 1);
    const acc = p.attrs.throwAccuracy ?? 0.6;
    out.push({ kind: 'pass', target: r, at, score: clamp((sep - 1.5) / 4, 0, 1) * (0.55 + 0.35 * acc) + depth * 0.25 + noise(i) });
  });
  const qb = sim.qb();
  if (qb && qb !== p && behind(sim, qb, p) && qb.diveTimer <= 0) {
    const open = space(sim, qb);
    if (open > 2.5) out.push({ kind: 'pitch', target: qb, score: 0.2 + clamp((roomAhead(sim, qb) - 3) / 8, 0, 1) * 0.5 + clamp((qb.attrs.speed - 5.5) / 3, 0, 1) * 0.15 + noise(7) });
  }
  if (sim.canTuck(p).ok) {
    out.push({ kind: 'run', score: clamp((roomAhead(sim, p) - 3) / 7, 0, 1) * 0.55 + (p.attrs.agility ?? 0.5) * 0.15 + noise(9) });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Per-play memory of the AI second QB: when he decides. */
const passerMind = new WeakMap<Simulation, { decideAt: number }>();

/** The AI second QB with the ball: settles, slides away from the rush, then decides. */
export function runAiPasser(sim: Simulation, p: Player, dt: number): void {
  const opp = sim.nearestOpponent(p);
  const rush = opp ? dist(opp.pos, p.pos) : 99;
  const away = opp && rush < 5 ? scale(norm(sub(p.pos, opp.pos)), 3) : vec();
  sim.drive(p, away, 3, dt);
  if (sim.passer() !== p || sim.controlledId === p.id) return;
  let m = passerMind.get(sim);
  if (!m) {
    m = { decideAt: sim.time + attrValue(p.attrs.awareness, [0.9, 0.35], 0.6) };
    passerMind.set(sim, m);
  }
  if (sim.time < m.decideAt && rush > 2.2) return;
  for (const c of decideSecondQb(sim, p)) {
    if (c.kind === 'pass' && sim.aiThrowTo(c.at!)) return;
    if (c.kind === 'pitch' && sim.requestPitch(c.target!.id, true)) return;
    if (c.kind === 'run' && sim.aiTuck()) return;
  }
  // Nothing good: throw it away deep to the sideline (forward if still legal) or run.
  if (!sim.aiTuck()) {
    const d = sim.field.dir(p.team);
    const away = vec(p.pos.x + d * 15, p.pos.y < sim.field.width / 2 ? -2 : sim.field.width + 2);
    if (sim.passLegality(away, p).ok) sim.aiThrowTo(away);
  }
}
