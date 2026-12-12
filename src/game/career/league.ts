import { Rng } from '../sim/rng';
import { CAREER_CONFIG } from './config';
import type { PlayerPool } from './pool';
import type { Career } from './types';

/** League teams other than the user's: the configured league plus Team Library teams from the pool file. */
export function leagueTeams(pool: PlayerPool, exclude: string): string[] {
  const names = [...CAREER_CONFIG.introLeague.teams, ...pool.teams.map((t) => t.name)];
  const seen = new Set<string>();
  return names.filter((n) => {
    const k = n.trim().toLowerCase();
    if (!k || k === exclude.trim().toLowerCase() || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The introductory story event: last season's final table, played before the
 * user's team joined the league. It is a scripted scenario (seeded, the
 * configured champion always wins) and is labelled that way on screen.
 */
export function introLeague(pool: PlayerPool, teamName: string): NonNullable<Career['league']> {
  const cfg = CAREER_CONFIG.introLeague;
  const teams = leagueTeams(pool, teamName);
  if (!teams.includes(cfg.champion)) teams.unshift(cfg.champion);
  const rng = new Rng(cfg.seed);
  const strength = new Map(teams.map((t) => [t, t === cfg.champion ? 1 : 0.25 + rng.next() * 0.5]));
  const rows = new Map(teams.map((t) => [t, { team: t, w: 0, l: 0, pf: 0, pa: 0 }]));
  for (let g = 0; g < cfg.games; g++) {
    const order = [...teams].sort(() => rng.next() - 0.5);
    for (let i = 0; i + 1 < order.length; i += 2) {
      const [a, b] = [order[i], order[i + 1]];
      const pa = strength.get(a)! / (strength.get(a)! + strength.get(b)!);
      const aWins = rng.chance(pa);
      const win = 14 + rng.int(4) * 7 + rng.int(2);
      const lose = Math.max(0, win - 1 - rng.int(4) * 7);
      const ra = rows.get(a)!;
      const rb = rows.get(b)!;
      if (aWins) {
        ra.w++;
        rb.l++;
      } else {
        rb.w++;
        ra.l++;
      }
      ra.pf += aWins ? win : lose;
      ra.pa += aWins ? lose : win;
      rb.pf += aWins ? lose : win;
      rb.pa += aWins ? win : lose;
    }
  }
  const table = [...rows.values()].sort((x, y) => y.w - x.w || y.pf - y.pa - (x.pf - x.pa));
  // The story says who won: make sure the table agrees.
  const ci = table.findIndex((r) => r.team === cfg.champion);
  if (ci > 0) {
    const top = table[0];
    const ch = table[ci];
    [top.w, ch.w, top.l, ch.l, top.pf, ch.pf, top.pa, ch.pa] = [ch.w, top.w, ch.l, top.l, ch.pf, top.pf, ch.pa, top.pa];
    table.sort((x, y) => y.w - x.w || y.pf - y.pa - (x.pf - x.pa));
    const i2 = table.findIndex((r) => r.team === cfg.champion);
    if (i2 > 0) table.unshift(...table.splice(i2, 1));
  }
  return { season: cfg.season, champion: cfg.champion, table };
}

/** Next opponent: the league teams in turn, getting a little stronger every game. */
export function nextOpponent(c: Career, pool: PlayerPool): { name: string; abbr: string; strength: number } {
  const teams = leagueTeams(pool, c.teamName);
  const name = teams[c.matches.length % Math.max(1, teams.length)] ?? 'League All-Stars';
  const s = CAREER_CONFIG.opponentStrength;
  const fromPool = pool.teams.find((t) => t.name === name);
  const abbr = fromPool?.abbr ?? name.split(/\s+/).pop()!.slice(0, 3).toUpperCase();
  return { name, abbr, strength: Math.min(s.max, s.base + s.perGame * c.matches.length) };
}
