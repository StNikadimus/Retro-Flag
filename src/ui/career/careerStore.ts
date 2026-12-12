import { useSyncExternalStore } from 'react';
import type { CareerGameSetup, GameController } from '../../game/GameController';
import { attrValue, autoLineup, newCareer, opponentDefense, reconcile, simOffense, trainingDefense } from '../../game/career/career';
import { CAREER_CONFIG } from '../../game/career/config';
import { introLeague, nextOpponent } from '../../game/career/league';
import { loadPool, type PlayerPool } from '../../game/career/pool';
import { deleteCareer, loadCareer, saveCareer } from '../../game/career/save';
import { applyMatch } from '../../game/career/season';
import type { Career } from '../../game/career/types';
import { MatchCoaching, type Personnel } from '../../game/career/coaching/playcalling';
import { assignCoach, careerChemistry, careerStaff, findCoach, loadCoachLibrary, type CoachLibrary } from '../../game/career/coaching/staff';
import type { CoachRole } from '../../game/career/coaching/schema';

export type CareerView =
  | { kind: 'main' }
  | { kind: 'roster' }
  | { kind: 'player'; id: string; from: 'roster' | 'draft' | 'report' | 'main' }
  | { kind: 'staff' }
  | { kind: 'coach'; id: string };

export interface CareerState {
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
  private state: CareerState = { open: false, loading: false, pool: null, coaches: { coaches: [] }, career: null, view: { kind: 'main' }, message: null, saveError: null };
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
      this.commit({
        ...career,
        tutorial: { done: true, skipped: r.skipped, lessons: r.lessons },
        league: introLeague(pool, career.teamName),
        stage: 'league',
      });
      this.set({ open: true, view: { kind: 'main' } });
    };
  }

  async open() {
    this.set({ open: true, loading: true, view: { kind: 'main' } });
    const [pool, coaches] = await Promise.all([loadPool(), loadCoachLibrary()]);
    const { career, recovered } = loadCareer();
    const fixed = career ? reconcile(career, pool) : null;
    this.set({ pool, coaches, career: fixed, loading: false });
    if (fixed && fixed !== career) this.commit(fixed);
    if (recovered) this.toast('Your last save was damaged, so the backup copy was loaded.', 'bad');
  }

  close() {
    this.set({ open: false });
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
    const err = saveCareer(c);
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

  start(team: { name: string; abbr: string; color: string }) {
    const pool = this.state.pool;
    if (!pool) return;
    this.commit(newCareer(pool, team));
    this.set({ view: { kind: 'main' } });
  }

  abandon() {
    deleteCareer();
    this.set({ career: null, view: { kind: 'main' } });
  }

  private setup(c: Career, pool: PlayerPool, away: CareerGameSetup['away']): CareerGameSetup | null {
    const off = simOffense(c, pool);
    if (!off) return null;
    const weights: Record<string, number> = {};
    for (const id of Object.values(off.roleToId)) {
      const p = pool.players.find((x) => x.id === id)!;
      weights[id] = Math.pow(attrValue(p, c.progress[id], 'flagPulling') / 50, 2);
    }
    return { offense: off.entries, defense: opponentDefense(away.strength), roleToId: off.roleToId, defenseWeights: weights, home: { name: c.teamName, abbr: c.teamAbbr }, away };
  }

  /** The match's coaching: your OC and DC (if hired) and the opponent's coach. */
  private coaching(c: Career, pool: PlayerPool, away: CareerGameSetup['away']): MatchCoaching {
    const lib = this.state.coaches;
    const staff = careerStaff(c);
    const slot = (r: CoachRole) => {
      const coach = findCoach(lib, staff[r]);
      return coach ? { coach, prog: c.coaches?.[coach.id] } : null;
    };
    const val = (role: string, k: Parameters<typeof attrValue>[2]) => {
      const id = c.lineup[role as keyof Career['lineup']];
      const p = id ? pool.players.find((x) => x.id === id) : undefined;
      return p ? attrValue(p, c.progress[p.id], k) / 99 : 0.5;
    };
    const rec = ['X', 'Y', 'Z', 'C'];
    const avg = (k: Parameters<typeof attrValue>[2]) => rec.reduce((a, r) => a + val(r, k), 0) / rec.length;
    const personnel: Personnel = { speed: avg('speed'), catching: avg('catching'), agility: avg('agility'), accuracy: val('QB', 'throwing'), power: val('QB', 'throwPower') };
    return new MatchCoaching(slot('OC'), slot('DC'), careerChemistry(c, lib), away, personnel);
  }

  /** Hires a coach for a role (null leaves it vacant). One coach may hold several roles. */
  assignCoach(role: CoachRole, coachId: string | null) {
    this.update((c) => assignCoach(c, this.state.coaches, role, coachId));
  }

  startTutorial() {
    const { career, pool } = this.state;
    const c = this.controller;
    if (!career || !pool || !c) return;
    const s = this.setup(career, pool, { name: 'Training squad', abbr: 'TRN', strength: 0 });
    if (!s) return this.toast('Fill all five lineup spots first.', 'bad');
    s.defense = trainingDefense();
    if (career.stage !== 'tutorial') this.commit({ ...career, stage: 'tutorial' });
    c.startTutorial(s);
  }

  playMatch() {
    const { career, pool } = this.state;
    const c = this.controller;
    if (!career || !pool || !c) return;
    const opp = nextOpponent(career, pool);
    const s = this.setup(career, pool, opp);
    if (!s) return this.toast(`Fill all ${CAREER_CONFIG.lineupSize} lineup spots before playing.`, 'bad');
    s.coaching = this.coaching(career, pool, opp);
    c.startCareerGame(s);
  }

  /** Fills empty lineup spots with the best fits. */
  fillLineup() {
    this.update((c, pool) => ({ ...c, lineup: { ...autoLineup(c, pool), ...Object.fromEntries(Object.entries(c.lineup).filter(([, v]) => v)) } }));
  }
}

export const careerStore = new CareerStore();
export const useCareer = (): CareerState => useSyncExternalStore(careerStore.subscribe, careerStore.get);
