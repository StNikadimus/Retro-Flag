import { add, dist, len, scale, sub, vec, type Vec2 } from '../sim/math';
import type { Player } from '../sim/types';

/** Desired velocity toward `target`, slowing down when close (arrive behaviour). */
export function seek(from: Vec2, target: Vec2, speed: number, arriveGain = 4): Vec2 {
  const d = sub(target, from);
  const l = len(d);
  if (l < 1e-3) return vec();
  const s = Math.min(speed, l * arriveGain);
  return scale(d, s / l);
}

/** Point where a chaser running at `chaserSpeed` can meet a target moving with `targetVel`. */
export function interceptPoint(chaserPos: Vec2, chaserSpeed: number, targetPos: Vec2, targetVel: Vec2, maxLead = 1.6): Vec2 {
  let t = dist(chaserPos, targetPos) / Math.max(chaserSpeed, 0.1);
  let p = targetPos;
  for (let i = 0; i < 4; i++) {
    const lead = Math.min(t, maxLead);
    p = add(targetPos, scale(targetVel, lead));
    t = dist(chaserPos, p) / Math.max(chaserSpeed, 0.1);
  }
  return p;
}

/** Push-away vector from nearby players (0 when nobody is within `radius`). */
export function separation(p: Player, others: Player[], radius: number): Vec2 {
  let out = vec();
  for (const o of others) {
    if (o === p) continue;
    const d = sub(p.pos, o.pos);
    const l = len(d);
    if (l > 0.001 && l < radius) out = add(out, scale(d, (radius - l) / (radius * l)));
  }
  return out;
}
