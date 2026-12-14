/**
 * RETRO FLAG STUDIO project schema. Everything the editor knows lives in one
 * Project object, saved as studio-project/project.json.
 *
 * Core idea: the artist draws one base character per body template, using a
 * fixed set of key colours. Players never copy that artwork; they reference a
 * template and add colours, a hairstyle, accessories and proportions. Every
 * player sprite is rendered on demand from the shared base frames.
 */

import type { CustomPlay } from '../../src/game/customPlays';

export const SCHEMA_VERSION = 2;

/** Colour slots the artist paints with. Each has a base and a shade key colour. */
export type SlotKey =
  | 'skin'
  | 'hair'
  | 'jersey'
  | 'jersey2'
  | 'number'
  | 'numberOutline'
  | 'pants'
  | 'pants2'
  | 'socks'
  | 'shoes'
  | 'accessory'
  | 'flag';

export interface KeyColor {
  base: string;
  shade: string;
}

/** Replacement colours by slot. A missing slot keeps the artist's key colour. Shades are derived. */
export type ColorMap = Partial<Record<SlotKey, string>>;

export type LayerKind =
  | 'legs'
  | 'shoes'
  | 'pants'
  | 'body'
  | 'jersey'
  | 'arms'
  | 'hands'
  | 'head'
  | 'face'
  | 'hair'
  | 'number'
  | 'accessories';

/** Layers drawn by the editor rather than stored as images. */
export const VIRTUAL_LAYERS: LayerKind[] = ['number', 'accessories'];

export type View = 'side' | 'front' | 'back';

export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Raw RGBA pixels, base64 encoded. Immutable: editing creates a new image. */
export interface ImageAsset {
  w: number;
  h: number;
  rgba: string;
}

export interface Frame {
  id: string;
  view: View;
  /** Image id per layer. */
  layers: Partial<Record<LayerKind, string>>;
  /** Named gameplay events on this frame, e.g. "ball_release". */
  events: string[];
  /** Attachment points: pivot, ground, head, number, flagL, flagR, handL, handR, ball, waist, shoulder, custom. */
  points: Record<string, Pt>;
  box?: Rect;
}

export interface Animation {
  name: string;
  fps: number;
  loop: boolean;
  frameW: number;
  frameH: number;
  frames: Frame[];
  /** When set, frames are taken from another animation of the same template, optionally mirrored. */
  variantOf?: { anim: string; flipX: boolean } | null;
}

import type { Coach } from '../../src/game/career/coaching/schema';
export type { Coach };

export interface Template {
  id: string;
  name: string;
  /** Generated stand-in art, to be replaced by the artist. */
  placeholder: boolean;
  description: string;
  layerOrder: LayerKind[];
  hiddenLayers: LayerKind[];
  animations: Record<string, Animation>;
  /** Version of the generated stand-in art (placeholder templates only). */
  standIn?: number;
  /** Which players this body is for. Missing = everyone. */
  presentation?: 'male' | 'female';
}

export interface Hairstyle {
  id: string;
  name: string;
  placeholder: boolean;
  /** One image per view; drawn at the frame's "head" point. Painted with hair key colours. */
  images: Partial<Record<View, string>>;
  offset: Pt;
  /** Hide the template's own hair layer under this style. */
  replacesBaseHair: boolean;
}

export type AccessoryKind = 'gloves' | 'headband' | 'wristband' | 'socks' | 'shoes' | 'custom';

export interface Accessory {
  id: string;
  name: string;
  kind: AccessoryKind;
  placeholder: boolean;
  images: Partial<Record<View, string>>;
  /** Point the image is centred on in each frame. */
  anchor: string;
  offset: Pt;
  /** Draw behind the body instead of on top. */
  behind: boolean;
}

export type NumberStyle = 'small' | 'large' | 'outlined';
export type FlagStyle = 'solid' | 'striped' | 'tipped';

export interface Uniform {
  id: string;
  name: string;
  kind: 'home' | 'away' | 'alternate' | 'custom';
  colors: ColorMap;
  /** `side`: also draw the number on side-view frames (off by default). */
  number: { show: boolean; style: NumberStyle; offset: Pt; side?: boolean };
  flags: { left: string; right: string; secondary: string; style: FlagStyle; offset: Pt };
}

export const ATTRIBUTES = [
  ['speed', 'Speed'],
  ['acceleration', 'Acceleration'],
  ['agility', 'Agility'],
  ['catching', 'Catching'],
  ['throwing', 'Throwing accuracy'],
  ['throwPower', 'Throw power'],
  ['awareness', 'Awareness'],
  ['flagPulling', 'Flag pulling'],
  ['stamina', 'Stamina'],
  ['dipping', 'Dipping'],
] as const;
export type AttrKey = (typeof ATTRIBUTES)[number][0];

/** Current value and the most it can ever be upgraded to. No upgrade system exists yet; this is data only. */
export interface AttrValue {
  cur: number;
  max: number;
}

export interface Proportions {
  /** Rows added (+) or removed (-) at the waist. */
  height: number;
  /** Columns added at the centre line, whole body. */
  width: number;
  /** Columns added at the centre line, torso only. */
  shoulders: number;
  /** Rows and columns added inside the head. */
  head: number;
}

export interface PortraitSettings {
  anim: string;
  frame: number;
  zoom: number;
  offset: Pt;
  background: 'none' | 'team' | 'stripes' | 'color';
  bgColor: string;
}

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  number: number;
  /** Male or female player. Missing on older projects = male. */
  presentation?: 'male' | 'female';
  position: string;
  /** Other positions the player can also play (the main one is `position`). Missing on older projects. */
  positions?: string[];
  /** Career draft stage this player is offered in (1 elite, 2 competitive, 3 development). Missing: by overall and the draft tiers. */
  draftStage?: 1 | 2 | 3 | null;
  description: string;
  archetype: string;
  hand: 'right' | 'left';
  heightCm: number;
  weightKg: number;
  potential: number;
  attrs: Record<AttrKey, AttrValue>;
  templateId: string;
  appearance: {
    skin: string;
    hair: string;
    hairstyleId: string | null;
    accessoryIds: string[];
    proportions: Proportions;
    /** Colours that beat the uniform for this player only. */
    colors: ColorMap;
    /** Eye colour (replaces the stand-in eye pixels). */
    eyes?: string;
    /** Extra hairstyle nudge for this player only. */
    hairOffset?: Pt;
    /** The kit this player is shown in (previews, portrait). Empty = the team's active kit. */
    uniformId?: string | null;
  };
  /** Player-specific copies of animations. Absent = use the shared template animation. */
  overrides: Record<string, Animation>;
  portrait: PortraitSettings;
  /** Present while the player is still being created in the wizard. */
  unfinished?: { step: number };
}

export type LogoShape = 'shield' | 'circle' | 'diamond' | 'square';

/** Home stadium settings. Stored now, exported with the team data for future game use. */
export interface Stadium {
  name: string;
  pattern: 'stripes' | 'checks' | 'plain';
  field: string;
  field2: string;
  lines: string;
  endzone: string;
  endzoneText: 'name' | 'abbr' | 'none';
  midfieldLogo: boolean;
  crowd: 'empty' | 'some' | 'packed';
  sky: 'night' | 'dusk' | 'day';
}

export interface RosterSlot {
  playerId: string;
  starter: boolean;
  /** Game role for starters: QB, C, X, Y, Z. */
  role: string;
}

export interface Team {
  id: string;
  name: string;
  abbr: string;
  colors: { primary: string; secondary: string; accent?: string };
  /** Longer display name, e.g. "Tigers". */
  shortName?: string;
  /** Imported logo image; without one a badge is drawn from the colours and abbreviation. */
  logo?: string | null;
  logoShape?: LogoShape;
  stadium?: Stadium;
  /** Present while the team is still being created in the wizard. */
  unfinished?: { step: number };
  uniformIds: string[];
  activeUniformId: string | null;
}

/**
 * A roster: player references for one game, career or custom team instance.
 * Players and teams stay independent records; a roster only points at them by id.
 * The future draft system creates rosters with `source: 'draft'`.
 */
export interface Roster {
  id: string;
  name: string;
  /** Team identity (name, kits, stadium) this roster plays as. Null: none chosen yet. */
  teamId: string | null;
  /** Game side the export writes this roster to. Null: not exported. */
  side: 'home' | 'away' | null;
  source: 'custom' | 'draft';
  /** The draft that produced this roster, when `source` is 'draft'. */
  draftId: string | null;
  slots: RosterSlot[];
  /** Player whose sprites become the roster's shared sprite set in the game. */
  kitModelId: string | null;
}

/** One selection in a draft. */
export interface DraftPick {
  playerId: string;
  rosterId: string;
  /** Order of the pick within the draft, from 1. */
  pick: number;
}

/**
 * Future draft system (data only, no gameplay or UI yet): rosters are built by
 * picking players from the global pool. A player can be picked once per draft.
 */
export interface Draft {
  id: string;
  name: string;
  status: 'setup' | 'active' | 'done';
  /** Players that may be picked; null means the whole player pool. */
  poolPlayerIds: string[] | null;
  /** Rosters taking part, in pick order. */
  rosterIds: string[];
  picks: DraftPick[];
}

export interface Palette {
  id: string;
  name: string;
  colors: ColorMap;
}

export interface Settings {
  ratingMax: number;
  /** Career draft tiers by overall: elite from `elite`, competitive from `competitive`, the rest development. */
  draftTiers?: { elite: number; competitive: number };
  keyColors: Record<SlotKey, KeyColor>;
  portraitSize: number;
  autosave: boolean;
  events: string[];
}

export interface Project {
  schema: number;
  name: string;
  settings: Settings;
  images: Record<string, ImageAsset>;
  templates: Template[];
  hairstyles: Hairstyle[];
  accessories: Accessory[];
  uniforms: Uniform[];
  palettes: Palette[];
  /** Global player pool: every player, independent of teams. */
  players: Player[];
  /** Team identities: name, branding, kits and stadium. No players. */
  teams: Team[];
  rosters: Roster[];
  drafts: Draft[];
  /** Coach Library: reusable coaches, never tied to a team or career. */
  coaches: Coach[];
  /** Play Maker: offensive plays drawn here, added to the game's playbook. */
  plays: StudioPlay[];
}

/** A Play Maker play; `unfinished` while it is still in the play wizard (never exported). */
export type StudioPlay = CustomPlay & { unfinished?: { step: number } };
