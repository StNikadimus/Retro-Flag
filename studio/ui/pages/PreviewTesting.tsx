import { useState } from 'react';
import { flip, kitTeamOf, renderFlag, renderFrame, resolveAnim, resolveFrames, rosterKit } from '../../core/render';
import { rosterPlayers, rosterTeam } from '../../core/roster';
import { store, type Backdrop } from '../../core/store';
import type { Player } from '../../core/types';
import { validate } from '../../core/validate';
import { fullName, useCurrent } from '../common';
import { Field, Section, Segmented, Select, Toggle } from '../kit';
import { PixelCanvas, usePlayback } from '../PixelCanvas';
import { Icon } from '../icons';

function PlayerTile({ pl, anim, tick, zoom, mirror, overlays, backdrop, rosterTeamId }: { pl: Player; anim: string; tick: number; zoom: number; mirror: boolean; overlays: boolean; backdrop: Backdrop; rosterTeamId?: string | null }) {
  const { p } = useCurrent();
  const template = p.templates.find((t) => t.id === pl.templateId);
  const rt = rosterTeamId ? (p.teams.find((t) => t.id === rosterTeamId) ?? null) : null;
  const team = rt ?? kitTeamOf(p, pl);
  const uniform = rosterKit(p, pl, rt);
  if (!template) return <div className="tile missing">No body template</div>;
  const a = resolveAnim(template, anim, pl);
  if (!a) return <div className="tile missing">No {anim}</div>;
  const { frames } = resolveFrames(template, a, pl);
  const i = frames.length ? tick % frames.length : 0;
  let img = renderFrame(p, { template, anim, frame: i, player: pl, uniform });
  if (img && mirror) img = flip(img);
  const fr = frames[i];
  const fixX = (x: number) => (mirror ? a.frameW - 1 - x : x);
  const pts = overlays && fr ? Object.fromEntries(Object.entries(fr.points).map(([k, v]) => [k, { x: fixX(v.x), y: v.y }])) : undefined;
  const box = overlays && fr?.box ? { ...fr.box, x: mirror ? a.frameW - fr.box.x - fr.box.w : fr.box.x } : null;
  const flags = fr?.points.flagL && fr.points.flagR ? { left: { x: fixX(fr.points.flagL.x), y: fr.points.flagL.y }, right: { x: fixX(fr.points.flagR.x), y: fr.points.flagR.y }, img: renderFlag(uniform, 'left') } : null;
  return (
    <figure className="tile">
      <PixelCanvas image={img} w={a.frameW} h={a.frameH} zoom={zoom} backdrop={backdrop} teamColor={team?.colors.primary} overlays={{ points: pts, box, flags }} />
      <figcaption>
        #{pl.number} {fullName(pl)}
        {pl.overrides[anim] && <span className="tag muted">custom</span>}
      </figcaption>
    </figure>
  );
}

export function PreviewTesting() {
  const { p, ui } = useCurrent();
  const [rosterId, setRosterId] = useState<string>(p.rosters[0]?.id ?? '');
  const roster = p.rosters.find((r) => r.id === rosterId) ?? null;
  const [mode, setMode] = useState<'roster' | 'compare' | 'issues'>('roster');
  const [anim, setAnim] = useState('run');
  const [mirror, setMirror] = useState(false);
  const [overlays, setOverlays] = useState(false);
  const [zoom, setZoom] = useState(5);
  const [a, setA] = useState<string>(p.players[0]?.id ?? '');
  const [b, setB] = useState<string>(p.players[1]?.id ?? '');
  const fps = p.templates[0]?.animations[anim]?.fps ?? 8;
  const tick = usePlayback(840, fps, ui.playing || true);
  const issues = validate(p);
  const players = mode !== 'roster' ? [] : roster ? rosterPlayers(p, roster) : p.players.filter((x) => !x.unfinished);
  const anims = Object.keys(p.templates[0]?.animations ?? {});
  const pa = p.players.find((x) => x.id === a);
  const pb = p.players.find((x) => x.id === b);

  return (
    <div className="page">
      <div className="page-main">
        <div className="toolbar-row">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'roster', label: 'Group' },
              { value: 'compare', label: 'Compare two' },
              { value: 'issues', label: `Checks (${issues.length})` },
            ]}
          />
          {mode !== 'issues' && (
            <>
              <Select value={anim} onChange={setAnim} options={anims.map((x) => ({ value: x, label: x.replace('_', ' ') }))} />
              <Toggle value={mirror} onChange={setMirror} label="Facing left" />
              <Toggle value={overlays} onChange={setOverlays} label="Hitboxes" />
            </>
          )}
        </div>
        {mode === 'roster' && (
          <div className={`tiles ${ui.backdrop === 'turf' ? 'on-turf' : ''}`}>
            {players.map((pl) => (
              <PlayerTile key={pl.id} pl={pl} anim={anim} tick={tick} zoom={zoom} mirror={mirror} overlays={overlays} backdrop={ui.backdrop} rosterTeamId={roster ? (rosterTeam(p, roster)?.id ?? null) : null} />
            ))}
            {!players.length && <div className="empty">No players here yet.</div>}
          </div>
        )}
        {mode === 'compare' && (
          <div className="tiles compare">
            {pa && <PlayerTile pl={pa} anim={anim} tick={tick} zoom={zoom * 2} mirror={mirror} overlays={overlays} backdrop={ui.backdrop} />}
            {pb && <PlayerTile pl={pb} anim={anim} tick={tick} zoom={zoom * 2} mirror={mirror} overlays={overlays} backdrop={ui.backdrop} />}
          </div>
        )}
        {mode === 'issues' &&
          (issues.length ? (
            <ul className="issues">
              {issues.map((it, i) => (
                <li key={i} className="issue">
                  <span className={`lvl-${it.level}`}>
                    <Icon name={it.level === 'error' ? 'warn' : 'warn'} />
                  </span>
                  <span className="issue-where">{it.where}</span>
                  <span>{it.text}</span>
                  <button type="button" className="btn quiet" onClick={() => store.setUi({ page: it.page })}>
                    <span>Open</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty">
              <div className="empty-title">No problems found</div>
              Every animation, player and team is ready to export.
            </div>
          ))}
      </div>
      <aside className="props" aria-label="Properties">
        <Section title="View">
          {mode === 'roster' && (
            <Field label="Show" tip="A roster is drawn in its team's kit; all players are drawn in their own look">
              <Select value={rosterId} onChange={setRosterId} options={[{ value: '', label: 'All players' }, ...p.rosters.map((r) => ({ value: r.id, label: r.name }))]} />
            </Field>
          )}
          {mode === 'compare' && (
            <>
              <Field label="Left">
                <Select value={a} onChange={setA} options={p.players.map((x) => ({ value: x.id, label: `#${x.number} ${fullName(x)}` }))} />
              </Field>
              <Field label="Right">
                <Select value={b} onChange={setB} options={p.players.map((x) => ({ value: x.id, label: `#${x.number} ${fullName(x)}` }))} />
              </Field>
            </>
          )}
          <Field label="Zoom">
            <Segmented value={String(zoom)} onChange={(v) => setZoom(Number(v))} options={['3', '4', '5', '7'].map((z) => ({ value: z, label: `${z}x` }))} />
          </Field>
          <Field label="Background">
            <Segmented
              value={ui.backdrop}
              onChange={(v) => store.setUi({ backdrop: v })}
              options={[
                { value: 'turf', label: 'Turf' },
                { value: 'checker', label: 'Clear' },
                { value: 'dark', label: 'Dark' },
                { value: 'team', label: 'Team' },
              ]}
            />
          </Field>
          <p className="hint">In the game, sprites are drawn at 1.75x on the turf. Use Turf at 3x or 4x to judge readability at game size.</p>
        </Section>
        <Section title="Checks">
          <p className="hint">
            {issues.filter((i) => i.level === 'error').length} errors and {issues.filter((i) => i.level === 'warning').length} warnings. Errors block a clean export; warnings are worth a look.
          </p>
        </Section>
      </aside>
    </div>
  );
}
