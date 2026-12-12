import { ATTR_KEYS, CAREER_CONFIG } from '../../src/game/career/config';
import { overallFrom } from '../../src/game/career/pool';
import { PLAYER_ANIMS, PLAYER_FRAME, PORTRAIT_SIZE, playerAssetPath, portraitAssetPath } from '../../src/game/render/assetManifest';
import { joinStrip, pixels, pngBase64 } from './images';
import { clampProportions, kitTeamOf, renderFlag, renderFrame, renderFrameData, renderPortrait, resolveAnim, resolveFrames, rosterKit, teamUniform, transformPoint } from './render';
import { rosterPlayers, rosterTeam } from './roster';
import type { Player, Project, Roster, Team, Uniform } from './types';

/**
 * Builds the files a roster export writes. A roster is the players for one game
 * side; its team gives the name, kits and stadium. Players and teams themselves
 * are independent records. Paths follow the game's
 * asset manifest exactly, so the game picks them up on reload:
 *   assets/sprites/players/{side}/{anim}.png       team sprite set (the game draws every player with it)
 *   assets/sprites/portraits/{side}/{number}.png   roster portraits
 *   assets/sprites/flag_{side}.png                 flag sprite
 * Extra data the game does not read yet (kept beside the art for the future):
 *   assets/sprites/players/{side}/numbers/{number}/{anim}.png   each player's own sprite set
 *   assets/data/team_{side}.json                   roster, attributes, uniform, animation events and points
 */

export interface ExportFile {
  path: string;
  group: 'Team sprites' | 'Player sprites' | 'Portraits' | 'Flags' | 'Team logo' | 'Data' | 'Player Library' | 'Coach Library';
  preview?: ImageData;
  base64?: string;
  text?: string;
  /** Read by the current game build (vs. stored for later). */
  usedByGame: boolean;
}

export interface ExportOptions {
  teamSprites: boolean;
  playerSprites: boolean;
  portraits: boolean;
  flags: boolean;
  data: boolean;
}

export const DEFAULT_EXPORT: ExportOptions = { teamSprites: true, playerSprites: false, portraits: true, flags: true, data: true };

function strip(p: Project, player: Player, anim: string, team: Team | null): ImageData | null {
  const template = p.templates.find((t) => t.id === player.templateId);
  if (!template) return null;
  const a = resolveAnim(template, anim, player);
  if (!a) return null;
  const { frames } = resolveFrames(template, a, player);
  if (!frames.length) return null;
  const uniform = rosterKit(p, player, team);
  const imgs = frames.map((_, i) => renderFrame(p, { template, anim, frame: i, player, uniform })!);
  return joinStrip(imgs, a.frameW, a.frameH);
}

function animMeta(p: Project, player: Player) {
  const template = p.templates.find((t) => t.id === player.templateId);
  const out: Record<string, unknown> = {};
  if (!template) return out;
  for (const def of PLAYER_ANIMS) {
    const a = resolveAnim(template, def.name, player);
    if (!a) continue;
    const { frames, flipX } = resolveFrames(template, a, player);
    const fix = (pt: { x: number; y: number }, f: (typeof frames)[number]) => {
      // Same clamped proportions the renderer applies to this frame.
      const base = renderFrameData(p, { template, anim: def.name, frame: 0, player, noProportions: true }, f, a.frameW, a.frameH);
      const q = transformPoint(pt, f, clampProportions(base, player.appearance.proportions), a.frameW, a.frameH);
      return { x: flipX ? a.frameW - 1 - q.x : q.x, y: q.y };
    };
    out[def.name] = {
      fps: a.fps,
      loop: a.loop,
      frameWidth: a.frameW,
      frameHeight: a.frameH,
      custom: !!player.overrides[def.name],
      frames: frames.map((f) => ({
        events: f.events,
        points: Object.fromEntries(Object.entries(f.points).map(([k, v]) => [k, fix(v, f)])),
        box: f.box ?? null,
      })),
    };
  }
  return out;
}

export function buildRosterExport(p: Project, roster: Roster, o: ExportOptions): ExportFile[] {
  const files: ExportFile[] = [];
  const side = roster.side;
  if (!side) return files;
  const team = rosterTeam(p, roster);
  const players = rosterPlayers(p, roster);
  const model = players.find((x) => x.id === roster.kitModelId) ?? players[0];
  const uniform: Uniform | null = teamUniform(p, team);

  if (o.teamSprites && model)
    for (const def of PLAYER_ANIMS) {
      const img = strip(p, model, def.name, team);
      if (img) files.push({ path: playerAssetPath(side, def.name), group: 'Team sprites', preview: img, base64: pngBase64(img), usedByGame: true });
    }

  if (o.playerSprites)
    for (const pl of players)
      for (const def of PLAYER_ANIMS) {
        const img = strip(p, pl, def.name, team);
        if (img)
          files.push({
            path: `assets/sprites/players/${side}/numbers/${pl.number}/${def.name}.png`,
            group: 'Player sprites',
            preview: img,
            base64: pngBase64(img),
            usedByGame: false,
          });
      }

  if (o.portraits)
    for (const pl of players) {
      const img = renderPortrait(p, pl, team, p.settings.portraitSize, false);
      if (img) files.push({ path: portraitAssetPath(side, pl.number), group: 'Portraits', preview: img, base64: pngBase64(img), usedByGame: side === 'home' });
    }

  if (o.flags) {
    const img = renderFlag(uniform, 'left');
    files.push({ path: `assets/sprites/flag_${side}.png`, group: 'Flags', preview: img, base64: pngBase64(img), usedByGame: true });
  }

  if (o.data && team?.logo) {
    const img = pixels(p, team.logo);
    if (img) files.push({ path: `assets/sprites/logos/${side}.png`, group: 'Team logo', preview: img, base64: pngBase64(img), usedByGame: false });
  }

  if (o.data) {
    const data = {
      format: 'retro-flag-team',
      version: 2,
      exportedAt: new Date().toISOString(),
      ratingMax: p.settings.ratingMax,
      roster: { name: roster.name, source: roster.source, kitModel: model?.number ?? null },
      team: team && { name: team.name, shortName: team.shortName ?? null, abbr: team.abbr, side, colors: team.colors },
      stadium: team?.stadium ?? null,
      kits: (team?.uniformIds ?? [])
        .map((id) => p.uniforms.find((u) => u.id === id))
        .filter(Boolean)
        .map((u) => ({ name: u!.name, kind: u!.kind, colors: u!.colors, number: u!.number, flags: u!.flags, active: u!.id === team?.activeUniformId })),
      uniform: uniform && { name: uniform.name, kind: uniform.kind, colors: uniform.colors, number: uniform.number, flags: uniform.flags },
      players: roster.slots.filter((r) => players.some((x) => x.id === r.playerId)).map((r) => {
        const pl = p.players.find((x) => x.id === r.playerId)!;
        return {
          firstName: pl.firstName,
          lastName: pl.lastName,
          number: pl.number,
          position: pl.position,
          role: r.role,
          starter: r.starter,
          archetype: pl.archetype,
          hand: pl.hand,
          heightCm: pl.heightCm,
          weightKg: pl.weightKg,
          description: pl.description,
          potential: pl.potential,
          attributes: pl.attrs,
          portrait: portraitAssetPath(side, pl.number),
          sprites: `assets/sprites/players/${side}/numbers/${pl.number}/`,
          animations: animMeta(p, pl),
        };
      }),
    };
    files.push({ path: `assets/data/team_${side}.json`, group: 'Data', text: JSON.stringify(data, null, 2), usedByGame: false });
  }
  return files;
}

export const GAME_FRAME_W = (anim: string) => PLAYER_ANIMS.find((a) => a.name === anim)?.frameWidth ?? PLAYER_FRAME.width;
export const GAME_FRAME_H = PLAYER_FRAME.height;

/**
 * The global Player Library for the game's career mode:
 *   assets/data/player_pool.json                 every finished player (ids, ratings with maximums) and team identities
 *   assets/sprites/portraits/pool/{playerId}.png each player's portrait in his chosen kit
 * Careers in the game refer to these players by id and never copy them.
 */
/** Draft tier borders: the project's setting, or the game's defaults. */
export function draftTiersOf(p: Project): { elite: number; competitive: number } {
  const st = CAREER_CONFIG.draft.stages;
  return p.settings.draftTiers ?? { elite: st[0].minOverall, competitive: st[1].minOverall };
}

/** The overall the game uses for a player (weighted by position), from the current values. */
export function gameOverall(pl: Player): number {
  return overallFrom(pl.position, Object.fromEntries(ATTR_KEYS.map((k) => [k, pl.attrs[k as keyof typeof pl.attrs]?.cur ?? 50])) as Record<(typeof ATTR_KEYS)[number], number>);
}

/** Draft stage (1..3) the game puts a player in when none is chosen: by game overall and the draft tiers. */
export function autoDraftStage(p: Project, pl: Player): 1 | 2 | 3 {
  const t = draftTiersOf(p);
  const o = gameOverall(pl);
  return o >= t.elite ? 1 : o >= t.competitive ? 2 : 3;
}

export function buildPoolExport(p: Project): ExportFile[] {
  const files: ExportFile[] = [];
  const players = p.players.filter((pl) => !pl.unfinished);
  const portraitPath = (id: string) => `assets/sprites/portraits/pool/${id}.png`;
  const withPortrait = new Set<string>();
  for (const pl of players) {
    const img = renderPortrait(p, pl, kitTeamOf(p, pl), PORTRAIT_SIZE.width, false);
    if (!img) continue;
    withPortrait.add(pl.id);
    files.push({ path: portraitPath(pl.id), group: 'Player Library', preview: img, base64: pngBase64(img), usedByGame: true });
  }
  const data = {
    format: 'retro-flag-player-pool',
    version: 1,
    exportedAt: new Date().toISOString(),
    ratingMax: p.settings.ratingMax,
    draftTiers: draftTiersOf(p),
    players: players.map((pl) => ({
      id: pl.id,
      firstName: pl.firstName,
      lastName: pl.lastName,
      number: pl.number,
      presentation: pl.presentation ?? 'male',
      position: pl.position,
      positions: [...new Set([pl.position, ...(pl.positions ?? [])])],
      draftStage: pl.draftStage ?? null,
      archetype: pl.archetype,
      potential: pl.potential,
      attrs: pl.attrs,
      portrait: withPortrait.has(pl.id) ? portraitPath(pl.id) : null,
    })),
    teams: p.teams.filter((t) => !t.unfinished).map((t) => ({ id: t.id, name: t.name, abbr: t.abbr, colors: t.colors })),
  };
  files.push({ path: 'assets/data/player_pool.json', group: 'Player Library', text: JSON.stringify(data, null, 2), usedByGame: true });
  return files;
}

/** Coach Library for career mode: every coach, as data. Portrait art goes in the slot the game reads (see CoachBust). */
export function buildCoachExport(p: Project): ExportFile[] {
  const data = { format: 'retro-flag-coach-library', version: 1, exportedAt: new Date().toISOString(), coaches: p.coaches.filter((c) => !c.unfinished) };
  return [{ path: 'assets/data/coach_library.json', group: 'Coach Library', text: JSON.stringify(data, null, 2), usedByGame: true }];
}
