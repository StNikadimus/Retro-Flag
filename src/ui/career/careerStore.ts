import { useSyncExternalStore } from 'react';
import type { CareerGameSetup, GameController } from '../../game/GameController';
import { attrValue, autoLineup, newCareer, opponentDefense, reconcile, secondQbEntry, simOffense, trainingDefense } from '../../game/career/career';
import { CAREER_CONFIG } from '../../game/career/config';
import { introLeague, nextOpponent } from '../../game/career/league';
import { loadPool, type PlayerPool } from '../../game/career/pool';
import { deleteSlot, listSlots, loadSlot, migrateLegacySave, saveSlot, type SlotInfo } from '../../game/career/save';
import { applyMatch } from '../../game/career/season';
import type { Career } from '../../game/career/types';
import { MatchCoaching, type Personnel } from '../../game/career/coaching/playcalling';
import { assignCoach, careerChemistry, careerStaff, findCoach, loadCoachLibrary, type CoachLibrary } from '../../game/career/coaching/staff';
import type { CoachRole } from '../../game/career/coaching/schema';
import type { Staff } from '../../game/career/coaching/coach';
import { loadTeamLibrary, pickKits, teamByName, type TeamLibrary } from '../../game/looks/teamLibrary';
import type { MatchLooks } from '../../game/render/looks';

export type CareerView =
  | { kind: 'main' }
  | { kind: 'roster' }
  | { kind: 'player'; id: string; from: 'roster' | 'draft' | 'report' | 'main' }
  | { kind: 'staff' }
  | { kind: 'coach'; id: string }
  | { kind: 'pregame' }
  | { kind: 'training' };

export interface CareerState {
  /** The front screen while no career is open: the save selector (always first at launch) or exhibition. */
  home: 'saves' | 'exhibition';
  /** Save slots for the selector. */
  slots: SlotInfo[];
  /** The slot the open career is saved in. */
  slot: number | null;
  open: boolean;
  loading: boolean;
  pool: PlayerPool | null;
  coaches: CoachLibrary;
  career: Career | null;
  view: CareerView;
  message: { text: string; tone: 'good' | 'bad' } | null;
  saveError: string | null;
}

type Listener = () => void;

/**
 * Career screens' state. The career itself is written to the device save on
 * every change (see game/career/save.ts), so nothing is lost if the app closes.
 */
class CareerStore {
  private state: CareerState = { home: 'saves', slots: [], slot: null, open: false, loading: false, pool: null, coaches: { coaches: [] }, career: null, view: { kind: 'main' }, message: null, saveError: null };
  private listeners = new Set<Listener>();
  private controller: GameController | null = null;
  private msgTimer = 0;

  get = (): CareerState => this.state;
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private set(p: Partial<CareerState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }

  attach(c: GameController) {
    this.controller = c;
    c.onCareerEnd = (r) => {
      const { career, pool } = this.state;
      if (!career || !pool) return;
      this.commit(applyMatch(career, pool, r, this.state.coaches));
      this.set({ open: true, view: { kind: 'main' } });
    };
    c.onTutorialEnd = (r) => {
      const { career, pool } = this.state;
      if (!career || !pool) return;
      const lessons = [...new Set([...career.tutorial.lessons, ...r.lessons])];
      if (career.stage !== 'tutorial') {
        // A lesson replayed from the hub: remember it, keep the season where it is.
        this.commit({ ...career, tutorial: { ...career.tutorial, lessons } });
        this.set({ open: true, view: { kind: 'training' } });
        return;
      }
      this.commit({
        ...career,
        tutorial: { done: true, skipped: r.skipped, lessons },
        league: introLeague(pool, career.teamName),
        stage: 'league',
      });
      this.set({ open: true, view: { kind: 'main' } });
    };
  }

  /**
   * Runs at every launch: the save selector is always the first screen, and no
   * career opens until the player picks a slot. The old single save moves into a slot once.
   */
  async init() {
    migrateLegacySave();
    this.set({ home: 'saves', open: false, slot: null, career: null, slots: listSlots(), loading: true });
    const [pool, coaches] = await Promise.all([loadPool(), loadCoachLibrary()]);
    this.set({ pool, coaches, loading: false });
  }

  refreshSlots() {
    this.set({ slots: listSlots() });
  }

  /** Opens a slot: its career, or the new-career setup when the slot is empty. */
  async open(slot: number) {
    this.set({ open: true, loading: true, slot, view: { kind: 'main' }, career: null });
    const [pool, coaches] = await Promise.all([loadPool(), loadCoachLibrary()]);
    const { career, recovered } = loadSlot(slot);
    const fixed = career ? reconcile(career, pool) : null;
    this.set({ pool, coaches, career: fixed, loading: false });
    if (fixed && fixed !== career) this.commit(fixed);
    if (recovered) this.toast('This save was damaged, so its backup copy was loaded.', 'bad');
  }

  /** Back to the save selector. */
  close() {
    this.set({ open: false, home: 'saves', slot: null, career: null, slots: listSlots() });
  }

  exhibition() {
    this.set({ home: 'exhibition' });
  }

  deleteSave(slot: number) {
    deleteSlot(slot);
    this.refreshSlots();
    this.toast(`Save ${slot} deleted.`);
  }

  go(view: CareerView) {
    this.set({ view });
  }

  toast(text: string, tone: 'good' | 'bad' = 'good') {
    window.clearTimeout(this.msgTimer);
    this.set({ message: { text, tone } });
    this.msgTimer = window.setTimeout(() => this.set({ message: null }), 3200);
  }

  /** Saves and publishes a new career state. */
  commit(c: Career) {
    const slot = this.state.slot;
    if (slot == null) return;
    const err = saveSlot(slot, c);
    this.set({ career: c, saveError: err });
    if (err) this.toast(`Could not save: ${err}`, 'bad');
  }

  /** Runs a career change; rule violations (thrown errors) become a message instead of a crash. */
  update(fn: (c: Career, pool: PlayerPool) => Career): boolean {
    const { career, pool } = this.state;
    if (!career || !pool) return false;
    try {
      this.commit(fn(career, pool));
      return true;
    } catch (e) {
      this.toast(e instanceof Error ? e.message : String(e), 'bad');
      return false;
    }
  }

  /** Creates the slot's career: team, name and the starting coaching staff (any role may stay vacant). */
  start(team: { name: string; abbr: string; color: string }, careerName: string, staff: Staff) {
    const pool = this.state.pool;
    if (!pool) return;
    let c: Career = { ...newCareer(pool, team), careerName: careerName.trim() || undefined };
    for (const role of ['HC', 'OC', 'DC'] as const) {
      const id = staff[role];
      if (id && findCoach(this.state.coaches, id)) c = assignCoach(c, this.state.coaches, role, id);
    }
    this.commit(c);
    this.set({ view: { kind: 'main' } });
  }

  /** Deletes the open career's save and returns to the save selector. */
  abandon() {
    if (this.state.slot != null) deleteSlot(this.state.slot);
    this.close();
  }

  private setup(c: Career, pool: PlayerPool, away: CareerGameSetup['away']): CareerGameSetup | null {
    const off = simOffense(c, pool);
    if (!off) return null;
    const weights: Record<string, number> = {};
    for (const id of Object.values(off.roleToId)) {
      const p = pool.players.find((x) => x.id === id)!;
      weights[id] = Math.pow(attrValue(p, c.progress[id], 'flagPulling') / 50, 2);
    }
    return {
      offense: off.entries,
      qb2: secondQbEntry(c, pool) ?? undefined,
      defense: opponentDefense(away.strength, pool, c.roster, away.name),
      roleToId: off.roleToId,
      defenseWeights: weights,
      home: { name: c.teamName, abbr: c.teamAbbr },
      away,
    };
  }

  /** The match's coaching: your OC and DC (if hired) and the opponent's coach. */
  private coaching(c: Career, pool: PlayerPool, away: CareerGameSetup['away']): MatchCoaching {
    const lib = this.state.coaches;
    const staff = careerStaff(c);
    const slot = (r: CoachRole) => {
      const coach = findCoach(lib, staff[r]);
      return coach ? { coach, prog: c.coaches?.[coach.id] } : null;
    };
    return new MatchCoaching(slot('OC'), slot('DC'), careerChemistry(c, lib), away, this.personnel(c, pool));
  }

  /** Your lineup's abilities, 0..1, for play calling and the OC's play recommendations. */
  personnel(c: Career, pool: PlayerPool): Personnel {
    const val = (role: string, k: Parameters<typeof attrValue>[2]) => {
      const id = c.lineup[role as keyof Career['lineup']];
      const p = id ? pool.players.find((x) => x.id === id) : undefined;
      return p ? attrValue(p, c.progress[p.id], k) / 99 : 0.5;
    };
    const rec = ['X', 'Y', 'Z', 'C'];
    const avg = (k: Parameters<typeof attrValue>[2]) => rec.reduce((a, r) => a + val(r, k), 0) / rec.length;
    const all = ['QB', ...rec];
    const team = (k: Parameters<typeof attrValue>[2]) => all.reduce((a, r) => a + val(r, k), 0) / all.length;
    return {
      speed: avg('speed'),
      catching: avg('catching'),
      agility: avg('agility'),
      accuracy: val('QB', 'throwing'),
      power: val('QB', 'throwPower'),
      pulling: team('flagPulling'),
      awareness: team('awareness'),
      defSpeed: team('speed'),
      qb2Arm: Math.max(...rec.map((r) => (val(r, 'throwing') + val(r, 'throwPower')) / 2)),
    };
  }

  /** Hires a coach for a role (null leaves it vacant). One coach may hold several roles. */
  assignCoach(role: CoachRole, coachId: string | null) {
    this.update((c) => assignCoach(c, this.state.coaches, role, coachId));
  }

  /** The tutorial; `only` replays just these lessons (from the hub, any time). */
  startTutorial(only?: string[]) {
    const { career, pool } = this.state;
    const c = this.controller;
    if (!career || !pool || !c) return;
    const s = this.setup(career, pool, { name: 'Training squad', abbr: 'TRN', strength: 0 });
    if (!s) return this.toast('Fill all five lineup spots first.', 'bad');
    s.defense = trainingDefense(pool, career.roster);
    if (career.stage === 'starters') this.commit({ ...career, stage: 'tutorial' });
    void this.matchLooks(career, s.away).then((looks) => {
      s.looks = { ...looks, extraHome: s.qb2?.look ? [s.qb2.look] : undefined };
      c.startTutorial(s, only);
    });
  }

  /** Opens the pre-game screen (kits), or says why the match cannot start yet. */
  preGame() {
    const { career, pool } = this.state;
    if (!career || !pool) return;
    if (!simOffense(career, pool)) return this.toast(`Fill all ${CAREER_CONFIG.lineupSize} lineup spots before playing.`, 'bad');
    this.go({ kind: 'pregame' });
  }

  /** Starts the next match in the kits picked on the pre-game screen. */
  async playMatch(kits: { home?: string; away?: string } = {}) {
    const { career, pool } = this.state;
    const c = this.controller;
    if (!career || !pool || !c) return;
    const opp = nextOpponent(career, pool);
    const s = this.setup(career, pool, opp);
    if (!s) return this.toast(`Fill all ${CAREER_CONFIG.lineupSize} lineup spots before playing.`, 'bad');
    s.coaching = this.coaching(career, pool, opp);
    if (kits.home && kits.home !== career.kit) this.commit({ ...career, kit: kits.home });
    s.looks = await this.matchLooks(career, opp, kits);
    // The 2ND QB may come off the bench for double QB plays: load his look too.
    if (s.qb2?.look) s.looks = { ...s.looks, extraHome: [s.qb2.look] };
    this.go({ kind: 'main' });
    c.startCareerGame(s);
  }

  /** Teams, kits, player looks and stadium for a match (your stadium). */
  async matchLooks(career: Career, opp: { name: string; abbr: string }, kits: { home?: string; away?: string } = {}): Promise<MatchLooks> {
    const lib = await loadTeamLibrary(import.meta.env.BASE_URL ?? './');
    return matchLooksFrom(lib, career, opp, kits);
  }

  /** Fills empty lineup spots with the best fits. */
  fillLineup() {
    this.update((c, pool) => ({ ...c, lineup: { ...autoLineup(c, pool), ...Object.fromEntries(Object.entries(c.lineup).filter(([, v]) => v)) } }));
  }
}

export const careerStore = new CareerStore();
export const useCareer = (): CareerState => useSyncExternalStore(careerStore.subscribe, careerStore.get);

/** Both teams and their kits: yours (last pick or the team's default) and theirs (picked to stand out). */
export function matchLooksFrom(lib: TeamLibrary | null, career: Career, opp: { name: string; abbr: string }, kits: { home?: string; away?: string } = {}): MatchLooks {
  const home = teamByName(lib, career.teamName, career.teamAbbr, career.teamColor);
  const away = teamByName(lib, opp.name, opp.abbr);
  const picked = pickKits(home, away, kits.home ?? career.kit);
  const awayKit = away.kits.find((k) => k.id === kits.away) ?? picked.away;
  return { lib, home: { team: home, kit: picked.home }, away: { team: away, kit: awayKit }, venue: home };
}
