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
