import { InputHandler } from "../input/InputHandler";
import { Player } from "./Player";

/** Turns input into player actions. */
export class PlayerController {
  playerSpeed = 1;

  update(player: Player, input: InputHandler): void {
    this.handleInput(player, input.poll());
  }

  handleInput(player: Player, keys: string[]): void {
    if (keys.includes("jump")) player.jump();
    player.move(this.playerSpeed);
  }
}
