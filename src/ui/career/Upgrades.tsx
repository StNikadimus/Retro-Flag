import { useState } from 'react';
import { attrValue, careerOverall, findPlayer } from '../../game/career/career';
import { ATTR_KEYS, ATTR_LABELS, type AttrKey } from '../../game/career/config';
import { ceilingOverall, type PlayerPool } from '../../game/career/pool';
import { applyUpgrade, canUpgrade, canUpgradeAny, keyAttributes } from '../../game/career/progression';
import type { Career } from '../../game/career/types';
import { careerStore } from './careerStore';
import { Box, Portrait, Stars, XpBar } from './common';

const POSITION_NAMES: Record<string, string> = {
  QB: 'Quarterback',
  C: 'Center',
  WR: 'Wide receiver',
  SLOT: 'Slot receiver',
  RB: 'Running back',
  TE: 'Tight end',
  R: 'Rusher',
  CB: 'Cornerback',
  S: 'Safety',
  LB: 'Linebacker',
};

/** Leaves the current player and moves to the next one in the queue (or back to the season). */
const nextPlayer = () => careerStore.update((c) => ({ ...c, pendingUpgrades: (c.pendingUpgrades ?? []).slice(1) }));
const skipAll = () => careerStore.update((c) => ({ ...c, pendingUpgrades: [] }));

/**
 * After-game upgrade screen: one player at a time, the attributes that matter
 * for his position as bars (current value, and how far he can still grow), and
 * one button per attribute to spend a point.
 */
export function UpgradeScreen({ career, pool }: { career: Career; pool: PlayerPool }) {
  const queue = career.pendingUpgrades ?? [];
  const id = queue[0];
  const p = id ? findPlayer(pool, id) : undefined;
  const prog = id ? career.progress[id] : undefined;
  const [all, setAll] = useState(false);
  const [flash, setFlash] = useState<AttrKey | null>(null);
  if (!p || !prog) {
    // The player left the library or the roster: skip him.
    if (id) queueMicrotask(nextPlayer);
    return null;
  }
  const keys = all ? [...ATTR_KEYS] : keyAttributes(p);
  const ovr = careerOverall(p, prog);
  const done = !canUpgradeAny(p, prog);
  const last = queue.length <= 1;

  const upgrade = (k: AttrKey) => {
    const ok = careerStore.update((c) => ({ ...c, progress: { ...c.progress, [id]: applyUpgrade(p, c.progress[id], k) } }));
    if (ok) {
      setFlash(k);
      setTimeout(() => setFlash((f) => (f === k ? null : f)), 450);
    }
  };

  return (
    <div className="cr-screen upg">
      <div className="upg-title">
        <span className="upg-pos">{p.position}</span>
        <span className="upg-dash">-</span>
        <span>
          {p.firstName} {p.lastName}
        </span>
        <span className="upg-count">
          {career.pendingUpgrades!.length > 1 ? `${queue.length} LEFT` : 'LAST'}
        </span>
      </div>
      <div className="upg-body">
        <Box label={(POSITION_NAMES[p.position] ?? p.position).toUpperCase()} className="upg-info">
          <div className="upg-who">
            <span className="upg-face">
              <Portrait p={p} scale={2.4} />
            </span>
            <ul className="upg-facts">
              <li>
                NUMBER <b>#{p.number}</b>
              </li>
              <li>
                OVERALL <b>{ovr}</b>
              </li>
              <li>
                POINTS <b className={prog.points ? 'gold' : 'dim'}>{prog.points}</b>
              </li>
              {p.positions.length > 1 && (
                <li>
                  ALSO <b>{p.positions.slice(1).join('/')}</b>
                </li>
              )}
            </ul>
          </div>
          <div className="upg-stars">
            <div>
              <span className="upg-k">RATING</span>
              <Stars ovr={ovr} />
            </div>
            <div>
              <span className="upg-k">POTENTIAL</span>
              <Stars ovr={ceilingOverall(p)} />
            </div>
          </div>
          <div className="upg-xp">
            <span className="upg-k">XP LEVEL {prog.level}</span>
            <XpBar prog={prog} />
          </div>
        </Box>
        <Box label="ATTRIBUTES" className={`upg-attrs ${all ? 'all' : ''}`}>
          {keys.map((k) => {
            const v = attrValue(p, prog, k);
            const max = p.attrs[k].max;
            const c = canUpgrade(p, prog, k);
            return (
              <div key={k} className={`upg-attr ${flash === k ? 'flash' : ''}`}>
                <div className="upg-attr-head">
                  <span>{ATTR_LABELS[k].name.toUpperCase()}</span>
                  <span className="upg-val">
                    {v}
                    <i>/{max}</i>
                  </span>
                </div>
                <div className="upg-bar" title={`Now ${v}, can reach ${max}`}>
                  <span className="cap" style={{ width: `${max}%` }} />
                  <span className="now" style={{ width: `${v}%` }} />
                  {c.ok && <span className="next" style={{ left: `${v}%`, width: `${c.to - v}%` }} />}
                </div>
              </div>
            );
          })}
          <button className="upg-all" onClick={() => setAll(!all)}>
            {all ? 'KEY ATTRIBUTES ONLY' : 'SHOW ALL ATTRIBUTES'}
          </button>
        </Box>
      </div>
      <div className="upg-buttons">
        {keys.map((k) => {
          const c = canUpgrade(p, prog, k);
          return (
            <button key={k} className={`upg-btn ${c.ok ? '' : 'off'}`} disabled={!c.ok} onClick={() => upgrade(k)} title={c.ok ? `${c.from} → ${c.to}` : c.reason}>
              <span>{ATTR_LABELS[k].name.toUpperCase()}</span>
              <small>{c.ok ? `+1 · ${c.cost} PT` : attrValue(p, prog, k) >= p.attrs[k].max ? 'MAX' : 'NO PTS'}</small>
            </button>
          );
        })}
      </div>
      <div className="upg-foot">
        <button className="upg-skip" onClick={skipAll}>
          SKIP ALL
        </button>
        <span className="dim">{done ? 'No points left for this player.' : 'Unspent points stay for later.'}</span>
        <button className="mm-btn primary" onClick={nextPlayer}>
          {last ? 'DONE ▶' : 'NEXT PLAYER ▶'}
        </button>
      </div>
    </div>
  );
}
