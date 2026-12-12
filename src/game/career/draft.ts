import { Rng } from '../sim/rng';
import { capInfo, findPlayer, money, newProgress, salaryFor, autoLineup } from './career';
import { CAREER_CONFIG } from './config';
import { baseOverall, playerName, type PlayerPool, type PoolPlayer } from './pool';
import type { Career, DraftState } from './types';

/**
 * Three-stage draft (stage count, sizes, picks and order come from
 * CAREER_CONFIG.draft). Boards are fixed when the draft starts, so closing the
 * app and coming back shows the same players and picks.
 */

const stages = () => CAREER_CONFIG.draft.stages;

/** Which stage a player belongs to by overall, or -1 when no stage range holds him. */
export function stageFor(p: PoolPlayer, pool?: PlayerPool): number {
  // A stage chosen in the studio wins over the overall.
  if (p.draftStage != null && p.draftStage >= 0 && p.draftStage < stages().length) return p.draftStage;
  const o = baseOverall(p);
  // Tier borders come from the studio export when set; otherwise CAREER_CONFIG.
  if (pool?.draftTiers) {
    const t = pool.draftTiers;
    return o >= t.elite ? 0 : o >= t.competitive ? 1 : 2;
  }
  return stages().findIndex((s) => o >= s.minOverall && o <= s.maxOverall);
}

export function startDraft(c: Career, pool: PlayerPool): Career {
  const owned = new Set(c.roster);
  const boards: string[][] = stages().map(() => []);
  const free = pool.players.filter((p) => !owned.has(p.id)).sort((a, b) => baseOverall(b) - baseOverall(a));
  for (const p of free) {
    const s = stageFor(p, pool);
    if (s >= 0 && boards[s].length < stages()[s].poolSize) boards[s].push(p.id);
  }
  const draft: DraftState = { stage: 0, boards, picks: [], done: false };
  return { ...c, stage: 'draft', draft };
}

export const pickedIds = (d: DraftState): Set<string> => new Set(d.picks.map((p) => p.playerId));

/** Players still on the current (or given) stage board. */
export function available(c: Career, pool: PlayerPool, stage = c.draft?.stage ?? 0): PoolPlayer[] {
  const d = c.draft;
  if (!d) return [];
  const taken = pickedIds(d);
  const owned = new Set(c.roster);
  return (d.boards[stage] ?? []).filter((id) => !taken.has(id) && !owned.has(id)).map((id) => findPlayer(pool, id)).filter((p): p is PoolPlayer => !!p);
}

export function yourPicks(c: Career, stage: number): number {
  return c.draft?.picks.filter((p) => p.stage === stage && p.by === 'you').length ?? 0;
}
export function picksLeft(c: Career, stage = c.draft?.stage ?? 0): number {
  const s = stages()[stage];
  return s ? Math.max(0, s.picks - yourPicks(c, stage)) : 0;
}

export type DraftCheck = { ok: true } | { ok: false; reason: string };

/** Every rule a pick must pass. The UI shows `reason` on cards that cannot be picked. */
export function canDraft(c: Career, pool: PlayerPool, playerId: string): DraftCheck {
  const d = c.draft;
  if (!d || d.done) return { ok: false, reason: 'The draft is over.' };
  const p = findPlayer(pool, playerId);
  if (!p) return { ok: false, reason: 'This player is no longer in the Player Library.' };
  if (pickedIds(d).has(playerId)) return { ok: false, reason: 'Already drafted.' };
  if (c.roster.includes(playerId)) return { ok: false, reason: 'Already on your roster.' };
  if (!(d.boards[d.stage] ?? []).includes(playerId)) return { ok: false, reason: 'Not available in this stage.' };
  if (picksLeft(c) <= 0) return { ok: false, reason: 'No picks left in this stage.' };
  const salary = salaryFor(p);
  const cap = capInfo(c);
  if (salary > cap.remaining + 1e-9)
    return { ok: false, reason: `Salary ${money(salary)} is more than your remaining cap of ${money(cap.remaining)}.` };
  return { ok: true };
}

/** CPU teams take the best player the stage can spare (never one you would need to fill your picks). */
function cpuPick(c: Career, pool: PlayerPool, by: string, rng: Rng): Career {
  const d = c.draft!;
  const left = available(c, pool);
  const spare = left.length - picksLeft(c);
  if (spare <= 0) return c;
  // Mostly the best player, sometimes the second or third (CPU teams have needs too).
  const idx = Math.min(left.length - 1, rng.chance(0.6) ? 0 : rng.int(Math.min(3, left.length)));
  const p = left[idx];
  return { ...c, draft: { ...d, picks: [...d.picks, { stage: d.stage, by, playerId: p.id, pickNo: d.picks.length + 1 }] } };
}

function runCpu(c: Career, pool: PlayerPool, slots: ('you' | 'cpu')[], cpuNames: string[]): Career {
  const rng = new Rng((c.draft?.picks.length ?? 0) * 7919 + c.id.length * 31 + 17);
  let n = 0;
  for (const s of slots) {
    if (s !== 'cpu') continue;
    c = cpuPick(c, pool, cpuNames[(c.draft!.picks.length + n++) % Math.max(1, cpuNames.length)] ?? 'League team', rng);
  }
  return c;
}

/** Drafts a player for the user, then lets the CPU teams after you in the order pick. Throws when the pick breaks a rule. */
export function draftPlayer(c: Career, pool: PlayerPool, playerId: string, cpuNames: string[]): Career {
  const check = canDraft(c, pool, playerId);
  if (!check.ok) throw new Error(check.reason);
  const d = c.draft!;
  const p = findPlayer(pool, playerId)!;
  let next: Career = {
    ...c,
    roster: [...c.roster, p.id],
    progress: { ...c.progress, [p.id]: newProgress(p, 'draft', d.stage) },
    draft: { ...d, picks: [...d.picks, { stage: d.stage, by: 'you', playerId: p.id, pickNo: d.picks.length + 1 }] },
  };
  const order = CAREER_CONFIG.draft.order;
  const me = Math.max(0, order.indexOf('you'));
  // CPU teams after you this round, then those before you in the next round.
  next = runCpu(next, pool, [...order.slice(me + 1), ...(picksLeft(next) > 0 ? order.slice(0, me) : [])], cpuNames);
  return next;
}

/** Moves to the next stage (allowed with picks left, e.g. when nobody fits the cap). Finishing the last stage ends the draft. */
export function nextStage(c: Career, pool: PlayerPool): Career {
  const d = c.draft;
  if (!d || d.done) return c;
  if (d.stage + 1 >= stages().length) {
    // New players usually beat the starters, so the lineup is rebuilt from the whole roster (the user can change it after).
    const done: Career = { ...c, draft: { ...d, done: true }, stage: 'draftSummary' };
    return { ...done, lineup: autoLineup(done, pool) };
  }
  return { ...c, draft: { ...d, stage: d.stage + 1 } };
}

/** Readable reason a stage is short of players, or null. */
export function stageShortage(c: Career, pool: PlayerPool, stage = c.draft?.stage ?? 0): string | null {
  const s = stages()[stage];
  if (!s) return null;
  const left = available(c, pool, stage).length;
  const need = picksLeft(c, stage);
  if (left === 0 && need > 0) return `No ${s.name.toLowerCase()} are left in the Player Library. You can move on with ${need} pick${need > 1 ? 's' : ''} unused.`;
  if (left < need) return `Only ${left} player${left === 1 ? '' : 's'} left for ${need} picks.`;
  return null;
}

export function draftSummary(c: Career, pool: PlayerPool) {
  const d = c.draft;
  const mine = (d?.picks ?? []).filter((p) => p.by === 'you').map((p) => ({ pick: p, player: findPlayer(pool, p.playerId) })).filter((x) => x.player);
  const others = (d?.picks ?? []).filter((p) => p.by !== 'you').map((p) => ({ pick: p, name: findPlayer(pool, p.playerId) ? playerName(findPlayer(pool, p.playerId)!) : 'Unknown' }));
  return { mine, others };
}
