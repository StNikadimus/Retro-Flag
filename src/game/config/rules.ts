/**
 * Football rules for RETRO FLAG.
 *
 * Based on official 5v5 non-contact flag football (NFL FLAG / USA Football style):
 * 30 x 70 yard field (50 yard playing field + two 10 yard end zones), every possession
 * starts on the offense's own 5, 3 downs to cross midfield, 3 more downs to score,
 * 7-second pass clock, rushers start 7 yards from the line of scrimmage, no-run zones
 * 5 yards before midfield and the goal line. See RULES.md for interpretations.
 *
 * All distances are in yards, all times in seconds. Every value can be changed here.
 */
export interface ConversionOption {
  points: number;
  /** Distance from the goal line the conversion is snapped from. */
  distance: number;
  label: string;
}

export interface RulesConfig {
  fieldLength: number;
  endZoneDepth: number;
  fieldWidth: number;
  /** Yards from the offense's own goal line where every possession starts. */
  possessionStartYard: number;
  /** Downs to reach midfield, then downs to score once past midfield. */
  downsPerSeries: number;
  noRunZoneDepth: number;
  passClockSeconds: number;
  rushLineDistance: number;
  /** Arcade addition: the rusher waits this long after the snap (rec-league "Mississippi count"). */
  rushDelaySeconds: number;
  /** Official rule: the QB may not run the ball across the line of scrimmage. */
  qbMayCrossLos: boolean;
  /**
   * House rule: on a designed QB run (QB RUN, OPTION RUN, QB SCRAMBLE) the QB may carry the ball
   * across the line. Runs are still not allowed in a no-run zone. Off = strict official rule.
   */
  designedQbRuns: boolean;
  touchdownPoints: number;
  safetyPoints: number;
  /** Points awarded to the defense for returning a conversion interception. */
  conversionReturnPoints: number;
  conversions: ConversionOption[];
  /** Periods in a game (4 quarters). */
  periods: number;
  /** Length of one period in game seconds. */
  periodLengthSeconds: number;
  /** Halftime comes after this period; the other period breaks just reset the clock. */
  halftimeAfter: number;
  /** Game seconds that pass per real second during a live play. */
  liveClockScale: number;
  runoffAfterPlay: number;
  runoffAfterIncomplete: number;
  /** If true, interceptions are returned live (a pick six scores). */
  interceptionReturns: boolean;
  /** 0..1, how good the simulated CPU offense is. */
  cpuDriveStrength: number;
  cpuSecondsPerPlay: number;
  /** Safety net: a play is whistled dead after this long. */
  maxPlaySeconds: number;
}

export const DEFAULT_RULES: RulesConfig = {
  fieldLength: 50,
  endZoneDepth: 10,
  fieldWidth: 30,
  possessionStartYard: 5,
  downsPerSeries: 3,
  noRunZoneDepth: 5,
  passClockSeconds: 7,
  rushLineDistance: 7,
  rushDelaySeconds: 1.6,
  qbMayCrossLos: false,
  designedQbRuns: true,
  touchdownPoints: 6,
  safetyPoints: 2,
  conversionReturnPoints: 2,
  conversions: [
    { points: 1, distance: 5, label: '1 PT (5 YD)' },
    { points: 2, distance: 12, label: '2 PT (12 YD)' },
  ],
  periods: 4,
  periodLengthSeconds: 120,
  halftimeAfter: 2,
  liveClockScale: 1,
  runoffAfterPlay: 15,
  runoffAfterIncomplete: 6,
  interceptionReturns: true,
  cpuDriveStrength: 0.5,
  cpuSecondsPerPlay: 25,
  maxPlaySeconds: 30,
};
