import type { ReactNode } from 'react';
import { attrValue, careerOverall, money } from '../../game/career/career';
import { ATTR_LABELS, CAREER_CONFIG, type AttrKey } from '../../game/career/config';
import { ceilingOverall, playerName, type PoolPlayer } from '../../game/career/pool';
import { xpToNext } from '../../game/career/progression';
import type { Career, PlayerProgress } from '../../game/career/types';
import { PlayerBust } from '../PlayerBust';
import { starsFor } from '../RosterScreen';

/** Stage colours: gold for elite, teal for competitive, orange for development. */
export const STAGE_TONE = ['elite', 'competitive', 'development'];

export function Box({ label, className = '', children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`mm-box ${className}`}>
      {label && <span className="mm-box-label">{label}</span>}
      {children}
    </div>
  );
}

export function Stars({ ovr }: { ovr: number }) {
  const v = starsFor(ovr);
  const full = Math.floor(v);
  return (
    <span className="stars" aria-label={`${v} stars`}>
      {'★'.repeat(full)}
      {v - full >= 0.5 && <span className="star-half">★</span>}
    </span>
  );
}

export function Portrait({ p, scale = 2 }: { p: PoolPlayer; scale?: number }) {
  return <PlayerBust team="home" number={p.number} src={p.portrait} scale={scale} female={p.presentation === 'female'} />;
}

/** Salary cap bar: used part, plus an optional preview of a pick on top. */
export function CapBar({ career, preview = 0 }: { career: Career; preview?: number }) {
  const total = career.roster.reduce((s, id) => s + (career.progress[id]?.salary ?? 0), 0);
  const cap = career.salaryCap;
  const used = Math.min(100, (total / cap) * 100);
  const extra = Math.max(0, Math.min(100 - used, (preview / cap) * 100));
  const over = total + preview > cap + 1e-9;
  return (
    <div className="cap">
      <div className="cap-head">
        <span>SALARY CAP</span>
        <span>
          {money(total + preview)} / {money(cap)}
        </span>
      </div>
      <div className="cap-track">
        <span className="cap-used" style={{ width: `${used}%` }} />
        {preview > 0 && <span className={`cap-preview ${over ? 'over' : ''}`} style={{ left: `${used}%`, width: `${over ? 100 - used : extra}%` }} />}
      </div>
      <div className={`cap-left ${over ? 'over' : ''}`}>{over ? `OVER BY ${money(total + preview - cap)}` : `${money(cap - total - preview)} LEFT`}</div>
    </div>
  );
}

/** Attribute bar: current value, the career upgrades on top, and the player's maximum as a marker. */
export function AttrRow({ p, prog, k, children }: { p: PoolPlayer; prog?: PlayerProgress; k: AttrKey; children?: ReactNode }) {
  const base = p.attrs[k].cur;
  const cur = attrValue(p, prog, k);
  const max = p.attrs[k].max;
  return (
    <div className="attr">
      <span className="attr-name" title={ATTR_LABELS[k].name}>
        {ATTR_LABELS[k].short}
      </span>
      <span className="attr-track">
        <span className="attr-base" style={{ width: `${base}%` }} />
        {cur > base && <span className="attr-up" style={{ left: `${base}%`, width: `${cur - base}%` }} />}
        <span className="attr-max" style={{ left: `${max}%` }} />
      </span>
      <span className="attr-val">
        {cur}
        <small>/{max}</small>
      </span>
      {children}
    </div>
  );
}

export function XpBar({ prog }: { prog: PlayerProgress }) {
  const need = xpToNext(prog.level);
  const atMax = prog.level >= CAREER_CONFIG.levels.maxLevel;
  return (
    <div className="xp">
      <span className="xp-lvl">LV {prog.level}</span>
      <span className="xp-track">
        <span style={{ width: atMax ? '100%' : `${Math.min(100, (prog.xp / Math.max(1, need)) * 100)}%` }} />
      </span>
      <span className="xp-num">{atMax ? 'MAX' : `${prog.xp}/${need}`}</span>
    </div>
  );
}

/** Draft / roster card: portrait, position, name, stars, overall and salary. */
export function PlayerCard({
  p,
  prog,
  tone,
  salary,
  onClick,
  disabled,
  selected,
  badge,
}: {
  p: PoolPlayer;
  prog?: PlayerProgress;
  tone: string;
  salary: number;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  badge?: string;
}) {
  const ovr = careerOverall(p, prog);
  return (
    <button className={`ccard tone-${tone} ${disabled ? 'dim' : ''} ${selected ? 'sel' : ''}`} onClick={onClick}>
      <div className="ccard-top">
        <span className="ccard-pos">{p.position}</span>
        <span className="ccard-ovr">{ovr}</span>
        <Portrait p={p} scale={1.7} />
        {badge && <span className="ccard-badge">{badge}</span>}
      </div>
      <div className="ccard-mid">
        <div className="ccard-name">{playerName(p)}</div>
        <Stars ovr={ovr} />
        <div className="ccard-money">{money(salary)}</div>
      </div>
      <div className="ccard-pot" title="Overall with every attribute maxed">
        MAX {ceilingOverall(p)}
      </div>
    </button>
  );
}

export function Title({ children, left, right }: { children: ReactNode; left?: ReactNode; right?: ReactNode }) {
  return (
    <header className="cr-top">
      <div className="cr-top-side">{left}</div>
      <h1 className="cr-title">
        <span className="flag-ico home" />
        {children}
        <span className="flag-ico away" />
      </h1>
      <div className="cr-top-side right">{right}</div>
    </header>
  );
}
