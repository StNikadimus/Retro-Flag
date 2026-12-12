import { ATTR_KEYS, OVERALL_WEIGHTS, POSITION_GROUP, type AttrKey } from '../config';
import type { PoolPlayer } from '../pool';
import type { PlayerProgress } from '../types';
import { coachStars, specialtyLevel, traitSum, type CoachProgress, type Staff } from './coach';
import { chemFactor } from './chemistry';
import { COACHING_CONFIG } from './config';
import { COACH_ROLES, SPECIALTIES, type Coach, type CoachRole, type SpecialtyId } from './schema';

/**
 * Training specialties: which coach helps which player develop which attribute,
 * and by how much. Only a specialty that belongs to the job a coach actually
 * holds counts (an OC trains with OC specialties), and how much a player gets
 * depends on how much that attribute matters for his position.
 */

/** 0..1: how relevant an attribute is to a position (from the overall-rating weights), with a floor. */
export function specialtyFit(position: string, specialty: SpecialtyId, attr: AttrKey): number {
  const group = POSITION_GROUP[position] ?? 'receiver';
  const inGroup = (SPECIALTIES[specialty].for as readonly string[]).includes(group);
  return positionFit(position, attr) * (inGroup ? 1 : COACHING_CONFIG.training.offGroupShare);
}

export function positionFit(position: string, attr: AttrKey): number {
  const group = POSITION_GROUP[position] ?? 'receiver';
  const w = OVERALL_WEIGHTS[group];
  const max = Math.max(...Object.values(w).map((x) => x ?? 0));
  const floor = COACHING_CONFIG.training.positionFitFloor;
  return Math.max(floor, (w[attr] ?? 0) / max);
}

export interface TrainingSource {
  role: CoachRole;
  coach: Coach;
  specialty: SpecialtyId;
  level: number;
  /** Bonus share before position fit (per unit of attribute weight). */
  strength: number;
}

export interface CoachingContext {
  staff: Staff;
  coach: (id: string) => Coach | undefined;
  progress: Record<string, CoachProgress>;
  chemistry: number;
}

/** Every specialty working for the team right now, with its strength. */
export function trainingSources(ctx: CoachingContext): TrainingSource[] {
  const t = COACHING_CONFIG.training;
  const out: TrainingSource[] = [];
  const chem = 1 + chemFactor(ctx.chemistry) * COACHING_CONFIG.chemistry.trainingBonus;
  for (const role of COACH_ROLES) {
    const id = ctx.staff[role];
    const coach = id ? ctx.coach(id) : undefined;
    if (!coach) continue;
    const prog = ctx.progress[coach.id];
    const jobs = COACH_ROLES.filter((r) => ctx.staff[r] === coach.id).length;
    const focus = Math.pow(t.multiRoleFocus, jobs - 1);
    const stars = coachStars(coach, prog);
    for (const s of coach.specialties) {
      if (SPECIALTIES[s.id].role !== role) continue;
      const level = specialtyLevel(coach, prog, s.id);
      const strength =
        t.perLevel[level - 1] * t.starMultiplier[stars - 1] * (1 + (prog?.level ?? 1) * t.perCoachLevel) * chem * focus * (1 + traitSum(coach, 'training'));
      out.push({ role, coach, specialty: s.id, level, strength });
    }
  }
  return out;
}

export interface TrainingLine {
  role: CoachRole;
  coachId: string;
  specialty: SpecialtyId;
  attr: AttrKey;
  xp: number;
}

/**
 * Bonus XP one player earns from coaching after a match, split by attribute.
 * Proportional to the XP he earned himself (no play, no bonus) and capped.
 */
export function coachingBonus(player: PoolPlayer, baseXp: number, sources: TrainingSource[]): { total: number; lines: TrainingLine[] } {
  if (baseXp <= 0 || !sources.length) return { total: 0, lines: [] };
  const raw: TrainingLine[] = [];
  for (const s of sources) {
    for (const [attr, w] of Object.entries(SPECIALTIES[s.specialty].attrs) as [AttrKey, number][]) {
      const xp = baseXp * s.strength * w * specialtyFit(player.position, s.specialty, attr);
      if (xp > 0) raw.push({ role: s.role, coachId: s.coach.id, specialty: s.specialty, attr, xp });
    }
  }
  const sum = raw.reduce((a, l) => a + l.xp, 0);
  const cap = baseXp * COACHING_CONFIG.training.maxBonusShare;
  const scale = sum > cap ? cap / sum : 1;
  const lines = raw.map((l) => ({ ...l, xp: Math.round(l.xp * scale * 10) / 10 })).filter((l) => l.xp > 0);
  return { total: Math.round(lines.reduce((a, l) => a + l.xp, 0)), lines };
}

/**
 * Focused training: bonus XP per attribute fills a progress bar; each full bar
 * is +1 to that attribute, never above the player's own maximum. Progress for an
 * attribute that is already maxed is dropped.
 */
export function applyTraining(
  player: PoolPlayer,
  prog: PlayerProgress,
  lines: TrainingLine[],
  valueOf: (p: PoolPlayer, prog: PlayerProgress, k: AttrKey) => number,
): { prog: PlayerProgress; gained: Partial<Record<AttrKey, number>> } {
  const per = COACHING_CONFIG.training.progressPerPoint;
  const trainingProgress = { ...(prog.trainingProgress ?? {}) };
  const trained = { ...(prog.trained ?? {}) };
  const gained: Partial<Record<AttrKey, number>> = {};
  const atMax = (k: AttrKey) => valueOf(player, { ...prog, trained }, k) >= player.attrs[k].max;
  for (const k of ATTR_KEYS) {
    const add = lines.filter((l) => l.attr === k).reduce((a, l) => a + l.xp, 0);
    if (!add) continue;
    let bar = (trainingProgress[k] ?? 0) + add;
    while (bar >= per && !atMax(k)) {
      bar -= per;
      trained[k] = (trained[k] ?? 0) + 1;
      gained[k] = (gained[k] ?? 0) + 1;
    }
    trainingProgress[k] = atMax(k) ? 0 : Math.round(bar * 10) / 10;
  }
  return { prog: { ...prog, trained, trainingProgress }, gained };
}

/** For the development screen: which coach trains each attribute for this player, and how strongly. */
export function attributeInfluence(player: PoolPlayer, sources: TrainingSource[]): Record<AttrKey, { role: CoachRole; coach: Coach; specialty: SpecialtyId; pct: number }[]> {
  const out = Object.fromEntries(ATTR_KEYS.map((k) => [k, []])) as unknown as Record<AttrKey, { role: CoachRole; coach: Coach; specialty: SpecialtyId; pct: number }[]>;
  for (const s of sources) {
    for (const [attr, w] of Object.entries(SPECIALTIES[s.specialty].attrs) as [AttrKey, number][]) {
      const pct = s.strength * w * specialtyFit(player.position, s.specialty, attr) * 100;
      if (pct >= 0.05) out[attr].push({ role: s.role, coach: s.coach, specialty: s.specialty, pct: Math.round(pct * 10) / 10 });
    }
  }
  return out;
}
