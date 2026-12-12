import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePool } from '../src/game/career/pool';
import { parseCoachLibrary } from '../src/game/career/coaching/staff';

/**
 * Checks the files RETRO FLAG STUDIO exported into public/assets/data, with
 * the same parsers the game uses. Skipped when nothing has been exported yet.
 */
const POOL = 'public/assets/data/player_pool.json';
const COACHES = 'public/assets/data/coach_library.json';

describe.skipIf(!existsSync(POOL))('exported Player Library', () => {
  it('parses with the game parser without problems', () => {
    const pool = parsePool(JSON.parse(readFileSync(POOL, 'utf-8')));
    expect(pool.problem).toBeNull();
    expect(pool.players.length).toBeGreaterThan(0);
    for (const p of pool.players) if (p.portrait) expect(existsSync(`public/${p.portrait}`)).toBe(true);
  });
});

describe.skipIf(!existsSync(COACHES))('exported Coach Library', () => {
  it('parses with the game parser and keeps every coach', () => {
    const raw = JSON.parse(readFileSync(COACHES, 'utf-8'));
    const lib = parseCoachLibrary(raw);
    expect(lib.problem ?? null).toBeNull();
    expect(lib.coaches.length).toBe(raw.coaches.length);
    expect(lib.coaches.every((c) => c.roles.length > 0)).toBe(true);
  });
});
