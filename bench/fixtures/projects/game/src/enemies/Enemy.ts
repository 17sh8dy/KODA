import { calculateDamage } from "../combat/damage";
import { Player } from "../player/Player";

export class Enemy {
  health = 50;

  attack(target: Player): void {
    target.takeDamage(calculateDamage(10, 2));
  }

  update(target: Player): void {
    if (this.health > 0) this.attack(target);
  }
}
