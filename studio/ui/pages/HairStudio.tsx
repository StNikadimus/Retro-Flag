import { useMemo, useState } from 'react';
import { addImage, blank, pixels, readPng, uid } from '../../core/images';
import { POINTS } from '../../core/points';
import { playerUniform, renderFrame } from '../../core/render';
import { store } from '../../core/store';
import type { Accessory, Hairstyle, Player, View } from '../../core/types';
import { fullName, useCurrent } from '../common';
import { KeyPalette } from '../FrameEditor';
import { Button, confirmDialog, Field, FilePick, IconButton, ItemList, NumberInput, Section, Segmented, Select, TextInput, Toggle } from '../kit';
import { PixelCanvas, usePlayback } from '../PixelCanvas';

type Kind = 'hair' | 'acc';
const VIEWS: { value: View; label: string }[] = [
  { value: 'side', label: 'Side' },
  { value: 'front', label: 'Front' },
  { value: 'back', label: 'Back' },
];

export function HairStudio() {
  const { p, ui, template } = useCurrent();
  const [kind, setKind] = useState<Kind>('hair');
  const [view, setView] = useState<View>('side');
  const [anim, setAnim] = useState('run');
  const [size, setSize] = useState({ w: 10, h: 8 });
  const hair = p.hairstyles.find((x) => x.id === ui.hairId) ?? p.hairstyles[0] ?? null;
  const acc = p.accessories.find((x) => x.id === ui.accessoryId) ?? p.accessories[0] ?? null;
  const item: Hairstyle | Accessory | null = kind === 'hair' ? hair : acc;
  const model = p.players.find((x) => x.id === ui.previewPlayerId) ?? p.players[0] ?? null;

  const setItem = (fn: (x: Hairstyle & Accessory) => void, merge?: string) =>
    item &&
    store.update((d) => {
      const list = kind === 'hair' ? d.hairstyles : d.accessories;
      fn(list.find((x) => x.id === item.id) as Hairstyle & Accessory);
    }, merge);

  // The model wearing the selected item (without changing the real player).
  const trial: Player | null = useMemo(() => {
    if (!model || !item) return model;
    const t = structuredClone(model);
    if (kind === 'hair') t.appearance.hairstyleId = item.id;
    else if (!t.appearance.accessoryIds.includes(item.id)) t.appearance.accessoryIds = [...t.appearance.accessoryIds, item.id];
    return t;
  }, [model, item, kind]);
  const uniform = playerUniform(p, model);
  const frames = template?.animations[anim]?.frames.length ?? 1;
  const fi = usePlayback(frames, 8, true);
  const preview = template && trial ? renderFrame(p, { template, anim, frame: fi, player: trial, uniform }) : null;

  const img = item ? pixels(p, item.images[view]) : null;
  const users = item
    ? p.players.filter((x) => (kind === 'hair' ? x.appearance.hairstyleId === item.id : x.appearance.accessoryIds.includes(item.id)))
    : [];

  const commit = (im: ImageData) =>
    item &&
    store.update((d) => {
      const list = kind === 'hair' ? d.hairstyles : d.accessories;
      const x = list.find((y) => y.id === item.id)!;
      x.images[view] = addImage(d, im);
    });

  const importView = async (f: File) => {
    const im = await readPng(f);
    commit(im);
    store.notify(`Imported ${f.name} as the ${view} image`, 'good');
  };

  const remove = async (id: string) => {
    const list = kind === 'hair' ? p.hairstyles : p.accessories;
    const x = list.find((y) => y.id === id)!;
    const n = p.players.filter((pl) => (kind === 'hair' ? pl.appearance.hairstyleId === id : pl.appearance.accessoryIds.includes(id))).length;
    if (!(await confirmDialog(`Delete "${x.name}"?`, n ? `${n} players wear it; they lose it. You can undo this.` : 'You can undo this.', 'Delete', true))) return;
    store.update((d) => {
      if (kind === 'hair') {
        d.hairstyles = d.hairstyles.filter((y) => y.id !== id);
        for (const pl of d.players) if (pl.appearance.hairstyleId === id) pl.appearance.hairstyleId = null;
      } else {
        d.accessories = d.accessories.filter((y) => y.id !== id);
        for (const pl of d.players) pl.appearance.accessoryIds = pl.appearance.accessoryIds.filter((y) => y !== id);
      }
    });
  };

  const add = () => {
    const id = uid(kind === 'hair' ? 'hair_' : 'acc_');
    store.update((d) => {
      const image = addImage(d, blank(size.w, size.h));
      if (kind === 'hair') d.hairstyles.push({ id, name: `Hairstyle ${d.hairstyles.length + 1}`, placeholder: false, images: { side: image }, offset: { x: 0, y: -2 }, replacesBaseHair: true });
      else d.accessories.push({ id, name: `Accessory ${d.accessories.length + 1}`, kind: 'custom', placeholder: false, images: { side: image }, anchor: 'head', offset: { x: 0, y: 0 }, behind: false });
    });
    store.setUi(kind === 'hair' ? { hairId: id } : { accessoryId: id });
  };

  const duplicate = (id: string) => {
    const nid = uid(kind === 'hair' ? 'hair_' : 'acc_');
    store.update((d) => {
      const list = (kind === 'hair' ? d.hairstyles : d.accessories) as (Hairstyle | Accessory)[];
      const src = list.find((x) => x.id === id)!;
      list.push({ ...structuredClone(src), id: nid, name: `${src.name} copy` } as never);
    });
    store.setUi(kind === 'hair' ? { hairId: nid } : { accessoryId: nid });
  };

  return (
    <div className="page">
      <div className="page-main">
        <div className="editor-bar">
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: 'hair', label: 'Hairstyles' },
              { value: 'acc', label: 'Accessories' },
            ]}
          />
          <Segmented value={view} onChange={setView} options={VIEWS} />
          <span className="grow" />
          <span className="editor-note">Preview animation</span>
          <Select value={anim} onChange={setAnim} options={Object.keys(template?.animations ?? {}).map((a) => ({ value: a, label: a.replace('_', ' ') }))} />
        </div>
        <div className="split-stage">
          <div className="stage-col">
            <div className="stage-label">{item ? `${item.name}, ${view} image` : 'Nothing selected'}</div>
            {item && img ? (
              <PixelCanvas
                image={img}
                w={img.width}
                h={img.height}
                zoom={20}
                grid
                backdrop="checker"
                edit={{ layer: img, compose: (l) => l, tool: ui.tool, color: ui.color, onCommit: commit, onPick: (hex) => store.setUi({ color: hex, tool: 'pencil' }) }}
              />
            ) : item ? (
              <div className="stage-empty">
                No {view} image. The side image is used for this view.
                <div className="btn-row center">
                  <Button icon="plus" onClick={() => commit(blank(pixels(p, item.images.side)?.width ?? size.w, pixels(p, item.images.side)?.height ?? size.h))}>
                    Draw a {view} image
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="tb-group">
              {(['pencil', 'eraser', 'picker', 'fill'] as const).map((t) => (
                <IconButton key={t} icon={t} tip={t[0].toUpperCase() + t.slice(1)} active={ui.tool === t} onClick={() => store.setUi({ tool: t })} />
              ))}
            </div>
            <KeyPalette />
          </div>
          <div className="stage-col">
            <div className="stage-label">{model ? `On ${fullName(model)}` : 'Add a player to preview'}</div>
            {preview && template && (
              <PixelCanvas
                image={preview}
                w={preview.width}
                h={preview.height}
                zoom={10}
                backdrop={ui.backdrop}
                overlays={{ points: (() => {
                  const fr = template.animations[anim]?.frames[fi % frames];
                  const key = kind === 'hair' ? 'head' : (item as Accessory | null)?.anchor ?? 'head';
                  return fr?.points[key] ? { [key]: fr.points[key] } : {};
                })() }}
              />
            )}
          </div>
        </div>
      </div>

      <aside className="props" aria-label="Properties">
        <Section title={kind === 'hair' ? 'Hairstyles' : 'Accessories'}>
          <ItemList
            items={(kind === 'hair' ? p.hairstyles : p.accessories) as (Hairstyle | Accessory)[]}
            selected={item?.id ?? null}
            onSelect={(id) => store.setUi(kind === 'hair' ? { hairId: id } : { accessoryId: id })}
            render={(x) => (
              <>
                <span className="row-main">{x.name}</span>
                {x.placeholder && <span className="tag">Placeholder</span>}
                {'kind' in x && <span className="row-meta">{x.kind}</span>}
              </>
            )}
            onAdd={add}
            onDuplicate={duplicate}
            onDelete={(id) => void remove(id)}
          />
          <Field label="New image size" tip="Size of the blank image a new item starts with">
            <NumberInput value={size.w} min={1} max={32} onChange={(v) => setSize({ ...size, w: v })} />
            <NumberInput value={size.h} min={1} max={32} onChange={(v) => setSize({ ...size, h: v })} />
          </Field>
        </Section>
        {item && (
          <Section title="Settings">
            <Field label="Name">
              <TextInput value={item.name} onChange={(v) => setItem((x) => void (x.name = v), `item-name-${item.id}`)} />
            </Field>
            {kind === 'acc' && (
              <>
                <Field label="Type">
                  <Select
                    value={(item as Accessory).kind}
                    onChange={(v) => setItem((x) => void (x.kind = v))}
                    options={['gloves', 'headband', 'wristband', 'socks', 'shoes', 'custom'].map((k) => ({ value: k as Accessory['kind'], label: k }))}
                  />
                </Field>
                <Field label="Attach to" tip="Frame point the image is centred on">
                  <Select value={(item as Accessory).anchor} onChange={(v) => setItem((x) => void (x.anchor = v))} options={POINTS.map((q) => ({ value: q.key, label: q.label }))} />
                </Field>
                <Field label="Behind body">
                  <Toggle value={(item as Accessory).behind} onChange={(v) => setItem((x) => void (x.behind = v))} />
                </Field>
              </>
            )}
            {kind === 'hair' && (
              <Field label="Hide base hair" tip="Hide the hair drawn into the body template while this style is worn">
                <Toggle value={(item as Hairstyle).replacesBaseHair} onChange={(v) => setItem((x) => void (x.replacesBaseHair = v))} />
              </Field>
            )}
            <Field label="Offset x / y" tip={kind === 'hair' ? 'Position relative to the head point' : 'Position relative to the attach point'}>
              <NumberInput value={item.offset.x} min={-16} max={16} onChange={(v) => setItem((x) => void (x.offset.x = v), 'off-x')} />
              <NumberInput value={item.offset.y} min={-16} max={16} onChange={(v) => setItem((x) => void (x.offset.y = v), 'off-y')} />
            </Field>
            <Field label="Stand-in art">
              <Toggle value={item.placeholder} onChange={(v) => setItem((x) => void (x.placeholder = v))} label={item.placeholder ? 'Placeholder' : 'Final'} />
            </Field>
            <div className="btn-row">
              <FilePick accept="image/png" onFiles={(f) => void importView(f[0])} tip={`Import a PNG as the ${view} image`}>
                Import {view} PNG
              </FilePick>
              {view !== 'side' && item.images[view] && (
                <Button kind="quiet" icon="trash" onClick={() => setItem((x) => void delete x.images[view])}>
                  Use side image
                </Button>
              )}
            </div>
            <p className="hint">Paint with the {kind === 'hair' ? 'hair' : 'accessory'} key colours so each player's colour is applied.</p>
          </Section>
        )}
        {item && (
          <Section title={`Worn by ${users.length}`}>
            {users.length ? (
              <ul className="plain-list">
                {users.map((u) => (
                  <li key={u.id}>
                    #{u.number} {fullName(u)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Nobody yet. Assign it in Player Manager, or to many players at once with batch edit.</p>
            )}
            <Field label="Preview on">
              <Select value={model?.id ?? ''} onChange={(v) => store.setUi({ previewPlayerId: v })} options={p.players.map((x) => ({ value: x.id, label: `#${x.number} ${fullName(x)}` }))} />
            </Field>
          </Section>
        )}
      </aside>
    </div>
  );
}
