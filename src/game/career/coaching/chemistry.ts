import { coachStars, type CoachProgress, type Staff } from './coach';
import { COACHING_CONFIG } from './config';
import { SPECIALTIES, TRAITS, type Coach, type CoachRole } from './schema';

/**
 * How well two coaches work together, 0..100. Same philosophy helps, but so do
 * specialties that cover different ground and personalities that balance out:
 * different is not automatically bad.
 */
export function pairChemistry(a: Coach, b: Coach, pa?: CoachProgress, pb?: CoachProgress): { score: number; notes: string[] } {
  const k = COACHING_CONFIG.chemistry;
  if (a.id === b.id) return { score: k.selfPair, notes: ['Same coach in both jobs: always on the same page, but stretched thin'] };
  let v = k.base;
  const notes: string[] = [];
  if (a.philosophy === b.philosophy) {
    v += k.philosophy.same;
    notes.push(`Shared ${COACHING_CONFIG.philosophyLabel[a.philosophy]} philosophy`);
  } else if (a.philosophy === 'balanced' || b.philosophy === 'balanced') {
    v += k.philosophy.balancedWithAny;
    notes.push('A balanced coach bridges their ideas');
  } else {
    v += k.philosophy.opposite;
    notes.push('Offense-first and defense-first views pull apart');
  }
  const areas = (c: Coach) => new Set(c.specialties.map((s) => SPECIALTIES[s.id].role));
  const ids = (c: Coach) => new Set(c.specialties.map((s) => s.id));
  const shared = [...ids(a)].filter((x) => ids(b).has(x)).length;
  const aAreas = areas(a);
  const complement = [...areas(b)].some((x) => !aAreas.has(x));
  if (complement) {
    v += k.complement;
    notes.push('Their specialties cover different areas');
  }
  if (shared) {
    v += k.overlapPerShared * shared;
    notes.push(`${shared} overlapping specialt${shared > 1 ? 'ies' : 'y'}`);
  }
  for (const p of COACHING_CONFIG.traitPairs) {
    const hit =
      p.b === '*'
        ? a.traits.includes(p.a) || b.traits.includes(p.a)
        : (a.traits.includes(p.a) && b.traits.includes(p.b)) || (a.traits.includes(p.b) && b.traits.includes(p.a));
    if (!hit) continue;
    v += p.v;
    notes.push(p.b === '*' ? `${TRAITS[p.a].name} keeps things easy` : `${TRAITS[p.a].name} + ${TRAITS[p.b].name}: ${p.v > 0 ? 'click' : 'clash'}`);
  }
  const avgStars = (coachStars(a, pa) + coachStars(b, pb)) / 2;
  v += (avgStars - 3) * k.perStarAverage;
  return { score: Math.max(0, Math.min(100, Math.round(v))), notes };
}

export interface StaffChemistry {
  overall: number;
  offense: number;
  defense: number;
  pairs: { a: CoachRole; b: CoachRole; score: number; notes: string[] }[];
}

/** Chemistry of a full or partial staff. Missing coaches count as neutral (50). */
export function staffChemistry(staff: Staff, coaches: (id: string) => Coach | undefined, prog: Record<string, CoachProgress> = {}): StaffChemistry {
  const k = COACHING_CONFIG.chemistry;
  const pair = (a: CoachRole, b: CoachRole) => {
    const ca = staff[a] ? coaches(staff[a]!) : undefined;
    const cb = staff[b] ? coaches(staff[b]!) : undefined;
    if (!ca || !cb) return { a, b, score: k.base, notes: ['Role not filled'] };
    return { a, b, ...pairChemistry(ca, cb, prog[ca.id], prog[cb.id]) };
  };
  const hcOc = pair('HC', 'OC');
  const hcDc = pair('HC', 'DC');
  const ocDc = pair('OC', 'DC');
  const w = k.weights;
  const overall = Math.round(hcOc.score * w.hcOc + hcDc.score * w.hcDc + ocDc.score * w.ocDc);
  return { overall, offense: hcOc.score, defense: hcDc.score, pairs: [hcOc, hcDc, ocDc] };
}

/** -1 at chemistry 0, 0 at 50, +1 at 100. */
export const chemFactor = (score: number): number => Math.max(-1, Math.min(1, (score - 50) / 50));

export function chemistryLabel(score: number): string {
  if (score >= 80) return 'Excellent';
  if (score >= 65) return 'Good';
  if (score >= 45) return 'Neutral';
  if (score >= 30) return 'Strained';
  return 'Poor';
}
