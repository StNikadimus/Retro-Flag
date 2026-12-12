import { useState } from 'react';
import { GAME_ROLES, POSITIONS } from '../../core/defaults';
import { uid } from '../../core/images';
import { renderPortrait, teamColorsUniform } from '../../core/render';
import { store } from '../../core/store';
import { addToRoster, deleteTeam, duplicateTeam, newRoster, removeFromRoster, rosterTeam } from '../../core/roster';
import type { Player, Roster, Team } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { Button, ColorInput, confirmDialog, Field, IconButton, ItemList, Section, Segmented, Select, TextInput, Toggle } from '../kit';
import { Sprite } from '../PixelCanvas';
import { overall } from './PlayerManager';

export function TeamManager() {
  const { p, ui } = useCurrent();
  const team = p.teams.find((t) => t.id === ui.teamId) ?? p.teams[0] ?? null;
  const [rosterId, setRosterId] = useState<string | null>(null);
  const roster = p.rosters.find((r) => r.id === rosterId) ?? p.rosters.find((r) => r.teamId === team?.id) ?? p.rosters[0] ?? null;
  const rTeam = roster ? rosterTeam(p, roster) : null;
  const [addId, setAddId] = useState('');
  const set = (fn: (t: Team) => void, merge?: string) => team && store.update((d) => fn(d.teams.find((x) => x.id === team.id)!), merge);
  const setR = (fn: (r: Roster) => void, merge?: string) => roster && store.update((d) => fn(d.rosters.find((x) => x.id === roster.id)!), merge);
  const rows = roster ? (roster.slots.map((r) => ({ r, pl: p.players.find((x) => x.id === r.playerId) })).filter((x) => x.pl) as { r: Roster['slots'][number]; pl: Player }[]) : [];
  const free = p.players.filter((pl) => !pl.unfinished && !roster?.slots.some((r) => r.playerId === pl.id));
  const starters = rows.filter((x) => x.r.starter).length;

  const move = (i: number, dir: -1 | 1) =>
    setR((r) => {
      const j = i + dir;
      if (j < 0 || j >= r.slots.length) return;
      [r.slots[i], r.slots[j]] = [r.slots[j], r.slots[i]];
    });

  const addRoster = () => {
    const r = newRoster(p, { name: team ? `${team.name} roster` : `Roster ${p.rosters.length + 1}`, teamId: team?.id ?? null });
    store.update((d) => void d.rosters.push(r));
    setRosterId(r.id);
  };

  return (
    <div className="page">
      <div className="page-main">
        <div className="toolbar-row">
          <strong>Roster</strong>
          <Select value={roster?.id ?? ''} onChange={(v) => setRosterId(v)} options={p.rosters.length ? p.rosters.map((r) => ({ value: r.id, label: `${r.name}${r.side ? ` (game ${r.side})` : ''}` })) : [{ value: '', label: 'No rosters yet' }]} />
          <Button icon="plus" onClick={addRoster}>
            New roster
          </Button>
          {roster && (
            <>
              <Button
                icon="copy"
                onClick={() => {
                  const c = { ...structuredClone(roster), id: uid('ros_'), name: `${roster.name} (copy)`, side: null };
                  store.update((d) => void d.rosters.push(c));
                  setRosterId(c.id);
                }}
              >
                Duplicate
              </Button>
              <Button
                icon="trash"
                kind="danger"
                onClick={async () => {
                  if (!(await confirmDialog(`Delete roster "${roster.name}"?`, 'Only the roster is removed. Its players stay in the player pool and the team keeps its kits. You can undo this.', 'Delete roster', true))) return;
                  store.update((d) => void (d.rosters = d.rosters.filter((x) => x.id !== roster.id)));
                  setRosterId(null);
                }}
              >
                Delete
              </Button>
            </>
          )}
        </div>
        {roster ? (
          <>
            <div className="toolbar-row roster-bar">
              <Field label="Name">
                <TextInput value={roster.name} onChange={(v) => setR((r) => void (r.name = v), `ros-name-${roster.id}`)} />
              </Field>
              <Field label="Plays as" tip="The team identity (name, kits, stadium) this roster uses. The team itself has no players.">
                <Select value={roster.teamId ?? ''} onChange={(v) => setR((r) => void (r.teamId = v || null))} options={[{ value: '', label: 'No team yet' }, ...p.teams.filter((t) => !t.unfinished).map((t) => ({ value: t.id, label: t.name }))]} />
              </Field>
              <Field label="Game side" tip="Home is your team in the game (offense); away is the opponent. Not exported: kept for later use.">
                <Segmented
                  value={roster.side ?? 'none'}
                  onChange={(v) =>
                    store.update((d) => {
                      for (const x of d.rosters) if (v !== 'none' && x.side === v) x.side = null;
                      d.rosters.find((x) => x.id === roster.id)!.side = v === 'none' ? null : v;
                    })
                  }
                  options={[
                    { value: 'home', label: 'Home' },
                    { value: 'away', label: 'Away' },
                    { value: 'none', label: 'Not exported' },
                  ]}
                />
              </Field>
              <span className="editor-note">
                {rows.length} players, {starters} starters{roster.source === 'draft' ? ', made by a draft' : ''}
              </span>
              <span className="grow" />
              <Select value={addId} onChange={setAddId} options={[{ value: '', label: free.length ? 'Add a player from the pool…' : 'Every player is on this roster' }, ...free.map((pl) => ({ value: pl.id, label: `#${pl.number} ${fullName(pl)}` }))]} />
              <Button
                icon="plus"
                disabled={!addId}
                onClick={() => {
                  setR((r) => addToRoster(r, addId));
                  setAddId('');
                }}
              >
                Add
              </Button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th />
                    <th className="num-cell">#</th>
                    <th>Name</th>
                    <th>Position</th>
                    <th>Game role</th>
                    <th>Starter</th>
                    <th className="num-cell">OVR</th>
                    <th>Kit model</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ r, pl }, i) => (
                    <tr key={pl.id}>
                      <td>
                        <IconButton icon="up" tip="Move up" onClick={() => move(i, -1)} disabled={i === 0} />
                        <IconButton icon="down" tip="Move down" onClick={() => move(i, 1)} disabled={i === rows.length - 1} />
                      </td>
                      <td>
                        <span className="thumb">
                          <Sprite img={renderPortrait(p, pl, rTeam, 32, true)} scale={1} />
                        </span>
                      </td>
                      <td className="num-cell">{pl.number}</td>
                      <td>
                        <button type="button" className="linkish" onClick={() => store.setUi({ page: 'players', playerId: pl.id, selectedPlayers: [pl.id] })} data-tip="Edit in Player Manager">
                          {fullName(pl)}
                        </button>
                      </td>
                      <td>
                        <select className="inp compact" value={pl.position} onChange={(e) => store.update((d) => void (d.players.find((x) => x.id === pl.id)!.position = e.target.value))} aria-label="Position">
                          {[...new Set([...POSITIONS, pl.position])].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          className="inp compact"
                          value={r.role}
                          aria-label="Game role"
                          onChange={(e) => setR((x) => void (x.slots[i].role = e.target.value))}
                          data-tip="Offense slot in the game: QB, C (centre), X / Z (outside receivers), Y (slot)"
                        >
                          <option value="">none</option>
                          {[...new Set([...GAME_ROLES, 'R', 'CB1', 'CB2', 'S', 'LB', r.role].filter(Boolean))].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <Toggle value={r.starter} onChange={(v) => setR((x) => void (x.slots[i].starter = v))} label={r.starter ? 'Starter' : 'Bench'} />
                      </td>
                      <td className="num-cell">{overall(pl)}</td>
                      <td>
                        <input type="radio" name="kit-model" checked={roster.kitModelId === pl.id} onChange={() => setR((x) => void (x.kitModelId = pl.id))} aria-label="Use as kit model" data-tip="The game draws all players of a side with one sprite set; it is exported from this player" />
                      </td>
                      <td>
                        <IconButton icon="close" tip="Remove from this roster (the player stays in the pool)" danger onClick={() => setR((x) => removeFromRoster(x, pl.id))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <div className="empty">This roster has no players. Add players from the pool with the bar above.</div>}
            </div>
          </>
        ) : (
          <div className="empty">No rosters yet. A roster lists players for one game or career and plays as one of your teams. Create one with New roster.</div>
        )}
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="Teams">
          <ItemList
            items={p.teams}
            selected={team?.id ?? null}
            onSelect={(id) => store.setUi({ teamId: id })}
            render={(t) => (
              <>
                <span className="kit-dot" style={{ background: t.colors.primary }} />
                <span className="row-main">{t.name}</span>
                <span className="row-meta">{t.uniformIds.length} kits</span>
              </>
            )}
            onAdd={() => {
              const id = uid('team_');
              store.update((d) => {
                const t: Team = { id, name: `Team ${d.teams.length + 1}`, abbr: 'NEW', colors: { primary: '#3d6b9e', secondary: '#ffffff' }, uniformIds: [], activeUniformId: null };
                const u = { ...teamColorsUniform(t), id: uid('uni_'), name: `${t.name} home`, kind: 'home' as const };
                d.uniforms.push(u);
                t.uniformIds = [u.id];
                t.activeUniformId = u.id;
                d.teams.push(t);
              });
              store.setUi({ teamId: id });
            }}
            onDuplicate={(id) => {
              let nid: string | null = null;
              store.update((d) => void (nid = duplicateTeam(d, id)));
              store.setUi({ teamId: nid });
            }}
            onDelete={async (id) => {
              const t = p.teams.find((x) => x.id === id)!;
              if (!(await confirmDialog(`Delete "${t.name}"?`, 'The team and the kits only it uses are deleted. Players are not affected; rosters that played as this team keep their players. You can undo this.', 'Delete team', true))) return;
              store.update((d) => deleteTeam(d, id));
              store.setUi({ teamId: null });
            }}
          />
        </Section>
        {team && (
          <>
            <Section title="Team identity">
              <p className="hint">A team is a name, colours, kits and a stadium. It has no players; rosters play as it.</p>
              <Field label="Name">
                <TextInput value={team.name} onChange={(v) => set((t) => void (t.name = v), `team-name-${team.id}`)} />
              </Field>
              <Field label="Abbreviation">
                <TextInput value={team.abbr} onChange={(v) => set((t) => void (t.abbr = v.toUpperCase().slice(0, 4)), `team-abbr-${team.id}`)} />
              </Field>
              <Field label="Primary colour">
                <ColorInput value={team.colors.primary} onChange={(v) => set((t) => void (t.colors.primary = v), 'tc1')} />
              </Field>
              <Field label="Secondary colour">
                <ColorInput value={team.colors.secondary} onChange={(v) => set((t) => void (t.colors.secondary = v), 'tc2')} />
              </Field>
            </Section>
            <Section title="Uniforms">
              {p.uniforms.map((u) => {
                const on = team.uniformIds.includes(u.id);
                return (
                  <div key={u.id} className="uni-row">
                    <input
                      type="checkbox"
                      checked={on}
                      aria-label={`Assign ${u.name}`}
                      onChange={() =>
                        set((t) => {
                          t.uniformIds = on ? t.uniformIds.filter((x) => x !== u.id) : [...t.uniformIds, u.id];
                          if (!t.uniformIds.includes(t.activeUniformId ?? '')) t.activeUniformId = t.uniformIds[0] ?? null;
                        })
                      }
                    />
                    <span className="kit-dot" style={{ background: u.colors.jersey ?? '#888' }} />
                    <span className="row-main">{u.name}</span>
                    {on && (
                      <label className="radio-inline" data-tip="Worn in previews and exports">
                        <input type="radio" name="active-uni" checked={team.activeUniformId === u.id} onChange={() => set((t) => void (t.activeUniformId = u.id))} />
                        Active
                      </label>
                    )}
                  </div>
                );
              })}
              {!team.uniformIds.length && (
                <>
                  <p className="hint warn-text">No uniform yet, so players wear the team colours above.</p>
                  <Button
                    icon="plus"
                    onClick={() => {
                      const id = uid('uni_');
                      store.update((d) => {
                        const t = d.teams.find((x) => x.id === team.id)!;
                        d.uniforms.push({ ...teamColorsUniform(t), id, name: `${t.name} home`, kind: 'home' });
                        t.uniformIds = [id];
                        t.activeUniformId = id;
                      });
                      store.setUi({ uniformId: id });
                      store.notify('Uniform created from the team colours. Fine-tune it in Uniform Studio.', 'good');
                    }}
                  >
                    Create uniform from team colours
                  </Button>
                </>
              )}
              <p className="hint">Changing the active uniform restyles every player; their skin, hair and look stay the same.</p>
            </Section>
          </>
        )}
      </aside>
    </div>
  );
}
