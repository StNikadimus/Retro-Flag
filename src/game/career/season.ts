import { attrValue, careerOverall, findPlayer } from './career';
import { ATTR_LABELS } from './config';
import type { CoachingLog } from './coaching/playcalling';
import { SPECIALTIES } from './coaching/schema';
import { applyCoachingProgress, careerStaff, coachingContext, coachingSummary, type CoachLibrary } from './coaching/staff';
import { applyTraining, coachingBonus, trainingSources, type TrainingLine } from './coaching/training';
import { addXp, xpFromStats } from './progression';
import type { PlayerPool } from './pool';
import { statLine, type PlayerStats } from './stats';
import type { Career, MatchCoachingRecord, MatchRecord } from './types';

/**
 * Applies a finished career game: XP for every player in the lineup from his
 * own stats, levels and upgrade points, and the match record. The report stays
 * pending until the user has seen it, so it survives closing the app.
 */
export function applyMatch(
  c: Career,
  pool: PlayerPool,
  game: { opponent: string; home: number; away: number; stats: Record<string, PlayerStats>; coaching?: CoachingLog },
  lib: CoachLibrary = { coaches: [] },
): Career {
  const won = game.home > game.away;
  const id = `m_${Date.now().toString(36)}`;
  const rec: MatchRecord = {
    id,
    at: new Date().toISOString(),
    opponent: game.opponent,
    score: [game.home, game.away],
    result: won ? 'W' : game.home < game.away ? 'L' : 'T',
    xp: {},
    lines: {},
    parts: {},
    levels: {},
  };
  const progress = { ...c.progress };
  const ctx = coachingContext(c, lib);
  const sources = trainingSources(ctx);
  const allLines: TrainingLine[] = [];
  const coachingPlayers: MatchCoachingRecord['players'] = {};
  for (const [pid, s] of Object.entries(game.stats)) {
    const prog = progress[pid];
    if (!prog || !findPlayer(pool, pid)) continue;
    const player = findPlayer(pool, pid)!;
    const own = xpFromStats(s, won);
    // Coaching: bonus XP from the staff's training specialties, on top of the player's own XP.
    const bonus = coachingBonus(player, own.total, sources);
    const bySpec = new Map<string, number>();
    for (const l of bonus.lines) bySpec.set(`${l.role} ${SPECIALTIES[l.specialty].name}`, (bySpec.get(`${l.role} ${SPECIALTIES[l.specialty].name}`) ?? 0) + l.xp);
    const parts = [...own.parts, ...[...bySpec].map(([label, xp]) => ({ label: `Coaching: ${label}`, xp: Math.round(xp) })).filter((p) => p.xp > 0)];
    const total = own.total + bonus.total;
    const trainedRes = applyTraining(player, prog, bonus.lines, attrValue);
    const { prog: next, gain } = addXp(trainedRes.prog, total);
    if (bonus.lines.length) {
      allLines.push(...bonus.lines);
      coachingPlayers[pid] = { lines: bonus.lines, gained: trainedRes.gained };
    }
    const gainedText = Object.entries(trainedRes.gained).map(([k, n]) => `${ATTR_LABELS[k as keyof typeof ATTR_LABELS].name} +${n}`);
    if (gainedText.length) next.history = [...next.history, { at: rec.at, text: `Training: ${gainedText.join(', ')}` }];
    progress[pid] = {
      ...next,
      history: [...next.history, { at: rec.at, text: `vs ${game.opponent} ${game.home}-${game.away}: ${statLine(s)} (+${total} XP)` }].slice(-40),
    };
    rec.xp[pid] = total;
    rec.parts[pid] = parts;
    rec.lines[pid] = statLine(s);
    rec.levels[pid] = { before: gain.before.level, after: gain.after.level, xpBefore: gain.before.xp, xpAfter: gain.after.xp, pointsAfter: gain.after.points };
  }
  if (game.coaching) {
    const res = applyCoachingProgress(c, lib, game.coaching, rec.score, allLines, game.opponent);
    rec.coaching = { chemistry: ctx.chemistry, players: coachingPlayers, coaches: res.record, summary: coachingSummary(game.coaching, careerStaff(c), lib) };
    return { ...c, progress, coaches: res.coaches, matches: [...c.matches, rec], pendingReport: id };
  }
  return { ...c, progress, matches: [...c.matches, rec], pendingReport: id };
}

export function record(c: Career): { w: number; l: number; t: number } {
  return {
    w: c.matches.filter((m) => m.result === 'W').length,
    l: c.matches.filter((m) => m.result === 'L').length,
    t: c.matches.filter((m) => m.result === 'T').length,
  };
}

export function teamOverall(c: Career, pool: PlayerPool): number {
  const ids = Object.values(c.lineup).filter(Boolean) as string[];
  const v = ids.map((id) => findPlayer(pool, id)).filter(Boolean).map((p) => careerOverall(p!, c.progress[p!.id]));
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
}
