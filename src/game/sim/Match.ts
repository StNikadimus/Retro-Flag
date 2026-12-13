import type { ConversionOption, RulesConfig } from '../config/rules';
import { Field } from './field';
import { TUNING } from '../config/tuning';
import { clamp } from './math';
import { Rng } from './rng';
import { TEAMS } from './teams';
import type { DefenseCallName, PlayCall, PlayResult, PlaySetup } from './types';

export type NextStep = 'presnap' | 'conversion' | 'cpuDrive' | 'halftime' | 'final';
export type Tone = 'good' | 'bad' | 'neutral';

export interface PlayOutcome {
  title: string;
  detail: string;
  tone: Tone;
  next: NextStep;
}

export interface DriveSummary {
  title: string;
  lines: string[];
  tone: Tone;
  next: NextStep;
  /** How the CPU possession ended, and how many plays it ran (for career defensive stats). */
  outcome: 'td' | 'int' | 'downs' | 'clock';
  plays: number;
}

/**
 * Optional coaching hook for simulated CPU possessions: called once per CPU
 * play, it returns small adjustments from your defensive call. Without it the
 * drive is simulated exactly as before.
 */
export interface CpuPlayAdjust {
  stop: number;
  int: number;
  gain: number;
  big: number;
}
export interface CpuDriveDefense {
  play(ctx: { down: number; toGo: number; toGoal: number; clock: number }): CpuPlayAdjust;
  /** The drive's end, so the coach can learn and be credited. */
  end(outcome: DriveSummary['outcome'], plays: number): void;
}

const ordinal = (n: number): string => ['1ST', '2ND', '3RD', '4TH', '5TH'][n - 1] ?? `${n}TH`;
export const formatClock = (s: number): string => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * Game state outside a single play: score, clock, downs, possession and the
 * simulated CPU possessions. The user always has the ball in live play; CPU
 * drives are simulated (see RULES.md).
 */
export class Match {
  readonly field: Field;
  homeScore = 0;
  awayScore = 0;
  half = 1;
  clock: number;
  los = 0;
  lineToGain = 0;
  down = 1;
  conversion: ConversionOption | null = null;
  playCount = 0;
  /** Opponent name used in drive summaries (career games set their own). */
  awayName = TEAMS.away.name;
  /** Home has the ball first in the first half (coin toss); the other team starts the second half. */
  homeBallFirst = true;

  constructor(
    readonly rules: RulesConfig,
    private rng: Rng,
  ) {
    this.field = new Field(rules);
    this.clock = rules.periodLengthSeconds;
    this.startHomeDrive();
  }

  get isOver(): boolean {
    return this.half > this.rules.periods;
  }

  startHomeDrive(): void {
    this.conversion = null;
    this.los = this.field.toWorldX('home', this.rules.possessionStartYard);
    this.lineToGain = this.field.midfield;
    this.down = 1;
  }

  startConversion(opt: ConversionOption): void {
    this.conversion = opt;
    this.los = this.field.attackGoal('home') - this.field.dir('home') * opt.distance;
    this.lineToGain = this.field.attackGoal('home');
    this.down = 1;
  }

  /** The coin toss result: who has the ball first and which way home attacks in the first half. */
  setKickoff(homeBallFirst: boolean, homeDir: 1 | -1): void {
    this.homeBallFirst = homeBallFirst;
    this.field.homeDir = homeDir;
    this.startHomeDrive();
  }

  /** After halftime: the first period of the second half. The teams switch ends. */
  startSecondHalf(): void {
    this.half = this.rules.halftimeAfter + 1;
    this.clock = this.rules.periodLengthSeconds;
    this.field.homeDir = this.field.homeDir === 1 ? -1 : 1;
    this.startHomeDrive();
  }

  /** True when the game stops after period `q` (halftime or the end). */
  private breaksAfter(q: number): boolean {
    return q === this.rules.halftimeAfter || q >= this.rules.periods;
  }

  /** Game seconds left before the next stop (halftime or the end), across quarter breaks. */
  private secondsToBreak(): number {
    let t = this.clock;
    for (let q = this.half; !this.breaksAfter(q); q++) t += this.rules.periodLengthSeconds;
    return t;
  }

  /** Runs the clock; a quarter that ends without a break rolls into the next one. */
  private spend(seconds: number): void {
    let t = seconds;
    while (t > this.clock && !this.breaksAfter(this.half)) {
      t -= this.clock;
      this.half++;
      this.clock = this.rules.periodLengthSeconds;
    }
    this.clock = Math.max(0, this.clock - t);
  }

  /** What follows when the clock reaches 0: halftime, the end, or (between quarters) the next period. */
  private atZero(next: NextStep): NextStep {
    if (this.clock > 0) return next;
    if (this.half >= this.rules.periods) return 'final';
    if (this.half === this.rules.halftimeAfter) return 'halftime';
    this.half++;
    this.clock = this.rules.periodLengthSeconds;
    return next;
  }

  tick(liveSeconds: number): void {
    this.clock = Math.max(0, this.clock - liveSeconds * this.rules.liveClockScale);
  }

  /** Your offense may run from the current line of scrimmage (it is not inside a no-run zone). */
  runAllowed(): boolean {
    const L = this.los;
    const d = this.field.dir('home');
    return !this.field.noRunZones('home').some(([a, b]) => (d > 0 ? L >= a && L < b : L > a && L <= b));
  }

  /** `defenseCall` comes from the opponent's coach in career games; otherwise a coin flip. */
  setupFor(playCall: PlayCall, seed: number, defenseCall?: DefenseCallName): PlaySetup {
    defenseCall ??= this.rng.chance(0.5) ? 'man' : 'cover2';
    return {
      los: this.los,
      lineToGain: this.lineToGain,
      offense: 'home',
      playCall,
      defenseCall,
      isConversion: this.conversion !== null,
      seed,
      down: this.down,
      homeDir: this.field.homeDir,
    };
  }

  downText(): string {
    if (this.conversion) return `${this.conversion.points}-PT TRY`;
    const goal = this.field.attackGoal('home');
    if (this.lineToGain === goal) return `${ordinal(this.down)} & GOAL`;
    const yards = Math.max(1, Math.ceil((this.lineToGain - this.los) * this.field.dir('home')));
    return `${ordinal(this.down)} & ${yards}`;
  }

  ballOnText(): string {
    const y = Math.round(this.field.yardsFromOwnGoal('home', this.los));
    const half = this.field.playLength / 2;
    if (y === half) return 'MIDFIELD';
    return y < half ? `OWN ${y}` : `OPP ${this.field.playLength - y}`;
  }

  /** Applies a finished play to the game state. */
  resolve(r: PlayResult): PlayOutcome {
    const f = this.field;
    const rules = this.rules;
    this.playCount++;
    const stopped = r.kind === 'incomplete' || r.kind === 'passClock' || r.kind === 'illegalRun';
    this.spend(stopped ? rules.runoffAfterIncomplete : rules.runoffAfterPlay);

    if (this.conversion) {
      const conv = this.conversion;
      this.conversion = null;
      if (r.kind === 'touchdown' && r.team === 'home') {
        this.homeScore += conv.points;
        return this.finish({ title: 'CONVERSION GOOD!', detail: `+${conv.points} ${conv.points === 1 ? 'POINT' : 'POINTS'}`, tone: 'good', next: 'cpuDrive' });
      }
      if (r.kind === 'touchdown' && r.intercepted) {
        this.awayScore += rules.conversionReturnPoints;
        return this.finish({ title: 'RETURNED!', detail: `Defense scores ${rules.conversionReturnPoints}`, tone: 'bad', next: 'cpuDrive' });
      }
      return this.finish({ title: 'NO GOOD', detail: this.reasonText(r), tone: 'bad', next: 'cpuDrive' });
    }

    if (r.kind === 'touchdown') {
      if (r.team === 'home') {
        this.homeScore += rules.touchdownPoints;
        return { title: 'TOUCHDOWN!', detail: `${r.carrierName ?? ''} scores! +${rules.touchdownPoints}`, tone: 'good', next: 'conversion' };
      }
      this.awayScore += rules.touchdownPoints;
      const pat = this.cpuConversion();
      this.startHomeDrive();
      return this.finish({ title: 'PICK SIX!', detail: `Returned for a touchdown. ${pat}`, tone: 'bad', next: 'presnap' });
    }

    if (r.intercepted) {
      return this.finish({ title: 'INTERCEPTED!', detail: `${r.defenderName ?? 'Defense'} picks it off`, tone: 'bad', next: 'cpuDrive' });
    }

    const d = f.dir('home');
    const spot = stopped ? this.los : r.spotX;
    if (f.inOwnEndZone('home', spot)) {
      this.awayScore += rules.safetyPoints;
      return this.finish({ title: 'SAFETY!', detail: `Defense +${rules.safetyPoints}`, tone: 'bad', next: 'cpuDrive' });
    }
    const gained = Math.round((spot - this.los) * d);
    // Inside the field: at least half a yard out of your own end zone, a yard short of the goal.
    const a = f.ownGoal('home') + d * 0.5;
    const b = f.attackGoal('home') - d * 1;
    const newLos = clamp(spot, Math.min(a, b), Math.max(a, b));
    let title = this.kindTitle(r, gained);
    let detail = this.detailText(r, gained);
    let tone: Tone = r.kind === 'fumble' ? 'bad' : gained > 0 && !stopped ? 'good' : r.kind === 'sack' ? 'bad' : 'neutral';
    this.los = newLos;
    if (this.lineToGain !== f.attackGoal('home') && (newLos - this.lineToGain) * d >= 0) {
      this.down = 1;
      this.lineToGain = f.attackGoal('home');
      detail = `${detail} — FIRST DOWN!`;
      tone = 'good';
    } else {
      this.down++;
      if (this.down > rules.downsPerSeries) {
        title = 'TURNOVER ON DOWNS';
        return this.finish({ title, detail, tone: 'bad', next: 'cpuDrive' });
      }
    }
    return this.finish({ title, detail, tone, next: 'presnap' });
  }

  private finish(o: PlayOutcome): PlayOutcome {
    if (o.next !== 'conversion') o.next = this.atZero(o.next);
    return o;
  }

  private kindTitle(r: PlayResult, gained: number): string {
    switch (r.kind) {
      case 'flag':
        return gained > 0 ? `+${gained} YARDS` : gained < 0 ? `${gained} YARDS` : 'NO GAIN';
      case 'diveCatch':
        return 'DIVING CATCH!';
      case 'fumble':
        return 'FUMBLE!';
      case 'sack':
        return 'SACKED!';
      case 'incomplete':
        return 'INCOMPLETE';
      case 'outOfBounds':
        return 'OUT OF BOUNDS';
      case 'passClock':
        return 'PASS CLOCK!';
      case 'illegalRun':
        return 'ILLEGAL QB RUN';
      default:
        return 'WHISTLE';
    }
  }

  private detailText(r: PlayResult, gained: number): string {
    const yards = `${Math.abs(gained)} ${Math.abs(gained) === 1 ? 'yard' : 'yards'}`;
    switch (r.kind) {
      case 'flag':
        return `${r.carrierName}'s flag pulled by ${r.defenderName}`;
      case 'diveCatch':
        return `${r.carrierName} lays out for it, ${gained >= 0 ? 'gain' : 'loss'} of ${yards}`;
      case 'sack':
        return `${r.defenderName} pulls the QB's flag, loss of ${yards}`;
      case 'fumble':
        return `${r.carrierName ? `${r.carrierName} drops the handoff` : (r.reason ?? 'Fumble')}, dead at the spot, ${gained >= 0 ? 'gain' : 'loss'} of ${yards}`;
      case 'outOfBounds':
        return `${r.carrierName} steps out, ${gained >= 0 ? 'gain' : 'loss'} of ${yards}`;
      case 'incomplete':
        return `${r.reason ?? 'Pass falls incomplete'} — loss of down`;
      case 'passClock':
      case 'illegalRun':
        return `${r.reason} — loss of down`;
      default:
        return r.reason ?? '';
    }
  }

  private reasonText(r: PlayResult): string {
    if (r.kind === 'incomplete') return r.reason ?? 'Incomplete';
    if (r.kind === 'flag' || r.kind === 'sack') return 'Flag pulled short of the goal line';
    return r.reason ?? 'Stopped short';
  }

  private cpuConversion(): string {
    const two = this.rng.chance(0.3);
    const good = this.rng.chance(two ? 0.45 : 0.8);
    if (good) this.awayScore += two ? 2 : 1;
    return `${two ? '2' : '1'}-pt try ${good ? 'good' : 'no good'}.`;
  }

  /**
   * The CPU offense's run-or-pass call: never in a no-run zone (within 5 yards
   * of midfield before the first down, or of the goal line, so never on short
   * yardage), often on a manageable distance, rarely when it needs a lot or is
   * down to its last try.
   */
  cpuHandsOff(down: number, toGo: number, toGoal: number, beforeMidfield: boolean): boolean {
    const noRun = this.rules.noRunZoneDepth;
    if (toGoal <= noRun || (beforeMidfield && toGo <= noRun && toGo > 0)) return false;
    const yards = beforeMidfield ? toGo : toGoal;
    // Same split as your own play calls: 40% runs where a run is legal; fewer when a long last down needs a pass.
    const last = down >= this.rules.downsPerSeries;
    const share = TUNING.playCalling.runShare;
    return this.rng.chance(last && yards > 10 ? share * 0.4 : share);
  }

  /** Simulates a CPU possession play-by-play with the same downs rules. */
  simulateCpuDrive(defense?: CpuDriveDefense): DriveSummary {
    const r = this.rules;
    const s = r.cpuDriveStrength;
    const len = this.field.playLength;
    let pos = r.possessionStartYard;
    let line = len / 2;
    let down = 1;
    let plays = 0;
    let time = 0;
    let outcome: 'td' | 'int' | 'downs' | 'clock' = 'downs';
    let runs = 0;
    // A drive can run over a quarter break; it only stops at halftime or the end.
    const budget = this.secondsToBreak();
    for (;;) {
      plays++;
      time += r.cpuSecondsPerPlay;
      const adj = defense?.play({ down, toGo: Math.max(0, line - pos), toGoal: len - pos, clock: budget - time }) ?? { stop: 0, int: 0, gain: 1, big: 0 };
      const roll = this.rng.next();
      if (this.cpuHandsOff(down, line - pos, len - pos, line < len)) {
        // Handoff: no interception risk and rarely a stop for no gain, but shorter gains.
        // Your flag pullers (adj.stop) matter even more against the run.
        runs++;
        if (roll >= 0.22 - 0.08 * s + adj.stop * 1.3) {
          let gain = this.rng.range(1, 6 + 5 * s) * adj.gain;
          if (this.rng.chance(Math.max(0, 0.05 + 0.06 * s + adj.big))) gain += this.rng.range(8, 20);
          pos += gain;
        }
      } else {
        if (roll < 0.06 - 0.03 * s + adj.int) {
          outcome = 'int';
          break;
        }
        if (roll >= 0.42 - 0.12 * s + adj.stop) {
          let gain = this.rng.range(3, 12 + 8 * s) * adj.gain;
          if (this.rng.chance(Math.max(0, 0.1 + 0.1 * s + adj.big))) gain += this.rng.range(10, 25);
          pos += gain;
        }
      }
      if (pos >= len) {
        outcome = 'td';
        break;
      }
      if (time >= budget) {
        outcome = 'clock';
        break;
      }
      if (pos >= line && line < len) {
        line = len;
        down = 1;
        continue;
      }
      down++;
      if (down > r.downsPerSeries) {
        outcome = 'downs';
        break;
      }
    }
    this.spend(time);
    defense?.end(outcome, plays);
    const away = this.awayName.toUpperCase();
    const yards = Math.round(Math.min(pos, len) - r.possessionStartYard);
    const lines = [`${plays} plays (${runs} ${runs === 1 ? 'run' : 'runs'}), ${yards} yards, ${formatClock(time)}`];
    let title: string;
    let tone: Tone = 'good';
    if (outcome === 'td') {
      this.awayScore += r.touchdownPoints;
      title = `${away} TOUCHDOWN`;
      lines.push(this.cpuConversion());
      tone = 'bad';
    } else if (outcome === 'int') {
      title = 'DEFENSE INTERCEPTS!';
      lines.push('Your defense picks it off.');
    } else if (outcome === 'downs') {
      title = 'DEFENSIVE STOP!';
      lines.push(`${away} turn it over on downs.`);
    } else {
      title = 'TIME EXPIRES';
      lines.push(`${away} run out the clock.`);
      tone = 'neutral';
    }
    this.startHomeDrive();
    let next: NextStep = 'presnap';
    next = this.atZero(next);
    return { title, lines, tone, next, outcome, plays };
  }
}
