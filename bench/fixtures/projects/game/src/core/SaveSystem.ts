import { PlayerStats } from "../player/PlayerStats";
import { GameState } from "./GameState";

export class SaveSystem {
  saveGame(state: GameState, stats: PlayerStats): string {
    return JSON.stringify({ level: state.level, score: stats.score });
  }

  loadGame(data: string): GameState {
    const parsed = JSON.parse(data) as { level: number };
    const state = new GameState();
    state.level = parsed.level;
    return state;
  }
}
