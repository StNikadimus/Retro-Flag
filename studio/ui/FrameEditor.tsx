import { useMemo } from 'react';
import { DEFAULT_KEY_COLORS, SLOT_LABELS } from '../core/defaults';
import { addImage, blank, pixels } from '../core/images';
import { renderFlag, renderFrameData, resolveFrames } from '../core/render';
import { store, type Backdrop, type Tool } from '../core/store';
import type { Animation, Frame, Player, Project, Pt, Rect, SlotKey, Template, Uniform } from '../core/types';
import { VIRTUAL_LAYERS } from '../core/types';
import { useCurrent } from './common';
import { IconButton, Segmented } from './kit';
import { PixelCanvas } from './PixelCanvas';

export interface AnimTarget {
  anim: Animation | null;
  owner: 'template' | 'override';
  frames: Frame[];
  flipX: boolean;
  /** Why editing is not possible here, if it is not. */
  readOnly: string | null;
}

/** The animation the editors change: the preview player's custom copy, or the shared template animation. */
export function animTarget(template: Template | null, animName: string, player: Player | null, editOverride: boolean): AnimTarget {
  if (!template) return { anim: null, owner: 'template', frames: [], flipX: false, readOnly: 'No body template' };
  const ov = editOverride && player ? player.overrides[animName] : undefined;
  const anim = ov ?? template.animations[animName] ?? null;
  if (!anim) return { anim: null, owner: 'template', frames: [], flipX: false, readOnly: 'This animation does not exist yet' };
  const r = resolveFrames(template, anim, player);
  const readOnly = anim.variantOf ? `This animation is generated from "${anim.variantOf.anim}"${anim.variantOf.flipX ? ' (mirrored)' : ''}. Edit that one instead.` : null;
  return { anim, owner: ov ? 'override' : 'template', frames: r.frames, flipX: r.flipX, readOnly };
}

/** Applies `fn` to the targeted animation inside a draft project. */
export function mutateTarget(d: Project, templateId: string, animName: string, playerId: string | null, owner: 'template' | 'override', fn: (a: Animation) => void): void {
  if (owner === 'override' && playerId) {
    const pl = d.players.find((x) => x.id === playerId);
    const a = pl?.overrides[animName];
    if (a) fn(a);
    return;
  }
  const t = d.templates.find((x) => x.id === templateId);
  const a = t?.animations[animName];
  if (a) fn(a);
}

const TOOLS: { tool: Tool; icon: string; tip: string; key: string }[] = [
  { tool: 'pencil', icon: 'pencil', tip: 'Pencil', key: 'B' },
  { tool: 'eraser', icon: 'eraser', tip: 'Eraser', key: 'E' },
  { tool: 'picker', icon: 'picker', tip: 'Colour picker', key: 'I' },
  { tool: 'fill', icon: 'fill', tip: 'Fill', key: 'F' },
  { tool: 'select', icon: 'select', tip: 'Select (Delete, arrows, Ctrl+C / V)', key: 'M' },
];

const BACKDROPS: { value: Backdrop; label: string; tip: string }[] = [
  { value: 'checker', label: 'Clear', tip: 'Transparency checkerboard' },
  { value: 'turf', label: 'Turf', tip: 'Game field green' },
  { value: 'dark', label: 'Dark', tip: 'Dark background' },
  { value: 'light', label: 'Light', tip: 'Light background' },
  { value: 'team', label: 'Team', tip: 'Team colour' },
];

/** Key colour swatches: click to paint with that slot's colour. */
export function KeyPalette() {
  const { p, ui } = useCurrent();
  const keys = p.settings.keyColors ?? DEFAULT_KEY_COLORS;
  return (
    <div className="keypal" aria-label="Key colours">
      {(Object.keys(keys) as SlotKey[]).map((k) =>
        (['base', 'shade'] as const).map((v) => (
          <button
            key={k + v}
            type="button"
            className={`kp ${ui.color.toLowerCase() === keys[k][v].toLowerCase() ? 'on' : ''}`}
            style={{ background: keys[k][v] }}
            onClick={() => store.setUi({ color: keys[k][v], tool: ui.tool === 'eraser' || ui.tool === 'picker' ? 'pencil' : ui.tool })}
            data-tip={`${SLOT_LABELS[k]}${v === 'shade' ? ' shade' : ''} ${keys[k][v]}`}
            aria-label={`${SLOT_LABELS[k]} ${v}`}
          />
        )),
      )}
    </div>
  );
}

interface Props {
  mode: 'paint' | 'points' | 'box' | 'view';
  /** Override the colours (uniform preview etc). */
  uniform?: Uniform | null;
  showFlags?: boolean;
  showPoints?: boolean;
  frameIndex?: number;
  /** Render with this player instead of the preview player (view mode only). */
  player?: Player | null;
}

export function FrameEditor({ mode, uniform: uniformProp, showFlags, showPoints, frameIndex, player: playerProp }: Props) {
  const { p, ui, template, previewPlayer, previewUniform, previewTeam } = useCurrent();
  const viewPlayer = playerProp !== undefined ? playerProp : previewPlayer;
  const target = animTarget(template, ui.anim, previewPlayer, ui.editOverride);
  const uniform = uniformProp !== undefined ? uniformProp : previewUniform;
  const count = target.frames.length;
  const fi = count ? ((frameIndex ?? ui.frame) % count + count) % count : 0;
  const frame = target.frames[fi] ?? null;
  const W = target.anim?.frameW ?? 24;
  const H = target.anim?.frameH ?? 32;
  const raw = ui.showKeyColors || !viewPlayer;

  const opts = useMemo(
    () => ({ template: template!, anim: ui.anim, frame: fi, player: viewPlayer, uniform, raw, hidden: template?.hiddenLayers }),
    [template, ui.anim, fi, viewPlayer, uniform, raw],
  );
  const image = useMemo(() => (frame && template ? renderFrameData(p, opts, frame, W, H, target.flipX) : null), [p, opts, frame, W, H, template, target.flipX]);
  const onion = useMemo(() => {
    if (!ui.onion || count < 2 || !template) return null;
    const prev = target.frames[(fi - 1 + count) % count];
    return renderFrameData(p, opts, prev, W, H, target.flipX);
  }, [ui.onion, count, fi, p, opts, W, H, template, target.flipX, target.frames]);

  const editable = mode === 'paint' && frame && !target.readOnly && !VIRTUAL_LAYERS.includes(ui.layer) && !target.flipX;
  const layerImg = editable ? (pixels(p, frame!.layers[ui.layer]) ?? blank(W, H)) : null;

  const commit = (img: ImageData) => {
    if (!template) return;
    store.update((d) => {
      const id = addImage(d, img);
      mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, (a) => {
        const f = a.frames[fi];
        if (f) f.layers[ui.layer] = id;
      });
    });
  };

  const compose = (layer: ImageData) => {
    const tmp: Project = { ...p, images: { ...p.images } };
    const id = addImage(tmp, layer);
    const f: Frame = { ...frame!, layers: { ...frame!.layers, [ui.layer]: id } };
    return renderFrameData(tmp, opts, f, W, H, false);
  };

  const setPoint = (key: string, pt: Pt) =>
    template &&
    store.update(
      (d) => mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, (a) => void (a.frames[fi].points[key] = pt)),
      `pt-${ui.anim}-${fi}-${key}`,
    );
  const setBox = (r: Rect) =>
    template && store.update((d) => mutateTarget(d, template.id, ui.anim, previewPlayer?.id ?? null, target.owner, (a) => void (a.frames[fi].box = r)));

  const flags =
    showFlags && frame?.points.flagL && frame.points.flagR
      ? { left: frame.points.flagL, right: frame.points.flagR, img: renderFlag(uniform ?? null, 'left') }
      : null;

  return (
    <div className="editor">
      <div className="editor-bar">
        {mode === 'paint' && (
          <div className="tb-group" role="toolbar" aria-label="Drawing tools">
            {TOOLS.map((t) => (
              <IconButton key={t.tool} icon={t.icon} tip={t.tip} shortcut={t.key} active={ui.tool === t.tool} onClick={() => store.setUi({ tool: t.tool })} disabled={!editable} />
            ))}
            <label className="cur-color" data-tip="Current colour" style={{ background: ui.color }}>
              <input type="color" value={ui.color} onChange={(e) => store.setUi({ color: e.target.value })} />
            </label>
          </div>
        )}
        <div className="tb-group">
          <IconButton icon="zoomOut" tip="Zoom out" shortcut="−" onClick={() => store.setUi({ zoom: Math.max(2, ui.zoom - 2) })} />
          <span className="zoom-val">{ui.zoom}x</span>
          <IconButton icon="zoomIn" tip="Zoom in" shortcut="+" onClick={() => store.setUi({ zoom: Math.min(32, ui.zoom + 2) })} />
          <IconButton icon="grid" tip="Pixel grid" shortcut="G" active={ui.grid} onClick={() => store.setUi({ grid: !ui.grid })} />
          <IconButton icon="onion" tip="Onion skin (previous frame)" shortcut="O" active={ui.onion} onClick={() => store.setUi({ onion: !ui.onion })} />
        </div>
        <Segmented value={ui.backdrop} onChange={(v) => store.setUi({ backdrop: v })} options={BACKDROPS} />
        {viewPlayer && (
          <Segmented
            value={ui.showKeyColors ? 'key' : 'player'}
            onChange={(v) => store.setUi({ showKeyColors: v === 'key' })}
            options={[
              { value: 'player', label: 'Player colours', tip: 'Recoloured with the preview player and uniform' },
              { value: 'key', label: 'Key colours', tip: 'The artwork as drawn' },
            ]}
          />
        )}
      </div>
      <div className="editor-stage">
        {frame ? (
          <PixelCanvas
            image={image}
            w={W}
            h={H}
            zoom={ui.zoom}
            grid={ui.grid}
            backdrop={ui.backdrop}
            teamColor={previewTeam?.colors.primary}
            onion={onion}
            overlays={{
              points: showPoints || mode === 'points' ? frame.points : undefined,
              box: showPoints || mode === 'points' || mode === 'box' ? frame.box : undefined,
              selectedPoint: ui.point,
              flags,
            }}
            edit={
              editable
                ? { layer: layerImg!, compose, tool: ui.tool, color: ui.color, onCommit: commit, onPick: (hex) => store.setUi({ color: hex, tool: 'pencil' }) }
                : null
            }
            pointMode={mode === 'points' ? 'point' : mode === 'box' ? 'box' : null}
            onPointChange={setPoint}
            onBoxChange={setBox}
            onSelectPoint={(k) => store.setUi({ point: k })}
          />
        ) : (
          <div className="stage-empty">{target.readOnly ?? 'This animation has no frames yet. Add one in the timeline.'}</div>
        )}
      </div>
      {mode === 'paint' && (
        <div className="editor-foot">
          <KeyPalette />
          <span className="editor-note">
            {target.readOnly
              ? target.readOnly
              : VIRTUAL_LAYERS.includes(ui.layer)
                ? 'This layer is generated. Pick an image layer to draw.'
                : `Drawing on ${ui.layer}, ${target.owner === 'override' ? `custom copy for ${previewPlayer?.lastName}` : 'shared animation'}`}
          </span>
        </div>
      )}
    </div>
  );
}
