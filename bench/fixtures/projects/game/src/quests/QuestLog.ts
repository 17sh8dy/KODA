import { PlayerStats } from "../player/PlayerStats";

export class QuestLog {
  completeQuest(stats: PlayerStats): void {
    stats.levelUp();
  }
}
