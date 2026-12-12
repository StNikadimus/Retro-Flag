import { PLAYER_ANIMS } from '../../src/game/render/assetManifest';
import { GAME_FRAME_H, GAME_FRAME_W } from './exporter';
import { pixels } from './images';
import { resolveFrames } from './render';
import type { Page } from './store';
import type { Project } from './types';
import { ATTRIBUTES, VIRTUAL_LAYERS } from './types';

export interface Issue {
  level: 'error' | 'warning';
  where: string;
  text: string;
  page: Page;
}

/** Checks the project for things that would export badly or look wrong in the game. */
export function validate(p: Project): Issue[] {
  const out: Issue[] = [];
  for (const t of p.templates) {
    if (t.placeholder) out.push({ level: 'warning', where: t.name, text: 'Uses generated placeholder art', page: 'character' });
    for (const def of PLAYER_ANIMS) {
      const a = t.animations[def.name];
      const where = `${t.name} / ${def.name}`;
      if (!a) {
        out.push({ level: 'error', where, text: 'Animation is missing', page: 'animation' });
        continue;
      }
      if (a.frameW !== GAME_FRAME_W(def.name) || a.frameH !== GAME_FRAME_H)
        out.push({ level: 'error', where, text: `Frames are ${a.frameW} x ${a.frameH}; the game needs ${GAME_FRAME_W(def.name)} x ${GAME_FRAME_H}`, page: 'animation' });
      const { frames } = resolveFrames(t, a);
      if (!frames.length) out.push({ level: 'error', where, text: 'Has no frames', page: 'animation' });
      frames.forEach((f, i) => {
        const imgs = Object.entries(f.layers).filter(([k]) => !VIRTUAL_LAYERS.includes(k as never));
        if (!imgs.length) out.push({ level: 'warning', where: `${where} frame ${i + 1}`, text: 'Frame is empty', page: 'animation' });
        for (const [k, id] of imgs) {
          const img = pixels(p, id);
          if (!img) out.push({ level: 'error', where: `${where} frame ${i + 1}`, text: `Layer "${k}" image is missing`, page: 'animation' });
          else if (img.width !== a.frameW || img.height !== a.frameH)
            out.push({ level: 'error', where: `${where} frame ${i + 1}`, text: `Layer "${k}" is ${img.width} x ${img.height}, frame is ${a.frameW} x ${a.frameH}`, page: 'animation' });
        }
        if (!f.points.ground) out.push({ level: 'warning', where: `${where} frame ${i + 1}`, text: 'No ground contact point', page: 'hitbox' });
        if (!f.points.head && def.name !== 'dive') out.push({ level: 'warning', where: `${where} frame ${i + 1}`, text: 'No head point: hairstyles will not show', page: 'hitbox' });
      });
    }
  }
  for (const pl of p.players.filter((x) => !x.unfinished)) {
    const where = `${pl.firstName} ${pl.lastName} (#${pl.number})`;
    if (!p.templates.some((t) => t.id === pl.templateId)) out.push({ level: 'error', where, text: 'Body template no longer exists', page: 'players' });
    if (pl.appearance.hairstyleId && !p.hairstyles.some((h) => h.id === pl.appearance.hairstyleId))
      out.push({ level: 'warning', where, text: 'Hairstyle no longer exists', page: 'players' });
    for (const [k, label] of ATTRIBUTES) {
      const a = pl.attrs[k];
      if (a.cur > a.max) out.push({ level: 'warning', where, text: `${label} is above its maximum (${a.cur} / ${a.max})`, page: 'players' });
      if (a.max > p.settings.ratingMax) out.push({ level: 'warning', where, text: `${label} maximum is above the rating scale`, page: 'players' });
    }
    const t = p.templates.find((x) => x.id === pl.templateId);
    if (t)
      for (const [anim, ov] of Object.entries(pl.overrides)) {
        const base = t.animations[anim];
        if (base && resolveFrames(t, ov, pl).frames.length !== resolveFrames(t, base).frames.length)
          out.push({ level: 'warning', where, text: `Custom "${anim}" has a different frame count than the shared one`, page: 'animation' });
      }
  }
  for (const team of p.teams.filter((x) => !x.unfinished))
    if (!team.uniformIds.length) out.push({ level: 'warning', where: team.name, text: 'No uniform assigned', page: 'teams' });
  for (const r of p.rosters.filter((x) => x.side)) {
    const where = r.name;
    const starters = r.slots.filter((s) => s.starter);
    if (starters.length !== 5) out.push({ level: 'warning', where, text: `${starters.length} starters; the game plays 5 v 5`, page: 'teams' });
    const nums = new Map<number, number>();
    for (const s of r.slots) {
      const pl = p.players.find((x) => x.id === s.playerId);
      if (!pl) out.push({ level: 'error', where, text: 'Roster lists a deleted player', page: 'teams' });
      else nums.set(pl.number, (nums.get(pl.number) ?? 0) + 1);
    }
    for (const [n, c] of nums) if (c > 1) out.push({ level: 'error', where, text: `Number ${n} is used by ${c} players (portraits would overwrite each other)`, page: 'teams' });
    if (!p.teams.some((t) => t.id === r.teamId)) out.push({ level: 'warning', where, text: 'No team identity chosen, so it exports without kits or a name', page: 'teams' });
    if (p.rosters.filter((x) => x.side === r.side).length > 1) out.push({ level: 'warning', where, text: `Another roster also exports to the ${r.side} side`, page: 'teams' });
  }
  return out;
}
