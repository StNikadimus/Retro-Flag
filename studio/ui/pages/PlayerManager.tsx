import { setPresentationOn } from '../creator/PlayerWizard';
import { autoDraftStage } from '../../core/exporter';
import { useMemo, useState } from 'react';
import { newPlayer, POSITIONS, SLOT_LABELS } from '../../core/defaults';
import { kitTeamOf, playerUniform, renderFrame, renderPortrait } from '../../core/render';
import { store } from '../../core/store';
import type { AttrKey, Player, Project, SlotKey } from '../../core/types';
import { ATTRIBUTES } from '../../core/types';
import { addToRoster, deletePlayers, duplicatePlayer, rostersWith } from '../../core/roster';
import { fullName, useCurrent } from '../common';
import { Button, ColorInput, confirmDialog, Field, NumberInput, Section, Segmented, Select, Slider, TextInput } from '../kit';
import { Sprite, usePlayback } from '../PixelCanvas';

const SKIN_PRESETS = ['#f6d3b3', '#f1c7a1', '#e0ac7e', '#c68a5c', '#9a6440', '#6e4428', '#4a2c1a'];
const HAIR_PRESETS = ['#141010', '#2b1d12', '#5a3a1e', '#8a3b1c', '#c49a52', '#e5d08a', '#9a9a9a'];
const ARCHETYPES = ['Balanced', 'Speedster', 'Possession', 'Deep threat', 'Field general', 'Scrambler', 'Ball hawk', 'Enforcer'];

export const overall = (pl: Player) => Math.round(ATTRIBUTES.reduce((s, [k]) => s + pl.attrs[k].cur, 0) / ATTRIBUTES.length);

function Presets({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
  return (
    <span className="presets">
      {colors.map((c) => (
        <button key={c} type="button" className={`preset ${value.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onPick(c)} aria-label={c} data-tip={c} />
      ))}
    </span>
  );
}

/* ---------- batch editing ---------- */

type BatchAction =
  | 'jersey'
  | 'flag'
  | 'uniformColors'
  | 'clearColors'
  | 'hair'
  | 'hairColor'
  | 'accAdd'
  | 'accRemove'
  | 'template'
  | 'portrait'
  | 'clearOverrides'
  | 'roster';

const BATCH_LABELS: Record<BatchAction, string> = {
  jersey: 'Set jersey colour',
  flag: 'Set flag colour',
  uniformColors: 'Apply a uniform’s colours',
  clearColors: 'Remove custom colours',
  hair: 'Set hairstyle',
  hairColor: 'Set hair colour',
  accAdd: 'Add accessory',
  accRemove: 'Remove accessory',
  template: 'Set body template',
  portrait: 'Copy portrait framing from the first player',
  clearOverrides: 'Remove custom animations (use shared)',
  roster: 'Add to a roster',
};

function applyToPlayer(pl: Player, action: BatchAction, value: string, p: Project, first: Player): Player {
  const x = structuredClone(pl);
  switch (action) {
    case 'jersey':
      x.appearance.colors.jersey = value;
      break;
    case 'flag':
      x.appearance.colors.flag = value;
      break;
    case 'uniformColors': {
      const u = p.uniforms.find((y) => y.id === value);
      if (u) x.appearance.colors = { ...u.colors };
      break;
    }
    case 'clearColors':
      x.appearance.colors = {};
      break;
    case 'hair':
      x.appearance.hairstyleId = value || null;
      break;
    case 'hairColor':
      x.appearance.hair = value;
      break;
    case 'accAdd':
      if (value && !x.appearance.accessoryIds.includes(value)) x.appearance.accessoryIds.push(value);
      break;
    case 'accRemove':
      x.appearance.accessoryIds = x.appearance.accessoryIds.filter((y) => y !== value);
      break;
    case 'template':
      if (value) x.templateId = value;
      break;
    case 'portrait':
      x.portrait = structuredClone(first.portrait);
      break;
    case 'clearOverrides':
      x.overrides = {};
      break;
    case 'roster':
      break;
  }
  return x;
}

function BatchPanel({ ids }: { ids: string[] }) {
  const { p } = useCurrent();
  const players = ids.map((id) => p.players.find((x) => x.id === id)).filter(Boolean) as Player[];
  const [action, setAction] = useState<BatchAction>('jersey');
  const [value, setValue] = useState('#3d6b9e');
  const first = players[0];
  const after = useMemo(() => players.map((pl) => applyToPlayer(pl, action, value, p, first)), [players, action, value, p, first]);

  const needsColor = action === 'jersey' || action === 'flag' || action === 'hairColor';
  const options: Record<string, { value: string; label: string }[]> = {
    uniformColors: p.uniforms.map((u) => ({ value: u.id, label: u.name })),
    hair: [{ value: '', label: 'None (template hair)' }, ...p.hairstyles.map((h) => ({ value: h.id, label: h.name }))],
    accAdd: p.accessories.map((a) => ({ value: a.id, label: a.name })),
    accRemove: p.accessories.map((a) => ({ value: a.id, label: a.name })),
    template: p.templates.map((t) => ({ value: t.id, label: t.name })),
    roster: p.rosters.map((r) => ({ value: r.id, label: r.name })),
  };

  const overwritesColors = ['jersey', 'flag', 'uniformColors', 'clearColors'].includes(action)
    ? players.filter((pl) => Object.keys(pl.appearance.colors).length > 0 && (action !== 'jersey' || pl.appearance.colors.jersey) && (action !== 'flag' || pl.appearance.colors.flag))
    : [];
  const touchesOverrides = action === 'clearOverrides' || action === 'template' ? players.filter((pl) => Object.keys(pl.overrides).length > 0) : [];

  const apply = async () => {
    const warn = [...overwritesColors.map((pl) => `${fullName(pl)} has custom colours that change`), ...touchesOverrides.map((pl) => `${fullName(pl)} has custom animations (${Object.keys(pl.overrides).join(', ')})${action === 'template' ? ' made for the old template' : ' that are removed'}`)];
    const ok = await confirmDialog(
      `${BATCH_LABELS[action]} for ${players.length} players?`,
      <>
        {warn.length ? (
          <>
            Check these first:
            <ul>
              {warn.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </>
        ) : (
          'Every selected player changes as shown in the preview. You can undo this.'
        )}
      </>,
      `Apply to ${players.length} players`,
      warn.length > 0,
    );
    if (!ok) return;
    store.update((d) => {
      if (action === 'roster') {
        const r = d.rosters.find((x) => x.id === value);
        if (r) for (const id of ids) addToRoster(r, id);
        return;
      }
      const f = d.players.find((x) => x.id === ids[0])!;
      d.players = d.players.map((pl) => (ids.includes(pl.id) ? applyToPlayer(pl, action, value, d, f) : pl));
    });
    store.notify(`Updated ${players.length} players`, 'good');
  };

  return (
    <>
      <Section title={`Batch edit, ${players.length} players`}>
        <Field label="Change">
          <Select
            value={action}
            onChange={(v) => {
              setAction(v);
              setValue(v === 'jersey' || v === 'flag' ? '#3d6b9e' : v === 'hairColor' ? '#2b1d12' : (options[v]?.[0]?.value ?? ''));
            }}
            options={(Object.keys(BATCH_LABELS) as BatchAction[]).map((k) => ({ value: k, label: BATCH_LABELS[k] }))}
          />
        </Field>
        {needsColor && (
          <Field label="Colour">
            <ColorInput value={value} onChange={setValue} />
          </Field>
        )}
        {options[action] && (
          <Field label="Value">
            <Select value={value} onChange={setValue} options={options[action]} />
          </Field>
        )}
        {(overwritesColors.length > 0 || touchesOverrides.length > 0) && (
          <p className="hint warn-text">
            {overwritesColors.length + touchesOverrides.length} selected players have individual changes this affects. You will be asked to confirm.
          </p>
        )}
        <Button kind="primary" onClick={() => void apply()} disabled={!players.length}>
          Apply to {players.length} players
        </Button>
      </Section>
      <Section title="Preview">
        <div className="batch-grid">
          {players.map((pl, i) => {
            const before = renderPortrait(p, pl, kitTeamOf(p, pl), 32, true);
            const aft = renderPortrait(p, after[i], action === 'roster' ? (p.teams.find((t) => t.id === p.rosters.find((r) => r.id === value)?.teamId) ?? null) : kitTeamOf(p, pl), 32, true);
            return (
              <div key={pl.id} className="batch-item">
                <Sprite img={before} scale={2} />
                <span className="arrow">→</span>
                <Sprite img={aft} scale={2} />
                <span className="batch-name">{pl.lastName}</span>
              </div>
            );
          })}
        </div>
      </Section>
    </>
  );
}

/* ---------- single player ---------- */

function PlayerPreview({ pl }: { pl: Player }) {
  const { p } = useCurrent();
  const template = p.templates.find((t) => t.id === pl.templateId);
  const uniform = playerUniform(p, pl);
  const i = usePlayback(4, 9, true);
  if (!template) return <p className="hint">The body template is missing.</p>;
  return (
    <div className="pl-preview">
      {['idle', 'run', 'run_down'].map((a) => (
        <Sprite key={a} img={template.animations[a] ? renderFrame(p, { template, anim: a, frame: i, player: pl, uniform }) : null} scale={3} />
      ))}
      <Sprite img={renderPortrait(p, pl, kitTeamOf(p, pl), p.settings.portraitSize, true)} scale={3} title="Portrait" />
    </div>
  );
}

function PlayerDetail({ pl }: { pl: Player }) {
  const { p } = useCurrent();
  const max = p.settings.ratingMax;
  const set = (fn: (x: Player) => void, merge?: string) => store.update((d) => fn(d.players.find((x) => x.id === pl.id)!), merge ? `${merge}-${pl.id}` : undefined);
  const setAttr = (k: AttrKey, part: 'cur' | 'max', v: number) =>
    set((x) => {
      x.attrs[k][part] = v;
      if (part === 'max' && x.attrs[k].cur > v) x.attrs[k].cur = v;
      if (part === 'cur' && x.attrs[k].max < v) x.attrs[k].max = v;
    }, `attr-${k}-${part}`);
  const customSlots: SlotKey[] = ['jersey', 'jersey2', 'number', 'pants', 'socks', 'shoes', 'accessory', 'flag'];

  return (
    <>
      <PlayerPreview pl={pl} />
      <Section title="Profile">
        <Field label="First name">
          <TextInput value={pl.firstName} onChange={(v) => set((x) => void (x.firstName = v), 'first')} />
        </Field>
        <Field label="Last name">
          <TextInput value={pl.lastName} onChange={(v) => set((x) => void (x.lastName = v), 'last')} />
        </Field>
        <Field label="Number">
          <NumberInput value={pl.number} min={0} max={99} onChange={(v) => set((x) => void (x.number = v), 'num')} />
        </Field>
        <Field label="Position">
          <Select value={pl.position} onChange={(v) => set((x) => void ((x.position = v), (x.positions = (x.positions ?? []).filter((o) => o !== v))))} options={[...new Set([...POSITIONS, pl.position])].map((v) => ({ value: v, label: v }))} />
        </Field>
        <Field label="Player" tip="Male or female. Female players use a female body; add one in the player wizard's Body step if there is none.">
          <Select
            value={pl.presentation ?? 'male'}
            onChange={(v) => store.update((d) => setPresentationOn(d, d.players.find((x) => x.id === pl.id)!, v as 'male' | 'female'))}
            options={[
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
            ]}
          />
        </Field>
        <Field label="Draft stage" tip="Which stage of the career draft this player is offered in. Auto uses the overall and the draft tiers in Export Center.">
          <Select
            value={pl.draftStage ? String(pl.draftStage) : 'auto'}
            onChange={(v) => set((x) => void (x.draftStage = v === 'auto' ? null : (Number(v) as 1 | 2 | 3)))}
            options={[
              { value: 'auto', label: `Auto (now stage ${autoDraftStage(p, pl)})` },
              { value: '1', label: 'Stage 1, elite' },
              { value: '2', label: 'Stage 2, competitive' },
              { value: '3', label: 'Stage 3, development' },
            ]}
          />
        </Field>
        <Field label="Also plays" tip="Other positions this player can play in career mode. Anywhere else they play out of position and perform worse.">
          <div className="pos-chips">
            {POSITIONS.filter((v) => v !== pl.position).map((v) => {
              const on = (pl.positions ?? []).includes(v);
              return (
                <button key={v} type="button" aria-pressed={on} className={`pos-chip ${on ? 'on' : ''}`} onClick={() => set((x) => void (x.positions = on ? (x.positions ?? []).filter((o) => o !== v) : [...(x.positions ?? []), v]))}>
                  {v}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Archetype">
          <Select value={pl.archetype} onChange={(v) => set((x) => void (x.archetype = v))} options={[...new Set([...ARCHETYPES, pl.archetype])].map((v) => ({ value: v, label: v }))} />
        </Field>
        <Field label="Throwing hand">
          <Segmented
            value={pl.hand}
            onChange={(v) => set((x) => void (x.hand = v))}
            options={[
              { value: 'right', label: 'Right' },
              { value: 'left', label: 'Left' },
            ]}
          />
        </Field>
        <Field label="Height / weight" tip="Centimetres and kilograms (profile data, not the sprite)">
          <NumberInput value={pl.heightCm} min={140} max={220} onChange={(v) => set((x) => void (x.heightCm = v), 'h')} />
          <NumberInput value={pl.weightKg} min={45} max={160} onChange={(v) => set((x) => void (x.weightKg = v), 'w')} />
        </Field>
        <Field label="Description" wide>
          <textarea className="inp" value={pl.description} onChange={(e) => set((x) => void (x.description = e.target.value), 'desc')} placeholder="Notes about this player" />
        </Field>
      </Section>

      <Section title="Attributes">
        <div className="attr-row attr-head">
          <span>Overall {overall(pl)}</span>
          <span>Current</span>
          <span>Max</span>
          <span />
        </div>
        {ATTRIBUTES.map(([k, label]) => (
          <div key={k} className="attr-row">
            <span className="field-label">{label}</span>
            <NumberInput value={pl.attrs[k].cur} min={0} max={max} onChange={(v) => setAttr(k, 'cur', v)} />
            <NumberInput value={pl.attrs[k].max} min={0} max={max} onChange={(v) => setAttr(k, 'max', v)} />
            <span className="bar" data-tip={`${pl.attrs[k].cur} now, up to ${pl.attrs[k].max}`}>
              <i style={{ width: `${(pl.attrs[k].max / max) * 100}%` }} />
              <span style={{ width: `${(pl.attrs[k].cur / max) * 100}%` }} />
            </span>
          </div>
        ))}
        <Field label="Potential" tip="Overall ceiling. Stored for a future upgrade system; nothing uses it yet.">
          <NumberInput value={pl.potential} min={0} max={max} onChange={(v) => set((x) => void (x.potential = v), 'pot')} />
        </Field>
        <p className="hint">Maximums and potential are stored data only. The game has no upgrade system yet.</p>
      </Section>

      <Section title="Appearance">
        <Field label="Body template">
          <Select value={pl.templateId} onChange={(v) => set((x) => void (x.templateId = v))} options={p.templates.map((t) => ({ value: t.id, label: t.name }))} />
        </Field>
        <Field label="Skin">
          <ColorInput value={pl.appearance.skin} onChange={(v) => set((x) => void (x.appearance.skin = v), 'skin')} />
        </Field>
        <Presets colors={SKIN_PRESETS} value={pl.appearance.skin} onPick={(c) => set((x) => void (x.appearance.skin = c))} />
        <Field label="Hair colour">
          <ColorInput value={pl.appearance.hair} onChange={(v) => set((x) => void (x.appearance.hair = v), 'hair')} />
        </Field>
        <Presets colors={HAIR_PRESETS} value={pl.appearance.hair} onPick={(c) => set((x) => void (x.appearance.hair = c))} />
        <Field label="Hairstyle">
          <Select
            value={pl.appearance.hairstyleId ?? ''}
            onChange={(v) => set((x) => void (x.appearance.hairstyleId = v || null))}
            options={[{ value: '', label: 'Template hair' }, ...p.hairstyles.map((h) => ({ value: h.id, label: h.name }))]}
          />
        </Field>
        <Field label="Accessories" wide>
          <div className="chips">
            {p.accessories.map((a) => {
              const on = pl.appearance.accessoryIds.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`chip ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => set((x) => void (x.appearance.accessoryIds = on ? x.appearance.accessoryIds.filter((y) => y !== a.id) : [...x.appearance.accessoryIds, a.id]))}
                >
                  {a.name}
                </button>
              );
            })}
          </div>
        </Field>
      </Section>

      <Section title="Proportions">
        {(
          [
            ['height', 'Height', 'Rows added or removed at the waist'],
            ['width', 'Body width', 'Columns added at the centre line'],
            ['shoulders', 'Shoulders', 'Columns added across the torso only'],
            ['head', 'Head size', 'Rows and columns added inside the head'],
          ] as const
        ).map(([k, label, tip]) => (
          <Field key={k} label={label} tip={tip}>
            <Slider value={pl.appearance.proportions[k]} min={-2} max={3} onChange={(v) => set((x) => void (x.appearance.proportions[k] = v), `prop-${k}`)} />
          </Field>
        ))}
        <p className="hint">Sprites keep their frame size, so every animation stays compatible. For bigger differences, use a separate body template.</p>
      </Section>

      <Section title="Custom colours" open={false}>
        {customSlots.map((k) => (
          <Field key={k} label={SLOT_LABELS[k]}>
            <ColorInput
              value={pl.appearance.colors[k]}
              placeholder="from uniform"
              onChange={(v) => set((x) => void (x.appearance.colors[k] = v), `cc-${k}`)}
              onReset={() => set((x) => void delete x.appearance.colors[k])}
            />
          </Field>
        ))}
        <p className="hint">Only for this player. Empty colours come from the team uniform.</p>
      </Section>

      <Section title="Animations" open={false}>
        {Object.keys(pl.overrides).length ? (
          <p className="hint">Custom: {Object.keys(pl.overrides).join(', ')}. Everything else uses the shared animations of the body template.</p>
        ) : (
          <p className="hint">Uses the shared animations of the body template, generated with this player's look.</p>
        )}
        <Button onClick={() => store.setUi({ page: 'animation', previewPlayerId: pl.id })}>Open in Animation Studio</Button>
      </Section>
    </>
  );
}

/* ---------- page ---------- */

export function PlayerManager() {
  const { p, ui } = useCurrent();
  const [query, setQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const sel = ui.selectedPlayers.length ? ui.selectedPlayers : ui.playerId ? [ui.playerId] : [];
  const rows = p.players.filter((pl) => {
    const q = query.trim().toLowerCase();
    if (q && !`${fullName(pl)} ${pl.number} ${pl.position}`.toLowerCase().includes(q)) return false;
    if (teamFilter === 'none') return !rostersWith(p, pl.id).length;
    if (teamFilter) return p.rosters.find((r) => r.id === teamFilter)?.slots.some((r) => r.playerId === pl.id);
    return true;
  });
  const current = sel.length === 1 ? p.players.find((x) => x.id === sel[0]) : null;

  const toggle = (id: string) => {
    const next = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
    store.setUi({ selectedPlayers: next, playerId: next[0] ?? null });
  };

  const add = () => {
    let id = '';
    store.update((d) => {
      const t = d.templates[0];
      const pl = newPlayer(d, t, d.players.length, { number: Math.max(0, ...d.players.map((x) => x.number)) + 1 });
      id = pl.id;
      d.players.push(pl);
    });
    store.setUi({ playerId: id, selectedPlayers: [id] });
  };

  const duplicate = () => {
    const ids: string[] = [];
    store.update((d) => {
      for (const id of sel) {
        const c = duplicatePlayer(d, id);
        if (c) ids.push(c);
      }
    });
    store.setUi({ selectedPlayers: ids, playerId: ids[0] ?? null });
  };

  const remove = async () => {
    const names = sel.map((id) => p.players.find((x) => x.id === id)).filter(Boolean).map((x) => fullName(x!));
    if (!(await confirmDialog(`Delete ${names.length} player${names.length > 1 ? 's' : ''}?`, <>They are removed from the player pool and from any roster. Teams are not affected. You can undo this.<ul>{names.map((n) => <li key={n}>{n}</li>)}</ul></>, 'Delete', true))) return;
    store.update((d) => deletePlayers(d, sel));
    store.setUi({ selectedPlayers: [], playerId: null });
  };

  return (
    <div className="page">
      <div className="page-main">
        <div className="toolbar-row">
          <input className="inp" placeholder="Search name, number, position" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search players" />
          <Select value={teamFilter} onChange={setTeamFilter} options={[{ value: '', label: 'All players' }, ...p.rosters.map((r) => ({ value: r.id, label: `On ${r.name}` })), { value: 'none', label: 'On no roster' }]} />
          <span className="grow" />
          <span className="editor-note">{sel.length > 1 ? `${sel.length} selected` : `${rows.length} players`}</span>
          <Button icon="plus" onClick={add}>
            New player
          </Button>
          <Button icon="copy" onClick={duplicate} disabled={!sel.length}>
            Duplicate
          </Button>
          <Button icon="trash" kind="danger" onClick={() => void remove()} disabled={!sel.length}>
            Delete
          </Button>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={rows.length > 0 && rows.every((r) => sel.includes(r.id))}
                    onChange={(e) => store.setUi({ selectedPlayers: e.target.checked ? rows.map((r) => r.id) : [], playerId: e.target.checked ? (rows[0]?.id ?? null) : null })}
                  />
                </th>
                <th />
                <th className="num-cell">#</th>
                <th>Name</th>
                <th>Pos</th>
                <th data-tip="The kit this player wears for their look (not a team membership)">Kit</th>
                <th>Body</th>
                <th className="num-cell">OVR</th>
                <th>Look</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((pl) => {
                const team = kitTeamOf(p, pl);
                const hair = p.hairstyles.find((h) => h.id === pl.appearance.hairstyleId);
                return (
                  <tr key={pl.id} className={`clickable ${sel.includes(pl.id) ? 'sel' : ''}`} onClick={() => store.setUi({ playerId: pl.id, selectedPlayers: [pl.id] })}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={sel.includes(pl.id)} onChange={() => toggle(pl.id)} aria-label={`Select ${fullName(pl)}`} />
                    </td>
                    <td>
                      <span className="thumb">
                        <Sprite img={renderPortrait(p, pl, team, 32, false)} scale={1} />
                      </span>
                    </td>
                    <td className="num-cell">{pl.number}</td>
                    <td>{fullName(pl)}</td>
                    <td>{pl.position}</td>
                    <td>{team ? team.abbr : <span className="faint">none</span>}</td>
                    <td className="faint">{p.templates.find((t) => t.id === pl.templateId)?.name ?? 'missing'}</td>
                    <td className="num-cell">{overall(pl)}</td>
                    <td>
                      <span className="look">
                        <span className="dot-sw" style={{ background: pl.appearance.skin }} />
                        <span className="dot-sw" style={{ background: pl.appearance.hair }} />
                        <span className="faint">{hair?.name ?? 'template hair'}</span>
                        {Object.keys(pl.overrides).length > 0 && <span className="tag muted">custom anim</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <div className="empty">No players match. Clear the search or add a player.</div>}
        </div>
      </div>
      <aside className="props" aria-label="Properties">
        {sel.length > 1 ? <BatchPanel ids={sel} /> : current ? <PlayerDetail pl={current} /> : <div className="empty">Select a player to edit, or tick several to batch edit them.</div>}
      </aside>
    </div>
  );
}
