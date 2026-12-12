import { uid } from './images';
import type { Draft, Player, Project, Roster, Team } from './types';

/*
 * Players, teams and rosters are separate records:
 *   players  global pool; a player belongs to no team
 *   teams    identity only: name, branding, kits, stadium
 *   rosters  player id references for one game, career or custom team instance
 *   drafts   (future) build rosters by picking from the pool
 * Everything here works on a project draft inside store.update().
 */

export function newRoster(p: Project, partial: Partial<Roster> = {}): Roster {
  return { id: uid('ros_'), name: `Roster ${p.rosters.length + 1}`, teamId: null, side: null, source: 'custom', draftId: null, slots: [], kitModelId: null, ...partial };
}

/** Finished players on a roster, in roster order. */
export function rosterPlayers(p: Project, r: Roster): Player[] {
  return r.slots.map((s) => p.players.find((x) => x.id === s.playerId)).filter((x): x is Player => !!x && !x.unfinished);
}

export function rosterTeam(p: Project, r: Roster): Team | null {
  return p.teams.find((t) => t.id === r.teamId) ?? null;
}

/** Rosters a player is listed on (a player may be on several, one per game or career). */
export function rostersWith(p: Project, playerId: string): Roster[] {
  return p.rosters.filter((r) => r.slots.some((s) => s.playerId === playerId));
}

export function addToRoster(r: Roster, playerId: string) {
  if (!r.slots.some((s) => s.playerId === playerId)) r.slots.push({ playerId, starter: false, role: '' });
  r.kitModelId ??= playerId;
}

export function removeFromRoster(r: Roster, playerId: string) {
  r.slots = r.slots.filter((s) => s.playerId !== playerId);
  if (r.kitModelId === playerId) r.kitModelId = r.slots[0]?.playerId ?? null;
}

/* ---------- future draft system: data rules only ---------- */

/** Players still available in a draft: in its pool and not yet picked. */
export function draftAvailable(p: Project, d: Draft): Player[] {
  const picked = new Set(d.picks.map((x) => x.playerId));
  const pool = d.poolPlayerIds ? new Set(d.poolPlayerIds) : null;
  return p.players.filter((pl) => !pl.unfinished && !picked.has(pl.id) && (!pool || pool.has(pl.id)));
}

/** Records a pick and adds the player to the roster. Refuses a player already drafted in this draft. */
export function draftPick(p: Project, d: Draft, rosterId: string, playerId: string): boolean {
  if (!d.rosterIds.includes(rosterId) || !draftAvailable(p, d).some((x) => x.id === playerId)) return false;
  const r = p.rosters.find((x) => x.id === rosterId);
  if (!r) return false;
  d.picks.push({ playerId, rosterId, pick: d.picks.length + 1 });
  addToRoster(r, playerId);
  return true;
}

/* ---------- library operations ---------- */

export function duplicatePlayer(p: Project, id: string): string | null {
  const src = p.players.find((x) => x.id === id);
  if (!src) return null;
  const used = new Set(p.players.map((x) => x.number));
  let n = src.number;
  while (used.has(n) && n < 99) n++;
  const copy: Player = { ...structuredClone(src), id: uid('pl_'), lastName: `${src.lastName} (copy)`.trim(), number: n };
  delete copy.unfinished;
  p.players.splice(p.players.indexOf(src) + 1, 0, copy);
  return copy.id;
}

/** Deletes players from the pool and every roster and draft that referenced them. */
export function deletePlayers(p: Project, ids: string[]) {
  const set = new Set(ids);
  p.players = p.players.filter((x) => !set.has(x.id));
  for (const r of p.rosters) for (const id of ids) removeFromRoster(r, id);
  for (const d of p.drafts) {
    d.picks = d.picks.filter((x) => !set.has(x.playerId));
    if (d.poolPlayerIds) d.poolPlayerIds = d.poolPlayerIds.filter((x) => !set.has(x));
  }
}

/** Copies a team with its own copies of the kits, so editing one never changes the other. */
export function duplicateTeam(p: Project, id: string): string | null {
  const src = p.teams.find((x) => x.id === id);
  if (!src) return null;
  const copy: Team = { ...structuredClone(src), id: uid('team_'), name: `${src.name} (copy)` };
  delete copy.unfinished;
  copy.uniformIds = src.uniformIds.map((uidOld) => {
    const u = p.uniforms.find((x) => x.id === uidOld);
    if (!u) return uidOld;
    const nu = { ...structuredClone(u), id: uid('uni_'), name: u.name.replace(src.name, copy.name) };
    p.uniforms.push(nu);
    if (src.activeUniformId === u.id) copy.activeUniformId = nu.id;
    return nu.id;
  });
  if (copy.stadium) copy.stadium.name = copy.stadium.name.replace(src.name, copy.name);
  p.teams.splice(p.teams.indexOf(src) + 1, 0, copy);
  return copy.id;
}

/** Deletes a team and the kits only it uses. Players are untouched; rosters keep their players and lose the identity. */
export function deleteTeam(p: Project, id: string) {
  const t = p.teams.find((x) => x.id === id);
  if (!t) return;
  const own = new Set(t.uniformIds.filter((u) => !p.teams.some((x) => x.id !== id && x.uniformIds.includes(u))));
  p.uniforms = p.uniforms.filter((u) => !own.has(u.id));
  p.teams = p.teams.filter((x) => x.id !== id);
  for (const pl of p.players) if (pl.appearance.uniformId && own.has(pl.appearance.uniformId)) pl.appearance.uniformId = null;
  for (const r of p.rosters) if (r.teamId === id) r.teamId = null;
}

/* ---------- migration ---------- */

interface LegacyTeam extends Team {
  roster?: Roster['slots'];
  kitModelId?: string | null;
  side?: 'home' | 'away';
  draft?: { step: number };
}

/**
 * Schema 1 kept the roster, kit model and game side inside each team. Each team
 * that had players becomes a roster that plays as that team, so nothing is lost.
 */
export function migrateRosters(p: Project) {
  p.rosters ??= [];
  p.drafts ??= [];
  for (const t of p.teams as LegacyTeam[]) {
    // Players used to take their kit from their team; keep that look as their own chosen kit.
    const kit = t.activeUniformId ?? t.uniformIds[0] ?? null;
    for (const slot of t.roster ?? []) {
      const pl = p.players.find((x) => x.id === slot.playerId);
      if (pl && !pl.appearance.uniformId && kit) pl.appearance.uniformId = kit;
    }
    if (t.roster?.length && !p.rosters.some((r) => r.teamId === t.id && r.name === t.name)) {
      p.rosters.push(newRoster(p, { name: t.name, teamId: t.id, side: t.side ?? null, slots: t.roster, kitModelId: t.kitModelId ?? t.roster[0]?.playerId ?? null }));
    }
    if (t.draft) t.unfinished ??= t.draft;
    delete t.roster;
    delete t.kitModelId;
    delete t.side;
    delete t.draft;
  }
  for (const pl of p.players as (Player & { draft?: { step: number } })[]) {
    if (pl.draft) pl.unfinished ??= { step: pl.draft.step };
    delete pl.draft;
  }
}
