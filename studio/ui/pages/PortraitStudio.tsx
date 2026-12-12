import { kitTeamOf, renderPortrait } from '../../core/render';
import { rosterPlayers, rosterTeam } from '../../core/roster';
import { store } from '../../core/store';
import type { PortraitSettings } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { Button, ColorInput, confirmDialog, Field, NumberInput, Section, Segmented, Select, Toggle } from '../kit';
import { PixelCanvas, Sprite } from '../PixelCanvas';
import { useState } from 'react';

export function PortraitStudio() {
  const { p, ui } = useCurrent();
  const [withBg, setWithBg] = useState(true);
  const [rosterId, setRosterId] = useState<string>('');
  const roster = p.rosters.find((r) => r.id === rosterId) ?? null;
  const players = roster ? rosterPlayers(p, roster) : p.players.filter((x) => !x.unfinished);
  const pl = players.find((x) => x.id === ui.playerId) ?? players[0] ?? null;
  const team = roster ? rosterTeam(p, roster) : kitTeamOf(p, pl);
  const size = p.settings.portraitSize;
  const template = pl ? p.templates.find((t) => t.id === pl.templateId) : null;
  const set = (fn: (x: PortraitSettings) => void, merge?: string) => pl && store.update((d) => fn(d.players.find((x) => x.id === pl.id)!.portrait), merge);
  const big = pl ? renderPortrait(p, pl, team, size, withBg) : null;

  return (
    <div className="page">
      <div className="page-main">
        <div className="toolbar-row">
          <Select value={rosterId} onChange={setRosterId} options={[{ value: '', label: 'All players' }, ...p.rosters.map((r) => ({ value: r.id, label: r.name }))]} />
          <Toggle value={withBg} onChange={setWithBg} label="Show background" />
          <span className="grow" />
          <span className="editor-note">Portraits regenerate automatically from each player's current look. Exports are {size} x {size} with a transparent background.</span>
        </div>
        <div className="portrait-stage">
          {pl && big ? (
            <div className="portrait-big">
              <PixelCanvas image={big} w={size} h={size} zoom={10} backdrop="checker" grid={ui.grid} />
              <div className="stage-label">
                #{pl.number} {fullName(pl)}
              </div>
            </div>
          ) : (
            <div className="empty">This team has no players yet.</div>
          )}
          <div className="cards">
            {players.map((x) => (
              <button key={x.id} type="button" className={`pcard ${pl?.id === x.id ? 'sel' : ''}`} onClick={() => store.setUi({ playerId: x.id })}>
                <Sprite img={renderPortrait(p, x, team, size, withBg)} scale={3} />
                <span className="pcard-name">{fullName(x)}</span>
                <span className="pcard-meta">
                  #{x.number} {x.position}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <aside className="props" aria-label="Properties">
        {pl && template ? (
          <>
            <Section title="Framing">
              <Field label="Pose" tip="Which animation frame the portrait is taken from">
                <Select value={pl.portrait.anim} onChange={(v) => set((x) => void ((x.anim = v), (x.frame = 0)))} options={Object.keys(template.animations).map((a) => ({ value: a, label: a.replace('_', ' ') }))} />
              </Field>
              <Field label="Frame">
                <NumberInput value={pl.portrait.frame + 1} min={1} max={template.animations[pl.portrait.anim]?.frames.length ?? 1} onChange={(v) => set((x) => void (x.frame = v - 1))} />
              </Field>
              <Field label="Zoom">
                <Segmented
                  value={String(pl.portrait.zoom)}
                  onChange={(v) => set((x) => void (x.zoom = Number(v)))}
                  options={['1', '2', '3', '4'].map((z) => ({ value: z, label: `${z}x` }))}
                />
              </Field>
              <Field label="Offset x / y">
                <NumberInput value={pl.portrait.offset.x} min={-32} max={32} onChange={(v) => set((x) => void (x.offset.x = v), 'po-x')} />
                <NumberInput value={pl.portrait.offset.y} min={-32} max={32} onChange={(v) => set((x) => void (x.offset.y = v), 'po-y')} />
              </Field>
            </Section>
            <Section title="Background">
              <Field label="Style">
                <Segmented
                  value={pl.portrait.background}
                  onChange={(v) => set((x) => void (x.background = v))}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'team', label: 'Team' },
                    { value: 'stripes', label: 'Stripes' },
                    { value: 'color', label: 'Colour' },
                  ]}
                />
              </Field>
              {pl.portrait.background === 'color' && (
                <Field label="Colour">
                  <ColorInput value={pl.portrait.bgColor} onChange={(v) => set((x) => void (x.bgColor = v), 'po-bg')} />
                </Field>
              )}
              <p className="hint">The game's roster cards draw their own background, so exported portraits leave it out.</p>
            </Section>
            <Section title="Whole group">
              <Button
                onClick={async () => {
                  const label = roster ? roster.name : 'every player';
                  if (!(await confirmDialog(`Use ${pl.lastName}'s framing for ${label}?`, 'Pose, frame, zoom, offset and background are copied to each of these players, so the portraits look consistent.', 'Apply'))) return;
                  store.update((d) => {
                    const src = d.players.find((x) => x.id === pl.id)!.portrait;
                    for (const y of players) {
                      const x = d.players.find((z) => z.id === y.id);
                      if (x) x.portrait = structuredClone(src);
                    }
                  });
                  store.notify(`Framing applied to ${players.length} players`, 'good');
                }}
              >
                Apply this framing to all shown
              </Button>
              <Button kind="quiet" onClick={() => store.setUi({ page: 'export' })}>
                Export portraits
              </Button>
            </Section>
          </>
        ) : (
          <div className="empty">Pick a team with players.</div>
        )}
      </aside>
    </div>
  );
}
