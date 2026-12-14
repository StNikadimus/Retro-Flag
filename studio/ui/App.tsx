import { useEffect, useState } from 'react';
import { store, useStudio, type Page } from '../core/store';
import { validate } from '../core/validate';
import { Icon } from './icons';
import { ConfirmHost, IconButton } from './kit';
import { AnimationStudio } from './pages/AnimationStudio';
import { CharacterStudio } from './pages/CharacterStudio';
import { ExportCenter } from './pages/ExportCenter';
import { HairStudio } from './pages/HairStudio';
import { HitboxEditor } from './pages/HitboxEditor';
import { PlayerManager } from './pages/PlayerManager';
import { PortraitStudio } from './pages/PortraitStudio';
import { PreviewTesting } from './pages/PreviewTesting';
import { ProjectSettings } from './pages/ProjectSettings';
import { TeamManager } from './pages/TeamManager';
import { CoachLibrary } from './pages/CoachLibrary';
import { PlayMaker } from './pages/PlayMaker';
import { UniformStudio } from './pages/UniformStudio';
import { Home } from './creator/Home';
import { PlayerWizard } from './creator/PlayerWizard';
import { TeamWizard } from './creator/TeamWizard';
import { CoachWizard } from './creator/CoachWizard';
import { PlayWizard } from './creator/PlayWizard';
import { startCoach } from './creator/shared';

const NAV: { page: Page; label: string; icon: string; key: string }[] = [
  { page: 'character', label: 'Character Studio', icon: 'character', key: '1' },
  { page: 'animation', label: 'Animation Studio', icon: 'animation', key: '2' },
  { page: 'uniform', label: 'Uniform Studio', icon: 'uniform', key: '3' },
  { page: 'hair', label: 'Hair & accessories', icon: 'hair', key: '4' },
  { page: 'players', label: 'Player Manager', icon: 'players', key: '5' },
  { page: 'teams', label: 'Teams & rosters', icon: 'teams', key: '6' },
  { page: 'coaches', label: 'Coach Library', icon: 'coach', key: '' },
  { page: 'plays', label: 'Play Maker', icon: 'playbook', key: '' },
  { page: 'portraits', label: 'Portrait Studio', icon: 'portrait', key: '7' },
  { page: 'hitbox', label: 'Hitbox Editor', icon: 'hitbox', key: '8' },
  { page: 'preview', label: 'Preview & testing', icon: 'preview', key: '9' },
  { page: 'export', label: 'Export Center', icon: 'export', key: '0' },
  { page: 'settings', label: 'Project settings', icon: 'settings', key: '' },
];

const SAVE_TEXT = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', offline: 'Saved in browser only', error: 'Save failed' };

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
  ['Ctrl+S', 'Save a version'],
  ['Alt+1 … Alt+0', 'Switch tool page'],
  ['B  E  I  F  M', 'Pencil, eraser, colour picker, fill, select'],
  ['G / O', 'Grid / onion skin'],
  ['Space', 'Play or pause the animation'],
  ['← →', 'Previous / next frame'],
  ['+ / −', 'Zoom'],
  ['Delete, arrows, Ctrl+C / Ctrl+V', 'Clear, move, copy, paste the selection'],
];

function PageView({ page }: { page: Page }) {
  switch (page) {
    case 'character':
      return <CharacterStudio />;
    case 'animation':
      return <AnimationStudio />;
    case 'uniform':
      return <UniformStudio />;
    case 'hair':
      return <HairStudio />;
    case 'players':
      return <PlayerManager />;
    case 'coaches':
      return <CoachLibrary />;
    case 'plays':
      return <PlayMaker />;
    case 'teams':
      return <TeamManager />;
    case 'portraits':
      return <PortraitStudio />;
    case 'hitbox':
      return <HitboxEditor />;
    case 'preview':
      return <PreviewTesting />;
    case 'export':
      return <ExportCenter />;
    case 'settings':
      return <ProjectSettings />;
    default:
      return null;
  }
}

/** One floating tooltip for every element with data-tip (never clipped by scrolling panels). */
function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement)?.closest('[data-tip]') as HTMLElement | null;
      window.clearTimeout(timer);
      if (!el || !el.dataset.tip) return setTip(null);
      timer = window.setTimeout(() => {
        const r = el.getBoundingClientRect();
        const below = r.top < 60;
        setTip({ text: el.dataset.tip!, x: Math.min(window.innerWidth - 290, Math.max(8, r.left)), y: below ? r.bottom + 6 : r.top - 6 });
      }, 450);
    };
    const hide = () => {
      window.clearTimeout(timer);
      setTip(null);
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mousedown', hide);
    return () => {
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mousedown', hide);
    };
  }, []);
  if (!tip) return null;
  return (
    <div className="tip" role="tooltip" style={{ left: tip.x, top: tip.y, transform: tip.y > 60 ? 'translateY(-100%)' : undefined }}>
      {tip.text}
    </div>
  );
}

async function saveVersion() {
  const ok = await store.saveNow();
  if (!ok) return store.notify('The studio server is not running, so versions cannot be saved. Start it with npm run studio.', 'bad');
  const label = window.prompt('Name this version (optional)', '') ?? null;
  if (label === null) return;
  const r = await fetch('/api/history', { method: 'POST', body: JSON.stringify({ label }), headers: { 'content-type': 'application/json' } });
  if (r.ok) store.notify('Version saved', 'good');
  else store.notify('Could not save the version', 'bad');
}

export function App() {
  const s = useStudio();
  const { ui, project } = s;
  const [keys, setKeys] = useState(false);
  const issues = validate(project);
  const errors = issues.filter((i) => i.level === 'error').length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]');
      const k = e.key.toLowerCase();
      if (e.ctrlKey && !e.altKey) {
        if (k === 'z' && !e.shiftKey && !typing) return e.preventDefault(), store.undo();
        if ((k === 'y' || (k === 'z' && e.shiftKey)) && !typing) return e.preventDefault(), store.redo();
        if (k === 's') return e.preventDefault(), void saveVersion();
        return;
      }
      if (['home', 'team-wizard', 'player-wizard', 'coach-wizard', 'play-wizard'].includes(store.state.ui.page)) return;
      if (e.altKey) {
        const n = NAV.find((x) => x.key === e.key);
        if (n) return e.preventDefault(), store.setUi({ page: n.page });
        return;
      }
      if (typing) return;
      const tools: Record<string, 'pencil' | 'eraser' | 'picker' | 'fill' | 'select'> = { b: 'pencil', e: 'eraser', i: 'picker', f: 'fill', m: 'select' };
      if (tools[k]) return store.setUi({ tool: tools[k] });
      if (k === 'g') return store.setUi({ grid: !store.state.ui.grid });
      if (k === 'o') return store.setUi({ onion: !store.state.ui.onion });
      if (k === ' ') return e.preventDefault(), store.setUi({ playing: !store.state.ui.playing });
      if (k === '+' || k === '=') return store.setUi({ zoom: Math.min(32, store.state.ui.zoom + 2) });
      if (k === '-') return store.setUi({ zoom: Math.max(2, store.state.ui.zoom - 2) });
      if (k === 'arrowright' || k === 'arrowleft') {
        store.setUi({ frame: Math.max(0, store.state.ui.frame + (k === 'arrowright' ? 1 : -1)), playing: false });
      }
      if (k === '?') setKeys((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const creator = ui.page === 'home' || ui.page === 'team-wizard' || ui.page === 'player-wizard' || ui.page === 'coach-wizard' || ui.page === 'play-wizard';
  const overlays = (
    <>
      {s.message && (
        <div className={`toast ${s.message.tone}`} role="status">
          {s.message.text}
        </div>
      )}
      <ConfirmHost />
      <TooltipHost />
    </>
  );
  if (creator)
    return (
      <div className="creator-root">
        {ui.page === 'home' ? <Home /> : ui.page === 'team-wizard' ? <TeamWizard /> : ui.page === 'coach-wizard' ? <CoachWizard /> : ui.page === 'play-wizard' ? <PlayWizard /> : <PlayerWizard />}
        {overlays}
      </div>
    );

  return (
    <div className="studio">
      <header className="topbar">
        <button type="button" className="brand home-link" aria-label="Back to the start screen" data-tip="Back to the start screen" onClick={() => store.setUi({ page: 'home', wizard: null })}>
          <span className="brand-mark">RETRO FLAG</span>
          <span className="brand-sub">Advanced</span>
        </button>
        <input
          className="proj-name"
          value={project.name}
          aria-label="Project name"
          onChange={(e) => store.update((d) => void (d.name = e.target.value), 'project-name')}
        />
        <div className="tb-group">
          <IconButton icon="undo" tip="Undo" shortcut="Ctrl+Z" onClick={store.undo} disabled={!s.canUndo} />
          <IconButton icon="redo" tip="Redo" shortcut="Ctrl+Y" onClick={store.redo} disabled={!s.canRedo} />
        </div>
        <span className={`save-state ${s.save}`} role="status">
          <span className="dot" />
          {SAVE_TEXT[s.save]}
        </span>
        <span className="grow" />
        <IconButton icon="keyboard" tip="Keyboard shortcuts" shortcut="?" onClick={() => setKeys(!keys)} active={keys} />
        <button type="button" className="btn" onClick={() => void saveVersion()} data-tip="Save a restore point (Ctrl+S)">
          <Icon name="save" />
          <span>Save version</span>
        </button>
        <button type="button" className="btn primary" onClick={() => store.setUi({ page: 'export' })}>
          <Icon name="export" />
          <span>Export to game</span>
        </button>
      </header>

      <nav className="nav" aria-label="Tools">
        {NAV.map((n) => (
          <button
            key={n.page}
            type="button"
            className={`nav-item ${ui.page === n.page ? 'on' : ''}`}
            onClick={() => store.setUi({ page: n.page })}
            aria-current={ui.page === n.page ? 'page' : undefined}
            data-tip={n.key ? `Alt+${n.key}` : undefined}
          >
            <Icon name={n.icon} />
            <span>{n.label}</span>
            {n.page === 'preview' && issues.length > 0 && <span className={`badge ${errors ? 'bad' : 'warn'}`}>{issues.length}</span>}
          </button>
        ))}
        <button type="button" className="nav-item" onClick={startCoach} data-tip="Make a new coach step by step">
          <Icon name="coach" />
          <span>Coach Creator</span>
        </button>
        <button type="button" className="nav-item nav-back" onClick={() => store.setUi({ page: 'home', wizard: null })}>
          <Icon name="left" />
          <span>Back to creator</span>
        </button>
        <div className="nav-foot">Internal tool, not part of the game build.</div>
      </nav>

      <main className="work">
        <PageView page={ui.page} />
      </main>

      {keys && (
        <div className="keys-pop" role="dialog" aria-label="Keyboard shortcuts">
          <div className="keys-head">
            Keyboard shortcuts
            <IconButton icon="close" tip="Close" onClick={() => setKeys(false)} />
          </div>
          <dl>
            {SHORTCUTS.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {overlays}
    </div>
  );
}
