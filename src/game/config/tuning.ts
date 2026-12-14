/**
 * Gameplay feel / physics tuning. Speeds in yards per second, distances in yards.
 * Gesture thresholds live in src/game/input/GestureRecognizer.ts (DEFAULT_GESTURES).
 */
export const TUNING = {
  /** Global pace: 1 = real-time simulation, lower = slower, more readable play. */
  gameSpeed: 0.62,
  stepHz: 60,
  player: {
    /** Speed the QB drifts forward at while holding the ball ("automatic forward running"). */
    qbPocketSpeed: 1.4,
    /** Drawn QB movement (rollouts, bootlegs): his speed along the path, as a share of his top speed. */
    qbPathSpeedFactor: 0.7,
    qbLateralSpeed: 4.8,
    /** QB stops automatically this far behind the line of scrimmage. */
    qbStopBeforeLos: 1.0,
    carrierLateralSpeed: 5.4,
    lateralAccel: 30,
    separationRadius: 1.0,
    /** Players push each other apart when they touch. Off: players pass through each other and never get stuck. */
    collisions: false,
    presnapJogSpeed: 9,
    /** Ball carriers run slower than their top route speed (carrying the ball). */
    carrierSpeedFactor: 0.84,
    /** Speed factor for the first moment after a catch while the receiver secures the ball. */
    catchSlowdown: 0.45,
    /** Defenders chasing the ball carrier get a small burst. */
    pursuitSpeedFactor: 1.2,
  },
  dip: {
    maxEnergy: 1,
    drainPerSec: 0.5,
    regenPerSec: 0.3,
    regenDelay: 0.4,
    minToStart: 0.12,
    speedFactor: 0.82,
    /** Multiplier applied to a defender's flag-pull chance while the carrier dips. */
    pullChanceFactor: 0.5,
  },
  spin: {
    duration: 0.42,
    cooldown: 1.4,
    speedBoost: 1.15,
    jinkYards: 1.6,
    pullChanceFactor: 0.4,
  },
  pass: {
    minSpeed: 15,
    maxSpeed: 27,
    maxDistance: 42,
    gravity: 22,
    releaseHeight: 2.0,
    catchHeight: 1.4,
    /** Horizontal reach for catching the ball. */
    reachRadius: 1.05,
    /** A ball higher than this sails over a player's hands. */
    reachHeightMax: 2.5,
    /** Drag distance (CSS px) to throw distance (yards). */
    aimYardsPerPx: 0.17,
    snapTime: 0.28,
  },
  playCalling: {
    /** Share of called plays that are run plays (the rest are pass plays), where a run is legal. */
    runShare: 0.4,
  },
  handoff: {
    /** Farthest a teammate can be from the QB to be offered a handoff (yards). */
    maxRange: 12,
    /** A teammate this many yards past the line of scrimmage can still come back for it. */
    maxPastLos: 5,
    /** The exchange starts when the runner is this close to his meeting spot beside the QB. */
    exchangeRange: 1.1,
    /**
     * A handoff is a short flick, not a touch: once the runner is this close to the QB the ball
     * is tossed to him while he keeps running at full speed.
     */
    flickRange: 3,
    /** Meeting spot: this far beside the QB, and this far ahead of him. */
    meetSide: 0.85,
    meetAhead: 0.35,
    /** Base length of the exchange (the ball's short flick to the runner), seconds. Scaled by QB awareness. */
    exchangeTime: 0.16,
    /** How fast the QB steps toward the runner while waiting. */
    qbStepSpeed: 2.4,
    /** The runner's speed while taking the ball: he takes it on the move, but stays beside the QB. */
    exchangeRunSpeed: 5,
    /** Run plays: no handoff by this many seconds after the snap means it failed (the QB plays on). */
    autoGiveUp: 3.2,
    /** Double QB plays: the QB passes back to the second QB once he is this many yards behind him... */
    autoPitchBehind: 0.6,
    /** ...and no sooner than this after the snap (the QB has the ball in his hands). */
    autoPitchTime: 0.25,
    /** The AI's double QB plays: after the second QB's full drop, and no sooner than this. */
    aiAutoPitchTime: 1.4,
    /** Gives up if the runner has not reached the QB after this long. */
    approachTimeout: 2.6,
    /** Fumbled exchange: base chance, plus up to this much with a defender on the QB. */
    fumbleBase: 0.02,
    fumblePressure: 0.08,
  },
  dive: {
    /** A player dives only in the last moment: when the ball arrives within this many seconds and is just out of reach. */
    leadTime: 0.2,
    /** Furthest gap (yards) between the player and the ball that a dive can close. */
    maxGap: 2.2,
    /** Share of a player's top speed counted as reachable on foot; balls he can run to are caught standing, not dived for. */
    runReach: 0.9,
    airTime: 0.45,
    groundTime: 0.6,
    maxSpeed: 10,
    /** Catch reach while flying through the air. */
    reach: 1.7,
    /** Catches are harder while diving. */
    catchFactor: 0.8,
    /** Chance a defender lays out to break up / intercept a pass he is breaking on. */
    defenderChance: 0.6,
  },
  catching: {
    base: 0.98,
    /** A short backward pass (double QB pitch) is an easy toss: this share of the usual drop chance remains. */
    pitchDropShare: 0.35,
    /**
     * Catch chance scales from `floor` (a 0-rated catcher) to 1 (a 100-rated
     * catcher): weaker hands still catch most open balls, just fewer of them.
     */
    floor: 0.7,
    /** How much a ball at the edge of the reach is harder to hold (0 = no effect). */
    edgePenalty: 0.15,
    contestRadius: 1.1,
    contestedPenalty: 0.18,
    interceptBase: 0.32,
    /** A defender who gets to the ball first and does not intercept knocks it down this often. */
    deflectBase: 0.15,
  },
  flag: {
    reach: 1.1,
    baseChance: 0.7,
    cooldown: 0.55,
    stumbleTime: 0.4,
    stumbleSpeedFactor: 0.35,
  },
  ai: {
    manReactionTau: 0.22,
    manCushionStart: 3.5,
    manCushionMin: 1.8,
    zoneBackpedalTime: 1.2,
    /** Man coverage on a player in the backfield (runner, second QB): yards off the line the cover man waits. */
    backfieldReadDepth: 4,
    receiverSitSpeed: 3.5,
    escortSpeedFactor: 0.85,
  },
  lateral: {
    swipeYardsPerPx: 0.05,
    minSwipeYards: 2.5,
    maxSwipeYards: 9,
    steerYardsPerPx: 0.06,
  },
  camera: {
    /** Yards visible above / below the field: the whole width fits, plus a strip of the stands above the top sideline. */
    marginTop: 6.6,
    marginBottom: 1.2,
    lookahead: 7,
    smoothing: 4,
  },
  deadBallDelay: 1.3,
} as const;

export type Tuning = typeof TUNING;
