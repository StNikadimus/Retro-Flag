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
  /** Who threw the forward pass this play, and whether the last pass went forward. */
  private thrower: string | null = null;
  private forward = true;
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
    // Career players carry their library id (look), so stats follow the player when he changes
    // spot (double QB plays) or comes off the bench.
    if (p.look) return (this.stats[p.look] ??= emptyStats(), p.look);
    return this.roleToId[p.role] ?? null;
  }
  private qbId(): string | null {
    return this.roleToId.QB ?? null;
  }

  onEvent(e: SimEvent, sim: Simulation): void {
    const qb = this.qbId();
    switch (e.type) {
      case 'snap':
        this.thrower = null;
        this.forward = true;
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
      case 'throw': {
        // Backward passes (pitches, laterals) are not pass attempts; forward ones count for whoever threw them.
        this.forward = e.forward !== false;
        const by = e.passerId !== undefined ? this.of(sim, e.passerId) : qb;
        if (this.forward && by) this.stats[by].attempts++;
        if (this.forward) this.thrower = by;
        break;
      }
      case 'tuck': {
        const id = this.of(sim, e.playerId);
        if (!id) break;
        this.stats[id].rushes++;
        this.rusher = id;
        break;
      }
      case 'catch': {
        const id = this.of(sim, e.playerId);
        if (!id) break;
        if (!this.forward) {
          // He takes a backward pass and runs with it.
          this.stats[id].rushes++;
          this.rusher = id;
          break;
        }
        this.rusher = null;
        this.stats[id].catches++;
        if (this.thrower && id !== this.thrower) this.stats[this.thrower].completions++;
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
        if (this.thrower && this.catcher && sim.forwardPassUsed && !sim.intercepted && id !== this.thrower) this.stats[this.thrower].passTd++;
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
          if (this.thrower) this.stats[this.thrower].passYards += gain;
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
