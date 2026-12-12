import { TUNING } from '../config/tuning';
import { clamp, dist, lerp, type Vec2, type Vec3 } from './math';

export interface ThrowPlan {
  vel: Vec3;
  target: Vec2;
  flightTime: number;
}

/**
 * Plans a throw from `from` (release point) so the ball comes down to catch height at `target`.
 * Longer throws are thrown harder and with more arc.
 */
/** `speedFactor` comes from the QB's throw power (1 = the base ball speed). */
export function planThrow(from: Vec3, target: Vec2, speedFactor = 1): ThrowPlan {
  const p = TUNING.pass;
  const d = Math.max(dist(from, target), 0.5);
  const hSpeed = lerp(p.minSpeed, p.maxSpeed, clamp(d / p.maxDistance, 0, 1)) * speedFactor;
  const t = Math.max(d / hSpeed, 0.25);
  const vz = (p.catchHeight - from.z + 0.5 * p.gravity * t * t) / t;
  return {
    vel: { x: ((target.x - from.x) / d) * hSpeed, y: ((target.y - from.y) / d) * hSpeed, z: vz },
    target: { x: target.x, y: target.y },
    flightTime: t,
  };
}

/** One integration step. The aim preview uses this exact function so it matches real flight. */
export function stepBall(pos: Vec3, vel: Vec3, dt: number): void {
  vel.z -= TUNING.pass.gravity * dt;
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
}

/** Samples a throw's trajectory until it hits the ground. */
export function sampleTrajectory(from: Vec3, plan: ThrowPlan, dt: number, every = 3): Vec3[] {
  const pos = { ...from };
  const vel = { ...plan.vel };
  const out: Vec3[] = [];
  for (let i = 0; i < 400 && pos.z > 0; i++) {
    stepBall(pos, vel, dt);
    if (i % every === 0) out.push({ ...pos });
  }
  return out;
}
