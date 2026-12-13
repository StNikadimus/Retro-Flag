/**
 * Career balancing. Every career number lives here so it can be tuned in one
 * place: starting players, salary cap, draft stages, XP and levels.
 */

export const ATTR_KEYS = [
  'speed',
  'acceleration',
  'agility',
  'catching',
  'throwing',
  'throwPower',
  'awareness',
  'flagPulling',
  'stamina',
  'dipping',
] as const;
export type AttrKey = (typeof ATTR_KEYS)[number];

export const ATTR_LABELS: Record<AttrKey, { short: string; name: string }> = {
  speed: { short: 'SPD', name: 'Speed' },
  acceleration: { short: 'ACC', name: 'Acceleration' },
  agility: { short: 'AGI', name: 'Agility' },
  catching: { short: 'CTH', name: 'Catching' },
  throwing: { short: 'ACU', name: 'Throw accuracy' },
  throwPower: { short: 'PWR', name: 'Throw power' },
  awareness: { short: 'AWR', name: 'Awareness' },
  flagPulling: { short: 'PUL', name: 'Flag pulling' },
  stamina: { short: 'STA', name: 'Stamina' },
  dipping: { short: 'DIP', name: 'Dipping' },
};

/** Lineup spots the user's offense plays with, in the order they are filled. */
export const LINEUP_ROLES = ['QB', 'C', 'X', 'Y', 'Z'] as const;
export type LineupRole = (typeof LINEUP_ROLES)[number];
export const LINEUP_LABELS: Record<LineupRole, string> = { QB: 'QB', C: 'Center', X: 'WR left', Y: 'Slot', Z: 'WR right' };

/**
 * How much each attribute counts toward a player's overall rating, per position
 * group. Positions from the studio map to a group with POSITION_GROUP.
 */
export const OVERALL_WEIGHTS: Record<'passer' | 'receiver' | 'defender', Partial<Record<AttrKey, number>>> = {
  passer: { throwing: 0.3, throwPower: 0.2, awareness: 0.2, agility: 0.1, speed: 0.1, stamina: 0.1 },
  receiver: { catching: 0.3, speed: 0.25, agility: 0.15, acceleration: 0.15, dipping: 0.05, stamina: 0.1 },
  defender: { flagPulling: 0.3, speed: 0.2, awareness: 0.2, acceleration: 0.15, agility: 0.1, stamina: 0.05 },
};
export const POSITION_GROUP: Record<string, keyof typeof OVERALL_WEIGHTS> = {
  QB: 'passer',
  C: 'receiver',
  WR: 'receiver',
  SLOT: 'receiver',
  RB: 'receiver',
  TE: 'receiver',
  R: 'defender',
  CB: 'defender',
  S: 'defender',
  LB: 'defender',
};

/** Which roster positions fit which lineup spot best (first is best). */
export const ROLE_FIT: Record<LineupRole, string[]> = {
  QB: ['QB'],
  C: ['C', 'TE', 'RB', 'SLOT', 'WR'],
  X: ['WR', 'SLOT', 'TE', 'RB'],
  Y: ['SLOT', 'WR', 'RB', 'TE'],
  Z: ['WR', 'SLOT', 'TE', 'RB'],
};

/** Which roster positions fit which defensive spot (opponents are built from the Player Library). */
export const DEF_FIT: Record<'R' | 'CB1' | 'CB2' | 'S' | 'LB', string[]> = {
  R: ['R', 'LB'],
  CB1: ['CB', 'S'],
  CB2: ['CB', 'S'],
  S: ['S', 'CB', 'LB'],
  LB: ['LB', 'R', 'S'],
};

/**
 * Skill multiplier by how well a player fits a spot: his best fit's place in
 * the spot's list (0 = natural). A player who fits none of the listed
 * positions plays out of position and performs worse.
 */
export const POSITION_FIT = { natural: 1, close: 0.96, far: 0.92, outOfPosition: 0.82 };
/** Attributes the fit multiplier lowers (skills; raw speed is unchanged). */
export const FIT_ATTRS = ['catching', 'throwing', 'throwPower', 'awareness', 'flagPulling', 'agility'] as const;

export const CAREER_CONFIG = {
  /** Free players at the start of a career. */
  startingPlayers: 5,
  /** Players needed on the field. */
  lineupSize: 5,
  /** Starting players come from below this overall, so the best players stay in the draft. */
  startingMaxOverall: 72,

  salary: {
    /** In millions. */
    cap: 30,
    /** Salary = base + perOverall * (overall - floor) + perPotential * (potential overall - overall). */
    base: 0.6,
    floor: 40,
    perOverall: 0.11,
    perPotential: 0.05,
    min: 0.5,
    max: 9,
  },

  draft: {
    /** Picks per draft, used in any stage. Each player traded from the roster during the draft adds one. */
    picks: 1,
    /**
     * Stages in order. A player goes to the first stage whose rating range holds
     * his overall. `poolSize` caps how many players a stage shows, best first.
     */
    stages: [
      { id: 'elite', name: 'Elite players', blurb: 'The best players available. Highest ratings and the biggest salaries.', minOverall: 72, maxOverall: 99, poolSize: 12 },
      { id: 'competitive', name: 'Competitive players', blurb: 'Solid starters at fair salaries. Look for the strengths your roster lacks.', minOverall: 58, maxOverall: 71, poolSize: 12 },
      { id: 'development', name: 'Development players', blurb: 'Cheap players with room to grow. Check how high each one can go.', minOverall: 1, maxOverall: 57, poolSize: 12 },
    ],
    /**
     * Pick order inside each stage. 'you' is the user; other entries are league
     * teams that also pick. CPU teams only take players the stage can spare, so
     * they never leave you without a choice.
     */
    order: ['you', 'cpu', 'cpu'] as ('you' | 'cpu')[],
  },

  xp: {
    /** XP per stat. */
    perCompletion: 4,
    perPassYard: 0.25,
    perPassTd: 20,
    perInterceptionThrown: -6,
    perCatch: 6,
    perReceivingYard: 0.6,
    perYardAfterCatch: 0.3,
    /** Yards gained after taking a handoff. */
    perRushYard: 0.5,
    perTouchdown: 25,
    /** Your carrier makes a defender miss his flag grab. */
    perFlagDodge: 4,
    perFlagPull: 5,
    perInterception: 25,
    /** Everybody on the roster who played gets this. */
    perGamePlayed: 10,
    /** Bonus for every player when the team wins. */
    winBonus: 10,
    /** Most XP one stat type can give a player in one game (stops grinding one action). */
    capPerStat: 80,
    /** Most XP one player can earn in one game. */
    capPerGame: 200,
  },

  levels: {
    maxLevel: 20,
    /**
     * XP needed to go from level n to n+1: base * growth^(n-1), rounded.
     * Tuned so upgrades are regular but not automatic: a typical game gives
     * 60-120 XP, so early on 2-3 of the 5 starters level up per game, later 1-2.
     */
    base: 110,
    growth: 1.12,
    pointsPerLevel: 2,
  },

  upgrade: {
    /** Points per +1 to an attribute. Attributes above `expensiveFrom` cost more. */
    cost: 1,
    expensiveFrom: 80,
    expensiveCost: 2,
  },

  /** The scripted story event shown after the tutorial: last season's final table, before your team joined. */
  introLeague: {
    season: 'Last season',
    champion: 'Velenje Black Miners',
    /** Other league teams. Team Library teams are added from the player pool file. */
    teams: ['Velenje Black Miners', 'Celje Storm', 'Kranj Falcons', 'Koper Mariners', 'Maribor Wolves'],
    games: 10,
    seed: 2026,
  },

  /** Career opponents rotate through the league teams. */
  opponentStrength: { base: 0.35, perGame: 0.04, max: 0.85 },
};

export type DraftStageConfig = (typeof CAREER_CONFIG.draft.stages)[number];
