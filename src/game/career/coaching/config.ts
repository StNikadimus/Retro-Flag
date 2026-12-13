import type { DefenseCallName } from '../../sim/types';
import type { DefenseStyle, Growth, OffenseStyle, Philosophy, Trait } from './schema';

/**
 * Every coaching number in one place: coach levels and stars, play calling,
 * chemistry and training bonuses. Bonuses are kept small on purpose: coaching
 * tilts the odds and speeds development, it never replaces player ratings.
 */

/** How each offensive play attacks the defense. Values are 0..1 "fit" scores (tunable estimates). */
export const PLAY_PROFILES: Record<string, { depth: 'short' | 'medium' | 'deep'; vs: Record<DefenseCallName, number>; yac: number }> = {
  VERTS: { depth: 'deep', vs: { man: 0.5, cover2: 0.35 }, yac: 0.2 },
  SLANTS: { depth: 'short', vs: { man: 0.75, cover2: 0.45 }, yac: 0.7 },
  'CURL-FLAT': { depth: 'short', vs: { man: 0.4, cover2: 0.72 }, yac: 0.5 },
  SMASH: { depth: 'medium', vs: { man: 0.45, cover2: 0.72 }, yac: 0.35 },
  MESH: { depth: 'medium', vs: { man: 0.78, cover2: 0.5 }, yac: 0.8 },
};

/**
 * Runs (all RB handoffs: the QB never runs) and double QB plays. vs: fit against each defense;
 * needs: whose ability makes it work (speed: a fast RB for the edge; agility: a shifty RB for
 * the inside reads; qb2Arm: a receiver who can throw); short / long: fit on short and long
 * yardage (tunable estimates).
 */
export interface RunProfile {
  kind: 'run' | 'doubleQb';
  vs: Record<DefenseCallName, number>;
  needs: 'speed' | 'agility' | 'qb2Arm';
  short: number;
  long: number;
}
export const RUN_PROFILES: Record<string, RunProfile> = {
  'INSIDE HANDOFF': { kind: 'run', vs: { man: 0.6, cover2: 0.66 }, needs: 'agility', short: 0.95, long: 0.15 },
  'OUTSIDE HANDOFF': { kind: 'run', vs: { man: 0.52, cover2: 0.62 }, needs: 'speed', short: 0.5, long: 0.3 },
  'SWEEP HANDOFF': { kind: 'run', vs: { man: 0.56, cover2: 0.6 }, needs: 'speed', short: 0.4, long: 0.35 },
  'COUNTER HANDOFF': { kind: 'run', vs: { man: 0.66, cover2: 0.54 }, needs: 'agility', short: 0.6, long: 0.3 },
  'DELAYED HANDOFF': { kind: 'run', vs: { man: 0.62, cover2: 0.56 }, needs: 'agility', short: 0.45, long: 0.4 },
  'DOUBLE QB': { kind: 'doubleQb', vs: { man: 0.6, cover2: 0.55 }, needs: 'qb2Arm', short: 0.2, long: 0.8 },
  'DOUBLE QB WIDE': { kind: 'doubleQb', vs: { man: 0.55, cover2: 0.6 }, needs: 'qb2Arm', short: 0.2, long: 0.8 },
};

/** CPU offense concepts in simulated drives, and how each defense call fares against them. */
export type CpuConcept = 'quick' | 'intermediate' | 'deep';
export type CpuCoverage = 'man' | 'zone' | 'blitz' | 'robber';
export const CPU_CONCEPTS: CpuConcept[] = ['quick', 'intermediate', 'deep'];
/**
 * Effect of our coverage on one CPU play, by concept. stop: added to the chance
 * the play goes nowhere; int: added interception chance; gain: yards multiplier;
 * big: added big-play chance.
 */
export const COVERAGE_MATCHUP: Record<CpuCoverage, Record<CpuConcept, { stop: number; int: number; gain: number; big: number }>> = {
  man: { quick: { stop: -0.075, int: 0, gain: 1.05, big: 0 }, intermediate: { stop: 0.005, int: 0, gain: 0.95, big: 0 }, deep: { stop: -0.005, int: 0.004, gain: 1, big: 0.02 } },
  zone: { quick: { stop: 0.005, int: 0, gain: 0.9, big: -0.02 }, intermediate: { stop: -0.065, int: 0, gain: 1.05, big: 0 }, deep: { stop: 0.005, int: 0.004, gain: 0.9, big: -0.04 } },
  blitz: { quick: { stop: -0.105, int: 0, gain: 1.1, big: 0.03 }, intermediate: { stop: 0.045, int: 0, gain: 0.9, big: 0.02 }, deep: { stop: 0.075, int: 0.004, gain: 1, big: 0.05 } },
  robber: { quick: { stop: -0.045, int: 0.009, gain: 1, big: 0 }, intermediate: { stop: -0.015, int: 0.019, gain: 1, big: 0.02 }, deep: { stop: -0.075, int: 0.004, gain: 1.05, big: 0.04 } },
};

export const COACHING_CONFIG = {
  levels: {
    maxLevel: 30,
    /** XP from level n to n+1: base * growth^(n-1). */
    base: 90,
    growth: 1.16,
    /** First level of each star rating (index 0 = 1 star). A coach never passes his ceiling. */
    starLevels: [1, 6, 12, 19, 26],
    growthRate: { slow: 0.75, normal: 1, fast: 1.3 } as Record<Growth, number>,
  },

  /** Coach XP from one match, by role. */
  xp: {
    hc: { played: 12, win: 30, tie: 15, perPointMargin: 0.6, maxMarginXp: 20 },
    oc: { perGoodCall: 4, perTouchdown: 8, perExplosive: 3 },
    dc: { perStop: 14, perInterception: 16, perGoodCall: 2, perTouchdownAllowed: -4 },
    /** One coach in several roles: best role counts fully, the others at this share. */
    multiRoleShare: 0.4,
    capPerMatch: 140,
  },

  /** Specialty proficiency growth. */
  specialty: {
    /** Specialty XP needed for each level-up (index 0 = 1->2). */
    xpPerLevel: [120, 260, 450, 700],
    /** Share of the bonus XP a specialty gives players that comes back as specialty XP. */
    fromTraining: 0.6,
    /** Specialty XP from on-field success in the coach's area (per stop / good call). */
    fromPlay: 3,
  },

  playcalling: {
    /** Chance to read the defense right before the snap: base + per star; chemistry and traits add. */
    readBase: 0.15,
    readPerStar: 0.11,
    readMax: 0.85,
    /** Random noise on play scores: big for weak coaches, small (never zero) for elite ones. */
    noiseMax: 0.55,
    noiseMin: 0.08,
    /** How strongly a coach's style pulls toward his favourite plays. */
    styleWeight: 0.35,
    matchupWeight: 0.6,
    situationWeight: 0.35,
    personnelWeight: 0.2,
    repeatPenalty: 0.25,
    /** Runs and double QB plays an OC knows: this many plus his stars (the rest of his style's run book stays closed). */
    runPlaysBase: 2,
    /** In-game learning from results: per success / failure of a play, scaled by skill. */
    adaptStep: 0.12,
    /** Plays the coach knows from level 1, by style; the rest unlock at `unlockLevels`. */
    unlockLevels: [4, 9],
  },

  /** The CPU opponent's own defensive coach (opponent strength scales it). */
  opponent: { manRateMin: 0.3, manRateMax: 0.7, adaptBase: 0.05, adaptPerStrength: 0.25 },

  /** Simulated CPU drives: your DC's read of the CPU offense. */
  drive: { readBase: 0.15, readPerStar: 0.1, readMax: 0.8, styleWeight: 0.3, noiseMax: 0.5, noiseMin: 0.08 },

  chemistry: {
    /** Same person in two roles: they agree with themselves, but stretch thin. */
    selfPair: 78,
    base: 50,
    philosophy: { same: 12, balancedWithAny: 6, opposite: -6 },
    /** Specialties that cover different areas complement each other. */
    complement: 6,
    overlapPerShared: -2,
    perStarAverage: 2,
    /** Pair weights in the overall score. */
    weights: { hcOc: 0.4, hcDc: 0.4, ocDc: 0.2 },
    /** Effects at chemistry 100 (negative at 0, linear between). */
    readBonus: 0.08,
    noiseCut: 0.2,
    trainingBonus: 0.08,
  },

  training: {
    /** Bonus share of a player's match XP per specialty level (index 0 = level 1). */
    perLevel: [0.04, 0.07, 0.1, 0.13, 0.16],
    /** Multiplier by coach stars (index 0 = 1 star). */
    starMultiplier: [0.7, 0.85, 1, 1.15, 1.3],
    perCoachLevel: 0.005,
    /** A coach doing two jobs has less time for each. */
    multiRoleFocus: 0.85,
    /** Fit floor for attributes outside a player's position group. */
    positionFitFloor: 0.15,
    /** Share a player outside a specialty's position groups still gets (e.g. a receiver from a DC drill). */
    offGroupShare: 0.25,
    /** Most bonus XP coaching can add, as a share of the player's own match XP. */
    maxBonusShare: 0.4,
    /** Focused-training progress per +1 to an attribute (bonus XP turns into this progress). */
    progressPerPoint: 100,
  },

  /** Small effects of personality traits. */
  traits: {
    analytical: { read: 0.06 },
    disciplinarian: { noise: -0.06 },
    innovator: { learn: 0.15, repeat: 0.1 },
    oldSchool: { adapt: -0.4, repeat: -0.1 },
    motivator: { training: 0.06 },
    calm: { noise: -0.03 },
    fiery: { noise: 0.04 },
    playersCoach: {},
  } as Record<Trait, { read?: number; noise?: number; learn?: number; adapt?: number; repeat?: number; training?: number }>,

  /** Personality pairs that clash or click (order does not matter). */
  traitPairs: [
    { a: 'fiery', b: 'fiery', v: -10 },
    { a: 'fiery', b: 'calm', v: 8 },
    { a: 'disciplinarian', b: 'playersCoach', v: -4 },
    { a: 'innovator', b: 'oldSchool', v: -8 },
    { a: 'analytical', b: 'innovator', v: 6 },
    { a: 'motivator', b: 'analytical', v: 5 },
    { a: 'playersCoach', b: '*', v: 4 },
  ] as { a: Trait; b: Trait | '*'; v: number }[],

  /** Plays each offensive style knows from the start (others unlock with level), and its depth taste. */
  offenseStyles: {
    balanced: {
      core: ['SLANTS', 'CURL-FLAT', 'SMASH'],
      taste: { short: 0.5, medium: 0.5, deep: 0.5 },
      runTaste: 0.45,
      runBook: ['INSIDE HANDOFF', 'OUTSIDE HANDOFF', 'SWEEP HANDOFF', 'COUNTER HANDOFF', 'DOUBLE QB', 'DELAYED HANDOFF', 'DOUBLE QB WIDE'],
    },
    deep: {
      core: ['VERTS', 'SMASH', 'SLANTS'],
      taste: { short: 0.2, medium: 0.5, deep: 1 },
      runTaste: 0.2,
      runBook: ['DOUBLE QB', 'DELAYED HANDOFF', 'SWEEP HANDOFF', 'DOUBLE QB WIDE', 'INSIDE HANDOFF', 'OUTSIDE HANDOFF', 'COUNTER HANDOFF'],
    },
    short: {
      core: ['SLANTS', 'CURL-FLAT', 'MESH'],
      taste: { short: 1, medium: 0.5, deep: 0.1 },
      runTaste: 0.45,
      runBook: ['INSIDE HANDOFF', 'COUNTER HANDOFF', 'OUTSIDE HANDOFF', 'SWEEP HANDOFF', 'DELAYED HANDOFF', 'DOUBLE QB', 'DOUBLE QB WIDE'],
    },
    pass: {
      core: ['VERTS', 'SMASH', 'MESH'],
      taste: { short: 0.4, medium: 0.8, deep: 0.7 },
      runTaste: 0.2,
      runBook: ['DELAYED HANDOFF', 'DOUBLE QB', 'INSIDE HANDOFF', 'SWEEP HANDOFF', 'DOUBLE QB WIDE', 'COUNTER HANDOFF', 'OUTSIDE HANDOFF'],
    },
    creative: {
      core: ['MESH', 'SMASH', 'VERTS'],
      taste: { short: 0.5, medium: 0.6, deep: 0.5 },
      runTaste: 0.5,
      runBook: ['DOUBLE QB', 'COUNTER HANDOFF', 'DOUBLE QB WIDE', 'DELAYED HANDOFF', 'SWEEP HANDOFF', 'OUTSIDE HANDOFF', 'INSIDE HANDOFF'],
    },
    ground: {
      core: ['MESH', 'SLANTS', 'CURL-FLAT'],
      taste: { short: 0.9, medium: 0.5, deep: 0.1 },
      runTaste: 0.85,
      runBook: ['INSIDE HANDOFF', 'SWEEP HANDOFF', 'OUTSIDE HANDOFF', 'COUNTER HANDOFF', 'DELAYED HANDOFF', 'DOUBLE QB', 'DOUBLE QB WIDE'],
    },
  } as Record<OffenseStyle, { core: string[]; taste: Record<'short' | 'medium' | 'deep', number>; runTaste: number; runBook: string[] }>,

  /** Coverages each defensive style knows from the start, and its preference. Unlocks follow `playcalling.unlockLevels`. */
  defenseStyles: {
    balanced: { core: ['man', 'zone'], taste: { man: 0.5, zone: 0.5, blitz: 0.3, robber: 0.3 } },
    man: { core: ['man', 'blitz'], taste: { man: 1, zone: 0.3, blitz: 0.5, robber: 0.3 } },
    zone: { core: ['zone', 'robber'], taste: { man: 0.3, zone: 1, blitz: 0.2, robber: 0.5 } },
    aggressive: { core: ['blitz', 'man'], taste: { man: 0.5, zone: 0.2, blitz: 1, robber: 0.3 } },
    ballhawk: { core: ['robber', 'zone'], taste: { man: 0.3, zone: 0.5, blitz: 0.2, robber: 1 } },
  } as Record<DefenseStyle, { core: CpuCoverage[]; taste: Record<CpuCoverage, number> }>,

  philosophyLabel: { offense: 'offense', defense: 'defense', balanced: 'balance' } as Record<Philosophy, string>,
};

export const ALL_COVERAGES: CpuCoverage[] = ['man', 'zone', 'blitz', 'robber'];
export const COVERAGE_LABEL: Record<CpuCoverage, string> = { man: 'Man', zone: 'Zone', blitz: 'Blitz', robber: 'Robber' };
