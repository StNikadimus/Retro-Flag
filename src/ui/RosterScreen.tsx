import { useMemo, useState } from 'react';
import { homeAverages, homeRoster, homeTeam, teamOverall, type RosterRow } from '../game/sim/roster';
import { PlayerBust } from './PlayerBust';

/** 0.5 .. 5 stars from a 1..99 overall rating. */
export function starsFor(ovr: number): number {
  return Math.min(5, Math.max(0.5, Math.round(((ovr - 40) / 10) * 2) / 2));
}

function Stars({ value }: { value: number }) {
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  return (
    <span className="stars" aria-label={`${value} stars`}>
      {'★'.repeat(full)}
      {half && <span className="star-half">★</span>}
    </span>
  );
}

function RatingBar({ label, value }: { label: string; value: number }) {
  const tier = value >= 80 ? 'hi' : value >= 60 ? 'mid' : 'lo';
  return (
    <div className="rbar">
      <span className="rbar-label">{label}</span>
      <span className="rbar-track">
        <span className={`rbar-fill ${tier}`} style={{ width: `${value}%` }} />
      </span>
      <span className="rbar-val">{value}</span>
    </div>
  );
}

function PlayerCard({ p, onOpen }: { p: RosterRow; onOpen: () => void }) {
  return (
    <button className="pcard" onClick={onOpen}>
      <div className="pcard-top">
        <span className="pcard-pos">{p.position}</span>
        <PlayerBust team="home" number={p.number} scale={1.9} />
      </div>
      <div className="pcard-mid">
        <div className="pcard-name">{p.name}</div>
        <Stars value={starsFor(p.overall)} />
      </div>
      <div className="pcard-bar">
        <span style={{ width: `${p.overall}%` }} />
      </div>
    </button>
  );
}

/** Full-screen roster: one card per player, team summary along the bottom. */
export function RosterScreen({ onBack }: { onBack: () => void }) {
  const roster = useMemo(() => homeRoster(), []);
  const team = homeTeam();
  const ovr = teamOverall(roster);
  const avg = homeAverages(roster);
  const [open, setOpen] = useState<RosterRow | null>(null);

  return (
    <div className="rosterscreen">
      <header className="mm-top">
        <div className="mm-chip">
          <span className="ms-dot" style={{ background: team.jersey }} /> {team.abbr}
        </div>
        <div className="mm-title">
          <span className="flag-ico home" />
          <span>ROSTER</span>
          <span className="flag-ico away" />
        </div>
        <div className="mm-chip">OVR {ovr}</div>
      </header>
      <div className="rs-sub">
        PLAYERS {roster.length} / {roster.length}
      </div>

      <div className="rs-grid">
        {roster.map((p) => (
          <PlayerCard key={p.number} p={p} onOpen={() => setOpen(p)} />
        ))}
      </div>

      <div className="rs-bottom">
        <button className="rs-home" onClick={onBack} aria-label="Back to menu">
          <span className="home-ico" />
        </button>
        <div className="mm-box rs-ovr">
          <span className="mm-box-label">TEAM OVR {ovr}</span>
          <div className="ovr-track">
            <span style={{ width: `${ovr}%` }} />
          </div>
        </div>
        <div className="mm-box rs-stat">
          <span className="mm-box-label">SPEED</span>
          <div className="stat-val">{avg.speed}</div>
        </div>
        <div className="mm-box rs-stat">
          <span className="mm-box-label">HANDS</span>
          <div className="stat-val">{avg.hands}</div>
        </div>
        <div className="mm-box rs-stat">
          <span className="mm-box-label">AGILITY</span>
          <div className="stat-val">{avg.agility}</div>
        </div>
      </div>

      {open && (
        <div className="mm-modal" onClick={() => setOpen(null)}>
          <div className="mm-modal-card pdetail" onClick={(e) => e.stopPropagation()}>
            <div className="mm-modal-head">
              <span>
                #{open.number} {open.name.toUpperCase()}
              </span>
              <button className="mm-close" onClick={() => setOpen(null)}>
                X
              </button>
            </div>
            <div className="pd-body">
              <div className="pd-portrait">
                <PlayerBust team="home" number={open.number} scale={3} />
              </div>
              <div className="pd-info">
                <div className="pd-pos">{open.positionName.toUpperCase()}</div>
                <Stars value={starsFor(open.overall)} />
                <div className="pd-ratings">
                  {open.ratings.map((r) => (
                    <RatingBar key={r.label} label={r.label} value={r.value} />
                  ))}
                </div>
                <div className="pd-ovr">
                  OVR <b>{open.overall}</b>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
