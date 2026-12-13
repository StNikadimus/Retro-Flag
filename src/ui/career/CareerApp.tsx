import { UpgradeScreen } from './Upgrades';
import { upgradeQueue } from '../../game/career/progression';
import { useEffect, useState } from 'react';
import { capInfo, careerOverall, findPlayer, lineupFilled, money, ownedPlayers, roleFitIndex } from '../../game/career/career';
import { CAREER_CONFIG, LINEUP_LABELS, LINEUP_ROLES, type LineupRole } from '../../game/career/config';
import { draftSummary, startDraft } from '../../game/career/draft';
import { introLeague, nextOpponent } from '../../game/career/league';
import { playerName, type PlayerPool } from '../../game/career/pool';
import { record, teamOverall } from '../../game/career/season';
import { LESSONS } from '../../game/career/tutorial';
import type { Career } from '../../game/career/types';
import { careerStore, useCareer } from './careerStore';
import { Box, CapBar, PlayerCard, Portrait, STAGE_TONE, Title, XpBar } from './common';
import { DraftScreen } from './Draft';
import { PlayerProfile, RosterView } from './Roster';
import { BASE, CoachingReport, CoachPicker, CoachProfile, CoachStars, StaffScreen } from './Coaching';
import { CoachBust } from '../coach/CoachBust';
import { emptyStaff, type Staff } from '../../game/career/coaching/coach';
import { careerStaff, findCoach } from '../../game/career/coaching/staff';
import { PreGame } from './PreGame';
import { COACH_ROLE_NAMES, COACH_ROLES, coachName, type CoachRole } from '../../game/career/coaching/schema';

/** Career mode: every screen from team setup to the season hub. The career stage decides which one shows. */
export function CareerApp() {
  const s = useCareer();
  const { career, pool, view } = s;

  let body;
  if (s.loading || !pool) body = <div className="cr-center">LOADING…</div>;
  else if (!career) body = <NewCareer pool={pool} />;
  else if (view.kind === 'roster') body = <RosterView career={career} pool={pool} back={() => careerStore.go({ kind: 'main' })} />;
  else if (view.kind === 'player')
    body = <PlayerProfile career={career} pool={pool} id={view.id} back={() => careerStore.go(view.from === 'roster' ? { kind: 'roster' } : { kind: 'main' })} />;
  else if (view.kind === 'staff') body = <StaffScreen career={career} lib={s.coaches} back={() => careerStore.go({ kind: 'main' })} />;
  else if (view.kind === 'pregame' && !career.pendingReport && !career.pendingUpgrades?.length) body = <PreGame career={career} pool={pool} />;
  else if (view.kind === 'training') body = <TrainingScreen career={career} />;
  else if (view.kind === 'coach') body = <CoachProfile career={career} lib={s.coaches} id={view.id} back={() => careerStore.go({ kind: 'staff' })} />;
  else body = <StageScreen career={career} pool={pool} />;

  return (
    <div className="mainmenu career">
      {body}
      {s.message && <div className={`cr-toast ${s.message.tone}`}>{s.message.text}</div>}
    </div>
  );
}

function StageScreen({ career, pool }: { career: Career; pool: PlayerPool }) {
  if (career.pendingReport) return <MatchReport career={career} pool={pool} />;
  if (career.pendingUpgrades?.length) return <UpgradeScreen career={career} pool={pool} />;
  switch (career.stage) {
    case 'starters':
      return <Starters career={career} pool={pool} />;
    case 'tutorial':
      return <TutorialGate career={career} />;
    case 'league':
      return <LeagueResult career={career} />;
    case 'draft':
      return career.draft ? <DraftScreen career={career} pool={pool} /> : <LeagueResult career={career} />;
    case 'draftSummary':
      return <DraftSummary career={career} pool={pool} />;
    default:
      return <SeasonHub career={career} pool={pool} />;
  }
}

const BackToMenu = () => (
  <button className="mm-chip" onClick={() => careerStore.close()}>
    ◀ SAVES
  </button>
);

/** Coaching staff entry shown on every career screen's title bar, so staff is reachable from the start. */
const StaffChip = () => (
  <button className="mm-chip" onClick={() => careerStore.go({ kind: 'staff' })}>
    STAFF
  </button>
);

function NewCareer({ pool }: { pool: PlayerPool }) {
  const s = useCareer();
  const lib = s.coaches;
  const [step, setStep] = useState<'team' | 'staff'>('team');
  const [name, setName] = useState(pool.teams[0]?.name ?? '');
  const [abbr, setAbbr] = useState(pool.teams[0]?.abbr ?? '');
  const [careerName, setCareerName] = useState('');
  const [staff, setStaff] = useState<Staff>(emptyStaff());
  const [picking, setPicking] = useState<CoachRole | null>(null);
  const need = CAREER_CONFIG.lineupSize;
  const enough = pool.players.length >= need;
  const team = pool.teams.find((t) => t.name === name);
  const back = step === 'staff' ? () => setStep('team') : () => careerStore.close();

  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={back}>
            ◀ {step === 'staff' ? 'TEAM' : 'SAVES'}
          </button>
        }
        right={<span className="mm-chip">SAVE {s.slot} · {step === 'team' ? '1' : '2'}/2</span>}
      >
        {step === 'team' ? 'NEW CAREER' : 'COACHING STAFF'}
      </Title>
      {step === 'team' ? (
        <div className="cr-center">
          <Box label="YOUR TEAM" className="new-box">
            {pool.teams.length > 0 && (
              <div className="new-teams">
                {pool.teams.map((t) => (
                  <button
                    key={t.id}
                    className={`new-team ${t.name === name ? 'on' : ''}`}
                    onClick={() => {
                      setName(t.name);
                      setAbbr(t.abbr);
                    }}
                  >
                    <span className="ms-dot" style={{ background: t.colors.primary }} />
                    {t.name.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
            <label className="new-field">
              NAME
              <input value={name} maxLength={28} onChange={(e) => setName(e.target.value)} placeholder="Team name" />
            </label>
            <label className="new-field short">
              ABBR
              <input value={abbr} maxLength={4} onChange={(e) => setAbbr(e.target.value.toUpperCase())} placeholder="ABC" />
            </label>
            <label className="new-field">
              CAREER
              <input value={careerName} maxLength={28} onChange={(e) => setCareerName(e.target.value)} placeholder={name || 'Career name (optional)'} />
            </label>
            <div className="new-pool">
              {pool.problem ?? `Player Library: ${pool.players.length} players. You get ${Math.min(CAREER_CONFIG.startingPlayers, pool.players.length)} of them free to start.`}
              {!pool.problem && !enough && (
                <div className="bad">
                  A career needs at least {need} players in the Player Library to field a team. Create {need - pool.players.length} more in RETRO FLAG STUDIO and export
                  the Player Library again.
                </div>
              )}
            </div>
          </Box>
          <button className="mm-btn primary cr-go" disabled={!enough || !name.trim()} onClick={() => setStep('staff')}>
            NEXT: STAFF ▶
          </button>
        </div>
      ) : (
        <>
          {lib.coaches.length === 0 ? (
            <div className="cr-center">
              <div className="draft-empty">
                {lib.problem ?? 'The Coach Library is empty.'} Create coaches in RETRO FLAG STUDIO (Create a coach) and export the Coach Library. You can also start now and hire
                staff later from COACHING STAFF.
              </div>
            </div>
          ) : (
            <div className="staff-row">
              {COACH_ROLES.map((role) => {
                const c = findCoach(lib, staff[role]);
                const also = c ? COACH_ROLES.filter((r) => r !== role && staff[r] === c.id) : [];
                return (
                  <Box key={role} label={role} className="staff-card">
                    <div className="staff-role">{COACH_ROLE_NAMES[role].toUpperCase()}</div>
                    {c ? (
                      <>
                        <CoachBust coach={c} size={56} base={BASE} />
                        <div className="staff-name">{coachName(c)}</div>
                        <CoachStars n={c.stars} />
                        {also.length > 0 && <div className="staff-also">ALSO {also.join(' + ')}</div>}
                      </>
                    ) : (
                      <div className="staff-vacant">Vacant</div>
                    )}
                    <button className="staff-btn" onClick={() => setPicking(role)}>
                      {c ? 'CHANGE' : 'CHOOSE'}
                    </button>
                  </Box>
                );
              })}
            </div>
          )}
          <div className="new-staff-foot">
            <span className="dim small">One coach can hold more than one role. Change staff any time from COACHING STAFF.</span>
            <button className="mm-btn primary cr-go" onClick={() => careerStore.start({ name, abbr, color: team?.colors.primary ?? '#e8702a' }, careerName, staff)}>
              START CAREER
            </button>
          </div>
          {picking && (
            <CoachPicker staff={staff} lib={lib} role={picking} close={() => setPicking(null)} onPick={(id) => setStaff((st) => ({ ...st, [picking]: id }))} />
          )}
        </>
      )}
    </div>
  );
}

function LineupEditor({ career, pool }: { career: Career; pool: PlayerPool }) {
  const owned = ownedPlayers(career, pool);
  const set = (role: LineupRole, id: string) =>
    careerStore.update((c) => {
      const lineup = { ...c.lineup };
      const was = LINEUP_ROLES.find((r) => lineup[r] === id);
      const prev = lineup[role];
      lineup[role] = id;
      if (was && was !== role) {
        if (prev) lineup[was] = prev;
        else delete lineup[was];
      }
      return { ...c, lineup };
    });
  return (
    <div className="lineup">
      {LINEUP_ROLES.map((r) => {
        const cur = career.lineup[r] ? findPlayer(pool, career.lineup[r]!) : undefined;
        const out = cur ? roleFitIndex(cur, r) < 0 : false;
        return (
          <label key={r} className={`lineup-spot ${out ? 'out' : ''}`} title={out ? 'Out of position: this player does not play this spot and performs worse here.' : undefined}>
            <span>
              {LINEUP_LABELS[r].toUpperCase()}
              {out && <em className="lineup-out">OUT OF POS</em>}
            </span>
            <select value={career.lineup[r] ?? ''} onChange={(e) => set(r, e.target.value)}>
              {!career.lineup[r] && <option value="">Empty</option>}
              {owned.map((p) => (
                <option key={p.id} value={p.id}>
                  {playerName(p)} {careerOverall(p, career.progress[p.id])}{roleFitIndex(p, r) < 0 ? '*' : ''} · {p.positions.join('/')}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </div>
  );
}

function Starters({ career, pool }: { career: Career; pool: PlayerPool }) {
  const players = career.starters.map((id) => findPlayer(pool, id)).filter((p) => !!p);
  const ok = lineupFilled(career, pool);
  const used = career.roster.reduce((t, id) => t + (career.progress[id]?.salary ?? 0), 0);
  return (
    <div className="cr-screen">
      <Title left={<BackToMenu />} right={<StaffChip />}>
        YOUR FIRST {players.length}
      </Title>
      <div className="stage-blurb">
        Welcome to {career.teamName}! These players sign for free. Their salaries still count against your cap: {money(used)} of {money(career.salaryCap)} used, {money(career.salaryCap - used)} left.
      </div>
      <div className="starter-row">
        {players.map((p, i) => (
          <div key={p.id} className="reveal" style={{ animationDelay: `${0.15 + i * 0.18}s` }}>
            <PlayerCard p={p} prog={career.progress[p.id]} tone="starter" salary={career.progress[p.id]?.salary ?? 0} badge="FREE" onClick={() => careerStore.go({ kind: 'player', id: p.id, from: 'main' })} />
          </div>
        ))}
      </div>
      {players.length < CAREER_CONFIG.startingPlayers && (
        <div className="stage-blurb bad">
          The Player Library only had {players.length} players to give. Add more in RETRO FLAG STUDIO; the draft will have fewer players too.
        </div>
      )}
      <div className="starter-bottom">
        <Box label="LINEUP" className="lineup-box">
          <LineupEditor career={career} pool={pool} />
        </Box>
        <button className="mm-btn primary" disabled={!ok} onClick={() => careerStore.startTutorial()}>
          TRAINING ▶
        </button>
      </div>
    </div>
  );
}

function TutorialGate({ career }: { career: Career }) {
  return (
    <div className="cr-screen">
      <Title left={<BackToMenu />} right={<StaffChip />}>TRAINING CAMP</Title>
      <div className="cr-center">
        <Box label="TUTORIAL" className="cr-intro">
          <p>Learn the controls with your new team in real plays. Each lesson ends when you pull off the move.</p>
          <ol className="lesson-list">
            {LESSONS.map((l) => (
              <li key={l.id} className={career.tutorial.lessons.includes(l.id) ? 'done' : ''}>
                {l.title}
              </li>
            ))}
          </ol>
        </Box>
        <div className="btn-row">
          <button
            className="mm-btn"
            onClick={() => careerStore.update((c, pool) => ({ ...c, tutorial: { done: true, skipped: true, lessons: [] }, stage: 'league', league: leagueFor(c, pool) }))}
          >
            SKIP
          </button>
          <button className="mm-btn primary" onClick={() => careerStore.startTutorial()}>
            START ▶
          </button>
        </div>
      </div>
    </div>
  );
}

/** Training camp from the hub: replay any lesson, or play the ones not done yet. Nothing here changes the season. */
function TrainingScreen({ career }: { career: Career }) {
  const done = career.tutorial.lessons;
  const fresh = LESSONS.filter((l) => !done.includes(l.id)).map((l) => l.id);
  return (
    <div className="cr-screen">
      <Title
        left={
          <button className="mm-chip" onClick={() => careerStore.go({ kind: 'main' })}>
            ◀ BACK
          </button>
        }
        right={<StaffChip />}
      >
        TRAINING
      </Title>
      <div className="cr-center">
        <Box label="LESSONS" className="cr-intro">
          <p>Tap a lesson to play it again in real plays.</p>
          <ol className="lesson-list">
            {LESSONS.map((l) => (
              <li key={l.id} className={done.includes(l.id) ? 'done' : ''}>
                <button className="lesson-btn" onClick={() => careerStore.startTutorial([l.id])}>
                  {l.title}
                </button>
              </li>
            ))}
          </ol>
        </Box>
        <div className="btn-row">
          <button className="mm-btn primary" disabled={!fresh.length} onClick={() => careerStore.startTutorial(fresh)}>
            {fresh.length ? `NEW LESSONS (${fresh.length}) ▶` : 'ALL DONE ✓'}
          </button>
        </div>
      </div>
    </div>
  );
}

const leagueFor = (c: Career, pool: PlayerPool) => introLeague(pool, c.teamName);

function LeagueResult({ career }: { career: Career }) {
  const lg = career.league;
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = [window.setTimeout(() => setPhase(1), 700), window.setTimeout(() => setPhase(2), 1900)];
    return () => t.forEach(clearTimeout);
  }, []);
  useEffect(() => {
    // Older saves may reach this screen without a table.
    if (!lg) careerStore.update((c, pool) => ({ ...c, league: leagueFor(c, pool) }));
  }, [lg]);
  if (!lg) return null;
  return (
    <div className="cr-screen league">
      <div className="lg-strap">
        <span className="lg-live">● {lg.season.toUpperCase()} · FINAL</span>
        <span>BEFORE {career.teamName.toUpperCase()} JOINED THE LEAGUE</span>
      </div>
      <div className={`lg-hero ${phase >= 1 ? 'in' : ''}`}>
        <div className="lg-trophy" aria-hidden>
          <span />
        </div>
        <div className="lg-name">{lg.champion.toUpperCase()}</div>
        <div className="lg-sub">LEAGUE CHAMPIONS</div>
      </div>
      <div className={`lg-table ${phase >= 2 ? 'in' : ''}`}>
        <Box label="FINAL STANDINGS">
          {lg.table.map((r, i) => (
            <div key={r.team} className={`lg-row ${i === 0 ? 'gold' : ''}`}>
              <span>{i + 1}</span>
              <span className="lg-team">{r.team.toUpperCase()}</span>
              <span>
                {r.w}-{r.l}
              </span>
              <span className="dim">
                {r.pf}-{r.pa}
              </span>
            </div>
          ))}
        </Box>
        <div className="lg-side">
          <p>Now it is your turn. Build {career.teamName} through the draft and take their crown.</p>
          <button className="mm-btn primary" onClick={() => careerStore.update((c, pool) => startDraft(c, pool))}>
            TO THE DRAFT ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function DraftSummary({ career, pool }: { career: Career; pool: PlayerPool }) {
  const { mine } = draftSummary(career, pool);
  const owned = ownedPlayers(career, pool);
  const cap = capInfo(career);
  const dist = owned.reduce<Record<string, number>>((m, p) => ((m[p.position] = (m[p.position] ?? 0) + 1), m), {});
  const rosterOvr = owned.length ? Math.round(owned.reduce((s, p) => s + careerOverall(p, career.progress[p.id]), 0) / owned.length) : 0;
  return (
    <div className="cr-screen">
      <Title right={<span className="mm-chip">{career.teamAbbr}</span>}>DRAFT RESULTS</Title>
      <div className="sum">
        <Box label={`YOUR PICKS (${mine.length})`} className="sum-picks">
          <div className="sum-list">
          {mine.length === 0 && <div className="dim">No players drafted.</div>}
          {mine.map(({ pick, player }) => (
            <div key={pick.pickNo} className={`sum-pick tone-${STAGE_TONE[pick.stage]}`}>
              <Portrait p={player!} scale={1} />
              <span className="sum-stage">S{pick.stage + 1}</span>
              <span className="sum-name">{playerName(player!)}</span>
              <span>{player!.position}</span>
              <span className="gold">{careerOverall(player!, career.progress[player!.id])}</span>
              <span>{money(career.progress[player!.id]?.salary ?? 0)}</span>
            </div>
          ))}
          </div>
        </Box>
        <div className="sum-side">
          <div className="sum-stats">
            <Box label="ROSTER">
              <div className="stat-val">{owned.length}</div>
            </Box>
            <Box label="AVG OVR">
              <div className="stat-val">{rosterOvr}</div>
            </Box>
            <Box label="LINEUP">
              <div className="stat-val">{teamOverall(career, pool)}</div>
            </Box>
          </div>
          <Box className="draft-cap">
            <CapBar career={career} />
          </Box>
          <Box label="POSITIONS" className="sum-pos">
            {Object.entries(dist)
              .sort((a, b) => b[1] - a[1])
              .map(([pos, n]) => (
                <span key={pos} className="pos-chip">
                  {pos} ×{n}
                </span>
              ))}
          </Box>
          <div className="sum-total">
            TOTAL SALARY {money(cap.total)} · CAP SPACE {money(cap.remaining)}
          </div>
          <button className="mm-btn primary" onClick={() => careerStore.update((c) => ({ ...c, stage: 'season' }))}>
            START SEASON ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function SeasonHub({ career, pool }: { career: Career; pool: PlayerPool }) {
  const opp = nextOpponent(career, pool);
  const rec = record(career);
  const ok = lineupFilled(career, pool);
  const owned = ownedPlayers(career, pool);
  const withPoints = owned.filter((p) => (career.progress[p.id]?.points ?? 0) > 0).length;
  const last = career.matches[career.matches.length - 1];
  const [confirmNew, setConfirmNew] = useState(false);
  const lib = careerStore.get().coaches;
  const staffOpen = lib.coaches.length ? COACH_ROLES.filter((r) => !findCoach(lib, careerStaff(career)[r])).length : 0;
  return (
    <div className="cr-screen">
      <Title left={<BackToMenu />} right={<span className="mm-chip">OVR {teamOverall(career, pool)}</span>}>
        {career.teamName.toUpperCase()}
      </Title>
      <div className="mm-strip hub-strip">
        <div className="ms-team">
          <div className="ms-label">RECORD</div>
          <div className="ms-name">
            {rec.w}-{rec.l}
            {rec.t ? `-${rec.t}` : ''}
          </div>
          <div className="ms-sub">GAME {career.matches.length + 1}</div>
        </div>
        <div className="ms-center">
          <div className="ms-label">NEXT GAME</div>
          <div className="ms-vs">VS</div>
          <div className="ms-sub">{last ? `LAST: ${last.result} ${last.score[0]}-${last.score[1]}` : 'SEASON OPENER'}</div>
        </div>
        <div className="ms-team right">
          <div className="ms-label">OPPONENT</div>
          <div className="ms-name">{opp.name.toUpperCase()}</div>
          <div className="ms-sub">DEFENSE {Math.round(40 + opp.strength * 50)}</div>
        </div>
      </div>
      <div className="hub-mid">
        <Box label="LINEUP" className="lineup-box">
          <LineupEditor career={career} pool={pool} />
          {!ok && (
            <button className="hub-fill" onClick={() => careerStore.fillLineup()}>
              FILL EMPTY SPOTS
            </button>
          )}
        </Box>
        <div className="hub-side">
          <Box className="draft-cap">
            <CapBar career={career} />
          </Box>
          {withPoints > 0 && (
            <button className="hub-points" onClick={() => careerStore.go({ kind: 'roster' })}>
              {withPoints} PLAYER{withPoints > 1 ? 'S HAVE' : ' HAS'} UPGRADE POINTS ▶
            </button>
          )}
        </div>
      </div>
      <nav className="mm-buttons">
        <button className={`mm-btn ${confirmNew ? 'danger' : ''}`} onClick={() => (confirmNew ? careerStore.abandon() : setConfirmNew(true))} onBlur={() => setConfirmNew(false)}>
          {confirmNew ? (
            <>
              REALLY
              <br />
              DELETE?
            </>
          ) : (
            <>
              DELETE
              <br />
              SAVE
            </>
          )}
        </button>
        <button className="mm-btn" onClick={() => careerStore.go({ kind: 'staff' })}>
          COACHING
          <br />
          STAFF
          {staffOpen > 0 && <em className="hub-badge">{staffOpen}</em>}
        </button>
        <button className="mm-btn" onClick={() => careerStore.go({ kind: 'roster' })}>
          ROSTER
        </button>
        <button className="mm-btn" onClick={() => careerStore.go({ kind: 'training' })}>
          TRAINING
          {LESSONS.some((l) => !career.tutorial.lessons.includes(l.id)) && <em className="hub-badge">NEW</em>}
        </button>
        <button className="mm-btn primary" disabled={!ok} onClick={() => careerStore.preGame()}>
          PLAY ▶
        </button>
      </nav>
    </div>
  );
}

function MatchReport({ career, pool }: { career: Career; pool: PlayerPool }) {
  const m = career.matches.find((x) => x.id === career.pendingReport);
  const [tab, setTab] = useState<'players' | 'coaches'>('players');
  useEffect(() => {
    if (!m) careerStore.update((c) => ({ ...c, pendingReport: null }));
  }, [m]);
  if (!m) return null;
  const ids = Object.keys(m.xp).sort((a, b) => m.xp[b] - m.xp[a]);
  const lib = careerStore.get().coaches;
  const tone = m.result === 'W' ? 'good' : m.result === 'L' ? 'bad' : 'neutral';
  return (
    <div className="cr-screen">
      <Title right={<span className={`mm-chip res-${tone}`}>{m.result === 'W' ? 'WIN' : m.result === 'L' ? 'LOSS' : 'TIE'}</span>}>
        {career.teamAbbr} {m.score[0]} - {m.score[1]} {m.opponent.toUpperCase()}
      </Title>
      {m.coaching && (
        <div className="rep-tabs">
          <button className={tab === 'players' ? 'on' : ''} onClick={() => setTab('players')}>
            PLAYERS
          </button>
          <button className={tab === 'coaches' ? 'on' : ''} onClick={() => setTab('coaches')}>
            COACHES
          </button>
        </div>
      )}
      {tab === 'coaches' && m.coaching ? (
        <Box label="COACHING" className="rep">
          <div className="rep-scroll">
            <CoachingReport m={m} lib={lib} pool={pool} />
          </div>
        </Box>
      ) : (
      <Box label="PLAYER DEVELOPMENT" className="rep">
        <div className="rep-scroll">
        <div className="rep-row head">
          <span />
          <span>PLAYER</span>
          <span>STATS</span>
          <span>+XP</span>
          <span>XP</span>
          <span>LEVEL</span>
          <span>PTS</span>
        </div>
        {ids.map((id, i) => {
          const p = findPlayer(pool, id);
          const prog = career.progress[id];
          const lv = m.levels[id];
          if (!p || !prog) return null;
          const up = lv && lv.after > lv.before;
          return (
            <button key={id} className="rep-row" style={{ animationDelay: `${i * 0.12}s` }} onClick={() => careerStore.go({ kind: 'player', id, from: 'report' })}>
              <span className="ros-face">
                <Portrait p={p} scale={1} />
              </span>
              <span className="ros-name">{playerName(p)}</span>
              <span className="rep-line" title={(m.parts[id] ?? []).map((x) => `${x.label} ${x.xp > 0 ? '+' : ''}${x.xp}`).join('\n')}>
                {m.lines[id]}
              </span>
              <span className="gold">+{m.xp[id]}</span>
              <span className="rep-xp">{lv ? (lv.after > lv.before ? `LV ${lv.before}>${lv.after}` : `${lv.xpBefore}>${lv.xpAfter}`) : ''}</span>
              <span className="rep-lv">
                <XpBar prog={prog} />
                {up && <em className="lvl-up">LEVEL UP!</em>}
              </span>
              <span className={prog.points ? 'gold' : 'dim'}>{prog.points}</span>
            </button>
          );
        })}
        {ids.length === 0 && <div className="dim">No player stats were recorded.</div>}
        </div>
      </Box>
      )}
      <div className="rep-foot">
        <span className="dim">Players with points to spend come next. Defensive stats come from the simulated opponent drives.</span>
        <button className="mm-btn primary" onClick={() => careerStore.update((c) => ({ ...c, pendingReport: null, pendingUpgrades: upgradeQueue(c, pool) }))}>
          CONTINUE ▶
        </button>
      </div>
    </div>
  );
}
