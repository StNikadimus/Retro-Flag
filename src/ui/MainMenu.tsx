import { useMemo, useState, type ReactNode } from 'react';
import type { GameController } from '../game/GameController';
import { awayDefenseOverall, homeAverages, homeRoster, homeTeam, teamOverall } from '../game/sim/roster';
import { TEAMS } from '../game/sim/teams';
import { careerStore } from './career/careerStore';
import { RosterScreen } from './RosterScreen';

const TIPS = [
  'TIP! PULL YOUR FINGER BACK AS THE QB TO AIM, THEN RELEASE TO THROW.',
  'TIP! HOLD ANYWHERE TO DIP UNDER A FLAG GRAB. IT USES ENERGY.',
  'TIP! SWIPE FORWARD FOR A SPIN MOVE WHEN A DEFENDER CLOSES IN.',
  'TIP! RECEIVERS DIVE FOR BALLS THAT ARE JUST OUT OF REACH.',
  'TIP! THE QB CANNOT RUN PAST THE LINE. GET RID OF IT BEFORE THE RUSH ARRIVES.',
];

/** Outlined box with its label sitting in the top border. */
function Box({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`mm-box ${className}`}>
      <span className="mm-box-label">{label}</span>
      {children}
    </div>
  );
}

/** Main menu: next game, the user's roster and PLAY. */
export function MainMenu({ controller }: { controller: GameController }) {
  const roster = useMemo(() => homeRoster(), []);
  const team = homeTeam();
  const opp = TEAMS.away;
  const ovr = teamOverall(roster);
  const oppOvr = useMemo(() => awayDefenseOverall(), []);
  const avg = homeAverages(roster);
  const quarter = Math.round(controller.rules.periodLengthSeconds / 60);
  const [leaving, setLeaving] = useState(false);
  const [modal, setModal] = useState<'roster' | 'help' | null>(null);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);

  const play = () => {
    if (leaving) return;
    setLeaving(true);
    // Let the menu fade away, then start the normal game flow.
    window.setTimeout(() => controller.startExhibition(), 380);
  };

  return (
    <div className={`mainmenu ${leaving ? 'leaving' : ''}`}>
      <header className="mm-top">
        <div className="mm-chip">
          <span className="ms-dot" style={{ background: team.jersey }} /> {team.abbr}
        </div>
        <div className="mm-title">
          <span className="flag-ico home" />
          <span className="logo-retro">RETRO</span>
          <span className="logo-flag">FLAG</span>
          <span className="flag-ico away" />
        </div>
        <div className="mm-chip">OVR {ovr}</div>
      </header>

      <div className="mm-strip">
        <div className="ms-team">
          <div className="ms-label">HOME</div>
          <div className="ms-name">{team.name.toUpperCase()}</div>
          <div className="ms-sub">OFFENSE {ovr}</div>
        </div>
        <div className="ms-center">
          <div className="ms-label">NEXT GAME</div>
          <div className="ms-vs">
            <span className="ms-dot" style={{ background: team.jersey }} />
            VS
            <span className="ms-dot" style={{ background: opp.jersey }} />
          </div>
          <div className="ms-sub">{controller.rules.periods} x {quarter} MIN QUARTERS</div>
        </div>
        <div className="ms-team right">
          <div className="ms-label">AWAY</div>
          <div className="ms-name">{opp.name.toUpperCase()}</div>
          <div className="ms-sub">DEFENSE {oppOvr}</div>
        </div>
      </div>

      <div className="mm-mid">
        <Box label="TEAM ROSTER" className="mm-roster">
          <div className="mr-head">
            <span className="c-num">#</span>
            <span className="c-name">PLAYER</span>
            <span className="c-pos">POS</span>
            <span className="c-ovr">OVR</span>
          </div>
          {roster.map((p) => (
            <div className="mr-row" key={p.number}>
              <span className="c-num">{p.number}</span>
              <span className="c-name">{p.name.toUpperCase()}</span>
              <span className="c-pos">{p.position}</span>
              <span className="c-ovr">{p.overall}</span>
            </div>
          ))}
        </Box>
        <div className="mm-side">
          <Box label="TEAM OVR" className="mm-ovr">
            <div className="ovr-row">
              <div className="ovr-big">{ovr}</div>
              <div className="ovr-track">
                <span style={{ width: `${ovr}%` }} />
              </div>
            </div>
          </Box>
          <div className="mm-stats">
            <Box label="SPEED">
              <div className="stat-val">{avg.speed}</div>
            </Box>
            <Box label="HANDS">
              <div className="stat-val">{avg.hands}</div>
            </Box>
            <Box label="AGILITY">
              <div className="stat-val">{avg.agility}</div>
            </Box>
          </div>
        </div>
      </div>

      <div className="mm-tip">
        <span>{tip}</span>
      </div>

      <nav className="mm-buttons">
        <button className="mm-btn" onClick={() => setModal('help')}>
          HOW TO
          <br />
          PLAY
        </button>
        <button className="mm-btn" onClick={() => setModal('roster')}>
          ROSTER
        </button>
        <button className="mm-btn career-btn" onClick={() => careerStore.close()}>
          CAREERS
        </button>
        <button className="mm-btn primary" onClick={play}>
          EXHIBITION ▶
        </button>
      </nav>

      {modal === 'roster' && <RosterScreen onBack={() => setModal(null)} />}

      {modal === 'help' && (
        <div className="mm-modal" onClick={() => setModal(null)}>
          <div className="mm-modal-card">
            <div className="mm-modal-head">
              <span>HOW TO PLAY</span>
              <button className="mm-close">X</button>
            </div>
            <div className="howto">
              <div><b>TOUCH</b> snap the ball</div>
              <div><b>SWIPE ↑ ↓</b> move up / down</div>
              <div><b>SWIPE →</b> spin move</div>
              <div><b>HOLD</b> dip (uses energy)</div>
              <div><b>QB: PULL BACK</b> aim, release to throw</div>
              <div><b>DRAG</b> steer the ball carrier</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
