import { Player } from "../player/Player";

export class HealthBar {
  render(player: Player): string {
    return `${player.health}/${player.maxHealth}`;
  }
}
