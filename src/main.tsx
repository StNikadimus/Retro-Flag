import '@fontsource/press-start-2p/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { GameController } from './game/GameController';
import { discoverAssets } from './game/render/assetDiscovery';
import { installCustomPlays, loadPlayLibrary } from './game/customPlays';
import { careerStore } from './ui/career/careerStore';
import { Overlay } from './ui/Overlay';
import { PhaserHost } from './ui/PhaserHost';
import { startViewport } from './ui/viewport';

// The visible screen size drives the whole UI (see viewport.ts).
startViewport();

async function boot() {
  // Make sure the pixel font is ready before Phaser renders text with it.
  await Promise.race([document.fonts.load('16px "Press Start 2P"'), new Promise((r) => setTimeout(r, 1500))]);
  // Plays drawn in the studio's Play Maker join the playbook before the game starts.
  const [assets, plays] = await Promise.all([discoverAssets(), loadPlayLibrary()]);
  installCustomPlays(plays);
  const controller = new GameController();
  careerStore.attach(controller);
  // The save selector is the first screen at every launch; no career opens by itself.
  void careerStore.init();
  // Dev builds only: lets automated checks drive the game from the console.
  if (import.meta.env.DEV) Object.assign(window, { __rf: { controller, careerStore } });
  createRoot(document.getElementById('root')!).render(
    <div className="app">
      <PhaserHost controller={controller} assets={assets} />
      <Overlay controller={controller} />
    </div>,
  );
}

boot();
