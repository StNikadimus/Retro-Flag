import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GameController } from '../game/GameController';
import { CareerApp } from './career/CareerApp';
import { useCareer } from './career/careerStore';
import { MainMenu } from './MainMenu';
import { SaveSelector } from './career/SaveSelector';
import type { UiState } from './store';

function useUi(c: GameController): UiState {
  return useSyncExternalStore(c.store.subscribe, c.store.get);
}

const periodLabel = (q: number) => (['1ST', '2ND', '3RD', '4TH'][q - 1] ?? 'OT');

function Scorebug({ s, onPause }: { s: UiState; onPause: () => void }) {
  return (
    <div className="topbar">
      <button className="pause-btn" onClick={onPause} aria-label="Pause">
        <span />
        <span />
      </button>
      <div className="tb-score">
        <span className="tb-team home">{s.homeAbbr}</span>
        <span className="tb-num">{s.homeScore}</span>
        <span className="tb-team away">{s.awayAbbr}</span>
        <span className="tb-num">{s.awayScore}</span>
      </div>
      <div className="tb-clock">
        {periodLabel(s.half)} QTR {s.clockText}
      </div>
      <div className="tb-down">
        {s.downText} <span className="tb-dim">· {s.ballOnText}</span>
      </div>
    </div>
  );
}

const PLAY_GROUPS: { kind: string; label: string }[] = [
  { kind: 'pass', label: 'PASS' },
  { kind: 'run', label: 'RUN' },
  { kind: 'doubleQb', label: 'DOUBLE QB' },
];

/** Before the snap: tap the play to pick another (runs and double QB plays are greyed out in a no-run zone). */
function PlayPicker({ s, c }: { s: UiState; c: GameController }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="chip sel" onClick={() => !s.playLocked && setOpen(!open)} aria-expanded={open}>
        PLAY: {s.playNames[s.selectedPlay]}
        {!s.playLocked && ' ▶'}
      </button>
      {open && (
        <div className="play-pick">
          {PLAY_GROUPS.map((g) => (
            <div key={g.kind} className="pp-group">
              <span className="pp-label">{g.label}</span>
              {s.playNames.map((name, i) =>
                s.playKinds[i] === g.kind ? (
                  <button
                    key={name}
                    className={`pp-btn ${i === s.selectedPlay ? 'sel' : ''}`}
                    disabled={!s.playAllowed[i]}
                    onClick={() => {
                      c.selectPlay(i);
                      setOpen(false);
                    }}
                  >
                    {name}
                  </button>
                ) : null,
              )}
            </div>
          ))}
          {s.playAllowed.some((a) => !a) && <div className="pp-note">Greyed out: not in your OC's playbook, or no runs in a no-run zone.</div>}
        </div>
      )}
    </>
  );
}

function Card({ title, tone, children }: { title: string; tone?: string; children?: ReactNode }) {
  return (
    <div className="card-wrap">
      <div className={`card tone-${tone ?? 'neutral'}`}>
        <div className="card-title">{title}</div>
        {children}
      </div>
    </div>
  );
}

/** How long the coin spins before it shows where it landed (ms). */
const COIN_SPIN_MS = 1800;

/** Before kickoff: call heads or tails, watch the coin, then the winner's choice. */
function CoinTossCard({ s, c }: { s: UiState; c: GameController }) {
  const coin = s.coin;
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    setLanded(false);
    if (!coin) return;
    const t = window.setTimeout(() => setLanded(true), COIN_SPIN_MS);
    return () => window.clearTimeout(t);
  }, [coin]);
  const away = s.awayName.toUpperCase();
  const title = !coin ? 'COIN TOSS' : !landed ? `YOU CALLED ${coin.call.toUpperCase()}` : `${coin.result.toUpperCase()}!`;
  return (
    <Card title={title} tone={coin && landed ? (coin.won ? 'good' : 'bad') : 'neutral'}>
      <div className="coin-stage">
        <div className={`coin-toss ${coin ? 'go' : ''}`}>
          <div className={`coin ${coin ? `spin land-${coin.result}` : 'idle'}`}>
            <span className="coin-face heads">H</span>
            <span className="coin-face tails">T</span>
          </div>
        </div>
      </div>
      {!coin && (
        <>
          <div className="card-sub">CALL IT</div>
          <div className="btn-row">
            <button className="btn" onClick={() => c.callCoin('heads')}>
              HEADS
            </button>
            <button className="btn" onClick={() => c.callCoin('tails')}>
              TAILS
            </button>
          </div>
        </>
      )}
      {coin && landed && coin.won && (
        <>
          <div className="card-detail coin-text">YOU WIN THE TOSS. When do you want the ball first?</div>
          <div className="btn-row">
            <button className="btn" onClick={() => c.decideCoin({ ballFirst: true })}>
              1ST HALF
            </button>
            <button className="btn" onClick={() => c.decideCoin({ ballFirst: false })}>
              2ND HALF
            </button>
          </div>
          <div className="card-sub coin-note coin-text">{away} pick the ends: you attack {coin.cpuDir > 0 ? 'RIGHT ▶' : '◀ LEFT'} first.</div>
        </>
      )}
      {coin && landed && !coin.won && (
        <>
          <div className="card-detail coin-text">
            YOU LOSE THE TOSS. {coin.cpuBallFirst ? `${away} take the ball first.` : `${away} defer: you get the ball first.`} Pick the end you attack first.
          </div>
          <div className="btn-row">
            <button className="btn" onClick={() => c.decideCoin({ dir: -1 })}>
              ◀ ATTACK LEFT
            </button>
            <button className="btn" onClick={() => c.decideCoin({ dir: 1 })}>
              ATTACK RIGHT ▶
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

function DipMeter({ s }: { s: UiState }) {
  return (
    <div className="dip-meter">
      <div className={`dip-label ${s.dipping ? 'on' : ''}`}>{s.dipping ? 'DIPPING' : 'DIP'}</div>
      <div className="dip-bar">
        <div className={`dip-fill ${s.energy < 15 ? 'low' : ''}`} style={{ width: `${s.energy}%` }} />
      </div>
    </div>
  );
}

export function Overlay({ controller: c }: { controller: GameController }) {
  const s = useUi(c);
  const career = useCareer();
  const inGame = s.screen !== 'menu';
  const tut = s.mode === 'tutorial' ? s.tutorial : null;

  return (
    <div className="overlay">
      {inGame && <Scorebug s={s} onPause={() => c.pause()} />}

      {s.screen === 'menu' && (career.open ? <CareerApp /> : career.home === 'exhibition' ? <MainMenu controller={c} /> : <SaveSelector />)}

      {tut && (s.screen === 'presnap' || s.screen === 'live') && (
        // Full text before the snap; during the play only a small chip, so the field stays clear.
        <div className={`tut ${tut.done ? 'done' : ''} ${s.screen === 'live' ? 'live' : ''}`}>
          <span className="tut-step">
            {tut.step}/{tut.total}
          </span>
          <span className="tut-title">
            {tut.done ? `${tut.done} ✓` : tut.title}
            {!tut.done && tut.steps && <span className="tut-steps"> {tut.steps}</span>}
          </span>
          <span className="tut-text">{tut.done ? 'Nice! Lesson complete.' : tut.text}</span>
        </div>
      )}

      {s.screen === 'tutorialDone' && (
        <Card title="TRAINING COMPLETE" tone="good">
          <div className="card-detail">{s.tutorialReplay ? 'Lessons done. Back to your team.' : 'You know the basics. Time to see how the league finished last season.'}</div>
          <button className="btn" onClick={() => c.finishTutorial(false)}>
            CONTINUE
          </button>
        </Card>
      )}

      {s.screen === 'coinToss' && <CoinTossCard s={s} c={c} />}

      {s.screen === 'presnap' && (
        <>
          <div className="prompt">TOUCH FIELD TO SNAP</div>
          <div className="playbar">
            <PlayPicker s={s} c={c} />
            <span className="def-read">DEF: {s.defenseLabel}</span>
            {s.coachNote && <span className="coach-note">{s.coachNote}</span>}
          </div>
        </>
      )}

      {s.screen === 'live' && (
        <>
          <DipMeter s={s} />
          <div className="carrier">{s.carrierLabel}</div>
          {s.passNote && <div className="pass-note">{s.passNote}</div>}
          {s.passClock !== null && <div className={`passclock ${s.passClock <= 2 ? 'hot' : ''}`}>{s.passClock}</div>}
        </>
      )}

      {s.screen === 'result' && s.result && (
        <Card title={s.result.title} tone={s.result.tone}>
          <div className="card-detail">{s.result.detail}</div>
          <button className="btn" onClick={() => c.advance()}>
            NEXT PLAY
          </button>
        </Card>
      )}

      {s.screen === 'conversion' && (
        <Card title="GO FOR..." tone="good">
          <div className="card-detail">Choose your conversion try</div>
          <div className="btn-row">
            {s.conversionOptions.map((label, i) => (
              <button key={label} className="btn" onClick={() => c.chooseConversion(i)}>
                {label}
              </button>
            ))}
          </div>
        </Card>
      )}

      {(s.screen === 'cpuDrive' || s.screen === 'halftime') && s.summary && (
        <Card title={s.summary.title} tone={s.summary.tone}>
          {s.screen === 'cpuDrive' && <div className="card-sub">{s.awayName.toUpperCase()} POSSESSION</div>}
          {s.screen === 'halftime' && (
            <div className="card-detail">
              {s.homeAbbr} {s.homeScore} - {s.awayScore} {s.awayAbbr}
            </div>
          )}
          {s.summary.lines.map((l) => (
            <div key={l} className="card-detail">
              {l}
            </div>
          ))}
          <button className="btn" onClick={() => c.continueSummary()}>
            {s.summary.button}
          </button>
        </Card>
      )}

      {s.screen === 'final' && (
        <Card title="FINAL" tone={s.homeScore > s.awayScore ? 'good' : s.homeScore < s.awayScore ? 'bad' : 'neutral'}>
          <div className="final-score">
            {s.homeAbbr} {s.homeScore} - {s.awayScore} {s.awayAbbr}
          </div>
          <div className="card-detail">
            {s.homeScore > s.awayScore ? 'YOU WIN!' : s.homeScore < s.awayScore ? 'YOU LOSE' : 'TIE GAME'}
          </div>
          {s.mode === 'career' ? (
            <button className="btn" onClick={() => c.finishCareerGame()}>
              CONTINUE
            </button>
          ) : (
            <div className="btn-row">
              <button className="btn" onClick={() => c.newGame()}>
                PLAY AGAIN
              </button>
              <button className="btn alt" onClick={() => c.toMenu()}>
                MAIN MENU
              </button>
            </div>
          )}
        </Card>
      )}

      {s.paused && inGame && (
        <Card title="PAUSED">
          <div className="btn-row">
            <button className="btn" onClick={() => c.resume()}>
              RESUME
            </button>
            {s.mode === 'tutorial' ? (
              <button className="btn alt" onClick={() => c.finishTutorial(true)}>
                SKIP TUTORIAL
              </button>
            ) : (
              <button className="btn alt" onClick={() => c.toMenu()}>
                {s.mode === 'career' ? 'QUIT GAME' : 'MAIN MENU'}
              </button>
            )}
          </div>
          <div className="card-sub" style={{ marginTop: 10 }}>
            {s.mode === 'career' ? 'Quitting ends this game with no XP' : s.mode === 'tutorial' ? (s.tutorialReplay ? 'Skipping ends this lesson' : 'Skipping goes straight to the league result') : 'Leaving ends the current game'}
          </div>
        </Card>
      )}

      <div className="rotate">
        <div>ROTATE YOUR DEVICE</div>
        <div className="rotate-sub">RETRO FLAG is played in landscape</div>
      </div>
    </div>
  );
}
