import { ATTRIBUTE_EFFECTS } from '../../config/attributes';
import type { CpuDriveDefense, CpuPlayAdjust, DriveSummary } from '../../sim/Match';
import { Rng } from '../../sim/rng';
import type { DefenseCallName } from '../../sim/types';
import { coachSkill, coachStars, knownCoverages, knownPlays, knownRunPlays, traitSum, type CoachProgress } from './coach';
import { chemFactor, type StaffChemistry } from './chemistry';
import { COACHING_CONFIG, COVERAGE_MATCHUP, CPU_CONCEPTS, PLAY_PROFILES, RUN_PROFILES, type CpuConcept, type CpuCoverage, type RunProfile } from './config';
import type { Coach } from './schema';

/**
 * Coaching during a career match. The OC calls your offense's play (the routes
 * your receivers run), the opponent's coach calls their defense, and your DC
 * calls coverages in the simulated CPU possessions. Decisions are scored
 * choices with noise: better coaches read the defense more often and make
 * fewer random calls, but style always shapes what they like to call.
 */

export interface PlayContext {
  down: number;
  /** Yards to the line to gain. */
  toGo: number;
  toGoal: number;
  /** Seconds left in the period. */
  clock: number;
  /** Current period (quarter), 1..4. */
  half: number;
  /** Your score minus theirs. */
  scoreDiff: number;
  conversion: boolean;
}

/** Your lineup's abilities, 0..1, for matching plays to personnel. */
export interface Personnel {
  speed: number;
  catching: number;
  agility: number;
  accuracy: number;
  power: number;
  /** Lineup averages on defense (simulated CPU drives); missing = 0.5, no effect. */
  pulling?: number;
  awareness?: number;
  defSpeed?: number;
  /** The QB's speed (designed QB runs); missing = 0.4. */
  qbSpeed?: number;
  /** Best receiver arm, throwing and power (double QB plays); missing = 0.4. */
  qb2Arm?: number;
}

export interface CoachSlot {
  coach: Coach;
  prog?: CoachProgress;
}

export interface CoachingLog {
  calls: number;
  reads: number;
  goodCalls: number;
  touchdowns: number;
  explosive: number;
  byPlay: Record<string, { calls: number; yards: number }>;
  dcPlays: number;
  dcReads: number;
  dcGoodCalls: number;
  stops: number;
  interceptions: number;
  tdAllowed: number;
  byCoverage: Partial<Record<CpuCoverage, number>>;
}

const emptyLog = (): CoachingLog => ({
  calls: 0,
  reads: 0,
  goodCalls: 0,
  touchdowns: 0,
  explosive: 0,
  byPlay: {},
  dcPlays: 0,
  dcReads: 0,
  dcGoodCalls: 0,
  stops: 0,
  interceptions: 0,
  tdAllowed: 0,
  byCoverage: {},
});

/** Stable 0..1 from a name, so each opponent keeps its own tendencies. */
export function nameHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function situationFit(depth: 'short' | 'medium' | 'deep', ctx: PlayContext): number {
  let fit = depth === 'medium' ? 0.7 : depth === 'short' ? 0.6 : 0.5;
  if (ctx.conversion || ctx.toGoal <= 12) fit = depth === 'deep' ? 0.1 : depth === 'short' ? 0.9 : 0.7;
  else if (ctx.toGo >= 12) fit = depth === 'deep' ? 1 : depth === 'medium' ? 0.7 : 0.3;
  else if (ctx.toGo <= 4) fit = depth === 'short' ? 1 : depth === 'medium' ? 0.6 : 0.2;
  if (ctx.half >= 4 && ctx.clock < 60 && ctx.scoreDiff < 0 && depth === 'deep') fit += 0.3;
  return fit;
}

function personnelFit(name: string, p: Personnel): number {
  const prof = PLAY_PROFILES[name];
  // Deep shots need fast receivers, a strong arm and a QB accurate enough to hit them; shaky QBs get safer calls.
  const base = prof.depth === 'deep' ? p.speed * 0.4 + p.power * 0.3 + p.accuracy * 0.3 : prof.depth === 'short' ? (p.catching + p.accuracy) / 2 : (p.speed + p.catching + p.accuracy) / 3;
  return base + prof.yac * (p.agility - 0.5) * 0.5;
}

/** How well a run or double QB play fits the down, distance, field and clock. */
export function runSituationFit(prof: RunProfile, ctx: PlayContext): number {
  let fit = 0.5;
  if (ctx.conversion || ctx.toGoal <= 12) fit = prof.short * 0.8;
  else if (ctx.toGo <= 4) fit = prof.short;
  else if (ctx.toGo >= 12) fit = prof.long;
  // Last down and long: a run rarely gets there.
  if (ctx.down >= 3 && ctx.toGo > 6 && prof.kind === 'run') fit -= 0.25;
  // Late and behind: no time for runs. Late and ahead: runs keep the ball.
  if (ctx.half >= 4 && ctx.clock < 60 && prof.kind === 'run') fit += ctx.scoreDiff < 0 ? -0.3 : ctx.scoreDiff > 0 ? 0.2 : 0;
  return fit;
}

/** How well your players suit a run or double QB play, 0..1. */
export function runPersonnelFit(prof: RunProfile, p: Personnel): number {
  if (prof.needs === 'runner') return (p.speed + p.agility) / 2;
  if (prof.needs === 'qbLegs') return (p.qbSpeed ?? 0.4) * 0.8 + p.agility * 0.2;
  return (p.qb2Arm ?? 0.4) * 0.7 + p.catching * 0.3;
}

const NEEDS_TEXT: Record<RunProfile['needs'], string> = { runner: 'fast, agile ball carriers', qbLegs: 'a quick QB', qb2Arm: 'a receiver who can throw' };

/** The OC's best runs and double QB plays for your lineup, with why. */
export function recommendPlays(slot: CoachSlot, personnel: Personnel, n = 2): { play: string; why: string }[] {
  return knownRunPlays(slot.coach, slot.prog)
    .map((name) => ({ name, fit: runPersonnelFit(RUN_PROFILES[name], personnel) }))
    .sort((a, b) => b.fit - a.fit)
    .slice(0, n)
    .map((x) => ({ play: x.name, why: NEEDS_TEXT[RUN_PROFILES[x.name].needs] }));
}

/** A play's fit against a defense call (pass, run or double QB play). */
function vsOf(name: string, defense: DefenseCallName): number {
  return (PLAY_PROFILES[name] ?? RUN_PROFILES[name])?.vs[defense] ?? 0;
}

/** The OC's read chance for one snap. */
export function ocReadChance(slot: CoachSlot, chemistry: number): number {
  const k = COACHING_CONFIG.playcalling;
  const read = k.readBase + k.readPerStar * coachStars(slot.coach, slot.prog) + chemFactor(chemistry) * COACHING_CONFIG.chemistry.readBonus + traitSum(slot.coach, 'read');
  return Math.max(0.02, Math.min(k.readMax, read));
}

export function ocNoise(slot: CoachSlot, chemistry: number): number {
  const k = COACHING_CONFIG.playcalling;
  const skill = coachSkill(slot.coach, slot.prog);
  const base = k.noiseMax - (k.noiseMax - k.noiseMin) * skill;
  return Math.max(k.noiseMin * 0.5, base * (1 - chemFactor(chemistry) * COACHING_CONFIG.chemistry.noiseCut) + traitSum(slot.coach, 'noise'));
}

export interface OffenseDecision {
  play: string;
  read: boolean;
  belief: number;
  scores: Record<string, number>;
}

/**
 * The OC picks a play. `beliefMan` is what he thinks the chance of man coverage
 * is: the real call when he read it, otherwise what he has seen this game.
 */
export function chooseOffensePlay(
  slot: CoachSlot,
  ctx: PlayContext,
  defense: DefenseCallName,
  seen: { man: number; zone: number },
  personnel: Personnel,
  learned: Record<string, number>,
  last: string | null,
  chemistry: number,
  rng: Rng,
  available?: string[],
): OffenseDecision {
  const k = COACHING_CONFIG.playcalling;
  const style = COACHING_CONFIG.offenseStyles[slot.coach.offenseStyle];
  const read = rng.chance(ocReadChance(slot, chemistry));
  const belief = read ? (defense === 'man' ? 1 : 0) : (seen.man + 1) / (seen.man + seen.zone + 2);
  const noise = ocNoise(slot, chemistry);
  const repeat = k.repeatPenalty * (slot.coach.offenseStyle === 'creative' ? 2 : 1) * (1 + traitSum(slot.coach, 'repeat'));
  const scores: Record<string, number> = {};
  const ok = (name: string) => !available || available.includes(name);
  for (const name of knownRunPlays(slot.coach, slot.prog).filter(ok)) {
    const prof = RUN_PROFILES[name];
    const matchup = belief * prof.vs.man + (1 - belief) * prof.vs.cover2;
    let v = k.styleWeight * style.runTaste + k.matchupWeight * matchup + k.situationWeight * runSituationFit(prof, ctx) + k.personnelWeight * runPersonnelFit(prof, personnel) + (learned[name] ?? 0);
    if (name === last) v -= repeat;
    scores[name] = v + rng.range(-noise, noise);
  }
  for (const name of knownPlays(slot.coach, slot.prog).filter(ok)) {
    const prof = PLAY_PROFILES[name];
    const matchup = belief * prof.vs.man + (1 - belief) * prof.vs.cover2;
    let v =
      k.styleWeight * (style.taste[prof.depth] + (slot.coach.offenseStyle === 'ground' ? prof.yac * 0.5 : 0)) +
      k.matchupWeight * matchup +
      k.situationWeight * situationFit(prof.depth, ctx) +
      k.personnelWeight * personnelFit(name, personnel) +
      (learned[name] ?? 0);
    if (name === last) v -= repeat;
    scores[name] = v + rng.range(-noise, noise);
  }
  const play = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  return { play, read, belief, scores };
}

/** Value of a coverage against a CPU concept, in rough "stop" units. */
export function coverageValue(c: CpuCoverage, concept: CpuConcept): number {
  const m = COVERAGE_MATCHUP[c][concept];
  return m.stop * 4 + m.int * 12 - (m.gain - 1) * 2 - m.big * 3;
}

export function dcReadChance(slot: CoachSlot, chemistry: number): number {
  const k = COACHING_CONFIG.drive;
  const read = k.readBase + k.readPerStar * coachStars(slot.coach, slot.prog) + chemFactor(chemistry) * COACHING_CONFIG.chemistry.readBonus + traitSum(slot.coach, 'read');
  return Math.max(0.02, Math.min(k.readMax, read));
}

export function chooseCoverage(slot: CoachSlot, concept: CpuConcept, seen: Record<CpuConcept, number>, chemistry: number, rng: Rng): { coverage: CpuCoverage; read: boolean } {
  const k = COACHING_CONFIG.drive;
  const style = COACHING_CONFIG.defenseStyles[slot.coach.defenseStyle];
  const read = rng.chance(dcReadChance(slot, chemistry));
  const total = CPU_CONCEPTS.reduce((a, c) => a + seen[c] + 1, 0);
  const belief = Object.fromEntries(CPU_CONCEPTS.map((c) => [c, read ? (c === concept ? 1 : 0) : (seen[c] + 1) / total])) as Record<CpuConcept, number>;
  const skill = coachSkill(slot.coach, slot.prog);
  const noise = Math.max(0.02, (k.noiseMax - (k.noiseMax - k.noiseMin) * skill) * (1 - chemFactor(chemistry) * COACHING_CONFIG.chemistry.noiseCut) + traitSum(slot.coach, 'noise'));
  let best: CpuCoverage = style.core[0];
  let bestV = -Infinity;
  for (const c of knownCoverages(slot.coach, slot.prog)) {
    const v = k.styleWeight * style.taste[c] + CPU_CONCEPTS.reduce((a, x) => a + belief[x] * coverageValue(c, x), 0) + rng.range(-noise, noise);
    if (v > bestV) {
      bestV = v;
      best = c;
    }
  }
  return { coverage: best, read };
}

/** Everything coaching does during one career match. */
export class MatchCoaching implements CpuDriveDefense {
  readonly log: CoachingLog = emptyLog();
  private rng: Rng;
  private manRate: number;
  private seenDefense = { man: 0, zone: 0 };
  private learned: Record<string, number> = {};
  private lastPlay: string | null = null;
  private lastCall: { play: string; defense: DefenseCallName; read: boolean; good: boolean } | null = null;
  private cpuTendency: Record<CpuConcept, number>;
  private seenConcepts: Record<CpuConcept, number> = { quick: 0, intermediate: 0, deep: 0 };

  constructor(
    readonly oc: CoachSlot | null,
    readonly dc: CoachSlot | null,
    readonly chemistry: StaffChemistry,
    readonly opponent: { name: string; strength: number },
    readonly personnel: Personnel,
    seed = Date.now(),
  ) {
    this.rng = new Rng(seed);
    const o = COACHING_CONFIG.opponent;
    const h = nameHash(opponent.name);
    this.manRate = o.manRateMin + (o.manRateMax - o.manRateMin) * h;
    const h2 = nameHash(`${opponent.name}#offense`);
    this.cpuTendency = { quick: 0.3 + 0.3 * h2, intermediate: 0.35, deep: 0.15 + 0.3 * (1 - h2) };
  }

  /** The opponent coach's defensive call for your next snap. */
  opponentDefense(): DefenseCallName {
    return this.rng.chance(this.manRate) ? 'man' : 'cover2';
  }

  /** Your OC's play call, or null with no OC (the game then calls a random play as before). */
  callPlay(ctx: PlayContext, defense: DefenseCallName, available: string[]): { play: string; note: string } | null {
    if (!this.oc) return null;
    const d = chooseOffensePlay(this.oc, ctx, defense, this.seenDefense, this.personnel, this.learned, this.lastPlay, this.chemistry.offense, this.rng, available);
    const play = available.includes(d.play) ? d.play : available[0];
    const book = [...knownPlays(this.oc.coach, this.oc.prog), ...knownRunPlays(this.oc.coach, this.oc.prog)].filter((n) => available.includes(n));
    const bestVs = Math.max(...book.map((n) => vsOf(n, defense)));
    const good = vsOf(play, defense) >= bestVs - 0.05;
    this.lastPlay = play;
    this.lastCall = { play, defense, read: d.read, good };
    this.log.calls++;
    if (d.read) this.log.reads++;
    const who = this.oc.coach.lastName || this.oc.coach.firstName;
    const note = d.read ? `OC ${who} reads ${defense === 'man' ? 'MAN' : 'ZONE'}` : `OC ${who}: no clear read`;
    return { play, note };
  }

  /** Plays in your OC's playbook (null with no OC: every play). */
  playbook(): string[] | null {
    return this.oc ? [...knownPlays(this.oc.coach, this.oc.prog), ...knownRunPlays(this.oc.coach, this.oc.prog)] : null;
  }

  /** You called this play yourself: the OC's call is not credited or blamed for it. */
  userCalled(): void {
    this.lastCall = null;
  }

  /** Result of your play: the OC and the opponent coach both learn from it. */
  afterPlay(gained: number, touchdown: boolean): void {
    const call = this.lastCall;
    if (!call) return;
    this.lastCall = null;
    if (call.defense === 'man') this.seenDefense.man++;
    else this.seenDefense.zone++;
    const bp = (this.log.byPlay[call.play] ??= { calls: 0, yards: 0 });
    bp.calls++;
    bp.yards += gained;
    if (touchdown) this.log.touchdowns++;
    if (gained >= 15) this.log.explosive++;
    const success = touchdown || gained >= 5;
    if (call.good && gained > 0) this.log.goodCalls++;
    if (this.oc) {
      const k = COACHING_CONFIG.playcalling;
      const step = k.adaptStep * coachSkill(this.oc.coach, this.oc.prog) * (1 + traitSum(this.oc.coach, 'adapt')) * (1 + chemFactor(this.chemistry.offense) * 0.2);
      const v = (this.learned[call.play] ?? 0) + (success ? step : gained <= 0 ? -step : 0);
      this.learned[call.play] = Math.max(-0.3, Math.min(0.3, v));
    }
    // The opponent coach drifts away from a coverage you just beat.
    if (gained >= 6) {
      const o = COACHING_CONFIG.opponent;
      const shift = o.adaptBase + o.adaptPerStrength * this.opponent.strength * 0.2;
      this.manRate = Math.max(0.15, Math.min(0.85, this.manRate + (call.defense === 'man' ? -shift : shift)));
    }
  }

  // ---------------------------------------------- simulated CPU possessions

  private cpuConcept(ctx: { down: number; toGo: number }): CpuConcept {
    const w = { ...this.cpuTendency };
    if (ctx.toGo >= 10) w.deep *= 1.6;
    if (ctx.toGo <= 3) w.quick *= 1.6;
    const total = w.quick + w.intermediate + w.deep;
    let r = this.rng.next() * total;
    for (const c of CPU_CONCEPTS) {
      r -= w[c];
      if (r <= 0) return c;
    }
    return 'deep';
  }

  play(ctx: { down: number; toGo: number; toGoal: number; clock: number }): CpuPlayAdjust {
    return this.withDefenders(this.coachedPlay(ctx));
  }

  /** Your players' defensive ratings on top of the DC's call. */
  private withDefenders(a: CpuPlayAdjust): CpuPlayAdjust {
    const k = ATTRIBUTE_EFFECTS.cpuDriveDefense;
    const pull = (this.personnel.pulling ?? 0.5) - 0.5;
    const aw = (this.personnel.awareness ?? 0.5) - 0.5;
    const sp = (this.personnel.defSpeed ?? 0.5) - 0.5;
    return { ...a, stop: a.stop + pull * k.stopPerPulling + aw * k.stopPerAwareness, int: a.int + aw * k.intPerAwareness, gain: a.gain * (1 - sp * k.gainPerSpeed) };
  }

  private coachedPlay(ctx: { down: number; toGo: number; toGoal: number; clock: number }): CpuPlayAdjust {
    const concept = this.cpuConcept(ctx);
    if (!this.dc) {
      this.seenConcepts[concept]++;
      return { stop: 0, int: 0, gain: 1, big: 0 };
    }
    const { coverage, read } = chooseCoverage(this.dc, concept, this.seenConcepts, this.chemistry.defense, this.rng);
    this.seenConcepts[concept]++;
    this.log.dcPlays++;
    if (read) this.log.dcReads++;
    this.log.byCoverage[coverage] = (this.log.byCoverage[coverage] ?? 0) + 1;
    const known = knownCoverages(this.dc.coach, this.dc.prog);
    const best = Math.max(...known.map((c) => coverageValue(c, concept)));
    if (coverageValue(coverage, concept) >= best - 0.05) this.log.dcGoodCalls++;
    return COVERAGE_MATCHUP[coverage][concept];
  }

  end(outcome: DriveSummary['outcome']): void {
    if (outcome === 'downs') this.log.stops++;
    if (outcome === 'int') this.log.interceptions++;
    if (outcome === 'td') this.log.tdAllowed++;
  }
}
