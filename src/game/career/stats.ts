import type { DriveSummary } from '../sim/Match';
import { Rng } from '../sim/rng';
import type { Simulation } from '../sim/Simulation';
import type { SimEvent } from '../sim/types';

export interface PlayerStats {
  attempts: number;
  completions: number;
  passYards: number;
  passTd: number;
  intThrown: number;
  catches: number;
  recYards: number;
  yac: number;
  /** Handoffs taken and the yards gained on them. */
  rushes: number;
  rushYards: number;
  td: number;
  dodges: number;
  /** Defensive stats come from the simulated CPU drives. */
  flagPulls: number;
  ints: number;
}

export const emptyStats = (): PlayerStats => ({
  attempts: 0,
  completions: 0,
  passYards: 0,
  passTd: 0,
  intThrown: 0,
  catches: 0,
  recYards: 0,
  yac: 0,
  rushes: 0,
  rushYards: 0,
  td: 0,
  dodges: 0,
  flagPulls: 0,
  ints: 0,
});

/**
 * Collects per-player stats during a career game from the simulation's own
 * events. Player ids are the library ids of the lineup (role -> id).
 */
export class MatchStatsTracker {
  readonly stats: Record<string, PlayerStats> = {};
  private catchX: number | null = null;
  private catcher: string | null = null;
  private rusher: string | null = null;
  private rng = new Rng(Date.now());

  constructor(
    private roleToId: Record<string, string>,
    /** Weight per player for crediting simulated defensive plays (e.g. flag pulling rating). */
    private defenseWeights: Record<string, number>,
  ) {
    for (const id of Object.values(roleToId)) this.stats[id] = emptyStats();
  }

  private of(sim: Simulation, simId: number | null): string | null {
    const p = sim.byId(simId);
    if (!p || p.team !== 'home') return null;
    return this.roleToId[p.role] ?? null;
  }
  private qbId(): string | null {
    return this.roleToId.QB ?? null;
  }

  onEvent(e: SimEvent, sim: Simulation): void {
    const qb = this.qbId();
    switch (e.type) {
      case 'snap':
        this.catchX = null;
        this.catcher = null;
        this.rusher = null;
        break;
      case 'handoff': {
        const id = this.of(sim, e.playerId);
        if (!id) break;
        this.stats[id].rushes++;
        this.rusher = id;
        break;
      }
      case 'throw':
        if (qb) this.stats[qb].attempts++;
        break;
      case 'catch': {
        const id = this.of(sim, e.playerId);
        if (!id) break;
        this.stats[id].catches++;
        if (qb && id !== qb) this.stats[qb].completions++;
        this.catcher = id;
        this.catchX = sim.byId(e.playerId)?.pos.x ?? null;
        break;
      }
      case 'interception':
        if (qb && sim.byId(e.playerId)?.team === 'away') this.stats[qb].intThrown++;
        break;
      case 'flagMiss': {
        const carrier = sim.carrier();
        const id = carrier ? this.of(sim, carrier.id) : null;
        if (id) this.stats[id].dodges++;
        break;
      }
      case 'touchdown': {
        const id = this.of(sim, e.playerId);
        if (!id) break;
        this.stats[id].td++;
        if (qb && sim.passThrown && !sim.intercepted && id !== qb) this.stats[qb].passTd++;
        break;
      }
      case 'dead': {
        const r = e.result;
        if (r.completed && this.catcher && r.team === 'home') {
          const dir = sim.field.dir('home');
          const gain = Math.round((r.spotX - sim.setup.los) * dir);
          const yac = this.catchX === null ? 0 : Math.max(0, Math.round((r.spotX - this.catchX) * dir));
          this.stats[this.catcher].recYards += gain;
          this.stats[this.catcher].yac += yac;
          if (qb) this.stats[qb].passYards += gain;
        }
        if (this.rusher && r.team === 'home' && !r.intercepted) {
          this.stats[this.rusher].rushYards += Math.round((r.spotX - sim.setup.los) * sim.field.dir('home'));
        }
        this.catcher = null;
        this.catchX = null;
        this.rusher = null;
        break;
      }
    }
  }

  /**
   * CPU possessions are simulated (RULES.md), so the plays your defense makes
   * there are credited to your players weighted by their defensive rating.
   */
  onCpuDrive(d: DriveSummary): void {
    const ids = Object.keys(this.defenseWeights);
    if (!ids.length) return;
    const pick = (): string => {
      const total = ids.reduce((s, id) => s + this.defenseWeights[id], 0);
      let r = this.rng.next() * total;
      for (const id of ids) {
        r -= this.defenseWeights[id];
        if (r <= 0) return id;
      }
      return ids[ids.length - 1];
    };
    const pulls = d.outcome === 'downs' ? d.plays : Math.max(0, d.plays - 1);
    for (let i = 0; i < pulls; i++) this.stats[pick()].flagPulls++;
    if (d.outcome === 'int') this.stats[pick()].ints++;
  }
}

export function statLine(s: PlayerStats): string {
  const parts: string[] = [];
  if (s.attempts) parts.push(`${s.completions}/${s.attempts} ${s.passYards} yds${s.passTd ? `, ${s.passTd} TD` : ''}${s.intThrown ? `, ${s.intThrown} INT` : ''}`);
  if (s.catches) parts.push(`${s.catches} rec ${s.recYards} yds`);
  if (s.rushes) parts.push(`${s.rushes} rush ${s.rushYards} yds`);
  if (s.td && !s.attempts) parts.push(`${s.td} TD`);
  if (s.flagPulls) parts.push(`${s.flagPulls} pulls`);
  if (s.ints) parts.push(`${s.ints} INT`);
  if (s.dodges) parts.push(`${s.dodges} dodged`);
  return parts.join(' · ') || 'No stats';
}
