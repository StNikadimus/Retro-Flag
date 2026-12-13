import { ATTRIBUTE_EFFECTS, attrFactor, attrValue } from '../config/attributes';
import { add, clamp, dist, len, lerp, scale, sub, vec } from '../sim/math';
import type { Player } from '../sim/types';
import type { Simulation } from '../sim/Simulation';
import { interceptPoint, seek, separation } from './steering';

/** Pre-throw defense: rush, man coverage or zone coverage. */
export function runCoverage(sim: Simulation, p: Player, dt: number): void {
  const a = p.assignment;
  const offense = sim.setup.offense;
  const dOff = sim.field.dir(offense);
  const los = sim.setup.los;
  const speed = p.attrs.speed;
  if (!a) {
    sim.drive(p, vec(), speed, dt);
    return;
  }
  if (a.kind === 'rush') {
    runRusher(sim, p, dt);
    return;
  }
  if (a.kind === 'man') {
    const r = sim.byId(a.targetId);
    if (!r) return;
    // React to the receiver with a delay (lagged position), keep a shrinking cushion.
    const tau = sim.t.ai.manReactionTau * attrValue(p.attrs.awareness, ATTRIBUTE_EFFECTS.manLag, 0.9);
    const k = 1 - Math.exp(-dt / tau);
    p.lagPos = add(p.lagPos, scale({ x: r.pos.x - p.lagPos.x, y: r.pos.y - p.lagPos.y }, k));
    const cushion = lerp(sim.t.ai.manCushionStart, sim.t.ai.manCushionMin, clamp(sim.time / 2.5, 0, 1)) * attrFactor(p.attrs.awareness, ATTRIBUTE_EFFECTS.manCushion);
    const inside = p.lagPos.y < sim.field.width / 2 ? 0.5 : -0.5;
    // A man in the backfield (a second QB, a runner setting up) is not followed over the line:
    // the cover man waits at linebacker depth, reading him.
    const minDepth = (r.pos.x - los) * dOff < 0 ? sim.t.ai.backfieldReadDepth : 1;
    let target = vec(los + dOff * Math.max(minDepth, (p.lagPos.x + dOff * cushion - los) * dOff), p.lagPos.y + inside);
    // Players pass through each other (no collisions), so the cover man keeps about a body's width
    // off his receiver by steering instead of standing on top of him.
    const gap = sim.t.player.separationRadius * 0.9;
    const off = sub(target, r.pos);
    const od = len(off);
    if (od < gap) target = add(r.pos, od > 1e-4 ? scale(off, gap / od) : vec(dOff * gap, 0));
    sim.drive(p, seek(p.pos, target, speed, 5), speed, dt);
    return;
  }
  // Zone coverage.
  const qb = sim.passer() ?? sim.qb();
  const back = clamp(sim.time / sim.t.ai.zoneBackpedalTime, 0, 1);
  const anchor = vec(lerp(p.alignment.x, a.anchor.x, back), a.anchor.y);
  const anchorDepth = (a.anchor.x - los) * dOff;
  const threats = sim
    .eligibleReceivers()
    .filter((r) => Math.abs(r.pos.y - a.anchor.y) <= a.halfWidth + 1.5 && (r.pos.x - los) * dOff >= -1);
  let target = vec(anchor.x, anchor.y);
  if (a.deep) {
    let deepest: Player | null = null;
    for (const r of threats) if (!deepest || (r.pos.x - deepest.pos.x) * dOff > 0) deepest = r;
    if (deepest && (deepest.pos.x - los) * dOff > 5) {
      const depth = Math.max(anchorDepth * back, (deepest.pos.x - los) * dOff + 3);
      target = vec(los + dOff * depth, lerp(a.anchor.y, deepest.pos.y, 0.75));
    }
  } else {
    let closest: Player | null = null;
    for (const r of threats) {
      if ((r.pos.x - los) * dOff > anchorDepth + 7) continue;
      if (!closest || dist(r.pos, anchor) < dist(closest.pos, anchor)) closest = r;
    }
    if (closest) {
      target = vec(
        closest.pos.x + dOff * 1.5,
        clamp(closest.pos.y, a.anchor.y - a.halfWidth - 2, a.anchor.y + a.halfWidth + 2),
      );
    }
  }
  if (target.x === anchor.x && target.y === anchor.y && qb) {
    // No threat: read the QB's eyes (aim direction) or his position.
    const eye = sim.aimTarget ?? qb.pos;
    target.y += (eye.y - a.anchor.y) * 0.3;
  }
  target.y = clamp(target.y, 0.8, sim.field.width - 0.8);
  sim.drive(p, add(seek(p.pos, target, speed, 4), scale(separation(p, sim.teammatesOf(p), 2), 3)), speed, dt);
}

/** The rusher waits for the rush delay at the rush line, then attacks the QB. */
export function runRusher(sim: Simulation, p: Player, dt: number): void {
  // He rushes whoever can pass: the QB, or the second QB once he has it.
  const qb = sim.passer() ?? sim.qb();
  const speed = p.attrs.speed;
  if (!qb) return;
  const dOff = sim.field.dir(sim.setup.offense);
  if (sim.time < sim.rules.rushDelaySeconds) {
    const hold = vec(sim.setup.los + dOff * sim.rules.rushLineDistance, clamp(qb.pos.y, 10, 20));
    sim.drive(p, seek(p.pos, hold, 3, 3), 3, dt);
    return;
  }
  const aim = interceptPoint(p.pos, speed, qb.pos, qb.vel, 0.8);
  sim.drive(p, ...aroundScreens(sim, p, seek(p.pos, aim, speed, 8), speed), dt);
}

/**
 * Screens: an offensive screener standing in a defender's path makes him slow down and
 * go around (no contact). Returns the adjusted desired velocity and top speed.
 */
export function aroundScreens(sim: Simulation, p: Player, desired: { x: number; y: number }, speed: number): [{ x: number; y: number }, number] {
  const dl = len(desired);
  if (dl < 1e-3) return [desired, speed];
  const dir = scale(desired, 1 / dl);
  for (const o of sim.opponentsOf(p)) {
    if (o.route?.after !== 'screen' || o.diveTimer > 0) continue;
    const rel = sub(o.pos, p.pos);
    const dd = len(rel);
    const ahead = rel.x * dir.x + rel.y * dir.y;
    if (dd > 1.4 || ahead < -0.2) continue;
    // Step around him: sideways away from his side of the path, at reduced speed.
    const across = rel.x * -dir.y + rel.y * dir.x;
    const side = across >= 0 ? -1 : 1;
    const k = 1 - dd / 1.4;
    const steer = add(scale(dir, 1 - k), scale({ x: -dir.y * side, y: dir.x * side }, k * 1.2));
    const slow = speed * (1 - 0.45 * k) * Math.min(1, attrFactor(p.attrs.agility, ATTRIBUTE_EFFECTS.turnGrip));
    return [scale(steer, slow), slow];
  }
  return [desired, speed];
}

/** While the ball is in the air: break on it if reachable, otherwise close on receivers. */
export function runDefenseInFlight(sim: Simulation, p: Player, dt: number): void {
  const target = sim.ball.target;
  const speed = p.attrs.speed;
  if (p.reactTimer > 0) {
    runCoverage(sim, p, dt);
    return;
  }
  if (target && p.breakOnBall) {
    sim.drive(p, seek(p.pos, target, speed, 8), speed, dt);
    return;
  }
  const a = p.assignment;
  if (a?.kind === 'man') {
    const r = sim.byId(a.targetId);
    if (r) {
      // Trail him (no collisions hold anyone off): aware cover men stay tight and contest the catch.
      const gap = attrValue(p.attrs.awareness, ATTRIBUTE_EFFECTS.manTrailGap, 0.5);
      const off = sub(p.pos, r.pos);
      const od = len(off);
      const spot = od > gap ? add(r.pos, scale(off, gap / od)) : p.pos;
      sim.drive(p, seek(p.pos, spot, speed, 6), speed, dt);
      return;
    }
  }
  if (target) sim.drive(p, seek(p.pos, target, speed * 0.9, 3), speed, dt);
}

/** Chase the ball carrier using an intercept angle, then go for the flag. */
const lerpVec = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function runPursuit(sim: Simulation, p: Player, carrier: Player, dt: number): void {
  const speed = p.attrs.speed * sim.t.player.pursuitSpeedFactor;
  const close = dist(p.pos, carrier.pos) < 2.5;
  // Awareness: smart pursuers take a good angle, others chase where the carrier is.
  const lead = attrValue(p.attrs.awareness, ATTRIBUTE_EFFECTS.pursuitLead, 1);
  const aim = close ? carrier.pos : lerpVec(carrier.pos, interceptPoint(p.pos, speed, carrier.pos, carrier.vel), lead);
  const pursuers = sim.teammatesOf(p).filter((m) => m !== carrier);
  const desired = add(seek(p.pos, aim, speed, 10), scale(separation(p, pursuers, 1.6), 2));
  sim.drive(p, ...aroundScreens(sim, p, desired, speed), dt);
}
