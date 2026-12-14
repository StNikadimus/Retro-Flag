import { migrateRosters } from './roster';
import { useSyncExternalStore } from 'react';
import { createProject, DEFAULT_KEY_COLORS } from './defaults';
import type { LayerKind, Project } from './types';
import { SCHEMA_VERSION } from './types';

export type Page =
  | 'home'
  | 'team-wizard'
  | 'player-wizard'
  | 'coach-wizard'
  | 'play-wizard'
  | 'character'
  | 'animation'
  | 'uniform'
  | 'hair'
  | 'players'
  | 'teams'
  | 'coaches'
  | 'plays'
  | 'portraits'
  | 'hitbox'
  | 'preview'
  | 'export'
  | 'settings';

export type Tool = 'pencil' | 'eraser' | 'picker' | 'fill' | 'select';
export type Backdrop = 'checker' | 'turf' | 'dark' | 'light' | 'team';

export interface UiState {
  page: Page;
  /** The team or player open in a wizard, and the step shown. */
  wizard: { kind: 'team' | 'player' | 'coach' | 'play'; id: string; step: number } | null;
  templateId: string | null;
  anim: string;
  frame: number;
  layer: LayerKind;
  /** Player shown in the character / animation previews (null = bare template). */
  previewPlayerId: string | null;
  playerId: string | null;
  selectedPlayers: string[];
  teamId: string | null;
  coachId: string | null;
  /** The play open in the Play Maker. */
  playId: string | null;
  uniformId: string | null;
  hairId: string | null;
  accessoryId: string | null;
  tool: Tool;
  color: string;
  zoom: number;
  grid: boolean;
  onion: boolean;
  backdrop: Backdrop;
  playing: boolean;
  point: string;
  /** Edit the selected player's own animation copy instead of the shared one. */
  editOverride: boolean;
  /** Show the artist's key colours instead of the preview player's colours. */
  showKeyColors: boolean;
}

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'offline' | 'error';

export interface StudioState {
  project: Project;
  ui: UiState;
  canUndo: boolean;
  canRedo: boolean;
  save: SaveState;
  savedAt: number | null;
  message: { text: string; tone: 'info' | 'good' | 'bad' } | null;
}

const LS_KEY = 'retro-flag-studio.project';
const MAX_UNDO = 120;

function defaultUi(p: Project): UiState {
  return {
    page: 'home',
    wizard: null,
    templateId: p.templates[0]?.id ?? null,
    anim: 'idle',
    frame: 0,
    layer: 'jersey',
    previewPlayerId: null,
    playerId: p.players[0]?.id ?? null,
    selectedPlayers: [],
    teamId: p.teams[0]?.id ?? null,
    coachId: p.coaches?.[0]?.id ?? null,
    playId: p.plays?.[0]?.id ?? null,
    uniformId: p.uniforms[0]?.id ?? null,
    hairId: p.hairstyles[0]?.id ?? null,
    accessoryId: p.accessories[0]?.id ?? null,
    tool: 'pencil',
    color: '#c8423a',
    zoom: 14,
    grid: true,
    onion: false,
    backdrop: 'checker',
    playing: false,
    point: 'pivot',
    editOverride: false,
    showKeyColors: false,
  };
}

/** Fills fields added after a project was saved, so older saves keep opening. */
export function normalize(p: Project): Project {
  p.schema = SCHEMA_VERSION;
  p.settings.keyColors = { ...DEFAULT_KEY_COLORS, ...p.settings.keyColors };
  p.settings.events ??= [];
  p.palettes ??= [];
  p.coaches ??= [];
  p.plays ??= [];
  migrateRosters(p);
  return p;
}

class Store {
  state: StudioState;
  private listeners = new Set<() => void>();
  private undoStack: Project[] = [];
  private redoStack: Project[] = [];
  private lastMerge: { key: string; at: number } | null = null;
  private saveTimer: number | undefined;
  private msgTimer: number | undefined;

  constructor() {
    const p = createProject();
    this.state = { project: p, ui: defaultUi(p), canUndo: false, canRedo: false, save: 'saved', savedAt: null, message: null };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private emit(patch: Partial<StudioState>) {
    this.state = { ...this.state, ...patch, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 };
    this.listeners.forEach((l) => l());
  }

  /**
   * Changes the project. `merge` coalesces rapid edits (slider drags, typing)
   * into one undo step when the same key repeats within a second.
   */
  update = (fn: (draft: Project) => void, merge?: string) => {
    const before = this.state.project;
    const draft = structuredClone(before);
    fn(draft);
    const now = performance.now();
    const coalesce = merge && this.lastMerge?.key === merge && now - this.lastMerge.at < 1000;
    if (!coalesce) {
      this.undoStack.push(before);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    }
    this.lastMerge = merge ? { key: merge, at: now } : null;
    this.redoStack = [];
    this.emit({ project: draft, save: 'unsaved' });
    this.scheduleSave();
  };

  /** Changes the project without an undo step (wizard progress bookkeeping). */
  mutate = (fn: (draft: Project) => void) => {
    const draft = structuredClone(this.state.project);
    fn(draft);
    this.emit({ project: draft, save: 'unsaved' });
    this.scheduleSave();
  };

  setUi = (patch: Partial<UiState>) => this.emit({ ui: { ...this.state.ui, ...patch } });

  undo = () => {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.state.project);
    this.lastMerge = null;
    this.emit({ project: prev, save: 'unsaved' });
    this.scheduleSave();
  };

  redo = () => {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.state.project);
    this.emit({ project: next, save: 'unsaved' });
    this.scheduleSave();
  };

  /** Replaces the whole project (open / restore / new). Clears undo history. */
  load = (p: Project, opts: { keepUi?: boolean; dirty?: boolean } = {}) => {
    const migrated = (p.schema ?? 0) < SCHEMA_VERSION;
    const project = normalize(p);
    const dirty = opts.dirty || migrated;
    this.undoStack = [];
    this.redoStack = [];
    const ui = opts.keepUi ? this.state.ui : defaultUi(project);
    this.emit({ project, ui, save: dirty ? 'unsaved' : 'saved' });
    // An older save is written back once in the new layout.
    if (dirty) this.scheduleSave(0);
  };

  notify = (text: string, tone: 'info' | 'good' | 'bad' = 'info') => {
    window.clearTimeout(this.msgTimer);
    this.emit({ message: { text, tone } });
    this.msgTimer = window.setTimeout(() => this.emit({ message: null }), tone === 'bad' ? 6000 : 3200);
  };

  private scheduleSave(delay = 1200) {
    if (!this.state.project.settings.autosave && delay > 0) return;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), delay);
  }

  saveNow = async (): Promise<boolean> => {
    window.clearTimeout(this.saveTimer);
    const json = JSON.stringify(this.state.project);
    try {
      localStorage.setItem(LS_KEY, json);
    } catch {
      /* local backup is best effort (storage quota) */
    }
    this.emit({ save: 'saving' });
    try {
      const r = await fetch('/api/project', { method: 'PUT', body: json, headers: { 'content-type': 'application/json' } });
      if (!r.ok) throw new Error((await r.json()).error ?? r.statusText);
      this.emit({ save: 'saved', savedAt: Date.now() });
      return true;
    } catch {
      this.emit({ save: 'offline' });
      return false;
    }
  };

  /** Opens the saved project from disk, falling back to the browser copy, then to a new project. */
  boot = async () => {
    try {
      const r = await fetch('/api/project');
      if (r.ok) {
        this.load((await r.json()) as Project);
        return;
      }
    } catch {
      /* server unreachable: try the local copy */
    }
    const local = localStorage.getItem(LS_KEY);
    if (local) {
      this.load(JSON.parse(local) as Project, { dirty: true });
      this.notify('Opened the copy saved in this browser', 'info');
      return;
    }
    this.load(this.state.project, { dirty: true });
  };
}

export const store = new Store();

export function useStudio(): StudioState {
  return useSyncExternalStore(store.subscribe, () => store.state);
}
