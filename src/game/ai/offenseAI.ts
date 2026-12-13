import { ATTRIBUTE_EFFECTS, attrValue } from '../config/attributes';
import { add, clamp, dist, norm, scale, sub, vec, type Vec2 } from '../sim/math';
import type { Player } from '../sim/types';
import type { Simulation } from '../sim/Simulation';
import { seek, separation } from './steering';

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
  let desired: Vec2;
  // Route precision (awareness): sloppy route runners start their cut early and round it off.
  const cut = attrValue(p.attrs.awareness, ATTRIBUTE_EFFECTS.routeCutRadius, 0.8);
  while (r.index < r.waypoints.length && dist(p.pos, r.waypoints[r.index]) < cut) r.index++;

  const endLine = d > 0 ? sim.field.length : 0;
  const nearEndLine = (endLine - p.pos.x) * d < 2.5;

  if (r.index < r.waypoints.length) {
    desired = scale(norm(sub(r.waypoints[r.index], p.pos)), speed);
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

/** Teammates of the ball carrier run alongside and ahead (no blocking contact in flag). */
export function runEscort(sim: Simulation, p: Player, carrier: Player, dt: number): void {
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

/** AI ball carrier (interception return): run for the end zone, slipping away from pursuers. */
export function runAiCarrier(sim: Simulation, p: Player, dt: number): void {
  const d = sim.field.dir(p.team);
  const W = sim.field.width;
  let lat = 0;
  for (const o of sim.opponentsOf(p)) {
    const rel = sub(o.pos, p.pos);
    const ahead = rel.x * d;
    const dd = Math.hypot(rel.x, rel.y);
    if (dd < 8 && ahead > -2) lat -= (Math.sign(rel.y) || 1) * ((8 - dd) / 8) * (ahead > 0 ? 1 : 0.5);
  }
  if (p.pos.y < 3) lat += (3 - p.pos.y) / 3;
  if (p.pos.y > W - 3) lat -= (p.pos.y - (W - 3)) / 3;
  const speed = p.attrs.speed * sim.t.player.carrierSpeedFactor;
  const desired = scale(norm({ x: d, y: clamp(lat, -1.2, 1.2) }), speed);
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
    const score = 0.35 + situation + (runner - 0.5) * 0.6 + lane * 0.35 - trip * 0.3 + (designed ? 0.3 : 0);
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
  if (sim.time >= mind.nextLook && sim.time < mind.throwAt) {
    mind.nextLook = sim.time + 0.3;
    const pick = evaluateHandoff(sim);
    if (pick && pick.score >= HANDOFF_THRESHOLD && sim.requestHandoff(pick.target.id, true)) return;
  }
  const rush = Math.min(...sim.opponentsOf(qb).map((o) => dist(o.pos, qb.pos)));
  if (sim.time < mind.throwAt && rush > 2.5) return;
  // Throw to the most open receiver, leading him.
  let target: Player | null = null;
  let sep = -Infinity;
  for (const r of sim.eligibleReceivers()) {
    const s = Math.min(...sim.opponentsOf(r).map((o) => dist(o.pos, r.pos)));
    if (s > sep) {
      sep = s;
      target = r;
    }
  }
  if (target) sim.aiThrowTo(add(target.pos, scale(target.vel, dist(qb.pos, target.pos) / 20)));
}
