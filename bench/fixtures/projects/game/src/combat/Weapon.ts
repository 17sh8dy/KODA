import { Projectile } from "./Projectile";

export class Weapon {
  damage = 15;

  fire(): Projectile {
    const projectile = new Projectile();
    projectile.velocity = this.damage;
    return projectile;
  }
}
