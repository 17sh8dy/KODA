import { calculateDamage } from "../combat/damage";
import { InventoryManager } from "../inventory/InventoryManager";
import { clamp } from "../util/math";

/** The player character. */
export class Player {
  health = 100;
  maxHealth = 100;
  speed = 5;
  inventory: InventoryManager = new InventoryManager();

  /** Applies damage after armor. */
  takeDamage(amount: number): void {
    this.health = clamp(this.health - calculateDamage(amount, 0), 0, this.maxHealth);
  }

  heal(amount: number): void {
    this.health = clamp(this.health + amount, 0, this.maxHealth);
  }

  move(dx: number): number {
    return dx * this.speed;
  }

  jump(): boolean {
    return this.health > 0;
  }
}
