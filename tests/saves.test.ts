import { beforeEach, describe, expect, it } from 'vitest';
import { deleteSlot, listSlots, loadSlot, migrateLegacySave, saveSlot, SLOT_COUNT } from '../src/game/career/save';
import type { Career } from '../src/game/career/types';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const career = (team: string): Career =>
  ({ format: 'retro-flag-career', version: 1, id: team, createdAt: '', updatedAt: '', teamName: team, teamAbbr: 'T', teamColor: '#fff', stage: 'season', starters: [], roster: [], lineup: {}, progress: {}, salaryCap: 1, tutorial: { done: true, skipped: false, lessons: [] }, league: null, draft: null, matches: [], pendingReport: null, missing: [] }) as Career;

let store: MemStorage;
beforeEach(() => {
  store = new MemStorage();
  (globalThis as { localStorage?: unknown }).localStorage = store;
});

describe('save slots', () => {
  it('lists five empty slots on a fresh device', () => {
    expect(listSlots()).toHaveLength(SLOT_COUNT);
    expect(listSlots().every((s) => s.career === null)).toBe(true);
  });

  it('keeps careers in different slots independent', () => {
    saveSlot(1, career('Hawks'));
    saveSlot(3, career('Comets'));
    expect(loadSlot(1).career?.teamName).toBe('Hawks');
    expect(loadSlot(3).career?.teamName).toBe('Comets');
    saveSlot(1, { ...career('Hawks'), stage: 'draft' });
    expect(loadSlot(3).career?.stage).toBe('season');
    deleteSlot(1);
    expect(loadSlot(1).career).toBeNull();
    expect(loadSlot(3).career?.teamName).toBe('Comets');
  });

  it('a deleted slot does not come back from its backup', () => {
    saveSlot(2, career('A'));
    saveSlot(2, career('B'));
    deleteSlot(2);
    expect(loadSlot(2).career).toBeNull();
    expect(store.getItem('retroflag.save.2.deleted')).toContain('"B"');
  });

  it('loads the backup when the main copy is damaged', () => {
    saveSlot(4, career('A'));
    saveSlot(4, career('B'));
    store.setItem('retroflag.save.4', '{broken');
    const s = loadSlot(4);
    expect(s.career?.teamName).toBe('A');
    expect(s.recovered).toBe(true);
  });

  it('moves the old single save into slot 1 once and keeps the original', () => {
    const old = JSON.stringify(career('Legacy'));
    store.setItem('retroflag.career.v1', old);
    expect(migrateLegacySave()).toBe(true);
    expect(loadSlot(1).career?.teamName).toBe('Legacy');
    expect(store.getItem('retroflag.career.v1')).toBe(old);
    expect(store.getItem('retroflag.career.v1.premigration')).toBe(old);
    // Running again (every launch) does not duplicate it.
    expect(migrateLegacySave()).toBe(false);
    expect(listSlots().filter((s) => s.career).length).toBe(1);
  });

  it('never overwrites an existing slot when migrating', () => {
    saveSlot(1, career('Mine'));
    store.setItem('retroflag.career.v1', JSON.stringify(career('Legacy')));
    migrateLegacySave();
    expect(loadSlot(1).career?.teamName).toBe('Mine');
    expect(loadSlot(2).career?.teamName).toBe('Legacy');
  });
});

describe('team name typo fix', () => {
  it('renames the misspelled league team in old saves and merges the duplicate row', async () => {
    const { fixTeamNames } = await import('../src/game/career/save');
    const c = {
      league: { season: 'x', champion: 'Velenje Black Miers', table: [
        { team: 'Velenje Black Miers', w: 9, l: 1, pf: 1, pa: 0 },
        { team: 'Celje Storm', w: 5, l: 5, pf: 1, pa: 0 },
        { team: 'Velenje Black Miners', w: 3, l: 7, pf: 1, pa: 0 },
      ] },
      matches: [{ opponent: 'Velenje Black Miers' }, { opponent: 'Celje Storm' }],
    } as never;
    const out = fixTeamNames(c) as unknown as { league: { champion: string; table: { team: string; w: number }[] }; matches: { opponent: string }[] };
    expect(out.league.champion).toBe('Velenje Black Miners');
    expect(out.league.table.map((r) => `${r.team}:${r.w}`)).toEqual(['Velenje Black Miners:9', 'Celje Storm:5']);
    expect(out.matches.map((m) => m.opponent)).toEqual(['Velenje Black Miners', 'Celje Storm']);
  });
});
