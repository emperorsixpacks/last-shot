import * as Phaser from "phaser";
import { ArenaScene } from "./ArenaScene";
import { H, W } from "./geometry";

export interface ArenaHandle {
  scene: ArenaScene;
  destroy: () => void;
}

/** Imported dynamically from client components only: Phaser touches `window` on import. */
export function createArena(parent: HTMLElement, opts: { reducedMotion: boolean }): Promise<ArenaHandle> {
  return new Promise((resolve) => {
    const scene = new ArenaScene();
    scene.reducedMotion = opts.reducedMotion;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      width: W,
      height: H,
      backgroundColor: "#07120f",
      scene,
      audio: { noAudio: true },
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      render: { antialias: true },
    });
    game.events.once(Phaser.Core.Events.READY, () => {
      resolve({ scene, destroy: () => game.destroy(true) });
    });
  });
}
