import type { Career } from './types';

/**
 * Career save on the device (localStorage, which the iOS build keeps in its
 * WebView storage). The game had no save system before; this is its only one.
 * Every change is written straight away, and the previous version is kept as a
 * backup so a damaged save can be recovered.
 */

const KEY = 'retroflag.career.v1';
const BACKUP = 'retroflag.career.v1.backup';

function valid(c: unknown): c is Career {
  const x = c as Career;
  return !!x && x.format === 'retro-flag-career' && x.version === 1 && Array.isArray(x.roster) && typeof x.progress === 'object';
}

/** Team names the game once spelled wrong, and the right spelling. */
const RENAMED: Record<string, string> = { 'Velenje Black Miers': 'Velenje Black Miners' };

/** Fixes old team-name typos in a loaded save (league table, champion, match history). Nothing else changes. */
export function fixTeamNames(c: Career): Career {
  const fix = (n: string) => RENAMED[n] ?? n;
  if (c.league) {
    const seen = new Set<string>();
    c.league.champion = fix(c.league.champion);
    // The misspelled team and the library team were two rows: keep the first (higher) one.
    c.league.table = c.league.table.map((r) => ({ ...r, team: fix(r.team) })).filter((r) => !seen.has(r.team) && !!seen.add(r.team));
  }
  for (const m of c.matches ?? []) m.opponent = fix(m.opponent);
  return c;
}

function read(key: string): Career | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return valid(c) ? fixTeamNames(c) : null;
  } catch {
    return null;
  }
}

export function loadCareer(): { career: Career | null; recovered: boolean } {
  const main = read(KEY);
  if (main) return { career: main, recovered: false };
  const bak = read(BACKUP);
  return { career: bak, recovered: !!bak && localStorage.getItem(KEY) !== null };
}

/** Writes the career. Returns an error message if the device refused (storage full). */
export function saveCareer(c: Career): string | null {
  try {
    const prev = localStorage.getItem(KEY);
    if (prev) localStorage.setItem(BACKUP, prev);
    localStorage.setItem(KEY, JSON.stringify({ ...c, updatedAt: new Date().toISOString() }));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not save';
  }
}

export function deleteCareer(): void {
  const prev = localStorage.getItem(KEY);
  if (prev) localStorage.setItem(BACKUP, prev);
  localStorage.removeItem(KEY);
}

/* ---------- save slots ---------- */

/**
 * Careers live in independent save slots. The original single save
 * (retroflag.career.v1) is copied into slot 1 once, and a second copy of it is
 * kept under retroflag.career.v1.premigration. Neither old key is ever deleted.
 */
export const SLOT_COUNT = 5;
const slotKey = (n: number) => `retroflag.save.${n}`;
const slotBackup = (n: number) => `retroflag.save.${n}.backup`;
const MIGRATED = 'retroflag.saves.migrated';

export interface SlotInfo {
  slot: number;
  career: Career | null;
  /** True when the main copy was damaged and the backup is shown instead. */
  recovered: boolean;
}

/** Moves the old single career into slot 1 the first time slots are used. Safe to call every launch. */
export function migrateLegacySave(): boolean {
  try {
    if (localStorage.getItem(MIGRATED)) return false;
    const legacy = loadCareer().career;
    if (legacy) {
      const raw = JSON.stringify(legacy);
      localStorage.setItem(`${KEY}.premigration`, raw);
      // Never overwrite a slot that already holds something.
      const free = Array.from({ length: SLOT_COUNT }, (_, i) => i + 1).find((n) => !localStorage.getItem(slotKey(n)));
      if (free) localStorage.setItem(slotKey(free), raw);
    }
    localStorage.setItem(MIGRATED, new Date().toISOString());
    return !!legacy;
  } catch {
    return false;
  }
}

export function loadSlot(n: number): SlotInfo {
  const main = read(slotKey(n));
  if (main) return { slot: n, career: main, recovered: false };
  const bak = read(slotBackup(n));
  // A backup only counts when the main copy exists but is damaged (not after a delete).
  const damaged = localStorage.getItem(slotKey(n)) !== null;
  return { slot: n, career: damaged ? bak : null, recovered: damaged && !!bak };
}

export function listSlots(): SlotInfo[] {
  return Array.from({ length: SLOT_COUNT }, (_, i) => loadSlot(i + 1));
}

/** Writes a career into its slot. Returns an error message if the device refused (storage full). */
export function saveSlot(n: number, c: Career): string | null {
  try {
    const prev = localStorage.getItem(slotKey(n));
    if (prev) localStorage.setItem(slotBackup(n), prev);
    localStorage.setItem(slotKey(n), JSON.stringify({ ...c, updatedAt: new Date().toISOString() }));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not save';
  }
}

/** Deletes a slot. The last copy is kept under a ".deleted" key so a mistake can still be recovered by hand. */
export function deleteSlot(n: number): void {
  const prev = localStorage.getItem(slotKey(n));
  if (prev) localStorage.setItem(`${slotKey(n)}.deleted`, prev);
  localStorage.removeItem(slotKey(n));
  localStorage.removeItem(slotBackup(n));
}
