export class PlayerStats {
  score = 0;
  experience = 0;

  levelUp(): void {
    this.experience = 0;
    this.score += 100;
  }
}
