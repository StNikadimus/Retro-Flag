import { useState } from 'react';
import { kitTeamOf, playerUniform, renderPortrait } from '../../core/render';
import { deletePlayers, deleteTeam, duplicatePlayer, duplicateTeam, rostersWith } from '../../core/roster';
import { store } from '../../core/store';
import type { Player, Team } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { Icon } from '../icons';
import { confirmDialog } from '../kit';
import { Sprite } from '../PixelCanvas';
import { uid } from '../../core/images';
import type { Coach, StudioPlay } from '../../core/types';
import { coachName, DEFAULT_LOOK } from '../../../src/game/career/coaching/schema';
import { CoachBust } from '../../../src/ui/coach/CoachBust';
import { freeName, KIND_LABEL, PlayDiagram, Stars } from '../playField';
import { fromBuiltIn } from '../../../src/game/customPlays';
import { ALL_CALLS } from '../../../src/game/sim/playbook';
import { COACH_STEPS, openCoach, openPlay, PLAY_STEPS, startCoach, startPlay, Figure, KitTrio, openPlayer, openTeam, PLAYER_STEPS, startPlayer, startTeam, TEAM_STEPS, TeamBadge, teamKit, useKitModel } from './shared';

const SAVE_TEXT = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Saving soon…', offline: 'Saved in this browser only', error: 'Save failed' };

export function Home() {
  const { s, p } = useCurrent();
  const [query, setQuery] = useState('');
  const teams = p.teams.filter((t) => !t.unfinished);
  const players = p.players.filter((x) => !x.unfinished);
  const openTeams = p.teams.filter((t) => t.unfinished);
  const openPlayers = p.players.filter((x) => x.unfinished);
  const coaches = p.coaches.filter((c) => !c.unfinished);
  const openCoaches = p.coaches.filter((c) => c.unfinished);
  const plays = p.plays.filter((x) => !x.unfinished);
  const openPlays = p.plays.filter((x) => x.unfinished);
  const showcase = teams[teams.length - 1] ?? null;
  const model = useKitModel(p);
  const hero = players[0] ?? model;
  const q = query.trim().toLowerCase();
  const shownPlayers = q ? players.filter((pl) => `${fullName(pl)} ${pl.number} ${pl.position}`.toLowerCase().includes(q)) : players;

  const discard = async (kind: 'team' | 'player', id: string, label: string) => {
    if (!(await confirmDialog(`Discard "${label}"?`, 'This unfinished item is deleted. You can undo this.', 'Discard', true))) return;
    store.update((d) => (kind === 'team' ? deleteTeam(d, id) : deletePlayers(d, [id])));
  };

  return (
    <div className="home">
      <header className="home-top">
        <div className="brand">
          <span className="brand-mark">RETRO FLAG</span>
          <span className="brand-sub">Studio</span>
        </div>
        <span className={`save-state ${s.save}`} role="status">
          <span className="dot" />
          {SAVE_TEXT[s.save]}
        </span>
        <span className="grow" />
        <button type="button" className="btn quiet" onClick={() => store.setUi({ page: 'export' })}>
          <Icon name="export" />
          <span>Export to game</span>
        </button>
        <button type="button" className="btn" onClick={() => store.setUi({ page: 'character' })} data-tip="Layers, pixel editing, animations, hitboxes, rosters, batch edits and export settings">
          <Icon name="settings" />
          <span>Advanced editing</span>
        </button>
      </header>

      <main className="home-main">
        <section className="home-hero">
          <h1>Build your franchise.</h1>
          <p>Players, teams and coaches are made separately. Rosters and careers bring them together later.</p>
          <div className="home-actions">
            <button type="button" className="home-card player" onClick={() => startPlayer()}>
              <span className="home-card-art">{hero && <Figure p={p} player={hero} uniform={playerUniform(p, hero)} anim="celebrate" scale={8} />}</span>
              <span className="home-card-title">Create a player</span>
              <span className="home-card-sub">One player for the player pool: look, hair, kit, attributes, animations and portrait. No team needed.</span>
            </button>
            <button type="button" className="home-card team" onClick={startTeam}>
              <span className="home-card-art">
                {showcase && model ? (
                  <>
                    <TeamBadge p={p} team={showcase} size={84} />
                    <KitTrio p={p} player={model} uniform={teamKit(p, showcase, 'home')} scale={4} />
                  </>
                ) : (
                  <span className="home-card-ph">Crest, kits, stadium</span>
                )}
              </span>
              <span className="home-card-title">Create a team</span>
              <span className="home-card-sub">A team identity: name, logo, colours, home, away and alternate kits, and a stadium. No players needed.</span>
            </button>
            <button type="button" className="home-card coach" onClick={startCoach}>
              <span className="home-card-art">
                {(coaches.length ? coaches.slice(-3) : SAMPLE_COACHES).map((c, i) => (
                  <CoachBust key={c.id} coach={c} size={i === 1 ? 96 : 72} placeholderOnly />
                ))}
              </span>
              <span className="home-card-title">Create a coach</span>
              <span className="home-card-sub">A reusable coach for career mode: look, star rating, HC/OC/DC roles, playbooks and training specialties.</span>
            </button>
            <button type="button" className="home-card play" onClick={() => startPlay()}>
              <span className="home-card-art">
                {(plays.length ? plays.slice(-3) : [SAMPLE_PLAY]).map((pl) => (
                  <PlayDiagram key={pl.id} play={pl} className="home-play-diagram" />
                ))}
              </span>
              <span className="home-card-title">Create a play</span>
              <span className="home-card-sub">An offensive play for the game's playbook: pass, handoff or double QB. Line the players up, draw their routes and set how hard it is.</span>
            </button>
          </div>
        </section>

        {(openTeams.length > 0 || openPlayers.length > 0 || openCoaches.length > 0 || openPlays.length > 0) && (
          <section className="home-shelf">
            <h2>Continue where you left off</h2>
            <div className="home-drafts">
              {openPlayers.map((pl) => (
                <ResumeCard
                  key={pl.id}
                  title={fullName(pl) || 'New player'}
                  kind="Player"
                  step={pl.unfinished!.step}
                  total={PLAYER_STEPS.length}
                  stepName={PLAYER_STEPS[pl.unfinished!.step] ?? ''}
                  art={<Sprite img={renderPortrait(p, pl, kitTeamOf(p, pl), 32, false)} scale={1.5} />}
                  onOpen={() => openPlayer(pl)}
                  onDiscard={() => void discard('player', pl.id, fullName(pl) || 'New player')}
                />
              ))}
              {openCoaches.map((c) => (
                <ResumeCard
                  key={c.id}
                  title={coachName(c) || 'New coach'}
                  kind="Coach"
                  step={c.unfinished!.step}
                  total={COACH_STEPS.length}
                  stepName={COACH_STEPS[c.unfinished!.step] ?? ''}
                  art={<CoachBust coach={c} size={44} placeholderOnly />}
                  onOpen={() => openCoach(c)}
                  onDiscard={() => void discardCoach(c)}
                />
              ))}
              {openPlays.map((pl) => (
                <ResumeCard
                  key={pl.id}
                  title={pl.name || 'New play'}
                  kind="Play"
                  step={pl.unfinished!.step}
                  total={PLAY_STEPS.length}
                  stepName={PLAY_STEPS[pl.unfinished!.step] ?? ''}
                  art={<PlayDiagram play={pl} className="home-play-thumb" />}
                  onOpen={() => openPlay(pl)}
                  onDiscard={() => void discardPlay(pl.id, pl.name || 'New play')}
                />
              ))}
              {openTeams.map((t) => (
                <ResumeCard key={t.id} title={t.name || 'New team'} kind="Team" step={t.unfinished!.step} total={TEAM_STEPS.length} stepName={TEAM_STEPS[t.unfinished!.step] ?? ''} art={<TeamBadge p={p} team={t} size={44} />} onOpen={() => openTeam(t)} onDiscard={() => void discard('team', t.id, t.name)} />
              ))}
            </div>
          </section>
        )}

        <section className="home-shelf">
          <div className="home-shelf-head">
            <h2>
              Player Library <span>{players.length}</span>
            </h2>
            {players.length > 6 && <input className="cr-input home-search" placeholder="Search name, number, position" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />}
          </div>
          {players.length ? (
            <div className="home-players">
              {shownPlayers.map((pl) => (
                <PlayerCard key={pl.id} pl={pl} />
              ))}
              {!shownPlayers.length && <p className="home-empty">No player matches "{query}".</p>}
            </div>
          ) : (
            <p className="home-empty">The player pool is empty. Create a player to start it.</p>
          )}
        </section>

        <section className="home-shelf">
          <div className="home-shelf-head">
            <h2>
              Play Library <span>{plays.length}</span>
            </h2>
            <button type="button" className="btn quiet" onClick={() => store.setUi({ page: 'plays' })}>
              Open Play Maker
            </button>
          </div>
          {plays.length ? (
            <div className="home-teams">
              {plays.map((pl) => (
                <PlayCard key={pl.id} play={pl} />
              ))}
            </div>
          ) : (
            <p className="home-empty">No plays yet. Create a play to add your own passes, handoffs and double QB plays to the game's playbook.</p>
          )}
        </section>

        <section className="home-shelf">
          <div className="home-shelf-head">
            <h2>
              Coach Library <span>{coaches.length}</span>
            </h2>
          </div>
          {coaches.length ? (
            <div className="home-teams">
              {coaches.map((c) => (
                <CoachCard key={c.id} coach={c} />
              ))}
            </div>
          ) : (
            <p className="home-empty">No coaches yet. Create a coach so careers can hire a head coach, OC and DC.</p>
          )}
        </section>

        <section className="home-shelf">
          <div className="home-shelf-head">
            <h2>
              Team Library <span>{teams.length}</span>
            </h2>
          </div>
          {teams.length ? (
            <div className="home-teams">
              {teams.map((t) => (
                <TeamCard key={t.id} team={t} />
              ))}
            </div>
          ) : (
            <p className="home-empty">No teams yet. Create a team to start the library.</p>
          )}
        </section>
      </main>
    </div>
  );
}

/** Example busts for the empty coach card (not saved anywhere). */
const SAMPLE_COACHES: Pick<Coach, 'id' | 'presentation' | 'look' | 'portrait'>[] = [
  { id: 's1', presentation: 'female', portrait: null, look: { ...DEFAULT_LOOK, skin: '#e0ac85', hair: '#a8322a', hairStyle: 'bun', outfit: '#7a1f2b' } },
  { id: 's2', presentation: 'male', portrait: null, look: { ...DEFAULT_LOOK, facialHair: 'beard', accessory: 'headset' } },
  { id: 's3', presentation: 'female', portrait: null, look: { ...DEFAULT_LOOK, skin: '#7a4a2c', hair: '#1b1410', hairStyle: 'long', outfit: '#2c4a2c', accessory: 'cap' } },
];

async function discardPlay(id: string, name: string) {
  if (!(await confirmDialog(`Discard "${name}"?`, 'This unfinished play is deleted. You can undo this.', 'Discard', true))) return;
  store.update((d) => void (d.plays = d.plays.filter((x) => x.id !== id)));
}

/** Example drawing for the empty play card (not saved anywhere). */
const SAMPLE_PLAY = fromBuiltIn(ALL_CALLS[3], 'sample');

async function discardCoach(c: Coach) {
  if (!(await confirmDialog(`Discard "${coachName(c) || 'New coach'}"?`, 'This unfinished coach is deleted. You can undo this.', 'Discard', true))) return;
  store.update((d) => void (d.coaches = d.coaches.filter((x) => x.id !== c.id)));
}

function PlayCard({ play }: { play: StudioPlay }) {
  const name = play.name || 'Unnamed play';
  const del = async () => {
    if (!(await confirmDialog(`Delete play "${name}"?`, 'It leaves the Play Library. The game drops it the next time you send plays to the game. You can undo this.', 'Delete play', true))) return;
    store.update((d) => void (d.plays = d.plays.filter((x) => x.id !== play.id)));
  };
  const dup = () => {
    const copy: StudioPlay = { ...structuredClone(play), id: uid('play_'), name: freeName(play.name, store.state.project.plays) };
    store.update((d) => void d.plays.push(copy));
    store.notify(`Copied ${name}`, 'good');
  };
  const special = play.kind === 'run' ? play.carrier : play.kind === 'doubleQb' ? play.qb2 : undefined;
  return (
    <div className="home-team home-play">
      <button type="button" className="lib-open" onClick={() => openPlay(play)} aria-label={`Open ${name}`}>
        <PlayDiagram play={play} className="home-play-card" />
        <span className="home-team-text">
          <strong>{name}</strong>
          <span>
            <Stars n={play.difficulty} /> {KIND_LABEL[play.kind]}
          </span>
          <span>{special ? `${play.kind === 'run' ? 'Runner' : '2nd QB'}: ${special}` : `${play.depth[0].toUpperCase()}${play.depth.slice(1)} pass`}</span>
        </span>
      </button>
      <CardActions name={name} onEdit={() => openPlay(play, 0)} onDuplicate={dup} onDelete={() => void del()} />
    </div>
  );
}

function CoachCard({ coach }: { coach: Coach }) {
  const name = coachName(coach) || 'Unnamed coach';
  const open = () => openCoach(coach);
  const del = async () => {
    if (!(await confirmDialog(`Delete coach "${name}"?`, 'The coach leaves the library. Careers that hired this coach keep their progress and show the role as vacant until the coach is restored. You can undo this.', 'Delete coach', true))) return;
    store.update((d) => void (d.coaches = d.coaches.filter((x) => x.id !== coach.id)));
  };
  const dup = () => {
    const c = { ...structuredClone(coach), id: uid('coach_'), lastName: `${coach.lastName} (copy)` };
    store.update((d) => void d.coaches.push(c));
    store.notify(`Copied ${name}`, 'good');
  };
  return (
    <div className="home-team home-coach">
      <button type="button" className="lib-open" onClick={open} aria-label={`Open ${name}`}>
        <CoachBust coach={coach} size={64} placeholderOnly />
        <span className="home-team-text">
          <strong>{name}</strong>
          <span>
            <span className="coach-stars">
              {'★'.repeat(coach.stars)}
              <span className="off">{'★'.repeat(5 - coach.stars)}</span>
            </span>{' '}
            {coach.roles.join(' · ')}
          </span>
          <span>{coach.presentation === 'female' ? 'Female' : 'Male'}</span>
        </span>
      </button>
      <CardActions name={name} onEdit={() => openCoach(coach, 0)} onDuplicate={dup} onDelete={() => void del()} />
    </div>
  );
}

function ResumeCard({ title, kind, step, total, stepName, art, onOpen, onDiscard }: { title: string; kind: string; step: number; total: number; stepName: string; art: React.ReactNode; onOpen: () => void; onDiscard: () => void }) {
  return (
    <div className="home-draft">
      <span className="home-draft-art">{art}</span>
      <span className="home-draft-text">
        <strong>{title}</strong>
        <span>
          Unfinished {kind.toLowerCase()}, step {step + 1} of {total}: {stepName}
        </span>
        <span className="home-progress">
          <i style={{ width: `${((step + 1) / total) * 100}%` }} />
        </span>
      </span>
      <button type="button" className="btn primary" onClick={onOpen}>
        <span>Resume</span>
      </button>
      <button type="button" className="ibtn danger" onClick={onDiscard} aria-label={`Discard unfinished ${kind.toLowerCase()}`} data-tip="Discard">
        <Icon name="trash" />
      </button>
    </div>
  );
}

function CardActions({ name, onEdit, onDuplicate, onDelete }: { name: string; onEdit: () => void; onDuplicate: () => void; onDelete: () => void }) {
  return (
    <span className="lib-actions">
      <button type="button" className="ibtn" onClick={onEdit} aria-label={`Edit ${name}`} data-tip="Edit">
        <Icon name="pencil" />
      </button>
      <button type="button" className="ibtn" onClick={onDuplicate} aria-label={`Duplicate ${name}`} data-tip="Duplicate">
        <Icon name="copy" />
      </button>
      <button type="button" className="ibtn danger" onClick={onDelete} aria-label={`Delete ${name}`} data-tip="Delete">
        <Icon name="trash" />
      </button>
    </span>
  );
}

function TeamCard({ team }: { team: Team }) {
  const { p } = useCurrent();
  const kits = team.uniformIds.map((id) => p.uniforms.find((u) => u.id === id)).filter(Boolean);
  const del = async () => {
    if (!(await confirmDialog(`Delete "${team.name}"?`, 'The team identity, its kits and stadium are deleted. Players are not affected. You can undo this.', 'Delete team', true))) return;
    store.update((d) => deleteTeam(d, team.id));
  };
  const dup = () => {
    store.update((d) => void duplicateTeam(d, team.id));
    store.notify(`Copied ${team.name}`, 'good');
  };
  return (
    <div className="home-team" style={{ ['--tc' as string]: team.colors.primary }}>
      <button type="button" className="lib-open" onClick={() => openTeam(team)} aria-label={`Open ${team.name}`}>
        <TeamBadge p={p} team={team} size={64} />
        <span className="home-team-text">
          <strong>{team.name}</strong>
          <span>
            {kits.length} kit{kits.length === 1 ? '' : 's'}
            {team.stadium ? `, ${team.stadium.name}` : ''}
          </span>
          <span className="home-kits">
            {kits.map((u) => (
              <i key={u!.id} style={{ background: u!.colors.jersey }} title={u!.name} />
            ))}
          </span>
        </span>
      </button>
      <CardActions name={team.name} onEdit={() => openTeam(team, 0)} onDuplicate={dup} onDelete={() => void del()} />
    </div>
  );
}

function PlayerCard({ pl }: { pl: Player }) {
  const { p } = useCurrent();
  const team = kitTeamOf(p, pl);
  const name = fullName(pl) || 'Unnamed player';
  const del = async () => {
    const on = rostersWith(p, pl.id);
    if (!(await confirmDialog(`Delete ${name}?`, `The player is removed from the player pool${on.length ? ` and from ${on.length} roster${on.length > 1 ? 's' : ''}` : ''}. Teams are not affected. You can undo this.`, 'Delete player', true))) return;
    store.update((d) => deletePlayers(d, [pl.id]));
  };
  const dup = () => {
    store.update((d) => void duplicatePlayer(d, pl.id));
    store.notify(`Copied ${name}`, 'good');
  };
  return (
    <div className="home-player">
      <button type="button" className="lib-open" onClick={() => openPlayer(pl)} aria-label={`Open ${name}`}>
        <span className="home-player-pic" style={{ background: team?.colors.primary ?? '#26332b' }}>
          <Sprite img={renderPortrait(p, pl, team, 32, false)} scale={2} />
        </span>
        <span className="home-player-num">{pl.number}</span>
        <strong>{name}</strong>
        <span>{pl.position}</span>
      </button>
      <CardActions name={name} onEdit={() => openPlayer(pl, 0)} onDuplicate={dup} onDelete={() => void del()} />
    </div>
  );
}
