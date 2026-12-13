import type { Attributes } from '../sim/types';

/**
 * Attribute → gameplay. Every effect a player attribute has on the field is set
 * here, in one place, so balance can be tuned without hunting multipliers.
 *
 * Career ratings (1..99) become simulation values in `toSimAttributes`
 * (career.ts): speed in yards/s, acceleration in yards/s², everything else 0..1.
 * A `[lo, hi]` pair maps 0 → lo and 1 → hi. Attributes missing on a player (the
 * built-in exhibition teams) give factor 1, so exhibition play is unchanged.
 */
export const ATTRIBUTE_EFFECTS = {
  /** Top running speed, yards/s, for rating 0..100. 30 ≈ 5.8, 50 ≈ 6.5, 70 ≈ 7.2, 90 ≈ 7.9. */
  speed: [4.75, 8.25] as const,
  /** Acceleration, yards/s². 30 ≈ 14 (≈0.5 s to top speed), 90 ≈ 22 (≈0.35 s). */
  acceleration: [10, 24] as const,

  /** Agility: how much of the acceleration can be used sideways when changing direction (AI players). */
  turnGrip: [0.45, 1.2] as const,
  /** Agility: user-controlled side-step speed. */
  lateralSpeed: [0.85, 1.15] as const,
  /** Agility: spin-move cooldown (lower is better) and how far the spin shifts the carrier. */
  spinCooldown: [1.2, 0.8] as const,
  spinJink: [0.75, 1.2] as const,

  /** Awareness: route precision. How far from a cut a receiver starts turning (yards); sloppy runners round routes off. */
  routeCutRadius: [1.7, 0.6] as const,
  /** Awareness: defender reaction delay to a throw (seconds) and man-coverage lag. */
  throwReaction: [0.4, 0.1] as const,
  manLag: [1.4, 0.4] as const,
  /** Awareness: man-coverage cushion factor; aware cover men play tighter. */
  manCushion: [1.35, 0.8] as const,
  /** Awareness: yards a man-cover defender trails his receiver while the ball is in the air; aware ones stay tight and contest the catch. */
  manTrailGap: [0.9, 0.05] as const,
  /** Awareness: how far ahead a pursuer leads the carrier (intercept angle), 0..1 of full lead. */
  pursuitLead: [0.35, 1] as const,
  /** Awareness: interception chance factor (reading the throw). */
  interceptRead: [0.6, 1.15] as const,

  /**
   * Throw power: longest throw (factor on pass.maxDistance, 42 yards) and ball speed.
   * Rating 30 ≈ 26 yd, 50 ≈ 32 yd, 70 ≈ 39 yd, 90 ≈ 45 yd, 99 ≈ 48 yd.
   */
  throwDistance: [0.4, 1.15] as const,
  throwSpeed: [0.85, 1.15] as const,
  /**
   * Throw accuracy: radius of the landing circle around the aim point (the yellow aim
   * circle). The ball lands anywhere inside it. Radius = base + per yard of throw;
   * pressure and tiredness add to it. For accuracy 0..1:
   * rating 40 ≈ 1.7 yd at 20 yards, rating 90 ≈ 0.7 yd.
   */
  throwScatterBase: [0.5, 0.15] as const,
  throwScatter: [0.1, 0.015] as const,
  /** Pressure: a defender within this many yards of the QB at release adds scatter. */
  pressureRadius: 3.5,
  /** Extra scatter per yard of throw at full pressure, scaled by (1 - poise). Poise comes from awareness. */
  pressureScatter: 0.08,
  pressurePoise: [0, 0.7] as const,

  /** Catching: chance factor on contested balls (a defender close). Good hands hold on better. */
  contestedHands: [1.4, 0.6] as const,

  /** Handoffs. QB awareness: how quick and clean the exchange is (factor on its length). */
  handoffTiming: [1.4, 0.75] as const,
  /** Runner awareness: how sharply he comes back to the QB (factor on his approach speed). */
  handoffApproach: [0.82, 1.02] as const,
  /** Runner hands (catching): factor on the fumble chance. QB awareness: poise with a defender close. */
  handoffSecurity: [1.8, 0.35] as const,
  handoffPoise: [0, 0.7] as const,
  /** Defender awareness: how long he needs to read the handoff and chase the runner (seconds). */
  runRead: [0.55, 0.15] as const,

  /** Stamina: how fast dipping drains energy. Dipping skill: how well a dip protects the flags. */
  dipDrain: [1.25, 0.75] as const,
  dipProtect: [1.3, 0.7] as const,

  /** Flag pulling: reach of the grab, factor on the base reach. */
  pullReach: [0.85, 1.1] as const,

  /**
   * Your lineup on defense during the opponent's simulated drives (0..1 team averages,
   * 0.5 = no change): better flag pullers stop more plays, aware players read more
   * throws, fast players give up fewer yards.
   */
  cpuDriveDefense: { stopPerPulling: 0.12, stopPerAwareness: 0.06, intPerAwareness: 0.03, gainPerSpeed: 0.25 },

  /** Stamina: yards a player can run before fully tired, and how much fatigue costs at most. */
  fatigue: {
    capacityYards: [110, 280] as const,
    /** Fraction of fatigue kept from one play to the next (the rest recovers). */
    keepBetweenPlays: 0.72,
    /** Extra recovery at a quarter break; halftime recovers fully. */
    keepAtQuarterBreak: 0.4,
    /** At full fatigue: speed, acceleration and agility factor, and extra throw scatter. */
    maxSpeedLoss: 0.12,
    maxAgilityLoss: 0.15,
    maxScatter: 0.03,
  },
} as const;

/** Maps an optional 0..1 attribute onto [lo, hi]; missing → 1 (no effect). */
export function attrFactor(v: number | undefined, range: readonly [number, number]): number {
  if (v === undefined) return 1;
  const x = Math.max(0, Math.min(1, v));
  return range[0] + (range[1] - range[0]) * x;
}

/** Maps a 0..1 attribute onto [lo, hi]; missing → `fallback` (in the same units). */
export function attrValue(v: number | undefined, range: readonly [number, number], fallback: number): number {
  if (v === undefined) return fallback;
  const x = Math.max(0, Math.min(1, v));
  return range[0] + (range[1] - range[0]) * x;
}

/** A rating (0..100) on one of the unit ranges above. */
export const fromRating = (rating: number, range: readonly [number, number]): number => {
  const x = Math.max(0.01, Math.min(1, rating / 100));
  return range[0] + (range[1] - range[0]) * x;
};

/** Fatigue a run of `yards` adds for a player with this stamina (0..1). */
export function fatigueFor(yards: number, stamina: number): number {
  const cap = attrValue(stamina, ATTRIBUTE_EFFECTS.fatigue.capacityYards, 200);
  return yards / cap;
}

/** A player's attributes with fatigue (0..1) applied. Players without stamina (built-in teams) never tire. */
export function withFatigue(a: Attributes, fatigue: number): Attributes {
  if (a.stamina === undefined || fatigue <= 0) return a;
  const f = Math.min(1, fatigue);
  const F = ATTRIBUTE_EFFECTS.fatigue;
  return {
    ...a,
    speed: a.speed * (1 - F.maxSpeedLoss * f),
    accel: a.accel * (1 - F.maxSpeedLoss * f),
    agility: a.agility === undefined ? undefined : a.agility * (1 - F.maxAgilityLoss * f),
    fatigue: f,
  };
}
