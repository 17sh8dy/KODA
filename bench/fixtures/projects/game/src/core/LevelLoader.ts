import { GameState } from "./GameState";

export class LevelLoader {
  loadLevel(state: GameState, level: number): void {
    state.level = level;
    state.isPaused = false;
  }

  resetLevel(state: GameState): void {
    this.loadLevel(state, state.level);
  }
}
