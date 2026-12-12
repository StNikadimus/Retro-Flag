import { useEffect, useRef } from 'react';
import type Phaser from 'phaser';
import type { GameController } from '../game/GameController';
import type { ImageAsset } from '../game/render/assetManifest';
import { createGame } from '../game/render/createGame';

export function PhaserHost({ controller, assets }: { controller: GameController; assets: ImageAsset[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const game: Phaser.Game = createGame(ref.current, controller, assets);
    (window as unknown as { retroFlag: unknown }).retroFlag = { game, controller };
    // Keep the canvas matched to its container (rotation, browser bars, safe areas).
    const el = ref.current;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0 && (game.scale.width !== w || game.scale.height !== h)) game.scale.resize(w, h);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      game.destroy(true);
    };
  }, [controller, assets]);
  return <div ref={ref} className="phaser-root" />;
}
