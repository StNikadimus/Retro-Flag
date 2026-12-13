import { useEffect, useRef } from 'react';
import type Phaser from 'phaser';
import type { GameController } from '../game/GameController';
import type { ImageAsset } from '../game/render/assetManifest';
import { createGame } from '../game/render/createGame';
import { onViewport } from './viewport';

export function PhaserHost({ controller, assets }: { controller: GameController; assets: ImageAsset[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const game: Phaser.Game = createGame(ref.current, controller, assets);
    (window as unknown as { retroFlag: unknown }).retroFlag = { game, controller };
    // Keep the canvas matched to its container (rotation, browser bars, safe areas).
    const el = ref.current;
    const fit = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0 && (game.scale.width !== w || game.scale.height !== h)) game.scale.resize(w, h);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // Phaser's own resize handling can run in between and leave the game at the old size, so
    // check again whenever the visible screen changes, once layout has settled.
    const timers: number[] = [];
    const off = onViewport(() => {
      requestAnimationFrame(fit);
      timers.push(window.setTimeout(fit, 300));
    });
    return () => {
      off();
      timers.forEach(clearTimeout);
      ro.disconnect();
      game.destroy(true);
    };
  }, [controller, assets]);
  return <div ref={ref} className="phaser-root" />;
}
