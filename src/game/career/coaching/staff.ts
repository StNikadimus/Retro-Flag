import { addCoachXp, addSpecialtyXp, emptyStaff, newCoachProgress, rolesOf, type CoachProgress, type Staff } from './coach';
import { staffChemistry, type StaffChemistry } from './chemistry';
import { COACHING_CONFIG } from './config';
import type { CoachingLog } from './playcalling';
import { COACH_ROLE_NAMES, COACH_ROLES, SPECIALTIES, coachName, sanitizeCoach, type Coach, type CoachRole, type SpecialtyId } from './schema';
import type { TrainingLine } from './training';
import type { Career, MatchCoachingRecord } from '../types';

export const COACH_LIBRARY_PATH = 'assets/data/coach_library.json';

export interface CoachLibrary {
  coaches: Coach[];
  problem?: string;
}

export function parseCoachLibrary(raw: unknown): CoachLibrary {
  const r = raw as { format?: string; coaches?: unknown[] } | null;
  if (!r || r.format !== 'retro-flag-coach-library' || !Array.isArray(r.coaches)) return { coaches: [], problem: 'The coach library file is not in the expected format.' };
  const seen = new Set<string>();
  const coaches = r.coaches.map(sanitizeCoach).filter((c): c is Coach => !!c && !seen.has(c.id) && !!seen.add(c.id));
  return { coaches };
}

export async function loadCoachLibrary(): Promise<CoachLibrary> {
  const base = import.meta.env.BASE_URL ?? './';
  try {
    const res = await fetch(base + COACH_LIBRARY_PATH, { cache: 'no-store' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('json')) throw new Error('missing');
    return parseCoachLibrary(await res.json());
  } catch {
    return { coaches: [], problem: 'No coaches yet. In RETRO FLAG STUDIO open Coach Library, create coaches, then write the export in Export Center.' };
  }
}

export const findCoach = (lib: CoachLibrary, id: string | null | undefined): Coach | undefined => (id ? lib.coaches.find((c) => c.id === id) : undefined);

export const careerStaff = (c: Career): Staff => c.staff ?? emptyStaff();

/**
 * Puts a coach in a role. The same coach may fill several roles; his career
 * progress is one record, created the first time he is hired and kept if he
 * is later replaced (rehiring him continues where he left off).
 */
export function assignCoach(c: Career, lib: CoachLibrary, role: CoachRole, coachId: string | null): Career {
  const staff = { ...careerStaff(c), [role]: coachId };
  const coaches = { ...(c.coaches ?? {}) };
  if (coachId) {
    const coach = findCoach(lib, coachId);
    if (!coach) throw new Error('That coach is no longer in the Coach Library.');
    if (!coaches[coachId]) coaches[coachId] = newCoachProgress(coach);
    const note = `Hired as ${COACH_ROLE_NAMES[role]} for ${c.teamName}`;
    coaches[coachId] = { ...coaches[coachId], history: [...coaches[coachId].history, { at: new Date().toISOString(), text: note }].slice(-30) };
  }
  return { ...c, staff, coaches };
}

/**
 * Staff roles whose coach is missing from the library (deleted in the studio).
 * The career keeps the id and the coach's progress, so restoring the coach in
 * the studio brings everything back; until then the role works as vacant.
 */
export function missingStaff(c: Career, lib: CoachLibrary): CoachRole[] {
  const s = careerStaff(c);
  return COACH_ROLES.filter((r) => s[r] && !findCoach(lib, s[r]));
}

export function careerChemistry(c: Career, lib: CoachLibrary): StaffChemistry {
  return staffChemistry(careerStaff(c), (id) => findCoach(lib, id), c.coaches ?? {});
}

export function coachingContext(c: Career, lib: CoachLibrary) {
  return { staff: careerStaff(c), coach: (id: string) => findCoach(lib, id), progress: c.coaches ?? {}, chemistry: careerChemistry(c, lib).overall };
}

/** Coach XP one role earns from a match. */
export function roleXp(role: CoachRole, log: CoachingLog, score: [number, number]): { xp: number; notes: string[] } {
  const x = COACHING_CONFIG.xp;
  if (role === 'HC') {
    const margin = score[0] - score[1];
    const result = margin > 0 ? x.hc.win : margin === 0 ? x.hc.tie : 0;
    const m = Math.min(x.hc.maxMarginXp, Math.max(0, margin) * x.hc.perPointMargin);
    return { xp: x.hc.played + result + m, notes: [margin > 0 ? 'Win' : margin === 0 ? 'Tie' : 'Loss'] };
  }
  if (role === 'OC') {
    const xp = log.goodCalls * x.oc.perGoodCall + log.touchdowns * x.oc.perTouchdown + log.explosive * x.oc.perExplosive;
    return { xp, notes: [`${log.goodCalls}/${log.calls} good calls`, `${log.reads} defenses read`] };
  }
  const xp = log.stops * x.dc.perStop + log.interceptions * x.dc.perInterception + log.dcGoodCalls * x.dc.perGoodCall + log.tdAllowed * x.dc.perTouchdownAllowed;
  return { xp: Math.max(0, xp), notes: [`${log.stops} stops, ${log.interceptions} INT`, `${log.dcGoodCalls}/${log.dcPlays} right coverages`] };
}

/**
 * Coach XP and specialty growth after a match. Each coach is credited once:
 * his best role counts fully and any other roles at a reduced share, under a
 * per-match cap. Specialties grow from the training they gave and from
 * on-field success in their area.
 */
export function applyCoachingProgress(
  c: Career,
  lib: CoachLibrary,
  log: CoachingLog,
  score: [number, number],
  training: TrainingLine[],
  opponent = 'opponent',
): { coaches: Record<string, CoachProgress>; record: MatchCoachingRecord['coaches'] } {
  const staff = careerStaff(c);
  const coaches = { ...(c.coaches ?? {}) };
  const record: MatchCoachingRecord['coaches'] = {};
  const x = COACHING_CONFIG.xp;
  const k = COACHING_CONFIG.specialty;
  const ids = [...new Set(COACH_ROLES.map((r) => staff[r]).filter((id): id is string => !!id))];
  for (const id of ids) {
    const coach = findCoach(lib, id);
    if (!coach) continue;
    const roles = rolesOf(staff, id);
    const parts = roles.map((r) => ({ r, ...roleXp(r, log, score) })).sort((a, b) => b.xp - a.xp);
    const raw = Math.min(x.capPerMatch, (parts[0]?.xp ?? 0) + parts.slice(1).reduce((a, p) => a + p.xp * x.multiRoleShare, 0));
    let prog = coaches[id] ?? newCoachProgress(coach);
    const res = addCoachXp(coach, prog, raw, `${roles.join('/')} vs ${opponent} ${score[0]}-${score[1]}`);
    prog = res.prog;
    const notes = parts.flatMap((p) => p.notes.map((n) => `${p.r}: ${n}`));
    // Specialty growth: from the players this coach trained, and from his side of the ball doing well.
    for (const s of coach.specialties) {
      const role = SPECIALTIES[s.id].role;
      if (!roles.includes(role)) continue;
      const fromTraining = training.filter((l) => l.coachId === id && l.specialty === s.id).reduce((a, l) => a + l.xp, 0) * k.fromTraining;
      const plays = role === 'OC' ? log.goodCalls : role === 'DC' ? log.stops + log.interceptions + log.dcGoodCalls * 0.25 : score[0] > score[1] ? 2 : 1;
      const r = addSpecialtyXp(coach, prog, s.id as SpecialtyId, fromTraining + plays * k.fromPlay);
      prog = r.prog;
      if (r.ups) notes.push(`${SPECIALTIES[s.id].name} improved`);
    }
    coaches[id] = prog;
    record[id] = { roles, xp: res.earned, levelBefore: res.levelBefore, levelAfter: res.levelAfter, starsBefore: res.starsBefore, starsAfter: res.starsAfter, notes };
  }
  return { coaches, record };
}

export function coachingSummary(log: CoachingLog, staff: Staff, lib: CoachLibrary): string[] {
  const out: string[] = [];
  const oc = findCoach(lib, staff.OC);
  const dc = findCoach(lib, staff.DC);
  if (oc) {
    const top = Object.entries(log.byPlay).sort((a, b) => b[1].calls - a[1].calls)[0];
    out.push(`OC ${coachName(oc)} called ${log.calls} plays, read the defense ${log.reads} times${top ? `, favourite ${top[0]} (${top[1].calls}x, ${top[1].yards} yds)` : ''}.`);
  } else out.push('No OC: plays were called at random.');
  if (dc) {
    const top = Object.entries(log.byCoverage).sort((a, b) => b[1] - a[1])[0];
    out.push(`DC ${coachName(dc)} made ${log.stops} stops and ${log.interceptions} interceptions${top ? `, mostly ${top[0]} coverage` : ''}.`);
  } else out.push('No DC: the defense played without a coordinator.');
  return out;
}
