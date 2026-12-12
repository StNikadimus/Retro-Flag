import Phaser from 'phaser';
import type { GameController } from '../GameController';
import type { ImageAsset } from './assetManifest';
import { GameScene } from './GameScene';

export function createGame(parent: HTMLElement, controller: GameController, assets: ImageAsset[]): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: '#1b3a1a',
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth || 844, height: parent.clientHeight || 390 },
    input: { activePointers: 3 },
    disableContextMenu: true,
    banner: false,
    scene: [new GameScene(controller, assets)],
  });
}
