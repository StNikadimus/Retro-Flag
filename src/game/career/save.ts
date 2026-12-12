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

function read(key: string): Career | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return valid(c) ? c : null;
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
