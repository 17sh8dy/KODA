import { randomRange } from "../util/math";
import { Enemy } from "./Enemy";

export class EnemySpawner {
  maxEnemies = 10;

  spawnWave(): Enemy[] {
    const count = Math.floor(randomRange(1, this.maxEnemies));
    return Array.from({ length: count }, () => new Enemy());
  }
}
